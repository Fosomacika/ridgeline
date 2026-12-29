// A small 3D model of a trail: the real route, raised to its real heights, lit like an LED strip. Drag to turn it.
import { along, cumul, calm, T } from './core.js';

export const ribbon = (cv, t) => {
  const N = 120, cum = cumul(t.coords), total = cum.at(-1) || 1, mid = [(Math.min(...t.coords.map(p => p[0])) + Math.max(...t.coords.map(p => p[0]))) / 2, (Math.min(...t.coords.map(p => p[1])) + Math.max(...t.coords.map(p => p[1]))) / 2];
  const kx = Math.cos(mid[1] * Math.PI / 180), span = Math.max(90, t.max - t.min), P = t.profile;
  const pts = Array.from({ length: N + 1 }, (_, i) => { const p = along(t.coords, cum, total * i / N), e = P[Math.round(i / N * (P.length - 1))]; return [(p[0] - mid[0]) * kx, p[1] - mid[1], (e - t.min) / span * .62 + .06]; });
  const r = Math.max(1e-6, ...pts.map(p => Math.hypot(p[0], p[1]))); pts.forEach(p => { p[0] /= r; p[1] /= r; });
  const g = cv.getContext('2d'); let W = 0, H = 0, a = -.6, v = 0, raf = 0, seen = true, last = 0, run = 0, drag = null;
  cv.setAttribute('role', 'img'); cv.setAttribute('aria-label', T('A túra 3D-modellje, húzással forgatható', '3D model of the trail, drag to turn'));
  const size = () => { const d = Math.min(2, devicePixelRatio || 1); W = cv.clientWidth; H = cv.clientHeight; cv.width = W * d; cv.height = H * d; g.setTransform(d, 0, 0, d, 0, 0); };
  const draw = () => {
    if (!W) return; const c = Math.cos(a), s = Math.sin(a), S = Math.min(W * .4, H * .62), cx = W / 2, cy = H * .66;
    const at = (x, y, z) => { const X = x * c - y * s, Y = x * s + y * c, f = 1 / (1 + Y * .22); return [cx + X * S * f, cy - Y * S * .42 * f - z * S * .95 * f, Y]; };
    g.clearRect(0, 0, W, H);
    const glow = g.createRadialGradient(cx, cy, 0, cx, cy, S * 1.7); glow.addColorStop(0, '#ff1f2d4d'); glow.addColorStop(1, '#ff1f2d00'); g.fillStyle = glow; g.fillRect(0, 0, W, H);
    g.lineWidth = 1; g.strokeStyle = '#ffffff24'; g.beginPath(); // floor grid
    for (let i = -6; i <= 6; i++) { const k = i / 5; let p = at(k, -1.2, 0), q = at(k, 1.2, 0); g.moveTo(p[0], p[1]); g.lineTo(q[0], q[1]); p = at(-1.2, k, 0); q = at(1.2, k, 0); g.moveTo(p[0], p[1]); g.lineTo(q[0], q[1]); }
    g.stroke();
    const top = pts.map(p => at(p[0], p[1], p[2])), low = pts.map(p => at(p[0], p[1], 0));
    const order = Array.from({ length: N }, (_, i) => i).sort((i, j) => top[j][2] + top[j + 1][2] - top[i][2] - top[i + 1][2]);
    for (const i of order) { // far walls first
      const p = top[i], q = top[i + 1], m = low[i + 1], n = low[i], light = Math.abs(q[0] - p[0]) / (Math.hypot(q[0] - p[0], (q[2] - p[2]) * S) || 1), red = Math.round(80 + light * 165);
      g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(q[0], q[1]); g.lineTo(m[0], m[1]); g.lineTo(n[0], n[1]); g.closePath();
      const wall = g.createLinearGradient(0, Math.min(p[1], q[1]), 0, Math.max(n[1], m[1])); wall.addColorStop(0, `rgb(${red},${Math.round(red * .07)},${Math.round(red * .12)})`); wall.addColorStop(1, `rgb(${Math.round(red * .16)},4,7)`);
      g.fillStyle = wall; g.fill(); g.strokeStyle = wall; g.lineWidth = .7; g.lineCap = 'butt'; g.stroke();
      for (const [w, col] of [[9, '#ff1f2d40'], [4.5, '#ff4650'], [1.8, '#ffffff']]) { g.beginPath(); g.lineCap = w < 2 ? 'round' : 'butt'; g.lineWidth = w; g.strokeStyle = col; g.moveTo(p[0], p[1]); g.lineTo(q[0], q[1]); g.stroke(); }
    }
    const k = (run % 1) * N, i = Math.min(N - 1, Math.floor(k)), f = k - i, d = [top[i][0] + (top[i + 1][0] - top[i][0]) * f, top[i][1] + (top[i + 1][1] - top[i][1]) * f];
    for (const [R, col] of [[15, '#ff1f2d40'], [9, '#ff1f2d99'], [5, '#fff']]) { g.beginPath(); g.arc(d[0], d[1], R, 0, 7); g.fillStyle = col; g.fill(); }
  };
  const loop = now => { raf = 0; if (!cv.isConnected) return stop(); const dt = Math.min(50, now - (last || now)); last = now; if (!drag) { a += (.00022 + v) * dt; v *= .95 ** (dt / 16); } run += dt / 9000; draw(); if (seen) raf = requestAnimationFrame(loop); };
  const go = () => { if (!raf && seen && !calm()) { last = 0; raf = requestAnimationFrame(loop); } };
  const ro = new ResizeObserver(() => { size(); draw(); }), io = new IntersectionObserver(e => { seen = e.at(-1).isIntersecting; go(); });
  const stop = () => { cancelAnimationFrame(raf); raf = 0; seen = false; ro.disconnect(); io.disconnect(); };
  cv.onpointerdown = e => { drag = { x: e.clientX, t: performance.now() }; v = 0; cv.setPointerCapture(e.pointerId); };
  cv.onpointermove = e => { if (!drag) return; const d = (e.clientX - drag.x) * .009, n = performance.now(); a += d; v = d / Math.max(8, n - drag.t); drag = { x: e.clientX, t: n }; if (calm()) draw(); };
  cv.onpointerup = cv.onpointercancel = () => { drag = null; };
  size(); draw(); ro.observe(cv); io.observe(cv); go();
  return stop;
};
