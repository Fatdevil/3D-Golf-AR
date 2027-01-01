// terrain-chunks.js: ground without a green is drawn with a point every third metre, and with every point only where it bends (a bunker, a
// bank, a sharp hill), so the drawn ground is nowhere more than 2 cm from the master's, which the ball knows. No gaps between the two, a
// green keeps every point, and ground that is shaped gets its points while it is shaped. Far from the camera, the ball and the flag it is thinner.
const path = require('path'), fs = require('fs'), vm = require('vm');
let failed = 0;
function check(name, ok, detail) { if (!ok) failed++; console.log((ok ? '  ✅ ' : '  ❌ ') + name + (detail === undefined ? '' : '  ' + detail)); }
let THREE = null;
try { THREE = require(path.join(__dirname, 'node_modules', 'three', 'build', 'three.min.js')); } catch (e) { /* none */ }
if (!THREE) { console.log('  (three.js not installed here: skipped)'); process.exit(0); }
const N = 600, win = { TERRAIN_SEGS: N, TERRAIN_SIZE: 600, terrainBiomeData: {}, greens: [] };
// typeAt works in the 4096 picture's pixels
win.SurfaceMap = { typeAt: function (px, pz) { const x = px / 4096 * N, z = pz / 4096 * N; return win.greens.some(function (g) { return Math.hypot(x - g[0], z - g[1]) < g[2]; }) ? 'GREEN' : 'ROUGH'; } };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'terrain-chunks.js'), 'utf8'), { window: win, THREE: THREE, console: { log: function () {} }, Math: Math });

// a plate: gentle hills, one bunker (steep, 1.2 m deep) in the middle of chunk 2,2 and one across the edge of 4,4 and 5,4, a green in 6,6
const land = function (x, z) {
  let h = 4 * Math.sin(x / 40) * Math.cos(z / 47);
  const pit = function (cx, cz) { const d = Math.hypot(x - cx, z - cz); return d < 7 ? -1.2 * Math.min(1, (7 - d) / 1.5) : 0; };
  return h + pit(187, 187) + pit(375, 340);
};
function plate(f, grid) {
  const geo = new THREE.PlaneGeometry(600, 600, N, N), p = geo.attributes.position;
  for (let z = 0; z <= N; z++) for (let x = 0; x <= N; x++) p.array[(z * (N + 1) + x) * 3 + 2] = f(x, z);
  geo.computeVertexNormals();
  const scene = new THREE.Scene(), T = new win.TerrainChunkManager(geo, new THREE.Mesh(geo), scene, new THREE.MeshBasicMaterial(), 8, { terrainGrid: grid });
  T.setEnabled(true);
  return T;
}
// how far the drawn chunk is from the master, looked up in its own triangles at every point of the master
function off(T, c) {
  const g = c.geo, P = g.attributes.position.array, I = g.index.array, M = T.masterGeo.attributes.position.array, n = c.gridTris * 3;
  let worst = 0;
  for (let i = 0; i < n; i += 3) {
    const [a, b, d] = [I[i], I[i + 1], I[i + 2]].map(function (v) { return [P[v * 3] + 300, 300 - P[v * 3 + 1], P[v * 3 + 2]]; });
    const det = (b[1] - d[1]) * (a[0] - d[0]) + (d[0] - b[0]) * (a[1] - d[1]);
    for (let z = Math.ceil(Math.min(a[1], b[1], d[1]) - 1e-4); z <= Math.max(a[1], b[1], d[1]) + 1e-4; z++) for (let x = Math.ceil(Math.min(a[0], b[0], d[0]) - 1e-4); x <= Math.max(a[0], b[0], d[0]) + 1e-4; x++) {
      const u = ((b[1] - d[1]) * (x - d[0]) + (d[0] - b[0]) * (z - d[1])) / det, v = ((d[1] - a[1]) * (x - d[0]) + (a[0] - d[0]) * (z - d[1])) / det;
      if (u < -1e-4 || v < -1e-4 || u + v > 1.0001) continue;
      worst = Math.max(worst, Math.abs(u * a[2] + v * b[2] + (1 - u - v) * d[2] - M[(z * (N + 1) + x) * 3 + 2]));
    }
  }
  return worst;
}
const at = function (T, cx, cz) { return T.chunks.find(function (c) { return c.cx === cx && c.cz === cz; }); };
const fineOf = function (c) { return c.fine ? c.fine.reduce(function (a, b) { return a + b; }, 0) : -1; };
// every edge inside the chunk belongs to two triangles, every other one lies on its rim; every triangle faces up; they cover it exactly
function whole(c) {
  const P = c.geo.attributes.position.array, I = c.geo.index.array, seen = new Map(), out = { gaps: 0, down: 0, area: 0 };
  const x0 = c.gxStart - 300, x1 = c.gxEnd - 300, y0 = 300 - c.gzEnd, y1 = 300 - c.gzStart, near = function (a, b) { return Math.abs(a - b) < 1e-3; };
  for (let i = 0; i < c.gridTris * 3; i += 3) {
    const t = [I[i], I[i + 1], I[i + 2]], q = t.map(function (v) { return [P[v * 3], P[v * 3 + 1]]; });
    const area = ((q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[2][0] - q[0][0]) * (q[1][1] - q[0][1])) / 2;
    if (!(area > 1e-4)) out.down++;
    out.area += area;
    for (let k = 0; k < 3; k++) { const a = t[k], b = t[(k + 1) % 3], key = Math.min(a, b) + '_' + Math.max(a, b); seen.set(key, (seen.get(key) || 0) + 1); }
  }
  let rim = 0;
  seen.forEach(function (n, key) {
    if (n === 2) return;
    const [a, b] = key.split('_').map(function (v) { return [P[v * 3], P[v * 3 + 1]]; });
    const on = [[0, x0], [0, x1], [1, y0], [1, y1]].some(function (e) { return near(a[e[0]], e[1]) && near(b[e[0]], e[1]); });
    if (n === 1 && on) rim++; else out.gaps++;
  });
  out.skirt = (I.length / 3 - c.gridTris) / 2 - rim;   // two triangles under every edge of the rim
  return out;
}
win.greens = [[487, 487, 12]];
const plates = [['phone', 350], ['computer', 600]].map(function (k) { return [k[0], plate(land, k[1])]; });
for (const [name, T] of plates) {
  const s = T.getStats(), w = Math.max.apply(null, T.chunks.map(function (c) { return off(T, c); }));
  check(name + ': the drawn ground is nowhere more than 2 cm from the ground the ball knows', w <= 0.0201 && w > 0, (w * 100).toFixed(1) + ' cm, ' + s.totalTris + ' triangles');
  check(name + ': gentle ground has a point every third metre, only the bunkers all of theirs', fineOf(at(T, 0, 3)) === 0 && at(T, 0, 3).gridTris === 1250 && [at(T, 2, 2), at(T, 4, 4), at(T, 5, 4)].every(function (c) { return fineOf(c) > 5 && fineOf(c) < 60; }),
    s.fineCells + ' cells of ' + 63 * 625);
  const bad = T.chunks.map(whole).filter(function (o) { return o.gaps || o.down || o.skirt || Math.abs(o.area - 5625) > 0.5; });
  check(name + ': no gaps, nothing upside down, a skirt under every edge', !bad.length, JSON.stringify(bad.slice(0, 2)));
  {
    const g = at(T, 6, 6), full = [], n = 25;   // the green is 12 m round 487, 487: every point of it, and of what touches it; the rest of the piece as other ground
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const x = 450 + i * 3 + 1.5, z = 450 + j * 3 + 1.5; if (Math.hypot(x - 487, z - 487) < 12 && !g.fine[j * n + i]) full.push([i, j]); }
    check(name + ': the green has every point, the ground beside it only where it bends', g.isGreen && !full.length && fineOf(g) > 40 && fineOf(g) < 90, fineOf(g) + ' of 625 cells');
  }
  check(name + ': all 64 chunks are in the scene, once', T.scene.children.length === 64 && T.chunks.every(function (c) { return c.mesh.parent === T.scene; }));
}
// ridges along the cells' diagonals, where the two triangles of a cell meet: a cell beside a bunker's, drawn as a fan to reach its neighbour's
// points, went straight across such a fold (4.8 cm on a course that the browser test happened to draw)
{
  const folded = function (x, z) { const d = ((x + z) % 30 + 30) % 30; return 0.15 * Math.min(d, 30 - d) + land(x, z) - 4 * Math.sin(x / 40) * Math.cos(z / 47); };
  const T = plate(folded, 600), w = Math.max.apply(null, T.chunks.map(function (c) { return off(T, c); })), s = T.getStats();
  check('a sharp fold in a cell beside a bunker is kept', w <= 0.0201, (w * 100).toFixed(1) + ' cm, ' + s.totalTris + ' triangles');
  const bad = T.chunks.map(whole).filter(function (o) { return o.gaps || o.down || o.skirt || Math.abs(o.area - 5625) > 0.5; });
  check('and no gaps there', !bad.length, JSON.stringify(bad.slice(0, 2)));
}
check('a phone and a computer draw the same ground up close', plates[0][1].getStats().totalTris === plates[1][1].getStats().totalTris);
{
  // shaping: a pit is dug in even ground by hand, then filled again
  const T = plate(land, 350), M = T.masterGeo.attributes.position.array, one = function () { return at(T, 1, 5); };
  const dig = function (h) { for (let z = 405; z < 420; z++) for (let x = 100; x < 115; x++) M[(z * (N + 1) + x) * 3 + 2] = land(x, z) + h; T.markDirty(-300 + 107, -300 + 412, 9); };
  check('shaping: the ground was even', fineOf(one()) === 0);
  dig(-0.8); T.syncDirtyPositions();
  const nrm = one().geo.attributes.normal.array;
  let dark = 0; for (let i = 0; i < nrm.length; i += 3) if (!(Math.hypot(nrm[i], nrm[i + 1], nrm[i + 2]) > 0.9)) dark++;
  const n1 = fineOf(one());
  check('shaping: while the hand digs the ground gets its points, lit', n1 > 10 && off(T, one()) < 0.03 && one().mesh.parent === T.scene && !dark, n1 + ' cells');
  const geo = one().geo; dig(-0.8001); T.syncDirtyPositions();
  check('shaping: nothing is rebuilt when no point is missing', one().geo === geo);
  T.syncDirty(); check('shaping: it keeps them after', fineOf(one()) === n1);
  dig(0); T.syncDirtyPositions(); check('shaping: points go only when the hand lets go', fineOf(one()) === n1);
  T.syncDirty(); check('shaping: even again, and thin again', fineOf(one()) === 0 && one().gridTris === 1250 && T.scene.children.length === 64);
  // the distance: thin far off, all its points near the camera, the ball or the flag
  const look = function (x, z, focus) { for (let i = 0; i < 160; i++) T.updateDistanceLOD({ position: { x: x, z: z } }, function () { return focus || []; }); };
  const far = at(T, 0, 0), sum = function () { return T.getStats().totalTris; }, all = sum();
  look(290, 290);
  check('distance: far ground is much thinner, nowhere off by half a metre, and whole', far.lodTier === 2 && far.gridTris < 700 && off(T, far) < 0.5 && !whole(far).gaps && !whole(far).down, far.gridTris + ' triangles, ' + off(T, far).toFixed(2) + ' m');
  check('distance: the whole plate is thinner from its corner', sum() < all * 0.7, all + ' -> ' + sum());
  check('distance: the near ground is not', at(T, 7, 7).lodTier === 0 && off(T, at(T, 7, 7)) <= 0.0201);
  look(290, 290, [[-262, -262]]);
  check('distance: with the ball there it follows its ground', far.lodTier === 0 && far.gridTris === 1250, far.gridTris);
  look(-262, -262); look(290, 290);
  win.isBallFlying = function () { return true; }; look(-262, -262);
  check('distance: ball in the air: ground that is needed gets its points', far.lodTier === 0);
  look(290, 290); check('distance: ball in the air: no piece is made thinner', far.lodTier === 0);
  win.isBallFlying = null; look(290, 290); check('distance: when it lies still again', far.lodTier === 2);
  // one piece at a time
  look(-262, -262); let most = 0; const T2 = T._refit; let n = 0; T._refit = function (c) { const o = T2.call(T, c); if (o) n++; return o; };
  for (let i = 0; i < 160; i++) { n = 0; T.updateDistanceLOD({ position: { x: 290, z: 290 } }); most = Math.max(most, n); }
  T._refit = T2; check('distance: at most one piece is made anew in a picture', most === 1, most);
}
{
  // a cliff: a drop of 30 m in 3 m, across the plate. Far off it keeps its shape
  const T = plate(function (x) { return x < 151 ? 30 : x > 154 ? 0 : 30 - (x - 151) * 10; }, 350);
  for (let i = 0; i < 160; i++) T.updateDistanceLOD({ position: { x: 290, z: 290 } });
  const w = Math.max.apply(null, T.chunks.map(function (c) { return off(T, c); }));
  check('a cliff far off keeps its shape', at(T, 2, 0).lodTier === 2 && w <= 0.81, w.toFixed(2) + ' m');
}
{
  // ground folded across its cells (ridges and gullies on the slant, 20 and more degrees) beside rough patches: a cell beside a denser one keeps
  // its fold, near and far
  const T = plate(function (x, z) { const k = Math.floor((x + z) / 15), f = (x + z) / 15 - k, r = (k % 2 ? 1 - f : f) * 5; return r + (Math.floor(x / 45) % 2 && Math.floor(z / 45) % 2 && (x * 7 + z * 3) % 5 === 0 ? 0.5 : 0); }, 350);
  const worst = function () { return Math.max.apply(null, T.chunks.map(function (c) { return off(T, c); })); };
  const near = worst(); for (let i = 0; i < 160; i++) T.updateDistanceLOD({ position: { x: 290, z: 290 } });
  const bad = T.chunks.map(whole).filter(function (o) { return o.gaps || o.down || o.skirt || Math.abs(o.area - 5625) > 0.5; });
  check('folded ground beside dense ground keeps its fold, near and far', near <= 0.0401 && worst() <= 0.81 && !bad.length, near.toFixed(2) + ' m near, ' + worst().toFixed(2) + ' m far');
}
{
  // a plate of another size (a chunk of 50 is not a whole number of three metres)
  win.TERRAIN_SEGS = 400; win.greens = [];
  const geo = new THREE.PlaneGeometry(400, 400, 400, 400), a = geo.attributes.position.array;
  for (let i = 0; i < a.length; i += 3) a[i + 2] = Math.hypot(a[i] - 20, a[i + 1] - 30) < 15 ? -1 : 0;
  const T = new win.TerrainChunkManager(geo, new THREE.Mesh(geo), new THREE.Scene(), new THREE.MeshBasicMaterial(), 8, { terrainGrid: 350 });
  const o = T.chunks.map(function (c) { const P = c.geo.attributes.position.array, I = c.geo.index.array; let area = 0, down = 0; for (let i = 0; i < c.gridTris * 3; i += 3) { const q = [0, 1, 2].map(function (k) { return [P[I[i + k] * 3], P[I[i + k] * 3 + 1]]; }), A = ((q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[2][0] - q[0][0]) * (q[1][1] - q[0][1])) / 2; if (!(A > 1e-4)) down++; area += A; } return !down && Math.abs(area - 2500) < 0.5; });
  check('another size of plate is covered too', o.every(Boolean) && T.getStats().fineCells > 0);
}
console.log(failed ? '\n' + failed + ' failed' : '\nThe drawn ground: all checks passed');
process.exit(failed ? 1 : 0);
