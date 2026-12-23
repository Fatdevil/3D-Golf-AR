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
check('the ring estimate: within 12 cm of a straight edge at any angle', worstStraight < 0.12, worstStraight.toFixed(3));
check('the ring estimate: within 20 cm inside a round 6 m bunker', worstRound < 0.2, worstRound.toFixed(3));
check('the ring estimate is smooth (no step: under 5 cm per cm moved), so the painted bands follow the curve', worstJump < 0.05, worstJump.toFixed(3));
check('the ring estimate points to the grass', wrongWay === 0, wrongWay + ' wrong');
check('the ground shader finds one smooth contour (16 samples of 0.9 m, half grassy), and draws the lip on its sand side only',
  /if \(gSand > 0\.5 && gGreen < 0\.5 && pxm < 0\.7\)/.test(html) &&
  /for \(int k = 0; k < 16; k\+\+\)/.test(html) && /vUv \+ vec2\(bkD\.x, -bkD\.y\) \* \(0\.9 \/ 600\.0\), 1\.5\)/.test(html) &&
  /if \(bkG < 0\.5\) \{ if \(bkOwn < 0\.97\) \{ gc = uGdCols\[4\]/.test(html) &&
  /float bkDist = 0\.9 \* cos\(3\.14159 \* clamp\(bkG, 0\.0, 0\.5\)\);/.test(html));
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
