// Apple Watch workouts. A web app can't read the Watch, so an iPhone Shortcut opens a private link when a
// workout ends. The workout waits in your Supabase until your own phone opens the app, which encrypts it
// and deletes the waiting copy. See "Apple Watch" in the README.

import { headers, normalizeUrl } from './sync.js';

async function rest(cfg, method, path, body) {
  const res = await fetch(normalizeUrl(cfg.url) + '/rest/v1/' + path, {
    method, headers: headers(cfg, { Prefer: 'return=minimal' }), body: body && JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Apple Watch setup isn't finished in Supabase (${res.status}). Check that watch.sql was run.`);
  return method === 'GET' ? res.json() : null;
}

export const linkFor = (cfg, token) => `${normalizeUrl(cfg.url)}/functions/v1/reminders?watch=${token}`;
export const addLink = (cfg, member, token) => rest(cfg, 'POST', 'watch_links', { token, household: cfg.household, member });
export const removeLink = (cfg, token) => rest(cfg, 'DELETE', 'watch_links?token=eq.' + token);
export const waiting = (cfg, member) => rest(cfg, 'GET', `watch_inbox?select=id,at,minutes,kcal,kind&member=eq.${encodeURIComponent(member)}&order=at.asc&limit=200`);
export const clear = (cfg, ids) => rest(cfg, 'DELETE', `watch_inbox?id=in.(${ids.join(',')})`);
