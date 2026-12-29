// Start-up, navigation bar, routing, map buttons.
import { $, h, T, icon, logo, settings, saveSettings, toast, phone, calm, ios, installed } from './core.js';
import { loadSeed } from './data.js';
import * as m from './map.js';
import * as r from './record.js';
import * as ui from './ui.js';
import * as v from './views.js';
import { initSync, onSync } from './sync.js';

const applySettings = () => {
  document.documentElement.lang = settings.lang;
  if (settings.theme === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = settings.theme;
  drawNav(); drawTools();
};
v.setApply(applySettings);

// ---------- navigation ----------
const NAV = [['explore', () => T('Felfedezés', 'Explore')], ['plan', () => T('Tervező', 'Plan')], ['record', () => T('Rögzítés', 'Record')], ['saved', () => T('Mentett', 'Saved')], ['profile', () => T('Napló', 'Log')]];
let current = 'explore';
const drawNav = () => { $('#nav').innerHTML = h`<a class="brand" href="#/explore" aria-label="Ridgeline">${logo}</a>${NAV.map(([k, n]) => h`<a href="#/${k}" class="${k} ${current === k ? 'on' : ''} ${k === 'record' && r.rec.on ? 'live' : ''}" ${current === k ? 'aria-current=page' : ''}>${icon(k)}<span>${n()}</span></a>`)}`; };
const drawTools = () => { $('#maptools').innerHTML = h`<button data-act="layers" aria-label="${T('Térképrétegek', 'Map layers')}">${icon('layers')}</button><button data-act="three" aria-label="3D" aria-pressed="${m.is3d()}" class="${m.is3d() ? 'on' : ''}">${icon('cube')}</button><button data-act="locate" aria-label="${T('Saját helyzet', 'My location')}">${icon('locate')}</button>`; };

const SCREENS = { explore: v.explore, trail: v.trail, plan: v.plan, record: v.record, activity: v.activity, saved: v.saved, profile: v.profile };
const SNAP = { explore: 'half', trail: 'half', plan: 'half', record: 'half', activity: 'half', saved: 'full', profile: 'full' };
let leave = () => {}, trailBack = [];
const route = () => {
  const [name = 'explore', a, b] = location.hash.replace(/^#\/?/, '').split('/');
  if (name === 'r' && a && b) return v.shared(a, b);
  const key = SCREENS[name] ? name : 'explore';
  leave(); $('#view').scrollTop = 0;
  current = key === 'trail' ? 'explore' : key === 'activity' ? 'profile' : key; drawNav();
  if (trailBack.at(-2) === location.hash) trailBack.pop(); else trailBack.push(location.hash);
  ui.setSnap(SNAP[key]); leave = SCREENS[key](a ? decodeURIComponent(a) : undefined) || (() => {});
};
v.setRefresh(route);
addEventListener('hashchange', route);

// ---------- one listener for every button ----------
Object.assign(v.actions, {
  back: () => trailBack.length > 1 ? history.back() : v.go('explore'),
  three: () => { m.set3d(!m.is3d()); drawTools(); },
  locate: () => navigator.geolocation?.getCurrentPosition(g => { const p = [g.coords.longitude, g.coords.latitude]; m.showMe(p); m.fly(p, 13); m.map.once('moveend', () => v.mapMoved(true)); }, e => toast(e.code === 1 ? T('A helyadat le van tiltva a böngészőben', 'Location is blocked in the browser') : T('Nem találom a helyzetedet', 'Could not find your position'), 'bad'), { enableHighAccuracy: true, timeout: 12000 }),
  layers: () => ui.openDialog(T('Térkép', 'Map'), h`<div class="layers">${[['night', T('Fekete', 'Black')], ['outdoor', T('Túratérkép', 'Outdoor')], ['topo', T('Szintvonalas', 'Topographic')], ['sat', T('Műhold', 'Satellite')]].map(([k, n]) => h`<button type="button" data-layer="${k}" class="${settings.layer === k ? 'on' : ''}"><i class="l-${k}"></i>${n}</button>`)}</div><label class="sw"><input type="checkbox" id="mk" ${settings.marks ? 'checked' : ''}><i></i><span>${T('Összes jelzett turistaút', 'All waymarked trails')}</span></label>`, el => {
    el.querySelectorAll('[data-layer]').forEach(b => { b.onclick = () => { m.setLayer(b.dataset.layer); el.querySelectorAll('[data-layer]').forEach(x => x.classList.toggle('on', x === b)); }; });
    $('#mk', el).onchange = e => m.toggle('marks', e.target.checked);
  }),
});
document.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b && !b.disabled) v.actions[b.dataset.act]?.(b); });
r.onRec(k => { if (k === 'state') drawNav(); });
document.addEventListener('keydown', e => { if (e.key === '/' && !/INPUT|TEXTAREA/.test(document.activeElement.tagName) && $('#q')) { e.preventDefault(); $('#q').focus(); } });
addEventListener('offline', () => toast(T('Nincs internet. A letöltött túrák működnek.', 'You are offline. Downloaded trails still work.')));

// ---------- start ----------
(async () => {
  applySettings(); ui.setSnap('half', true);
  m.initMap({ pick: id => v.go('trail/' + id), move: u => v.mapMoved(u), drag: () => v.dragged(), ready: () => drawTools() });
  const opened = performance.now();
  await loadSeed();
  const live = await r.restore();
  if (live && !location.hash.startsWith('#/record')) location.hash = '#/record'; else route();
  if (live) toast(T('A félbemaradt rögzítés szünetel. Folytathatod.', 'Your unfinished recording is paused. You can resume it.'));
  setTimeout(() => { $('#splash').classList.add('out'); setTimeout(() => $('#splash').remove(), 500); }, calm() ? 0 : Math.max(0, 900 - (performance.now() - opened)));
onSync(n => { v.drawSync(); if (n && ['saved', 'profile', 'explore'].includes(current) && !location.hash.includes('trail') && !$('#dlg').open && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) route(); });
  initSync();
  if (ios && !installed() && !settings.hint) setTimeout(async () => {
    await ui.openDialog(T('Tedd a főképernyőre', 'Add to Home Screen'), h`<p>${T('Így nyílik meg teljes képernyőn, és így marad meg biztosan a térkép az erdőben is:', 'This is how it opens full screen and keeps its maps in the forest:')}</p><ol class="steps"><li>${T('Koppints a Safari Megosztás gombjára.', 'Tap the Share button in Safari.')}</li><li>${T('Válaszd a „Főképernyőhöz adás” pontot.', 'Choose "Add to Home Screen".')}</li><li>${T('Innentől mindig az új ikonról indítsd, és ott állítsd be a szinkront.', 'From then on open it from the new icon, and set up sync there.')}</li></ol><div class="row end"><button class="btn" value="ok">${T('Értem', 'Got it')}</button></div>`);
    settings.hint = 1; saveSettings();
  }, 1500);
  if ('serviceWorker' in navigator) {
    const first = !navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (first) toast(T('Az app mostantól internet nélkül is megnyílik', 'The app now opens without internet'), 'good'); }, { once: true });
    navigator.serviceWorker.register('sw.js').catch(e => console.warn('sw', e));
  }
  if (!navigator.onLine) toast(T('Nincs internet. A letöltött túrák és területek működnek.', 'You are offline. Downloaded trails and areas still work.'));
})();
