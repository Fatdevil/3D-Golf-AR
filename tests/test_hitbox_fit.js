// hitbox-fit.js: the collision profile fitted to a model's triangles, the hit test, and prop-collision.js (what the shot physics calls).
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const root = path.join(__dirname, '..');
const HF = require(path.join(root, 'hitbox-fit.js'));
const { glbMesh } = require(path.join(root, 'tools', 'glb-mesh.js'));

let failed = 0;
function check(name, ok, detail) { console.log((ok ? 'PASS  ' : '❌ FAIL  ') + name + (ok ? '' : '  ' + detail)); if (!ok) failed++; }
const near = (a, b, tol) => Math.abs(a - b) <= tol;

// ---- synthetic models (y up): a closed-ish surface of triangles is enough for the slicing
function lathe(profile, cx, cz, seg) {   // profile: [[y, r], ...] bottom to top; a surface of revolution around the vertical line through (cx, cz)
  const positions = [], indices = [];
  profile.forEach(function (pr) { for (let s = 0; s < seg; s++) { const a = s / seg * Math.PI * 2; positions.push(cx + Math.cos(a) * pr[1], pr[0], cz + Math.sin(a) * pr[1]); } });
  for (let k = 0; k + 1 < profile.length; k++) for (let s = 0; s < seg; s++) {
    const a = k * seg + s, b = k * seg + (s + 1) % seg, c = (k + 1) * seg + s, d = (k + 1) * seg + (s + 1) % seg;
    indices.push(a, b, c, b, d, c);
  }
  return { positions, indices };
}
function merge(a, b) { const off = a.positions.length / 3; return { positions: a.positions.concat(b.positions), indices: a.indices.concat(b.indices.map(i => i + off)) }; }

// a cone: radius 4 at the ground to 0 at 12 m
const cone = lathe([[0, 4], [3, 3], [6, 2], [9, 1], [12, 0.001]], 0, 0, 24);
let p = HF.fit(cone, { targetHeight: 12 });
check('cone: band radii shrink with height and follow the cone', p.slices[0].r > 3.3 && p.slices[11].r < 0.6 && p.slices.every((s, i) => i === 0 || s.r <= p.slices[i - 1].r + 0.05),
  p.slices.map(s => s.r).join(' '));
check('cone has no stem: the trunk is a guessed pole', p.trunk.guessed === true && p.trunk.r < 1, JSON.stringify(p.trunk));

// a tree: a stem (r 0.4, 0 to 5 m) with a round crown (radius 3, centre 8 m) on top, the whole crown hanging 2 m to the +x side
const stem = lathe([[0, 0.4], [5, 0.4]], 0, 0, 16);
const crown = lathe([[5, 0.01], [6, 2.4], [8, 3], [10, 2.4], [11, 0.01]], 2, 0, 24);
const tree = merge(stem, crown);
p = HF.fit(tree, { targetHeight: 11 });
const bboxCx = (-0.4 + 5) / 2;   // the x-centre of the box the game centres on: (min x -0.4, max x 5)
check('tree: a real stem is found, with its radius and height', !p.trunk.guessed && near(p.trunk.r, 0.4, 0.15) && p.trunk.h >= 4.5 && p.trunk.h <= 6.5, JSON.stringify(p.trunk));
check('tree: the crown starts above the stem', p.crownY >= 4.5 && p.crownY <= 6.5, String(p.crownY));
const mid = p.slices.find(s => s.y0 <= 8 && s.y1 >= 8);
check('tree: the crown band is as wide as the crown and sits where the crown is (the model is centred on its box)', near(mid.r, 3, 0.4) && near(mid.cx, 2 - bboxCx, 0.4), JSON.stringify(mid));
check('tree: the trunk sits where the stem is', near(p.trunk.cx, 0 - bboxCx, 0.3), JSON.stringify(p.trunk));

// roots: a flared foot (wide first band) must not hide the stem above it
const rooted = merge(lathe([[0, 2.0], [1, 0.5], [5, 0.4]], 0, 0, 16), lathe([[5, 0.01], [6, 2.4], [8, 3], [10, 2.4], [11, 0.01]], 0, 0, 24));
const pr0 = HF.fit(rooted, { targetHeight: 11 });
check('a flared foot does not hide the stem', !pr0.trunk.guessed && near(pr0.trunk.r, 0.45, 0.15) && pr0.trunk.h >= 4.5, JSON.stringify(pr0.trunk));

// the hit test: object at (10, 20), scale 1, not turned
const ox = 10, oz = 20, tx = ox + p.trunk.cx, tz = oz + p.trunk.cz;
let h = HF.hit(p, 1, 0, ox, oz, tx + 0.2, tz, 1.5);
check('ball inside the trunk: TRUNK, normal away from the trunk, safe spot outside it', h && h.part === 'TRUNK' && h.nx > 0.9 && Math.hypot(h.sx - tx, h.sz - tz) > p.trunk.r, JSON.stringify(h));
h = HF.hit(p, 1, 0, ox, oz, tx, tz, 1.5);
check('ball exactly on the trunk axis still gets an outward normal and a safe spot', h && h.part === 'TRUNK' && Math.hypot(h.nx, h.nz) > 0.99 && Math.hypot(h.sx - tx, h.sz - tz) > p.trunk.r, JSON.stringify(h));
h = HF.hit(p, 1, 0, ox, oz, tx + 1.5, tz, 1.5);
check('ball beside the trunk, below the crown: no hit', h === null, JSON.stringify(h));
h = HF.hit(p, 1, 0, ox, oz, ox + mid.cx, oz + mid.cz, 8);
check('ball in the middle of the crown: CANOPY', h && h.part === 'CANOPY', JSON.stringify(h));
h = HF.hit(p, 1, 0, ox, oz, ox + mid.cx + mid.r + 0.5, oz + mid.cz, 8);
check('ball just outside the crown: no hit', h === null, JSON.stringify(h));
h = HF.hit(p, 1, 0, ox, oz, ox + mid.cx, oz + mid.cz, 11.5);
check('ball above the tree: no hit', h === null, JSON.stringify(h));

// turning the object: the crown that hangs to +x goes to -z when turned a quarter turn (three.js: rotation about y by 90 degrees takes +x to -z)
h = HF.hit(p, 1, Math.PI / 2, ox, oz, ox + mid.cz, oz - mid.cx, 8);
check('object turned a quarter turn: the crown moved with it', h && h.part === 'CANOPY', JSON.stringify(h));
let THREE = null; try { THREE = require(path.join(__dirname, 'node_modules', 'three', 'build', 'three.min.js')); } catch (e) { /* no three here: the formula check below is skipped */ }
if (THREE) {
  const rot = 1.1, off = new THREE.Vector3(mid.cx, 0, mid.cz).applyEuler(new THREE.Euler(0, rot, 0, 'YXZ'));
  h = HF.hit(p, 1, rot, ox, oz, ox + off.x, oz + off.z, 8);
  check('the rotation agrees with three.js (the same Euler as the instances)', h && h.part === 'CANOPY', JSON.stringify(h));
}

// scale: a prop placed at twice the size has a hitbox twice the size
h = HF.hit(p, 2, 0, ox, oz, ox + 2 * (mid.cx + mid.r - 0.2), oz + 2 * mid.cz, 16);
check('scale 2: the crown is twice as wide and twice as high', h && h.part === 'CANOPY', JSON.stringify(h));
const q = HF.scale(HF.scale(p, 2), 0.5);
check('scale and back gives the same profile', q.slices.every((s, i) => near(s.r, p.slices[i].r, 0.002) && near(s.cx, p.slices[i].cx, 0.002)) && near(q.height, p.height, 0.002), '');

// bad input
let threw = false; try { HF.fit({ positions: [0, 0, 0, 1, 0, 0, 0, 0, 1] }, { targetHeight: 5 }); } catch (e) { threw = true; }
check('a model with no height is refused with a message, not a crash', threw, '');

// the models in the repo
['Oaktree.glb', 'Oaktree_1.glb', 'cactus_1.glb', 'palm3.glb'].forEach(function (f) {
  const fp = path.join(root, f);
  if (!fs.existsSync(fp)) return;
  const m = glbMesh(fs.readFileSync(fp)), r = HF.fit(m, { targetHeight: 15, bbox: m.bbox });
  check(f + ': fits to 12 bands inside the model, with a trunk and a reach', r.slices.length === 12 && r.slices.every(s => s.r >= 0 && s.r < 30) && r.trunk.r > 0 && r.reach > 0 && r.height === 15, JSON.stringify(r.trunk));
});

// the trunk from the wood (opts.wood): a 3 m trunk of radius 0.3 forking into a wide crown of leaves that hangs down to 1 m round it (a weeping
// tree). From all triangles the trunk stops where the leaves begin (1 m); from the wood alone it reaches the fork, and its radius is the wood's
function box(out, idxOut, x0, x1, y0, y1, z0, z1) {   // an axis-aligned box as 12 triangles
  const b = out.length / 3;
  [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]].forEach(function (v) { out.push(v[0], v[1], v[2]); });
  [[0, 1, 2], [0, 2, 3], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [3, 2, 6], [3, 6, 7], [0, 3, 7], [0, 7, 4], [1, 2, 6], [1, 6, 5]].forEach(function (t) { idxOut.push(b + t[0], b + t[1], b + t[2]); });
}
const wpos = [], widx = [];
box(wpos, widx, -0.3, 0.3, 0, 3.2, -0.3, 0.3);                 // the trunk
box(wpos, widx, -2.5, 2.5, 3.0, 3.4, -0.2, 0.2);                // the fork: limbs out both ways
const nWood = widx.length;
for (let a = 0; a < 12; a++) { const x = Math.cos(a / 12 * 6.283) * 3.5, z = Math.sin(a / 12 * 6.283) * 3.5; box(wpos, widx, x - 0.4, x + 0.4, 1.0, 6, z - 0.4, z + 0.4); }   // the hanging leaves
const weep = { positions: wpos, indices: widx, woodIndices: widx.slice(0, nWood) };
const pw0 = HF.fit(weep, { targetHeight: 6 }), pw = HF.fit(weep, { targetHeight: 6, wood: true });
check('without wood: the trunk stops where the hanging leaves begin', pw0.trunk.h <= 1.01 && !pw0.trunk.fromWood, JSON.stringify(pw0.trunk));
check('with wood: the trunk reaches the fork (3 m), radius the wood\'s (0.3 m: the circle round a 0.6 m square, 0.42)', pw.trunk.fromWood && pw.trunk.h >= 2.75 && pw.trunk.h <= 3.25 && Math.abs(pw.trunk.r - 0.424) < 0.02, JSON.stringify(pw.trunk));
check('with wood: a ball at 2 m against the trunk inside the hanging crown bounces off the wood', (HF.hit(pw, 1, 0, 0, 0, 0.2, 0, 2) || {}).part === 'TRUNK' && (HF.hit(pw0, 1, 0, 0, 0, 0.2, 0, 2) || {}).part !== 'TRUNK');
check('with wood but no woodIndices (a model of one material): the usual trunk', JSON.stringify(HF.fit({ positions: wpos, indices: widx }, { targetHeight: 6, wood: true }).trunk) === JSON.stringify(pw0.trunk));
check('a columnar trunk (wood all the way up) is capped at 0.7 of the height', (function () { const q = [], qi = []; box(q, qi, -0.3, 0.3, 0, 10, -0.3, 0.3); box(q, qi, -1.5, 1.5, 2, 10, -1.5, 1.5); const n = 36; const f = HF.fit({ positions: q, indices: qi, woodIndices: qi.slice(0, n) }, { targetHeight: 10, wood: true }); return f.trunk.h <= 7.0 + 1e-6; })());
// glbMesh: the wood of a painted tree is its bark (opaque), not its leaf cards (alpha-masked)
(function () {
  const fp = path.join(root, 'trees', 'toon-willow.glb');
  if (!fs.existsSync(fp)) return;
  const buf = fs.readFileSync(fp), m = glbMesh(buf);
  check('glbMesh: a painted tree\'s woodIndices are its bark triangles only', m.woodIndices.length > 0 && m.woodIndices.length < m.indices.length, m.woodIndices.length + ' of ' + m.indices.length);
})();

// ---- prop-collision.js: what physics.js calls for each placed object
const reg = {
  S: { physics: { type: 'sphere', radius: 2 } },
  C: { physics: { type: 'cylinder', radius: 1, height: 6 } },
  H: { physics: { type: 'cylinder', radius: 1, height: 6, solid: true } },
  T: { physics: { type: 'tree', trunkRadius: 0.5, canopyRadius: 3, height: 10 } },
  P: { physics: p }
};
const win = { ASSET_REGISTRY: reg, HitboxFit: HF };
vm.runInNewContext(fs.readFileSync(path.join(root, 'prop-collision.js'), 'utf8'), { window: win });
const at = (type, x, z, scale, rot) => ({ type, x, z, scale, rot });
check('sphere: a hit inside, none outside or above', win.propHitAt(at('S', 0, 0, 1), 1, 0, 1).n && !win.propHitAt(at('S', 0, 0, 1), 3, 0, 1) && !win.propHitAt(at('S', 0, 0, 1), 1, 0, 3));
check('cylinder: a hit up to its height', !!win.propHitAt(at('C', 0, 0, 1), 0.5, 0, 5) && !win.propHitAt(at('C', 0, 0, 1), 0.5, 0, 7));
check('cylinder with solid: true: its hit is solid (physics.js bounces the ball off it, rolling or flying); a plain one is not', win.propHitAt(at('H', 0, 0, 1), 0.5, 0, 5).solid === true && !win.propHitAt(at('C', 0, 0, 1), 0.5, 0, 5).solid);
// the painted rocks and cacti are hard (Codex review on PR #241: their hits said neither solid nor TRUNK, the ball went through)
(function () {
  const html = fs.readFileSync(path.join(root, 'arcade.html'), 'utf8');
  const cactus = /toon_cactus = \{[\s\S]*?physics: \{ type: 'cylinder'[^}]*solid: true \}/.test(html) && /toon_cactus_b = \{[\s\S]*?physics: \{ type: 'cylinder'[^}]*solid: true \}/.test(html);
  const rocks = /const toonRock = [\s\S]*?physics: \{ type: 'cylinder', radius: r, height: h, solid: true \}/.test(html);
  const physics = fs.readFileSync(path.join(root, 'physics.js'), 'utf8');
  check('the painted cacti and rocks are solid cylinders, and physics.js takes a solid hit as hard', cactus && rocks && /terrain\.solid \|\|/.test(physics));
})();
let t = win.propHitAt(at('T', 0, 0, 1), 0.2, 0, 2), c = win.propHitAt(at('T', 0, 0, 1), 2, 0, 6);
check('tree (unchanged): trunk low and near, canopy high', t && t.part === 'TRUNK' && t.n && c && c.part === 'CANOPY' && !c.n);
const pr = win.propHitAt(at('P', ox, oz, 1, 0), tx + 0.2, tz, 1.5), pc = win.propHitAt(at('P', ox, oz, 1, 0), ox + mid.cx, oz + mid.cz, 8);
check('profile: trunk with a normal and safe spot in physics order, canopy without', pr && pr.part === 'TRUNK' && pr.n.length === 3 && pr.n[2] === 0 && pr.safePos.length === 2 && pc && pc.part === 'CANOPY' && !pc.n && pc.height === p.height, JSON.stringify([pr, pc]));
win.customModels = { P: { userData: { bakedYOffset: 1 } } };
const baked = at('P', ox, oz, 2, 0);   // the asset's own yOffset (1 m, baked into the model) scales with the prop (x2): the base is 2 m up
check('the asset yOffset baked into the model moves the hitbox with it, scaled', !win.propHitAt(baked, tx + 0.4, tz, 1.5) && !!win.propHitAt(Object.assign({}, baked), ox + 2 * p.trunk.cx + 0.2, oz + 2 * p.trunk.cz, 3.5), '');
win.customModels = {};
const lifted = Object.assign(at('P', ox, oz, 1, 0), { yOffset: 2 });
check('a prop standing 2 m up is hit 2 m higher (the model and the ball share one height)', !win.propHitAt(lifted, tx + 0.2, tz, 1.5) && !!win.propHitAt(lifted, tx + 0.2, tz, 3.5), '');
check('an object without physics or of an unknown type is no obstacle', win.propHitAt(at('NOPE', 0, 0, 1), 0, 0, 1) === null);

// ---- the tree as it is drawn: its own size and lean (arcade.html propShape, the builder's tilt) and its traced bole (tree-stems.js)
(function () {
  // an upright unit profile: trunk r 0.5 up to 4 m at the middle, crown r 3 from 4 to 10 m
  const q = { type: 'profile', height: 10, reach: 3, crownY: 4, trunk: { r: 0.5, cx: 0, cz: 0, h: 4 }, slices: [{ y0: 4, y1: 10, r: 3, cx: 0, cz: 0 }] };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const pts = [];
  for (let x = -4; x <= 4; x += 0.37) for (let y = -0.5; y <= 11; y += 0.61) pts.push([x, 0.13, y]);
  check('no variation given: the very same answers as before (w = h = 1, no lean, no stem)',
    pts.every(a => same(HF.hit(q, 1.3, 0.7, 2, 3, 2 + a[0], 3 + a[1], a[2]), HF.hit(q, 1.3, 0.7, 2, 3, 2 + a[0], 3 + a[1], a[2], { w: 1, h: 1, tiltX: 0, rollZ: 0 }))));
  check('a tree drawn 11 % taller is met at its new top, a shorter one not at its old',
    !!HF.hit(q, 1, 0, 0, 0, 0.5, 0, 10.8, { h: 1.11 }) && !HF.hit(q, 1, 0, 0, 0, 0.5, 0, 10.8) && !HF.hit(q, 1, 0, 0, 0, 0.5, 0, 9.5, { h: 0.89 }));
  check('a tree drawn 9 % wider is met at its new edge', !!HF.hit(q, 1, 0, 0, 0, 3.15, 0, 7, { w: 1.09 }) && !HF.hit(q, 1, 0, 0, 0, 3.15, 0, 7));
  // leaning 0.3 rad toward +x around z (three.js rollZ turns +y toward -x, so a negative roll leans it toward +x)
  const lean = { rollZ: -0.3 }, top = 3.5 * Math.sin(0.3), y35 = 3.5 * Math.cos(0.3);
  const lt = HF.hit(q, 1, 0, 0, 0, top, 0, y35, lean);
  check('a leaning tree: its trunk is met where it leans to, not where it would stand upright',
    lt && lt.part === 'TRUNK' && !HF.hit(q, 1, 0, 0, 0, -0.2, 0, y35, lean), JSON.stringify(lt));
  check('a leaning tree: the safe spot is on its trunk\'s surface, outside it, the normal level and outward',
    lt && Math.abs(Math.hypot(lt.nx, lt.nz) - 1) < 1e-9 && !HF.hit(q, 1, 0, 0, 0, lt.sx, lt.sz, y35, lean), JSON.stringify(lt));
  // Codex review on PR #295: a trunk rolled 45 degrees, the ball on its axis 2 m up it: the safe spot (level, at the ball's height) is out of it
  (function () {
    const a = -Math.PI / 4, bx = -2 * Math.sin(a), by = 2 * Math.cos(a);   // three.js Rz: +y turns toward -x for a positive roll
    const h45 = HF.hit(q, 1, 0.4, 0, 0, bx * Math.cos(0.4), -bx * Math.sin(0.4), by, { rollZ: a });
    check('a steeply leaning trunk: the safe spot at the ball\'s own height is outside it (no second hit)',
      h45 && h45.part === 'TRUNK' && !HF.hit(q, 1, 0.4, 0, 0, h45.sx, h45.sz, by, { rollZ: a }), JSON.stringify(h45));
    // ... and a crown leaning so its edge rises above the upright top is still met there
    const r3 = -0.3, lx = -2, ly = 9.9, wx = lx * Math.cos(r3) - ly * Math.sin(r3), wy = lx * Math.sin(r3) + ly * Math.cos(r3);
    check('a leaning crown is met where it reaches above the upright top', wy > 10 && (HF.hit(q, 1, 0, 0, 0, wx, 0, wy, { rollZ: r3 }) || {}).part === 'CANOPY', wy);
  })();
  // a bent stem: straight up for 1 m, then off toward +z
  const stem = [];
  for (let k = 0; k < 32; k++) stem.push([0, k < 8 ? 0 : (k - 8) * 0.08, 0.2]);
  const zs = (32 - 1 - 8) * 0.08;
  const sh = HF.hit(q, 1, 0, 0, 0, 0, zs, 3.95, { stem: stem }), su = HF.hit(q, 1, 0, 0, 0, 0, 0, 3.95, { stem: stem });
  check('a traced stem: the ball meets the bole where it bends to, and passes where the old upright trunk was', sh && sh.part === 'TRUNK' && su === null, JSON.stringify([sh, su]));
  check('a traced stem: above its top the crown is canopy as before', (HF.hit(q, 1, 0, 0, 0, 0, 0, 5, { stem: stem }) || {}).part === 'CANOPY');
  // through prop-collision.js: the painted tree's shape (propShape) and stems (TREE_STEMS) are used
  const w2 = { ASSET_REGISTRY: { Q: { physics: q } }, HitboxFit: HF, TREE_STEMS: { Q: stem }, propShape: () => ({ w: 1, h: 1.1, tiltX: 0, rollZ: 0 }) };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'prop-collision.js'), 'utf8'), { window: w2 });
  const tree = { type: 'Q', x: 5, z: 5, scale: 1, rot: 0 };
  const r1 = w2.propHitAt(tree, 5, 5 + zs * 1.0, 4.3), r2 = w2.propHitAt(tree, 5, 5, 4.3);
  check('prop-collision.js: a painted tree is met as drawn (its height from propShape, its bole from TREE_STEMS)',
    r1 && r1.part === 'TRUNK' && r2 === null && w2.propHitAt(tree, 5.5, 5, 10.5) && w2.propHitAt(tree, 5.5, 5, 10.5).height === 11, JSON.stringify([r1, r2]));
  const tilted = Object.assign({}, tree, { rollZ: -0.3 });
  check('prop-collision.js: the builder\'s tilt counts too', !!w2.propHitAt(tilted, 5 + Math.sin(0.3) * 4.4, 5 + zs * 1.0, Math.cos(0.3) * 4.4));
})();

// ---- tree-stems.js: what the models give, and the boles it holds
(function () {
  const TS = require(path.join(root, 'tools', 'tree-stems.js'));
  check('tree-stems.js is what the tree models give (else run node tools/tree-stems.js)', fs.readFileSync(path.join(root, 'tree-stems.js'), 'utf8') === TS.build());
  const w = {};
  vm.runInNewContext(fs.readFileSync(path.join(root, 'tree-stems.js'), 'utf8'), { window: w });
  const S = w.TREE_STEMS, trees = TS.trees();
  check('every tree has a profile, and nearly all a traced bole', trees.length >= 20 && Object.keys(S).length >= trees.length - 2, Object.keys(S).length + ' / ' + trees.length);
  check('no bole section is wider than its foot or thinner than a twig, none jumps sideways',
    Object.keys(S).every(id => S[id].every((s, k) => s[2] <= S[id][0][2] * 1.15 + 1e-9 && s[2] >= 0.05 && (k === 0 || Math.hypot(s[0] - S[id][k - 1][0], s[1] - S[id][k - 1][1]) <= 0.125 * 0.85 + 1e-9))));
  check('the palm\'s bole bends: its top is over a metre from its foot', S.toon_palm && Math.hypot(S.toon_palm[0][0] - S.toon_palm[S.toon_palm.length - 1][0], S.toon_palm[0][1] - S.toon_palm[S.toon_palm.length - 1][1]) > 1);
  check('the spruces\' guessed 0.6-0.8 m poles become their real bole (under 0.45 m)', ['toon_spruce', 'toon_spruce_b', 'toon_spruce_c'].every(id => S[id] && S[id][0][2] < 0.45));
  const html = fs.readFileSync(path.join(root, 'arcade.html'), 'utf8');
  check('arcade.html loads tree-stems.js before prop-collision.js and gives it propShape', html.indexOf('tree-stems.js') > 0 && html.indexOf('tree-stems.js') < html.indexOf('prop-collision.js') && /window\.propShape = propShape/.test(html));
})();

// ---- the wiring in arcade.html
const html = fs.readFileSync(path.join(root, 'arcade.html'), 'utf8');
check('arcade.html loads both scripts before the game code that uses them', html.indexOf('hitbox-fit.js') > 0 && html.indexOf('prop-collision.js') > html.indexOf('hitbox-fit.js') && html.indexOf('prop-collision.js') < html.indexOf('checkCollisionCallback'));
check('the collision callback asks propHitAt for every placed object', /let hit = window\.propHitAt\(window\.placedTrees\[i\], threeX, threeZ, z\)/.test(html));
const lib = fs.readFileSync(path.join(root, 'arcade-library.js'), 'utf8');
// a default scale is a size for new objects: rescaling the model (and its hitbox) made every placed one smaller after a reload
const saveDefault = lib.slice(lib.indexOf('window.savePropAsDefault'), lib.indexOf('// === END POLY.PIZZA ==='));
check('saving a default scale leaves the model, its baked offset, its hitbox and the placed objects alone', saveDefault.length > 100 && !/customModels|physics|targetHeight|placedTrees\.forEach/.test(saveDefault));
const admin = fs.readFileSync(path.join(root, 'admin_assets.html'), 'utf8');
check('the admin page has the profile shape, the fit button and loads the fitter', /<option value="profile">/.test(admin) && /id="btn-fit-hitbox"/.test(admin) && /hitbox-fit\.js/.test(admin));

if (failed) { console.log('\n❌ ' + failed + ' failed'); process.exit(1); }
console.log('\n✅ hitbox fit ok');
