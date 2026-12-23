/* The lie after a save: the painted ground is saved as a JPEG (arcade-save.js, quality 0.8), whose colours drift. A mown surface with its
 * stripes, in every world's palette, goes through the same compression here (4:2:0, the standard tables at quality 80) and must still be
 * read as itself inside its edges. (2026-12: the winter's dark fairway stripes held in the paint, but came back as semi-rough.)
 * Run: node tests/test_surface_saved.js */
const fs = require('fs'), path = require('path');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
global.window = { CLOUD_BIOMES: {} };
new Function('window', 'document', read('arcade-biomes.js'))(global.window, undefined);
const BIOMES = global.window.CLOUD_BIOMES;
const mod = { exports: {} };
new Function('module', 'window', read('arcade-surface.js'))(mod, undefined);
const S = mod.exports;
let failed = 0;
function check(name, ok, detail) { if (!ok) failed++; console.log((ok ? '  ✅ ' : '  ❌ ') + name + (detail ? '  ' + detail : '')); }
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));

// ---- the JPEG: colour space, chroma at half size, 8 x 8 cosine transform, quantised, and back
const QL = [16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62, 18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99];
const QC = [17, 18, 24, 47, 99, 99, 99, 99, 18, 21, 26, 66, 99, 99, 99, 99, 24, 26, 56, 99, 99, 99, 99, 99, 47, 66, 99, 99, 99, 99, 99, 99].concat(new Array(32).fill(99));
const at80 = t => t.map(v => Math.max(1, Math.floor((v * 40 + 50) / 100)));
const C = [];
for (let u = 0; u < 8; u++) for (let x = 0; x < 8; x++) C.push((u ? 0.5 : Math.SQRT1_2 / 2) * Math.cos((2 * x + 1) * u * Math.PI / 16));
function plane(p, n, q) {
  const o = new Float32Array(n * n), t = new Float32Array(64), f = new Float32Array(64);
  for (let bz = 0; bz < n; bz += 8) for (let bx = 0; bx < n; bx += 8) {
    for (let y = 0; y < 8; y++) for (let u = 0; u < 8; u++) { let s = 0; for (let x = 0; x < 8; x++) s += C[u * 8 + x] * (p[(bz + y) * n + bx + x] - 128); t[y * 8 + u] = s; }
    for (let u = 0; u < 8; u++) for (let v = 0; v < 8; v++) { let s = 0; for (let y = 0; y < 8; y++) s += C[v * 8 + y] * t[y * 8 + u]; f[v * 8 + u] = Math.round(s / q[v * 8 + u]) * q[v * 8 + u]; }
    for (let v = 0; v < 8; v++) for (let x = 0; x < 8; x++) { let s = 0; for (let u = 0; u < 8; u++) s += C[u * 8 + x] * f[v * 8 + u]; t[v * 8 + x] = s; }
    for (let x = 0; x < 8; x++) for (let y = 0; y < 8; y++) { let s = 0; for (let v = 0; v < 8; v++) s += C[v * 8 + y] * t[v * 8 + x]; o[(bz + y) * n + bx + x] = Math.max(0, Math.min(255, Math.round(s + 128))); }
  }
  return o;
}
function jpeg(d, n) {
  const Y = new Float32Array(n * n), h = n / 2, B = new Float32Array(h * h), R = new Float32Array(h * h), out = new Uint8ClampedArray(d.length);
  for (let i = 0; i < n * n; i++) {
    const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2], c = (Math.floor(i / n) >> 1) * h + ((i % n) >> 1);
    Y[i] = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
    B[c] += (128 - 0.168736 * r - 0.331264 * g + 0.5 * b) / 4; R[c] += (128 + 0.5 * r - 0.418688 * g - 0.081312 * b) / 4;
  }
  for (let i = 0; i < h * h; i++) { B[i] = Math.round(B[i]); R[i] = Math.round(R[i]); }
  const y = plane(Y, n, at80(QL)), cb = plane(B, h, at80(QC)), cr = plane(R, h, at80(QC));
  for (let i = 0; i < n * n; i++) {
    const c = (Math.floor(i / n) >> 1) * h + ((i % n) >> 1), b = cb[c] - 128, r = cr[c] - 128;
    out[i * 4] = y[i] + 1.402 * r; out[i * 4 + 1] = y[i] - 0.344136 * b - 0.714136 * r; out[i * 4 + 2] = y[i] + 1.772 * b; out[i * 4 + 3] = 255;
  }
  return out;
}

// ---- a round of `key` in its stripes (3 m, 20 pixels, slanting), a ring of semi-rough round it, saved `times` times
const N = 128;
function share(cfg, key, times) {
  const base = rgb(cfg[key + 'Color']), k = S.mowRange(cfg, key).stripe, semi = rgb(cfg.semiColor), ok = key === 'green' ? ['GREEN'] : ['FAIRWAY', 'TEE']   /* (tee and fairway play the same) */;
  let d = new Uint8ClampedArray(N * N * 4);
  const rad = (x, z) => Math.hypot(x - N / 2, z - N / 2);
  for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) {
    const i = (z * N + x) * 4, on = rad(x, z) < 56, m = Math.max(0, Math.min(1, (((x * 0.94 + z * 0.34) % 41) - 20.5) > 0 ? 1 : 0));
    const c = on ? base.map((v, j) => Math.round(v + S.MOW_STEP[j] * k * m)) : semi;
    d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255;
  }
  for (let t = 0; t < times; t++) d = jpeg(d, N);
  const map = S.createClassMap(d, null, cfg), to = {};
  let n = 0, bad = 0;
  for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) if (rad(x, z) < 52) { n++; const t = map.computeAt(x, z); if (!ok.includes(t)) { bad++; to[t] = (to[t] || 0) + 1; } }
  return { pct: 100 * bad / n, to: to, stripe: k };
}
console.log('Saved once, and three times');
Object.keys(BIOMES).forEach(b => ['fairway', 'green'].forEach(key => {
  const one = share(BIOMES[b], key, 1), three = share(BIOMES[b], key, 3);
  check(b + ' ' + key + ' (stripe ' + one.stripe + ')', one.pct < 0.1 && three.pct < 0.1, one.pct.toFixed(2) + ' % and ' + three.pct.toFixed(2) + ' % read as another surface ' + (one.pct + three.pct ? JSON.stringify(three.to) : ''));
}));
console.log(failed ? '\n❌ ' + failed + ' failed' : '\n✅ all passed');
process.exit(failed ? 1 : 0);
