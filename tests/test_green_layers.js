/**
 * The green is a base layer under the bunkers and tee boxes (smart-builder.js, 2026-12).
 * 1. Every green height edit (its restore, its snapshot, its pipeline) first lifts the bunkers and tee boxes off and a microtask puts
 *    them back on the new ground (holdUpperLayersForGreen): without it the green's restore, which reaches 11 m past its edge, put the
 *    ground from before a nearby bunker back on its side of that line, a cliff across the bunker.
 *    A sculpt re-anchor (studio-reanchor.js) lifts and re-digs the bunkers itself: the hold stays out of it (no second dig).
 * 2. The reference hole's maker lifts the bunkers' banks with the bunkers off, and the saved shaped reference hole has no cliff.
 * The behaviour itself (a bunker near a green made again keeps its dig, no cliff) is in tests/smoke/arcade-smoke.js.
 * Run: node tests/test_green_layers.js
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const root = path.join(__dirname, '..');
const sb = fs.readFileSync(path.join(root, 'smart-builder.js'), 'utf8');
const reanchor = fs.readFileSync(path.join(root, 'studio-reanchor.js'), 'utf8');
const make = fs.readFileSync(path.join(root, 'tools', 'reference-hole', 'make.js'), 'utf8');

let failed = 0;
function check(name, ok, detail) {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (detail && !ok ? '  ' + detail : ''));
  if (!ok) failed++;
}

// 1. the wiring
const hold = sb.match(/window\.holdUpperLayersForGreen = function\(hole, points\) \{[\s\S]*?\n\};/);
check('holdUpperLayersForGreen is defined', !!hold);
if (hold) {
  check('... lifts the upper layers off (forced) and puts them back in a microtask', /window\.beginUpperLayerEdit\(hole, true\)/.test(hold[0]) &&
    /Promise\.resolve\(\)\.then\(function\(\) \{[\s\S]*window\.endUpperLayerEdit\(hole, true\)/.test(hold[0]));
  check('... once per run of code (held per hole)', /window\._greenLayerHold === hole/.test(hold[0]) && /window\._greenLayerHold = hole;/.test(hold[0]));
  check('... only when a bunker or tee box is near the green', /if \(!near\) return;/.test(hold[0]));
}
const fn = function (name) { const m = sb.match(new RegExp('window\\.' + name + ' = function\\([^)]*\\) \\{([\\s\\S]{0,900})')); return m ? m[1] : ''; };
check('the hold stays out of a sculpt re-anchor (it lifts and re-digs the bunkers itself)', !!hold && /if \(window\._studioReanchorDepth > 0\) return;/.test(hold[0]) &&
  /window\._studioReanchorDepth\+\+;\s*try \{ return inner\.apply\(this, arguments\); \} finally \{ window\._studioReanchorDepth--; \}/.test(reanchor));
check('restoreGreenBase holds the layers before it writes the ground', /holdUpperLayersForGreen\(hole, gd\.points\)/.test(fn('restoreGreenBase')));
check('captureGreenSnapshot holds the layers before it reads the ground', /holdUpperLayersForGreen\(hole, points\)/.test(fn('captureGreenSnapshot')));
const ap = fn('applyGreenPipeline');
check('applyGreenPipeline holds the layers before its restore', ap.indexOf('holdUpperLayersForGreen(hole)') >= 0 && ap.indexOf('holdUpperLayersForGreen(hole)') < ap.indexOf('restoreGreenBase('));

// 2. the reference hole
check('the reference hole maker lifts the bunker banks with the bunkers off', /const layers = window\.beginUpperLayerEdit\(h, true\);/.test(make) &&
  /window\.endUpperLayerEdit\(h, layers\);/.test(make) && make.indexOf('beginUpperLayerEdit(h, true)') < make.indexOf('1.3 * sm(-R, R'));
const j = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(root, 'tools', 'reference-hole', 'reference-hole-2.json.gz'))));
const hm = JSON.parse(j.terrain_heightmap), g = hm.ground, S = (hm.segs || 600) + 1;
let worst = 0, at = null;
for (let r = 1; r < S - 1; r++) for (let c = 1; c < S - 1; c++) {
  const i = r * S + c, l = Math.abs(g[i - 1] + g[i + 1] + g[i - S] + g[i + S] - 4 * g[i]);
  if (l > worst) { worst = l; at = [c - (S - 1) / 2, r - (S - 1) / 2]; }
}
check('the shaped reference hole has no cliff (sharpest bend under 0.5 m)', worst < 0.5, worst.toFixed(2) + ' m at ' + at);

console.log(failed ? '\n❌ ' + failed + ' failed' : '\n✅ all passed');
process.exit(failed ? 1 : 0);
