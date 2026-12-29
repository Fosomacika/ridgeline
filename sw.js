// Service worker: app shell works offline, visited map tiles are reused, downloaded trails always win.
const SHELL = 'rl-shell-4', LIVE = 'rl-live', PACK = 'rl-offline';
const FILES = ['./', 'css/app.css', 'css/led.css', 'js/ribbon.js', 'js/sync.js', 'js/app.js', 'js/core.js', 'js/data.js', 'js/map.js', 'js/views.js', 'js/record.js', 'js/ui.js', 'data/seed.json', 'manifest.webmanifest', 'icons/logo-mark.svg', 'icons/icon-192.png',
  'https://cdn.jsdelivr.net/npm/maplibre-gl@4.7.1/dist/maplibre-gl.js', 'https://cdn.jsdelivr.net/npm/maplibre-gl@4.7.1/dist/maplibre-gl.css'];
const key = u => u.replace(/\/planet\/[^/]+\/(\d+\/\d+\/\d+\.pbf)/, '/planet/$1');

// Lettering and the map's base files. Fetched on the very first visit, so one online opening is enough.
const FONT = 'https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@100..115,400..750&display=swap', OFM = 'https://tiles.openfreemap.org';
const extras = async c => {
  const get = async u => { const r = await fetch(u); if (!r.ok) throw new Error(u); await c.put(u, r.clone()); return r; };
  await Promise.allSettled([
    get(FONT).then(r => r.text()).then(t => Promise.allSettled([...t.matchAll(/url\((https:[^)]+)\)/g)].map(m => get(m[1])))),
    get(OFM + '/planet'),
    get(OFM + '/styles/liberty').then(r => r.json()).then(s => Promise.allSettled(['.json', '.png', '@2x.json', '@2x.png'].map(x => get(s.sprite + x)))),
    ...['Regular', 'Bold', 'Italic'].flatMap(w => ['0-255', '256-511', '8192-8447'].map(n => get(`${OFM}/fonts/Noto%20Sans%20${w}/${n}.pbf`))),
  ]);
};
self.addEventListener('install', e => e.waitUntil(caches.open(SHELL).then(async c => { await c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))); await extras(c); }).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('rl-shell-') && k !== SHELL).map(k => caches.delete(k)))).then(() => self.clients.claim())));

const trim = async () => { const c = await caches.open(LIVE), ks = await c.keys(); if (ks.length > 1500) await Promise.all(ks.slice(0, ks.length - 1200).map(k => c.delete(k))); };
let puts = 0;
const cacheFirst = async (e, k) => {
  const hit = await caches.match(k); if (hit) return hit;
  const r = await fetch(e.request);
  if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(LIVE).then(c => c.put(k, copy)).then(() => ++puts % 200 === 0 && trim()).catch(() => {})); }
  return r;
};
// Network first, but fall back to the stored copy after 4 seconds, for weak signal on the trail.
const fresh = async (e, name, k) => {
  const net = fetch(e.request).then(r => { if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(name).then(c => c.put(k, copy)).catch(() => {})); } return r; });
  const hit = await caches.match(k);
  if (!hit) return net;
  return Promise.race([net.catch(() => hit), new Promise(ok => setTimeout(() => ok(hit), 4000))]);
};
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const u = new URL(e.request.url);
  if (u.origin === location.origin) return e.respondWith(fresh(e, SHELL, e.request.mode === 'navigate' ? new URL('./', location).href : u.origin + u.pathname));
  if (u.host === 'tiles.openfreemap.org') return e.respondWith(/\/(planet|liberty)$/.test(u.pathname) ? fresh(e, LIVE, u.href) : cacheFirst(e, key(u.href)));
  if (/elevation-tiles-prod|cdn\.jsdelivr\.net|fonts\.g/.test(u.href)) return e.respondWith(cacheFirst(e, u.href));
});
