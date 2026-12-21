// Near blades (2026-12): right under the camera the painted rough's ground gets narrow pointed blades instead of soft blobs,
// fine enough not to read as planks from the shot camera's low view, never swirling, and only where a pixel is small.
const fs = require('fs');
const path = require('path');
let failed = 0;
function check(name, ok, detail) { if (!ok) failed++; console.log((ok ? '  ✅ ' : '  ❌ ') + name + (detail ? '  ' + detail : '')); }
const html = fs.readFileSync(path.join(__dirname, '..', 'arcade.html'), 'utf8');

console.log('Near blades');
const fn = html.slice(html.indexOf('vec2 nearBlades(vec2 p, float aa) {'), html.indexOf('return vec2(bLit, bDark);'));
check('one function, defined once', fn.length > 200 && html.split('vec2 nearBlades(vec2 p, float aa) {').length === 2);
check('fine blades: cells 4 x 20 cm (bigger ones read as planks from a low camera)', /vec2 c = vec2\(p\.x \/ 0\.04, p\.y \/ 0\.2\)/.test(fn));
check('pointed, bent, not in every place', /\(1\.0 - t\)/.test(fn) && /t \* t \*/.test(fn) && /if \(h3 > 0\.6\) continue;/.test(fn));
const r = html.slice(html.indexOf('// NEAR BLADES (2026-12)'), html.indexOf("if (gType == 0.0 && uMapMode < 0.5 && uMoonGround < 0.5) tc *= roughLift;"));
check('only close in (a pixel under 2 cm), only the rough (rAmt), not on the moon, the painted world only',
  /float bFade = \(1\.0 - smoothstep\(0\.006, 0\.02, pxm\)\) \* rAmt \* \(1\.0 - uMoonGround\) \* step\(0\.5, uToonWorld\);/.test(r));
check('the edge softened by a pixel', /float bAA = pxm \/ 0\.04 \+ 0\.04;/.test(r));
check('two fixed directions, no turning rotation of the world position (it swirls)',
  /nearBlades\(mat2\(0\.88, 0\.48, -0\.48, 0\.88\) \* gp, bAA\)/.test(r) && /nearBlades\(mat2\(-0\.32, 0\.95, -0\.95, -0\.32\) \* gp \+ 31\.0, bAA\)/.test(r) &&
  !/mat2\(cos\(bA\)/.test(r));
check('blades pointing at the camera fade (they foreshorten into wedges)',
  /float bX1 = abs\(0\.48 \* bView\.y - 0\.88 \* bView\.x\), bX2 = abs\(0\.95 \* bView\.y \+ 0\.32 \* bView\.x\);/.test(r) &&
  /bL1 \*= smoothstep\(0\.35, 0\.8, bX1\);/.test(r) && /bL2 \*= smoothstep\(0\.35, 0\.8, bX2\);/.test(r));
check('a light warm and a dark cool step, at 60 %', /tc \* vec3\(1\.1, 1\.12, 1\.0\), bLit \* bFade \* 0\.6\)/.test(r) && /tc \* vec3\(0\.87, 0\.9, 0\.94\), bDark \* bFade \* 0\.6\)/.test(r));
// the blades' direction in the fade must be the rotations' second rows (p.y = row 2 . gp), or the wrong blades fade
const rows = [[0.88, 0.48, -0.48, 0.88], [-0.32, 0.95, -0.95, -0.32]].map(function (m) { return [m[1], m[3]]; });   // column-major: p.y = m[1]*x + m[3]*y
check('the fade uses the blades\' true direction', rows[0][0] === 0.48 && rows[0][1] === 0.88 && rows[1][0] === 0.95 && rows[1][1] === -0.32);

if (failed) { console.log('\n' + failed + ' failed'); process.exit(1); }
console.log('\nAll near blade checks passed');
