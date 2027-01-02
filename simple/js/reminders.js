// Daily reminder, sent from your own Supabase project.
// Supabase learns this phone's notification address, time zone and reminder time. Nothing about your budget.

import { normalizeUrl } from './sync.js';
import { LS } from './env.js';

const KEY = LS + 'reminder'; // { device, time, endpoint } on this phone only
export const reminderState = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };

export const remindersSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

function headers(cfg, extra = {}) {
  const h = { apikey: cfg.key, 'x-household': cfg.household, 'Content-Type': 'application/json', ...extra };
  if (!cfg.key.startsWith('sb_')) h.Authorization = 'Bearer ' + cfg.key;
  return h;
}

async function callFunction(cfg, body) {
  let res;
  try {
    res = await fetch(normalizeUrl(cfg.url) + '/functions/v1/reminders', { method: 'POST', headers: headers(cfg), body: JSON.stringify(body) });
  } catch {
    throw new Error(navigator.onLine ? 'The reminder function isn\'t reachable. Check it\'s deployed in Supabase with the name "reminders".' : "You're offline. Try again when connected.");
  }
  const j = await res.json().catch(() => ({}));
  if (res.status === 401) throw new Error('Supabase refused the request. Turn off "Verify JWT" for the reminders function.');
  if (!res.ok) throw new Error(j.error || (res.status === 404 ? 'The reminder function isn\'t set up yet. See "Daily reminder" in the README.' : `Reminder error ${res.status}`));
  return j;
}

async function table(cfg, method, query, body) {
  const res = await fetch(normalizeUrl(cfg.url) + '/rest/v1/reminders' + query, {
    method, headers: headers(cfg, { Prefer: 'resolution=merge-duplicates,return=minimal' }), body: body && JSON.stringify(body),
  });
  if (!res.ok) throw new Error('Could not save the reminder (' + res.status + '). Check that reminders.sql was run in Supabase.');
}

const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const keyBytes = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));

async function subscribe(cfg) {
  const { publicKey } = await callFunction(cfg, { action: 'start' });
  const reg = await navigator.serviceWorker.ready;
  const want = keyBytes(publicKey);
  let sub = await reg.pushManager.getSubscription();
  const has = sub?.options?.applicationServerKey && new Uint8Array(sub.options.applicationServerKey);
  if (sub && has && !(has.length === want.length && has.every((b, i) => b === want[i]))) { await sub.unsubscribe(); sub = null; }
  return sub || reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: want });
}

// Must be called straight from a tap: iPhones only show the permission question then.
export async function turnOn(cfg, time) {
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Notifications are blocked. On your iPhone: Settings → Notifications → Our Budget → Allow.');
  const sub = await subscribe(cfg);
  const device = reminderState()?.device || crypto.randomUUID();
  // last_sent is cleared so a new time can still go off today.
  await table(cfg, 'POST', '?on_conflict=household,device', { household: cfg.household, device, endpoint: sub.endpoint, tz: timeZone(), remind_at: time, last_sent: null });
  localStorage.setItem(KEY, JSON.stringify({ device, time, endpoint: sub.endpoint }));
}

export async function turnOff(cfg) {
  const s = reminderState();
  if (!s) return;
  if (cfg) await table(cfg, 'DELETE', `?household=eq.${cfg.household}&device=eq.${s.device}`);
  localStorage.removeItem(KEY);
  const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
  await sub?.unsubscribe();
}

export const sendTest = cfg => callFunction(cfg, { action: 'test', household: cfg.household, device: reminderState().device });

// Each time the app opens: keep the address fresh and follow the phone's time zone when you travel.
export async function refresh(cfg) {
  const s = reminderState();
  if (!s || !cfg || Notification.permission !== 'granted') return;
  const sub = await subscribe(cfg);
  await table(cfg, 'POST', '?on_conflict=household,device', { household: cfg.household, device: s.device, endpoint: sub.endpoint, tz: timeZone(), remind_at: s.time });
  localStorage.setItem(KEY, JSON.stringify({ ...s, endpoint: sub.endpoint }));
}
