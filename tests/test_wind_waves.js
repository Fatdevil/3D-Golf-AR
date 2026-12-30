// Wind waves on the ground (2026-12): the gusts that lean the tufts and light their tips roll over the ground under them too,
// the same field at the same time, so a wave reads as one sweep across the rough and not only on the scattered tufts.
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
let failed = 0;
function check(name, ok, detail) { if (!ok) failed++; console.log((ok ? '  ✅ ' : '  ❌ ') + name + (detail ? '  ' + detail : '')); }
const html = fs.readFileSync(path.join(root, 'arcade.html'), 'utf8');
const shells = fs.readFileSync(path.join(root, 'terrain-shells.js'), 'utf8');

console.log('Wind waves on the ground');
const wave = shells.slice(shells.indexOf('const GROUND_WAVE_GLSL'), shells.indexOf('function grassWindUniform'));
const wind = shells.slice(shells.indexOf('const WIND_GLSL'), shells.indexOf('const GROUND_WAVE_GLSL'));
const gustOf = function (src, t) {   // the gust's sum of waves, with the time's name made the same
  const m = /float g = (sin\(along[^;]+);/.exec(src.slice(src.indexOf(t)));
  return m ? m[1].replace(/uGrassWind\.w|uTime/g, 'T') : null;
};
const tuftGust = gustOf(wind, 'float windGust'), groundGust = gustOf(wave, 'float groundWave');
check('the same field as the tufts\' gust', !!tuftGust && tuftGust === groundGust, groundGust);
check('the same cut as the tufts\' sheen', /smoothstep\(0\.25, 0\.95, g\)/.test(wave) && /smoothstep\(0\.25, 0\.95, g\)/.test(wind));
check('none without wind or with the grass off', /if \(uGrassWind\.z <= 0\.0\) return 0\.0;/.test(wave) &&
  /update\(time, camera\) \{\s*grassWindUniform\(\)\.value\.z = 0;/.test(shells));
check('one shared uniform, set every frame from the grass\'s own wind and time',
  /window\.grassWindUniform \|\| \(window\.grassWindUniform =/.test(shells) &&
  /grassWindUniform\(\)\.value\.set\(this\._windDir\.x, this\._windDir\.y, this\.cardsOn \? this\._windStr : 0, time\);/.test(shells) &&
  /window\.GROUND_WAVE_GLSL = GROUND_WAVE_GLSL/.test(shells));
check('the ground: long grass only (rough, deep, fescue; semi-rough 0.6), not in the minimap or on the moon',
  /gWaveOn = gRough \+ 0\.6 \* gSemi;/.test(html) &&
  /float gWv = groundWave\(vTerrW\.xz\) \* gWaveOn \* \(1\.0 - uMapMode\) \* \(1\.0 - uMoonGround\);/.test(html) &&
  /shader\.uniforms\.uGrassWind = window\.grassWindUniform;/.test(html));
check('the surroundings\' grass too, so the wave runs on over the plate\'s edge',
  /float sWv = groundWave\(vSurroundWorldPos\.xz\) \* clamp\(sGrass, 0\.0, 1\.0\) \* \(1\.0 - sSnowW\);/.test(html) &&
  (html.match(/\$\{window\.GROUND_WAVE_GLSL\}/g) || []).length === 2);
check('a paler, warmer sweep, the same on both', (html.match(/Wv \* 0\.3;/g) || []).length === 2 &&
  (html.match(/vec3\(1\.03, 1\.05, 0\.9\), [gs]Wv \* 0\.5\)/g) || []).length === 2);

if (failed) { console.log('\n' + failed + ' failed'); process.exit(1); }
console.log('\nAll wind wave checks passed');
