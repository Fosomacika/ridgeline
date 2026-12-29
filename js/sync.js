// Sync between devices through a secret gist in the user's own GitHub account.
// Everything is compressed and encrypted on the device first (AES-256-GCM, key derived from the sync password),
// so GitHub only ever stores unreadable text. Each item carries its own time stamp and the newest version wins.
import { db, user, saveUser, settings } from './core.js';
import { trails, custom, saveOffline, getTrail } from './data.js';

const API = 'https://api.github.com', NAME = 'Ridgeline sync', MAIN = 'ridgeline-main.txt';
export const state = { on: false, busy: false, at: 0, error: '', loading: '' };
let conn = null, busy = null, timer = 0, applying = false, again = false;
const heard = new Set(); export const onSync = f => { heard.add(f); return () => heard.delete(f); };
const tell = changed => heard.forEach(f => f(changed));
export class SyncError extends Error {}

// ---------- GitHub ----------
const api = async (path, method = 'GET', body) => {
  let r;
  try { r = await fetch(API + path, { method, cache: 'no-store', signal: AbortSignal.timeout(45000), headers: { Authorization: 'Bearer ' + conn.token, Accept: 'application/vnd.github+json', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body && JSON.stringify(body) }); } catch { throw new SyncError('net'); }
  if (r.status === 401) throw new SyncError('token');
  if (r.status === 403 || r.status === 429) throw new SyncError(r.headers.get('x-ratelimit-remaining') === '0' ? 'limit' : 'scope');
  if (r.status === 404) throw new SyncError(method === 'GET' ? 'gone' : 'scope');
  if (!r.ok) throw new SyncError('http ' + r.status);
  return r.json();
};
const find = async () => {
  const hits = [];
  for (let p = 1; p < 11; p++) { const l = await api(`/gists?per_page=100&page=${p}`); hits.push(...l.filter(g => g.description === NAME && g.files[MAIN])); if (l.length < 100) break; }
  return hits.sort((a, b) => a.created_at < b.created_at ? -1 : 1)[0]?.id || null; // the oldest, so two devices always agree
};

// ---------- encryption ----------
const enc = new TextEncoder(), b64 = u => { let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); }, un64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const derive = async (pass, salt) => crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 310000 }, await crypto.subtle.importKey('raw', enc.encode(pass), 'PBKDF2', false, ['deriveKey']), { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
const pipe = async (data, s) => new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(s)).arrayBuffer());
const seal = async o => { const iv = crypto.getRandomValues(new Uint8Array(12)), z = await pipe(enc.encode(JSON.stringify(o)), new CompressionStream('gzip')); return `RL1.${conn.salt}.${b64(iv)}.${b64(new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, conn.key, z)))}`; };
const open = async s => {
  const [v, , iv, data] = s.trim().split('.'); if (v !== 'RL1') throw new SyncError('format');
  let z; try { z = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: un64(iv) }, conn.key, un64(data)); } catch { throw new SyncError('pass'); }
  return JSON.parse(await new Response(new Blob([z]).stream().pipeThrough(new DecompressionStream('gzip'))).text());
};

// ---------- what gets synced ----------
// r: own routes, a: recorded hikes, l: lists, s: saved in lists, d: completed, v: reviews
const month = t => new Date(t).toISOString().slice(0, 7);
const fileOf = k => k[0] === 'a' ? `ridgeline-log-${k.split(':')[1]}.txt` : MAIN;
const hash = s => { let a = 5381, b = 52711; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = a * 33 ^ c; b = b * 31 ^ c; } return (a >>> 0).toString(36) + (b >>> 0).toString(36) + s.length.toString(36); };
const actKey = a => `a:${month(a.began)}:${a.id}`;
const snapshot = async () => {
  const o = {};
  for (const t of await db.all('trails')) if (t.src !== 'osm') o['r:' + t.id] = { id: t.id, src: t.src, kind: t.kind, name: t.name, coords: t.coords };
  for (const a of await db.all('activities')) if (!a.simulated) o[actKey(a)] = { id: a.id, name: a.name, began: a.began, sec: a.sec, moving: a.moving, km: a.km, gain: a.gain, coords: a.coords, times: a.times, profile: a.profile, trailId: a.trailId, simulated: false };
  for (const l of user.lists) if (l.id !== 'fav') o['l:' + l.id] = { name: l.name };
  for (const [p, m] of [['s:', user.saved], ['d:', user.done], ['v:', user.reviews]]) for (const k in m) o[p + k] = m[k];
  return o;
};
const okId = x => /^[a-z0-9]{2,40}$/i.test(x);
const okLine = c => Array.isArray(c) && c.length > 1 && c.every(p => isFinite(p?.[0]) && isFinite(p?.[1]));
const apply = async (k, v) => {
  const p = k[0], id = k.split(':').at(-1); if (!okId(id)) return;
  if (p === 'r') { if (!v) { await db.del('trails', id); trails.delete(id); delete user.offline[id]; } else if (okLine(v.coords)) { const t = custom(id, String(v.name).slice(0, 120), v.coords, v.src === 'gpx' ? 'gpx' : 'custom', v.kind === 'bike' ? 'bike' : 'hike'); await db.put('trails', id, t); trails.set(id, t); delete user.offline[id]; } }
  else if (p === 'a') { if (!v) await db.del('activities', id); else if (okLine(v.coords)) await db.put('activities', id, v); }
  else if (p === 'l') { const l = user.lists.find(x => x.id === id); if (!v) user.lists = user.lists.filter(x => x.id !== id); else if (l) l.name = String(v.name); else user.lists.push({ id, name: String(v.name) }); }
  else { const m = { s: user.saved, d: user.done, v: user.reviews }[p]; if (!m) return; if (v) m[id] = v; else delete m[id]; }
};

// ---------- one round: read, merge, write ----------
const round = async () => {
  const now = Date.now(), local = await snapshot(), st = conn.stamps, wiped = !localStorage.getItem('rl.user'), handled = new Set();
  for (const k in local) { const h = hash(JSON.stringify(local[k])); if (!st[k] || st[k].del || st[k].h !== h) st[k] = { t: Math.max(now, (st[k]?.t || 0) + 1), h }; }
  const gone = (await db.get('cache', 'sync-gone')) || [];
  for (const k in st) if (!(k in local) && !st[k].del) {
    // Routes and hikes count as deleted only when the user deleted them; otherwise the data went missing and is fetched again.
    const id = k.split(':').at(-1), file = 'ra'.includes(k[0]);
    if (file ? !gone.includes(id) : wiped) delete st[k]; else { st[k] = { t: Math.max(now, st[k].t + 1), del: 1 }; if (file) handled.add(id); }
  }
  let gist = conn.gist && await api('/gists/' + conn.gist).catch(e => { if (e.message === 'gone') return null; throw e; });
  if (!gist) { conn.gist = await find(); gist = conn.gist && await api('/gists/' + conn.gist); }
  const remote = {};
  for (const [name, f] of Object.entries(gist?.files || {})) {
    if (!/^ridgeline-[a-z0-9-]+\.txt$/.test(name)) continue;
    let text = f.content; if (f.truncated) { const r = await fetch(f.raw_url, { cache: 'no-store', signal: AbortSignal.timeout(45000) }).catch(() => { throw new SyncError('net'); }); if (!r.ok) throw new SyncError('net'); text = await r.text(); }
    if (name === MAIN && text.split('.')[1] !== conn.salt) throw new SyncError('pass');
    remote[name] = await open(text);
  }
  let changed = 0; const dirty = new Set();
  applying = true;
  try {
    for (const items of Object.values(remote)) for (const [k, x] of Object.entries(items)) {
      if (st[k] && st[k].t >= x.t) continue;
      await apply(k, x.v); st[k] = x.v ? { t: x.t, h: hash(JSON.stringify(x.v)) } : { t: x.t, del: 1 }; if (x.v) local[k] = x.v; else delete local[k]; changed++;
    }
    if (changed) saveUser();
  } finally { applying = false; }
  for (const k in st) if ((remote[fileOf(k)]?.[k]?.t || 0) < st[k].t) dirty.add(fileOf(k));
  if (!gist) dirty.add(MAIN);
  if (dirty.size) {
    const files = {};
    for (const f of dirty) { const o = { ...(remote[f] || {}) }; for (const k in st) if (fileOf(k) === f) o[k] = st[k].del ? { t: st[k].t } : { t: st[k].t, v: local[k] }; files[f] = { content: await seal(o) }; }
    if (gist) await api('/gists/' + conn.gist, 'PATCH', { files }); else conn.gist = (await api('/gists', 'POST', { description: NAME, public: false, files })).id;
  }
  await db.put('cache', 'sync', conn);
  if (handled.size) await db.put('cache', 'sync-gone', ((await db.get('cache', 'sync-gone')) || []).filter(id => !handled.has(id)));
  return changed;
};
export const sync = async () => {
  if (!conn) return; if (busy) { again = true; return busy; }
  if (!navigator.onLine) { state.error = 'net'; return tell(0); }
  busy = (async () => {
    state.busy = true; tell(0); let n = 0;
    try { n = await round(); state.at = conn.at = Date.now(); state.error = ''; } catch (e) { console.warn('sync', e); state.error = e instanceof SyncError ? e.message : 'other'; }
    state.busy = false; busy = null; tell(n);
    if (!state.error) fetchMaps();
    if (again) { again = false; later(); }
  })();
  return busy;
};
const later = () => { clearTimeout(timer); timer = setTimeout(sync, 2500); };

// ---------- phones keep the maps of planned and saved routes ready for places without signal ----------
let mapping = false;
export const autoMaps = () => settings.autoMaps ?? /iPhone|iPad|Android/.test(navigator.userAgent);
const fetchMaps = async () => {
  if (mapping || !autoMaps() || !navigator.onLine) return; mapping = true;
  try {
    const own = (await db.all('trails')).filter(t => t.src !== 'osm').map(t => t.id);
    for (const id of [...new Set([...own, ...Object.keys(user.saved)])]) {
      if (user.offline[id]) continue; const t = await getTrail(id).catch(() => null); if (!t || t.km > 60) continue;
      try { await saveOffline(t, p => { state.loading = `${t.name}: ${Math.round(p * 100)}%`; tell(0); }); } catch { break; }
    }
  } finally { mapping = false; state.loading = ''; tell(0); }
};

// ---------- connect, disconnect, automatic runs ----------
export const connect = async (token, pass) => {
  const old = conn; conn = { token, salt: '', key: null, gist: null, stamps: {} };
  try {
    conn.gist = await find();
    const main = conn.gist && (await api('/gists/' + conn.gist)).files[MAIN];
    const text = main && (main.truncated ? await (await fetch(main.raw_url, { cache: 'no-store' })).text() : main.content);
    conn.salt = main ? text.split('.')[1] : b64(crypto.getRandomValues(new Uint8Array(16)));
    conn.key = await derive(pass, un64(conn.salt));
    if (main) await open(text);
    await round();
  } catch (e) { conn = old; throw e; }
  state.on = true; state.error = ''; state.at = conn.at = Date.now(); await db.put('cache', 'sync', conn); tell(1); fetchMaps();
};
export const disconnect = async () => { conn = null; Object.assign(state, { on: false, at: 0, error: '' }); await db.del('cache', 'sync'); tell(0); };
export const markGone = async id => { const l = (await db.get('cache', 'sync-gone')) || []; l.push(id); await db.put('cache', 'sync-gone', l); };
export const initSync = async () => {
  conn = await db.get('cache', 'sync').catch(() => null) || null; state.on = !!conn; state.at = conn?.at || 0;
  addEventListener('rl-change', () => { if (!applying && conn) later(); });
  addEventListener('online', () => { sync(); if (!conn) fetchMaps(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') sync(); });
  setInterval(() => { if (document.visibilityState === 'visible') sync(); }, 60000);
  tell(0); sync(); if (!conn) fetchMaps();
};
