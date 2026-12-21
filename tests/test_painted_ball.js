// The painted ball (arcade-painted-ball.js): the shader is hooked where three.js r128 writes the lit colour, the tones and the light
// level, and the wiring in arcade.html (the ball rests on the ground, the module is attached once the lights exist).
const fs = require('fs');
const path = require('path');

let failed = 0;
function check(name, ok) { console.log((ok ? '  ✅ ' : '  ❌ ') + name); if (!ok) failed++; }
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

console.log('Painted ball');

// a small stand-in for the parts of THREE the module uses
class V3 { constructor(x, y, z) { this.x = x || 0; this.y = y || 0; this.z = z || 0; } copy(v) { this.x = v.x; this.y = v.y; this.z = v.z; return this; }
    normalize() { const l = Math.hypot(this.x, this.y, this.z) || 1; this.x /= l; this.y /= l; this.z /= l; return this; } transformDirection() { return this.normalize(); } }
class Col { constructor(r, g, b) { this.r = r === undefined ? 1 : r; this.g = g === undefined ? 1 : g; this.b = b === undefined ? 1 : b; }
    fromArray(a) { this.r = a[0]; this.g = a[1]; this.b = a[2]; return this; } setRGB(r, g, b) { this.r = r; this.g = g; this.b = b; return this; } }
globalThis.THREE = { Vector3: V3, Color: Col };
globalThis.toonWorldUniform = { value: 1 };
const PB = require('../arcade-painted-ball.js');

const T = PB.TONES;
const lum = (c) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
check('the tones go from a cool shade to a warm light', lum(T.shade) < lum(T.mid) && lum(T.mid) < lum(T.lit));
check('the shade is cool (blue over red), the light warm (red over blue)', T.shade[2] > T.shade[0] && T.lit[0] >= T.lit[2]);
check('the thresholds are in order', T.midAt < T.litAt && T.soft > 0 && T.soft < 0.1);

const noon = PB.lightLevel({ color: new Col(1, 1, 1), intensity: 0.8 }, { color: new Col(1, 1, 1), intensity: 0.4 });
check('a white noon is a light level of 1', Math.abs(noon.r - 1) < 1e-9 && Math.abs(noon.b - 1) < 1e-9 && Math.abs(noon.lit - 1.2) < 1e-9);
const dusk = PB.lightLevel({ color: new Col(1, 0.6, 0.4), intensity: 0.8 }, { color: new Col(0.5, 0.5, 0.6), intensity: 0.4 });
check('a dusk is darker and warmer', dusk.lit < noon.lit && dusk.r > dusk.b);

// the hook: a shader as three.js r128 writes it
const frag = 'void main() {\n#include <lights_fragment_end>\nvec3 outgoingLight = a;\ngl_FragColor = vec4( outgoingLight, diffuseColor.a );\n#include <fog_fragment>\n}';
const vert = 'void main() {\n#include <begin_vertex>\n}';
const mat = { roughness: 0.1, metalness: 0.1, defines: {} };
const dir = { color: new Col(), intensity: 0.8, userData: { sunDir: new V3(50, 100, 50) }, position: new V3() };
const amb = { color: new Col(), intensity: 0.4 };
let ownCompile = 0, ownRender = 0;
mat.onBeforeCompile = function (sh) { ownCompile++; sh.vertexShader = 'uniform float uBallLift;\n' + sh.vertexShader; };
const mesh = { material: mat, userData: {}, onBeforeRender() { ownRender++; } };
check('attach takes the ball', PB.attach(mesh, dir, amb) === true);
const sh = { uniforms: {}, vertexShader: vert, fragmentShader: frag };
mat.onBeforeCompile(sh);
check('the painted part sits just before the colour is written', sh.fragmentShader.indexOf('#ifdef PAINTED_BALL') > 0 &&
    sh.fragmentShader.indexOf('#ifdef PAINTED_BALL') < sh.fragmentShader.indexOf('gl_FragColor'));
check('its uniforms are declared and given', /uniform float uPaint/.test(sh.fragmentShader) && sh.uniforms.uPaint === globalThis.toonWorldUniform && !!sh.uniforms.uSunV);
check('the object-space position reaches the fragment (the dimples)', /vPbObj = position;/.test(sh.vertexShader) && /varying vec3 vPbObj/.test(sh.fragmentShader));
check('the emissive (the night skins) still adds on top', PB.FRAG.indexOf('+ totalEmissiveRadiance') > 0);
check('the realistic look is left alone (only when uPaint is on)', PB.FRAG.indexOf('if (uPaint > 0.5)') > 0);
check('balanced braces in the painted part', (PB.FRAG.match(/\{/g) || []).length === (PB.FRAG.match(/\}/g) || []).length);
check('the dimples fade out when small on screen (derivatives on)', mat.extensions.derivatives === true && PB.FRAG.indexOf('fwidth') > 0);
check('a softer surface, no metal', mat.roughness > 0.1 && mat.metalness === 0);
mesh.onBeforeRender(null, null, { matrixWorldInverse: {} });
check('the ball\'s own hooks (the lift) still run', ownCompile === 1 && ownRender === 1 && /uniform float uBallLift/.test(sh.vertexShader));
check('the light level follows the lights every frame', Math.abs(mesh.userData.paintedBall.uLitRef.value - 1.2) < 1e-9);

// three.js r128 (tests/node_modules, when installed): the line the hook looks for is there
try {
    const src = fs.readFileSync(path.join(__dirname, 'node_modules', 'three', 'src', 'renderers', 'shaders', 'ShaderLib', 'meshphysical_frag.glsl.js'), 'utf8');
    check('three.js writes the colour as the hook expects', src.indexOf('gl_FragColor = vec4( outgoingLight, diffuseColor.a );') > 0 && src.indexOf('totalEmissiveRadiance') > 0);
} catch (e) { console.log('  (three.js not installed: its shader not checked)'); }

console.log('Wiring');
const html = read('arcade.html');
check('the module is loaded', /<script src="arcade-painted-ball\.js\?v=\d+"><\/script>/.test(html));
check('it is attached once the lights exist', html.indexOf('PaintedBall.attach(window.ballMesh, dirLight, ambientLight)') > html.indexOf('scene.add(dirLight);'));
check('the ball rests on the ground: only its picture is lifted (a vertex uniform), the position the shot starts from is not',
    /window\.BALL_LIFT = 0\.0214;/.test(html) && /transformed\.y \+= uBallLift;/.test(html) && !/ballGeo\.translate/.test(html));
check('the lift: off in the deep rough and fescue, the rough and semi-rough a little sunk in their collar, resting on the ground elsewhere',
    /const RESTING_CENTRE = \{ 'ROUGH': 0\.030, 'SEMI-ROUGH': 0\.036 \};/.test(html) && /const TALL_LIES = \{ 'DEEP ROUGH': 1, 'FESCUE': 1 \};/.test(html) &&
    /if \(TALL_LIES\[ty\]\) lift = 0;/.test(html) && /else if \(RESTING_CENTRE\[ty\]\) lift = RESTING_CENTRE\[ty\] - over;/.test(html));
check('the sink in the lie code is unchanged', html.includes('window.getTerrainHeight(p.lie.x, p.lie.z) + 0.0213 - tallSink;') && html.includes('ground + ballRadius - ballRadius * sinkFactor;'));

console.log(failed ? '\n❌ ' + failed + ' failed' : '\nAll painted ball checks passed');
process.exit(failed ? 1 : 0);
