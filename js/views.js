// The screens. Each one renders into #view and returns a clean-up function.
import * as c from './core.js';
import * as d from './data.js';
import * as m from './map.js';
import * as r from './record.js';
import * as ui from './ui.js';
import { ribbon } from './ribbon.js';
import * as sy from './sync.js';
const { h, $, T, icon, user, settings, dist, elev } = c;
const root = $('#view');
export const go = p => { location.hash = '#/' + p; };
export const actions = {};
const set = (html, enter = true) => { root.innerHTML = html; if (enter) { root.classList.remove('enter'); void root.offsetWidth; root.classList.add('enter'); } };
const lists = () => user.lists.map(l => ({ ...l, name: l.id === 'fav' ? T('Kedvencek', 'Favourites') : l.name }));
const isSaved = id => (user.saved[id] || []).length > 0;
const pair = a => h`${a[0]}<small>${a[1]}</small>`;
const empty = (ic, head, text, btn = '') => h`<div class="empty">${icon(ic, 40)}<h3>${head}</h3><p>${text}</p>${btn}</div>`;

// ---------- trail card ----------
const card = t => h`<article class="card" data-id="${t.id}"><a href="#/trail/${t.id}">${ui.art(t)}<div class="cbody"><h3>${ui.mark(t)}<span>${ui.title(t)}</span></h3>
<p class="meta">${t.profile ? h`<b class="diff ${t.diff}">${c.DIFF[t.diff]()}</b><span>${dist(t.km).join(' ')}</span><span>↑ ${elev(t.gain).join(' ')}</span><span>${c.dur(t.time)}</span>` : h`<span>${dist(t.km).join(' ')}</span><span class="skel line"></span>`}</p></div></a>
<button class="round save ${isSaved(t.id) ? 'on' : ''}" data-act="save" data-id="${t.id}" aria-label="${T('Mentés', 'Save')}" aria-pressed="${isSaved(t.id)}">${icon('saved', 20)}</button>${user.offline[t.id] ? h`<span class="tag">${icon('down', 14)}offline</span>` : ''}</article>`;
root.addEventListener('pointerover', e => { if (e.pointerType === 'mouse') m.hot(e.target.closest('.card')?.dataset.id); });
// Cards lean towards the mouse, with the far ridge moving separately.
let leaning = null;
root.addEventListener('pointermove', e => {
  if (e.pointerType !== 'mouse' || c.calm()) return; const k = e.target.closest('.card'); if (leaning && leaning !== k) { leaning.style.removeProperty('--tx'); leaning.style.removeProperty('--ty'); } leaning = k; if (!k) return;
  const b = k.getBoundingClientRect(); k.style.setProperty('--tx', ((e.clientX - b.left) / b.width - .5).toFixed(3)); k.style.setProperty('--ty', ((e.clientY - b.top) / b.height - .5).toFixed(3));
});
root.addEventListener('pointerleave', () => { leaning?.style.removeProperty('--tx'); leaning?.style.removeProperty('--ty'); leaning = null; });
// Works out height data for a list, a few trails at a time, and refreshes each card in place.
const fill = async (list, alive, after) => {
  const q = list.filter(t => !t.profile); if (!q.length) return;
  await Promise.all([0, 1, 2].map(async () => { for (let t; alive() && (t = q.shift());) { try { await d.enrich(t); } catch { continue; } const el = alive() && root.querySelector(`.card[data-id="${t.id}"]`); if (el) el.outerHTML = card(t); } }));
  if (alive()) after?.();
};

// ---------- explore ----------
const F0 = { diff: [], max: 40, gain: 1500, loop: false, sort: 'near' };
const S = { kind: 'hike', f: { ...F0 }, searched: false, scroll: 0, mapMoved: null };
const activeFilters = () => (S.f.max < 40) + (S.f.gain < 1500) + (S.f.sort !== 'near') + S.f.loop;
const visible = () => {
  const v = m.map ? m.view() : { ...settings.view, box: [18.7, 47.6, 19.1, 47.85] }, b = v.box, f = S.f;
  const l = [...d.trails.values()].filter(t => t.src === 'osm' && t.kind === S.kind && t.bbox[0] < b[2] && t.bbox[2] > b[0] && t.bbox[1] < b[3] && t.bbox[3] > b[1]
    && (f.max >= 40 || t.km <= f.max) && (!f.loop || t.loop) && (!f.diff.length || f.diff.includes(t.diff)) && (f.gain >= 1500 || t.gain <= f.gain));
  const near = t => { const n = Math.max(1, Math.floor(t.coords.length / 12)); let x = Infinity; for (let i = 0; i < t.coords.length; i += n) x = Math.min(x, c.hav(t.coords[i], v.center)); return x; };
  const key = { near, short: t => t.km, long: t => -t.km, climb: t => -(t.gain || 0) }[f.sort], k = new Map(l.map(t => [t, key(t)]));
  return l.sort((a, z) => k.get(a) - k.get(z));
};
export const explore = () => {
  let alive = true, limit = 14; const isAlive = () => alive;
  set(h`<div class="top">${c.logo}<label class="search">${icon('explore', 20)}<input id="q" type="search" autocomplete="off" placeholder="${T('Hegy, falu vagy túra', 'Mountain, village or trail')}"></label></div><div id="hits"></div>
  <div class="chips" id="chips"></div><h1 class="count" id="count"></h1><div id="list" class="list"></div><div id="more"></div>`);
  const chips = () => { $('#chips').innerHTML = h`<button class="chip ${activeFilters() ? 'on' : ''}" data-act="filters">${icon('filter', 18)}${T('Szűrők', 'Filters')}${activeFilters() ? ` (${activeFilters()})` : ''}</button>
    ${[['hike', T('Gyalog', 'On foot')], ['bike', T('Kerékpár', 'Bike')]].map(([k, n]) => h`<button class="chip ${S.kind === k ? 'on' : ''}" aria-pressed="${S.kind === k}" data-act="kind" data-k="${k}">${n}</button>`)}<i></i>
    ${Object.entries(c.DIFF).map(([k, n]) => h`<button class="chip ${S.f.diff.includes(k) ? 'on' : ''}" aria-pressed="${S.f.diff.includes(k)}" data-act="diff" data-k="${k}">${n()}</button>`)}`; };
  const list = () => {
    if (!alive) return; const l = visible(), part = l.slice(0, limit);
    $('#count').textContent = S.busy ? T('Túrák keresése…', 'Finding trails…') : l.length ? `${l.length} ${T('túra a térképen', l.length === 1 ? 'trail on the map' : 'trails on the map')}` : '';
    $('#list').innerHTML = S.busy && !l.length ? h`${[1, 2, 3].map(() => h`<div class="card"><div class="art skel" style="height:120px"></div><div class="cbody"><div class="skel line w"></div><div class="skel line"></div></div></div>`)}`
      : l.length ? h`${part.map(card)}` : empty('peak', T('Itt most nincs találat', 'Nothing here right now'), T('Mozgasd a térképet, keress másik helyet, vagy lazíts a szűrőkön.', 'Move the map, search another place, or loosen the filters.'), h`<button class="btn" data-act="area">${T('Keresés ezen a területen', 'Search this area')}</button>`);
    $('#more').innerHTML = l.length > limit ? h`<button class="btn quiet wide" data-act="more">${T('Több túra', 'More trails')}</button>` : '';
    m.whenReady()?.then(() => alive && m.showTrails(l)); fill(part, isAlive);
  };
  const all = () => { list(); if (S.f.diff.length || S.f.gain < 1500 || S.f.sort === 'climb') fill([...d.trails.values()].filter(t => t.src === 'osm' && t.kind === S.kind), isAlive, list); };
  const area = async () => {
    $('#mapbar').innerHTML = ''; S.busy = true; list();
    try { await d.fetchArea(m.view().box, S.kind); } catch { if (alive) c.toast(navigator.onLine ? T('A túraadatbázis most nem válaszol. Próbáld újra egy perc múlva.', 'The trail database is not answering. Try again in a minute.') : T('Nincs internet: a mentett túráidat látod.', 'You are offline: showing stored trails.'), 'bad'); }
    S.busy = false; if (alive) all();
  };
  S.mapMoved = user => { if (!alive) return; list(); if (user) $('#mapbar').innerHTML = m.view().zoom > 8.5 ? h`<button class="btn pop" data-act="area">${icon('explore', 18)}${T('Keresés itt', 'Search here')}</button>` : h`<span class="btn pop">${T('Nagyíts rá egy területre', 'Zoom in to search')}</span>`; };
  Object.assign(actions, {
    area, more: () => { limit += 14; list(); },
    kind: e => { S.kind = e.dataset.k; chips(); all(); if (!visible().length) area(); },
    diff: e => { const k = e.dataset.k, a = S.f.diff; S.f.diff = a.includes(k) ? a.filter(x => x !== k) : [...a, k]; chips(); all(); },
    hit: e => { const p = JSON.parse(e.dataset.at); $('#hits').innerHTML = ''; $('#q').value = e.dataset.name; m.fly(p, 12.5); m.map.once('moveend', () => alive && area()); },
    filters: async () => {
      const f = S.f, ok = await ui.openDialog(T('Szűrők', 'Filters'), h`<fieldset><legend>${T('Rendezés', 'Sort by')}</legend>${[['near', T('Legközelebbi', 'Closest')], ['short', T('Legrövidebb', 'Shortest')], ['long', T('Leghosszabb', 'Longest')], ['climb', T('Legtöbb emelkedő', 'Most ascent')]].map(([k, n]) => h`<label class="opt"><input type="radio" name="sort" value="${k}" ${f.sort === k ? 'checked' : ''}>${n}</label>`)}</fieldset>
      <label class="range"><span>${T('Leghosszabb táv', 'Longest distance')}</span><output id="o1"></output><input type="range" name="max" min="2" max="40" value="${f.max}"></label>
      <label class="range"><span>${T('Legtöbb emelkedő', 'Most ascent')}</span><output id="o2"></output><input type="range" name="gain" min="50" max="1500" step="50" value="${f.gain}"></label>
      <label class="sw"><input type="checkbox" name="loop" ${f.loop ? 'checked' : ''}><i></i><span>${T('Csak körtúrák', 'Loops only')}</span></label>
      <div class="row end"><button class="btn quiet" value="clear">${T('Törlés', 'Clear')}</button><button class="btn" value="ok">${T('Mutasd', 'Show trails')}</button></div>`, el => {
        const o = () => { const a = $('[name=max]', el).value, b = $('[name=gain]', el).value; $('#o1', el).textContent = a >= 40 ? T('bármennyi', 'any') : dist(+a).join(' '); $('#o2', el).textContent = b >= 1500 ? T('bármennyi', 'any') : elev(+b).join(' '); }; el.oninput = o; o();
      });
      if (ok === 'clear') S.f = { ...F0 }; else if (ok === 'ok') { const q = n => $(`#dlg [name=${n}]`); S.f = { ...f, sort: $('#dlg [name=sort]:checked').value, max: +q('max').value, gain: +q('gain').value, loop: q('loop').checked }; }
      if (ok && alive) { chips(); all(); }
    },
  });
  let turn = 0; const ask = c.debounce(async q => {
    const my = ++turn; if (q.length < 2) return $('#hits').innerHTML = '';
    const low = q.toLowerCase(), local = [...d.trails.values()].filter(t => t.name.toLowerCase().includes(low)).slice(0, 4);
    const row = p => h`${local.map(t => h`<a class="hit" href="#/trail/${t.id}">${ui.mark(t) || icon('plan', 20)}<span>${ui.title(t)}<small>${dist(t.km).join(' ')}</small></span></a>`)}${p.map(x => h`<button class="hit" data-act="hit" data-at="${JSON.stringify(x.at)}" data-name="${x.name}">${icon('locate', 20)}<span>${x.name}<small>${x.sub}</small></span></button>`)}`;
    $('#hits').innerHTML = row([]);
    try { const p = await d.places(q, m.view().center); if (alive && my === turn) $('#hits').innerHTML = p.length || local.length ? row(p) : h`<p class="note">${T('Nincs ilyen hely.', 'No such place.')}</p>`; } catch { /* local results stay */ }
  }, 260);
  $('#q').oninput = e => ask(e.target.value.trim()); $('#q').onfocus = () => c.phone() && ui.setSnap('full');
  chips(); all(); $('#view').scrollTop = S.scroll;
  m.whenReady()?.then(() => { if (!alive) return; m.showRoute(null); all(); if (!visible().length) area(); });
  return () => { alive = false; S.scroll = root.scrollTop; S.mapMoved = null; $('#mapbar').innerHTML = ''; m.hot(null); };
};
export const mapMoved = u => S.mapMoved?.(u);

// ---------- saving ----------
actions.save = async e => {
  const id = e.dataset.id, t = await d.getTrail(id), now = new Set(user.saved[id] || []);
  const ok = await ui.openDialog(T('Mentés listába', 'Save to list'), h`${lists().map(l => h`<label class="opt"><input type="checkbox" name="l" value="${l.id}" ${now.has(l.id) || (!now.size && l.id === 'fav') ? 'checked' : ''}>${l.name}</label>`)}
    <label class="field">${T('Új lista', 'New list')}<input name="new" maxlength="40" placeholder="${T('Például: Téli túrák', 'For example: Winter hikes')}"></label><div class="row end"><button class="btn" value="ok">${T('Mentés', 'Save')}</button></div>`);
  if (ok !== 'ok') return;
  const pick = [...document.querySelectorAll('#dlg [name=l]:checked')].map(x => x.value), name = $('#dlg [name=new]').value.trim();
  if (name) { const l = { id: c.uid('l'), name }; user.lists.push(l); pick.push(l.id); }
  if (pick.length) { user.saved[id] = pick; c.db.put('trails', id, t).catch(() => {}); } else delete user.saved[id];
  c.saveUser(); document.querySelectorAll(`[data-act=save][data-id="${id}"]`).forEach(b => { b.classList.toggle('on', pick.length > 0); b.setAttribute('aria-pressed', pick.length > 0); });
  c.toast(pick.length ? T('Elmentve', 'Saved') : T('Kivéve a listákból', 'Removed from lists'), 'good');
};

// ---------- whole map areas for offline use ----------
let loading = false;
actions.areadl = async () => {
  if (loading) return c.toast(T('Már fut egy letöltés', 'A download is already running'));
  if (!navigator.onLine) return c.toast(T('A letöltéshez internet kell', 'You need internet to download'), 'bad');
  await m.whenReady(); const box = m.flatBox(), p = d.areaTiles(box);
  if (p.map.length > 1500) { if (c.phone()) ui.setSnap('peek'); return c.toast(T('Ez túl nagy terület. Nagyíts rá a térképen, majd próbáld újra.', 'This area is too large. Zoom in on the map and try again.'), 'bad'); }
  const ok = await ui.openDialog(T('Terület letöltése', 'Download area'), h`<p>${T('A térképen most látható terület és a benne lévő túrák internet nélkül is meglesznek.', 'The area now on the map and its trails will work without internet.')}</p><label class="field">${T('Név', 'Name')}<input name="n" maxlength="40" value="${T('Saját terület', 'My area')}"></label><p class="note">${T('Becsült méret', 'Estimated size')}: ${c.num(p.map.length * .03 + p.dem.length * .11)} MB</p><div class="row end"><button class="btn" value="ok">${icon('down', 18)}${T('Letöltés', 'Download')}</button></div>`);
  if (ok !== 'ok') return; const name = $('#dlg [name=n]').value.trim() || T('Saját terület', 'My area');
  loading = true; const bar = document.createElement('div'); bar.className = 'toast load'; bar.textContent = T('Letöltés…', 'Downloading…'); $('#toasts').append(bar);
  try { const n = await d.saveArea(c.uid('z'), name, box, x => { bar.style.setProperty('--p', x * 100 + '%'); bar.textContent = `${name}: ${Math.round(x * 100)}%`; }); c.toast(T(`Kész, ${n} túrával. Internet nélkül is használható.`, `Done, with ${n} trails. Ready to use offline.`), 'good'); if (location.hash.startsWith('#/saved')) refresh(); }
  catch (e) { c.toast(e.name === 'QuotaExceededError' ? T('Nincs elég hely az eszközön', 'Not enough space on this device') : T('A letöltés megszakadt. Ami már megvan, nem töltődik le újra.', 'Download interrupted. Finished parts are kept.'), 'bad'); }
  bar.remove(); loading = false;
};
actions.areago = e => { if (c.phone()) ui.setSnap('peek'); m.fit(user.areas[e.dataset.id].box); };
actions.areadel = async e => { const id = e.dataset.id; if (await ui.confirmBox(T('Törlöd ezt a területet?', 'Delete this area?'), T('A térképe internet nélkül nem lesz elérhető.', 'Its map will no longer work without internet.'), T('Törlés', 'Delete'))) { await d.dropArea(id); refresh(); } };

// ---------- sharing: own routes travel inside the link itself ----------
const pack = l => { let o = '', a = 0, b = 0; const e = v => { v = v < 0 ? ~(v << 1) : v << 1; while (v >= 32) { o += String.fromCharCode((32 | v & 31) + 63); v >>= 5; } o += String.fromCharCode(v + 63); }; for (const p of l) { const y = Math.round(p[1] * 1e5), x = Math.round(p[0] * 1e5); e(y - a); e(x - b); a = y; b = x; } return o; };
const unpack = s => { const o = []; let i = 0, a = 0, b = 0; const n = () => { let r = 0, k = 0, x; do { x = s.charCodeAt(i++) - 63; r |= (x & 31) << k; k += 5; } while (x >= 32); return r & 1 ? ~(r >> 1) : r >> 1; }; while (i < s.length) { a += n(); b += n(); o.push([b / 1e5, a / 1e5]); } return o; };
export const shared = async (name, line) => {
  try { const co = unpack(decodeURIComponent(line)).filter(p => Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 85); if (co.length < 2) throw 0; const t = d.custom(c.uid('c'), decodeURIComponent(name).slice(0, 80), co, 'shared'); d.trails.set(t.id, t); location.replace('#/trail/' + t.id); }
  catch { c.toast(T('Hibás megosztási link', 'This share link is broken'), 'bad'); go('explore'); }
};
const share = async t => {
  const cum = c.cumul(t.coords), n = Math.min(250, t.coords.length), base = location.href.split('#')[0];
  const url = base + (t.src === 'osm' ? '#/trail/' + t.id : `#/r/${encodeURIComponent(t.name)}/${encodeURIComponent(pack(Array.from({ length: n }, (_, i) => c.along(t.coords, cum, t.km * i / (n - 1)))))}`);
  try { if (navigator.share) await navigator.share({ title: ui.title(t), url }); else { await navigator.clipboard.writeText(url); c.toast(T('Link a vágólapon', 'Link copied'), 'good'); } } catch (e) { if (e.name !== 'AbortError') c.toast(T('Nem sikerült megosztani', 'Could not share'), 'bad'); }
};

// ---------- trail page ----------
export const trail = id => {
  let alive = true, ch = null, t = null;
  set(h`<div class="art skel" style="height:190px"></div><div class="pad"><div class="skel line w"></div><div class="skel line"></div></div>`);
  (async () => {
    try { t = await d.getTrail(id); if (!t) throw new Error('missing'); await m.whenReady(); if (!alive) return; m.showRoute(t.coords, { draw: true }); await d.enrich(t); } catch (e) { console.warn(e); if (alive && !t?.profile) return set(empty('peak', T('Ez a túra most nem érhető el', 'This trail is not available right now'), T('Ellenőrizd a kapcsolatot, majd próbáld újra.', 'Check your connection, then try again.'), h`<a class="btn" href="#/explore">${T('Vissza a térképhez', 'Back to the map')}</a>`)); }
    if (!alive) return;
    const rv = user.reviews[id], own = t.src !== 'osm', off = user.offline[id];
    set(h`<div class="hero"><canvas id="rib"></canvas><button class="round" data-act="back" aria-label="${T('Vissza', 'Back')}">${icon('back')}</button><span class="row"><button class="round" data-act="share" aria-label="${T('Megosztás', 'Share')}">${icon('share', 20)}</button><button class="round ${isSaved(id) ? 'on' : ''}" data-act="save" data-id="${id}" aria-label="${T('Mentés', 'Save')}">${icon('saved', 20)}</button></span></div>
    <div class="pad"><h1 class="name">${ui.mark(t)}<span>${ui.title(t)}</span></h1><p class="meta"><b class="diff ${t.diff}">${c.DIFF[t.diff]()}</b><span>${t.loop ? T('Körtúra', 'Loop') : T('Egyirányú', 'One way')}</span><span>${T('kb.', 'about')} ${c.dur(t.time)}</span>${user.done[id] ? h`<span class="ok">${icon('check', 16)}${T('Teljesítve', 'Completed')}</span>` : ''}</p>
    ${ui.facts(t)}
    <div class="cta"><a class="btn hot" href="#/record/${id}">${icon('record', 20)}${T('Indulás', 'Navigate')}</a><button class="btn quiet" data-act="offline" id="off">${icon(off ? 'check' : 'down', 20)}<span>${off ? T('Letöltve', 'Downloaded') : T('Letöltés', 'Download')}</span></button></div>
    <section><h2>${T('Szintprofil', 'Elevation')}</h2><p class="note">${elev(t.min).join(' ')} – ${elev(t.max).join(' ')}</p><div class="chart" id="chart"></div>${ui.gradeKey()}<button class="btn quiet wide" data-act="flip">${icon('swap', 18)}${T('Irány megfordítása', 'Reverse direction')}</button><button class="btn quiet wide" data-act="tour">${icon('play', 18)}${T('Bejárás 3D-ben', 'Fly over in 3D')}</button></section>
    <section id="wx"><h2>${T('Időjárás az úton', 'Weather on the trail')}</h2><div class="skel" style="height:110px"></div></section>
    <section id="poi"><h2>${T('Az út mentén', 'Along the way')}</h2><div class="skel line w"></div></section>
    <section id="ph" hidden></section>
    <section><h2>${T('Saját értékelés', 'Your review')}</h2>${rv ? h`<p class="stars">${[1, 2, 3, 4, 5].map(i => h`<i class="${i <= rv.stars ? 'on' : ''}">${icon('star', 20)}</i>`)}<small>${c.day(rv.at)}</small></p><p class="rv">${rv.text}</p>` : h`<p class="note">${T('Csak te látod.', 'Only you can see it.')}</p>`}<button class="btn quiet" data-act="review">${rv ? T('Módosítás', 'Edit') : T('Értékelés írása', 'Write a review')}</button></section>
    <section class="links"><a href="https://www.google.com/maps/dir/?api=1&destination=${t.coords[0][1].toFixed(6)},${t.coords[0][0].toFixed(6)}" target="_blank" rel="noopener noreferrer">${icon('car')}<span>${T('Útvonal a kiindulóponthoz', 'Directions to the start')}</span>${icon('chevron', 18)}</a>
    <button data-act="gpx">${icon('file')}<span>${T('GPX letöltése (Garmin, Coros, Suunto)', 'Download GPX (Garmin, Coros, Suunto)')}</span>${icon('chevron', 18)}</button><button data-act="print">${icon('print')}<span>${T('Térkép nyomtatása', 'Print map')}</span>${icon('chevron', 18)}</button><button data-act="edit">${icon('plan')}<span>${T('Saját útvonal ebből', 'Make my own route from this')}</span>${icon('chevron', 18)}</button><button data-act="done">${icon('check')}<span>${user.done[id] ? T('Mégsem teljesítettem', 'Mark as not completed') : T('Teljesítettem', 'Mark as completed')}</span>${icon('chevron', 18)}</button>${own ? h`<button data-act="deltrail">${icon('trash')}<span>${T('Útvonal törlése', 'Delete route')}</span>${icon('chevron', 18)}</button>` : ''}</section>
    <p class="note src">${own ? '' : h`${T('Útvonaladat', 'Route data')}: © <a href="https://www.openstreetmap.org/relation/${id.slice(1)}" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>. `}${T('A nehézség és az idő számított becslés.', 'Difficulty and time are calculated estimates.')}</p></div>`);
    const cum = c.cumul(t.coords); ribbon($('#rib'), t); ch = ui.chart($('#chart'), t, km => m.cursor(c.along(t.coords, cum, km)));
    conditions(t); along(t); gallery(t);
  })();
  const conditions = async t => {
    const top = t.profile.indexOf(Math.max(...t.profile)), peak = c.along(t.coords, c.cumul(t.coords), t.km * top / (t.profile.length - 1)), el = () => alive && $('#wx');
    try {
      const [a, b] = await Promise.all([d.weather(t.coords[0], t.profile[0]), d.weather(peak, t.max)]); if (!el()) return;
      const w = d.wx(a.current.weather_code), D = a.daily, late = new Date(Date.now() + t.time * 6e4), sunset = D.sunset[0].slice(11, 16);
      const nowThere = new Date(Date.now() + a.utc_offset_seconds * 1000).toISOString().slice(0, 16), left = (Date.parse(D.sunset[0] + 'Z') - Date.parse(nowThere + 'Z')) / 6e4;
      el().innerHTML = h`<h2>${T('Időjárás az úton', 'Weather on the trail')}</h2>${a.stale ? h`<p class="note">${T('Mentett adat', 'Stored data')}: ${c.day(a.stale)}</p>` : ''}<div class="wx">${icon(w[0], 52)}<div><b>${c.temp(a.current.temperature_2m)}</b><span>${w[1]}</span></div><dl><div><dt>${T('Tetőn', 'At the top')}</dt><dd>${c.temp(b.current.temperature_2m)}</dd></div><div><dt>${T('Széllökés', 'Gusts')}</dt><dd>${c.num(b.current.wind_gusts_10m * ui.unit())} ${c.imperial() ? 'mph' : 'km/h'}</dd></div><div><dt>${T('Hó', 'Snow')}</dt><dd>${c.num((b.current.snow_depth || 0) * (c.imperial() ? 39.37 : 100))} ${c.imperial() ? 'in' : 'cm'}</dd></div><div><dt>${T('Napnyugta', 'Sunset')}</dt><dd>${sunset}</dd></div></dl></div>
      ${left < t.time ? h`<p class="warn">${T(`Ha most indulsz, nem érsz a végére napnyugta (${sunset}) előtt. Vigyél lámpát, vagy indulj holnap.`, `If you leave now you will not finish before sunset (${sunset}). Take a light, or go tomorrow.`)}</p>` : ''}
      <ol class="days">${D.time.map((x, i) => h`<li><span>${i ? c.day(x + 'T12:00', { weekday: 'short' }) : T('ma', 'today')}</span>${icon(d.wx(D.weather_code[i])[0], 26)}<b>${c.temp(D.temperature_2m_max[i])}</b><small>${c.temp(D.temperature_2m_min[i])}</small><em>${D.precipitation_probability_max[i] ?? 0}%</em></li>`)}</ol><p class="note src">Open-Meteo.com</p>`;
    } catch { if (el()) el().innerHTML = h`<h2>${T('Időjárás az úton', 'Weather on the trail')}</h2><p class="note">${T('Most nem érhető el előrejelzés.', 'No forecast available right now.')}</p>`; }
  };
  const along = async t => {
    const N = { water: [T('víz', 'water'), 'water'], view: [T('kilátás', 'viewpoint'), 'view'], shelter: [T('esőház vagy menedék', 'shelter or hut'), 'shelter'], parking: [T('parkoló', 'parking'), 'parking'], peak: [T('csúcs', 'peak'), 'peak'], food: [T('étkezés', 'food'), 'food'] };
    try {
      const p = await d.pois(t); if (!alive) return; m.showPois(p); const cum = c.cumul(t.coords);
      const l = p.map(x => ({ ...x, km: c.nearest(t.coords, cum, x.at).at })).filter(x => x.type !== 'parking' || x.km < 1 || t.km - x.km < 1).sort((a, b) => a.km - b.km);
      $('#poi').innerHTML = h`<h2>${T('Az út mentén', 'Along the way')}</h2>${l.length ? h`<ul class="poi">${l.slice(0, 24).map(x => h`<li><button data-act="poi" data-at="${JSON.stringify(x.at)}">${icon(N[x.type][1], 22)}<span>${x.name || N[x.type][0]}${x.name ? h`<small>${N[x.type][0]}</small>` : ''}</span><b>${dist(x.km).join(' ')}</b></button></li>`)}</ul>` : h`<p class="note">${T('Nincs ismert forrás, kilátó vagy pihenőhely 180 méteren belül.', 'No known water, viewpoint or shelter within 180 metres.')}</p>`}`;
    } catch { if (alive) $('#poi').innerHTML = h`<h2>${T('Az út mentén', 'Along the way')}</h2><p class="note">${T('Most nem tölthető be.', 'Could not be loaded right now.')}</p>`; }
  };
  const gallery = async t => { try { const p = await d.photos(t); if (!alive || !p.length) return; const e = $('#ph'); e.hidden = false; e.innerHTML = h`<h2>${T('Fotók a környékről', 'Photos nearby')}</h2><div class="shots">${p.map(x => h`<a href="${x.page}" target="_blank" rel="noopener noreferrer"><img src="${x.src}" loading="lazy" decoding="async" alt="${T('Fotó a környékről', 'Photo from the area')}"><small>${x.by} ${x.lic}, Wikimedia Commons</small></a>`)}</div>`; } catch { /* optional */ } };
  Object.assign(actions, {
    share: () => share(t), poi: e => { if (c.phone()) ui.setSnap('half'); m.fly(JSON.parse(e.dataset.at), 15.5); },
    flip: async () => { await d.flip(t); refresh(); },
    gpx: () => { const cum = c.cumul(t.coords), n = t.profile.length - 1; c.download(ui.title(t).replace(/[\\/:*?"<>|]/g, '') + '.gpx', d.toGpx(ui.title(t), t.coords, cum.map(x => t.profile[Math.min(n, Math.round(x / t.km * n))])), 'application/gpx+xml'); },
    tour: () => { if (c.phone()) ui.setSnap('peek'); $('#mapbar').innerHTML = h`<button class="btn pop" data-act="stoptour">${icon('stop', 18)}${T('Leállítás', 'Stop')}</button>`; m.startTour(t.coords, () => { $('#mapbar').innerHTML = ''; }); }, stoptour: () => m.stopTour(),
    offline: async () => {
      if (user.offline[id]) { if (await ui.confirmBox(T('Letöltés törlése?', 'Remove download?'), T('A térkép ezen a túrán internet nélkül nem lesz elérhető.', 'The map for this trail will no longer work without internet.'), T('Törlés', 'Remove'))) { await d.dropOffline(t); if (alive) $('#off').innerHTML = h`${icon('down', 20)}<span>${T('Letöltés', 'Download')}</span>`; } return; }
      const b = $('#off'); if (b.disabled) return; b.disabled = true; b.classList.add('prog');
      try { await d.saveOffline(t, p => { b.style.setProperty('--p', p * 100 + '%'); b.lastElementChild.textContent = Math.round(p * 100) + '%'; }); b.innerHTML = h`${icon('check', 20)}<span>${T('Letöltve', 'Downloaded')}</span>`; c.toast(T('Internet nélkül is használható', 'Ready to use offline'), 'good'); }
      catch { b.innerHTML = h`${icon('down', 20)}<span>${T('Újra', 'Retry')}</span>`; c.toast(T('A letöltés megszakadt. Ami már megvan, nem töltődik le újra.', 'Download interrupted. Finished parts are kept.'), 'bad'); }
      b.disabled = false; b.classList.remove('prog');
    },
    review: async () => {
      const o = user.reviews[id] || { stars: 4, text: '' };
      const ok = await ui.openDialog(T('Értékelés', 'Review'), h`<fieldset class="rate"><legend>${T('Hány csillag?', 'How many stars?')}</legend>${[5, 4, 3, 2, 1].map(i => h`<input type="radio" name="s" id="s${i}" value="${i}" ${o.stars === i ? 'checked' : ''}><label for="s${i}" aria-label="${i}">${icon('star', 34)}</label>`)}</fieldset><label class="field">${T('Milyen volt az út?', 'How was the trail?')}<textarea name="x" rows="4" maxlength="1000">${o.text}</textarea></label><div class="row end">${user.reviews[id] ? h`<button class="btn quiet" value="del">${T('Törlés', 'Delete')}</button>` : ''}<button class="btn" value="ok">${T('Mentés', 'Save')}</button></div>`);
      if (!ok) return; if (ok === 'del') delete user.reviews[id]; else user.reviews[id] = { stars: +$('#dlg [name=s]:checked').value, text: $('#dlg [name=x]').value.trim(), at: Date.now() };
      c.saveUser(); c.db.put('trails', id, t).catch(() => {}); if (alive) refresh();
    },
    done: () => { user.done[id] ? delete user.done[id] : user.done[id] = Date.now(); c.saveUser(); c.db.put('trails', id, t).catch(() => {}); refresh(); },
    deltrail: async () => { if (!await ui.confirmBox(T('Törlöd ezt az útvonalat?', 'Delete this route?'), T('Nem vonható vissza.', 'This cannot be undone.'), T('Törlés', 'Delete'))) return; if (user.offline[id]) await d.dropOffline(t); await sy.markGone(id); await c.db.del('trails', id); d.trails.delete(id); delete user.saved[id]; delete user.reviews[id]; delete user.done[id]; c.saveUser(); go('saved'); },
    edit: () => { const cum = c.cumul(t.coords), n = Math.max(2, Math.min(9, Math.round(t.km / 2) + 1)); P = { pts: [], legs: [], kind: t.kind, snap: true, name: '' }; for (let i = 0; i < n; i++) { const a = t.km * i / (n - 1); P.pts.push(c.along(t.coords, cum, a)); if (i) { const b = t.km * (i - 1) / (n - 1); P.legs.push([c.along(t.coords, cum, b), ...t.coords.filter((_, k) => cum[k] > b && cum[k] < a), c.along(t.coords, cum, a)]); } } go('plan'); },
    print: async () => {
      m.fit(t.bbox, { duration: 0, pitch: 0, bearing: 0 }); await new Promise(k => m.map.once('idle', k)); const img = await m.snapshot();
      $('#print').innerHTML = h`<h1>${ui.title(t)}</h1><p>${dist(t.km).join(' ')} · ↑ ${elev(t.gain).join(' ')} · ↓ ${elev(t.loss).join(' ')} · ${c.dur(t.time)}</p><img src="${img}" alt=""><div>${ui.art(t, 120)}</div><p>© OpenStreetMap, OpenFreeMap · Ridgeline</p>`; await $('#print img').decode().catch(() => {}); print();
    },
  });
  return () => { alive = false; ch?.stop(); m.stopTour(); m.cursor(null); if (m.map) { m.showPois([]); m.showRoute(null); } $('#mapbar').innerHTML = ''; };
};
export let refresh = () => {}; export const setRefresh = f => { refresh = f; };

// ---------- route planner ----------
let P = { pts: [], legs: [], kind: 'hike', snap: true, name: '' };
export const plan = () => {
  let alive = true, ch = null, busy = 0, run = 0, chain = Promise.resolve();
  const coords = () => P.legs.flatMap((l, i) => i ? l.slice(1) : l);
  const sync = async () => {
    const my = ++run, co = coords(); m.showPts(P.pts); m.showRoute(co, { zoom: false }); ch?.stop(); ch = null;
    const box = $('#sum'); if (!box) return;
    $('#tools').hidden = !P.pts.length;
    if (co.length < 2) { box.innerHTML = empty('plan', P.pts.length ? T('Bökj a következő pontra', 'Tap the next point') : T('Bökj a térképre a kezdéshez', 'Tap the map to begin'), T('Az útvonal ösvényekhez igazodik. Annyi pontot tehetsz le, amennyit szeretnél.', 'The route follows trails. Add as many points as you like.'), P.pts.length ? '' : h`<button class="btn quiet" data-act="import">${icon('file', 18)}${T('GPX megnyitása', 'Open a GPX file')}</button>`); return; }
    const t = d.custom('tmp', '', co, 'custom', P.kind);
    try { t.id = c.uid('t'); await enrichTemp(t); } catch { if (alive && my === run) box.innerHTML = h`<p class="note">${T('Az útvonal megvan, de a magasságok most nem tölthetők be.', 'The route is set, but heights could not be loaded.')}</p>`; return; }
    if (!alive || my !== run) return;
    box.innerHTML = h`${ui.facts(t)}<p class="meta"><b class="diff ${t.diff}">${c.DIFF[t.diff]()}</b><span>${T('kb.', 'about')} ${c.dur(t.time)}</span>${busy ? h`<span>${T('tervezés…', 'routing…')}</span>` : ''}</p><div class="chart" id="chart"></div>${ui.gradeKey()}<button class="btn hot wide" data-act="saveroute">${T('Útvonal mentése', 'Save route')}</button>`;
    const cum = c.cumul(co); ch = ui.chart($('#chart'), t, km => m.cursor(c.along(co, cum, km)));
  };
  const leg = async (a, b) => { if (!P.snap) return [a, b]; try { return await d.route(a, b, P.kind); } catch { c.toast(T('Itt nem találtam ösvényt, egyenes vonal lett.', 'No path found here, so it is a straight line.'), 'bad'); return [a, b]; } };
  const add = p => {
    const mine = P; busy++; $('#busy').hidden = false; P.pts.push(p); m.showPts(P.pts);
    chain = chain.then(async () => { const i = mine.pts.indexOf(p); if (i > 0) { const l = await leg(mine.legs.at(-1)?.at(-1) || mine.pts[i - 1], p); if (mine.pts.includes(p)) { mine.legs.push(l); if (i === 1) mine.pts[0] = l[0]; mine.pts[i] = l.at(-1); } } }).finally(() => { busy--; if (alive && $('#busy')) { $('#busy').hidden = !busy; if (mine === P) sync(); } });
  };
  set(h`<div class="pad"><header class="head"><h1>${T('Tervező', 'Route planner')}</h1><span id="busy" class="spin" hidden aria-label="${T('Tervezés', 'Routing')}"></span></header>
  <div class="chips flat">${[['hike', T('Gyalog', 'On foot')], ['bike', T('Kerékpár', 'Bike')]].map(([k, n]) => h`<button class="chip ${P.kind === k ? 'on' : ''}" data-act="pkind" data-k="${k}">${n}</button>`)}<label class="sw"><input type="checkbox" id="snap" ${P.snap ? 'checked' : ''}><i></i><span>${T('Ösvényekhez igazít', 'Follow trails')}</span></label></div>
  <div class="tools" id="tools" hidden>${[['undo', 'undo', T('Vissza', 'Undo')], ['close2', 'loop', T('Kör', 'Loop')], ['oab', 'swap', T('Oda-vissza', 'Out & back')], ['clear', 'trash', T('Töröl', 'Clear')]].map(([a, i, n]) => h`<button data-act="${a}">${icon(i, 22)}<span>${n}</span></button>`)}</div><div id="sum"></div></div>`);
  $('#snap').onchange = e => { P.snap = e.target.checked; };
  const idle = f => () => { if (busy) return c.toast(T('Várj, még tervezek', 'Still routing, one moment')); f(); };
  Object.assign(actions, {
    pkind: e => { P.kind = e.dataset.k; root.querySelectorAll('[data-act=pkind]').forEach(b => b.classList.toggle('on', b === e)); sync(); },
    undo: idle(() => { P.pts.pop(); P.legs.pop(); sync(); }), clear: idle(() => { P = { ...P, pts: [], legs: [] }; sync(); }),
    close2: idle(() => { if (P.pts.length > 2) add(P.pts[0].slice()); else c.toast(T('Körhöz legalább 3 pont kell', 'A loop needs at least 3 points')); }),
    oab: idle(() => { if (!P.legs.length) return; const back = P.legs.slice().reverse().map(l => l.slice().reverse()), pts = P.pts.slice(0, -1).reverse(); P.legs.push(...back); P.pts.push(...pts); sync(); }),
    import: () => pickGpx(), saveroute: idle(async () => {
      const ok = await ui.openDialog(T('Útvonal mentése', 'Save route'), h`<label class="field">${T('Név', 'Name')}<input name="n" required maxlength="80" value="${P.name || T('Saját útvonal', 'My route')}"></label><div class="row end"><button class="btn" value="ok">${T('Mentés', 'Save')}</button></div>`); if (ok !== 'ok') return;
      const t = d.custom(c.uid('c'), $('#dlg [name=n]').value.trim() || T('Saját útvonal', 'My route'), coords(), 'custom', P.kind); await d.enrich(t); await c.db.put('trails', t.id, t); d.trails.set(t.id, t); P = { pts: [], legs: [], kind: P.kind, snap: P.snap, name: '' }; go('trail/' + t.id);
    }),
  });
  m.whenReady()?.then(() => { if (!alive) return; m.setTap(add); sync(); const co = coords(); if (co.length > 1) m.fit(c.bbox(co)); });
  return () => { alive = false; ch?.stop(); if (m.map) { m.setTap(null); m.showPts([]); m.cursor(null); m.showRoute(null); } };
};
// Same maths as a stored trail, without keeping the draft in the database.
const enrichTemp = t => d.enrich(t, false);
const pickGpx = () => c.pickFile('.gpx', async f => { try { const g = d.fromGpx(await f.text()), t = d.custom(c.uid('c'), g.name.slice(0, 80), g.coords, 'gpx'); d.trails.set(t.id, t); await c.db.put('trails', t.id, t); go('trail/' + t.id); } catch { c.toast(T('Ebben a fájlban nincs használható útvonal', 'No usable route in this file'), 'bad'); } });
actions.import = pickGpx;

// ---------- record / navigate ----------
export const record = id => {
  let alive = true, stop = () => {}, t = null, ch = null, follow = true, zoomed = false;
  const rec = r.rec;
  const idle = async () => {
    if (id) t = await d.getTrail(id).catch(() => null); if (t) await d.enrich(t).catch(() => {}); await m.whenReady(); if (!alive) return;
    if (t) m.showRoute(t.coords, { draw: true });
    set(h`<div class="pad"><header class="head">${t ? h`<button class="round" data-act="back" aria-label="${T('Vissza', 'Back')}">${icon('back')}</button>` : ''}<h1>${t ? ui.title(t) : T('Rögzítés', 'Record')}</h1></header>${t?.profile ? h`${ui.facts(t)}<div class="chart" id="chart"></div>` : h`<p class="lead">${T('Indíts szabad rögzítést, vagy válassz egy túrát a Felfedezésben, és kövesd a vonalát.', 'Start a free recording, or pick a trail in Explore and follow its line.')}</p>`}
    <button class="start" data-act="start">${icon('record', 34)}<span>${T('Start', 'Start')}</span></button>
    <p class="note">${T('Tartsd nyitva az appot: a böngésző kikapcsolt képernyőnél leállíthatja a GPS-t. A képernyőt ébren tartjuk.', 'Keep the app open: browsers can stop GPS when the screen is off. We keep the screen awake.')}</p>${t ? h`<button class="btn quiet wide" data-act="sim">${icon('play', 18)}${T('Próba szimulált GPS-szel', 'Try with simulated GPS')}</button>` : ''}</div>`);
    if (t?.profile) { const cum = c.cumul(t.coords); ch = ui.chart($('#chart'), t, km => m.cursor(c.along(t.coords, cum, km))); }
  };
  const live = async () => {
    await m.whenReady(); if (!alive) return; t = rec.trail; ch?.stop(); ch = null; m.cursor(null); m.hikeMode(true); if (t) { m.showRoute(t.coords, { zoom: false }); d.enrich(t).catch(() => {}); }
    const cell = (k, n) => h`<div><dt>${n}</dt><dd id="${k}">–</dd></div>`;
    set(h`<div class="pad live"><p class="state" id="st"></p><dl class="facts big">${cell('v-km', T('Megtett táv', 'Distance'))}${cell('v-t', T('Idő', 'Time'))}${cell('v-up', T('Emelkedő', 'Ascent'))}</dl><dl class="facts">${cell('v-pace', T('Tempó', 'Pace'))}${t ? h`${cell('v-left', T('Hátra', 'Remaining'))}${cell('v-upleft', T('Még fel', 'Climb left'))}` : cell('v-ele', T('Magasság', 'Elevation'))}</dl>
    <div class="cta"><button class="btn" data-act="pause" id="pz"></button><button class="btn danger" data-act="finish">${icon('stop', 20)}${T('Befejezés', 'Finish')}</button></div>${t?.profile ? h`<div class="chart" id="chart"></div>` : ''}<button class="btn quiet wide" data-act="where">${icon('share', 18)}${T('Hol vagyok? Helyzet küldése', 'Send my current position')}</button>${rec.simulated ? h`<button class="btn quiet wide" data-act="drift">${T('Letérés szimulálása', 'Simulate leaving the route')}</button>` : ''}</div>`);
    if (t?.profile) ch = ui.chart($('#chart'), t);
    ui.setSnap('half'); state(); paint(); zoomed = false; m.showDone(rec.pts.map(p => [p[0], p[1]])); if (rec.here) { m.showMe(rec.here); m.follow(rec.here, 15.5); zoomed = true; }
  };
  const put = (k, v) => { const e = $('#' + k); if (e) e.innerHTML = v; };
  const state = () => {
    if (!$('#pz')) return; $('#pz').innerHTML = rec.paused ? h`${icon('play', 20)}${T('Folytatás', 'Resume')}` : h`${icon('pause', 20)}${T('Szünet', 'Pause')}`;
    $('#st').innerHTML = rec.simulated ? T('Szimulált GPS', 'Simulated GPS') : rec.paused ? T('Szünetel', 'Paused') : rec.here ? T('Rögzítés', 'Recording') : rec.error === 1 ? T('A helyadat le van tiltva', 'Location is blocked') : T('GPS-jel keresése…', 'Looking for GPS…'); $('#st').className = 'state ' + (rec.paused ? '' : 'on');
  };
  const paint = () => {
    put('v-km', pair(dist(rec.km))); put('v-t', c.clock(rec.sec || 0)); put('v-up', pair(elev(rec.gain)));
    const per = rec.km * ui.unit(); put('v-pace', per > .05 ? h`${c.clock(rec.moving / per)}<small>/${c.imperial() ? 'mi' : 'km'}</small>` : '–');
    if (t) { put('v-left', pair(dist(Math.max(0, t.km - rec.at)))); if (t.profile) { const n = t.profile.length - 1, rest = t.profile.slice(Math.min(n, Math.round(rec.at / t.km * n))); put('v-upleft', pair(elev(d.climb(rest).gain))); } } else if (rec.ele.length) put('v-ele', pair(elev(rec.ele.at(-1))));
  };
  const hud = () => { const e = $('#hud'); e.hidden = !(rec.on && rec.off); if (!e.hidden) e.innerHTML = h`${icon('record', 26)}<span><b>${T('Letértél az útvonalról', 'You are off route')}</b>${T('Távolság a vonaltól', 'Distance to the line')}: ${elev(rec.offBy * 1000).join(' ')}</span>`; };
  let was = rec.on, painted = 0;
  stop = r.onRec(k => {
    if (!alive) return; if (rec.on !== was) { was = rec.on; if (rec.on) live(); return; }
    if (!rec.on) return;
    if (k === 'move' && rec.here) { m.showMe(rec.here); if (Date.now() - painted > 400) { painted = Date.now(); m.showDone(rec.pts.map(p => [p[0], p[1]])); if (t?.profile) ch?.put(rec.at); if (follow) { m.follow(rec.here, zoomed ? undefined : 15.5); zoomed = true; } } }
    if (k === 'move') { hud(); if ($('#st') && !$('#st').dataset.ok) { $('#st').dataset.ok = 1; state(); } } if (k === 'state') state(); paint();
  });
  Object.assign(actions, {
    start: () => r.start(t), sim: () => r.start(t, true), pause: r.pause, drift: () => { rec.drift = !rec.drift; }, refollow: () => { follow = true; $('#mapbar').innerHTML = ''; },
    where: async () => { if (!rec.here) return c.toast(T('Még nincs GPS-jel', 'No GPS signal yet')); const url = `https://www.openstreetmap.org/?mlat=${rec.here[1].toFixed(5)}&mlon=${rec.here[0].toFixed(5)}#map=16/${rec.here[1].toFixed(5)}/${rec.here[0].toFixed(5)}`; try { if (navigator.share) await navigator.share({ title: T('Itt vagyok', 'I am here'), url }); else { await navigator.clipboard.writeText(url); c.toast(T('Link a vágólapon', 'Link copied'), 'good'); } } catch { /* cancelled */ } },
    finish: async () => { if (!await ui.confirmBox(T('Befejezed a túrát?', 'Finish this hike?'), T('A felvétel bekerül a naplódba.', 'The recording goes into your log.'), T('Befejezés', 'Finish'), false)) return; const a = await r.finish(); if (a) go('activity/' + a.id); else { c.toast(T('Nem volt mit menteni', 'There was nothing to save')); go('explore'); } },
  });
  dragged = () => { if (rec.on && follow) { follow = false; $('#mapbar').innerHTML = h`<button class="btn pop" data-act="refollow">${icon('locate', 18)}${T('Kövess', 'Follow me')}</button>`; } };
  rec.on ? live() : idle();
  return () => { alive = false; stop(); ch?.stop(); dragged = () => {}; $('#hud').hidden = true; $('#mapbar').innerHTML = ''; if (m.map) { m.hikeMode(false); m.cursor(null); m.showRoute(null); m.showDone(null); } };
};
export let dragged = () => {};

// ---------- finished activity ----------
export const activity = id => {
  let alive = true, ch = null, a = null;
  (async () => {
    a = await c.db.get('activities', id); await m.whenReady(); if (!alive) return; if (!a) return go('profile'); m.showRoute(a.coords, { draw: true });
    if (a.profile.length < a.coords.length) try { // heights that could not be read without signal are filled in later
      const e = await Promise.all(a.coords.map(d.elevAt)); Object.assign(a, { profile: e, gain: d.climb(e).gain }); await c.db.put('activities', a.id, a); if (!alive) return;
    } catch { /* still offline */ }
    const cum = c.cumul(a.coords), n = Math.max(2, Math.min(200, a.profile.length)), shape = { id: a.id, km: cum.at(-1) || .001, profile: a.profile.length > 1 ? Array.from({ length: n }, (_, i) => a.profile[Math.round(i / (n - 1) * (a.profile.length - 1))]) : null };
    if (shape.profile) { shape.min = Math.min(...shape.profile); shape.max = Math.max(...shape.profile); }
    set(h`<div class="hero">${shape.profile ? h`<canvas id="rib"></canvas>` : ui.art(shape, 170)}<button class="round" data-act="back" aria-label="${T('Vissza', 'Back')}">${icon('back')}</button></div><div class="pad"><h1 class="name"><span>${a.name}</span></h1><p class="meta"><span>${c.day(a.began)}</span>${a.simulated ? h`<span>${T('Szimulált GPS', 'Simulated GPS')}</span>` : ''}</p><dl class="facts"><div><dt>${T('Táv', 'Distance')}</dt><dd>${pair(dist(a.km))}</dd></div><div><dt>${T('Idő', 'Time')}</dt><dd>${c.clock(a.sec)}</dd></div><div><dt>${T('Emelkedő', 'Ascent')}</dt><dd>${pair(elev(a.gain))}</dd></div></dl>${shape.profile ? h`<div class="chart" id="chart"></div>${ui.gradeKey()}` : ''}
    <section class="links"><button data-act="agpx">${icon('file')}<span>${T('GPX letöltése', 'Download GPX')}</span>${icon('chevron', 18)}</button><button data-act="aroute">${icon('plan')}<span>${T('Mentés útvonalként', 'Save as a route')}</span>${icon('chevron', 18)}</button><button data-act="adel">${icon('trash')}<span>${T('Túra törlése', 'Delete activity')}</span>${icon('chevron', 18)}</button></section></div>`);
    if (shape.profile) ribbon($('#rib'), { ...shape, coords: a.coords }); if (shape.profile) ch = ui.chart($('#chart'), shape, km => m.cursor(c.along(a.coords, cum, km)));
  })();
  Object.assign(actions, {
    agpx: () => c.download(a.name.replace(/[\\/:*?"<>|]/g, '') + '.gpx', d.toGpx(a.name, a.coords, a.profile, a.times), 'application/gpx+xml'),
    aroute: async () => { const t = d.custom(c.uid('c'), a.name, a.coords, 'custom'); d.trails.set(t.id, t); await c.db.put('trails', t.id, t); go('trail/' + t.id); },
    adel: async () => { if (await ui.confirmBox(T('Törlöd ezt a túrát?', 'Delete this activity?'), T('Nem vonható vissza.', 'This cannot be undone.'), T('Törlés', 'Delete'))) { await sy.markGone(id); await c.db.del('activities', id); dispatchEvent(new Event('rl-change')); go('profile'); } },
  });
  return () => { alive = false; ch?.stop(); if (m.map) { m.cursor(null); m.showRoute(null); } };
};

// ---------- saved ----------
let tab = 'fav';
export const saved = () => {
  let alive = true;
  const draw = async enter => {
    const tabs = [...lists().map(l => [l.id, l.name]), ['offline', T('Letöltött', 'Downloaded')], ['own', T('Saját útvonalak', 'My routes')], ['done', T('Teljesített', 'Completed')]]; if (!tabs.some(x => x[0] === tab)) tab = 'fav';
    const ids = tab === 'offline' ? Object.keys(user.offline) : tab === 'done' ? Object.keys(user.done) : tab === 'own' ? (await c.db.all('trails')).filter(t => t.src !== 'osm').map(t => t.id) : Object.keys(user.saved).filter(i => user.saved[i].includes(tab));
    const l = (await Promise.all(ids.map(i => d.getTrail(i).catch(() => null)))).filter(Boolean); if (!alive) return;
    const areas = Object.entries(user.areas || {}), custom = user.lists.some(x => x.id === tab && x.id !== 'fav');
    set(h`<div class="pad"><header class="head"><h1>${T('Mentett', 'Saved')}</h1><button class="btn quiet" data-act="import">${icon('file', 18)}GPX</button></header></div><div class="chips">${tabs.map(([k, n]) => h`<button class="chip ${tab === k ? 'on' : ''}" aria-pressed="${tab === k}" data-act="tab" data-k="${k}">${n}</button>`)}</div>${tab === 'offline' ? h`<div class="pad offl"><p class="state ${navigator.serviceWorker?.controller ? 'on' : ''}">${navigator.serviceWorker?.controller ? T('Az app internet nélkül is megnyílik', 'The app opens without internet') : T('Az offline mód előkészítése…', 'Preparing offline mode…')}</p><div class="links">${areas.map(([id, a]) => h`<div>${icon('layers')}<button data-act="areago" data-id="${id}">${a.name}<small>${c.num(a.bytes / 1e6, 1)} MB, ${a.trails} ${T('túra', 'trails')}</small></button><button class="round" data-act="areadel" data-id="${id}" aria-label="${T('Törlés', 'Delete')}">${icon('trash', 20)}</button></div>`)}</div><button class="btn hot wide" data-act="areadl">${icon('down', 18)}${T('Látható terület letöltése', 'Download the visible area')}</button></div>` : ''}
    <div class="list">${l.length ? l.map(card) : tab === 'offline' && areas.length ? '' : empty(tab === 'offline' ? 'down' : tab === 'own' ? 'plan' : 'saved', { offline: T('Nincs letöltött túra', 'No downloads yet'), own: T('Nincs saját útvonalad', 'No routes yet'), done: T('Még nem jelöltél teljesítettnek túrát', 'No completed trails yet') }[tab] || T('Ez a lista még üres', 'This list is empty'), tab === 'offline' ? T('Nyiss meg egy túrát, és bökj a Letöltésre. Így térerő nélkül is lesz térképed.', 'Open a trail and tap Download to have its map without signal.') : tab === 'own' ? T('Rajzolj egyet a Tervezőben, vagy nyiss meg egy GPX-fájlt.', 'Draw one in the planner or open a GPX file.') : T('A túrák könyvjelzőjével tehetsz ide útvonalat.', 'Use the bookmark on a trail to add it here.'), h`<a class="btn" href="#/${tab === 'own' ? 'plan' : 'explore'}">${tab === 'own' ? T('Tervező', 'Planner') : T('Felfedezés', 'Explore')}</a>`)}</div>${custom ? h`<div class="pad"><button class="btn quiet" data-act="dellist">${icon('trash', 18)}${T('Lista törlése', 'Delete list')}</button></div>` : ''}`, enter);
    m.whenReady()?.then(() => { if (alive) { m.showTrails(l); if (l.length) m.fit(l.reduce((b, t) => [Math.min(b[0], t.bbox[0]), Math.min(b[1], t.bbox[1]), Math.max(b[2], t.bbox[2]), Math.max(b[3], t.bbox[3])], [180, 90, -180, -90])); } }); fill(l, () => alive);
  };
  Object.assign(actions, { tab: e => { tab = e.dataset.k; draw(true); }, dellist: async () => { if (!await ui.confirmBox(T('Törlöd a listát?', 'Delete this list?'), T('A benne lévő túrák megmaradnak a térképen.', 'Its trails stay on the map.'), T('Törlés', 'Delete'))) return; user.lists = user.lists.filter(l => l.id !== tab); for (const k in user.saved) { user.saved[k] = user.saved[k].filter(x => x !== tab); if (!user.saved[k].length) delete user.saved[k]; } c.saveUser(); tab = 'fav'; draw(true); } });
  draw(true); return () => { alive = false; m.hot(null); };
};

// ---------- sync ----------
const syncText = e => ({ net: T('Nincs kapcsolat. Magától újrapróbálja.', 'No connection. It will try again by itself.'), token: T('A GitHub-kulcs érvénytelen vagy lejárt. Csatlakoztasd újra.', 'The GitHub key is invalid or expired. Connect again.'), scope: T('A kulcsból hiányzik a „gist” engedély.', 'The key is missing the "gist" permission.'), pass: T('Más a szinkronjelszó, mint a másik eszközön.', 'The sync password differs from your other device.'), limit: T('A GitHub most sok kérést kapott, később újrapróbálja.', 'GitHub is limiting requests, it will try again later.') }[e] || T('A szinkron most nem sikerült. Magától újrapróbálja.', 'Sync failed just now. It will try again by itself.'));
export const drawSync = () => {
  const e = $('#sync'), s = sy.state; if (!e) return;
  e.innerHTML = s.on ? h`<p class="state ${s.error ? '' : 'on'}">${s.busy ? T('Szinkronizálás…', 'Syncing…') : s.error ? syncText(s.error) : T('Minden szinkronban', 'Everything is in sync')}</p><p class="note">${s.at ? `${T('Utoljára', 'Last')}: ${new Date(s.at).toLocaleString(settings.lang === 'hu' ? 'hu-HU' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' })}` : ''}${s.loading ? h`<br>${T('Térkép letöltése', 'Downloading map')}: ${s.loading}` : ''}</p><div class="cta"><button class="btn quiet" data-act="syncnow">${T('Szinkron most', 'Sync now')}</button><button class="btn quiet" data-act="syncoff">${T('Leválasztás', 'Disconnect')}</button></div>`
    : h`<p class="note">${T('Amit a gépen tervezel, megjelenik a telefonon, a térképével együtt. Az adataid titkosítva, a saját ingyenes GitHub-fiókodban tárolódnak.', 'What you plan on the computer appears on the phone, with its map. Your data is encrypted and kept in your own free GitHub account.')}</p><button class="btn hot wide" data-act="syncon">${T('Szinkron beállítása', 'Set up sync')}</button>`;
  e.insertAdjacentHTML('beforeend', h`<label class="sw"><input type="checkbox" id="amap" ${sy.autoMaps() ? 'checked' : ''}><i></i><span>${T('Mentett és saját túrák térképének automatikus letöltése', 'Download maps of saved and own routes automatically')}</span></label>`);
  $('#amap').onchange = x => { settings.autoMaps = x.target.checked; c.saveSettings(); sy.sync(); };
};
Object.assign(actions, {
  syncnow: () => sy.sync(), syncoff: async () => { if (await ui.confirmBox(T('Leválasztod ezt az eszközt?', 'Disconnect this device?'), T('A túráid itt is megmaradnak, csak nem frissülnek tovább.', 'Your hikes stay here, they just stop updating.'), T('Leválasztás', 'Disconnect'))) { await sy.disconnect(); drawSync(); } },
  syncon: async () => {
    let token = '', msg = '';
    for (;;) {
      const ok = await ui.openDialog(T('Szinkron beállítása', 'Set up sync'), h`<ol class="steps"><li>${T('Nyisd meg a GitHubot, és görgess le a zöld „Generate token” gombhoz. Lejáratnak a „No expiration” a legkényelmesebb.', 'Open GitHub and scroll down to the green "Generate token" button. "No expiration" is the most convenient.')} <a href="https://github.com/settings/tokens/new?scopes=gist&amp;description=Ridgeline" target="_blank" rel="noopener noreferrer">${T('GitHub megnyitása', 'Open GitHub')}</a></li><li>${T('Másold ide a kapott kulcsot.', 'Paste the key here.')}</li><li>${T('Adj meg egy jelszót. A másik eszközön ugyanezt írd be.', 'Choose a password. Use the same one on your other device.')}</li></ol>${msg ? h`<p class="warn">${msg}</p>` : ''}
        <label class="field">${T('GitHub-kulcs', 'GitHub key')}<input name="tk" type="password" required autocomplete="off" autocapitalize="off" spellcheck="false" value="${token}"></label><label class="field">${T('Szinkronjelszó (legalább 8 karakter)', 'Sync password (at least 8 characters)')}<input name="pw" type="password" required minlength="8" autocomplete="off"></label><p class="note">${T('Ha elfelejted a jelszót, a feltöltött adat nem olvasható vissza. Az eszközeiden lévő túrák megmaradnak.', 'If you forget the password, the uploaded copy cannot be read. Hikes on your devices stay.')}</p><div class="row end"><button class="btn hot" value="ok">${T('Csatlakozás', 'Connect')}</button></div>`);
      if (ok !== 'ok') return; token = $('#dlg [name=tk]').value.trim(); const pw = $('#dlg [name=pw]').value;
      c.toast(T('Csatlakozás…', 'Connecting…'));
      try { await sy.connect(token, pw); c.toast(T('A szinkron működik', 'Sync is working'), 'good'); return drawSync(); } catch (e) { console.warn(e); msg = syncText(e.message); }
    }
  },
});

// ---------- profile ----------
export const profile = () => {
  let alive = true, heat = false, acts = [];
  const seg = (k, o) => h`<div class="seg" role="group">${o.map(([v, n]) => h`<button data-act="setting" data-k="${k}" data-v="${v}" aria-pressed="${settings[k] === v}" class="${settings[k] === v ? 'on' : ''}">${n}</button>`)}</div>`;
  (async () => {
    acts = (await c.db.all('activities')).sort((a, b) => b.began - a.began); if (!alive) return; const real = acts.filter(a => !a.simulated);
    const sum = k => real.reduce((a, x) => a + x[k], 0), mon = x => { const q = new Date(x); q.setHours(0, 0, 0, 0); q.setDate(q.getDate() - (q.getDay() + 6) % 7); return q; };
    const w0 = mon(Date.now()), weeks = Array.from({ length: 8 }, (_, i) => { const s = new Date(w0); s.setDate(s.getDate() - (7 - i) * 7); return { s, km: 0 }; }); real.forEach(a => { const w = weeks.find(w => +w.s === +mon(a.began)); if (w) w.km += a.km; }); const top = Math.max(1, ...weeks.map(w => w.km));
    set(h`<div class="pad"><header class="head"><h1>${T('Napló', 'Your log')}</h1></header><p class="total"><b data-n="${sum('km') * ui.unit()}" data-d="1">${dist(sum('km'))[0]}</b><span>${dist(0)[1]} ${T('eddig', 'so far')}</span></p><dl class="facts"><div><dt>${T('Túra', 'Hikes')}</dt><dd>${real.length}</dd></div><div><dt>${T('Emelkedő', 'Ascent')}</dt><dd>${pair(elev(sum('gain')))}</dd></div><div><dt>${T('Mozgásban', 'Moving')}</dt><dd>${c.num(sum('moving') / 3600, 1)}<small>${T('óra', 'h')}</small></dd></div></dl>
    <section><h2>${T('Elmúlt 8 hét', 'Last 8 weeks')}</h2><div class="weeks">${weeks.map((w, i) => h`<div><b>${w.km ? dist(w.km)[0] : ''}</b><i style="height:${w.km / top * 90}px;--i:${i}"></i><span>${c.day(w.s, { month: 'numeric', day: 'numeric' })}</span></div>`)}</div></section>
    <section><h2>${T('Túráid', 'Your hikes')}</h2>${acts.length ? h`<div class="links">${acts.slice(0, 50).map(a => h`<a href="#/activity/${a.id}">${icon('record')}<span>${a.name}<small>${c.day(a.began)}, ${dist(a.km).join(' ')}${a.simulated ? ', ' + T('szimulált', 'simulated') : ''}</small></span>${icon('chevron', 18)}</a>`)}</div><button class="btn quiet wide" data-act="heat">${icon('layers', 18)}${T('Összes nyomvonalam a térképen', 'All my tracks on the map')}</button>` : empty('record', T('Az első túrád ide kerül', 'Your first hike goes here'), T('Rögzíts egy sétát, és itt látod a számait.', 'Record a walk to see its numbers here.'), h`<a class="btn" href="#/record">${T('Rögzítés', 'Record')}</a>`)}</section>
<section><h2>${T('Szinkron: gép és telefon', 'Sync: computer and phone')}</h2><div id="sync"></div></section>
    <section class="sets"><h2>${T('Beállítások', 'Settings')}</h2><div><span>${T('Nyelv', 'Language')}</span>${seg('lang', [['hu', 'Magyar'], ['en', 'English']])}</div><div><span>${T('Mértékegység', 'Units')}</span>${seg('units', [['km', 'km'], ['mi', 'mi']])}</div><div><span>${T('Megjelenés', 'Appearance')}</span>${seg('theme', [['auto', T('Auto', 'Auto')], ['light', T('Világos', 'Light')], ['dark', T('Sötét', 'Dark')]])}</div><label class="sw"><input type="checkbox" id="voice" ${settings.voice ? 'checked' : ''}><i></i><span>${T('Hangos figyelmeztetés, ha letérek', 'Spoken alert when I leave the route')}</span></label></section>
    <section><h2>${T('Adataid', 'Your data')}</h2><p class="note">${T('Szinkron nélkül minden csak ezen az eszközön van. Egy fájlba mentett másolat mindig jól jön.', 'Without sync everything is only on this device. A copy saved to a file is always useful.')}</p><div class="cta"><button class="btn quiet" data-act="backup">${T('Mentés fájlba', 'Save to file')}</button><button class="btn quiet" data-act="restore">${T('Visszatöltés', 'Restore')}</button></div></section></div>`);
    drawSync(); ui.countUp(root); $('#voice').onchange = e => { settings.voice = e.target.checked; c.saveSettings(); };
  })();
  Object.assign(actions, {
    setting: e => { settings[e.dataset.k] = e.dataset.v; c.saveSettings(); applySettings(); refresh(); },
    heat: () => { heat = !heat; m.showHeat(heat ? acts.map(a => a.coords) : []); if (heat) { if (c.phone()) ui.setSnap('half'); m.fit(c.bbox(acts.flatMap(a => a.coords))); } },
    backup: async () => c.download(`ridgeline-${new Date().toLocaleDateString('sv')}.json`, JSON.stringify({ app: 'ridgeline', v: 1, user: { ...user, offline: {}, areas: {} }, activities: await c.db.all('activities'), trails: (await c.db.all('trails')).filter(t => t.src !== 'osm') }), 'application/json'),
    restore: () => c.pickFile('.json', async f => { try {
      const b = JSON.parse(await f.text()), u = b.user, okId = x => typeof x === 'string' && /^[a-z0-9]+$/i.test(x); if (b.app !== 'ridgeline' || !Array.isArray(u?.lists)) throw 0;
      for (const l of u.lists) if (okId(l.id) && !user.lists.some(x => x.id === l.id)) user.lists.push({ id: l.id, name: String(l.name) });
      for (const k in u.saved || {}) if (okId(k)) user.saved[k] = [...new Set([...(user.saved[k] || []), ...u.saved[k]])];
      for (const s of ['done', 'reviews']) for (const k in u[s] || {}) if (okId(k)) user[s][k] ??= u[s][k];
      const good = x => okId(x?.id) && Array.isArray(x.coords) && x.coords.length > 1 && x.coords.every(p => isFinite(p[0]) && isFinite(p[1]));
      for (const a of (b.activities || []).filter(good)) await c.db.put('activities', a.id, a);
      for (const t of (b.trails || []).filter(good)) { await c.db.put('trails', t.id, t); d.trails.set(t.id, t); }
      c.saveUser(); c.toast(T('Visszatöltve', 'Restored'), 'good'); refresh();
    } catch { c.toast(T('Ez nem Ridgeline-mentés', 'This is not a Ridgeline backup'), 'bad'); } }),
  });
  return () => { alive = false; if (m.map) m.showHeat([]); };
};
export let applySettings = () => {}; export const setApply = f => { applySettings = f; };
