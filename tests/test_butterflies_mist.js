// Butterflies (arcade-butterflies.js) and the mist (arcade-scene-engine.js): when they come, the wings' beat, the flower test, the
// mist's hours and strength, and the wiring.
const fs = require('fs');
const path = require('path');
const B = require('../arcade-butterflies.js');

let failed = 0;
function check(name, ok) { console.log((ok ? '  ✅ ' : '  ❌ ') + name); if (!ok) failed++; }
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

console.log('Butterflies');
const base = { enabled: true, world: 'SUMMER', weather: 'CLEAR', hour: 12, quality: 0 };
const al = (o) => B.allowed(Object.assign({}, base, o));
check('a full flight on a summer day', al({}) === B.MAX);
check('half at quality 4, none at 5', al({ quality: 4 }) === Math.floor(B.MAX / 2) && al({ quality: 5 }) === 0);
check('none on the moon, in winter or snow', al({ world: 'MOON' }) === 0 && al({ world: 'WINTER' }) === 0 && al({ world: 'SNOW' }) === 0);
check('none at night, early morning or late evening', al({ hour: 2 }) === 0 && al({ hour: 6 }) === 0 && al({ hour: 21 }) === 0);
check('none in rain, a storm or dense fog', al({ weather: 'RAIN' }) === 0 && al({ weather: 'STORM' }) === 0 && al({ weather: 'FOG' }) === 0);
check('none when turned off or with reduced motion', al({ enabled: false }) === 0 && al({ reducedMotion: true }) === 0);
check('fewer in autumn', al({ world: 'AUTUMN' }) > 0 && al({ world: 'AUTUMN' }) < B.MAX);
let flyMin = 9, flyMax = -9, sitMin = 9, sitMax = -9;
for (let t = 0; t < 3; t += 0.004) { const f = B.flapAngle(t, 0, false), s = B.flapAngle(t, 0, true); flyMin = Math.min(flyMin, f); flyMax = Math.max(flyMax, f); sitMin = Math.min(sitMin, s); sitMax = Math.max(sitMax, s); }
check('flying: a fast, full beat', flyMax - flyMin > 1.6 && B.flapAngle(0.03, 0, false) !== B.flapAngle(0, 0, false));
check('sitting: the wings mostly up, opening slowly', sitMin > 0.3 && sitMax < 1.5);
const n = 8, mask = { n: n, data: new Uint8Array(n * n) };
mask.data[2 * n + 5] = 1;   // the cell at a = 5, b = 2: x in [12.5, 25), z in [-25, -12.5) on a 100 m plate
check('a flower found where it is painted', B.flowerAt(mask, 100, 18, -20) === true);
check('none where nothing is painted, nor off the plate', B.flowerAt(mask, 100, -18, 20) === false && B.flowerAt(mask, 100, 80, 0) === false);

console.log('Mist');
global.window = global; global.location = { search: '' }; global.localStorage = { getItem: () => null, setItem: () => {} };
const eng = read('arcade-scene-engine.js');
const mStart = eng.indexOf('function smoothStep('), mEnd = eng.indexOf('window.setMorningMist');
// eslint-disable-next-line no-new-func
new Function(eng.slice(mStart, mEnd))();
const ml = (h, o) => window.mistLevel(h, Object.assign({ morningOn: true, world: 'SUMMER', weather: 'CLEAR' }, o));
check('a morning haze at half past six', ml(6.5).amt > 0.7 && !ml(6.5).dense);
check('none at noon, at night or at dusk', ml(12).amt === 0 && ml(2).amt === 0 && ml(19).amt === 0);
check('it lifts by half past nine', ml(9.6).amt === 0 && ml(8.5).amt > 0 && ml(8.5).amt < ml(7).amt);
check('dense fog with the weather, at any hour', ml(14, { weather: 'FOG' }).amt === 1 && ml(14, { weather: 'FOG' }).dense);
check('none on the moon, no morning haze in the desert or when turned off', ml(6.5, { moon: true }).amt === 0 && ml(6.5, { world: 'DESERT' }).amt === 0 && ml(6.5, { morningOn: false }).amt === 0);
check('the fog itself is the player\'s choice even with the morning haze off', ml(12, { weather: 'FOG', morningOn: false }).amt === 1);
check('the mist pulls the fog in and pales it, and the dome follows', /2c\. MIST/.test(eng) && /scene\.fog\.near = near/.test(eng) && /uFog\.value\.copy\(scene\.fog\.color\)/.test(eng));
check('?mist=0 turns the morning haze off (golf_mist)', /get\('mist'\)/.test(eng) && /golf_mist/.test(eng));

const html = read('arcade.html');
check('the game loads the butterflies and the new engine', /<script src="arcade-butterflies\.js\?v=\d+"><\/script>/.test(html) && /arcade-scene-engine\.js\?v=(\d+)/.exec(html)[1] >= 23);
const mod = read('arcade-butterflies.js');
check('one draw call, no shadow, a switch', /InstancedBufferGeometry/.test(mod) && !/castShadow = true/.test(mod) && /golf_butterflies/.test(mod) && /get\('butterflies'\)/.test(mod));

if (failed) { console.log('\n' + failed + ' failed'); process.exit(1); }
console.log('\nAll butterfly and mist checks passed');
