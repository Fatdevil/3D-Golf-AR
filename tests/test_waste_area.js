/**
 * The waste area (2026-12): its own look in the ground shader and its own wild grass, the same on every course (the biome gives the colours).
 * 1. The ground shader tells waste from the painted colour (uGdCols[7] = wasteColor) and gives it its own look: no square fields, grit,
 *    pebbles with a shadow, a ragged edge where the grass frays into it (the ring counts grass as "not waste and not sand").
 * 2. The grass class map has a waste class (4) from the paint (arcade.html rebuildRoughMask, read by terrain-shells.js setClassMap):
 *    no flowers on it, and the wild grass grows on it in patches (none on the moon, sparse in the desert).
 * Run: node tests/test_waste_area.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'arcade.html'), 'utf8');
const shells = fs.readFileSync(path.join(root, 'terrain-shells.js'), 'utf8');
const smart = fs.readFileSync(path.join(root, 'smart-builder.js'), 'utf8');

let failed = 0;
function check(name, ok, detail) {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (detail && !ok ? '  ' + detail : ''));
  if (!ok) failed++;
}

console.log('Ground shader');
check('nine detail colours, the waste eighth (the links fescue last)', /uniform vec3 uGdCols\[9\];/.test(html) && /cfg\.fairwayColor \|\| '#79b84f', cfg\.wasteColor \|\| '#c2af7c',\s*cfg\.linksColor \|\| '#a8984e'\]/.test(html));
check('waste is its own type, nearest colour, not on green or fairway', /if \(gd7 < 0\.04 && gd7 < gBest && gd7 < gNo\) \{ gBest = gd7; gType = 5\.0; \}/.test(html));
check('no square colour fields on waste', /pAmp \*= 1\.0 - gWaste;/.test(html));
check('the waste look: fields, grit, pebbles with a shadow', /if \(gWaste > 0\.5\) \{/.test(html) && /float pSh = /.test(html) && /wc = mix\(wc, pCol, pIn \* far\);/.test(html));
check('the ragged edge counts grass as not waste and not sand',
  /float isG = smoothstep\(0\.02, 0\.04, g7\) \* smoothstep\(0\.035, 0\.07, dot\(sc - uGdCols\[4\], sc - uGdCols\[4\]\)\);/.test(html));
check('the bunker lip stays off waste (on sand only, and waste is not sand to the contour)', /if \(gSand > 0\.5 && gGreen < 0\.5 && pxm < 0\.7\)/.test(html) && /float bkGr = notSand\(bkC\);/.test(html) && /float notSand\(vec3 c\) \{[^}]*dot\(c - uGdCols\[7\], c - uGdCols\[7\]\)/.test(html));

console.log('Grass class map');
check('waste class (4) from the paint', /'WASTE': \[4, wsR, wsG, wsB, 3000\]/.test(html) && /SurfaceClassifier\.forData\(tData, null, cfg\)/.test(html) && /window\._terrainShells\.setClassMap\(cls, n\)/.test(html));
check('no 4096 rough mask any more (nothing read it): the brush and the polygon paint do not paint one', !/roughMaskCtx|roughMaskCanvas|roughMaskTex/.test(html + smart));

console.log('Wild grass');
check('the class map is taken as it is (no border map)', /setClassMap\(cls, n\) \{/.test(shells) && !/setEdgeMapFromMask|_edgeTex/.test(shells));
check('no flowers on waste', /if \(!fc \|\| fc === 4\) continue;/.test(shells));
check('the tuft shader has the waste colour for class 3', /iClass < 2\.5 \? uSemiCol : \(iClass < 3\.5 \? uWasteCol/.test(shells) && /if \(iClass > 2\.5 && iClass < 3\.5\) vGround = uWasteGround;/.test(shells));
// the colour and density functions, run
const fnSrc = shells.slice(shells.indexOf('    const WASTE_DENSITY'), shells.indexOf('    // The rough\'s style.'));
const ctx = {}; vm.runInNewContext(fnSrc + '\nthis.c = wasteGrassColor; this.d = wasteGrassDensity;', ctx);
check('summer: dry olive', ctx.c({}, 'GLOBAL') === '#8d9a52');
check('desert: sage, sparse', ctx.c({}, 'DESERT') === '#8f8e55' && ctx.d('DESERT') < 0.5 && ctx.d('GLOBAL') === 1);
check('moon: none', ctx.c({}, 'MOON') === null);
check('a biome can name its own', ctx.c({ wasteGrassColor: '#123456' }, 'GLOBAL') === '#123456');

console.log(failed ? '\n❌ ' + failed + ' failed' : '\nAll waste area checks passed');
process.exit(failed ? 1 : 0);
