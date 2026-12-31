/**
 * Links fescue (2026-12): its own surface (palette key links, linksColor, the lie FESCUE), milder than the deep rough, and drawn as on an
 * old, dry British links course. Airy tussocks of hair-fine blades and fine stems with open seed heads (two new cells in the tuft atlas),
 * green at the foot and straw gold up the blade, tussocks of green and gold side by side, and the ground under them tawny with the same
 * noises. The deep rough keeps its colour, its lie and its dense tufts.
 * Run: node tests/test_links_fescue.js
 */
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'arcade.html'), 'utf8');
const shells = fs.readFileSync(path.join(root, 'terrain-shells.js'), 'utf8');
const builder = fs.readFileSync(path.join(root, 'tools/grass/build_tuft_atlas.py'), 'utf8');
const vm = require('vm');
const win = {};
vm.runInNewContext(fs.readFileSync(path.join(root, 'arcade-biomes.js'), 'utf8'), { window: win });
const S = require(path.join(root, 'arcade-surface.js'));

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

console.log('Its own surface');
const B = win.CLOUD_BIOMES;
check('every world has a fescue colour, apart from its deep rough', Object.keys(B).every(id => /^#[0-9a-f]{6}$/.test(B[id].linksColor || '') && B[id].linksColor !== B[id].fescueColor));
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const near = Object.keys(B).map(id => {
  const c = rgb(B[id].linksColor); let m = 1e9;
  Object.keys(B[id]).forEach(k => { if (k === 'linksColor' || /sky|horizon|ocean/.test(k)) return; const o = rgb(B[id][k]); m = Math.min(m, (o[0] - c[0]) ** 2 + (o[1] - c[1]) ** 2 + (o[2] - c[2]) ** 2); });
  return [id, m];
}).filter(x => x[1] < 1500);
check('the fescue colour stands well apart from the other ground colours in every world', near.length === 0, JSON.stringify(near));
check('the lie: fescue on its colour, deep rough on its own', Object.keys(B).every(id => S.classify(...rgb(B[id].linksColor), B[id]) === 'FESCUE' && (id === 'WINTER' || id === 'SNOW' || S.classify(...rgb(B[id].fescueColor), B[id]) === 'DEEP ROUGH')));
check('the grass class map gives it its own class (5) from the paint',
  /const GRASS_OF = \{[^}]*'FESCUE': 5 \}/.test(html) && /GRASS_OF\[SurfaceMap\.typeAt\(/.test(html));
check('a smart-paint button', /id="sp-links"/.test(html));   // (the free-hand blocks\' palette went with their tool)

console.log('Milder than the deep rough');
const phys = fs.readFileSync(path.join(root, 'physics.js'), 'utf8');
const lm = (function () {
  const src = phys.slice(phys.indexOf('const LIE_VLA_BASE'), phys.indexOf('    // Lägsta och högsta fart'));
  return new Function(src + '; return lieMultipliers;')();
})();
const worse = [];
for (let vla = -10; vla <= 60; vla += 5) {
  const f = lm('FESCUE', vla, null), d = lm('DEEP ROUGH', vla, null), r = lm('ROUGH', vla, null);
  if (!(f.speed > d.speed && f.speed <= r.speed + 1e-9 && f.spin >= d.spin - 1e-9)) worse.push(vla);
}
check('more speed than the deep rough, not more than the rough, never less spin than the deep rough', worse.length === 0, worse.join(','));
let fly = 0; for (let i = 0; i < 200; i++) if (lm('FESCUE', 30, function () { return i / 200; }).flyer) fly++;
check('no flyer from the fescue (a thin lie)', fly === 0);
check('it rolls out further than the deep rough', /'FESCUE': 4\.50, 'DEEP ROUGH': 5\.89/.test(phys));

console.log('The deep rough');
const m = shells.match(/const CARD_CLASS_CELLS = (\[.*\]);/);
const cells = m ? JSON.parse(m[1]) : null;
check('the fescue (class 5) shows only the fescue cells, mostly the tussock', cells && cells[5].every(c => c === 4 || c === 5) && cells[5].filter(c => c === 4).length > cells[5].length / 2);
check('the deep rough and the other classes keep their tufts', cells && JSON.stringify(cells[2]) === '[1,1,0,0,1,0,0,3]' && JSON.stringify(cells[1]) === '[0,2,0,0,2,0]' && JSON.stringify(cells[4]) === '[1,1,3,0]');
check('class 5 from the mask, the links colour in the tuft shader', /5 links fescue \(setClassMap\)/.test(shells) && /\(iClass < 3\.5 \? uWasteCol : uLinksCol\)/.test(shells) && /float isFes = iClass > 3\.5 \? 1\.0 : 0\.0;/.test(shells));

console.log('Per world');
const t = shells.match(/const FESCUE_LINKS = \{([\s\S]*?)\};/);
const table = {};
if (t) t[1].replace(/([A-Z_]+): \['(#[0-9a-f]{6})', ([\d.]+)\]/g, (_, k, c, d) => { table[k] = [c, +d]; });
check('every world has a straw colour, summer, autumn and the deserts dry', Object.keys(B).every(k => table[k]) && ['GLOBAL', 'AUTUMN', 'DESERT', 'DESERT_SUNSET', 'DESERT_AUTUMN', 'DESERT_COLD', 'DESERT_WINTER'].every(k => table[k][1] > 0.5), JSON.stringify(table));
check('the straw is light and warm (not red, not grey)', Object.values(table).every(([c]) => {
  const n = parseInt(c.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  return r > 175 && g > 140 && r >= g && g > b && r - b < 110;
}), JSON.stringify(table));

console.log('Shaders');
check('one shared uniform, also in the ground shader', /window\.fescueLinksUniform = window\.fescueLinksUniform \|\|/.test(shells) && /shader\.uniforms\.uFesLinks = window\.fescueLinksUniform;/.test(html) && /uniform vec4 uFesLinks;/.test(html));
check('the tussock and the ground use the same noise', /float fesN = gdNoise\(iBase\.xz \* 0\.09\) \* 0\.6 \+ gdNoise\(iBase\.xz \* 0\.31 \+ 7\.0\) \* 0\.4;/.test(shells) && /float fesN = gdNoise\(gp \* 0\.09\) \* 0\.6 \+ gdNoise\(gp \* 0\.31 \+ 7\.0\) \* 0\.4;/.test(html));
// the blades had the very tone of the straw ground under them: the fescue read as a colour without grass (2026-12)
const blade = shells.match(/tip \*= mix\(vec3\(1\.0\), mix\(vec3\(([\d., ]+)\), mix\(vec3\([\d.]+\), vec3\(([\d., ]+)\), vMeadow\.y\)/), lum = q => { const v = q.split(',').map(Number); return v[0] * 0.299 + v[1] * 0.587 + v[2] * 0.114; };
check('the blades stand out from the ground: shade at the foot, pale straw up the blade', blade && lum(blade[2]) > 1.25 && lum(blade[1]) < 0.75, blade && [blade[1], blade[2]]);
check('the ground changes only on the fescue (by its number)', /if \(gType == 6\.0 && uFesLinks\.w > 0\.0\) \{/.test(html) && /float gType = sType > 6\.5 \? -1\.0 : sType;/.test(html));
check('the straw follows the biome also with the cards off', /update\(time, camera\) \{[\s\S]{0,500}if \(hex !== this\._lastHex\)[\s\S]{0,200}if \(!this\.cardsOn && !this\.flowersOn\) return;/.test(shells));

console.log('The reach on a phone');
const reachSrc = shells.match(/const FESCUE_PLATE = [\s\S]*?function cardReach[\s\S]*?\n    \}/);
const reach = reachSrc && new Function(reachSrc[0] + '; return cardReach;')();
check('a phone sees the fescue past the ball on a links plate, never further than 50 m', reach && reach(32, true, 0.9) > 44 && reach(20, true, 0.9) === 28 && reach(120, true, 0.9) >= 50 && reach(50, true, 0.9) === 50);
check('any other plate and a computer keep their reach', reach && Math.abs(reach(32, true, 0.1) - 22.4) < 1e-9 && reach(50, false, 0.9) === 50 && Math.abs(reach(32, true, undefined) - 22.4) < 1e-9);

console.log(failed ? '\n❌ ' + failed + ' failed' : '\n✅ links fescue OK');
process.exit(failed ? 1 : 0);
