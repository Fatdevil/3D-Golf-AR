// Cloud shadows and the painted rough (2026-12): soft shadows of passing clouds drift over the ground, the tufts and the
// surroundings with the wind (one GLSL function shared by the three shaders), and the rough gets dry and lush patches and brush strokes.
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
let failed = 0;
function check(name, ok, detail) { if (!ok) failed++; console.log((ok ? '  ✅ ' : '  ❌ ') + name + (detail ? '  ' + detail : '')); }
const html = fs.readFileSync(path.join(root, 'arcade.html'), 'utf8');
const shells = fs.readFileSync(path.join(root, 'terrain-shells.js'), 'utf8');

console.log('Cloud shadows');
const glsl = shells.slice(shells.indexOf('const CLOUD_SHADOW_GLSL'), shells.indexOf('function cloudShadowUniform'));
check('one shared GLSL function, exported', /float cloudShade\(vec2 xz\)/.test(glsl) && /uniform vec4 uCloudSh;/.test(glsl) && /window\.CLOUD_SHADOW_GLSL = CLOUD_SHADOW_GLSL/.test(shells));
check('no shade at strength 0', /if \(uCloudSh\.z <= 0\.0\) return 0\.0;/.test(glsl));
check('the pattern drifts (uCloudSh.xy)', /xz - uCloudSh\.xy/.test(glsl));
check('one shared uniform object', /window\.cloudShadowUniform \|\| \(window\.cloudShadowUniform =/.test(shells) && /uCloudSh: window\.cloudShadowUniform \|\|/.test(html));
check('the ground is shaded (not on the minimap)', /diffuseColor\.rgb \*= mix\(vec3\(1\.0\), CLOUD_SHADE_TINT, cloudShade\(vTerrW\.xz\) \* \(1\.0 - uMapMode\)\);/.test(html));
check('the surroundings are shaded', /cloudShade\(vSurroundWorldPos\.xz\)/.test(html) && /shader\.uniforms\.uCloudSh = window\.cloudShadowUniform/.test(html));
check('the tufts are shaded (both looks)', (shells.match(/cloudShade\(vRootW\.xz\)/g) || []).length === 2 && /uCloudSh: cloudShadowUniform\(\)/.test(shells));
const sync = html.slice(html.indexOf('window.syncCloudShadows = function'), html.indexOf('window.syncMountainLook = function'));
check('syncCloudShadows runs every frame', /window\.syncCloudShadows\(\);/.test(html) && sync.length > 100);
check('it drifts with the wind and follows the clouds (none with the clouds off or on the moon)', /currentWindDir/.test(sync) && /count\(\)/.test(sync) && /count > 0 && wc !== 0 \?/.test(sync) && /PER_WORLD/.test(sync) && /C\.shadowCover\(\)/.test(sync));   // and the weather's cover (overcast much, fog none)
check('it fades with a low sun', /sunUp/.test(sync));

console.log('The painted rough');
const r = html.slice(html.indexOf('// PAINTED ROUGH (2026-12)'), html.indexOf('// PAINTED SAND (2026-12)'));
check('a rough block before the sand', r.length > 300 && r.length < 8000, String(r.length));   // with the near blades (test_near_blades.js)
check('only rough and deep rough (semi half), never fescue', /gType == 0\.0 \|\| gType == 1\.0/.test(r) && /gSemi \* 0\.5/.test(r));
check('dry and lush patches in flat steps', /rDry = smoothstep/.test(r) && /rLush = smoothstep/.test(r));
check('brush strokes fade out with distance', /sFade = 1\.0 - smoothstep\(0\.15, 0\.6, pxm\)/.test(r));
check('none on the moon', (r.match(/1\.0 - uMoonGround/g) || []).length >= 3);

const tsV = /terrain-shells\.js\?v=(\d+)/.exec(html);
check('terrain-shells.js cache version bumped', !!tsV && +tsV[1] >= 80);

if (failed) { console.log('\n' + failed + ' failed'); process.exit(1); }
console.log('\nAll cloud shadow checks passed');
