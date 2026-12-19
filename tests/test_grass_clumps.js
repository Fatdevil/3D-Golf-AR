// The painted grass tufts grow in clumps (a shared height, lean and tint per clump) and the gust's light wave rolls over the rough
// at every graphics level, stronger in Ultra (terrain-shells.js CARD_VERT/CARD_FRAG).
const fs = require('fs');
const path = require('path');
let failed = 0;
function check(name, ok) { if (!ok) failed++; console.log((ok ? '  ✅ ' : '  ❌ ') + name); }
const s = fs.readFileSync(path.join(__dirname, '..', 'terrain-shells.js'), 'utf8');
const vert = s.slice(s.indexOf('const CARD_VERT'), s.indexOf('const CARD_FRAG'));
const frag = s.slice(s.indexOf('const CARD_FRAG'), s.indexOf('const CARDS = {'));

check('each tuft finds its clump among the 3x3 jittered cells', /for \(int cy = -1; cy <= 1; cy\+\+\) for \(int cx = -1; cx <= 1; cx\+\+\)/.test(vert) && /clCell = floor\(iBase\.xz \/ 2\.8\)/.test(vert));
check('a clump sets the tuft height, lower at the rim', /\* mix\(0\.72, 1\.3, clId\) \* mix\(1\.12, 0\.85, clEdge\)/.test(vert));
check('the rim leans toward the middle and the clump leans its own way', /clTo \/ clR/.test(vert) && /wp\.xz \+= clLean \* t \* t \* h/.test(vert));
check('the clump tints its tufts', /\(clId - 0\.5\) \* 2\.0\) \* mix\(1\.05, 0\.93, clEdge\)/.test(vert));
check('the gust sheen is set at every level (stronger in Ultra)', /if \(uWindStr > 0\.0\) \{\s*float gu = windGust\(iBase\.xz\);\s*vGust = gu \* min\(1\.0, uWindStr \* 3\.0\) \* \(uGrassUltra > 0\.5 \? 1\.0 : 0\.7\)/.test(vert));
check('the per-tuft flutter stays Ultra only', /if \(uGrassUltra > 0\.5\) \{\s*float ph = gdHash/.test(vert));
check('both painted branches show the sheen', /tip \*= 1\.0 \+ vGust \* mix\(0\.24, 0\.08, vSoft\)/.test(frag) && /col \*= 1\.0 \+ vGust \* 0\.2/.test(frag));
check('the lean never turns upwind', /return uWindStr \* max\(0\.05, 0\.5 \+ 0\.6 \* g\)/.test(s));

const html = fs.readFileSync(path.join(__dirname, '..', 'arcade.html'), 'utf8');
check('terrain and cards share the same world-space field', html.includes('${window.PAINTED_FIELD_GLSL}') &&
  html.includes('float pStep = paintedField(gp)') && vert.includes('${PAINTED_FIELD_GLSL}') && vert.includes('paintedField(iBase.xz)'));
check('only ordinary rough cards get soft tips', vert.includes('vSoft = softCards && iClass < 0.5') &&
  frag.includes('mix(0.75, 0.15, vSoft)') && frag.includes('mix(0.96, 1.12, a.r)'));
check('only ordinary rough in play gets quieter marks', html.includes('softGround && gType == 0.0 && uMapMode < 0.5 && uMoonGround < 0.5') &&
  html.includes('st * markStrength * (massFields && gType == 0.0 ? 0.5 : 1.0) - 0.03') && html.includes('0.07 * markStrength + 0.015'));
check('ordinary painted rough fades into the rendered ground without cutting holes in the canvas',
  frag.includes('float coverage = mix(1.0, smoothstep(0.0, 0.72, vT), vSoft)') && frag.includes(', coverage);') &&
  s.includes('blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor'));
const vm = require('vm');
const paint = s.slice(s.indexOf('const roughPaint ='), s.indexOf('const CARD_VERT ='));
for (const [search, cards, ground] of [['', true, true], ['?roughPaint=a', false, false], ['?roughPaint=b', true, false], ['?roughPaint=c', true, true], ['?roughPaint=d', true, true], ['?roughPaint=e', true, true], ['?roughPaint=f', true, true], ['?roughPaint=g', true, true]]) {
  const window = { location: { search } };
  vm.runInNewContext(paint, { window, URLSearchParams });
  check('turf lift ' + (search || 'default'), window.PAINTED_FIELD_GLSL.includes('roughLift = vec3(1.17, 1.18, 1.24)') ===
    (search === '' || search === '?roughPaint=d' || search === '?roughPaint=e' || search === '?roughPaint=f' || search === '?roughPaint=g'));
  check('meadow mode ' + (search || 'default'), vm.runInNewContext(paint + '\nmeadow', { window, URLSearchParams }) ===
    (search === '' || search === '?roughPaint=e' || search === '?roughPaint=f' || search === '?roughPaint=g'));
  check('fuller grass ' + (search || 'default'), window.PAINTED_FIELD_GLSL.includes('const bool fullerGrass = ' +
    (search === '' || search === '?roughPaint=f' || search === '?roughPaint=g') + ';'));
  check('grass round the ball ' + (search || 'default'), vm.runInNewContext(paint + '\nballTurf', { window, URLSearchParams }) === (search === '?roughPaint=g'));
  check('paint mode ' + (search || 'default'), window.PAINTED_FIELD_GLSL.includes('softCards = ' + cards) &&
    window.PAINTED_FIELD_GLSL.includes('softGround = ' + ground));
}

check('extra width fades at the ball and only affects painted rough and links',
  vert.includes('fullerGrass && painted && (links || iClass < 0.5)') &&
  vert.includes('links ? smoothstep(0.35, 1.15, distance(iBase.xz, uBallT.xy))'));
// the rough has no sight-line fade: its widening must clear the ball over the same 0.9 - 1.7 m as its height clearance
check('the rough widening fades over the same range as the rough height clearance round the ball',
  vert.includes('h *= mix(0.7, 1.0, smoothstep(0.9, 1.7, distance(iBase.xz, uBallT.xy)))') &&
  vert.includes(': smoothstep(0.9, 1.7, distance(iBase.xz, uBallT.xy))) : 1.0)'));
check('terrain shadow transition uses existing grass detail outside the map and moon',
  html.includes('if (fullerGrass) gGrassEdge = vec2(gRough * (1.0 - uMapMode) * (1.0 - uMoonGround) * coarseF') &&
  html.includes('gGrassEdge.x * smoothstep') && html.includes('#define TOON_GRASS_EDGE'));
// rough in full sun (tL from 0.95) keeps the lit step: the softening is held to the band round the step at tL 0.833
check('the shadow-edge softening leaves rough in full sun on the lit step', html.includes('* (1.0 - smoothstep(0.833, 0.95, tL)))'));
// G: the near layer fades round its centre (the ball while it lies still, else the camera), grows in, and its deep rough and
// fescue tufts (shade + 2) are faded and culled with it; their colour takes the shade back
check('G: the near layer and its deep and fescue tufts fade round the ball or the camera, and grow in',
  vert.includes('bool turfPatch = iParam.w > 1.5;') && vert.includes('if (iClass < -0.5 || turfPatch) {') &&
  vert.includes('uTurfC.z > 0.5 ? distance(iBase.xz, uTurfC.xy) : distance(cameraPosition, iBase)') &&
  vert.includes('(uTurfC.z > 0.5 ? uTurfC.w : 1.0)') && vert.includes('(turfPatch ? iParam.w - 2.0 : iParam.w)'));
check('G: the ball is the centre only while it lies still', s.includes("const atBall = ballTurf && !!bm && bm.visible && !(typeof window.isBallFlying === 'function' && window.isBallFlying());"));
check('G: only the patch takes deep rough and fescue, as lower tufts of their own class', s.includes('const patchTall = near && ballTurf && (c === 2 || c === 5) && amt[c] > 0;') &&
  s.includes('klass.push(near && !patchTall ? -1 : c - 1);') && s.includes('(patchTall ? 2 : 0)'));
check('G: the patch grows right up to the ball (none rooted in it) and grows no seed heads', vert.includes("if (turfPatch && uBallT.z > 0.5) h *= smoothstep(${strongTurf ? '0.06, 0.28' : '0.08, 0.35'}, distance(iBase.xz, uBallT.xy));") &&
  s.includes('const cells = patchTall ? TURF_TALL_CELLS[c]') && s.includes('return c !== 3 && c !== 5;'));
check('H: G made stronger: more patch tufts built, all kept within 1.2 m of the resting ball at the class height, G\'s share and height from 3 m',
  s.includes("const ballTurf = fullerGrass && (roughPaint === 'g' || roughPaint === 'h');") && s.includes("const strongTurf = ballTurf && roughPaint === 'h';") &&
  s.includes('const TURF_TALL_SHARE = strongTurf ? 0.8 : 0.35;') && s.includes('const TURF_TALL_KEEP = 0.35 / 0.8;') &&
  vert.includes('float close = uTurfC.z > 0.5 ? 1.0 - smoothstep(1.2, 3.0, d) : 0.0;') &&
  vert.includes('if (fract(iParam.y * 13.7) > mix(${TURF_TALL_KEEP.toFixed(4)}, 1.0, close))') &&
  vert.includes('h *= mix(1.0, ${(TURF_TALL_NEAR / TURF_TALL_SCALE).toFixed(4)}, close);'));
check('painted deep and links use their own classes', vert.includes('deep = painted && iClass == 1.0') &&
  vert.includes('links = painted && iClass == 4.0') && vert.includes('paintedField(iBase.xz) * 0.11'));
check('a shared wind front drives links bend and sheen only with wind', vert.includes('if (links && uWindStr > 0.0)') &&
  vert.includes('0.82 * swell') && vert.includes('mix(vGust, swell'));
// the deep rough and the fescue hide a sunken ball (the lie marker shows it): no thinning across the sight line to it any more
check('tall grass is not thinned across the sight line to the ball', !vert.includes('vMeadow.yzw') && !frag.includes('length(vMeadow.yzw)') &&
  !s.includes('uBallCenter') && frag.includes('coverage = smoothstep(0.0, 0.48, vT);'));

// I, J, K: the colour-mass comparisons (F is their control), never a default, ordinary rough only
for (const [search, fields, cards, edges] of [['', false, false, false], ['?roughPaint=f', false, false, false], ['?roughPaint=i', true, false, false],
    ['?roughPaint=j', true, true, false], ['?roughPaint=k', true, true, true], ['?roughPaint=l', true, true, false], ['?roughPaint=m', true, true, false], ['?roughPaint=n', true, true, false]]) {
  const window = { location: { search } };
  const got = vm.runInNewContext(paint + '\n[massFields, massCards, massEdges, fullerGrass, massHue, massBlades]', { window, URLSearchParams });
  check('hue-shifted masses only in L, M and N ' + (search || 'default'), got[4] === ['?roughPaint=l', '?roughPaint=m', '?roughPaint=n'].includes(search) && window.PAINTED_FIELD_GLSL.includes('const bool massHue = ' + got[4] + ';'));
  check('blade-tip edges only in N ' + (search || 'default'), got[5] === (search === '?roughPaint=n') && window.PAINTED_FIELD_GLSL.includes('const bool massBlades = ' + got[5] + ';'));
  check('colour masses ' + (search || 'default'), got[0] === fields && got[1] === cards && got[2] === edges && got[3] === true &&
    window.PAINTED_FIELD_GLSL.includes('const bool massFields = ' + fields + ';') && window.PAINTED_FIELD_GLSL.includes('const bool massCards = ' + cards + ';'));
}
check('I: the ground and the tufts read the same masses in world metres (one function, in the shared field), ordinary rough in play only',
  s.includes('float massNoise(vec2 gp, float fine)') && html.includes('massFields && gType == 0.0 && uMapMode < 0.5 && uMoonGround < 0.5') &&
  html.includes('massNoise(gp, massFine(md))') && html.includes('float md = vTerrCam;') && html.includes('vTerrCam = length(mvPosition.xyz);') && html.includes('const massVary = window.ROUGH_MASS_FIELDS === true;') && vert.includes('bool massRough = massFields && painted && iClass < 0.5;') &&
  vert.includes('massNoise(iBase.xz, massFine(md))'));
check('J: the rough tufts take the ground colour, without ink or straw', vert.includes('if (massCards && massRough) { vCol = vGround; vMeadow.z = 1.0; }') &&
  frag.includes('float massC = vMeadow.z;') && /inkW[^;]*\(1\.0 - massC\)/.test(frag));
check('L: hue-shifted masses with a large layer, the blade its ground\'s colour, F\'s density (no edge control)', s.includes('vec3(1.30, 1.13, 0.98)') &&
  s.includes('vec3(0.68, 0.90, 1.04)') && s.includes('if (massHue) { mid = mid * 0.3 + gdNoise(') && frag.includes("massHue ? 'mix(vec3(0.97, 0.985, 0.99), vec3(1.05, 1.01, 0.99), a.r)'") && frag.includes('if (${massHue} && massC > 0.5) col *= vec3(0.81, 0.88, 0.95);') &&
  s.includes("const massEdges = roughPaint === 'k';"));
check('M: the rough tufts taller on a step between two masses, the same masses as the colour, held back round a resting ball',
  s.includes("const massTall = roughPaint === 'm';") && vert.includes('if ((${massTall} || massBlades) && painted && iClass < 0.5) {') &&
  vert.includes('float sd = min(abs(n0 - th.x), abs(n0 - th.y)) / max(length(gr), 1e-4);') &&
  vert.includes('smoothstep(0.9, 1.7, distance(iBase.xz, uBallT.xy)) : 1.0);') && vert.includes("h *= 1.0 + ${massBlades ? '0.4' : (MASS_TALL - 1).toFixed(2)} * tall;"));
check('N: the steps drawn as blade tips in the ground only (world slope from the screen slopes), tufts leaning over the neighbour',
  s.includes('float massBladeNoise(vec2 gp, float n, vec2 g, float pxm) {') && s.includes('float massBladeRow(vec2 gp, vec2 u, float sp, float len, float seed) {') &&
  html.includes('mn = massBladeNoise(gp, mn0, gn, pxm);') && html.includes('massTone(mn, max(0.012, fwidth(mn0) * 0.8))') &&
  !vert.includes('massBladeNoise(') && vert.includes('if (massBlades) mLean = (n0 > tx ? -1.0 : 1.0) * gr / max(length(gr), 1e-4) * 0.5 * tall;') &&
  vert.includes('clLean += mLean;'));
check('K: placed by the masses only in the rough sward, the edge row as F', s.includes('else if (massEdges) {') &&
  s.includes('if (share >= md * ms) continue;'));
{
  // the placement's noise is the shader's: the same constants, and the edge share is 1 / 0.6 / 0.2 with about 20 % inside
  const port = s.slice(s.indexOf('    const f32 = Math.fround;'), s.indexOf('    function clusterNoise(x, z) {'));
  const m = vm.runInNewContext(port + '\n({ massNoiseJs, massEdgeShare })', {});
  const consts = ['0.23', '13', '71', '0.62', '7', '1.1', '29', '2.6', '19', '0.72', '0.28', '0.65', '0.35'];
  const glsl = s.slice(s.indexOf('float massNoise(vec2 gp, float fine)'), s.indexOf('float massTone('));
  const js = s.slice(s.indexOf('function massNoiseJs('), s.indexOf('// K: where a rough tuft'));
  check('K: the JavaScript noise has the shader\'s constants', consts.every(c => glsl.includes(c) && js.includes(c)) &&
    glsl.includes('mat2(0.80, 0.60, -0.60, 0.80)') && glsl.includes('mat2(0.6, -0.8, 0.8, 0.6)') && glsl.includes('mat2(0.28, 0.96, -0.96, 0.28)'));
  const n = {}; let inRange = true, sum = 0, N = 20000, seed = 1;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < N; i++) {
    const x = rnd() * 400 - 200, z = rnd() * 400 - 200, v = m.massNoiseJs(x, z, 1), e = m.massEdgeShare(x, z);
    if (!(v >= 0 && v <= 1)) inRange = false;
    n[e] = (n[e] || 0) + 1; sum += e;
  }
  const inside = (n[0.2] || 0) / N;
  check('K: the edge share is 1 / 0.6 / 0.2, about a fifth of the rough inside a mass', inRange && Object.keys(n).length === 3 &&
    inside > 0.15 && inside < 0.35, { shares: n, avg: (sum / N).toFixed(3) });
}

if (failed) { console.log('\n' + failed + ' failed'); process.exit(1); }
console.log('\nall passed');
