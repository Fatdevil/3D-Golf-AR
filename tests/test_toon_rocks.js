/**
 * The painted rocks (rocks/toon-*.glb, made in Blender by tools/rocks/build_toon_rocks.py), without a browser:
 * 1. The file is a sound GLB: one mesh with an opaque one-sided material and a colour texture (the painted palette), and the ink
 *    outline's material ("…_ink", the same palette; the game draws it without a shadow), light, standing on y = 0.
 * 2. arcade.html registers it as a rock for every biome in the painted style, keeps its own colours (keepColors) and gives it a hard
 *    cylinder for the ball that stays inside the rock's footprint at its target height.
 * 3. The admin page's upload check (glb-check.js) passes it as a rock, and the catalogue picture exists.
 * 4. The tint shader knows keepColors: the uniform is declared with the toon uniforms and set per asset when it loads.
 * Run: node tests/test_toon_rocks.js
 */
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const GC = require(path.join(root, 'glb-check.js'));
const { glbMesh } = require(path.join(root, 'tools', 'glb-mesh.js'));

let failed = 0;
function check(name, ok, detail) {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (detail && !ok ? '  ' + detail : ''));
  if (!ok) failed++;
}

const ROCKS = [
  // key, kind, triangles between
  ['toon_stone', 'stone', [150, 1200]],
  ['toon_boulder', 'boulder', [300, 2000]],
  ['toon_slab', 'slab', [200, 1500]],
  ['toon_cliff', 'cliff', [800, 4000]],
  // the variants, placed at random in place of the first (variants / variantOf)
  ['toon_stone_b', 'stone-b', [100, 1200]],
  ['toon_stone_c', 'stone-c', [150, 1200]],
  ['toon_boulder_b', 'boulder-b', [300, 2000]],
  ['toon_boulder_c', 'boulder-c', [300, 2000]],
  ['toon_slab_b', 'slab-b', [200, 1500]],
  ['toon_cliff_b', 'cliff-b', [800, 4000]]
];
const BOX = {
  stone: [[-0.531, 0, -0.358], [0.82, 0.613, 0.45]], boulder: [[-1.649, 0, -1.241], [1.963, 1.527, 1.163]], slab: [[-1.98, 0, -1.508], [2.114, 0.873, 1.489]],
  cliff: [[-5.419, 0, -2.88], [5.599, 7.684, 3.126]], 'stone-b': [[-0.72, 0, -0.363], [0.681, 0.529, 0.326]], 'stone-c': [[-0.434, 0, -0.497], [0.804, 0.523, 0.701]],
  'boulder-b': [[-0.99, 0, -0.968], [1.601, 2.261, 1.115]], 'boulder-c': [[-1.159, 0, -1.579], [2.758, 1.374, 1.271]],
  'slab-b': [[-1.985, 0, -1.522], [1.924, 0.836, 1.627]], 'cliff-b': [[-6.864, 0, -2.69], [6.763, 5.32, 2.906]]
};
const html = fs.readFileSync(path.join(root, 'arcade.html'), 'utf8');
check('the builder is in the repository', fs.existsSync(path.join(root, 'tools', 'rocks', 'build_toon_rocks.py')));
const pending = [];
ROCKS.forEach(function (r) {
  const key = r[0], kind = r[1], lim = r[2];
  console.log(key + ':');
  const file = path.join(root, 'rocks', 'toon-' + kind + '.glb');
  if (!fs.existsSync(file)) { check('toon-' + kind + '.glb exists', false); return; }
  const buf = fs.readFileSync(file);
  const json = JSON.parse(buf.slice(20, 20 + buf.readUInt32LE(12)).toString('utf8'));
  const mats = json.materials || [];
  check('the rock\'s material and the ink outline\'s, opaque and one-sided (the ink shell is an inverted hull: two-sided it would hide the rock)',
    mats.length === 2 && /_rock$/.test(mats[0].name) && /_ink$/.test(mats[1].name) && mats.every(function (x) { return (!x.alphaMode || x.alphaMode === 'OPAQUE') && !x.doubleSided; }), JSON.stringify(mats));
  check('both use the one palette picture', (json.images || []).length === 1 && mats.every(function (x) { return x.pbrMetallicRoughness && x.pbrMetallicRoughness.baseColorTexture; }));
  check('the material has the painted palette as its colour texture', !!(mats[0] && mats[0].pbrMetallicRoughness && mats[0].pbrMetallicRoughness.baseColorTexture));
  const m = glbMesh(buf);
  const tris = m.indices ? m.indices.length / 3 : m.positions.length / 9;
  check('light: ' + lim[0] + '-' + lim[1] + ' triangles', tris >= lim[0] && tris <= lim[1], String(tris));
  check('the file is under 400 kB', buf.length < 400 * 1024, String(buf.length));
  check('it stands on y = 0 (+y up)', Math.abs(m.bbox.min[1]) < 0.05 && m.bbox.max[1] > 0.3, JSON.stringify(m.bbox));
  // the box it has always had: a rock made anew keeps its size, its place and the ball's cylinder on every saved course
  const box = BOX[kind];
  check('it fills the box it always had (saved courses keep their rocks\' size and place)', [0, 1, 2].every(function (i) {
    return Math.abs(m.bbox.min[i] - box[0][i]) < 0.02 && Math.abs(m.bbox.max[i] - box[1][i]) < 0.02; }), JSON.stringify(m.bbox));
  check('a picture of its own (the earth\'s rocks are painted by the place on the rock)', (json.images || [])[0].mimeType === 'image/jpeg', JSON.stringify(json.images));
  const mm = new RegExp("toonRock\\('" + key + "', '[^']+', '" + kind + "', ([\\d.]+), ([\\d.]+), [\\d.]+(, \\{[^}]*\\})?\\);").exec(html);
  check('arcade.html registers it (toonRock)', !!mm);
  if (mm) {
    const th = Number(mm[1]), rad = Number(mm[2]);
    const H = m.bbox.max[1] - m.bbox.min[1], k = th / H;
    const hw = (m.bbox.max[0] - m.bbox.min[0]) / 2 * k, hd = (m.bbox.max[2] - m.bbox.min[2]) / 2 * k;
    check('its hard cylinder lies inside the rock\'s footprint (radius between the half depth\'s 0.6 and the half width)', rad >= 0.6 * Math.min(hw, hd) && rad <= Math.max(hw, hd), rad + ' m vs ' + hw.toFixed(2) + ' x ' + hd.toFixed(2));
  }
  check('the catalogue picture exists', fs.existsSync(path.join(root, 'rocks', 'toon-' + kind + '-thumb.webp')));
  pending.push(GC.check(buf, { kind: 'rock' }).then(function (res) {
    check(key + ': glb-check (the admin page\'s upload check) passes it as a rock', res.loadable && res.verdict !== 'fail', JSON.stringify(res.checks.filter(function (c) { return c.level === 'fail'; })));
  }));
});
console.log('registry and shader:');
const reg = /const toonRock = \(key, name, kind, h, r, mb, more\) => \{([\s\S]*?)\n    \};/.exec(html);
check('a rock entry is a nature rock for every biome, painted, with its own colours and a solid cylinder', !!reg &&
  /cat: 'nature', subcat: 'ROCKS', file: 'rocks\/toon-' \+ kind \+ '\.glb/.test(reg[1]) && /biomes: \['GLOBAL'\]/.test(reg[1]) &&
  /style: 'toon'/.test(reg[1]) && /keepColors: true/.test(reg[1]) && /physics: \{ type: 'cylinder', radius: r, height: h, solid: true \}/.test(reg[1]));
check('the toon uniforms declare uKeepColors (impostor cards and models share them)', /const TOON_PARS_GLSL = '[^']*uniform float uKeepColors;/.test(html));
check('the tint keeps a keepColors asset\'s own colours', /if \(uKeepColors > 0\.5\) \{[\s\S]{0,400}diffuseColor\.rgb = texC \* vColor\.rgb;/.test(html));
check('loadAsset sets uKeepColors from the registry', /shader\.uniforms\.uKeepColors = \{ value: window\.ASSET_REGISTRY\[type\] && window\.ASSET_REGISTRY\[type\]\.keepColors \? 1\.0 : 0\.0 \}/.test(html));
check('a painted rock casts its shadow with its back faces (no acne on its facets)', /keepColors\) mat\.shadowSide = THREE\.BackSide/.test(html));
check('the ink outline (a material named …_ink) casts no shadow, or it would shade the whole rock', /const isInk = !!\(subMat && !Array\.isArray\(subMat\) && \/_ink\$\/\.test\(subMat\.name \|\| ''\)\);\s*iMesh\.castShadow = !isInk;/.test(html));
check('every outline (trees\' and rocks\') follows the player\'s switch', /if \(isInk\) \{ iMesh\.userData\.ink = true; iMesh\.visible = window\.inkOn\(\); \}/.test(html));
check('the outline switch: off by default, ?ink= and golf_ink', /window\.inkOn = function[\s\S]{0,300}let on = false;[\s\S]{0,200}ink=\(\[01\]\)[\s\S]{0,300}golf_ink/.test(html));
check('the cards\' near/far switch keeps an outline hidden while it is off', /m\.visible = !far && !\(m\.userData\.ink && !window\.inkOn\(\)\)/.test(html));
check('the outline switch is in the graphics settings', /id="ink-0"[^>]*onclick="setInk\(false\)"[\s\S]{0,300}id="ink-1"[^>]*onclick="setInk\(true\)"/.test(html));
const waterSrc = fs.readFileSync(path.join(__dirname, '..', 'arcade-water.js'), 'utf8');
check('the switch also draws the bunkers\' and the water\'s edge (one uniform, window.inkUniform)', /\(window\.inkUniform \|\| \(window\.inkUniform = \{ value: 0 \}\)\)\.value = on \? 1 : 0;/.test(html) && /shader\.uniforms\.uInk = window\.inkUniform/.test(html) && /shader\.uniforms\.uInk = window\.inkUniform/.test(waterSrc));
check('the bunker\'s outline: a dark line where the sand meets the grass', /if \(uInk > 0\.5 && uToonWorld > 0\.5\) \{\s*float bkInkW = max\(0\.07, pxm \* 1\.3\);/.test(html));
check('the water\'s outline on the ground: where the depth crosses zero, after the damp lip', /diffuseColor\.rgb \*= mix\(vec3\(1\.0\), dampTint, lip\);[\s\S]{0,200}if \(uInk > 0\.5 && uToonWorld > 0\.5 && wPic\.r > 0\.3 && tInkPx < 0\.7\)/.test(html) && /float tInkDep = wPic\.b \* 5\.0 - 2\.0;/.test(html));
check('the water picture\'s depth runs below zero on the dry points next to the water', /const dep = lvl > -1e8 \? lvl - tPosArr\[i \* 3 \+ 2\] : -2;/.test(waterSrc) && /\(Math\.max\(-2, Math\.min\(3, dep\)\) \+ 2\) \/ 5 \* 255/.test(waterSrc));
const variants = { toon_stone: ['toon_stone_b', 'toon_stone_c'], toon_boulder: ['toon_boulder_b', 'toon_boulder_c'], toon_slab: ['toon_slab_b'], toon_cliff: ['toon_cliff_b'] };
check('each rock lists its variants, and each variant names its rock (the catalogue shows only the first)', Object.keys(variants).every(function (k) {
  const m = new RegExp("toonRock\\('" + k + "', [^\\n]*variants: \\[([^\\]]*)\\]").exec(html);
  return m && m[1].replace(/[' ]/g, '') === variants[k].join(',') && variants[k].every(function (v) { return new RegExp("toonRock\\('" + v + "', [^\\n]*variantOf: '" + k + "'").test(html); });
}));
const shells = fs.readFileSync(path.join(root, 'terrain-shells.js'), 'utf8');
check('no grass tuft or flower grows inside a placed rock (both chunk builders ask _rockDiscs; the shore stones count too)', /_rockDiscs\(x0, z0, size\) \{[\s\S]{0,1100}d\.subcat !== 'ROCKS'/.test(shells) &&
  shells.includes('const size = near ? TURF_TILE : CARD_CHUNK;') &&
  shells.includes('const rocks = this._rockDiscs(x0, z0, size);') &&
  shells.includes('const rocks = this._rockDiscs(x0, z0, FLOWER_CHUNK);') &&
  shells.includes('if (rocks.length && inRock(wx, wz)) continue;') && shells.includes('if (inRock) continue;'));
check('placing, moving or removing a rock places the grass again (rebuildInstancePool calls rocksChanged)', /subcat === 'ROCKS' \|\| rdef\.clearDiscs\) && window\._terrainShells && typeof window\._terrainShells\.rocksChanged === 'function'\) window\._terrainShells\.rocksChanged\(\);/.test(html));
Promise.all(pending).then(function () {
  console.log(failed ? '\nOVERALL:  ❌ REGRESSION (' + failed + ' failed)' : '\nOVERALL:  ✅ ALL PASS');
  process.exit(failed ? 1 : 0);
});
