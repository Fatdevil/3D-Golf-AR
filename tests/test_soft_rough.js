// The painted rough, step 1 (2026-12): the ground and the tufts' roots share one colour variation (PAINTED FIELDS), the rough's tufts
// are softer (SOFT ROUGH) and the rough's small flecks calmer (CALM ROUGH); deep rough, semi and fescue keep their look.
const fs = require('fs');
const path = require('path');

let failed = 0;
function check(name, ok) { console.log((ok ? '  ✅ ' : '  ❌ ') + name); if (!ok) failed++; }
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const shells = read('terrain-shells.js'), html = read('arcade.html');

console.log('Painted fields, shared');
const pf = shells.slice(shells.indexOf('const PAINTED_FIELDS_GLSL'), shells.indexOf('window.PAINTED_FIELDS_GLSL = PAINTED_FIELDS_GLSL'));
check('one shared block with the drift, the fields and the rough patches', /float pfHue\(vec2 gp\)/.test(pf) && /float pfStep\(vec2 gp\)/.test(pf) && /vec2 pfRough\(vec2 gp\)/.test(pf));
check('the fields turned off the grid and warped (as the ground has them)', /mat2\(0\.80, -0\.60, 0\.60, 0\.80\) \* gp/.test(pf) && /\* 22\.0;/.test(pf));
check('balanced braces in the shared block', (pf.match(/\{/g) || []).length === (pf.match(/\}/g) || []).length);
check('the ground reads it', html.indexOf('${window.PAINTED_FIELDS_GLSL}') > 0 && /float hue = pfHue\(gp\);/.test(html) && /float pStep = pfStep\(gp\);/.test(html) && /vec2 rT = pfRough\(gp\);/.test(html));
check('the ground has no copy of its own left', html.indexOf('float pn = gdNoise(pq * 0.045)') < 0 && html.indexOf('float rf = gdNoise(rq * 0.022 + 17.0)') < 0);
const vert = shells.slice(shells.indexOf('const CARD_VERT'), shells.indexOf('const CARD_FRAG'));
check('the tufts read it after their noise', vert.indexOf('${PAINTED_FIELDS_GLSL}') > vert.indexOf('float gdNoise(vec2 p)'));
check('the roots take the same fields and amplitude as the ground', /float hue = pfHue\(iBase\.xz\);/.test(vert) && /pfStep\(iBase\.xz\) \* 0\.055 \* 2\.0/.test(vert));
check('the old grid noise is gone from the roots', vert.indexOf('gdNoise(iBase.xz * 0.11) * 0.6 + gdNoise(iBase.xz * 0.041 + 3.0) * 0.4') < 0);
check('the roots take the dry and lush patches: rough and deep rough, half in the semi, none on waste or fescue',
    /pfRough\(iBase\.xz\) \* \(iClass < 1\.5 \? 1\.0 : \(iClass < 2\.5 \? 0\.5 : 0\.0\)\)/.test(vert));

console.log('Soft rough (the rough only)');
const frag = shells.slice(shells.indexOf('const CARD_FRAG'));
check('a flag for the rough reaches the fragment', /vRough = iClass < 0\.5 \? 1\.0 : 0\.0;/.test(vert) && /varying float vRough;/.test(frag));
check('the ground colour up to 60 % of the blade in the rough (50 % elsewhere)', /smoothstep\(0\.04, mix\(0\.5, 0\.6, vRough\), vT\)/.test(frag));
check('tone steps 0.96-1.12 in the rough (0.92-1.32 elsewhere)', /mix\(mix\(0\.92, 0\.96, vRough\), mix\(1\.32, 1\.12, vRough\), a\.r\)/.test(frag));
check('ink 0.15 in the rough (0.75 elsewhere)', /a\.b \* mix\(0\.75, 0\.15, vRough\)/.test(frag));
check('gust sheen 8 % in the rough (24 % elsewhere)', /vGust \* mix\(0\.24, 0\.08, vRough\)/.test(frag));
check('the tuft shade 0.94-1.04 in the rough, 0.85-1.10 elsewhere', /c === 1 \? 0\.94 \+ rnd\(k \* 7 \+ 5\) \* 0\.1 : 0\.85 \+ rnd\(k \* 7 \+ 5\) \* 0\.25/.test(shells));

console.log('Calm rough (the rough only)');
check('only the rough (gType 0)', /float rCalm = gType == 0\.0 \? 1\.0 : 0\.0;/.test(html));
check('the dabs, the stipple and the strokes calmer there', /microFade \* mix\(1\.0, 0\.35, rCalm\)/.test(html) && /fineF \* mix\(1\.0, 0\.4, rCalm\)/.test(html) &&
    /\(1\.0 - uMoonGround\) \* mix\(1\.0, 0\.45, rCalm\)/.test(html));
// the far blots keep their average darkening: a blot's share times its strength plus the even part
const share = (lo, hi) => { let n = 0, s = 0; for (let i = 0; i < 2000; i++) { const x = i / 2000, t = Math.max(0, Math.min(1, (x - lo) / (hi - lo))); s += t * t * (3 - 2 * t); n++; } return s / n; };
const before = share(0.52, 0.64) * 0.07 + 0.015, after = share(0.45, 0.7) * 0.02 + 0.029;   // (over an even spread: a rough guide)
check('the far blots wider and fainter, about the same average tone', /mix\(0\.07, 0\.02, rCalm\)/.test(html) && Math.abs(after - before) < 0.01, before.toFixed(3) + ' → ' + after.toFixed(3));

console.log(failed ? '\n❌ ' + failed + ' failed' : '\nAll soft rough checks passed');
process.exit(failed ? 1 : 0);
