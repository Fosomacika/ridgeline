// Shared helpers: safe HTML, storage, language, units, geometry, icons.

// ---------- safe HTML templates (every value is escaped unless it is itself an h`` result) ----------
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const part = v => v instanceof Raw ? v.s : Array.isArray(v) ? v.map(part).join('') : v === false || v == null ? '' : esc(v);
export const h = (s, ...v) => new Raw(s.reduce((a, x, i) => a + part(v[i - 1]) + x));
export const raw = s => new Raw(s);
export const $ = (q, r = document) => r.querySelector(q);

// ---------- settings and user data ----------
const load = (k, d) => { try { return { ...d, ...JSON.parse(localStorage.getItem(k) || '{}') }; } catch { return d; } };
export const settings = load('rl.settings', {
  lang: (navigator.language || 'hu').startsWith('hu') ? 'hu' : 'en', units: 'km', theme: 'dark', voice: true, layer: 'night', three: true,
  view: { center: [18.905, 47.735], zoom: 11.4 },
});
if (settings.look !== 2) Object.assign(settings, { look: 2, theme: 'dark', layer: 'night', three: true });
export const user = load('rl.user', { lists: [{ id: 'fav', name: '' }], saved: {}, done: {}, reviews: {}, offline: {}, areas: {} });
const persist = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { toast(T('Megtelt a tárhely', 'Storage is full')); } };
export const saveSettings = () => persist('rl.settings', settings);
const changed = () => dispatchEvent(new Event('rl-change')); // sync listens to this
export const saveUser = () => { persist('rl.user', user); changed(); };

const dbp = new Promise((ok, no) => {
  const r = indexedDB.open('ridgeline', 1);
  r.onupgradeneeded = () => ['trails', 'activities', 'cache'].forEach(s => r.result.createObjectStore(s));
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
const tx = async (store, mode, fn) => {
  const db = await dbp;
  return new Promise((ok, no) => {
    const t = db.transaction(store, mode), q = fn(t.objectStore(store));
    t.oncomplete = () => ok(q?.result); t.onerror = t.onabort = () => no(t.error);
  });
};
export const db = {
  get: (s, k) => tx(s, 'readonly', o => o.get(k)),
  all: s => tx(s, 'readonly', o => o.getAll()),
  put: (s, k, v) => tx(s, 'readwrite', o => o.put(v, k)).then(x => { if (s === 'activities' || (s === 'trails' && v.src !== 'osm')) changed(); return x; }),
  del: (s, k) => tx(s, 'readwrite', o => o.delete(k)),
};

// ---------- language and units ----------
export const T = (hu, en) => settings.lang === 'hu' ? hu : en;
const loc = () => settings.lang === 'hu' ? 'hu-HU' : 'en-GB';
export const num = (v, d = 0) => Number(v).toLocaleString(loc(), { minimumFractionDigits: d, maximumFractionDigits: d });
export const imperial = () => settings.units === 'mi';
export const dist = km => { const v = imperial() ? km * .621371 : km; return [num(v, v < 100 ? 1 : 0), imperial() ? 'mi' : 'km']; };
export const elev = m => [num(imperial() ? m * 3.28084 : m), imperial() ? 'ft' : 'm'];
export const temp = c => `${Math.round(imperial() ? c * 1.8 + 32 : c)}°`;
export const dur = min => { min = Math.round(min); const H = Math.floor(min / 60), m = min % 60; return H ? `${H} ${T('ó', 'h')} ${m} ${T('p', 'min')}` : `${m} ${T('perc', 'min')}`; };
export const clock = s => { s = Math.floor(s); const p = n => String(n).padStart(2, '0'); return `${s >= 3600 ? Math.floor(s / 3600) + ':' : ''}${p(Math.floor(s / 60) % 60)}:${p(s % 60)}`; };
export const day = (d, o = { year: 'numeric', month: 'short', day: 'numeric' }) => new Date(d).toLocaleDateString(loc(), o);
export const DIFF = { easy: () => T('Könnyű', 'Easy'), mid: () => T('Közepes', 'Moderate'), hard: () => T('Nehéz', 'Hard'), max: () => T('Embert próbáló', 'Strenuous') };

// ---------- geometry ----------
const R = 6371.0088, rad = Math.PI / 180;
export const hav = (a, b) => {
  const x = Math.sin((b[1] - a[1]) * rad / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin((b[0] - a[0]) * rad / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
};
export const cumul = c => { const o = [0]; for (let i = 1; i < c.length; i++) o.push(o[i - 1] + hav(c[i - 1], c[i])); return o; };
export const bbox = c => c.reduce((b, p) => [Math.min(b[0], p[0]), Math.min(b[1], p[1]), Math.max(b[2], p[0]), Math.max(b[3], p[1])], [180, 90, -180, -90]);
export const bearing = (a, b) => {
  const y = Math.sin((b[0] - a[0]) * rad) * Math.cos(b[1] * rad);
  const x = Math.cos(a[1] * rad) * Math.sin(b[1] * rad) - Math.sin(a[1] * rad) * Math.cos(b[1] * rad) * Math.cos((b[0] - a[0]) * rad);
  return (Math.atan2(y, x) / rad + 360) % 360;
};
// Point at distance d (km) along a line; cum comes from cumul().
export const along = (c, cum, d) => {
  let lo = 0, hi = cum.length - 1;
  if (d <= 0) return c[0]; if (d >= cum[hi]) return c[hi];
  while (hi - lo > 1) { const m = (lo + hi) >> 1; cum[m] <= d ? lo = m : hi = m; }
  const f = (d - cum[lo]) / (cum[hi] - cum[lo] || 1);
  return [c[lo][0] + (c[hi][0] - c[lo][0]) * f, c[lo][1] + (c[hi][1] - c[lo][1]) * f];
};
// Nearest place on a line. `from` (km) makes it prefer places near the last known progress, so loops do not jump.
export const nearest = (c, cum, p, from = null) => {
  const kx = Math.cos(p[1] * rad) * 111.32, ky = 110.57; let best = { off: Infinity, at: 0, score: Infinity };
  for (let i = 1; i < c.length; i++) {
    const ax = (c[i - 1][0] - p[0]) * kx, ay = (c[i - 1][1] - p[1]) * ky, dx = (c[i][0] - p[0]) * kx - ax, dy = (c[i][1] - p[1]) * ky - ay;
    const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
    const off = Math.hypot(ax + t * dx, ay + t * dy), at = cum[i - 1] + t * (cum[i] - cum[i - 1]);
    const score = off + (from == null ? 0 : Math.abs(at - from) * .05);
    if (score < best.score) best = { off, at, score };
  }
  return best;
};

// ---------- small things ----------
export const uid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
export const debounce = (f, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => f(...a), ms); }; };
export const calm = () => matchMedia('(prefers-reduced-motion:reduce)').matches;
export const phone = () => matchMedia('(max-width:820px)').matches;
export const toast = (msg, kind = '') => {
  const e = document.createElement('div'); e.className = 'toast ' + kind; e.textContent = msg; $('#toasts').append(e);
  setTimeout(() => { e.classList.add('out'); setTimeout(() => e.remove(), 300); }, kind === 'bad' ? 5000 : 3000);
};
export const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const installed = () => navigator.standalone === true || matchMedia('(display-mode:standalone)').matches;
// iOS greys out file types it does not know, so there every file can be picked and the content is checked instead.
export const pickFile = (ext, use) => {
  const i = document.createElement('input'); i.type = 'file'; if (!ios) i.accept = ext; i.hidden = true; document.body.append(i);
  i.onchange = () => { const f = i.files[0]; i.remove(); if (f) use(f); }; i.oncancel = () => i.remove(); i.click();
};
export const download = async (name, text, type) => {
  if (ios && navigator.canShare) { // home-screen apps on iPhone cannot download, but can hand a file to the share sheet
    const f = new File([text], name, { type }); if (navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f] }); } catch (e) { if (e.name !== 'AbortError') toast(T('Nem sikerült megosztani a fájlt', 'Could not share the file'), 'bad'); } return; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
};

const I = {
  explore: '<circle cx="11" cy="11" r="7"/><path d="m16.5 16.5 4 4"/>', plan: '<circle cx="6" cy="18.500" r="2.500"/><circle cx="18" cy="5.500" r="2.500"/><path d="M8.500 18.500H15a3.250 3.250 0 0 0 0-6.500H9a3.250 3.250 0 0 1 0-6.500h6.500"/>',
  record: '<path d="M12 3 5 20l7-4 7 4z"/>', saved: '<path d="M6 4h12v17l-6-4.500L6 21z"/>', profile: '<circle cx="12" cy="8" r="4"/><path d="M4.500 20.500c1-4 4-6 7.500-6s6.500 2 7.500 6"/>',
  back: '<path d="M15 5l-7 7 7 7"/>', close: '<path d="M6 6l12 12M18 6 6 18"/>', filter: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5zM3 13l9 5 9-5"/>', locate: '<circle cx="12" cy="12" r="6"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>', cube: '<path d="m12 3 8 4.500v9L12 21l-8-4.500v-9zM4 7.500l8 4.500 8-4.500M12 12v9"/>',
  down: '<path d="M12 4v11M7 10.500l5 5 5-5M5 20h14"/>', share: '<path d="M12 15V4M8 7.500 12 3.500l4 4M6 11H5v10h14V11h-1"/>', play: '<path d="M7 4.500v15l12-7.500z"/>', pause: '<path d="M8 5v14M16 5v14"/>', stop: '<rect x="6" y="6" width="12" height="12" rx="1.500"/>',
  check: '<path d="m5 12.500 4.500 4.500L19 7.500"/>', car: '<path d="M4 16v-3l2-6h12l2 6v3zM4 16v3M20 16v3M4 12.500h16M7.500 14.500h0M16.500 14.500h0"/>', print: '<path d="M7 8V3h10v5M7 17H4V8h16v9h-3M7 14h10v7H7z"/>', file: '<path d="M6 3h8l4 4v14H6zM14 3v4h4"/>',
  undo: '<path d="M8 5 4 9l4 4M4 9h10a5.500 5.500 0 0 1 0 11h-4"/>', swap: '<path d="M7 4v14M4 7l3-3 3 3M17 20V6M14 17l3 3 3-3"/>', trash: '<path d="M5 7h14M10 7V4h4v3M7 7l1 14h8l1-14"/>', loop: '<path d="M5 12a7 7 0 1 1 2 5M5 21v-4.500h4.500"/>', star: '<path d="m12 3.500 2.600 5.500 6 .800-4.400 4.200 1.100 6L12 17l-5.300 3 1.100-6-4.400-4.200 6-.800z"/>',
  water: '<path d="M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z"/>', view: '<path d="M3 12c3-5 6-6.500 9-6.500s6 1.500 9 6.500c-3 5-6 6.500-9 6.500S6 17 3 12z"/><circle cx="12" cy="12" r="2.500"/>', shelter: '<path d="M3 12 12 4l9 8M6 10v10h12V10"/>', parking: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M10 17V8h3a2.500 2.500 0 0 1 0 5h-3"/>', peak: '<path d="m3 19 7-12 4 6 2-3 5 9z"/>', food: '<path d="M7 3v7M5 3v4a2 2 0 0 0 4 0V3M7 10v11M16 21v-7h-2c0-6 1-9 3-11v18"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.600 5.600 7 7M17 17l1.400 1.400M18.400 5.600 17 7M7 17l-1.400 1.400"/>', cloud: '<path d="M7 18a4 4 0 0 1 0-8 5.500 5.500 0 0 1 10.500 1.500A3.300 3.300 0 0 1 17 18z"/>', partly: '<path d="M8 19a3.500 3.500 0 0 1 0-7 5 5 0 0 1 9.500 1.200A3 3 0 0 1 17 19z"/><path d="M9 8.500A3.500 3.500 0 0 1 15.500 8M12 2.500v1M6.500 5l.700.700M17.500 5l-.700.700"/>', rain: '<path d="M7 14.500a4 4 0 0 1 0-8 5.500 5.500 0 0 1 10.500 1A3.500 3.500 0 0 1 17 14.500zM8 18l-1 2.500M12.500 18l-1 2.500M17 18l-1 2.500"/>', snow: '<path d="M7 14.500a4 4 0 0 1 0-8 5.500 5.500 0 0 1 10.500 1A3.500 3.500 0 0 1 17 14.500zM8 19h0M12 21h0M16 19h0M12 17.500h0"/>', fog: '<path d="M4 9h13M7 13h13M4 17h11"/>', storm: '<path d="M7 14.500a4 4 0 0 1 0-8 5.500 5.500 0 0 1 10.500 1A3.500 3.500 0 0 1 17 14.500M13 12l-3 4.500h4L11 21"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', chevron: '<path d="m9 5 7 7-7 7"/>',
};
export const icon = (n, s = 24) => raw(`<svg class="ic" viewBox="0 0 24 24" width="${s}" height="${s}" aria-hidden="true">${I[n] || ''}</svg>`);
export const logo = raw('<svg class="logo" viewBox="0 0 64 64" width="44" height="44" role="img" aria-label="Ridgeline" fill="none" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round"><path d="M38 19 55 47M9 47 21 29l6 8" stroke="currentColor"/><path d="M27 37 38 19" stroke="#FF1F2D"/><circle cx="38" cy="19" r="6" fill="#FF1F2D"/></svg>');
