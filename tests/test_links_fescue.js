/**
 * Links fescue (2026-12): the deep rough as on an old, dry British links course. Airy tussocks of hair-fine blades and fine stems with
 * open seed heads (two new cells in the tuft atlas), green at the foot and straw gold up the blade, tussocks of green and gold side by
 * side, and the ground under them tawny with the same noises, so tussocks and ground match. Per world: the straw colour and how dry
 * (winter's fescue stays snow clumps, the moon's stays rock). The desert's red fescue becomes pale straw.
 * Run: node tests/test_links_fescue.js
 */
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'arcade.html'), 'utf8');
const shells = fs.readFileSync(path.join(root, 'terrain-shells.js'), 'utf8');
const builder = fs.readFileSync(path.join(root, 'tools/grass/build_tuft_atlas.py'), 'utf8');

let failed = 0;
function check(name, ok, detail) {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (detail && !ok ? '  ' + detail : ''));
  if (!ok) failed++;
}

console.log('Tuft atlas');
const webp = fs.readFileSync(path.join(root, 'grass/tuft-atlas.webp'));
// VP8L (lossless) header: the width is 14 bits after the signature byte
const w = webp.slice(12, 16).toString() === 'VP8L' ? 1 + (webp.readUInt32LE(21) & 0x3fff) : -1;
check('six cells (1536 x 256)', w === 1536, 'width ' + w);
check('the code knows six cells and loads the new atlas', /const CARD_CELLS = 6;/.test(shells) && /tuft-atlas\.webp\?v=3/.test(shells));
check('the builder draws the fescue cells', /def render_fescue\(/.test(builder) && /def fescue_head\(/.test(builder) && (builder.match(/fescue=True/g) || []).length === 2);

console.log('The deep rough');
const m = shells.match(/const CARD_CLASS_CELLS = (\[.*\]);/);
const cells = m ? JSON.parse(m[1]) : null;
check('fescue shows only the fescue cells, mostly the tussock', cells && cells[2].every(c => c === 4 || c === 5) && cells[2].filter(c => c === 4).length > cells[2].length / 2);
check('the other classes keep their tufts', cells && JSON.stringify(cells[1]) === '[0,2,0,0,2,0]' && JSON.stringify(cells[4]) === '[1,1,3,0]');

console.log('Per world');
const t = shells.match(/const FESCUE_LINKS = \{([\s\S]*?)\};/);
const table = {};
if (t) t[1].replace(/([A-Z_]+): \['(#[0-9a-f]{6})', ([\d.]+)\]/g, (_, k, c, d) => { table[k] = [c, +d]; });
check('summer, autumn and every desert dry', ['GLOBAL', 'AUTUMN', 'DESERT', 'DESERT_SUNSET', 'DESERT_AUTUMN', 'DESERT_COLD', 'DESERT_WINTER'].every(k => table[k] && table[k][1] > 0.5), JSON.stringify(table));
check('winter, snow and the moon untouched', !table.WINTER && !table.SNOW && !table.MOON);
check('the straw is light and warm (not red, not grey)', Object.values(table).every(([c]) => {
  const n = parseInt(c.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  return r > 180 && g > 140 && r >= g && g > b && r - b < 110;
}), JSON.stringify(table));

console.log('Shaders');
check('one shared uniform, also in the ground shader', /window\.fescueLinksUniform = window\.fescueLinksUniform \|\|/.test(shells) && /shader\.uniforms\.uFesLinks = window\.fescueLinksUniform;/.test(html) && /uniform vec4 uFesLinks;/.test(html));
check('the tussock and the ground use the same noise', /float fesN = gdNoise\(iBase\.xz \* 0\.09\) \* 0\.6 \+ gdNoise\(iBase\.xz \* 0\.31 \+ 7\.0\) \* 0\.4;/.test(shells) && /float fesN = gdNoise\(gp \* 0\.09\) \* 0\.6 \+ gdNoise\(gp \* 0\.31 \+ 7\.0\) \* 0\.4;/.test(html));
check('the ground changes only on the deep rough', /if \(gType == 1\.0 && uFesLinks\.w > 0\.0\) \{/.test(html));
check('the straw follows the biome also with the cards off', /update\(time, camera\) \{[\s\S]{0,400}if \(hex !== this\._lastHex\)[\s\S]{0,120}if \(!this\.cardsOn && !this\.flowersOn\) return;/.test(shells));

console.log(failed ? '\n❌ ' + failed + ' failed' : '\n✅ links fescue OK');
process.exit(failed ? 1 : 0);
