// The sky (arcade-scene-engine.js SKY_PRESETS, the painted dome) and the painted clouds (arcade-clouds.js): blue overhead at dawn and
// dusk with the warmth at the horizon and round the sun, no stars before 19:30, and clouds by the world.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const root = path.join(__dirname, '..');
let failed = 0;
function check(name, ok, detail) { if (!ok) failed++; console.log((ok ? '  ✅ ' : '  ❌ ') + name + (detail ? '  ' + detail : '')); }
const eng = fs.readFileSync(path.join(root, 'arcade-scene-engine.js'), 'utf8');
const clouds = fs.readFileSync(path.join(root, 'arcade-clouds.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'arcade.html'), 'utf8');

console.log('The sky');
const m = eng.match(/const SKY_PRESETS = (\{[\s\S]*?\n        \});/);
check('the sky has presets of its own', !!m);
const SKY = m ? vm.runInNewContext('(' + m[1] + ')') : {};
[7, 12, 17].forEach(function (h) {
  const z = SKY[h] && SKY[h].zenith;
  check(h + ':00 the sky overhead is blue (blue over red and green)', z && z[2] > z[0] + 60 && z[2] > z[1] + 40, JSON.stringify(z));
});
check('dawn and dusk warm at the horizon and round the sun', [5, 7, 17, 19].every(function (h) { const g = SKY[h].glow; return g[0] > 240 && g[0] > g[2] + 80 && SKY[h].glowAmt >= 0.75; }));
check('the dome glows round the sun and melts into the fog at the horizon', /pow\(s, 60\.0\)/.test(eng) && /c = mix\(uFog, c, smoothstep\(-0\.01, 0\.06, y\)\)/.test(eng) && /skyDomeMat\.uniforms\.uFog\.value\.copy\(scene\.fog\.color\)/.test(eng));
check('no stars before 19:30', /else if \(hour >= 19\.5 && hour <= 21\) \{ opacity = \(hour - 19\.5\) \/ 1\.5; \}/.test(eng));

console.log('The clouds');
check('loaded after the scene engine', html.indexOf('<script src="arcade-clouds.js') > html.indexOf('<script src="arcade-scene-engine.js'));
check('coloured by the time of day', /window\.Clouds\.setSky\(\{ lit: sky\.cLit, shade: sky\.cShade, opacity: sky\.cOp/.test(eng));
const pw = clouds.match(/const PER_WORLD = (\{[\s\S]*?\n    \});/);
const PW = pw ? vm.runInNewContext('(' + pw[1] + ')') : {};
check('none on the moon', PW.MOON && PW.MOON[0] === 0);
check('few in the desert, more in autumn than in summer', PW.DESERT[0] < PW.GLOBAL[0] / 3 && PW.AUTUMN[0] > PW.GLOBAL[0]);
check('winter\'s are flatter', PW.WINTER[1] < PW.GLOBAL[1]);
check('they drift with the wind and wrap, faded at the edge', /c\.xz = mod\(c\.xz \+ uWrap, 2\.0 \* uWrap\) - uWrap;/.test(clouds) && /vFade = 1\.0 - smoothstep/.test(clouds));
check('hidden behind the mountains, not writing depth', /transparent: true, depthWrite: false, depthTest: true, fog: false/.test(clouds));
check('can be turned off (?clouds=0)', /clouds=0/.test(clouds));

console.log(failed ? '\n❌ ' + failed + ' failed' : '\nAll sky and cloud checks passed');
process.exit(failed ? 1 : 0);
