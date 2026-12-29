// One map instance shared by every screen.
import { settings, saveSettings, along, cumul, bearing, bbox, calm, phone, T, toast, debounce } from './core.js';
import { DEM } from './data.js';

export let map;
const LINE = '#FF1F2D', empty = { type: 'FeatureCollection', features: [] };
const line = (coords, props = {}) => ({ type: 'Feature', properties: props, geometry: { type: 'LineString', coordinates: coords } });
const dot = (at, props = {}) => ({ type: 'Feature', properties: props, geometry: { type: 'Point', coordinates: at } });
let ready, shown = [], routeNow = null, tour = null, onPick = () => {}, onMove = () => {}, onTap = null, pad = 0;
export const setTap = f => { onTap = f; map?.getCanvas().classList.toggle('cross', !!f); };
export const whenReady = () => ready;
const src = (id, data) => map.getSource(id)?.setData(data);

const RASTER = {
  topo: { tiles: ['a', 'b', 'c'].map(s => `https://${s}.tile.opentopomap.org/{z}/{x}/{y}.png`), maxzoom: 17, attribution: '© OpenTopoMap (CC-BY-SA)' },
  sat: { tiles: ['https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/{z}/{y}/{x}.jpg'], maxzoom: 14, attribution: 'Sentinel-2 cloudless by EOX (Copernicus Sentinel data 2020)' },
};
const style = async () => {
  let s;
  try { s = await (await fetch('https://tiles.openfreemap.org/styles/liberty')).json(); } catch { s = { version: 8, sources: {}, layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#F1F3EE' } }] }; } // routes and GPS still work on a plain ground
  const paint = { background: ['background-color', '#F1F3EE'], park: ['fill-color', '#D5E6CB'], landcover_wood: ['fill-color', '#BCD6AE'], landcover_grass: ['fill-color', '#DCE9CB'], water: ['fill-color', '#A9D3E6'] };
  s.layers = s.layers.filter(l => !/poi_r|one_way|road_shield_us|natural_earth/.test(l.id));
  s.layers.forEach(l => {
    const p = paint[l.id]; if (p) l.paint = { ...l.paint, [p[0]]: p[1] };
    if (l.id === 'landcover_wood') l.paint['fill-opacity'] = .75;
    if (l.type === 'line' && /path|track/.test(l.id)) l.paint = { ...l.paint, 'line-color': '#9A7350' };
  });
  skin = s.layers.filter(l => !/shield/.test(l.id)).flatMap(l => Object.entries(night(l)).map(([p, v]) => [l.id, p, l.paint?.[p], v]));
  s.sources.dem = { type: 'raster-dem', tiles: [DEM], encoding: 'terrarium', tileSize: 256, maxzoom: 12, attribution: 'Terrain Tiles (AWS Open Data)' };
  s.sources.ground = { ...s.sources.dem, attribution: '' }; // terrain keeps its own copy so shading stays sharp
  for (const [k, v] of Object.entries(RASTER)) s.sources[k] = { type: 'raster', tileSize: 256, ...v };
  s.sources.marks = { type: 'raster', tileSize: 256, maxzoom: 17, tiles: ['https://tile.waymarkedtrails.org/hiking/{z}/{x}/{y}.png'], attribution: 'Waymarked Trails' };
  for (const id of ['trails', 'route', 'done', 'heat', 'pois', 'me', 'pts', 'cursor']) s.sources[id] = { type: 'geojson', data: empty, ...(id === 'route' ? { lineMetrics: true } : {}) };
  s.sources.starts = { type: 'geojson', data: empty, cluster: true, clusterRadius: 38, clusterMaxZoom: 13 };
  const at = s.layers.findIndex(l => l.type === 'line'), round = { 'line-cap': 'round', 'line-join': 'round' };
  s.layers.splice(at < 0 ? s.layers.length : at, 0, { id: 'shade', type: 'hillshade', source: 'dem', paint: { 'hillshade-exaggeration': .42, 'hillshade-shadow-color': '#3C4A5E', 'hillshade-highlight-color': '#fff' } });
  s.layers.push(
    ...Object.keys(RASTER).map(id => ({ id, type: 'raster', source: id, layout: { visibility: 'none' } })),
    { id: 'marks', type: 'raster', source: 'marks', layout: { visibility: 'none' } },
    { id: 'heat', type: 'line', source: 'heat', layout: round, paint: { 'line-color': LINE, 'line-width': 5, 'line-opacity': .35 } },
    { id: 'trails', type: 'line', source: 'trails', layout: round, paint: { 'line-color': '#0B0B0D', 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 1.2, 14, 3], 'line-opacity': .5 } },
    { id: 'trail-hot', type: 'line', source: 'trails', filter: ['==', ['get', 'id'], ''], layout: round, paint: { 'line-color': LINE, 'line-width': 5 } },
    { id: 'trail-hit', type: 'line', source: 'trails', paint: { 'line-color': '#000', 'line-opacity': 0, 'line-width': 18 } },
    { id: 'route-case', type: 'line', source: 'route', layout: round, paint: { 'line-color': LINE, 'line-width': 24, 'line-blur': 20, 'line-opacity': .8 } },
    { id: 'route', type: 'line', source: 'route', layout: round, paint: { 'line-color': LINE, 'line-width': 5 } },
    { id: 'route-core', type: 'line', source: 'route', layout: round, paint: { 'line-color': '#fff', 'line-width': 1.6 } },
    { id: 'done', type: 'line', source: 'done', layout: round, paint: { 'line-color': '#fff', 'line-width': 6 } },
    { id: 'starts', type: 'circle', source: 'starts', paint: { 'circle-color': '#0B0B0D', 'circle-stroke-color': LINE, 'circle-stroke-width': 3, 'circle-radius': ['case', ['has', 'point_count'], ['step', ['get', 'point_count'], 15, 10, 19, 30, 23], 8] } },
    { id: 'starts-n', type: 'symbol', source: 'starts', filter: ['has', 'point_count'], layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-font': ['Noto Sans Bold'], 'text-size': 13, 'text-allow-overlap': true }, paint: { 'text-color': '#fff' } },
    { id: 'pois', type: 'circle', source: 'pois', paint: { 'circle-radius': 6, 'circle-stroke-width': 2, 'circle-stroke-color': '#0B0B0D', 'circle-color': '#fff' } },
    { id: 'pois-t', type: 'symbol', source: 'pois', minzoom: 12.5, layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': 12, 'text-offset': [0, 1.1], 'text-anchor': 'top', 'text-optional': true }, paint: { 'text-color': '#16243A', 'text-halo-color': '#fff', 'text-halo-width': 1.6 } },
    { id: 'pts', type: 'circle', source: 'pts', paint: { 'circle-radius': 8, 'circle-color': '#fff', 'circle-stroke-color': LINE, 'circle-stroke-width': 4 } },
    { id: 'me-ring', type: 'circle', source: 'me', paint: { 'circle-radius': 20, 'circle-color': LINE, 'circle-opacity': .35 } },
    { id: 'me', type: 'circle', source: 'me', paint: { 'circle-radius': 8, 'circle-color': LINE, 'circle-stroke-color': '#fff', 'circle-stroke-width': 3 } },
    { id: 'cursor', type: 'circle', source: 'cursor', paint: { 'circle-radius': 8, 'circle-color': '#fff', 'circle-stroke-color': LINE, 'circle-stroke-width': 4 } },
  );
  return s;
};

export const initMap = hooks => {
  onPick = hooks.pick; onMove = hooks.move;
  ready = (async () => {
    map = new maplibregl.Map({ container: 'map', style: await style(), ...settings.view, pitch: settings.three ? 50 : 0, maxPitch: 75, attributionControl: false, fadeDuration: 150, pixelRatio: Math.min(devicePixelRatio || 1, 2) });
    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'top-left');
    map.addControl(new maplibregl.ScaleControl({ unit: settings.units === 'mi' ? 'imperial' : 'metric' }), 'top-left');
    // Not 'load': that waits for every tile and may never come without signal.
    await new Promise(ok => map.once('style.load', ok));
    map.on('error', e => { if (navigator.onLine) console.warn('map', e.error?.message); });
    setTimeout(() => { const a = document.querySelector('.maplibregl-ctrl-attrib'); a?.classList.remove('maplibregl-compact-show'); a?.removeAttribute('open'); }, 2500);
    map.on('moveend', debounce(() => { const c = map.getCenter(); settings.view = { center: [c.lng, c.lat], zoom: map.getZoom() }; saveSettings(); }, 400));
    map.on('moveend', e => onMove(!!e.originalEvent));
    map.on('click', async e => {
      if (tour) return stopTour();
      if (onTap) return onTap([e.lngLat.lng, e.lngLat.lat]);
      const box = [[e.point.x - 8, e.point.y - 8], [e.point.x + 8, e.point.y + 8]];
      const f = map.queryRenderedFeatures(box, { layers: ['starts'] })[0] || map.queryRenderedFeatures(box, { layers: ['trail-hit'] })[0];
      if (!f) return;
      if (f.properties.cluster) { const z = await map.getSource('starts').getClusterExpansionZoom(f.properties.cluster_id); map.easeTo({ center: f.geometry.coordinates, zoom: z + .3 }); } else onPick(f.properties.id);
    });
    for (const l of ['starts', 'trail-hit']) { map.on('mouseenter', l, () => map.getCanvas().style.cursor = 'pointer'); map.on('mouseleave', l, () => map.getCanvas().style.cursor = ''); }
    for (const ev of ['mousedown', 'touchstart', 'wheel']) map.on(ev, () => tour && stopTour());
    map.on('dragstart', () => { cancelAnimationFrame(chase); hooks.drag(); });
    if (settings.three) set3d(true, false); setLayer(settings.layer); hooks.ready?.(); toggle('marks', !!settings.marks);
    new ResizeObserver(debounce(() => map.resize(), 60)).observe(document.getElementById('map'));
  })();
  ready.catch(e => { console.error(e); toast(T('A térkép nem töltődött be. Ellenőrizd a kapcsolatot.', 'The map did not load. Check your connection.'), 'bad'); });
  return ready;
};

export const setLayer = id => {
  settings.layer = id; saveSettings(); dress(id === 'night');
  for (const k of Object.keys(RASTER)) map.setLayoutProperty(k, 'visibility', k === id ? 'visible' : 'none');
};
// The black look: every base layer gets a second colour, swapped in place without reloading the map.
let skin = [];
const night = l => {
  const i = l.id, p = l.paint || {};
  if (l.type === 'background') return { 'background-color': '#17171A' };
  if (l.type === 'fill') return p['fill-pattern'] ? { 'fill-opacity': .06 } : { 'fill-color': /water/.test(i) ? '#30323A' : /wood/.test(i) ? '#1B1B1E' : /building/.test(i) ? '#2A2A2F' : /residential/.test(i) ? '#26262B' : '#1F1F23', ...(p['fill-outline-color'] ? { 'fill-outline-color': '#2A2A2F' } : {}) };
  if (l.type === 'fill-extrusion') return { 'fill-extrusion-color': '#3A3A41' };
  if (l.type === 'line') return { 'line-color': /path|track/.test(i) ? '#A6A6AE' : /casing/.test(i) ? '#0B0B0D' : /boundary/.test(i) ? '#7C2B32' : /water|river/.test(i) ? '#454853' : /motorway|trunk|primary/.test(i) ? '#80808A' : /secondary|tertiary/.test(i) ? '#65656E' : '#4A4A52' };
  return l.type === 'symbol' ? { 'text-color': /water/.test(i) ? '#A2A2AE' : '#F4F4F6', 'text-halo-color': '#0B0B0D' } : {};
};
const dress = dark => {
  for (const [id, prop, day, nite] of skin) if (map.getLayer(id)) map.setPaintProperty(id, prop, dark ? nite : day);
  const set = (l, p, v) => map.setPaintProperty(l, p, v);
  set('shade', 'hillshade-shadow-color', dark ? '#000' : '#3C4A5E'); set('shade', 'hillshade-highlight-color', dark ? '#B4B4BE' : '#fff'); set('shade', 'hillshade-accent-color', dark ? '#4A0A10' : '#000'); set('shade', 'hillshade-exaggeration', dark ? .85 : .42);
  set('trails', 'line-color', dark ? '#fff' : '#0B0B0D'); set('done', 'line-color', dark ? '#fff' : '#0B0B0D');
  set('pois-t', 'text-color', dark ? '#fff' : '#0B0B0D'); set('pois-t', 'text-halo-color', dark ? '#0B0B0D' : '#fff');
  map.setSky?.(dark ? { 'sky-color': '#0B0B0D', 'horizon-color': '#8C0A16', 'fog-color': '#16080A', 'sky-horizon-blend': .7, 'horizon-fog-blend': .6, 'fog-ground-blend': .85 } : { 'sky-color': '#C9C9CF', 'horizon-color': '#fff', 'fog-color': '#fff', 'sky-horizon-blend': .7, 'horizon-fog-blend': .6, 'fog-ground-blend': .85 });
};
export const toggle = (id, on) => { settings[id] = on; saveSettings(); map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'); };
// While recording, the map is tilted but has no 3D terrain: with terrain the camera can get stuck under the ground
// when it jumps to a place whose heights are not loaded yet. It also saves battery.
let hiking = false;
const GROUND = { source: 'ground', exaggeration: 1.5 };
export const hikeMode = on => { if (hiking === on || !map) return; hiking = on; map.stop(); map.setTerrain(settings.three && !on ? GROUND : null); if (on) map.jumpTo({ pitch: settings.three ? 48 : 0 }); };
export const is3d = () => hiking ? settings.three : !!map?.getTerrain();
export const set3d = (on, move = true) => {
  settings.three = on; saveSettings();
  map.setTerrain(on && !hiking ? GROUND : null);
  if (move) map.easeTo({ pitch: on ? 60 : 0, bearing: on ? map.getBearing() : 0, duration: calm() ? 0 : 900 });
};

// On phones the sheet covers the lower part of the map; keep content in the visible part.
export const setPad = px => { pad = px; };
const padding = (n = 50) => phone() ? { top: 90, left: 36, right: 60, bottom: Math.min(pad, innerHeight * .62) + 24 } : { top: n, left: n, right: n + 20, bottom: n };
export const fit = (b, o = {}) => map.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: padding(), maxZoom: 15, pitch: is3d() ? 48 : 0, duration: calm() ? 0 : 900, ...o });
export const fly = (at, zoom = 14) => map.easeTo({ center: at, zoom, duration: calm() ? 0 : 900, padding: { top: 0, left: 0, right: 0, bottom: phone() ? Math.min(pad, innerHeight * .6) : 0 } });
// Keeps the hiker in the visible part of the map. Moves in small jumps, because an easing that is restarted
// by every GPS fix leaves the 3D camera at sea level, far below the terrain.
let chase = 0;
export const follow = (at, zoom) => {
  cancelAnimationFrame(chase); map.stop();
  const c = map.getCenter(), from = [c.lng, c.lat], z0 = map.getZoom(), z1 = zoom ?? z0, t0 = performance.now(), far = Math.hypot(at[0] - c.lng, at[1] - c.lat) > .02;
  const bottom = phone() ? Math.min(pad, innerHeight * .6) : 0;
  const step = t => {
    const p = calm() || far ? 1 : Math.max(0, Math.min(1, (t - t0) / 450)), k = p * (2 - p);
    map.jumpTo({ center: [from[0] + (at[0] - from[0]) * k, from[1] + (at[1] - from[1]) * k], zoom: z0 + (z1 - z0) * k, padding: { top: 0, left: 0, right: 0, bottom } });
    if (p < 1) chase = requestAnimationFrame(step);
  };
  chase = requestAnimationFrame(step);
};
export const view = () => { const b = map.getBounds(), c = map.getCenter(); return { box: [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()], center: [c.lng, c.lat], zoom: map.getZoom() }; };

// The area around the middle of the screen, as if seen straight from above (a tilted view reaches to the horizon).
export const flatBox = () => {
  const c = map.getCenter(), e = map.getContainer(), d = 360 / (512 * 2 ** map.getZoom()), w = e.clientWidth * d / 2, t = e.clientHeight * d * Math.cos(c.lat * Math.PI / 180) / 2;
  return [c.lng - w, c.lat - t, c.lng + w, c.lat + t];
};
const paintTrails = () => {
  const list = routeNow ? [] : shown;
  src('trails', { type: 'FeatureCollection', features: list.map(t => line(t.coords, { id: t.id })) });
  src('starts', { type: 'FeatureCollection', features: list.map(t => dot(t.coords[0], { id: t.id })) });
};
export const showTrails = list => { shown = list; paintTrails(); };
export const hot = id => map?.getLayer('trail-hot') && map.setFilter('trail-hot', ['==', ['get', 'id'], id || '']);

let anim = 0;
export const showRoute = (coords, { draw = false, zoom = true } = {}) => {
  stopTour(); cancelAnimationFrame(anim); routeNow = coords?.length > 1 ? coords : null; paintTrails();
  src('route', routeNow ? line(coords) : empty);
  if (!coords?.length) { cursor(null); return; }
  if (!routeNow) return;
  if (zoom) fit(bbox(coords));
  const set = p => { map.setPaintProperty('route', 'line-gradient', p >= 1 ? undefined : ['step', ['line-progress'], LINE, Math.max(.0001, p), 'rgba(0,0,0,0)']); map.setPaintProperty('route-case', 'line-opacity', p * .8); map.setPaintProperty('route-core', 'line-opacity', p); };
  if (!draw || calm()) return set(1);
  const t0 = performance.now() + 250;
  const step = t => { const p = Math.max(0, Math.min(1, (t - t0) / 1100)); set(1 - (1 - p) ** 3); if (p < 1) anim = requestAnimationFrame(step); };
  set(0); anim = requestAnimationFrame(step);
};
export const showDone = c => src('done', c?.length > 1 ? line(c) : empty);
export const showHeat = list => src('heat', { type: 'FeatureCollection', features: list.map(c => line(c)) });
export const showPois = list => src('pois', { type: 'FeatureCollection', features: list.map(p => dot(p.at, p)) });
export const showPts = list => src('pts', { type: 'FeatureCollection', features: list.map(p => dot(p)) });
export const cursor = at => src('cursor', at ? dot(at) : empty);
export const showMe = at => src('me', at ? dot(at) : empty);

// ---------- 3D flyover ----------
export const stopTour = () => { if (!tour) return; cancelAnimationFrame(tour.raf); const end = tour.end; tour = null; cursor(null); end?.(); };
export const startTour = (coords, end) => {
  stopTour(); set3d(true, false);
  if (calm()) { fit(bbox(coords), { pitch: 60 }); return end?.(); }
  const cum = cumul(coords), km = cum.at(-1), ahead = Math.max(.25, km * .06), total = Math.min(40000, Math.max(14000, km * 2600));
  let b = bearing(coords[0], along(coords, cum, ahead * 2)), last = 0, begin = 0;
  const cam = along(coords, cum, 0).slice(), me = tour = { raf: 0, end };
  map.easeTo({ center: coords[0], zoom: 14.2, pitch: 64, bearing: b, duration: 1800, padding: { top: 0, left: 0, right: 0, bottom: phone() ? Math.min(pad, innerHeight * .5) : 0 } });
  const step = t => {
    if (tour !== me) return;
    begin ||= t; const dt = Math.min(60, t - (last || t)); last = t;
    const d = Math.min(1, (t - begin) / total) * km, at = along(coords, cum, d), to = bearing(at, along(coords, cum, Math.min(km, d + ahead)));
    if (d < km - ahead / 2) b += (((to - b + 540) % 360) - 180) * Math.min(1, dt / 1400);
    const k = Math.min(1, dt / 350); cam[0] += (at[0] - cam[0]) * k; cam[1] += (at[1] - cam[1]) * k;
    map.jumpTo({ center: cam, bearing: b }); cursor(at);
    if (d >= km) { stopTour(); fit(bbox(coords), { pitch: 50 }); } else me.raf = requestAnimationFrame(step);
  };
  setTimeout(() => { if (tour === me) me.raf = requestAnimationFrame(step); }, 1850);
};
export const snapshot = () => new Promise(ok => { map.once('render', () => ok(map.getCanvas().toDataURL('image/jpeg', .9))); map.triggerRepaint(); });
