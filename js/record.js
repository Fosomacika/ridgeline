// GPS recording and navigation. Keeps its own state so it survives screen changes and reloads.
import { db, hav, nearest, cumul, along, settings, uid, T, toast, user, saveUser, day } from './core.js';
import { elevAt, climb } from './data.js';
import { title } from './ui.js';

export const rec = { on: false, paused: false, pts: [], km: 0, moving: 0, ele: [], gain: 0, trail: null, off: false, at: 0, acc: null, simulated: false };
let watch = null, lock = null, cum = null, strikes = 0, lastFix = null, timer = null, simT = null, saveAt = 0, listeners = new Set(), audio = null, eleBusy = false;
export const onRec = f => { listeners.add(f); return () => listeners.delete(f); };
const emit = k => listeners.forEach(f => f(k));

const wake = async () => { try { if (rec.on && !rec.paused && document.visibilityState === 'visible') lock = await navigator.wakeLock?.request('screen'); } catch { /* not available */ } };
// iOS stops GPS and the clock while the app is in the background: start listening again on return.
document.addEventListener('visibilitychange', () => { wake(); if (document.visibilityState === 'visible' && rec.on && !rec.simulated) listen(); });

const alarm = text => {
  navigator.vibrate?.([250, 120, 250]);
  try { audio ||= new AudioContext(); audio.resume?.(); [0, .22].forEach(d => { const o = audio.createOscillator(), g = audio.createGain(); o.frequency.value = 740; g.gain.value = .12; o.connect(g).connect(audio.destination); o.start(audio.currentTime + d); o.stop(audio.currentTime + d + .14); }); } catch { /* no sound */ }
  if (settings.voice && window.speechSynthesis) { const u = new SpeechSynthesisUtterance(text); u.lang = settings.lang === 'hu' ? 'hu-HU' : 'en-GB'; speechSynthesis.speak(u); }
};
const stash = force => { if (force || Date.now() - saveAt > 5000) { saveAt = Date.now(); db.put('cache', 'live', { ...rec, trailId: rec.trail?.id, trail: rec.trail }).catch(() => {}); } };

const fix = (p, acc, t = Date.now()) => {
  rec.acc = acc; const here = { p, t };
  if (rec.paused) { lastFix = null; rec.here = p; return emit('move'); }
  rec.here = p;
  if (acc > 60) return emit('move'); // too vague to count
  if (lastFix) {
    const d = hav(lastFix.p, p), dt = (t - lastFix.t) / 1000, floor = Math.max(.004, Math.min(.015, acc / 2500));
    if (d < floor) return emit('move');
    if (!rec.simulated && dt > 0 && d / dt * 3600 > 90) return emit('move'); // GPS jump
    rec.km += d; if (dt < 60) rec.moving += dt;
  }
  lastFix = here; rec.pts.push([p[0], p[1], t]);
  measure();
  if (rec.trail) {
    const n = nearest(rec.trail.coords, cum, p, rec.at || 0), limit = Math.max(.05, Math.min(.1, acc / 1000 * 1.5));
    if (n.off <= limit) { rec.at = n.at; strikes = 0; if (rec.off) { rec.off = false; toast(T('Újra az útvonalon vagy', 'Back on route'), 'good'); } }
    else if (++strikes >= 3 && !rec.off) { rec.off = true; alarm(T('Letértél az útvonalról', 'You are off route')); }
    rec.offBy = n.off;
  }
  stash(); emit('move');
};
// Terrain height is steadier than raw GPS height, and works offline inside a downloaded pack.
const measure = async () => {
  if (eleBusy) return; eleBusy = true;
  try { while (rec.ele.length < rec.pts.length) rec.ele.push(await elevAt(rec.pts[rec.ele.length])); rec.gain = climb(rec.ele).gain; emit('move'); } catch { /* retried on the next fix */ }
  eleBusy = false;
};

const listen = () => {
  if (watch != null) { navigator.geolocation.clearWatch(watch); watch = null; }
  if (rec.simulated) {
    let d = rec.at || 0; clearInterval(simT);
    simT = setInterval(() => { if (rec.paused) return; d += .02; const p = along(rec.trail.coords, cum, d).slice(); if (rec.drift) p[1] += .0014; fix(p, 5); if (d >= rec.trail.km) clearInterval(simT); }, 500);
    return;
  }
  if (!navigator.geolocation) return toast(T('Ez az eszköz nem ad helyadatot', 'No location on this device'), 'bad');
  watch = navigator.geolocation.watchPosition(g => fix([g.coords.longitude, g.coords.latitude], g.coords.accuracy, g.timestamp), e => {
    rec.error = e.code; toast(e.code === 1 ? T('A helyadat le van tiltva a böngészőben', 'Location is blocked in the browser') : T('Nincs GPS-jel, újra próbálom', 'No GPS signal, still trying'), 'bad'); emit('state');
  }, { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 });
};
let tickAt = 0;
const tick = () => { clearInterval(timer); tickAt = Date.now(); timer = setInterval(() => { const now = Date.now(); if (!rec.paused) rec.sec = (rec.sec || 0) + (now - tickAt) / 1000; tickAt = now; emit('tick'); }, 1000); };

export const start = (trail, simulated = false) => {
  // Sound and speech must be unlocked by a tap on iPhone, or the off-route alert would stay silent.
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; audio ||= new AudioContext(); audio.resume?.(); if (settings.voice && window.speechSynthesis) { const q = new SpeechSynthesisUtterance(' '); q.volume = 0; speechSynthesis.speak(q); } } catch { /* no sound */ }
  Object.assign(rec, { on: true, paused: false, pts: [], km: 0, moving: 0, sec: 0, ele: [], gain: 0, trail: trail || null, off: false, at: 0, offBy: 0, acc: null, here: null, error: 0, began: Date.now(), simulated, drift: false });
  cum = trail ? cumul(trail.coords) : null; lastFix = null; strikes = 0;
  listen(); tick(); wake(); stash(true); emit('state');
};
export const pause = () => { rec.paused = !rec.paused; lastFix = null; rec.paused ? lock?.release?.() : wake(); stash(true); emit('state'); };
const quiet = () => { if (watch != null) navigator.geolocation.clearWatch(watch); watch = null; clearInterval(timer); clearInterval(simT); lock?.release?.(); lock = null; };
export const discard = () => { quiet(); rec.on = false; db.del('cache', 'live').catch(() => {}); emit('state'); };
export const finish = async () => {
  quiet(); await measure();
  const a = { id: uid('a'), name: rec.trail ? title(rec.trail) : T('Túra', 'Hike') + ' ' + day(rec.began, { month: 'short', day: 'numeric' }), began: rec.began, sec: rec.sec, moving: rec.moving, km: rec.km, gain: rec.gain, coords: rec.pts.map(p => [p[0], p[1]]), times: rec.pts.map(p => p[2]), profile: rec.ele, trailId: rec.trail?.id || null, simulated: rec.simulated };
  if (a.coords.length < 2) { discard(); return null; }
  await db.put('activities', a.id, a);
  if (rec.trail && !rec.simulated && rec.at > rec.trail.km * .85) { user.done[rec.trail.id] = Date.now(); saveUser(); }
  rec.on = false; await db.del('cache', 'live'); emit('state');
  return a;
};
export const restore = async () => {
  const s = await db.get('cache', 'live').catch(() => null);
  if (!s?.on) return false;
  Object.assign(rec, s, { paused: true, here: s.pts.at(-1)?.slice(0, 2) || null }); cum = rec.trail ? cumul(rec.trail.coords) : null;
  listen(); tick(); emit('state');
  return true;
};
