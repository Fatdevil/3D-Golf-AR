// roughPaint=ag (terrain-shells.js, arcade.html): the default deep rough and links fescue in broad colour patches, a soft seam between
// them, airy fescue panicles and lower deep-rough tufts close to the camera. All of it only with ?roughPaint=ag: without it the
// ground, the tufts and the atlas are the default's.
const fs = require('fs');
const path = require('path');
let failed = 0;
function check(name, ok, info) { if (!ok) failed++; console.log((ok ? '  ✅ ' : '  ❌ ') + name + (info ? '  ' + info : '')); }
const root = path.join(__dirname, '..');
const s = fs.readFileSync(path.join(root, 'terrain-shells.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'arcade.html'), 'utf8');
const vert = s.slice(s.indexOf('const CARD_VERT'), s.indexOf('const CARD_FRAG'));
const frag = s.slice(s.indexOf('const CARD_FRAG'), s.indexOf('const CARDS = {'));
const ag = s.slice(s.indexOf('window.AG_TONE_GLSL = `'), s.indexOf('const PAINTED_FIELD_GLSL'));

check('AG is its own mode, off without roughPaint=ag', s.includes("const agTone = roughPaint === 'ag';") && ag.includes('const bool agMode = ${agTone};'));
check('the AG shader code has its own noise (the card fragment shader has no gdNoise)', ag.includes('float agNoise(vec2 p)') && !ag.includes('gdNoise'));
check('the ground: deep rough and fescue toned and seamed only in AG, not on the map or the moon',
  html.includes('${window.AG_TONE_GLSL}') &&
  html.includes('if (agMode && (gType == 1.0 || gType == 6.0) && uMapMode < 0.5 && uMoonGround < 0.5) {') &&
  html.includes('tc = agTone(tc, gp, gType == 6.0);') && html.includes('tc = agSeam(tc, map, vUv, gp, gType == 1.0 ? uGdCols[8] : uGdCols[1]'));
check('the tufts: deep rough and fescue toned by their root, the same pattern as their ground', s.includes('CONTACT_GLSL + window.AG_TONE_GLSL + `') &&
  frag.includes('if (agMode && vMeadow.x > 1.5) col = agTone(col, vRootW.xz, vMeadow.x > 2.5);'));
check('deep rough is lifted a little (x1.14, its patches within 0.84-1.18): a lighter deep rough, not a rough', ag.includes('return c * 1.14 * t * (1.0 + 0.10 * (tuss - 0.5));'));
check('the deep rough tufts lower near the camera only in AG', vert.includes('if (${agTone} && uToonWorld > 0.5 && iClass == 1.0) h *= mix(0.5, 1.0, smoothstep(0.7, 2.6, distance(cameraPosition.xz, iBase.xz)));'));
check('the panicle atlas only in AG', s.includes("const TUFT_URL = agTone ? 'grass/tuft-atlas-ag.webp?v=1' : 'grass/tuft-atlas.webp?v=3';"));

// the AG atlas: the default's, with only the fescue cells (4, 5) changed (tools/grass/panicle_atlas.py; node reads no webp)
let atlasOk = false, info = '';
try {
  const a = fs.readFileSync(path.join(root, 'grass', 'tuft-atlas.webp')), b = fs.readFileSync(path.join(root, 'grass', 'tuft-atlas-ag.webp'));
  atlasOk = a.length > 1000 && b.length > 1000 && fs.existsSync(path.join(root, 'tools', 'grass', 'panicle_atlas.py'));
  info = 'webp ' + a.length + ' / ' + b.length + ' bytes';
} catch (e) { info = e.message; }
check('the AG atlas and its generator are there', atlasOk, info);

console.log(failed ? '\n' + failed + ' failed' : '\nall passed');
process.exit(failed ? 1 : 0);
