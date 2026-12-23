// The blueprint's "Mark" (ground-hills.js): the hills are as high as they say and playable, run out towards the plate's edge, leave built holes,
// water and shaped ground alone, replace each other, and give the ground back exactly.
globalThis.HoleGenerator = require('../hole-generator.js');
const GH = require('../ground-hills.js');
let failed = 0;
function check(name, ok, detail) { console.log((ok ? '✅ ' : '❌ ') + name + (ok || detail === undefined ? '' : '   ' + JSON.stringify(detail))); if (!ok) failed++; }
const SEGS = 300, ROW = SEGS + 1, N = ROW * ROW, STEP = 2;
function plate(h) {
  const a = new Float32Array(N * 3);
  for (let r = 0, i = 0; r < ROW; r++) for (let c = 0; c < ROW; c++, i++) { a[i * 3] = c * STEP - 300; a[i * 3 + 1] = 300 - r * STEP; a[i * 3 + 2] = h ? h(c * STEP - 300, r * STEP - 300) : 0; }
  globalThis._arcadePlaneGeo = { attributes: { position: { array: a } } };
  globalThis.TERRAIN_SEGS = SEGS; globalThis.TERRAIN_SIZE = 600; globalThis.waterData = new Float32Array(N).fill(-99); globalThis.courseHoles = []; globalThis.placedTrees = []; globalThis.buildingBlocks = [];
  return a;
}
const z = function (a) { const o = new Float32Array(N); for (let i = 0; i < N; i++) o[i] = a[i * 3 + 2]; return o; };
const at = function (x, y) { return Math.round((y + 300) / STEP) * ROW + Math.round((x + 300) / STEP); };
const relief = function (h) { let lo = 1e9, hi = -1e9; h.forEach(function (v) { lo = Math.min(lo, v); hi = Math.max(hi, v); }); return hi - lo; };
const same = function (a, b) { for (let i = 0; i < N; i++) if (a[i] !== b[i]) return false; return true; };
const steep = function (h) { const s = []; for (let r = 1; r < SEGS; r += 3) for (let c = 1; c < SEGS; c += 3) { const i = r * ROW + c; s.push(Math.hypot(h[i + 1] - h[i - 1], h[i + ROW] - h[i - ROW]) / (2 * STEP)); } return s.sort(function (a, b) { return a - b; }); };

['SOFT', 'HILLY'].forEach(function (level) {
  const bad = [], mid = [], top = [];
  let edge = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const a = plate(); GH.fresh();
    const r = GH.set(level, seed * 7919), h = z(a);
    if (!r.ok || Math.abs(relief(h) - GH.LEVELS[level]) > 0.5) bad.push([seed, r, relief(h)]);
    for (let k = 0; k < ROW; k++) edge = Math.max(edge, Math.abs(h[k]), Math.abs(h[k * ROW]), Math.abs(h[N - 1 - k]));
    const s = steep(h); mid.push(s[s.length >> 1]); top.push(s[Math.floor(s.length * 0.99)]);
  }
  check(level + ': ' + GH.LEVELS[level] + ' m between the lowest and the highest point', !bad.length, bad);
  check(level + ': level with the land outside at the edge', edge === 0, edge);
  check(level + ': a playable slope (half of it under ' + (Math.max.apply(null, mid) * 100).toFixed(0) + '%, nearly all under ' + (Math.max.apply(null, top) * 100).toFixed(0) + '%)', Math.max.apply(null, top) < 0.42, top);
});

{
  const a = plate(function (x, y) { return 1.3 * Math.sin(x / 90) * Math.cos(y / 70); }), h0 = z(a);
  GH.fresh();
  GH.set('HILLY', 11); const h1 = z(a);
  GH.set('SOFT', 12); const h2 = z(a);
  check('other hills take the place of the ones before', Math.abs(relief(h2) - 9) < 0.5, relief(h2));
  GH.set('HILLY', 11);
  check('the same choice gives the same ground', same(z(a), h1));
  GH.set('NONE');
  check('"as it is" gives the ground back exactly', same(z(a), h0) && GH.state().level === 'NONE');
}
{
  const a = plate(); GH.fresh();
  const box = function (x, y, w, h) { return [{ x: x - w, z: y - h }, { x: x + w, z: y - h }, { x: x + w, z: y + h }, { x: x - w, z: y + h }]; };
  GH.set('HILLY', 5);
  // a hole built on the hills, a pond, and a hill made by hand
  for (let r = 0, i = 0; r < ROW; r++) for (let c = 0; c < ROW; c++, i++) {
    const x = c * STEP - 300, y = r * STEP - 300;
    if (Math.hypot(x - 120, y - 120) < 20) a[i * 3 + 2] += 3;
    if (Math.hypot(x + 150, y - 120) < 15) waterData[i] = 1;
  }
  courseHoles = globalThis.courseHoles = [{ greenData: { points: box(0, -150, 15, 15) }, fairways: [{ points: box(0, -40, 18, 80) }], teeBoxes: [{ points: box(0, 80, 5, 5) }], bunkers: [] }];
  const h1 = z(a), keep = GH.keep();
  GH.set('HILLY', 6); const h2 = z(a);
  let moved = 0, stay = 0, step = 0;
  for (let i = 0; i < N; i++) {
    const x = (i % ROW) * STEP - 300, y = Math.floor(i / ROW) * STEP - 300, d = Math.abs(h2[i] - h1[i]);
    if (Math.hypot(x - 120, y - 120) < 20 || Math.hypot(x + 150, y - 120) < 15 || (Math.abs(x) <= 18 && Math.abs(y + 40) <= 80) || (Math.abs(x) <= 15 && Math.abs(y + 150) <= 15)) stay = Math.max(stay, d);
    else moved = Math.max(moved, d);
    if (i % ROW && i >= ROW) step = Math.max(step, Math.abs((h2[i] - h1[i]) - (h2[i - 1] - h1[i - 1])));
  }
  check('a built hole, water and ground shaped by hand stay, the rest changes', stay === 0 && moved > 4, [stay, moved]);
  check('no step in the ground round them', step < 1.6, step);
  GH.set('NONE'); GH.set('HILLY', 6);
  check('there and back is the same ground, with a built hole too', (function () { const h = z(a); let m = 0; for (let i = 0; i < N; i++) m = Math.max(m, Math.abs(h[i] - h2[i])); return m < 1e-3; })());
  for (let i = 0; i < N; i++) a[i * 3 + 2] = h1[i];
  GH.restore(keep);
  check('the builder\'s undo brings the choice back with the ground', GH.state().level === 'HILLY' && GH.state().seed === 5);
}
{
  const a = plate(function (x, y) { return Math.hypot(x, y) < 60 ? 4 : 0; }), h0 = z(a);
  GH.reset();
  const r = GH.set('SOFT', 3), h = z(a);
  check('a loaded course: only its plain ground gets hills', r.ok && h[at(0, 0)] === h0[at(0, 0)] && h[at(50, 0)] === 4 && relief(h) > 6, relief(h));
  const ab = plate(); GH.fresh();
  globalThis.buildingBlocks = [{ active: true, radius: 2.5, mesh: { parent: {}, position: { x: 100, y: 2, z: 100 } } }, { active: false, radius: 2.5, mesh: { parent: null, position: { x: -100, y: 2, z: 100 } } }];
  GH.set('HILLY', 7919);
  check('the ground under a building block stays, under one that is gone it does not', z(ab)[at(100, 100)] === 0 && z(ab)[at(-100, 100)] !== 0, [z(ab)[at(100, 100)], z(ab)[at(-100, 100)]]);
  globalThis.buildingBlocks = [];
  plate(function (x, y) { return 11 * Math.sin(x / 40) * Math.cos(y / 40); }); GH.fresh();
  check('ground that is hillier already is left alone', GH.set('HILLY', 3).why === 'hilly');
  plate(); GH.fresh(); waterData.fill(1);
  check('no free ground, no hills', GH.set('SOFT', 3).why === 'room');
  let seen = 0;
  plate(); GH.fresh();
  GH.set('SOFT', null, { misfits: function (hAt) { seen++; return typeof hAt(10, 10) === 'number' && seen < 4 ? 1 : 0; } });
  check('without a seed it tries until the planned holes keep their spots', seen === 4, seen);
}
if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('All ground checks passed');
