// Visual building blocks: bottom sheet, dialogs, ridge artwork, waymarks, elevation chart.
import { h, raw, $, T, num, dist, elev, icon, phone, calm, imperial } from './core.js';
import { setPad } from './map.js';

// ---------- bottom sheet (phones); on larger screens the same element is a side panel ----------
const panel = $('#panel'), grab = $('#grab'), viewEl = $('#view');
let snap = 'half';
const offsets = () => { const H = panel.offsetHeight; return { full: 0, half: Math.round(H * .46), peek: H - 132 }; };
export const setSnap = (s, instant) => {
  snap = s; if (!phone()) { panel.style.transform = ''; viewEl.style.paddingBottom = ''; setPad(0); return; }
  const y = offsets()[s]; panel.classList.toggle('drag', !!instant); panel.style.transform = `translate3d(0,${y}px,0)`; panel.dataset.snap = s;
  viewEl.style.paddingBottom = y + 24 + 'px';
  setPad(panel.offsetHeight - y + ($('#nav').offsetHeight || 0));
  document.documentElement.style.setProperty('--sheet', panel.offsetHeight - y + 'px');
};
export const getSnap = () => snap;
let drag = null;
grab.addEventListener('pointerdown', e => { if (!phone()) return; drag = { y: e.clientY, from: offsets()[snap], t: performance.now(), last: e.clientY, v: 0, moved: false }; grab.setPointerCapture(e.pointerId); panel.classList.add('drag'); });
grab.addEventListener('pointermove', e => {
  if (!drag) return; const now = performance.now(); drag.v = (e.clientY - drag.last) / Math.max(1, now - drag.t) * .6 + drag.v * .4; drag.last = e.clientY; drag.t = now;
  if (Math.abs(e.clientY - drag.y) > 5) drag.moved = true;
  panel.style.transform = `translate3d(0,${Math.max(0, Math.min(offsets().peek, drag.from + e.clientY - drag.y))}px,0)`;
});
const drop = e => {
  if (!drag) return; panel.classList.remove('drag');
  if (!drag.moved) setSnap(snap === 'full' ? 'half' : snap === 'half' ? 'full' : 'half');
  else { const y = drag.from + e.clientY - drag.y + drag.v * 220, o = offsets(); setSnap(Object.keys(o).sort((a, b) => Math.abs(o[a] - y) - Math.abs(o[b] - y))[0]); }
  drag = null;
};
grab.addEventListener('pointerup', drop); grab.addEventListener('pointercancel', drop);
grab.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSnap(snap === 'full' ? 'half' : 'full'); } });
addEventListener('resize', () => setSnap(snap, true));

// ---------- dialog ----------
const dlg = $('#dlg');
export const openDialog = (title, body, mount) => {
  dlg.innerHTML = h`<form method="dialog" class="dlg"><header><h2>${title}</h2><button class="round" value="" aria-label="${T('Bezárás', 'Close')}">${icon('close')}</button></header><div class="dbody">${body}</div></form>`;
  dlg.oninput = null; mount?.(dlg); if (!dlg.open) dlg.showModal();
  // Answer as soon as a button is pressed; the close event can arrive late and only covers Esc and outside clicks.
  dlg.returnValue = '';
  return new Promise(ok => { $('form', dlg).onsubmit = e => { const v = e.submitter?.value || ''; setTimeout(() => ok(v)); }; dlg.onclose = () => { if (!dlg.open) ok(dlg.returnValue); }; });
};
export const closeDialog = v => dlg.close(v);
dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(''); });
export const confirmBox = async (title, text, yes, danger = true) => await openDialog(title, h`<p>${text}</p><div class="row end"><button class="btn quiet" value="">${T('Mégse', 'Cancel')}</button><button class="btn ${danger ? 'danger' : ''}" value="yes">${yes}</button></div>`) === 'yes';

// ---------- names and waymarks ----------
// Hungarian route relations are named like "P▲ (A – B – C)": the mark is drawn separately, so show the places.
export const title = t => {
  const m = /^[^(]{0,40}\((.+)\)\s*$/.exec(t.name); if (!m || t.src !== 'osm') return t.name;
  const p = m[1].split(/\s+[–-]\s+/).map(s => s.replace(/,.*$/, '').trim()).filter(Boolean);
  return p.length > 1 && p[0] === p.at(-1) && p.length === 2 ? p[0] : p.length > 3 ? [p[0], p[Math.floor(p.length / 2)], p.at(-1)].join('\u00a0– ') : p.join('\u00a0– ');
};
const C = { red: '#D6282B', blue: '#1D57B8', green: '#22873E', yellow: '#F5C400', black: '#111', white: '#fff', orange: '#EE7A12', brown: '#7A4A24', purple: '#7B2FA0' };
export const mark = t => {
  const [, bg = '', fg = ''] = (t.symbol || '').split(':'), [c, ...sh] = fg.split('_'), col = C[c], s = sh.join('_'); if (!col) return '';
  const back = C[bg] || '#fff';
  const g = { bar: `<path d="M0 7h24v10H0z" fill="${col}"/>`, stripe: `<path d="M7 0h10v24H7z" fill="${col}"/>`, cross: `<path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6z" fill="${col}"/>`, triangle: `<path d="M12 4 21 20H3z" fill="${col}"/>`, dot: `<circle cx="12" cy="12" r="7" fill="${col}"/>`, circle: `<circle cx="12" cy="12" r="6.500" fill="none" stroke="${col}" stroke-width="4"/>`, arch: `<path d="M6 20v-8a6 6 0 0 1 12 0v8" fill="none" stroke="${col}" stroke-width="4.500"/>`, L: `<path d="M7 4v15h11" fill="none" stroke="${col}" stroke-width="5"/>`, rectangle: `<path d="M5 7h14v10H5z" fill="${col}"/>` }[s] || `<path d="M5 5h14v14H5z" fill="${col}"/>`;
  return raw(`<svg class="mark" viewBox="0 0 24 24" width="28" height="28" role="img" aria-label="${T('Turistajelzés', 'Waymark')}"><rect width="24" height="24" fill="${back}"/>${g}</svg>`);
};

// ---------- ridge artwork: each trail is drawn from its own elevation profile ----------
const SKY = [['#2A0407', '#D01220', '#6D0A13', '#0B0B0D', '#FFFFFF'], ['#FFFFFF', '#BDBDC5', '#85858E', '#141416', '#FF1F2D'], ['#000000', '#3B3B42', '#29292E', '#050506', '#FF1F2D'], ['#8D0A16', '#FF5A62', '#B80F1E', '#0B0B0D', '#FFFFFF']];
export const art = (t, H = 120) => {
  if (!t.profile) return h`<div class="art skel" style="height:${H}px"></div>`;
  const s = SKY[[...t.id].reduce((a, c) => a * 31 + c.charCodeAt(0) >>> 0, 7) % SKY.length], n = 48, p = t.profile, span = Math.max(120, t.max - t.min), g = 'g' + t.id;
  const y = Array.from({ length: n + 1 }, (_, i) => 1 - (p[Math.round(i / n * (p.length - 1))] - t.min) / span);
  const path = (a, top, height) => a.map((v, i) => `${i ? 'L' : 'M'}${(i / n * 400).toFixed(1)} ${(top + v * height).toFixed(1)}`).join('');
  const far = y.map((_, i) => { const k = n - i, w = [-3, -2, -1, 0, 1, 2, 3].map(d => y[Math.max(0, Math.min(n, k + d))]); return w.reduce((a, b) => a + b) / 7; });
  const front = path(y, 52, 50);
  return raw(`<svg class="art" style="height:${H}px" viewBox="0 0 400 130" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="${g}" x2="0" y2="1"><stop stop-color="${s[0]}"/><stop offset="1" stop-color="${s[1]}"/></linearGradient></defs><rect width="400" height="130" fill="url(#${g})"/><path class="far" d="${path(far, 28, 50)}V150H-20z" fill="${s[2]}" opacity=".55"/><path d="${front}V130H0z" fill="${s[3]}"/><path d="${front}" fill="none" stroke="#FF1F2D" stroke-opacity=".45" stroke-width="9" vector-effect="non-scaling-stroke" stroke-linejoin="round"/><path d="${front}" fill="none" stroke="${s[4]}" stroke-width="3" vector-effect="non-scaling-stroke" stroke-linejoin="round"/></svg>`);
};

// ---------- interactive elevation chart ----------
const grade = g => { g = Math.abs(g); return g < 5 ? 'var(--g1)' : g < 10 ? 'var(--g2)' : g < 18 ? 'var(--g3)' : 'var(--g4)'; };
export const chart = (el, t, onScrub) => {
  const p = t.profile, n = p.length - 1; let W = 0, at = null;
  const H = 150, top = 14, base = 118, lo = Math.min(...p), hi = Math.max(...p), span = Math.max(60, hi - lo);
  const X = i => i / n * W, Y = v => base - (v - lo) / span * (base - top);
  const draw = () => {
    W = el.clientWidth; if (!W) return;
    const d = p.map((v, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(v).toFixed(1)}`).join(''), bins = Math.min(60, n), id = 'c' + t.id;
    const stops = Array.from({ length: bins }, (_, i) => { const a = Math.floor(i / bins * n), b = Math.max(a + 1, Math.floor((i + 1) / bins * n)); return `<stop offset="${((i + .5) / bins).toFixed(3)}" style="stop-color:${grade((p[b] - p[a]) / ((b - a) / n * t.km * 1000) * 100)}"/>`; }).join('');
    const km = f => { const q = dist(t.km * f); return q[0] + ' ' + q[1]; };
    el.innerHTML = `<svg width="${W}" height="${H}" role="img" aria-label="${T('Szintprofil', 'Elevation profile')}"><defs><linearGradient id="${id}">${stops}</linearGradient></defs><path d="${d}V${base}H0z" fill="url(#${id})" opacity=".2"/><path class="cline" d="${d}" pathLength="1" fill="none" stroke="url(#${id})" stroke-width="3" stroke-linejoin="round"/><path d="M0 ${base + .5}H${W}" stroke="var(--line)"/><text x="0" y="${H - 12}">0</text><text x="${W / 2}" y="${H - 12}" text-anchor="middle">${km(.5)}</text><text x="${W}" y="${H - 12}" text-anchor="end">${km(1)}</text><g class="scrub" hidden><path d="M0 ${top - 8}V${base}" stroke="var(--ink)"/><circle r="6" fill="var(--bg)" stroke="var(--hot)" stroke-width="4"/></g></svg><output></output>`;
    if (at != null) put(at);
  };
  const put = f => {
    at = Math.max(0, Math.min(1, f)); const i = at * n, a = Math.floor(i), b = Math.min(n, a + 1), v = p[a] + (p[b] - p[a]) * (i - a), q = Math.max(1, Math.min(n - 1, Math.round(i)));
    const gr = (p[q + 1] - p[q - 1]) / (2 / n * t.km * 1000) * 100, s = $('.scrub', el), o = $('output', el); if (!s) return;
    s.removeAttribute('hidden'); s.setAttribute('transform', `translate(${X(i)} 0)`); s.lastChild.setAttribute('cy', Y(v));
    o.textContent = `${dist(t.km * at).join(' ')}   ${elev(v).join(' ')}   ${gr > 0 ? '+' : ''}${num(gr)}%`; onScrub?.(t.km * at);
  };
  const move = e => { const r = el.getBoundingClientRect(); put((e.clientX - r.left) / r.width); };
  el.onpointerdown = e => { el.setPointerCapture(e.pointerId); move(e); }; el.onpointermove = e => { if (e.pointerType === 'mouse' || e.buttons) move(e); };
  el.tabIndex = 0; el.onkeydown = e => { const k = { ArrowRight: .02, ArrowLeft: -.02 }[e.key]; if (k) { e.preventDefault(); put((at ?? 0) + k); } };
  const ro = new ResizeObserver(() => el.clientWidth !== W && draw()); ro.observe(el); draw();
  return { put: km => put(km / t.km), stop: () => ro.disconnect() };
};
export const facts = t => h`<dl class="facts"><div><dt>${T('Táv', 'Length')}</dt><dd>${dist(t.km)[0]}<small>${dist(t.km)[1]}</small></dd></div><div><dt>${T('Emelkedő', 'Ascent')}</dt><dd>${elev(t.gain)[0]}<small>${elev(t.gain)[1]}</small></dd></div><div><dt>${T('Lejtő', 'Descent')}</dt><dd>${elev(t.loss)[0]}<small>${elev(t.loss)[1]}</small></dd></div></dl>`;
export const gradeKey = () => h`<p class="key"><i style="--c:var(--g1)"></i>&lt; 5% <i style="--c:var(--g2)"></i>5–10% <i style="--c:var(--g3)"></i>10–18% <i style="--c:var(--g4)"></i>&gt; 18%</p>`;
// Numbers count up once when a screen opens.
export const countUp = root => { if (calm()) return; root.querySelectorAll('[data-n]').forEach(e => { const to = +e.dataset.n, d = +(e.dataset.d || 0), t0 = performance.now(); const f = t => { const p = Math.max(0, Math.min(1, (t - t0) / 700)); e.textContent = num(to * (1 - (1 - p) ** 3), d); if (p < 1) requestAnimationFrame(f); }; f(t0); }); };
export const unit = () => imperial() ? .621371 : 1;
