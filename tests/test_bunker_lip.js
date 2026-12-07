/**
 * The bunker's lip: grass hanging over the sand and a dark cut with a shadow band inside the edge.
 * 1. terrain-shells _lipTufts (run on its own on a made-up mask): tufts only on grass next to sand (rough family or foregreen),
 *    none in the middle of the rough or on the sand, each turned towards the sand and marked iClass + 10; the same every time.
 * 2. setEdgeMapFromMask keeps the sand and foregreen map; the card shader reads the mark and leans the lip tufts over the sand.
 * 3. The toon ground shader paints the cut and the band on the sand next to its edge, fading out far away.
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
  check('only on the grass next to the sand (within 2 cells), none on the sand', xs.every(function (x) { return x >= 517.5 && x < 520; }),
    'x ' + Math.min.apply(null, xs).toFixed(2) + '..' + Math.max.apply(null, xs).toFixed(2));
  // the card's x points at the sand: yaw ~ atan2(-uz, ux) = 0 for sand on +x, give or take the 0.3 rad of play
  check('turned towards the sand', a.param.every(function (v, i) { return i % 4 !== 1 || Math.abs(v) <= 0.31; }));
  check('about the rough\'s height, up to a fifth over (uncut at the edge)', a.param.every(function (v, i) { return i % 4 !== 0 || (v >= 0.3 * 1.15 * 0.85 - 1e-6 && v <= 0.3 * 1.15 * 1.2 + 1e-6); }));
  const b = run();
  check('the same tufts every time', JSON.stringify(a) === JSON.stringify(b));
  // foregreen by the sand: tufts too, in the semi-rough's colour (class 3 -> 12)
  cls.fill(0);
  for (let z = 500; z < 540; z++) for (let x = 500; x < 520; x++) sf[z * n + x] = 2;
  const f = run();
  check('foregreen next to sand gets lip tufts (semi-rough colour)', f.klass.length > 0 && f.klass.every(function (k) { return k === 12; }));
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
check('the ground shader paints the cut and the band next to the sand\'s edge',
  /if \(gSand > 0\.5 && pxm < 0\.6\)/.test(html) && /step\(1\.5, bkN\) \* bkFar/.test(html) && /step\(0\.5, bkF\) \* bkFar/.test(html));
check('the band fades out far away', /float bkFar = 1\.0 - smoothstep\(0\.3, 0\.6, pxm\)/.test(html));
check('terrain-shells is loaded with a new version', /terrain-shells\.js\?v=63/.test(html));

console.log(failed ? '\n❌ ' + failed + ' failed' : '\n✅ all passed');
process.exit(failed ? 1 : 0);
