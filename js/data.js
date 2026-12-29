// Everything that comes from outside: trails (OSM), elevation, weather, routing, places, photos, offline packs.
import { db, hav, cumul, bbox, along, user, saveUser, T, settings } from './core.js';

const J = async (url, opt = {}, ms = 30000) => {
  const r = await fetch(url, { ...opt, signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
};

// ---------- OSM trails ----------
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
const overpass = async q => {
  let err;
  for (const u of OVERPASS) try { return await J(u, { method: 'POST', body: new URLSearchParams({ data: q }) }, 45000); } catch (e) { err = e; }
  throw err;
};

// Joins a relation's ways into continuous lines and returns the longest one.
const stitch = segs => {
  const left = segs.map(s => s.slice()), parts = [], near = (a, b) => hav(a, b) < .06;
  while (left.length) {
    let line = left.shift(), hit = true;
    while (hit) {
      hit = false;
      for (let i = 0; i < left.length; i++) {
        const s = left[i], a = s[0], z = s[s.length - 1], tail = line[line.length - 1];
        if (near(tail, a)) line = line.concat(s);
        else if (near(tail, z)) line = line.concat(s.reverse());
        else if (near(line[0], z)) line = s.concat(line);
        else if (near(line[0], a)) line = s.reverse().concat(line);
        else continue;
        left.splice(i, 1); hit = true; break;
      }
    }
    parts.push(line);
  }
  const len = c => cumul(c).at(-1);
  return parts.sort((a, b) => len(b) - len(a))[0] || [];
};

const parse = el => {
  const t = el.tags || {};
  const coords = stitch((el.members || []).filter(m => m.type === 'way' && m.geometry && !/alternative|approach|excursion|connection/.test(m.role || ''))
    .map(m => m.geometry.filter(Boolean).map(p => [p.lon, p.lat])).filter(c => c.length > 1));
  if (coords.length < 2) return null;
  const km = cumul(coords).at(-1);
  if (km < .8) return null;
  return {
    id: 'r' + el.id, src: 'osm', kind: /bicycle|mtb/.test(t.route) ? 'bike' : 'hike', name: t.name || t.ref || 'OSM ' + el.id,
    ref: t.ref || t.jel || '', symbol: t['osmc:symbol'] || '', from: t.from || '', to: t.to || '', operator: t.operator || '', about: t.description || '',
    coords, km, bbox: bbox(coords), loop: hav(coords[0], coords.at(-1)) < .25,
  };
};

export const trails = new Map();
const keep = t => { if (!t) return null; const old = trails.get(t.id); if (old?.profile) return old; trails.set(t.id, t); return t; };

export const loadSeed = async () => {
  (await db.all('trails').catch(() => [])).forEach(t => trails.set(t.id, t));
  try { (await J('data/seed.json')).elements.map(parse).forEach(keep); } catch (e) { console.warn('seed', e); }
};

export const fetchArea = async (b, kind) => {
  // Keep requests small: at most about 45 x 45 km around the middle of the view.
  const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2, wx = Math.min((b[2] - b[0]) / 2, .3), wy = Math.min((b[3] - b[1]) / 2, .2);
  const f = n => n.toFixed(3), box = [cy - wy, cx - wx, cy + wy, cx + wx].map(f).join(','), key = `area:${kind}:${box}`;
  const hit = await db.get('cache', key).catch(() => null);
  let data = hit && Date.now() - hit.at < 7 * 864e5 ? hit.data : null;
  if (!data) {
    const type = kind === 'bike' ? '^(bicycle|mtb)$' : '^(hiking|foot)$';
    const list = await overpass(`[out:json][timeout:30];rel["route"~"${type}"]["name"](${box});out tags bb 250;`);
    const ids = list.elements.filter(e => e.bounds).map(e => {
      const c = e.bounds; return { id: e.id, size: hav([c.minlon, c.minlat], [c.maxlon, c.maxlat]), far: hav([cx, cy], [(c.minlon + c.maxlon) / 2, (c.minlat + c.maxlat) / 2]) };
    }).filter(e => e.size < (kind === 'bike' ? 45 : 25)).sort((x, y) => x.far - y.far).slice(0, 50).map(e => e.id);
    data = ids.length ? (await overpass(`[out:json][timeout:40];rel(id:${ids.join(',')});out geom;`)).elements.map(parse).filter(Boolean) : [];
    db.put('cache', key, { at: Date.now(), data }).catch(() => {});
  }
  return data.map(keep);
};

export const getTrail = async id => {
  if (trails.has(id)) return trails.get(id);
  const t = await db.get('trails', id).catch(() => null);
  if (t) { trails.set(id, t); return t; }
  if (!/^r\d+$/.test(id)) return null;
  return keep(parse((await overpass(`[out:json][timeout:30];rel(${id.slice(1)});out geom;`)).elements[0] || {}));
};

export const pois = async t => {
  const hit = await db.get('cache', 'poi:' + t.id).catch(() => null); if (hit) return hit;
  const step = Math.max(1, Math.ceil(t.coords.length / 60)), line = t.coords.filter((_, i) => i % step === 0).map(p => p[1].toFixed(5) + ',' + p[0].toFixed(5)).join(',');
  const a = `(around:180,${line})`;
  const r = await overpass(`[out:json][timeout:25];(node["natural"~"^(spring|peak)$"]${a};node["amenity"~"^(drinking_water|shelter|parking|restaurant|cafe)$"]${a};node["tourism"~"^(viewpoint|alpine_hut|wilderness_hut)$"]${a};);out 80;`);
  const type = g => g.natural === 'spring' || g.amenity === 'drinking_water' ? 'water' : g.natural === 'peak' ? 'peak' : g.tourism === 'viewpoint' ? 'view' : g.amenity === 'parking' ? 'parking' : /restaurant|cafe/.test(g.amenity) ? 'food' : 'shelter';
  const out = r.elements.map(e => ({ type: type(e.tags), name: e.tags.name || '', at: [e.lon, e.lat] }));
  db.put('cache', 'poi:' + t.id, out).catch(() => {});
  return out;
};

// ---------- elevation: free Terrarium tiles, decoded on the device ----------
const DZ = 12, tiles = new Map();
export const DEM = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
export const tileAt = (p, z) => {
  const n = 2 ** z, s = Math.sin(p[1] * Math.PI / 180);
  return [(p[0] + 180) / 360 * n, (.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n];
};
const demTile = (x, y) => {
  const k = x + '/' + y;
  if (!tiles.has(k)) {
    if (tiles.size > 40) tiles.delete(tiles.keys().next().value);
    const job = (async () => {
      const r = await fetch(DEM.replace('{z}', DZ).replace('{x}', x).replace('{y}', y), { signal: AbortSignal.timeout(25000) });
      if (!r.ok) throw new Error('DEM ' + r.status);
      const bmp = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
      const c = document.createElement('canvas'); c.width = c.height = 256;
      const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0); bmp.close();
      const d = g.getImageData(0, 0, 256, 256).data, o = new Float32Array(65536);
      for (let i = 0; i < 65536; i++) o[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768;
      return o;
    })();
    job.catch(() => tiles.delete(k)); tiles.set(k, job);
  }
  return tiles.get(k);
};
export const elevAt = async p => {
  const [x, y] = tileAt(p, DZ), t = await demTile(Math.floor(x), Math.floor(y));
  const fx = Math.min(254.999, (x % 1) * 256), fy = Math.min(254.999, (y % 1) * 256), i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j;
  return (t[j * 256 + i] * (1 - u) + t[j * 256 + i + 1] * u) * (1 - v) + (t[j * 256 + 256 + i] * (1 - u) + t[j * 256 + 257 + i] * u) * v;
};
// Counts climbs only once they pass 6 m, so terrain noise does not add up.
export const climb = e => {
  let gain = 0, loss = 0, ref = e[0];
  for (const v of e) { if (v - ref >= 6) { gain += v - ref; ref = v; } else if (ref - v >= 6) { loss += ref - v; ref = v; } }
  return { gain, loss };
};
export const walkTime = (km, gain, loss, kind) => { // DIN 33466 for walking, a simple estimate for bikes
  const a = kind === 'bike' ? km / 15 : km / 4, b = kind === 'bike' ? gain / 600 : gain / 300 + loss / 500;
  return (Math.max(a, b) + Math.min(a, b) / 2) * 60;
};
export const enrich = async (t, keepIt = true) => {
  if (t.profile) return t;
  const cum = cumul(t.coords), n = Math.max(24, Math.min(300, Math.round(t.km * 20)));
  const pts = Array.from({ length: n + 1 }, (_, i) => along(t.coords, cum, t.km * i / n));
  const e = await Promise.all(pts.map(elevAt));
  const s = e.map((_, i) => { const w = e.slice(Math.max(0, i - 1), i + 2); return w.reduce((a, b) => a + b) / w.length; });
  const { gain, loss } = climb(s), score = Math.sqrt(gain * 3.28084 * 2 * t.km * .621371);
  Object.assign(t, { profile: s.map(v => Math.round(v * 10) / 10), gain, loss, min: Math.min(...s), max: Math.max(...s), time: walkTime(t.km, gain, loss, t.kind), diff: score < 50 ? 'easy' : score < 100 ? 'mid' : score < 150 ? 'hard' : 'max' });
  if (keepIt) db.put('trails', t.id, t).catch(() => {});
  return t;
};

export const flip = async t => {
  t.coords = t.coords.slice().reverse(); t.profile = t.profile.slice().reverse(); [t.gain, t.loss] = [t.loss, t.gain];
  const score = Math.sqrt(t.gain * 3.28084 * 2 * t.km * .621371);
  t.time = walkTime(t.km, t.gain, t.loss, t.kind); t.diff = score < 50 ? 'easy' : score < 100 ? 'mid' : score < 150 ? 'hard' : 'max';
  await db.put('trails', t.id, t);
};

// ---------- weather (Open-Meteo) ----------
export const weather = async (p, ele) => {
  const key = `wx:${p[1].toFixed(2)},${p[0].toFixed(2)},${Math.round(ele)}`, hit = await db.get('cache', key).catch(() => null);
  if (hit && Date.now() - hit.at < 36e5) return hit.data;
  try {
    const data = await J(`https://api.open-meteo.com/v1/forecast?latitude=${p[1].toFixed(3)}&longitude=${p[0].toFixed(3)}&elevation=${Math.round(ele)}&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m,wind_gusts_10m,snow_depth&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset,uv_index_max&timezone=auto`);
    db.put('cache', key, { at: Date.now(), data }).catch(() => {});
    return data;
  } catch (e) { if (hit) return { ...hit.data, stale: hit.at }; throw e; }
};
export const wx = c => c === 0 ? ['sun', T('Derült', 'Clear')] : c < 3 ? ['partly', T('Részben felhős', 'Partly cloudy')] : c === 3 ? ['cloud', T('Borult', 'Overcast')] : c < 50 ? ['fog', T('Köd', 'Fog')]
  : c < 60 ? ['rain', T('Szitálás', 'Drizzle')] : c < 70 ? ['rain', T('Eső', 'Rain')] : c < 80 ? ['snow', T('Havazás', 'Snow')] : c < 83 ? ['rain', T('Zápor', 'Showers')] : c < 90 ? ['snow', T('Hózápor', 'Snow showers')] : ['storm', T('Zivatar', 'Thunderstorm')];

// ---------- routing, places, photos ----------
// BRouter knows hiking paths best but can be slow, so a second free router joins in after 4 seconds; the first answer wins.
export const route = async (a, b, kind) => {
  const f = p => p.map(n => n.toFixed(6)).join(',');
  const main = J(`https://brouter.de/brouter?lonlats=${f(a)}|${f(b)}&profile=${kind === 'bike' ? 'trekking' : 'hiking-mountain'}&alternativeidx=0&format=geojson`, {}, 40000).then(r => r.features[0].geometry.coordinates);
  let timer; const gate = new Promise(ok => { timer = setTimeout(ok, 4000); main.catch(ok); });
  const spare = gate.then(() => J(`https://routing.openstreetmap.de/routed-${kind === 'bike' ? 'bike' : 'foot'}/route/v1/driving/${f(a)};${f(b)}?overview=full&geometries=geojson`, {}, 20000)).then(r => r.routes[0].geometry.coordinates);
  spare.catch(() => {});
  const line = await Promise.any([main.then(c => { clearTimeout(timer); return c; }), spare]);
  if (line.length < 2) throw new Error('no route');
  return line.map(c => [c[0], c[1]]);
};
export const places = async (q, c) => (await J(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=6&lat=${c[1].toFixed(2)}&lon=${c[0].toFixed(2)}`, {}, 10000)).features
  .map(f => ({ name: f.properties.name || f.properties.street || '', sub: [f.properties.city, f.properties.county, f.properties.country].filter(Boolean).slice(0, 2).join(', '), at: f.geometry.coordinates })).filter(p => p.name);
export const photos = async t => {
  const key = 'ph:' + t.id, hit = await db.get('cache', key).catch(() => null); if (hit) return hit;
  const m = t.coords[Math.floor(t.coords.length / 2)], r = Math.min(5000, Math.max(800, Math.round(t.km * 300)));
  const d = await J(`https://commons.wikimedia.org/w/api.php?action=query&generator=geosearch&ggscoord=${m[1].toFixed(5)}|${m[0].toFixed(5)}&ggsradius=${r}&ggslimit=24&ggsnamespace=6&prop=imageinfo&iiprop=url|mime|extmetadata&iiextmetadatafilter=Artist|LicenseShortName&iiurlwidth=640&format=json&origin=*`, {}, 15000);
  if (d.error) throw new Error(d.error.code);
  const text = s => new DOMParser().parseFromString(s || '', 'text/html').body.textContent.trim();
  const out = Object.values(d.query?.pages || {}).map(p => p.imageinfo?.[0]).filter(i => i?.mime === 'image/jpeg' && i.thumburl).slice(0, 10)
    .map(i => ({ src: i.thumburl, page: i.descriptionurl, by: text(i.extmetadata?.Artist?.value).slice(0, 60), lic: text(i.extmetadata?.LicenseShortName?.value) }));
  db.put('cache', key, out).catch(() => {});
  return out;
};

// ---------- GPX ----------
export const toGpx = (name, coords, ele, times) => {
  const x = s => String(s).replace(/[<>&"]/g, c => `&#${c.charCodeAt(0)};`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Ridgeline" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>${x(name)}</name><trkseg>${coords.map((c, i) => `<trkpt lat="${c[1].toFixed(6)}" lon="${c[0].toFixed(6)}">${ele?.[i] != null ? `<ele>${ele[i].toFixed(1)}</ele>` : ''}${times?.[i] ? `<time>${new Date(times[i]).toISOString()}</time>` : ''}</trkpt>`).join('')}</trkseg></trk></gpx>`;
};
export const fromGpx = text => {
  const d = new DOMParser().parseFromString(text, 'text/xml');
  if (d.querySelector('parsererror')) throw new Error('gpx');
  const pts = [...d.getElementsByTagName('trkpt')], use = pts.length ? pts : [...d.getElementsByTagName('rtept')];
  const coords = use.map(p => [+p.getAttribute('lon'), +p.getAttribute('lat')]).filter(p => isFinite(p[0]) && isFinite(p[1]));
  if (coords.length < 2) throw new Error('gpx');
  return { name: d.getElementsByTagName('name')[0]?.textContent.trim() || 'GPX', coords };
};
export const custom = (id, name, coords, src, kind = 'hike') => ({ id, src, kind, name, ref: '', symbol: '', coords, km: cumul(coords).at(-1), bbox: bbox(coords), loop: hav(coords[0], coords.at(-1)) < .25 });

// ---------- offline packs ----------
export const PACK = 'rl-offline';
export const cacheKey = url => url.replace(/\/planet\/[^/]+\/(\d+\/\d+\/\d+\.pbf)/, '/planet/$1');
export const packTiles = t => {
  const map = new Set(), dem = new Set(), cum = cumul(t.coords);
  for (let d = 0; d <= t.km + .2; d += .2) {
    const p = along(t.coords, cum, d);
    for (let z = 8; z <= 14; z++) {
      const [x, y] = tileAt(p, z), r = z > 11 ? 1 : 0;
      for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) { const k = `${z}/${Math.floor(x) + i}/${Math.floor(y) + j}`; map.add(k); if (z <= DZ) dem.add(k); }
    }
  }
  return { map: [...map], dem: [...dem] };
};
// A whole map area: every tile from the overview down to walking detail.
export const areaTiles = b => {
  const map = [], dem = [];
  for (let z = 8; z <= 14; z++) {
    const [x0, y0] = tileAt([b[0], b[3]], z).map(Math.floor), [x1, y1] = tileAt([b[2], b[1]], z).map(Math.floor);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) { map.push(`${z}/${x}/${y}`); if (z <= DZ) dem.push(`${z}/${x}/${y}`); }
  }
  return { map, dem };
};
const store = async ({ map, dem }, progress) => {
  const tj = 'https://tiles.openfreemap.org/planet', cache = await caches.open(PACK), tmpl = (await J(tj)).tiles[0];
  await cache.add(tj); await cache.add('https://tiles.openfreemap.org/styles/liberty');
  const fill = (u, k) => { const [z, x, y] = k.split('/'); return u.replace('{z}', z).replace('{x}', x).replace('{y}', y); };
  const jobs = [...map.map(k => fill(tmpl, k)), ...dem.map(k => fill(DEM, k))], total = jobs.length; let done = 0, bytes = 0, failed = 0;
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let u; (u = jobs.pop());) {
      try {
        const key = cacheKey(u); let r = await cache.match(key);
        if (!r) { r = await fetch(u, { signal: AbortSignal.timeout(25000) }); if (r.ok) await cache.put(key, r.clone()); else if (r.status !== 404) failed++; }
        bytes += (await r.arrayBuffer()).byteLength;
      } catch (e) { if (e.name === 'QuotaExceededError') throw e; failed++; }
      progress(++done / total);
    }
  }));
  if (failed > total * .03) throw new Error('incomplete');
  navigator.storage?.persist?.();
  return bytes;
};
// Deletes tiles that no other download still needs.
const release = async p => {
  const cache = await caches.open(PACK), used = new Set(), note = q => { q.map.forEach(k => used.add('m' + k)); q.dem.forEach(k => used.add('d' + k)); };
  for (const id of Object.keys(user.offline)) { const o = await getTrail(id).catch(() => null); if (o) note(packTiles(o)); }
  Object.values(user.areas || {}).forEach(a => note(areaTiles(a.box)));
  for (const k of p.map) if (!used.has('m' + k)) await cache.delete(`https://tiles.openfreemap.org/planet/${k}.pbf`);
  for (const k of p.dem) if (!used.has('d' + k)) await cache.delete(DEM.replace('{z}/{x}/{y}', k));
};
export const saveOffline = async (t, progress) => {
  await enrich(t);
  const bytes = await store(packTiles(t), progress);
  await db.put('trails', t.id, t);
  await Promise.allSettled([pois(t), weather(t.coords[0], t.profile[0])]);
  user.offline[t.id] = { at: Date.now(), bytes }; saveUser();
};
export const dropOffline = async t => { delete user.offline[t.id]; saveUser(); await release(packTiles(t)); };
export const saveArea = async (id, name, box, progress) => {
  await fetchArea(box, 'hike').catch(() => []);
  const bytes = await store(areaTiles(box), progress);
  const inside = [...trails.values()].filter(t => t.bbox[0] < box[2] && t.bbox[2] > box[0] && t.bbox[1] < box[3] && t.bbox[3] > box[1]);
  for (const t of inside) { await enrich(t).catch(() => {}); await db.put('trails', t.id, t); }
  (user.areas ||= {})[id] = { name, box, bytes, trails: inside.length, at: Date.now() }; saveUser();
  return inside.length;
};
export const dropArea = async id => { const a = user.areas[id]; delete user.areas[id]; saveUser(); await release(areaTiles(a.box)); };