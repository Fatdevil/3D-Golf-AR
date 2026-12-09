/**
 * The waste area (2026-12): its own look in the ground shader and its own wild grass, the same on every course (the biome gives the colours).
 * 1. The ground shader tells waste from the painted colour (uGdCols[7] = wasteColor) and gives it its own look: no square fields, grit,
 *    pebbles with a shadow, a ragged edge where the grass frays into it (the ring counts grass as "not waste and not sand").
 * 2. The rough mask has a waste class (B=128) from the paint, the brush and the polygon paint; terrain-shells.js reads it as class 4,
 *    the border map stops at it, no flowers on it, and the wild grass grows on it in patches (none on the moon, sparse in the desert).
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
check('the bunker lip stays off waste (only sand or unknown ground)', /gGreen < 0\.5 && \(gSand > 0\.5 \|\| gType < -0\.5\)/.test(html));

console.log('Rough mask');
check('waste class from the paint (B=128)', /bestType === 2 \? 255 : \(bestType === 5 \? 128 : 0\)/.test(html) && /distWaste < threshBK && distWaste < bestDist && distWaste < noGrass/.test(html));
check('the brush writes waste as B=128', /sSurf === 'waste'\) \{\s*maskColor = 'rgb\(0, 0, 128\)'/.test(html));
check('the polygon paint writes waste as B=128', /surface === 'waste'\) maskColor = 'rgb\(0, 0, 128\)'/.test(smart));

console.log('Wild grass');
check('class 4 from B=128, not grass for the border map', /maskRGBA\[i \+ 2\] === 128 \? 4 : /.test(shells) && /d\[y \* n \+ x\] = c && c !== 4 \? INF : 0;/.test(shells));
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
