// The fescue's colour patches and the seam between deep rough and fescue (terrain-shells.js GRASS_PATCH_GLSL, arcade.html), from the AG
// comparison (#292): on by default. AG itself (?roughPaint=ag) is now only the deep rough's own patches, in place of the painted rough's
// 25-60 m patches there. The fescue's panicle atlas and the lower deep-rough tufts near the camera were left out.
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
  return flat(win.GRASS_PATCH_GLSL || '');
}
const std = glslFor(''), ag = glslFor('?roughPaint=ag');

check('the patch GLSL is made, with its own noise (the card fragment shader has no gdNoise)', std.includes('floatgpNoise(vec2p)') && !std.includes('gdNoise'));
check('AG is off by default and on with roughPaint=ag', std.includes('constboolagDeep=false;') && ag.includes('constboolagDeep=true;'));
check('the fescue tone and the seam are in the GLSL either way', ['vec3fescueField(', 'vec3grassSeam(', 'vec3agDeepTone('].every(function (f) { return std.includes(f) && ag.includes(f); }));
check('the seam is not looked for beyond 22 m (8 reads of the ground map)', std.includes('if(dist>=22.0)returntc;'));
check('the fescue has no tussock layer of its own (LINKS FESCUE in arcade.html sets how dry each tussock is)',
  (function () { const f = std.slice(std.indexOf('vec3fescueField('), std.indexOf('vec3agDeepTone(')); return f.length > 0 && !/gpNoise\(p\*0\.85/.test(f); })());

const pg = flat(page), sh = flat(shells);
check('the ground shader includes the patch GLSL, and so does the surround', (pg.match(/\$\{window\.GRASS_PATCH_GLSL\}/g) || []).length === 2);
check('the ground: the fescue toned and the seam drawn by default (no AG condition), not on the map or the moon',
  pg.includes('if((gType==1.0||gType==6.0)&&uMapMode<0.5&&uMoonGround<0.5){if(gType==6.0)tc=fescueField(tc,gp);elseif(agDeep)tc=agDeepTone(tc,gp);tc=grassSeam(tc,map,vUv,gp,'));
check('AG replaces the painted rough\'s dry and lush patches in the deep rough, it does not add to them',
  pg.includes('floatrPatch=rAmt*(agDeep&&gType==1.0?0.0:1.0);') && pg.includes('rDry*rPatch*') && pg.includes('rLush*rPatch*') && !pg.includes('rDry*rAmt*'));
check('the surround\'s deep rough sides follow AG the same way (no line at the plate\'s edge)',
  pg.includes('rDry*(1.0-sDeep)') && pg.includes('if(sDeep>0.0)tc=mix(tc,agDeepTone(tc,gp),sDeep);'));
check('the tufts: the fescue toned at its root by world position, as its ground; AG\'s deep rough the same',
  sh.includes('CONTACT_GLSL+window.GRASS_PATCH_GLSL+`') && sh.includes('if(vMeadow.x>2.5)col=fescueField(col,vRootW.xz);elseif(agDeep&&vMeadow.x>1.5)col=agDeepTone(col,vRootW.xz);'));

// left out of #292: the panicle atlas and the lower deep-rough tufts near the camera (they showed the ball in the deep rough)
check('one tuft atlas, the default', /const TUFT_URL = 'grass\/tuft-atlas\.webp\?v=\d+';/.test(shells) && !fs.existsSync(path.join(root, 'grass', 'tuft-atlas-ag.webp')));
check('the deep rough tufts keep their height near the camera', !/cameraPosition\.xz,\s*iBase\.xz/.test(shells));
check('no AG names left over', !/AG_TONE_GLSL|\bagTone\(|\bagMode\b/.test(shells + page));

console.log(failed ? '\n' + failed + ' failed' : '\nall passed');
process.exit(failed ? 1 : 0);
