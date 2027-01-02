/* The painted snow (terrain-shells.js paintSnow, arcade.html): never burnt out, the same on the plate, round it, in the fescue and in the
 * tufts, and only where the world is snowy.  Run: node tests/test_painted_snow.js */
'use strict';
const fs = require('fs'), path = require('path');
const read = function (f) { return fs.readFileSync(path.join(__dirname, '..', f), 'utf8'); };
const shells = read('terrain-shells.js'), html = read('arcade.html'), engine = read('arcade-scene-engine.js');
let bad = 0;
function check(name, ok, detail) { console.log((ok ? '✅ ' : '❌ ') + name + (ok || !detail ? '' : ' - ' + detail)); if (!ok) bad++; }
const n = function (src, re) { return (src.match(re) || []).length; };

const fn = shells.slice(shells.indexOf('vec3 paintSnow('), shells.indexOf('vec3 frostStraw('));
const tones = (fn.match(/vec3\(0\.\d+, 0\.\d+, 0\.\d+\)/g) || []).map(function (t) { return t.match(/0\.\d+/g).map(Number); });
check('three tones, darkest and bluest first', tones.length === 3 && tones[0][0] < tones[1][0] && tones[1][0] < tones[2][0] && tones[0][2] - tones[0][0] > tones[1][2] - tones[1][0] && tones[1][2] - tones[1][0] > tones[2][2] - tones[2][0], JSON.stringify(tones));
const lit = (engine.match(/lit: \[[^\]]+\]/g) || []).map(function (t) { return t.match(/[\d.]+/g).map(Number); });
const top = lit.map(function (l) { return Math.min.apply(null, l.map(function (v, i) { return v * tones[2][i]; })); });
check('not even the lit tone burns out to white, at any time of day', lit.length > 0 && Math.max.apply(null, top) < 0.98, JSON.stringify(top));
check('the slopes toward the sun do not lift it past its tone, on the ground and in the tufts', /tRl = mix\(tRl, min\(tRl, 0\.0\) \* 0\.7, gSnowLook\);/.test(html) && /relL = mix\(relL, min\(relL, 0\.0\) \* 0\.7, snowT\);/.test(shells));
check('one snow everywhere: the old flat white is gone', !/FES_SNOW/.test(shells + html) && n(html, /paintSnow\(/g) === 6 && n(shells, /paintSnow\(vRootW\.xz/g) === 2);
check('one shade on it everywhere', n(shells, /const vec3 SNOW_SHADE/g) === 1 && !/vec3\(1\.04, 1\.12, 1\.2\)/.test(shells + html) && n(html, /SNOW_SHADE/g) === 5);
check('no wind waves over snow, on the plate and round it', /gWaveOn \*= 1\.0 - gSnow;/.test(html) && /\* \(1\.0 - sSnowW\);/.test(html));
check('snow and fescue reach into each other from both sides, in a snowy world only', n(html, /snowJoin\(vUv/g) === 2 && /else if \(uFesSnow > 0\.5 && gSnow > 0\.0\) tc = mix/.test(html));
check('not on the minimap (its ground is calm)', /if \(gSnow > 0\.0 && uMapMode < 0\.5\) \{\s*tc = mix\(tc, paintSnow/.test(html));
console.log(bad ? 'FAIL ' + bad : 'PASS'); process.exit(bad ? 1 : 0);
