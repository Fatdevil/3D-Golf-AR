/**
 * The green is a base layer under the bunkers and tee boxes (smart-builder.js, 2026-12).
 * 1. Every green height edit (its restore, its snapshot, its pipeline) first lifts the bunkers and tee boxes off and a microtask puts
 *    them back on the new ground before it returns (holdUpperLayersForGreen / releaseUpperLayersForGreen, so a save right after sees them): without it the green's restore, which reaches 11 m past its edge, put the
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
  check('... lifts the upper layers off (forced) and says so; no microtask (a save in the same run must see them back on)', /window\.beginUpperLayerEdit\(hole, true\)/.test(hold[0]) &&
    /return true;/.test(hold[0]) && !/Promise\.resolve|setTimeout/.test(hold[0]));
  check('... once at a time (held per hole: the pipeline\'s own restore shares its lift)', /window\._greenLayerHold === hole/.test(hold[0]) && /window\._greenLayerHold = hole;/.test(hold[0]));
  check('... only when a bunker or tee box is near the green', /if \(!near\) return false;/.test(hold[0]));
  check('the hold stays out of a sculpt re-anchor (it lifts and re-digs the bunkers itself)', /if \(window\._studioReanchorDepth > 0\) return false;/.test(hold[0]) &&
    /window\._studioReanchorDepth\+\+;\s*try \{ return inner\.apply\(this, arguments\); \} finally \{ window\._studioReanchorDepth--; \}/.test(reanchor));
}
check('deleting a green inside the hold: the bunkers its restore repaints are lifted off again, the top one first (dug once, on release)', /window\.applyBunkerPipeline\(hole, false, true\);[\s\S]{0,400}if \(window\._greenLayerHold === hole && typeof window\.restoreBunkerBase === 'function'\) \{\s*bunkerLayers\(hole\)\.reverse\(\)\.forEach\(function\(bd\) \{ if \(bd && bd\.origHeights && bd\.bbox\) window\.restoreBunkerBase\(hole, false, bd\); \}\);/.test(sb));
check('releaseUpperLayersForGreen puts them back on (re-captured, applied again)', /window\.releaseUpperLayersForGreen = function\(hole\) \{[\s\S]*?window\.endUpperLayerEdit\(hole, true\);/.test(sb));
const wrapper = sb.match(/function wrap\(name, pointsOf\) \{[\s\S]*?\n    \}/);
check('restore, snapshot and pipeline run inside the hold and put the layers back before they return (try / finally)', !!wrapper &&
  /let held = !!\(hole && window\.holdUpperLayersForGreen\(hole, pointsOf\.apply\(null, arguments\)\)\);/.test(wrapper[0]) &&
  /try \{ return inner\.apply\(this, arguments\); \} finally \{ if \(held\) window\.releaseUpperLayersForGreen\(hole\); \}/.test(wrapper[0]) &&
  ['captureGreenSnapshot', 'restoreGreenBase', 'applyGreenPipeline'].every(function (n) { return sb.indexOf("wrap('" + n + "'") > sb.indexOf('window.' + n + ' = function'); }));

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
