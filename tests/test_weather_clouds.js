// The painted clouds by the weather (arcade-clouds.js WEATHER): a clear day a few big towering cumulus, overcast a grey cover, rain
// low heavy cloud with rain shafts, a storm thunderheads with anvils, fog a faint few; the sky greys with them (arcade-scene-engine.js)
// and the cloud shadows follow (arcade.html syncCloudShadows). Still one draw, painted at start, the same toon tones.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const root = path.join(__dirname, '..');
let failed = 0;
function check(name, ok, detail) { if (!ok) failed++; console.log((ok ? '  ✅ ' : '  ❌ ') + name + (detail ? '  ' + detail : '')); }
const read = function (f) { return fs.readFileSync(path.join(root, f), 'utf8'); };
const clouds = read('arcade-clouds.js'), eng = read('arcade-scene-engine.js'), part = read('arcade-particle-engine.js'), html = read('arcade.html');

const m = clouds.match(/const WEATHER = (\{[\s\S]*?\n    \});/);
check('a weather table', !!m);
const W = m ? vm.runInNewContext('(' + m[1] + ')') : {};
const KEYS = ['CLEAR', 'OVERCAST', 'DRIZZLE', 'RAIN', 'STORM', 'FOG'];
check('every weather in the panel has its clouds', KEYS.every(function (k) { return W[k]; }) && KEYS.every(function (k) { return html.indexOf('<option value="' + k + '"') >= 0; }));
const kinds = function (k) { return W[k].kinds.map(function (x) { return x[0]; }); };
check('a clear day: cumulus and towers, no grey sky', kinds('CLEAR').indexOf(2) >= 0 && W.CLEAR.grey === 0 && W.CLEAR.sky[0] === 0 && W.CLEAR.cover === null);
check('overcast: more cloud, the grey sheet, a grey sky', W.OVERCAST.n > W.CLEAR.n && kinds('OVERCAST').indexOf(5) >= 0 && W.OVERCAST.sky[0] > 0.4);
check('rain: the rain cloud, greyer and lower than overcast', kinds('RAIN').indexOf(7) >= 0 && W.RAIN.grey > W.OVERCAST.grey && W.RAIN.y[1] < W.OVERCAST.y[1]);
check('a storm: the darkest, with thunderheads', W.STORM.grey >= W.RAIN.grey && W.STORM.sky[1] < W.RAIN.sky[1] && W.STORM.anvils >= 1);
check('fog: a faint few, no cloud shadows', W.FOG.n < 1 && W.FOG.op < 1 && W.FOG.cover === 0);
check('eight painted shapes (4 x 2 atlas)', /const TILE_W = 512, TILE_H = 384, COLS = 4, ROWS = 2;/.test(clouds) && /vec2 off = vec2\(mod\(aTile, 4\.0\) \* 0\.25, \(1\.0 - floor\(aTile \/ 4\.0\)\) \* 0\.5\)/.test(clouds));
check('the rain shafts and the anvil are painted', /if \(k === 7\) \{   \/\/ painted rain shafts/.test(clouds) && /\/\/ the anvil: a flat spreading top/.test(clouds));
check('the sky is built again on a weather change', /function keyOf\(w, wx\) \{ return w \+ '\|' \+ wx \+/.test(clouds) && /if \(keyOf\(w, wx\) !== world\) build\(scene, w, wx\);/.test(clouds) && /window\.Clouds\.rebuild\(\);/.test(part));
check('the weather greys the clouds\' lit tone (still three painted tones)', /uniform float uGrey;/.test(clouds) && /float band = 0\.15 \+ 0\.45/.test(clouds));
check('the sky greys and the sun hides behind rain cloud', /window\.Clouds\.skyGrey\(\)/.test(eng) && /if \(wSky\.grey >= 0\.6\) \{ sm\.visible = false;/.test(eng) && /uGlow\.value\.multiplyScalar/.test(eng));
check('the time of day is set again on a weather change (the sky back to blue on a clear day)', /window\.setTimeOfDay\(window\.currentTimeOfDay\);\s*\n\s*\n\s*\/\/ Apply fog\/light effects/.test(part));
check('none on the moon or with the clouds off', /return \(off\(\) \|\| !conf\[0\]\) \? null :/.test(clouds));

if (failed) { console.log('\n' + failed + ' failed'); process.exit(1); }
console.log('\nall passed');
