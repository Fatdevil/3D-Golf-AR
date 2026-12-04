/**
 * The hybrid oak (trees/hybrid-oak.glb, made in Blender by tools/trees/build_hybrid_tree.py), without a browser:
 * 1. The file is a sound GLB: a trunk with bark and a crown of leaf cards, the leaves alpha-masked and one-sided (each card is in the file
 *    twice, front and back), and it stays under the admin check's limit (5 000 triangles; Oaktree.glb has about 31 000).
 * 2. The hitbox in arcade.html (ASSET_REGISTRY.hybrid_oak.physics) is the profile hitbox-fit.js makes from the file at its target height:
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

const file = path.join(root, 'trees', 'hybrid-oak.glb');
const buf = fs.readFileSync(file);
const json = JSON.parse(buf.slice(20, 20 + buf.readUInt32LE(12)).toString('utf8'));
const mats = {};
(json.materials || []).forEach(function (m) { mats[m.name] = m; });
check('the file has a bark and a leaf material', !!mats.oak_bark && !!mats.oak_leaves, JSON.stringify(Object.keys(mats)));
check('the leaves are alpha-masked and one-sided', mats.oak_leaves && mats.oak_leaves.alphaMode === 'MASK' && mats.oak_leaves.alphaCutoff === 0.5 && !mats.oak_leaves.doubleSided, JSON.stringify(mats.oak_leaves));
check('both materials have a colour texture', ['oak_bark', 'oak_leaves'].every(function (k) { return mats[k] && mats[k].pbrMetallicRoughness && mats[k].pbrMetallicRoughness.baseColorTexture; }));
const m = glbMesh(buf);
const tris = m.indices ? m.indices.length / 3 : m.positions.length / 9;
check('light: under the admin check\'s limit of 5 000 triangles', tris > 2000 && tris < 5000, String(tris));
check('the file is under 1.5 MB', buf.length < 1.5 * 1024 * 1024, String(buf.length));
const html = fs.readFileSync(path.join(root, 'arcade.html'), 'utf8');
const mm = /window\.ASSET_REGISTRY\.hybrid_oak = \{([\s\S]*?)\n    \};/.exec(html);
check('arcade.html registers the hybrid oak', !!mm);
if (mm) {
  const body = mm[1];
  const phys = JSON.parse(/physics: (\{.*\})\s*$/m.exec(body)[1]);
  const th = Number(/targetHeight: ([\d.]+)/.exec(body)[1]);
  const fit = HF.fit(m, { targetHeight: th, bbox: m.bbox });
  delete fit.triangles;
  check('its hitbox is the profile fitted from the file (re-run the fit when the tree changes)', JSON.stringify(fit) === JSON.stringify(phys), HF.describe(fit) + ' vs ' + HF.describe(phys));
  check('a nature tree for every biome, file and picture in trees/', /cat: 'nature', subcat: 'TREES', file: 'trees\/hybrid-oak\.glb/.test(body) && /biomes: \['GLOBAL'\]/.test(body) && fs.existsSync(path.join(root, 'trees', 'hybrid-oak-thumb.webp')));
}

// the admin page's own check of an uploaded tree: loadable and not failed (a warning is allowed, it is advice)
GC.check(buf, { kind: 'tree' }).then(function (r) {
  check('glb-check (the admin page\'s upload check) passes it as a tree', r.loadable && r.verdict !== 'fail', JSON.stringify(r.checks.filter(function (c) { return c.level === 'fail'; })));
  if (r.verdict !== 'pass') console.log('     glb-check: ' + r.verdict + ' ' + JSON.stringify(r.checks.filter(function (c) { return c.level !== 'pass'; }).map(function (c) { return c.id + ': ' + c.message; })));
  done();
});
function done() {
console.log(failed ? '\nOVERALL:  ❌ REGRESSION (' + failed + ' failed)' : '\nOVERALL:  ✅ ALL PASS');
process.exit(failed ? 1 : 0);
}
