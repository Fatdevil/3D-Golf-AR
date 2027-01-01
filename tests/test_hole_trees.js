// Trees along a hole (hole-generator.js holeTrees, the blueprint's 🌲 choice): the same seed gives the same trees, none stands in
// play (fairway, green, tee boxes, bunkers, the line of play), on water, outside the plate or near another hole, and dense is
// denser than sparse within its cap.
global.courseHoles = [];
const HG = require('../hole-generator.js');

let failed = 0;
function check(name, ok, detail) {
  console.log((ok ? '✅ ' : '❌ ') + name + (ok || detail === undefined ? '' : '   ' + JSON.stringify(detail)));
  if (!ok) failed++;
}
function inPoly(x, z, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.z > z) !== (b.z > z) && x < (b.x - a.x) * (z - a.z) / (b.z - a.z) + a.x) c = !c;
  }
  return c;
}
function seg(px, pz, a, b) {
  const dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz, t = l2 ? Math.max(0, Math.min(1, ((px - a.x) * dx + (pz - a.z) * dz) / l2)) : 0;
  return Math.hypot(px - (a.x + dx * t), pz - (a.z + dz * t));
}
function toPoly(x, z, p) { if (inPoly(x, z, p)) return 0; let d = Infinity; for (let i = 0; i < p.length; i++) d = Math.min(d, seg(x, z, p[i], p[(i + 1) % p.length])); return d; }
function toLine(x, z, l) { let d = Infinity; for (let i = 0; i < l.length - 1; i++) d = Math.min(d, seg(x, z, l[i], l[i + 1])); return d; }

const G = HG.TREE_STYLE && { sparse: HG.TREE_STYLE.SPARSE, dense: HG.TREE_STYLE.DENSE };
check('holeTrees and its styles are exported', typeof HG.holeTrees === 'function' && !!G);

const half = 300, bad = [], counts = { SPARSE: [], DENSE: [] };
let mismatch = 0, none = 0;
[3, 4, 5].forEach(function (par) {
  for (let seed = 1; seed <= 60; seed++) {
    const wp = HG.worldPlan(HG.planFor(par, seed * 104729 + 7), { x: -120, z: 150 }, -Math.PI / 2 + (seed % 7) * 0.2);
    ['SPARSE', 'DENSE'].forEach(function (d) {
      const st = HG.TREE_STYLE[d];
      const o = { density: d, seed: seed, half: half };
      const t = HG.holeTrees(wp, o);
      counts[d].push(t.length);
      if (JSON.stringify(t) !== JSON.stringify(HG.holeTrees(wp, o))) mismatch++;
      if (t.length > st.cap) bad.push([par, seed, d, 'cap', t.length]);
      t.forEach(function (p) {
        const why = Math.abs(p.x) > half - 8 || Math.abs(p.z) > half - 8 ? 'edge'
          : (wp.fairway && toPoly(p.x, p.z, wp.fairway) < st.gap - 0.01) ? 'fairway'
          : toPoly(p.x, p.z, wp.green) < 16 - 0.01 ? 'green'
          : toLine(p.x, p.z, wp.centerline) < 20 - 0.01 ? 'line'
          : wp.teeBoxes.some(function (b) { const c = b.reduce(function (q, v) { return { x: q.x + v.x / b.length, z: q.z + v.z / b.length }; }, { x: 0, z: 0 }); return toLine(p.x, p.z, [c].concat(wp.centerline.slice(1))) < 20 - 0.01; }) ? 'tee line'
          : wp.teeBoxes.some(function (b) { return toPoly(p.x, p.z, b) < 8 - 0.01; }) ? 'tee'
          : wp.bunkers.some(function (b) { return toPoly(p.x, p.z, b) < 6 - 0.01; }) ? 'bunker' : null;
        if (why) bad.push([par, seed, d, why]);
      });
    });
    if (!HG.holeTrees(wp, { density: 'NONE', seed: seed, half: half }).length) none++;
  }
});
check('no tree in play (also not in the line of play from any tee box), outside the plate or over the cap (360 holes)', !bad.length, bad.slice(0, 5));
check('the same seed gives the same trees', mismatch === 0, mismatch);
check("'NONE' plants nothing", none === 180);
const avg = function (a) { return a.reduce(function (s, v) { return s + v; }, 0) / a.length; };
check('sparse plants a row along every hole (avg ' + avg(counts.SPARSE).toFixed(1) + ', min ' + Math.min.apply(null, counts.SPARSE) + ')', Math.min.apply(null, counts.SPARSE) >= 6);
check('dense plants more than sparse (' + avg(counts.DENSE).toFixed(1) + ' > ' + avg(counts.SPARSE).toFixed(1) + ')', avg(counts.DENSE) > avg(counts.SPARSE) * 1.8);

// another hole (planned next to it), water and placed objects are kept clear of
(function () {
  const a = HG.worldPlan(HG.planFor(4, 11), { x: -60, z: 200 }, -Math.PI / 2);
  const b = HG.worldPlan(HG.planFor(4, 12), { x: 60, z: 200 }, -Math.PI / 2);
  const others = HG.treeOthers(0, [b]);
  const water = function (x, z) { return x < -110; };
  const objects = [{ x: -60 - 40, z: 50, r: 3 }];
  const t = HG.holeTrees(a, { density: 'DENSE', seed: 3, half: 300, others: others, isWater: water, objects: objects });
  const near = t.filter(function (p) { return [b.green, b.fairway].concat(b.teeBoxes, b.bunkers).filter(Boolean).some(function (q) { return toPoly(p.x, p.z, q) < 16 - 0.01; }) || toLine(p.x, p.z, b.centerline) < 24 - 0.01; });
  check('trees keep 16 m from another hole and 24 m from its line of play', !near.length, near.slice(0, 3));
  check('no tree on water', !t.some(function (p) { return water(p.x, p.z); }));
  check('no tree on a placed object', !t.some(function (p) { return Math.hypot(p.x - objects[0].x, p.z - objects[0].z) < objects[0].r + 2.5; }));
  check('the hole still gets trees on its free side (' + t.length + ')', t.length >= 10);
})();

// the walk from this green to the next tee (and from the last green to this tee) stays open
(function () {
  const wp = HG.worldPlan(HG.planFor(4, 21), { x: 0, z: 150 }, -Math.PI / 2);
  const g = wp.greenCenter, t = wp.tee;
  const nextTee = { x: g.x + 70, z: g.z + 10 }, lastGreen = { x: t.x - 70, z: t.z + 10 };
  const trees = HG.holeTrees(wp, { density: 'DENSE', seed: 5, half: 300, others: { polygons: [], lines: [], tees: [nextTee], greens: [lastGreen] } });
  const free = HG.holeTrees(wp, { density: 'DENSE', seed: 5, half: 300 });
  const onWalk = trees.filter(function (p) { return toLine(p.x, p.z, [g, nextTee]) < 9 - 0.01 || toLine(p.x, p.z, [lastGreen, t]) < 9 - 0.01; });
  const wouldBe = free.filter(function (p) { return toLine(p.x, p.z, [g, nextTee]) < 9 || toLine(p.x, p.z, [lastGreen, t]) < 9; });
  check('no tree on the walk to the next tee or from the last green (' + wouldBe.length + ' would stand there without it)', !onWalk.length && wouldBe.length > 0, onWalk.slice(0, 3));
})();

// a built hole (courseHoles, as the builder keeps it) read back for planting: its parts, the back tee, the dogleg knee
(function () {
  const wp = HG.worldPlan(HG.planFor(5, 99, { dogleg: 'left' }), { x: 0, z: 200 }, -Math.PI / 2);
  const P = function (pts) { return { points: pts.map(function (p) { return { x: p.x, y: 0, z: p.z }; }) }; };
  global.courseHoles = [{ par: 5, greenData: P(wp.green), fairways: wp.fairway ? [P(wp.fairway)] : [], teeBoxes: wp.teeBoxes.map(P), bunkers: wp.bunkers.map(P), aimPoint: wp.aim, tees: {} }, {}];
  const b = HG.builtPlan(0);
  const back = wp.teeBoxes.map(function (t) { let x = 0, z = 0; t.forEach(function (p) { x += p.x / t.length; z += p.z / t.length; }); return { x: x, z: z }; })
    .sort(function (p, q) { return Math.hypot(q.x - wp.greenCenter.x, q.z - wp.greenCenter.z) - Math.hypot(p.x - wp.greenCenter.x, p.z - wp.greenCenter.z); })[0];
  check('a built hole reads back with its back tee, its green and the dogleg knee in the line of play',
    !!b && Math.hypot(b.tee.x - back.x, b.tee.z - back.z) < 0.01 && Math.hypot(b.greenCenter.x - wp.greenCenter.x, b.greenCenter.z - wp.greenCenter.z) < 3 && b.centerline.length === 3 && b.fairways.length === 1);
  const t = b ? HG.holeTrees(b, { density: 'SPARSE', seed: 4, half: 300 }) : [];
  const inPlay = t.filter(function (p) { return toPoly(p.x, p.z, wp.green) < 16 - 0.01 || (wp.fairway && toPoly(p.x, p.z, wp.fairway) < 14 - 0.01) || wp.teeBoxes.some(function (q) { return toPoly(p.x, p.z, q) < 8 - 0.01; }); });
  check('trees for a built hole stay out of play (' + t.length + ' trees)', t.length >= 6 && !inPlay.length, inPlay.slice(0, 3));
  check('a hole without a green has nothing to plant along', HG.builtPlan(1) === null);
  global.courseHoles = [];
})();

// what grows and lies at their feet (company): ferns, stumps and fallen trees in a wood, heather round the gorse on a links
(function () {
  const toon = function (sub) { return { style: 'toon', subcat: sub }; };
  global.ASSET_REGISTRY = { toon_pine: toon('TREES'), toon_palm: toon('TREES'), toon_gorse: toon('PLANTS'), toon_fern: toon('PLANTS'), toon_heather: toon('PLANTS'), toon_stump: toon('LANDSCAPE'), toon_log: toon('LANDSCAPE'), hybrid_oak: { subcat: 'TREES' } };
  const run = function (type, biome, links, density) {
    global.ACTIVE_BIOME = biome; global.SurroundLand = { kind: function () { return links ? 'links' : null; } };
    const kinds = {}, bad = []; let most = 0, trees = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const wp = HG.worldPlan(HG.planFor(3 + seed % 3, seed * 104729 + 7), { x: -120, z: 150 }, -Math.PI / 2 + (seed % 7) * 0.2);
      const spots = HG.holeTrees(wp, { density: density || 'DENSE', seed: seed, half: 300 }), mix = [{ type: type, w: 1 }], alone = HG.treeProps(spots, seed, mix), all = HG.holeProps(spots, seed, mix), more = all.slice(alone.length);
      if (JSON.stringify(all.slice(0, alone.length)) !== JSON.stringify(alone) || JSON.stringify(all) !== JSON.stringify(HG.holeProps(spots, seed, mix))) bad.push('not the same');
      most = Math.max(most, more.length); trees += alone.length;
      more.forEach(function (c) {
        kinds[c.type] = (kinds[c.type] || 0) + 1;
        if (!spots.some(function (p) { return Math.hypot(p.x - c.x, p.z - c.z) <= HG.COMPANY_R; })) bad.push('far from a tree');
        if ((wp.fairways || [wp.fairway]).concat([wp.green], wp.teeBoxes, wp.bunkers || []).some(function (q) { return q && q.length && toPoly(c.x, c.z, q) < 2; })) bad.push(c.type + ' in play');
      });
    }
    return { kinds: kinds, bad: bad, most: most, trees: trees };
  };
  const wood = run('toon_pine', 'GLOBAL'), heath = run('toon_gorse', 'GLOBAL', true), snow = run('toon_pine', 'WINTER');
  check('a wood: ferns, stumps and fallen trees by its trees, out of play, the same every time', !wood.bad.length && wood.kinds.toon_fern > 100 && wood.kinds.toon_stump > 10 && wood.kinds.toon_log > 10 && !wood.kinds.toon_heather && wood.most <= 24 + 40, [wood.kinds, wood.most, wood.bad.slice(0, 3)]);
  check('a links: heather round the gorse', !heath.bad.length && heath.kinds.toon_heather > 200 && Object.keys(heath.kinds).length === 1 && heath.most <= 45, [heath.kinds, heath.most, heath.bad.slice(0, 3)]);
  // a pond beside the hole (dug or still to be dug): its bank is bare, as of trees
  global.ACTIVE_BIOME = 'GLOBAL'; let near = 0, left = 0, other = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const wp = HG.worldPlan(HG.planFor(4, seed * 104729 + 7), { x: -120, z: 150 }, -Math.PI / 2), mix = [{ type: 'toon_pine', w: 1 }], m = HG.holeTrees(wp, { density: 'DENSE', seed: seed, half: 300 })[6];
    const pond = Array.from({ length: 24 }, function (_, i) { const a = i / 24 * Math.PI * 2; return { x: m.x + Math.cos(a) * 14, z: m.z + Math.sin(a) * 14 }; });
    const spots = HG.holeTrees(wp, { density: 'DENSE', seed: seed, half: 300, ponds: [pond] }), on = function (c) { return toPoly(c.x, c.z, pond) < 5; }, was = HG.holeProps(spots, seed, mix), now = HG.holeProps(spots, seed, mix, [pond]);
    near += was.filter(on).length; left += now.filter(on).length; if (was.length < 60 && JSON.stringify(was.filter(function (c) { return !on(c); })) !== JSON.stringify(now)) other++;
  }
  check('nothing lies on the bank of a pond, and the rest stays where it was', near > 3 && left === 0 && other === 0, [near, left, other]);
  global.ACTIVE_BIOME = 'GLOBAL'; global.ASSET_REGISTRY.toon_wind_pine = { style: 'toon', subcat: 'TREES', leans: true };
  const turns = HG.treeProps(Array.from({ length: 60 }, function (_, i) { return { x: i * 7, z: i * 3 }; }), 5, [{ type: 'toon_wind_pine', w: 1 }]).map(function (t) { return t.rot; });
  check('the pines bent by the wind all lean its way, give or take 20 degrees', Math.max.apply(null, turns) - Math.min.apply(null, turns) < 0.71 && Math.max.apply(null, turns) - Math.min.apply(null, turns) > 0.3);
  check('no ferns in the snow; nothing in the desert, on the moon, by a palm or in the realistic style', !snow.kinds.toon_fern && snow.kinds.toon_log > 0 &&
    [['toon_pine', 'DESERT'], ['toon_pine', 'MOON'], ['toon_palm', 'GLOBAL'], ['hybrid_oak', 'GLOBAL']].every(function (c) { return run(c[0], c[1]).most === 0; }));
  delete global.ASSET_REGISTRY; delete global.ACTIVE_BIOME; delete global.SurroundLand;
})();

console.log(failed ? '\n' + failed + ' check(s) failed' : '\nAll hole tree checks passed');
process.exit(failed ? 1 : 0);
