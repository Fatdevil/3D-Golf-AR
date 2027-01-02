// The fescue's colour patches and the seam between deep rough and fescue (terrain-shells.js GRASS_PATCH_GLSL, arcade.html), from the AG
// comparison (#292), on by default. Left out of #292: AG's deep rough patches (?roughPaint=ag), the fescue's panicle atlas and the lower
// deep-rough tufts near the camera.
// terrain-shells.js is run for real (in a bare context, no renderer); the shaders are read with the spaces taken out, so a reformat
// (or a comment) does not break the checks.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const root = path.join(__dirname, '..');
let failed = 0;
function check(name, ok, detail) { if (!ok) failed++; console.log((ok ? '  ✅ ' : '  ❌ ') + name + (detail ? '  ' + detail : '')); }
const read = function (f) { return fs.readFileSync(path.join(root, f), 'utf8'); };
const flat = function (s) { return s.replace(/\/\/[^\n]*/g, '').replace(/\s+/g, ''); };   // without line comments and spaces
const shells = read('terrain-shells.js'), page = read('arcade.html');

// the GLSL as terrain-shells.js makes it, with and without ?roughPaint=ag
function glslFor(search) {
  const noop = function () { return noop; };
  const THREE = new Proxy({}, { get: function () { return function () {}; } });
  const win = { location: { search: search }, addEventListener: noop, matchMedia: function () { return { matches: false }; } };
  const ctx = { window: win, THREE: THREE, navigator: { userAgent: '', maxTouchPoints: 0 },
    localStorage: { getItem: function () { return null; }, setItem: noop, removeItem: noop },
    document: { createElement: function () { return { getContext: noop }; }, addEventListener: noop }, URLSearchParams: URLSearchParams,
    console: console, performance: { now: function () { return 0; } }, Image: function () {}, fetch: function () { return new Promise(function () {}); },
    setTimeout: setTimeout, clearTimeout: clearTimeout };
  vm.runInNewContext(shells, ctx);
  return flat((win.GRASS_PATCH_GLSL || '') + (win.GRASS_SEAM_GLSL || ''));
}
const std = glslFor(''), ag = glslFor('?roughPaint=ag');

check('the patch GLSL is made, with its own noise (the card fragment shader has no gdNoise)', std.includes('floatgpNoise(vec2p)') && !std.includes('gdNoise'));
check('the fescue tone and the seam are in the GLSL, the same with or without roughPaint=ag', std.includes('vec3fescueField(') && std.includes('vec3grassSeam(') && ag === std);
check('the seam is not looked for beyond 22 m (8 reads of the surfaces)', std.includes('if(dist>=22.0)returntc;'));
check('the fescue has no tussock layer of its own (LINKS FESCUE in arcade.html sets how dry each tussock is)',
  (function () { const f = std.slice(std.indexOf('vec3fescueField('), std.indexOf('vec3grassSeam(')); return f.length > 0 && !/gpNoise\(p\*0\.85/.test(f); })());

const pg = flat(page), sh = flat(shells);
// (and the shader of the ground round the plate: the dunes of a links land, arcade-surround-land.js)
check('the ground shader and the one round the plate include the patch GLSL (once each)', (pg.match(/\$\{window\.GRASS_PATCH_GLSL\}/g) || []).length === 2);
const patch = /vec3 t = mix\(vec3\(([^)]*)\), vec3\(([^)]*)\)[\s\S]*?t = mix\(t, vec3\(([^)]*)\)/.exec(fs.readFileSync(path.join(__dirname, '..', 'terrain-shells.js'), 'utf8'));
check('no patch of the fescue is green: none turns the straw from red toward green', !!patch && [1, 2, 3].every(function (i) { const c = patch[i].split(',').map(Number); return c[1] <= c[0] + 0.001; }), patch && patch.slice(1));
// (all of it on unpainted fescue; calmer where a shade is painted, surface-tones.js)
check('the ground: the fescue toned and the seam drawn, not on the map or the moon',
  pg.includes('if((gType==1.0||gType==6.0)&&uMapMode<0.5&&uMoonGround<0.5){if(gType==6.0)tc=fescueField(tc,gp,0.75*fesShade,uGrassForm>0.5?texture2D(uGrassMap,gp/600.0+0.5).g*2.0-1.0:0.0,1.0-smoothstep(0.15,0.65,pxm));if(gType==6.0&&uFesSnow>0.5){') && pg.includes('if(uFesSnow<0.5)tc=grassSeam(tc,vUv,gp,gType==1.0,'));
// winter (December 2026): a yellow field beside the snow read as a fault; the straw stands in drifts of snow, on the plate, round it and in the tufts
check('winter: snow between the straw in all three shaders, only where the ground is snow',
  (pg.match(/fescueSnow\(/g) || []).length === 3 && (pg.match(/uniforms\.uFesSnow=/g) || []).length === 2 && sh.includes('uFesSnow:window.fescueSnowUniform') && sh.includes('if(vMeadow.x>2.5&&uFesSnow>0.5){') && sh.includes('window.LandCover.snowy()?1:0;'));
check('the painted rough\'s dry and lush patches in the rough and deep rough are as before (as much of them as the grass character leaves: all, when a course has none)', pg.includes('rDry*rAmt*uGrassCh.w*(1.0-uMoonGround)') && pg.includes('rLush*rAmt*uGrassCh.w*(1.0-uMoonGround)') && require('../grass-character.js').amounts(null).patches === 1);
check('the tufts: the fescue toned at its root by world position, as its ground',
  sh.includes('CONTACT_GLSL+window.GRASS_PATCH_GLSL+`') && sh.includes('if(vMeadow.x>2.5)col=fescueField(col,vRootW.xz,0.75*smoothstep(0.03,0.06,length(vFesStraw-uFesLinks.rgb)),vFesForm,1.0);') && sh.includes('vFesForm=isFes*uGrassForm>0.5?texture2D(uGrassMap,iBase.xz/uWorld+0.5).g*2.0-1.0:0.0;'));
// (user, December 2026: round fields read as camouflage, and none at all as bare sand)
const long = (function () { const g = std.slice(std.indexOf('vec3fescueField('), std.indexOf('vec3grassSeam(')); return [...g.matchAll(/gpNoise\(q\*vec2\(([\d.]+),([\d.]+)\)/g)].map(function (m) { return m[2] / m[1]; }); })();
check('the fescue is combed: every field in it is a streak, several times longer than wide, and all along one bearing', long.length === 3 && long.every(function (r) { return r > 3.5; }), long.map(function (r) { return r.toFixed(1); }).join(' '));

// (the picture's soft edge is half straw, half grass: raw straw in the rough shone as a yellow line round the dune, most in the desert)
check('at the fescue\'s edge each side takes its colour, and its plan, from its own ground further in', pg.includes('if((sType==6.0||sType==0.0)&&uGrassForm>0.5&&uMapMode<0.5&&bkPx<0.6){')
  && pg.includes('*(sType==6.0?rimD.x:-rimD.x);') && pg.includes('surfType(surfOf(BK_TEX(uSurfMap,rimQ,bkL)))==sType){gc=mix(gc,BK_TEX(map,rimQ,bkL+1.0).rgb,rimK);diffuseColor.rgb=gc;fesRim=rimK;}')
  && pg.includes('gPlanAt(mix(gK,sType==6.0?vec4(0.0,1.0,1.0,0.0):vec4(0.0),fesRim))'));

// left out of #292: AG's deep rough, the panicle atlas and the lower deep-rough tufts near the camera (they showed the ball in the deep rough)
check('one tuft atlas, the default', /const TUFT_URL = 'grass\/tuft-atlas\.webp\?v=\d+';/.test(shells) && !fs.existsSync(path.join(root, 'grass', 'tuft-atlas-ag.webp')));
check('the deep rough tufts keep their height near the camera', !/cameraPosition\.xz,\s*iBase\.xz/.test(shells));
check('no AG names left over', !/AG_TONE_GLSL|\bagTone\(|\bagMode\b|\bagDeep|roughPaint === 'ag'/.test(shells + page));

console.log(failed ? '\n' + failed + ' failed' : '\nall passed');
process.exit(failed ? 1 : 0);
