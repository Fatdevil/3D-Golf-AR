// The painted mesas (tools/mountains/build_toon_mountains.py --kind=mesa|mesa-b): their files, their place in the registry (desert
// worlds only, a winter picture of their own) and the desert mood that stands them round a new course.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const root = path.join(__dirname, '..');
let failed = 0;
function check(name, ok, detail) { if (!ok) failed++; console.log((ok ? '  ✅ ' : '  ❌ ') + name + (detail ? '  ' + detail : '')); }
const html = fs.readFileSync(path.join(root, 'arcade.html'), 'utf8');
const load = fs.readFileSync(path.join(root, 'arcade-load.js'), 'utf8');
const tool = fs.readFileSync(path.join(root, 'tools/mountains/build_toon_mountains.py'), 'utf8');

console.log('Files');
['mesa', 'mesa-b'].forEach(function (k) {
  const glb = path.join(root, 'mountains/toon-range-' + k + '.glb');
  const ok = fs.existsSync(glb);
  check(k + ': a .glb under 3.5 MB', ok && fs.readFileSync(glb).slice(0, 4).toString() === 'glTF' && fs.statSync(glb).size < 3.5e6, ok ? String(fs.statSync(glb).size) : 'missing');
  check(k + ': a thumbnail', fs.existsSync(path.join(root, 'mountains/toon-range-' + k + '-thumb.webp')));
});
check('the mesas\' winter picture', fs.existsSync(path.join(root, 'mountains/toon-range-mesa-palette-winter.png')));
check('the builder knows both kinds and paints them with their own palette', /'mesa': dict\(/.test(tool) && /'mesa-b': dict\(/.test(tool) && /MESA_TONES if kind\.startswith\('mesa'\)/.test(tool));
check('the cliffs are cut into horizontal layers', /bmesh\.ops\.bisect_plane\(/.test(tool) && /MESA_STRATA\[/.test(tool));

console.log('Registry');
check('both registered as backdrop ranges', /toonRange\('toon_range_mesa', [^\n]*'mesa', 228,/.test(html) && /toonRange\('toon_range_mesa-b', [^\n]*'mesa-b', 164,/.test(html));
const reg = html.slice(html.indexOf("toonRange('toon_range_mesa'"), html.indexOf("toonRange('toon_range_mesa'") + 900);
check('desert worlds only, with their own winter picture', (reg.match(/biomes: \['DESERT'\]/g) || []).length === 2 && (reg.match(/toon-range-mesa-palette-winter\.png/g) || []).length === 2);
const ctx = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(root, 'arcade-biomes.js'), 'utf8'), ctx);
const fits = ctx.window.assetFitsBiome;
check('fits every desert world, not the green, winter or moon world',
  ['DESERT', 'DESERT_SUNSET', 'DESERT_COLD', 'DESERT_WINTER', 'DESERT_AUTUMN'].every(function (b) { return fits(['DESERT'], b); }) &&
  !['GLOBAL', 'WINTER', 'AUTUMN', 'MOON'].some(function (b) { return fits(['DESERT'], b); }));

console.log('The desert mood');
const SP = require('../surround-presets.js'), dr = SP.get(SP.MOOD.desert).ranges, fr = SP.get(SP.MOOD.sea).ranges;   // the ready-made surroundings the moods use
check('a new desert course gets the ranges too', !!dr && /surroundWithRanges\(SP\.plan\(presetId/.test(load));
console.log('The sea mood');
check('a new course by the sea gets fjord walls on both sea sides', JSON.stringify(fr) === JSON.stringify({ E: 'toon_range_fjord', W: 'toon_range_fjord' }));
check('the big mesa on the far horizon, mesa B on both sides', dr.N === 'toon_range_mesa' && dr.E === 'toon_range_mesa-b' && dr.W === 'toon_range_mesa-b');
check('the side behind the tees is left open in the desert', !dr.S);

console.log(failed ? '\n❌ ' + failed + ' failed' : '\nAll mesa checks passed');
process.exit(failed ? 1 : 0);
