/* The colour plan of the painted world (arcade-colour-plan.js): it changes what is shown, never the palette that decides the lie.
 * Run: node tests/test_colour_plan.js */
const fs = require('fs'), path = require('path');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
global.window = { CLOUD_BIOMES: {} };
new Function('window', 'document', read('arcade-biomes.js'))(global.window, undefined);
const BIOMES = global.window.CLOUD_BIOMES;
const P = require('../arcade-colour-plan.js');
const html = read('arcade.html'), shells = read('terrain-shells.js');
let failed = 0;
function check(name, ok, detail) { if (!ok) failed++; console.log((ok ? '  ✅ ' : '  ❌ ') + name + (ok || !detail ? '' : '  ' + detail)); }
function lightness(hex) {
  const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => v > 0.04045 ? Math.pow((v + 0.055) / 1.055, 2.4) : v / 12.92);
  return 116 * Math.cbrt(0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) - 16;
}

console.log('The table');
{
  const orphans = [];
  Object.keys(P.LOOK).forEach(k => Object.keys(P.LOOK[k]).forEach(h => { if (!Object.keys(BIOMES).some(b => String(BIOMES[b][k]).toLowerCase() === h)) orphans.push(k + ' ' + h); }));
  check('every colour in the table is a palette colour (a changed palette must be followed here)', orphans.length === 0, orphans.join(', '));
  check('a colour of the course\'s own is left alone', P.look('roughColor', '#123456') === '#123456' && P.look('skyColor', '#4c7d32') === '#4c7d32');
  const cfg = BIOMES.GLOBAL, before = JSON.stringify(cfg), shown = P.shown(cfg);
  check('shown() gives a copy, the palette stays', JSON.stringify(cfg) === before && shown.roughColor !== cfg.roughColor && shown.fairwayColor === cfg.fairwayColor);
  const f = P.factor('roughColor', cfg.roughColor), want = P.look('roughColor', cfg.roughColor);
  check('factor() takes the palette to the look', [1, 3, 5].every((i, n) => Math.abs(parseInt(cfg.roughColor.slice(i, i + 2), 16) * f[n] - parseInt(want.slice(i, i + 2), 16)) < 0.01));
}
console.log('The ladder of lightness');
['GLOBAL', 'AUTUMN', 'DESERT', 'DESERT_SUNSET', 'DESERT_COLD'].forEach(b => {
  const L = ['fairwayColor', 'semiColor', 'roughColor', 'fescueColor'].map(k => lightness(P.look(k, BIOMES[b][k])));
  // (the shader draws the rough about 5 lighter than its colour, roughLift. The deep rough is a clear step darker on purpose: it was 6 from
  // the rough, and nobody saw where it began)
  check(b + ': fairway, semi-rough, rough, deep rough, each darker', L[0] > L[1] && L[1] > L[2] && L[2] > L[3] && L[0] - L[3] < 38, L.map(v => v.toFixed(0)).join(' '));
});
console.log('The crowns');
{
  const reg = Object.keys(P.CROWN).filter(t => html.indexOf(t) < 0);
  check('every model in the table is in the registry', reg.length === 0, reg.join(', '));
  check('each goes to a green', Object.keys(P.CROWN).every(t => P.CROWN[t][1] > P.CROWN[t][0] && P.CROWN[t][1] > P.CROWN[t][2]));
  check('the autumn keeps its evergreens green', P.tint('AUTUMN', { canopy: ['#fff'], trunk: '#ffffff', deciduous: true }).deciduous === true);
  check('a model that is not in the table keeps its green', P.crown('hybrid_oak').slice(0, 3).every(v => v === 0));
}
console.log('Where it is used');
check('the ground: the look by the surfaces\' numbers, mixed as they are (each its own at the fescue\'s edge, fesRim), not on the minimap, gc stays the map\'s', /bankMaterial = gType;\s*if \(uToonWorld > 0\.5 && uMapMode < 0\.5\) \{[^\n]*\n\s*diffuseColor\.rgb = max\(diffuseColor\.rgb \+ gPlanAt\(mix\(gK, sType == 6\.0 \? vec4\(0\.0, 1\.0, 1\.0, 0\.0\) : vec4\(0\.0\), fesRim\)\), vec3\(0\.0\)\);/.test(html));
check('with the ground detail off (the lowest quality levels) the ground keeps the plan', /else if \(uToonWorld > 0\.5 && uMapMode < 0\.5\) \{[^\n]*\n\s*diffuseColor\.rgb = max\(diffuseColor\.rgb \+ gPlanAt\(gK\), vec3\(0\.0\)\);\s*gPlanShade = gPlanShadeOf\(sType, rawColor\.rgb\);/.test(html));
check('the shade: warm on sand, blue on snow', /vec3 tShade = uToonShade \* gPlanShade;/.test(html) && (html.match(/vec3 gPlanShade = vec3\(1\.0\);/g) || []).length === 2);
check('the tufts take the look, the class map does not', /look\('roughColor', cfg\.roughColor/.test(shells) && !/ColourPlan/.test(read('arcade-surface.js')) && !/ColourPlan/.test(read('smart-builder.js')));
check('loaded before the scripts that use it', html.indexOf('arcade-colour-plan.js') < html.indexOf('terrain-shells.js?v') && html.indexOf('arcade-colour-plan.js') > 0);

console.log(failed ? '\n❌ ' + failed + ' failed' : '\n✅ all passed');
process.exit(failed ? 1 : 0);
