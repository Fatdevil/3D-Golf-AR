/**
 * The hybrid trees (oak, birch, pine, palm: trees/hybrid-*.glb, made in Blender by tools/trees/build_hybrid_tree.py), without a browser:
 * 1. The file is a sound GLB: a trunk with bark and a crown of leaf cards, the leaves alpha-masked and one-sided (each card is in the file
 *    twice, front and back), and it stays under the admin check's limit (5 000 triangles; Oaktree.glb has about 31 000).
 * 2. The hitbox in arcade.html (ASSET_REGISTRY.hybrid_*.physics) is the profile hitbox-fit.js makes from the file at its target height:
 *    a re-rendered tree with a new shape must have its hitbox written again.
 * 3. The catalogue picture exists, and the entry is a nature tree for every biome.
 * Run: node tests/test_hybrid_tree.js
 */
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const GC = require(path.join(root, 'glb-check.js'));
const HF = require(path.join(root, 'hitbox-fit.js'));
const { glbMesh } = require(path.join(root, 'tools', 'glb-mesh.js'));

let failed = 0;
function check(name, ok, detail) {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (detail && !ok ? '  ' + detail : ''));
  if (!ok) failed++;
}

const SPECIES = [
  // key, file, material prefix, min triangles (the palm is a trunk and 20 fronds: lighter than the leafy trees)
  ['hybrid_oak', 'hybrid-oak', 'oak', 2000],
  ['hybrid_birch', 'hybrid-birch', 'birch', 1500],
  ['hybrid_pine', 'hybrid-pine', 'pine', 1500],
  ['hybrid_palm', 'hybrid-palm', 'palm', 800],
  ['toon_oak', 'toon-oak', 'toonoak', 1500],      // the cartoon oak (lobed leaves, light baked per card)
  ['toon_birch', 'toon-birch', 'toonbirch', 1000],  // the cartoon birch (narrow lumps of small hanging leaves)
  ['toon_pine', 'toon-pine', 'toonpine', 1500],    // the painted Scots pine (flat pads of needle tufts on a tall bare trunk)
  ['toon_spruce', 'toon-spruce', 'toonspruce', 800],  // the cartoon spruce (painted boughs in whorls, four levels of light)
  ['toon_spruce_b', 'toon-spruce-b', 'toonspruceb', 800],  // its slender, sparser variant
  ['toon_spruce_c', 'toon-spruce-c', 'toonsprucec', 800],  // its broad, older variant with a split top
  ['toon_leaf', 'toon-leaf', 'toonleaf', 1000],   // the painted broadleaf tree (round masses of leaf-spray cards that face the camera)
  ['toon_leaf_dense', 'toon-leaf-dense', 'toonleafdense', 1500],   // its dense form (many small leaf-spray cards, light baked per card)
  ['toon_lush', 'toon-lush', 'toonlush', 1400],   // the lush tree (big leaves without an outline, a lumpy cloud of a crown), and its B and C
  ['toon_lush_b', 'toon-lush-b', 'toonlushb', 1400],
  ['toon_lush_c', 'toon-lush-c', 'toonlushc', 1400],
  ['toon_poplar', 'toon-poplar', 'toonpoplar', 600],      // four more growth forms in the lush tree's style: columnar,
  ['toon_willow', 'toon-willow', 'toonwillow', 500],      // weeping (hanging strand cards),
  ['toon_young', 'toon-young', 'toonyoung', 250],         // a young tree,
  ['toon_umbrella', 'toon-umbrella', 'toonumbrella', 800],  // an umbrella tree (a flat crown of feathery leaves)
  ['toon_bush', 'toon-bush', 'toonbush', 200, 'PLANTS'],   // the painted bush (the same masses low to the ground)
  ['toon_bush_flower', 'toon-bush-flower', 'toonbushflower', 200, 'PLANTS'],   // its flowering form
  ['toon_bush_low', 'toon-bush-low', 'toonbushlow', 200, 'PLANTS'],   // the low edge bush
  ['toon_azalea', 'toon-azalea', 'toonazalea', 500, 'PLANTS'],   // the painted azalea (a low mound of pink blossoms)
  ['toon_azalea_white', 'toon-azalea-white', 'toonazaleaw', 500, 'PLANTS'],   // and its white, blush and red forms
  ['toon_azalea_blush', 'toon-azalea-blush', 'toonazaleap', 500, 'PLANTS'],
  ['toon_azalea_red', 'toon-azalea-red', 'toonazalear', 500, 'PLANTS'],
  ['toon_cherry', 'toon-cherry', 'tooncherry', 600],      // the colourful trees: a cherry in blossom,
  ['toon_dogwood', 'toon-dogwood', 'toondogwood', 600],    // a flowering dogwood (three tiers),
  ['toon_maple', 'toon-maple', 'toonmaple', 600],          // a red Japanese maple
  ['toon_tall_pine', 'toon-tall-pine', 'toontallpine', 900],   // the tall parkland pine (28 m, bare trunk to about 15 m)
  ['toon_cypress', 'toon-cypress', 'tooncypress', 600],    // the tall, slender cypress (22 m)
  ['toon_palm', 'toon-palm', 'toonpalm', 800],   // the painted palm (painted fronds on folded strips, coconuts)
  ['toon_gorse', 'toon-gorse', 'toongorse', 400, 'PLANTS'],   // the wild plants (tools/trees/build_wild_plants.py): a links' gorse,
  ['toon_olive', 'toon-olive', 'toonolive', 800],             // an old olive with a wound trunk,
  ['toon_wind_pine', 'toon-wind-pine', 'toonwindpine', 700],  // a pine bent by the wind
  ['toon_beech', 'toon-beech', 'toonbeech', 1500],            // plants of other lands (tools/trees/build_land_plants.py): a broadleaf wood's beech,
  ['toon_rowan', 'toon-rowan', 'toonrowan', 800],             // rowan with its berries
  ['toon_hawthorn', 'toon-hawthorn', 'toonhawthorn', 700],    // and hawthorn in bloom,
  ['toon_royal_palm', 'toon-royal-palm', 'toonroyalpalm', 1000], ['toon_fan_palm', 'toon-fan-palm', 'toonfanpalm', 900],   // the tropics' palms,
  ['toon_banana', 'toon-banana', 'toonbanana', 1500], ['toon_moss_oak', 'toon-moss-oak', 'toonmossoak', 1000],            // banana and oak with moss,
  ['toon_palo_verde', 'toon-palo-verde', 'toonpaloverde', 800],   // the desert's palo verde
  ['toon_eucalyptus', 'toon-eucalyptus', 'tooneucalyptus', 1500], ['toon_acacia', 'toon-acacia', 'toonacacia', 1200],   // trees of six natures (tools/trees/build_world_trees.py): Australia's gum, the savanna's acacia,
  ['toon_tree_fern', 'toon-tree-fern', 'toontreefern', 1000],                                                           // New Zealand's tree fern,
  ['toon_aspen', 'toon-aspen', 'toonaspen', 1000], ['toon_cedar', 'toon-cedar', 'tooncedar', 1200], ['toon_larch', 'toon-larch', 'toonlarch', 1200]   // the Rockies' aspen, Japan's cedar, the larch
];
const html = fs.readFileSync(path.join(root, 'arcade.html'), 'utf8');
const pending = [];
SPECIES.forEach(function (sp) {
  const key = sp[0], name = sp[1], pre = sp[2], minTris = sp[3], subcat = sp[4] || 'TREES';
  console.log(key + ':');
  const file = path.join(root, 'trees', name + '.glb');
  if (!fs.existsSync(file)) { check(name + '.glb exists', false); return; }
  const buf = fs.readFileSync(file);
  const json = JSON.parse(buf.slice(20, 20 + buf.readUInt32LE(12)).toString('utf8'));
  const mats = {};
  (json.materials || []).forEach(function (m) { mats[m.name] = m; });
  const bark = mats[pre + '_bark'], leaves = mats[pre + '_leaves'];
  check('the file has a bark and a leaf material', !!bark && !!leaves, JSON.stringify(Object.keys(mats)));
  check('the leaves are alpha-masked and one-sided', leaves && leaves.alphaMode === 'MASK' && leaves.alphaCutoff === 0.5 && !leaves.doubleSided, JSON.stringify(leaves));
  check('both materials have a colour texture', [bark, leaves].every(function (m) { return m && m.pbrMetallicRoughness && m.pbrMetallicRoughness.baseColorTexture; }));
  const m = glbMesh(buf);
  const tris = m.indices ? m.indices.length / 3 : m.positions.length / 9;
  check('light: under the admin check\'s limit of 5 000 triangles', tris > minTris && tris < 5000, String(tris));
  check('the file is under 1.5 MB', buf.length < 1.5 * 1024 * 1024, String(buf.length));
  check('nothing below the ground (the game stands a model on its lowest point)', Math.abs(m.bbox.min[1]) < 0.02, JSON.stringify(m.bbox.min));
  const re = new RegExp('window\\.ASSET_REGISTRY\\.' + key + ' = \\{([\\s\\S]*?)\\n    \\};');
  const mm = re.exec(html);
  check('arcade.html registers it', !!mm);
  if (mm) {
    const body = mm[1];
    const phys = JSON.parse(/physics: (\{.*\})\s*$/m.exec(body)[1]);
    const th = Number(/targetHeight: ([\d.]+)/.exec(body)[1]);
    const fit = HF.fit(m, { targetHeight: th, bbox: m.bbox, wood: !!(phys.trunk && phys.trunk.fromWood) });   // (fromWood: the trunk from the bark alone)
    delete fit.triangles;
    check('its hitbox is the profile fitted from the file (re-run the fit when the tree changes)', JSON.stringify(fit) === JSON.stringify(phys), HF.describe(fit) + ' vs ' + HF.describe(phys));
    check('a nature ' + subcat.toLowerCase() + ' entry for every biome, file and picture in trees/', body.indexOf("cat: 'nature', subcat: '" + subcat + "', file: 'trees/" + name + ".glb") >= 0 && /biomes: \['GLOBAL'\]/.test(body) && fs.existsSync(path.join(root, 'trees', name + '-thumb.webp')));
  }
  // the admin page's own check of an uploaded tree: loadable and not failed (a warning is allowed, it is advice)
  pending.push(GC.check(buf, { kind: 'tree' }).then(function (r) {
    check(key + ': glb-check (the admin page\'s upload check) passes it as a tree', r.loadable && r.verdict !== 'fail', JSON.stringify(r.checks.filter(function (c) { return c.level === 'fail'; })));
    if (r.verdict !== 'pass') console.log('     glb-check: ' + r.verdict + ' ' + JSON.stringify(r.checks.filter(function (c) { return c.level !== 'pass'; }).map(function (c) { return c.id + ': ' + c.message; })));
  }));
});
// the painted style: the cartoon oak is marked toon, and every shader that tints a prop (the model, its standing and its lying card)
// declares the toon uniforms and takes the stepped light (a missing declaration is a shader compile error in the browser)
console.log('toon style:');
// the lush trees' cards get a turn of their own (cardSpin): the registry asks for it, the loader passes it on, and addFaceCards turns the
// corners in the picture's plane (a rotation: the card keeps its size) by an angle from the card's centre (the same on every load)
check('the lush trees, the oak, the broadleaf tree, the bushes and the pine ask for cardSpin and the loader passes it to addFaceCards', ['toon_lush', 'toon_lush_b', 'toon_lush_c', 'toon_oak', 'toon_leaf', 'toon_bush', 'toon_bush_flower', 'toon_bush_low', 'toon_azalea', 'toon_azalea_white', 'toon_azalea_blush', 'toon_azalea_red', 'toon_cherry', 'toon_dogwood', 'toon_maple', 'toon_tall_pine', 'toon_cypress', 'toon_pine'].every(function (k) { return new RegExp('window\\.ASSET_REGISTRY\\.' + k + ' = \\{[^}]*cardSpin: true').test(html); }) && html.indexOf('window.addFaceCards(container, { spin: !!window.ASSET_REGISTRY[type].cardSpin })') >= 0);
check('addFaceCards turns the corners by a rotation when asked', /const spin = !!\(opts && opts\.spin\)/.test(html) && html.indexOf('cor[i * 2] = px * ca - py * sa;') >= 0 && html.indexOf('cor[i * 2 + 1] = px * sa + py * ca;') >= 0);
check('the cartoon trees are marked style: \'toon\'', ['toon_oak', 'toon_birch', 'toon_pine', 'toon_spruce', 'toon_spruce_b', 'toon_spruce_c', 'toon_leaf', 'toon_leaf_dense', 'toon_lush', 'toon_lush_b', 'toon_lush_c', 'toon_poplar', 'toon_willow', 'toon_young', 'toon_umbrella', 'toon_bush', 'toon_bush_flower', 'toon_bush_low', 'toon_azalea', 'toon_azalea_white', 'toon_azalea_blush', 'toon_azalea_red', 'toon_cherry', 'toon_dogwood', 'toon_maple', 'toon_tall_pine', 'toon_cypress', 'toon_palm', 'toon_cactus', 'toon_cactus_b'].every(function (k) { return new RegExp('window\\.ASSET_REGISTRY\\.' + k + ' = \\{[^}]*style: \'toon\'').test(html); }));
const tintSites = (html.match(/'#include <color_fragment>',\s*PROP_TINT_GLSL/g) || []).length;
check('every prop tint has the toon uniforms and the stepped light', tintSites === 3 && (html.match(/'#include <tonemapping_fragment>', (window\.)?TOON_LIGHT_GLSL/g) || []).length === 5 &&   /* the 3 tints, the plate and the surroundings */ (html.match(/\+ TOON_PARS_GLSL/g) || []).length === 3, tintSites + ' tint sites');
check('the world switch is there (?style=toon, golf_style)', /window\.setToonStyle = function/.test(html) && /get\('style'\)/.test(html));
// the painted cacti: solid ribbed bodies, no leaf cards; their own colours in every biome (keepColors) and hard to the ball (a
// cylinder inside the footprint, the column's or the biggest barrels')
[['toon_cactus', 'toon-cactus', 'tooncactus', false], ['toon_cactus_b', 'toon-cactus-b', 'tooncactusb', true]].forEach(function (c) {
  const key = c[0], name = c[1], pre = c[2], flowers = c[3];
  console.log(key + ':');
  const file = path.join(root, 'trees', name + '.glb');
  if (!fs.existsSync(file)) { check(name + '.glb exists', false); return; }
  const buf = fs.readFileSync(file);
  const json = JSON.parse(buf.slice(20, 20 + buf.readUInt32LE(12)).toString('utf8'));
  const names = (json.materials || []).map(function (m) { return m.name; });
  check('a painted skin' + (flowers ? ' and flowers' : '') + ', no leaf cards', names.indexOf(pre + '_bark') >= 0 && names.indexOf(pre + '_leaves') < 0 && (names.indexOf(pre + '_flower') >= 0) === flowers, JSON.stringify(names));
  const m = glbMesh(buf);
  const tris = m.indices ? m.indices.length / 3 : m.positions.length / 9;
  check('light: under 5 000 triangles, the file under 0.5 MB', tris > 500 && tris < 5000 && buf.length < 0.5 * 1024 * 1024, tris + ' / ' + buf.length);
  check('nothing far below the ground', m.bbox.min[1] > -0.12, JSON.stringify(m.bbox.min));
  const mm = new RegExp('window\\.ASSET_REGISTRY\\.' + key + ' = \\{([\\s\\S]*?)\\n    \\};').exec(html);
  check('arcade.html registers it as a painted plant that keeps its colours', !!mm && mm[1].indexOf("subcat: 'PLANTS', file: 'trees/" + name + ".glb") >= 0 && /keepColors: true/.test(mm[1]) && /style: 'toon'/.test(mm[1]) && fs.existsSync(path.join(root, 'trees', name + '-thumb.webp')));
  if (mm) {
    const ph = /physics: \{ type: 'cylinder', radius: ([\d.]+), height: ([\d.]+), solid: true \}/.exec(mm[1]);
    const th = Number(/targetHeight: ([\d.]+)/.exec(mm[1])[1]);
    const sc = th / (m.bbox.max[1] - m.bbox.min[1]);
    const half = Math.max(m.bbox.max[0] - m.bbox.min[0], m.bbox.max[2] - m.bbox.min[2]) / 2 * sc;
    check('hard to the ball: a solid cylinder of its height, inside its footprint', !!ph && Number(ph[2]) === th && Number(ph[1]) > 0.2 && Number(ph[1]) < half, ph ? ph[1] + ' vs half width ' + half.toFixed(2) : 'no cylinder');
  }
});
// the low plants the ball goes through, the grass, and the dead wood (tools/trees/build_wild_plants.py)
const entry = function (key) { const q = new RegExp('window\\.ASSET_REGISTRY\\.' + key + ' = (\\{[\\s\\S]*?\\n    \\});').exec(html); return q ? new Function('return ' + q[1])() : null; };
[['toon_heather', 1000], ['toon_fern', 1000], ['toon_grass', 2500], ['toon_snag', 2500], ['toon_stump', 600], ['toon_log', 700]].forEach(function (w) {
  const key = w[0], name = key.replace(/_/g, '-'), d = entry(key), file = path.join(root, 'trees', name + '.glb');
  console.log(key + ':');
  if (!d || !fs.existsSync(file)) { check(key + ' is registered and its file exists', false); return; }
  const buf = fs.readFileSync(file), m = glbMesh(buf), nat = m.bbox.max[1] - m.bbox.min[1], wood = /snag|stump|log/.test(key);
  check('light: at most ' + w[1] + ' triangles and 0.3 MB', m.indices.length / 3 <= w[1] && buf.length < 300000, m.indices.length / 3 + ' / ' + buf.length);
  check('it stands level: nothing below the ground', Math.abs(m.bbox.min[1]) < 0.02, JSON.stringify(m.bbox.min));
  check('painted, in the catalogue, not put out by the game', d.style === 'toon' && d.autoVeg === false && d.file.indexOf('trees/' + name + '.glb') === 0 && fs.existsSync(path.join(root, 'trees', name + '-thumb.webp')));
  if (!wood) { check('the ball goes through it', !d.physics.solid && d.subcat === 'PLANTS', JSON.stringify(d.physics).slice(0, 80));
    const pw = { ASSET_REGISTRY: {}, HitboxFit: require('../hitbox-fit.js') }; pw.ASSET_REGISTRY[key] = d; new Function('window', 'globalThis', fs.readFileSync(path.join(root, 'prop-collision.js'), 'utf8')).call(pw, pw, pw); let hard = 0, soft = 0;
    for (let y = 0.02; y < 2.5; y += 0.1) for (let x = -1.2; x <= 1.2; x += 0.05) for (let z = -1.2; z <= 1.2; z += 0.05) { const h = pw.propHitAt({ type: key, x: 0, z: 0, scale: 1, rot: 0 }, x, z, y); if (h && (h.solid || h.part === 'TRUNK')) hard++; else if (h) soft++; }
    check('... nowhere anything hard in it' + (key === 'toon_grass' ? ', and its leaves are met from the ground up' : ''), hard === 0 && (key !== 'toon_grass' || soft > 100), hard + ' hard, ' + soft + ' soft'); return; }
  check('dead wood is LANDSCAPE (no sway, no forest of it), hard, and no grass grows through it', d.subcat === 'LANDSCAPE' && d.physics.solid === true && Array.isArray(d.clearDiscs) && d.clearDiscs.length > 0 && d.keepColors === true);
  check('drawn at its own size', Math.abs(d.targetHeight - nat) < 0.02, d.targetHeight + ' vs ' + nat);
  if (d.physics.segs) {   // every end of a bar lies inside the model, and a bar starts where the one before ended
    const hx = (m.bbox.max[0] - m.bbox.min[0]) / 2, hz = (m.bbox.max[2] - m.bbox.min[2]) / 2;
    check('its bars follow the wood', d.physics.segs.every(function (g, i) { return [g.a, g.b].every(function (q) { return Math.abs(q[0]) < hx && Math.abs(q[2]) < hz && q[1] >= 0 && q[1] < nat; }) && (!i || d.physics.segs[i - 1].b.join() === g.a.join()); }));
  }
});
// the bushes and solid plants of other lands (tools/trees/build_land_plants.py, build_world_trees.py): soft from the ground up, met by the ball where they are seen
console.log('plants of other lands:');
['toon_hibiscus', 'toon_oleander', 'toon_bougainvillea', 'toon_agave', 'toon_ocotillo', 'toon_lavender', 'toon_yucca', 'toon_cabbage_tree', 'toon_dwarf_birch'].forEach(function (key) {
  const trunk = key === 'toon_yucca' || key === 'toon_cabbage_tree', name = key.replace(/_/g, '-'), d = entry(key), file = path.join(root, 'trees', name + '.glb');
  if (!d || !fs.existsSync(file)) { check(key + ' is registered and its file exists', false); return; }
  const buf = fs.readFileSync(file), m = glbMesh(buf), t = d.physics.trunk, fit = HF.fit(m, { targetHeight: d.targetHeight, bbox: m.bbox, wood: trunk });
  check(key + ': light, on the ground, keeps its colours, in the catalogue only', m.indices.length / 3 < 3500 && buf.length < 250000 && Math.abs(m.bbox.min[1]) < 0.03 && d.keepColors === true && d.style === 'toon' && d.autoVeg === false && fs.existsSync(path.join(root, 'trees', name + '-thumb.webp')), m.indices.length / 3 + ' / ' + buf.length + ' / ' + m.bbox.min[1]);
  if (key === 'toon_lavender') { check('... the ball goes through it, and no grass grows up through it', !d.physics.type && d.clearDiscs.length === 1); return; }
  check('... its hitbox is its file\'s' + (trunk ? ', with a hard trunk' : ', without a hard trunk'), d.physics.type === 'profile' && JSON.stringify(fit.slices) === JSON.stringify(d.physics.slices) && (trunk ? t.h > 1 : t.h === 0 && d.physics.crownY === 0), JSON.stringify(t));
});
// every painted model has an English name in the catalogue (arcade.html, the table beside 'Hålskylt (målad)')
const painted = (html.match(/name: '([^']*\((?:målad|målat|målade)[^']*)'/g) || []).map(function (x) { return x.slice(7, -1); });
check('every painted model has an English name', painted.length > 60 && painted.every(function (n) { return html.indexOf("'" + n + "': '") >= 0; }), JSON.stringify([painted.length, painted.filter(function (n) { return html.indexOf("'" + n + "': '") < 0; })]));
// the ball and the dead wood, with the game's own collision (prop-collision.js), each model as it stands and turned
const game = { ASSET_REGISTRY: {} };
new Function('window', 'globalThis', fs.readFileSync(path.join(root, 'prop-collision.js'), 'utf8')).call(game, game, game);
['toon_log', 'toon_snag', 'toon_stump', 'toon_heather', 'toon_fern'].forEach(function (k) { game.ASSET_REGISTRY[k] = entry(k); });
[0, 1.1].forEach(function (rot) {
  const at = function (type, x, y, z) {   // a spot in the model's own frame, turned with it
    const c = Math.cos(rot), s = Math.sin(rot);
    return game.propHitAt({ type: type, x: 10, z: -4, scale: 1, rot: rot, yOffset: 0 }, 10 + x * c + z * s, -4 - x * s + z * c, y);
  };
  const hard = function (h) { return !!h && h.solid === true; };
  check('turned ' + rot + ': a ball rolling into the log stops at both ends and the middle, and flies over it',
    hard(at('toon_log', -1.8, 0.1, 0)) && hard(at('toon_log', 0, 0.1, -0.1)) && hard(at('toon_log', 1.9, 0.1, 0)) && !at('toon_log', 0, 0.9, -0.1) && !at('toon_log', 0, 0.1, 1));
  check('turned ' + rot + ': the dead tree\'s trunk is hit low and high, the air beside it is free', hard(at('toon_snag', 0.22, 0.3, 0.24)) && hard(at('toon_snag', 0.05, 4, 0.02)) && !at('toon_snag', 1.6, 1, 0.2));
  check('turned ' + rot + ': the stump is hard, heather and fern let the ball through', hard(at('toon_stump', 0.1, 0.2, 0)) && !at('toon_heather', 0, 0.1, 0) && !at('toon_fern', 0, 0.1, 0));
});
// the ball and the trees of six natures: the bole is hard all the way it was traced, the crown is leaves, the air beside the bole is free
console.log('the ball and the trees of six natures:');
game.HitboxFit = HF;
new Function('window', fs.readFileSync(path.join(root, 'tree-stems.js'), 'utf8')).call(game, game);
[['toon_eucalyptus', 5], ['toon_acacia', 2.5], ['toon_tree_fern', 3.5], ['toon_cabbage_tree', 3], ['toon_aspen', 5], ['toon_cedar', 8], ['toon_larch', 7]].forEach(function (q) {
  const key = q[0], d = entry(key), stem = game.TREE_STEMS[key], dy = HF.STEM_DY, ph = d.physics;
  game.ASSET_REGISTRY[key] = d;
  [0, 1.1].forEach(function (rot) {
    const c = Math.cos(rot), s = Math.sin(rot);
    const at = function (x, y, z) { const h = game.propHitAt({ type: key, x: 10, z: -4, scale: 1, rot: rot, yOffset: 0 }, 10 + x * c + z * s, -4 - x * s + z * c, y); return h && h.part; };
    check(key + ' turned ' + rot + ': hard along its bole, ' + q[1] + ' m up at least', !!stem && stem.length * dy >= q[1] && stem.every(function (e, i) { return at(e[0], (i + 0.5) * dy, e[1]) === 'TRUNK' && at(e[0] + e[2] * 0.9, (i + 0.5) * dy, e[1]) === 'TRUNK'; }), stem && stem.length * dy);
    const top = ph.slices.filter(function (sl) { return sl.r > 0 && sl.y0 >= ph.crownY; }).pop();
    check('... leaves in the crown, nothing above it or beside it', !!top && at(top.cx, (top.y0 + Math.min(top.y1, ph.height)) / 2, top.cz) != null && !at(0, ph.height + 0.5, 0) && !at(ph.reach + 0.5, ph.height / 2, 0));
    if (ph.crownY > 1) check('... a ball flies free under the crown, beside the bole', !at(stem[0][0] + 1.2, 1, stem[0][1]) && !at(stem[0][0], 1, stem[0][1] - 1.2));
  });
});
game.ASSET_REGISTRY.toon_dwarf_birch = entry('toon_dwarf_birch');
check('the dwarf birch is soft from the ground to its top', [0.1, 0.5, 0.9].every(function (y) { const h = game.propHitAt({ type: 'toon_dwarf_birch', x: 0, z: 0, scale: 1, rot: 0, yOffset: 0 }, 0, 0, y); return h && h.part === 'CANOPY'; }));
check('the grass keeps out of dead wood, turned with it', /d\.clearDiscs\.forEach/.test(fs.readFileSync(path.join(root, 'terrain-shells.js'), 'utf8')) && /rdef\.subcat === 'ROCKS' \|\| rdef\.clearDiscs/.test(html));
// the ink outline on the trunk and thick branches (build_hybrid_tree.py INK_TREES): a one-sided "…_ink" material (an inverted hull,
// the game draws it without a shadow), left out of the hitbox fit (glb-mesh.js), so the profiles above are the bark's
console.log('ink outline on the trunks:');
['toon-oak', 'toon-birch', 'toon-spruce', 'toon-spruce-b', 'toon-spruce-c'].forEach(function (name) {
  const buf = fs.readFileSync(path.join(root, 'trees', name + '.glb'));
  const json = JSON.parse(buf.slice(20, 20 + buf.readUInt32LE(12)).toString('utf8'));
  const ink = (json.materials || []).filter(function (x) { return /_ink$/.test(x.name || ''); });
  check(name + ': an ink material, opaque and one-sided', ink.length === 1 && !ink[0].doubleSided && (!ink[0].alphaMode || ink[0].alphaMode === 'OPAQUE'), JSON.stringify(ink));
});
check('the hitbox fit leaves the ink out (glb-mesh.js)', /const ink = !!\(mat && \/_ink\$\/\.test\(mat\.name \|\| ''\)\);[\s\S]{0,800}if \(ink\) return;/.test(fs.readFileSync(path.join(root, 'tools', 'glb-mesh.js'), 'utf8')));
Promise.all(pending).then(done);
function done() {
console.log(failed ? '\nOVERALL:  ❌ REGRESSION (' + failed + ' failed)' : '\nOVERALL:  ✅ ALL PASS');
process.exit(failed ? 1 : 0);
}
