// How the trees bend in the wind (arcade-wind-sway.js BEND_GLSL), run as JavaScript: still at the foot, most at the top, no knee, never more
// than a fifth of the height, and the trunk stays where the ball meets it (prop-collision.js knows no wind). Run: node tests/test_wind_sway.js
'use strict';
const fs = require('fs'), path = require('path'), root = path.join(__dirname, '..');
let failed = 0;
function check(name, ok, info) { if (!ok) failed++; console.log('  ' + (ok ? '✅' : '❌') + ' ' + name + (ok || info === undefined ? '' : '  ' + info)); }
const src = fs.readFileSync(path.join(root, 'arcade-wind-sway.js'), 'utf8'), html = fs.readFileSync(path.join(root, 'arcade.html'), 'utf8');
const glsl = /const BEND_GLSL = `([\s\S]*?)`;/.exec(src)[1];
const js = glsl.replace(/float (\w+)\(([^)]*)\)/g, function (m, n, a) { return 'function ' + n + '(' + a.replace(/float /g, '') + ')'; });
const G = new Function('const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), min = Math.min;' + js + 'return { bend: swayBend, max: swayMax };')();
const CAP = +/const MAX_SWAY = ([\d.]+);/.exec(src)[1];
// the top's sway at full wind is at most 1.1 (the sum of the three swings) times swayMax
const sway = function (H, y, mph) { const s = Math.min(1, mph / 35); return 1.1 * s * s * G.max(H, CAP) * G.bend(y / H); };

check('still at the foot and under it, full at the top and over it', G.bend(0) === 0 && G.bend(-0.2) === 0 && G.bend(1) === 1 && G.bend(1.3) === 1);
let steep = 0, falls = false, kink = 0;
for (let t = 0; t < 1; t += 0.01) { const a = G.bend(t), b = G.bend(t + 0.01), c = G.bend(t + 0.02); steep = Math.max(steep, (b - a) / 0.01); falls = falls || b < a; if (t + 0.02 <= 1) kink = Math.max(kink, Math.abs(c - 2 * b + a)); }
check('it grows all the way up, evenly: no knee', !falls && steep < 1.6 && kink < 0.0005, 'steepest ' + steep.toFixed(2) + ', kink ' + kink);
check('a tall tree\'s top sways 3 m at full wind, a small one a fifth of its height', G.max(20, CAP) === 3 && Math.abs(G.max(1, CAP) - 0.2) < 1e-9 && G.max(2, 0.24) === 0.24);
[[20, 'a cedar'], [16, 'a gum'], [7.5, 'an acacia'], [5.5, 'a tree fern']].forEach(function (q) {
  check(q[1] + ' (' + q[0] + ' m): its trunk 2 m up stays within 10 cm of where the ball meets it at 20 mph', sway(q[0], 2, 20) < 0.1, sway(q[0], 2, 20).toFixed(2));
});
check('the models bend, and the far-away cards sway as far at the top', /heightFactor = swayBend\(/.test(src) && /bendGLSL: BEND_GLSL/.test(src) && /window\.WindSway\.bendGLSL/.test(html) && /wOsc \* swayMax\(wTall/.test(html) && !/smoothstep\(0\.0, 0\.8/.test(src + html));
check('a card leans on a straight line from the tree\'s foot through its top (only its corners are moved, and it is taller than the tree)', /wHf = \(' \+ hY \+ ' - uCardSpan\.x\) \/ wTall;/.test(html));
check('the cards are given the model\'s foot and top', (html.match(/cardWindUniforms\(shader, box\.min\.y, box\.max\.y\);/g) || []).length === 2);
console.log(failed ? '\nOVERALL:  ❌ REGRESSION (' + failed + ' failed)' : '\nOVERALL:  ✅ ALL PASS');
process.exit(failed ? 1 : 0);
