/**
 * The bunker's lip: a painted bunker reads as dug into the grass.
 * 1. No grass over the edge (tried and dropped: from above the leaning tufts seemed to float in the air).
 * 2. The toon ground shader: the ring estimate of the distance to the sand's edge (mirrored here in JS on a straight edge and a round
 *    bunker: within a few cm, smooth, and the way to the grass right), the cut, the shadow under the lip all round and the sun's on
 *    one side, fading out far away; the sun's direction reaches the shader.
 * Run: node tests/test_bunker_lip.js
 */
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const shells = fs.readFileSync(path.join(root, 'terrain-shells.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'arcade.html'), 'utf8');

let failed = 0;
function check(name, ok, detail) {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (detail && !ok ? '  ' + detail : ''));
  if (!ok) failed++;
}

// 1. no grass over the edge: tufts leaning out over the sand were tried and dropped (from above they seemed to float)
check('no lip tufts in terrain-shells.js', !/_lipTufts|lipT/.test(shells));

// 2. the ground shader's cut and shadow
// the shader's estimate in JS: 16 samples on a ring of R round the point, each "how grassy" (soft over the filtered map's 15 cm
// texel, as the shader's smoothstep on the filtered colour); d = R cos(pi share), the way to the grass the samples' centre of mass.
// sd(x, z): signed distance into the grass (> 0 grass)
const ss = function (a, b, x) { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function ringEstimate(sd, px, pz) {
  const R = 0.9;
  let g = 0, nx = 0, nz = 0;
  for (let k = 0; k < 16; k++) {
    const dx = Math.cos(k * 0.3926991), dz = Math.sin(k * 0.3926991), gr = ss(-0.075, 0.075, sd(px + dx * R, pz + dz * R));
    g += gr; nx += dx * gr; nz += dz * gr;
  }
  g /= 16;
  const L = Math.hypot(nx, nz) || 1;
  return { d: R * Math.cos(Math.PI * Math.min(g, 0.5)), nx: nx / L, nz: nz / L, g };
}
let worstStraight = 0, worstRound = 0, wrongWay = 0, worstJump = 0;
for (let a = 0; a < 6.28; a += 0.1) {   // a straight edge at any angle: the grass beyond the line, d from the point
  const ex = Math.cos(a), ez = Math.sin(a);
  let prev = null;
  for (let d = 0.02; d < 0.85; d += 0.01) {
    const e = ringEstimate(function (x, z) { return x * ex + z * ez - d; }, 0, 0);
    worstStraight = Math.max(worstStraight, Math.abs(e.d - d));
    if (prev !== null) worstJump = Math.max(worstJump, Math.abs(e.d - prev));
    prev = e.d;
    if (e.nx * ex + e.nz * ez < 0.9) wrongWay++;
  }
}
for (let d = 0.02; d < 0.85; d += 0.01) {   // a round bunker of 6 m: the point d inside its edge
  const e = ringEstimate(function (x, z) { return Math.hypot(x, z) - 6; }, 6 - d, 0);
  worstRound = Math.max(worstRound, Math.abs(e.d - d));
  if (e.nx < 0.9) wrongWay++;
}
// the drawn edge itself: the surfaces' texture (surface-look.js build) read through the shader's cubic B-spline, against the lie's own numbers
{
  const M = require('../surface-map.js'), L = require('../surface-look.js'), W = M.SIZE, P = 600 / W, N = 64;
  const share = function (tex, X, Z) {   // X, Z in the map's pixels: the share of sand there, as THE BUNKER'S CONTOUR reads it
    const u = X / 2 - 0.5, v = Z / 2 - 0.5, i = Math.floor(u), j = Math.floor(v);
    const w = function (f) { const r = 1 - f; return [r * r * r / 6, 2 / 3 - 0.5 * f * f * (2 - f), 2 / 3 - 0.5 * r * r * (1 + f), f * f * f / 6]; };
    const a = w(u - i), b = w(v - j); let s = 0;
    for (let q = 0; q < 4; q++) for (let p = 0; p < 4; p++) s += a[p] * b[q] * (tex[(N - 1 - (j - 1 + q)) * N + i - 1 + p] >> 12) / 15;
    return s;
  };
  let worst = 0, slope = [];
  [['round', function (x, z) { return Math.hypot(x, z) - 5; }], ['cornered', function (x, z) { return Math.max(Math.abs(x + z * 0.3), Math.abs(z)) - 4; }]].forEach(function (shape) {
    const map = new Uint8Array(W * N * 2), sd = shape[1], m = function (v) { return (v - N) * P; };
    for (let z = 0; z < N * 2; z++) for (let x = 0; x < N * 2; x++) map[z * W + x] = sd(m(x + 0.5), m(z + 0.5)) < 0 ? M.CODE.SAND : M.CODE.ROUGH;
    const tex = L.build(map, 0, 0, N, N);
    let off = 0, edge = 0;
    for (let Z = 20.125; Z < 108; Z += 0.25) { let last = null; for (let X = 20.125; X < 108; X += 0.25) {
      const lie = map[Math.floor(Z) * W + Math.floor(X)] === M.CODE.SAND, s = share(tex, X, Z), d = -sd(m(X), m(Z));
      if (last !== null && last !== lie) edge++;
      last = lie;
      if ((s > 0.5) !== lie) off++;
      if (shape[0] === 'round' && d > 0.05 && d < 0.15) slope.push(d / (s - 0.5));
    } }
    const cm = off * 0.0625 / (edge * 0.25 * 1.57) * P * 100;
    worst = Math.max(worst, cm);
    check('the drawn edge is the lie\'s edge, a ' + shape[0] + ' bunker (mean distance under 5 cm)', cm < 5, cm.toFixed(1) + ' cm');
  });
  slope.sort(function (a, b) { return a - b; });
  const k = slope[slope.length >> 1];
  check('... and its share gives the distance to it (0.5 m per share)', Math.abs(k - 0.5) < 0.06, k.toFixed(3));
  console.log('     ' + worst.toFixed(1) + ' cm, ' + k.toFixed(3) + ' m per share');
}
check('the ring estimate: within 12 cm of a straight edge at any angle', worstStraight < 0.12, worstStraight.toFixed(3));
check('the ring estimate: within 20 cm inside a round 6 m bunker', worstRound < 0.2, worstRound.toFixed(3));
check('the ring estimate is smooth (no step: under 5 cm per cm moved), so the painted bands follow the curve', worstJump < 0.05, worstJump.toFixed(3));
check('the ring estimate points to the grass', wrongWay === 0, wrongWay + ' wrong');
check('the drawn edge: the surfaces\' texture through a cubic B-spline in four reads, only where it holds sand, and half sand is the line',
  /bkPx < 0\.3 && gK\.x > 0\.02\) \{/.test(html) && (html.match(/surfOf\(BK_TEX\(uSurfMap, (bkP0|bkP1|vec2\(bkP\d\.x, bkP\d\.y\)), 0\.0\)\)\.x/g) || []).length === 4 &&
  /if \(bkE < 0\.5\) \{[^\n]*sType = 4\.0;/.test(html) && /else \{[^\n]*sType = surfType\(bkK\);/.test(html));
check('the lip is on the sand\'s side only, by the ring (16 samples of 0.9 m) and the contour\'s own share',
  /if \(gSand > 0\.5 && gGreen < 0\.5 && pxm < 0\.7 && surfOf\(BK_TEX\(uSurfMap, vUv, 3\.0\)\)\.x < 0\.97\)/.test(html) && /for \(int k = 0; k < 16; k\+\+\)/.test(html) &&
  /float bkDist = max\(0\.9 \* cos\(3\.14159 \* clamp\(bkG, 0\.0, 0\.5\)\), 0\.5 \* \(0\.5 - bkE\)\);/.test(html));
check('the ground shader paints the cut, the shadow all round and the sun\'s shadow',
  /float bkCut = /.test(html) && /float bkAo = /.test(html) && /float bkSh = [^;]*smoothstep\(0\.0, 0\.3, bkFace\)/.test(html) &&
  /mix\(diffuseColor\.rgb, uGdCols\[4\] \* bkEarth, bkCut\)/.test(html));
check('the lip fades out far away', /float bkFar = 1\.0 - smoothstep\(0\.35, 0\.7, pxm\)/.test(html));
check('the sun\'s direction reaches the ground shader (uBkSun)', /uniform vec3 uBkSun;/.test(html) &&
  /shader\.uniforms\.uBkSun = window\.terrainShaderUniforms\.uBkSun;/.test(html) &&
  /terrainShaderUniforms\.uBkSun\.value\.copy\(sd\)\.normalize\(\)/.test(html));
check('terrain-shells is loaded with a new version', (function () { const m = html.match(/terrain-shells\.js\?v=(\d+)/); return !!m && +m[1] >= 65; })());

console.log(failed ? '\n❌ ' + failed + ' failed' : '\n✅ all passed');
process.exit(failed ? 1 : 0);
