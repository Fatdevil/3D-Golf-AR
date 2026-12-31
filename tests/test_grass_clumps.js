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
check('the clump tints its tufts', /\(clId - 0\.5\) \* 2\.0 \* \(1\.0 - snowK\)\) \* mix\(1\.05, 0\.93, clEdge\)/.test(vert));
check('the gust sheen is set at every level (stronger in Ultra)', /if \(uWindStr > 0\.0\) \{\s*float gu = windGust\(iBase\.xz\);\s*vGust = gu \* min\(1\.0, uWindStr \* 3\.0\) \* \(uGrassUltra > 0\.5 \? 1\.0 : 0\.7\)/.test(vert));
check('the per-tuft flutter stays Ultra only', /if \(uGrassUltra > 0\.5\) \{\s*float ph = gdHash/.test(vert));
check('both painted branches show the sheen', /tip \*= 1\.0 \+ vGust \* mix\(0\.24, 0\.08, soft\)/.test(frag) && /col \*= 1\.0 \+ vGust \* 0\.2/.test(frag));
check('the lean never turns upwind', /return uWindStr \* max\(0\.05, 0\.5 \+ 0\.6 \* g\)/.test(s));

const html = fs.readFileSync(path.join(__dirname, '..', 'arcade.html'), 'utf8');
check('terrain and cards share the same world-space field', html.includes('${window.PAINTED_FIELD_GLSL}') &&
  html.includes('float pStep = paintedField(gp)') && vert.includes('${PAINTED_FIELD_GLSL}') && vert.includes('paintedField(iBase.xz)'));
check('only ordinary rough cards get soft tips', vert.includes('vSoft = iClass < 0.5 ? (collar ? 2.0 : 1.0) : 0.0;') &&
  frag.includes('mix(0.75, 0.15, soft)') && frag.includes('mix(mix(0.96, 0.90, vMeadow.z), mix(1.12, 1.26, vMeadow.z), a.r), soft)') &&
  vert.includes('if (iClass > -0.5 && iClass < 0.5 && !collar) vMeadow.z = smoothstep(0.21, 0.31, iParam.x);'));   // (the tall ones inside the rough read more; the row at its edge does not)
check('only ordinary rough in play gets quieter marks', html.includes('float markStrength = gType == 0.0 && uMapMode < 0.5 && uMoonGround < 0.5') &&
  html.includes('st * markStrength - 0.03') && html.includes('0.07 * markStrength + 0.015'));
check('ordinary painted rough fades into the rendered ground without cutting holes in the canvas',
  frag.includes('mix(1.0, smoothstep(0.0, mix(0.72, 0.26, vMeadow.z), vT), soft)') && frag.includes(', coverage);') &&
  s.includes('blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor'));
// the comparisons A-H are gone (2026-12): one look, no ?roughPaint= and no flag left over
check('no rough comparison modes left', !/roughPaint\s*[=!]==|get\('roughPaint'\)|softCards|softGround|fullerGrass|ballTurf|strongTurf|turfPatch|uTurfC|patchTall|TURF_TALL/.test(s + html) &&
  s.includes('const vec3 roughLift = vec3(1.17, 1.18, 1.24);') && s.includes('blending: THREE.CustomBlending,'));
check('extra width fades at the ball and only affects painted rough and links',
  vert.includes('if (painted && (links || iClass < 0.5)) {') &&
  vert.includes('links ? smoothstep(0.35, 1.15, distance(iBase.xz, uBallT.xy))'));
// the rough has no sight-line fade: its widening must clear the ball over the same 0.9 - 1.7 m as its height clearance
check('the rough widening fades over the same range as the rough height clearance round the ball',
  vert.includes('h *= mix(0.7, 1.0, smoothstep(0.9, 1.7, distance(iBase.xz, uBallT.xy)))') &&
  vert.includes(': smoothstep(0.9, 1.7, distance(iBase.xz, uBallT.xy))) : 1.0)'));
check('terrain shadow transition uses existing grass detail outside the map and moon',
  html.includes('gGrassEdge = vec2(gRough * (1.0 - uMapMode) * (1.0 - uMoonGround) * coarseF') &&
  html.includes('gGrassEdge.x * smoothstep') && html.includes('#define TOON_GRASS_EDGE'));
// rough in full sun (tL from 0.95) keeps the lit step: the softening is held to the band round the step at tL 0.833
check('the shadow-edge softening leaves rough in full sun on the lit step', html.includes('* (1.0 - smoothstep(0.833, 0.95, tL)))'));
// the near layer: short rough round the camera, faded out by TURF_RADIUS
check('the near layer fades round the camera', vert.includes('if (iClass < -0.5) {') && vert.includes('float d = distance(cameraPosition, iBase);') &&
  s.includes('const x = cp.x + half') === false && s.includes('x = cp.x + half, z = cp.z + half;'));
// the near zone: a denser mat out to 12 m (full height to 7 m), twice the tufts, still only from HIGH up (phones keep their grass)
check('the near zone: 12 m, fading from 7 m, twice as dense, HIGH and above only',
  vert.includes('h *= 1.0 - smoothstep(${TURF_FADE.toFixed(1)}, ${TURF_RADIUS.toFixed(1)}, d);') &&
  s.includes('const TURF_RADIUS = 12;') && s.includes('const TURF_FADE = 7;') &&
  s.includes('near ? Math.min(20, preset.density * 4 * r) * TURF_DENSITY :') && s.includes('const TURF_DENSITY = 2;') &&
  s.includes('preset.density >= CARDS.HIGH.density'));
// the inner ring: three times the near tufts within 3 m of the camera, the extra ones (iClass -2) dropped past 3.5 m
check('the inner ring: extra tufts within 3 m, dropped past it',
  s.includes('const TURF_INNER = 3;') && s.includes('const TURF_INNER_DENSITY = 3;') &&
  s.includes('const tries = near ? Math.round(baseTries * TURF_INNER_DENSITY) : baseTries;') &&
  s.includes('klass.push(near ? (k < baseTries ? -1 : -2) : c - 1);') &&
  vert.includes('(iClass < -1.5 && d >= ${(TURF_INNER + 0.5).toFixed(1)})') &&
  vert.includes('if (iClass < -1.5) h *= 1.0 - smoothstep(${(TURF_INNER - 0.5).toFixed(1)}, ${(TURF_INNER + 0.5).toFixed(1)}, d);'));
// BALL COLLAR: a ring of short tufts round a ball at rest in the rough or semi-rough, on the card material, solid at the root
check('the ball collar: its own height, the rough\'s colour, solid roots, only round a resting ball on rough or semi-rough',
  vert.includes('bool collar = iParam.w > 1.5;') && vert.includes('if (collar) h = iParam.x * (iClass < 0.5 ? uCardH.x : uCardH.z);') &&
  vert.includes('vCol = base * (collar ? iParam.w - 2.0 : iParam.w)') && vert.includes('vSoft = iClass < 0.5 ? (collar ? 2.0 : 1.0) : 0.0;') &&
  frag.includes('float coverage = vSoft > 1.5 ? 1.0 :') && s.includes('const collarOn = this.cardTune.rough.amount > 0 && (collarCls === 1 || (collarCls === 3 && this.cardSemi));') &&
  s.includes('this._updateCollar(collarOn, bm, collarCls);') &&
  s.includes("!(typeof window.isBallFlying === 'function' && window.isBallFlying())") && s.includes('if (this._collar) this._updateCollar(false);'));
check('painted deep and links use their own classes', vert.includes('deep = painted && iClass == 1.0') &&
  vert.includes('links = painted && iClass == 4.0') && vert.includes('paintedField(iBase.xz) * 0.11'));
check('a shared wind front drives links bend and sheen only with wind', vert.includes('if (links && uWindStr > 0.0)') &&
  vert.includes('0.82 * swell') && vert.includes('mix(vGust, swell'));
// the deep rough and the fescue hide a sunken ball (the lie marker shows it): no thinning across the sight line to it any more
check('tall grass is not thinned across the sight line to the ball', !vert.includes('vMeadow.yzw') && !frag.includes('length(vMeadow.yzw)') &&
  !s.includes('uBallCenter') && frag.includes('coverage = smoothstep(0.0, vMeadow.x > 2.5 ? 0.3 : 0.48, vT);'));

if (failed) { console.log('\n' + failed + ' failed'); process.exit(1); }
console.log('\nall passed');
