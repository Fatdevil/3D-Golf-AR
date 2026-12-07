/**
 * The bunker's lip: grass hanging over the sand and a dark cut with a shadow band inside the edge.
 * 1. terrain-shells _lipTufts (run on its own on a made-up mask): tufts only on rough-family grass next to sand (none on the
 *    foregreen), none in the middle of the rough or out on the sand, each turned towards the sand and marked iClass + 10; the same
 *    every time.
 * 2. setEdgeMapFromMask keeps the sand and foregreen map; the card shader reads the mark and leans the lip tufts over the sand.
 * 3. The toon ground shader: the ring estimate of the distance to the sand's edge (mirrored here in JS on a straight edge and a round
 *    bunker: within a few cm, and the way to the grass right), the cut, the shadow under the lip all round and the sun's on one side,
 *    fading out far away; the sun's direction reaches the shader.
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

// 1. _lipTufts on its own
const m = shells.match(/\n        (_lipTufts\([\s\S]*?\n        })\n/);
check('_lipTufts is in terrain-shells.js', !!m);
if (m) {
  const window = { TERRAIN_SIZE: 1024 };            // 1 m cells
  const CARD_CHUNK = 16;
  const obj = new Function('window', 'CARD_CHUNK', 'return {' + m[1] + '};')(window, CARD_CHUNK);
  const n = 1024, cls = new Uint8Array(n * n), sf = new Uint8Array(n * n);
  // a 16 x 16 m chunk at world (0, 0) = cells 512..527: rough on the left, a bunker (sand) from cell x 520 on
  for (let z = 500; z < 540; z++) for (let x = 500; x < 540; x++) {
    if (x >= 520) sf[z * n + x] = 1; else cls[z * n + x] = 1;
  }
  obj._cls = cls; obj._sandFore = sf; obj.roughHeight = 0.3;
  const run = function () {
    const base = [], param = [], klass = [], nrm = [];
    obj._lipTufts(0, 0, 7, 1, base, param, klass, nrm, null, function () { return 0; });
    return { base, param, klass, nrm };
  };
  const a = run();
  check('tufts are placed along the edge', a.klass.length > 0, 'count ' + a.klass.length);
  check('every tuft is marked as a lip tuft of the rough (iClass 10)', a.klass.every(function (k) { return k === 10; }));
  const xs = []; for (let i = 0; i < a.base.length; i += 3) xs.push(a.base[i] + 512);
  check('only on the grass next to the sand (within 2 cells), the roots at the edge, none out on the sand', xs.every(function (x) { return x >= 517.5 && x <= 520.1; }),
    'x ' + Math.min.apply(null, xs).toFixed(2) + '..' + Math.max.apply(null, xs).toFixed(2));
  // the card's x points at the sand: yaw ~ atan2(-uz, ux) = 0 for sand on +x, give or take the 0.3 rad of play
  check('turned towards the sand', a.param.every(function (v, i) { return i % 4 !== 1 || Math.abs(v) <= 0.31; }));
  check('about the rough\'s height, up to a fifth over (uncut at the edge)', a.param.every(function (v, i) { return i % 4 !== 0 || (v >= 0.3 * 1.15 * 0.85 - 1e-6 && v <= 0.3 * 1.15 * 1.2 + 1e-6); }));
  const b = run();
  check('the same tufts every time', JSON.stringify(a) === JSON.stringify(b));
  // semi-rough by the sand: its own colour (class 3 -> 12); foregreen (a short collar): none
  for (let z = 500; z < 540; z++) for (let x = 500; x < 520; x++) cls[z * n + x] = 3;
  const sr = run();
  check('semi-rough next to sand gets lip tufts in its own colour (iClass 12)', sr.klass.length > 0 && sr.klass.every(function (k) { return k === 12; }));
  cls.fill(0);
  for (let z = 500; z < 540; z++) for (let x = 500; x < 520; x++) sf[z * n + x] = 2;
  check('foregreen next to sand gets no lip tufts', run().klass.length === 0);
  // no sand: none
  sf.fill(0); cls.fill(1);
  check('no sand, no lip tufts', run().klass.length === 0);
}

// 2. the map and the card shader
check('setEdgeMapFromMask keeps the sand (G=128) and foregreen (R=128) map', /maskRGBA\[i \+ 1\] === 128 \? 1 : \(maskRGBA\[i\] === 128 \? 2 : 0\)/.test(shells) && /this\._sandFore = sf/.test(shells));
check('_buildCardChunk adds the lip tufts', /this\._lipTufts\(x0, z0, ck, r, base, param, klass, nrm/.test(shells));
check('the card shader reads the mark (iClass + 10)', /float lipT = iClass > 9\.5 \? 1\.0 : 0\.0;/.test(shells) && /float cls = iClass - 10\.0 \* lipT;/.test(shells));
check('the card shader leans the lip tufts over the sand', /wp \+= lipT \* vec3\(c, 0\.0, -s\)/.test(shells));

// 3. the ground shader's cut and band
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
check('the ground shader reads the ring (16 samples of 0.9 m) on sand and on the seam next to it',
  /if \(bkS > 0\.03 && gGreen < 0\.5 && \(gSand > 0\.5 \|\| gType < -0\.5\) && pxm < 0\.7\)/.test(html) &&
  /for \(int k = 0; k < 16; k\+\+\)/.test(html) && /vUv \+ vec2\(bkD\.x, -bkD\.y\) \* \(0\.9 \/ 600\.0\)/.test(html) &&
  /float bkDist = gSand > 0\.5 \? 0\.9 \* cos\(3\.14159 \* clamp\(bkG, 0\.0, 0\.5\)\) : 0\.0;/.test(html));
check('the ground shader paints the cut, the shadow all round and the sun\'s shadow',
  /float bkCut = /.test(html) && /float bkAo = /.test(html) && /float bkSh = [^;]*smoothstep\(0\.0, 0\.3, bkFace\)/.test(html) &&
  /mix\(diffuseColor\.rgb, uGdCols\[4\] \* bkEarth, bkCut\)/.test(html));
check('the lip fades out far away', /float bkFar = 1\.0 - smoothstep\(0\.35, 0\.7, pxm\)/.test(html));
check('the sun\'s direction reaches the ground shader (uBkSun)', /uniform vec3 uBkSun;/.test(html) &&
  /shader\.uniforms\.uBkSun = window\.terrainShaderUniforms\.uBkSun;/.test(html) &&
  /terrainShaderUniforms\.uBkSun\.value\.copy\(sd\)\.normalize\(\)/.test(html));
check('terrain-shells is loaded with a new version', /terrain-shells\.js\?v=64/.test(html));

console.log(failed ? '\n❌ ' + failed + ' failed' : '\n✅ all passed');
process.exit(failed ? 1 : 0);
