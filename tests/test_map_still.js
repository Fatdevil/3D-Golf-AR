// The map in flight (arcade-map-still.js, no browser): one picture of the ground is moved while the ball flies. A frame is cut out of it
// only when all of it lies inside, it is fine enough and nothing the player sees has changed; a whole flight takes a few pictures.
const M = require('../arcade-map-still.js');
let failed = 0;
function check(name, ok, detail) { if (!ok) failed++; console.log((ok ? '  ✅ ' : '  ❌ ') + name + (detail === undefined ? '' : '  ' + detail)); }
// the frame the minimap pass sets for a ball and a flag (arcade.html, COURSE MODE), on a map of w x h
function frameOf(bx, bz, fx, fz, h, w) {
  const d = Math.hypot(fx - bx, fz - bz), ux = (fx - bx) / d, uz = (fz - bz) / d, off = d * 0.15 + 15, half = d / 2 + 20 + off;
  return { x: (bx + fx) / 2 - ux * off, z: (bz + fz) / 2 - uz * off, ux: ux, uz: uz, rx: -uz, rz: ux, l: -half, r: half, t: half * h / w, b: -half * h / w };
}
const W = 330, H = 510, still = function (f, key) { return Object.assign(M.grown(f), { px: W * 1.5, key: key }); };
const f0 = frameOf(0, 200, 30, -180, H, W), s0 = still(f0, 'k');
check('the frame it was taken for fits, in the middle of the picture', M.fits(s0, f0, W, 'k') && Math.abs(M.at(s0, f0, 0.5, 0.5)[0] - 0.5) < 1e-9 && Math.abs(M.at(s0, f0, 0.5, 0.5)[1] - 0.5) < 1e-9);
check('something the player changed (another key), or no picture: taken again', !M.fits(s0, f0, W, 'k2') && !M.fits(null, f0, W, 'k'));
const wide = Object.assign({}, f0, { l: f0.l * 1.3, r: f0.r * 1.3 });
check('a frame that reaches outside: taken again', !M.fits(s0, wide, W, 'k'));
const close = Object.assign({}, f0, { l: f0.l / 3, r: f0.r / 3, t: f0.t / 3, b: f0.b / 3 });
check('a frame so close that it would look soft: taken again', !M.fits(s0, close, W, 'k'));
// a point on the ground is found at the same place through the moved picture as in the frame itself
{
  const f = frameOf(8, 90, 30, -180, H, W), u = 0.3, v = 0.8, p = M.at(s0, f, u, v);
  const a = f.l + (f.r - f.l) * u, b = f.b + (f.t - f.b) * v, gx = f.x + f.rx * a + f.ux * b, gz = f.z + f.rz * a + f.uz * b;
  const c = s0.l + (s0.r - s0.l) * p[0], d = s0.b + (s0.t - s0.b) * p[1], hx = s0.x + s0.rx * c + s0.ux * d, hz = s0.z + s0.rz * c + s0.uz * d;
  check('a point of the ground keeps its place', Math.hypot(gx - hx, gz - hz) < 1e-6);
}
// whole flights, a map every 50 ms
[['a drive of 230 m down a hole of 380 m, curving 25 m', 0, 200, 30, -180, 230, 25, 6], ['an approach of 150 m to the flag', 0, 0, 10, -150, 148, 6, 5], ['past the flag', 0, 0, 0, -100, 140, 0, 5]].forEach(function (c) {
  const d = Math.hypot(c[3] - c[1], c[4] - c[2]), ux = (c[3] - c[1]) / d, uz = (c[4] - c[2]) / d, n = c[7] * 20;
  let s = null, taken = 0, bad = 0;
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1), side = Math.sin(t * Math.PI) * c[6], f = frameOf(c[1] + ux * c[5] * t - uz * side, c[2] + uz * c[5] * t + ux * side, c[3], c[4], H, W);
    if (!M.fits(s, f, W, 'k')) { s = still(f, 'k'); taken++; if (!M.fits(s, f, W, 'k')) bad++; }
  }
  check(c[0] + ': ' + taken + ' pictures instead of ' + n, taken <= n / 8 && !bad);
});
if (failed) { console.log('\n' + failed + ' failed'); process.exit(1); }
console.log('\nThe map in flight: all checks passed');
