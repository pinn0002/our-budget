// Our Budget: sends the daily reminder and receives Apple Watch workouts. Deploy as an Edge Function named "reminders"
// with "Verify JWT" turned OFF (the app's publishable key isn't a JWT).
//
// The notification carries no content at all: the phone shows its own fixed text.
// It needs no secrets from you, and it never reads your budget data.

const URL_ = Deno.env.get('SUPABASE_URL')!;
const adminKey: string = (() => {
  try { const k = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '')?.default; if (k) return k; } catch { /* older project */ }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
})();

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'apikey, authorization, content-type, x-household',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

async function rest(path: string, init: { method?: string; body?: unknown; prefer?: string } = {}) {
  const headers: Record<string, string> = { apikey: adminKey, 'Content-Type': 'application/json' };
  if (!adminKey.startsWith('sb_')) headers.Authorization = 'Bearer ' + adminKey;
  if (init.prefer) headers.Prefer = init.prefer;
  const res = await fetch(`${URL_}/rest/v1/${path}`, {
    method: init.method ?? 'GET', headers, body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Database error ${res.status}: ${text}`);
  return text ? JSON.parse(text) : null;
}

const b64url = (b: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(b as ArrayBuffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const EC = { name: 'ECDSA', namedCurve: 'P-256' };

// The signing key that proves reminders come from your project. Created on first use.
async function getKey(): Promise<{ public_key: string; private_jwk: JsonWebKey }> {
  const read = async () => (await rest('reminder_key?select=public_key,private_jwk&id=eq.1'))[0];
  const have = await read();
  if (have) return have;
  const pair = await crypto.subtle.generateKey(EC, true, ['sign', 'verify']) as CryptoKeyPair;
  await rest('reminder_key?on_conflict=id', {
    method: 'POST', prefer: 'resolution=ignore-duplicates,return=minimal',
    body: {
      id: 1,
      public_key: b64url(await crypto.subtle.exportKey('raw', pair.publicKey)),
      private_jwk: await crypto.subtle.exportKey('jwk', pair.privateKey),
    },
  });
  return await read(); // re-read: if both phones got here at once, the first key wins
}

async function push(endpoint: string, key: { public_key: string; private_jwk: JsonWebKey }): Promise<number> {
  const enc = (o: unknown) => b64url(new TextEncoder().encode(JSON.stringify(o)));
  const unsigned = enc({ typ: 'JWT', alg: 'ES256' }) + '.' +
    enc({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 3600, sub: URL_ });
  const priv = await crypto.subtle.importKey('jwk', key.private_jwk, EC, false, ['sign']);
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, priv, new TextEncoder().encode(unsigned));
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { Authorization: `vapid t=${unsigned}.${b64url(sig)}, k=${key.public_key}`, TTL: '10800', Urgency: 'high' },
  });
  if (!res.ok) console.error('Push service said', res.status, await res.text());
  else await res.body?.cancel();
  return res.status;
}

type Row = { household: string; device: string; endpoint: string };
const rowPath = (r: { household: string; device: string }) =>
  `reminders?household=eq.${encodeURIComponent(r.household)}&device=eq.${encodeURIComponent(r.device)}`;

async function deliver(r: Row, key: Awaited<ReturnType<typeof getKey>>, retry: boolean): Promise<number> {
  let status = 0;
  try { status = await push(r.endpoint, key); } catch (e) { console.error('Could not reach push service', e); }
  if (status === 404 || status === 410) await rest(rowPath(r), { method: 'DELETE' }); // app removed or notifications off
  else if (retry && (status < 200 || status >= 300)) await rest(rowPath(r), { method: 'PATCH', body: { last_sent: null } }); // try again in 5 min
  return status;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  try {
    const body = await req.json().catch(() => ({}));

    // An iPhone Shortcut opened a person's private link: a Watch workout just ended.
    // The details are optional, and come either in the link or as POST fields.
    const q = new URL(req.url).searchParams;
    if (q.has('watch')) {
      const field = (k: string) => String(q.get(k) ?? body[k] ?? '');
      const ok = await rest('rpc/log_watch_workout', {
        method: 'POST', body: { p_token: q.get('watch'), p_minutes: field('min'), p_kcal: field('kcal'), p_kind: field('type') },
      });
      return ok ? json({ ok: true }) : json({ error: 'This link is no longer valid. Copy a new one from the app.' }, 404);
    }

    // A phone is turning reminders on: hand out the public key and make sure the 5-minute check is running.
    if (body.action === 'start') {
      const key = await getKey();
      await rest('rpc/start_reminder_schedule', { method: 'POST', body: { fn_url: `${URL_}/functions/v1/reminders` } });
      return json({ publicKey: key.public_key });
    }

    // "Send a test" button.
    if (body.action === 'test') {
      const [row] = await rest(rowPath({ household: String(body.household), device: String(body.device) }) + '&select=household,device,endpoint');
      if (!row) return json({ error: 'This phone has no reminder set up.' }, 404);
      const status = await deliver(row, await getKey(), false);
      return status >= 200 && status < 300 ? json({ ok: true }) : json({ error: `The notification service answered ${status || 'nothing'}.` }, 502);
    }

    // Every 5 minutes. Safe for anyone to call: it only sends what's due, once a day per phone.
    if (body.action === 'tick') {
      const due: Row[] = await rest('rpc/claim_due_reminders', { method: 'POST', body: {} });
      if (due.length) {
        const key = await getKey();
        await Promise.all(due.map(r => deliver(r, key, true)));
      }
      return json({ due: due.length });
    }
    return json({ error: 'Unknown action' }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: 'Setup is incomplete. Check that the SQL file for this feature was run.' }, 500);
  }
});
