// What stands at a tee and lies at the bunkers (hole-furniture.js), and its models (tools/props/build_course_props.py): everything beside the
// line of play, clear of the hole's parts, of other holes, trees and water; the rake by its bunker; the ball off the bench and through the rake.
const fs = require('fs'), path = require('path'), vm = require('vm'), root = path.join(__dirname, '..');
const HF = require('../hole-furniture.js');
let failed = 0;
function check(name, ok, detail) { if (!ok) failed++; console.log((ok ? '  ✅ ' : '  ❌ ') + name + (ok || !detail ? '' : '  ' + detail)); }
const ring = function (x, z, rx, rz, n) { const o = []; for (let i = 0; i < (n || 24); i++) { const a = i / (n || 24) * Math.PI * 2; o.push({ x: x + Math.cos(a) * rx, z: z + Math.sin(a) * rz }); } return o; };
const box = function (x, z, w, l) { return [{ x: x - w, z: z - l }, { x: x + w, z: z - l }, { x: x + w, z: z + l }, { x: x - w, z: z + l }]; };
const lineDist = function (p, a, b) { const dx = b.x - a.x, dz = b.z - a.z, t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz))); return Math.hypot(p.x - a.x - dx * t, p.z - a.z - dz * t); };
const outDist = function (q, p) { let d = Infinity; for (let i = 0; i < p.length; i++) d = Math.min(d, lineDist(q, p[i], p[(i + 1) % p.length])); return d; };
const hole = function () {
  return { tee: { x: 0, z: 150 }, teeBoxes: [box(0, 150, 3, 4), box(0, 130, 3, 4)], green: ring(40, -150, 14, 12), greenCenter: { x: 40, z: -150 },
    fairways: [ring(0, 20, 16, 80)], bunkers: [ring(18, -145, 5, 4), ring(-22, 10, 6, 4)], centerline: [{ x: 0, z: 150 }, { x: 0, z: -40 }, { x: 40, z: -150 }] };
};
const at = function (list, type) { return list.filter(function (p) { return p.type === type; }); };

const wp = hole(), got = HF.plan(wp, {});
check('a sign, a bench, a ball washer and a bin at the tee, a rake at each bunker', ['toon_tee_sign', 'toon_bench', 'toon_ball_washer', 'toon_bin'].every(function (k) { return at(got, k).length === 1; }) && at(got, 'toon_rake').length === 2 && got.length === 6, JSON.stringify(got));
const tee = got.filter(function (p) { return p.type !== 'toon_rake'; });
check('all at the tee stand beside it: 4 m or more from the line of play, within 9 m of the tee', tee.every(function (p) { return Math.min(lineDist(p, wp.centerline[0], wp.centerline[1]), lineDist(p, wp.centerline[1], wp.centerline[2])) > 4 && Math.hypot(p.x, p.z - 150) < 9; }), JSON.stringify(tee));
check('... on the side the dogleg does not turn to', tee.every(function (p) { return p.x < 0; }));
const sign = at(got, 'toon_tee_sign')[0], see = { x: 0 - sign.x, z: 151.5 - sign.z };
check('the sign faces who stands on the tee', Math.sin(sign.rot) * see.x + Math.cos(sign.rot) * see.z > 0.99 * Math.hypot(see.x, see.z));
check('a rake lies along its bunker, just outside the edge', at(got, 'toon_rake').every(function (r) {
  return wp.bunkers.some(function (b) { return [-0.9, 0, 0.9].every(function (u) { const q = { x: r.x + Math.cos(r.rot) * u, z: r.z - Math.sin(r.rot) * u }, d = outDist(q, b); return d > 0.3 && d < 1.3; }); }); }));
check('the same hole gives the same places', JSON.stringify(HF.plan(hole(), {})) === JSON.stringify(got));

const wet = HF.plan(wp, { surface: function (x) { return x < -3 ? 'WATER' : 'ROUGH'; } }).filter(function (p) { return p.type !== 'toon_rake'; });
check('water on that side: they stand on the other', wet.length === 4 && wet.every(function (p) { return p.x > 3; }));
const walled = HF.plan(wp, { surface: function () { return 'GREEN'; } });
const mid = hole(); mid.bunkers = [ring(0, 20, 5, 4)];
check('a bunker in the middle of the fairway gets its rake too', at(HF.plan(mid, { surface: function (x, z) { return Math.hypot(x, z - 20) < 60 ? 'FAIRWAY' : 'ROUGH'; } }), 'toon_rake').length === 1);
check('no ground to stand on: nothing is put out', walled.length === 0);
const tree = { x: sign.x, z: sign.z, r: 1 }, moved = HF.plan(wp, { objects: [tree] });
check('clear of a tree where the sign would be', at(moved, 'toon_tee_sign').length === 1 && moved.every(function (p) { return Math.hypot(p.x - tree.x, p.z - tree.z) > 1.3; }));
const wood = []; for (let x = -12; x <= 12; x += 2.4) for (let z = 140; z <= 160; z += 2.4) if (Math.abs(x) > 4.5) wood.push({ x: x + (z % 3) * 0.3, z: z, r: 0.4 });
check('among close trees they find other places near by', HF.plan(wp, { objects: wood }).filter(function (p) { return p.type !== 'toon_rake'; }).length >= 3);
const beside = { polygons: [box(-9, 150, 3, 4)], tees: [{ x: -9, z: 150 }], lines: [[{ x: -9, z: 150 }, { x: -9, z: -60 }]] };
check("clear of another hole's tee and its line of play", HF.plan(wp, { others: beside }).filter(function (p) { return p.type !== 'toon_rake'; }).every(function (p) { return Math.hypot(p.x + 9, p.z - 150) > 5 && lineDist(p, beside.lines[0][0], beside.lines[0][1]) > 5; }));
const slope = HF.plan(wp, { height: function (x) { return x * 0.15; } });
check('on a slope the rake lies on it, the bench leans a little, the rest stand upright and a little down in the ground', slope.length === 6 && slope.every(function (p) {
  const l = Math.abs(p.tiltX) + Math.abs(p.rollZ); return p.type === 'toon_rake' ? l < 0.3 : p.type === 'toon_bench' ? l > 0.05 && l < 0.17 : l === 0 && p.yOffset < 0 && p.yOffset >= -0.2; }), JSON.stringify(slope));
// the turn of a prop is YXZ: a rake laid on the slope has both its ends on the ground
const lie = at(slope, 'toon_rake')[0], rise = Math.sin(lie.rollZ) * Math.cos(lie.tiltX) * 1.8, want = (Math.cos(lie.rot) * 1.8) * 0.15;
check('... with both its ends on the ground', Math.abs(rise - want) < 0.05, rise + ' ' + want);

// ---- "Möblera hålet" pressed again, or with things put out by hand: only what is missing
const own = got.map(function (p) { return { type: p.type, x: p.x, z: p.z, own: true }; });
check('a hole that has its things gets no more', HF.plan(wp, { have: own }).length === 0);
check('... also when its bench has been moved far away', HF.plan(wp, { have: own.map(function (o) { return o.type === 'toon_bench' ? { type: o.type, x: 120, z: 0, own: true } : o; }) }).length === 0);
const lacks = HF.plan(wp, { have: own.filter(function (o) { return o.type !== 'toon_bin'; }) });
check('the bin taken away: only a bin comes back', lacks.length === 1 && lacks[0].type === 'toon_bin');
const hand = HF.plan(wp, { have: [{ type: 'toon_tee_sign', x: 6, z: 152, own: false }, { type: 'toon_rake', x: 18, z: -140, own: false }, { type: 'toon_bench', x: 90, z: 0, own: false }] });
check("a sign and a rake put there by hand count, another place's bench does not", at(hand, 'toon_tee_sign').length === 0 && at(hand, 'toon_rake').length === 1 && at(hand, 'toon_bench').length === 1);
const src = function (f) { return fs.readFileSync(path.join(root, f), 'utf8'); };
check('nothing is put out when a hole is built: only the button does it', ['hole-generator.js', 'arcade-osm-import.js', 'blueprint.js', 'hole-pond.js'].every(function (f) { return !/HoleFurniture\.furnish/.test(src(f)); }) && /id="props-furnish"[^>]*HoleFurniture\.furnishHere\(\)/.test(src('arcade.html')));

// ---- the catalogue and the models
const html = fs.readFileSync(path.join(root, 'arcade.html'), 'utf8'), block = /\/\/ ── things on the course[\s\S]*?\/\/ ── end of the things on the course/.exec(html)[0];
const win = { ASSET_REGISTRY: {} }; vm.runInNewContext(block, { window: win }); const R = win.ASSET_REGISTRY, keys = Object.keys(R);
check('ten things in the catalogue', keys.length === 10 && HF.KINDS.every(function (k) { return R[k]; }), keys.join());
const size = {};
keys.forEach(function (k) {
  const d = R[k], f = path.join(root, d.file.split('?')[0]), b = fs.readFileSync(f), j = JSON.parse(b.slice(20, 20 + b.readUInt32LE(12)).toString());
  let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], tris = 0;
  j.meshes.forEach(function (m) { m.primitives.forEach(function (p) { const a = j.accessors[p.attributes.POSITION]; lo = lo.map(function (v, i) { return Math.min(v, a.min[i]); }); hi = hi.map(function (v, i) { return Math.max(v, a.max[i]); }); tris += j.accessors[p.indices].count / 3; }); });
  size[k] = { w: hi[0] - lo[0], h: hi[1] - lo[1], d: hi[2] - lo[2], tris: tris, lo: lo[1] };
  const bad = [];
  if (Math.abs(size[k].h - d.targetHeight) > 0.03) bad.push('height ' + size[k].h.toFixed(3));
  if (Math.abs(lo[1]) > 0.01) bad.push('foot at ' + lo[1]);
  if (!fs.existsSync(path.join(root, d.thumbnail.split('?')[0]))) bad.push('no picture');
  if (b.length > 260e3 || Math.abs(d.fileSizeMB - b.length / 1e6) > 0.02) bad.push(b.length + ' bytes');
  if (tris > 3000) bad.push(tris + ' triangles');
  if (!d.made || d.style !== 'toon' || !d.footprint) bad.push('flags');
  (d.physics.segs || []).forEach(function (g) { [g.a, g.b].forEach(function (p) { if (Math.abs(p[0]) > size[k].w / 2 + 0.05 || Math.abs(p[2]) > size[k].d / 2 + 0.05 || p[1] < 0 || p[1] > size[k].h + 0.01) bad.push('a bar outside the model ' + p); }); });
  if (html.indexOf("'" + d.name + "':") < 0) bad.push('no English name');
  check(k + ': its size, picture, weight and bars', !bad.length, bad.join(', '));
});
const perHole = HF.KINDS.reduce(function (s, k) { return s + size[k].tris * (k === 'toon_rake' ? 3 : 1); }, 0);
check('a hole with three bunkers gets under 4000 triangles of it', perHole < 4000, perHole);

// ---- the ball
const ctx = { ASSET_REGISTRY: R }; vm.runInNewContext(fs.readFileSync(path.join(root, 'prop-collision.js'), 'utf8'), { window: ctx, Math: Math });
const hit = function (type, x, z, y, rot) { return ctx.propHitAt({ type: type, x: 0, z: 0, scale: 1, rot: rot || 0 }, x, z, y); };
check('off the bench, the sign, the washer and the bin', [['toon_bench', 0.4, 0.1, 0.4], ['toon_tee_sign', 0.2, 0.1, 0.7], ['toon_ball_washer', 0, 0.1, 0.9], ['toon_bin', 0.1, 0.1, 0.4]].every(function (a) { const h = hit(a[0], a[1], a[2], a[3]); return h && h.solid; }));
check('over the bench and beside it: free', !hit('toon_bench', 0, 0, 1.3) && !hit('toon_bench', 1.3, 0, 0.4) && !hit('toon_bench', 0, 0.6, 0.4));
check('the bench turned a quarter', !!hit('toon_bench', 0.05, 0.7, 0.4, Math.PI / 2) && !hit('toon_bench', 0.7, 0, 0.4, Math.PI / 2));
check('through the rake', !hit('toon_rake', 0, 0, 0.02));
check("the shelter's roof and back wall are hard, its front is open", !!hit('toon_shelter', 0, 0, 3.1) && !hit('toon_shelter', 0, 0, 1.2) && !!hit('toon_shelter', 0.5, -1.05, 1) && !hit('toon_shelter', 0, 0.9, 1));
check('the lighthouse and the mill at their foot and up their wall', !!hit('toon_lighthouse', 1.5, 0, 2) && !!hit('toon_lighthouse', 0.5, 0, 12) && !hit('toon_lighthouse', 2.2, 0, 12) && !!hit('toon_windmill', 1, 0, 4) && !hit('toon_windmill', 9, 0, 4));
const J = R.toon_jetty, post = J.physics.segs[6]; // a post at the head: hit just over the water, where the heights are counted from
check("a jetty's posts, counted from the water it stands in", !!hit('toon_jetty', post.a[0], post.a[2], 0.3) && !hit('toon_jetty', 0, post.a[2], 0.3));

// ---- where a jetty and a boat stand
const pm = /window\.propFootY = function\(type, x, z, groundY, prop\) \{[\s\S]*?\n    \};/.exec(html), wctx = { window: { ASSET_REGISTRY: R, waterData: new Float32Array(601 * 601).fill(-99) }, TERRAIN_SIZE: 600, TERRAIN_SEGS: 600, Math: Math, isFinite: isFinite };
vm.runInNewContext(pm[0], wctx); wctx.window.waterData[310 * 601 + 320] = 0.5;
const foot = wctx.window.propFootY;
check('the deck half a metre over the water, or over the ground on land', Math.abs(foot('toon_jetty', 20, 10, -1) - (0.51 - 2.2)) < 1e-6 && Math.abs(foot('toon_jetty', 40, 10, 1) - (1 - 2.2)) < 1e-6);
check('the boat lies a little down in the water, and on the ground on land', Math.abs(foot('toon_rowboat', 20, 10, -1) - (0.51 - 0.13)) < 1e-6 && foot('toon_rowboat', 40, 10, 1) === 1);
check('the shelter, the lighthouse and the mill have their footing in the ground, so they stand on a slope', ['toon_shelter', 'toon_lighthouse', 'toon_windmill'].every(function (k) { return R[k].sunk >= 0.6 && Math.abs(foot(k, 40, 10, 1) - (1 - R[k].sunk)) < 1e-6; }));

// turned, scaled or only chosen in the builder: it stands where it stood
vm.runInNewContext(/window\.propFootAgain = function\(p\) \{[\s\S]*?\n    \};/.exec(html)[0], wctx);
wctx.window.outsideGround = function () { return null; }; wctx.window.getTerrainSurfaceHeight = function () { return 1.5; };
check('chosen and changed again and again, nothing sinks', ['toon_lighthouse', 'toon_shelter', 'toon_windmill', 'toon_jetty', 'toon_rowboat', 'toon_bench'].every(function (k) {
  const p = { type: k, x: 40, z: 10, scale: 1, rot: 0, y: foot(k, 40, 10, 1.5) }, y = p.y; for (let i = 0; i < 5; i++) { p.rot += 0.3; p.y = wctx.window.propFootAgain(p); } if (Math.abs(p.y - y) > 1e-9) return false;
  p.scale = 2; p.y = wctx.window.propFootAgain(p); p.scale = 1; p.y = wctx.window.propFootAgain(p); return Math.abs(p.y - y) < 1e-9; }));
check('... nor a jetty and a boat in the water', ['toon_jetty', 'toon_rowboat'].every(function (k) { const p = { type: k, x: 20, z: 10, scale: 1, y: foot(k, 20, 10, -1) }, y = p.y; wctx.window.getTerrainSurfaceHeight = function () { return -1; }; for (let i = 0; i < 4; i++) p.y = wctx.window.propFootAgain(p); return Math.abs(p.y - y) < 1e-9; }));
check('the builder asks for the foot anew that way in both its places', /prop\.y = window\.propFootAgain\(prop\)/.test(src('arcade-library.js')) && /turned\.y = window\.propFootAgain\(turned\)/.test(html));

if (failed) { console.log('\n' + failed + ' failed'); process.exit(1); }
console.log('\nThings on the course: all checks passed');
