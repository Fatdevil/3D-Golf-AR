/**
 * The builder's own houses (builder-houses.js): what is kept with a course is checked, the shape the ball meets (walls, the three roofs),
 * a ball that comes down on a roof rolls off it, a house keeps its look when it is moved, and the page's wiring.
 * Run: node tests/test_builder_houses.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const read = function (f) { return fs.readFileSync(path.join(__dirname, '..', f), 'utf8'); };
let failed = 0;
function check(name, ok, detail) { console.log((ok ? '  ✅ ' : '  ❌ ') + name + (detail !== undefined ? '  ' + JSON.stringify(detail) : '')); if (!ok) failed++; }
const C = require('../builder-houses.js').core;
const near = function (a, b, e) { return Math.abs(a - b) <= (e || 0.011); };
const house = function (o) { return C.cleanOne(Object.assign({ k: 'HOUSE', x: 0, z: 0, r: 0, l: 12, w: 8, e: 5, t: 1, p: 3, s: 0.5 }, o), 300); };

// ---------- what is kept ----------
check('a house without settings gets its kind\'s', (function () { const h = C.cleanOne({ k: 'CLUB', x: 5, z: 6 }, 300), d = C.KINDS.CLUB.d; return h.l === d.l && h.t === d.t && h.c === d.c; })());
const wild = C.cleanOne({ k: 'SHED', x: 1e9, z: -1e9, r: -1, l: 9999, w: -4, e: 'x', t: 7, p: NaN, c: 'red;}<b>', o: 5, s: 9 }, 300);
check('values out of range are brought in, a colour is a colour', wild.x === 300 && wild.z === -300 && wild.r > 5 && wild.l === C.LIMITS.l[1] && wild.w === C.LIMITS.w[0] && wild.e === C.KINDS.SHED.d.e && wild.t === 1 && wild.c === C.KINDS.SHED.d.c && wild.s === 1, wild);
check('what is no house is left out, and at most ' + C.MAX + ' are kept', C.clean([null, 5, {}, { k: 'constructor', x: 0, z: 0 }, { k: 'SHED' }, { k: 'SHED', x: 1, z: 1 }], 300).length === 1 && C.clean('x').length === 0 &&
  C.clean(Array(200).fill({ k: 'SHED', x: 0, z: 0 }), 300).length === C.MAX);

// ---------- the shape ----------
const lv = C.levels(house(), function (x) { return x * 0.1; });
check('the floor lies at the highest ground, the foundation reaches the lowest', near(lv.floor, 0.6) && near(lv.low, -0.6), lv);
const hit = function (o, x, y, z) { return C.hit(house(o), 0, x, y, z); };
const w = hit({}, 5.8, 1, 0), v = hit({}, 0, 1, 3.8);
check('the nearest wall pushes the ball out', w.n.join() === '1,0,0' && near(w.safePos[0], 6.1) && v.n[1] === -1 && near(v.safePos[1], -4.1), [w, v]);
const t = hit({ r: Math.PI / 2 }, 0, 1, 5.8);
check('... also when it is turned', near(t.n[0], 0) && near(t.n[1], -1) && near(t.safePos[1], -6.1), t);
check('outside, over the ridge and over the slope: nothing', !hit({}, 6.1, 1, 0) && !hit({}, 0, 1, 4.1) && !hit({}, 0, 8.1, 0) && !hit({}, 0, 6.6, 2.1));
const g = hit({}, 0, 7.5, 0.5), end = hit({}, 5.9, 6.5, 0), hip = hit({ t: 2 }, 5, 5.6, 0), flat = hit({ t: 0 }, 5, 4.9, 0);
check('a gabled roof: its slope up and out, its end a wall', g.part === 'ROOF' && near(g.n[1], -0.6) && near(g.n[2], 0.8) && g.slide[1] === -1 && !end.slide && end.n[0] === 1, [g, end]);
check('a hipped roof slopes at its ends too; a flat one is level and leads to the nearest edge', near(hip.n[0], 0.6) && near(hip.n[2], 0.8) && hip.slide[0] === 1 && flat.n[2] === 1 && flat.slide[0] === 1, [hip, flat]);
const across = hit({ l: 8, w: 12 }, 0.5, 7.5, 0);
check('wider than long: the ridge runs along the longer side, as it is drawn', near(across.n[0], 0.6) && across.slide[0] === 1, across);
check('circles that cover it, for the hole generator', [{}, { l: 38, w: 14, r: 1 }, { l: 4, w: 20, r: 2 }].every(function (o) { const h = house(o), c = C.circles(h); return C.ring(h).every(function (p) { return c.some(function (q) { return Math.hypot(q.x - p.x, q.z - p.z) <= q.r + 0.01; }); }); }));

// ---------- the flight ----------
const win = { console: { log: function () {} }, Math: Math };
win.window = win;
vm.runInNewContext(read('physics.js'), win);
const html = read('arcade.html');
const shoot = function (h, input) {
  let roof = 0, wall = 0;
  const r = win.GolfPhysics.simulateFlight(Object.assign({ azimDeg: 0, spinAxisDeg: 0 }, input), { wind: [0, 0, 0], altitudeFeet: 0, temperatureC: 15, getTerrainAt: function () { return { z: 0, normal: [0, 0, 1], type: 'FAIRWAY' }; },
    checkCollisionCallback: function (x, y, z) { const o = h ? C.hit(h, 0, x, z, -y) : null; if (o) { if (o.part) roof++; else wall++; } return o; } });
  const p = r.path[r.path.length - 1], q = p.pos || p, at = Array.isArray(q) ? q : [q.x, q.y, q.z];
  return { at: at.slice(0, 3).map(function (n) { return +n.toFixed(2); }), roof: roof, wall: wall, t: +r.metrics.totalTime.toFixed(1) };
};
const WEDGE = { ballSpeedMph: 70, launchAngleDeg: 45, totalSpinRpm: 6000 }, LOW = { ballSpeedMph: 100, launchAngleDeg: 3, totalSpinRpm: 2500 };
const free = shoot(null, WEDGE);
[0, 1, 2].forEach(function (t) {
  // the ball comes down on the middle of the house, a little off its ridge: turned four ways
  const out = [0, 0.8, 1.6, 2.4].map(function (r) { return shoot(house({ t: t, r: r, x: 0.4, z: -(free.at[1] - 9), l: 20, w: 14 }), WEDGE); });
  check(['a flat', 'a gabled', 'a hipped'][t] + ' roof: a ball that lands on it comes off and stops on the ground beside the house', out.every(function (o, i) {
    return o.roof > 0 && o.at[2] < 0.2 && !C.hit(house({ t: t, r: [0, 0.8, 1.6, 2.4][i], x: 0.4, z: -(free.at[1] - 9), l: 20, w: 14 }), 0, o.at[0], 0.1, -o.at[1]); }), out);
});
const low = shoot(house({ z: -60, l: 40 }), LOW);
check('a low shot bounces back off the wall and stays on its side', low.wall > 0 && low.at[1] < 56, low);

// ---------- the look ----------
(function () {
  let THREE = null;
  try { THREE = require(path.join(__dirname, 'node_modules', 'three', 'build', 'three.min.js')); } catch (e) { console.log('  (three.js not installed here: the mesh checks are skipped)'); return; }
  const k = { THREE: THREE, ACTIVE_BIOME: 'GLOBAL' }; k.window = k;
  vm.runInNewContext(read('arcade-house-kit.js'), k);
  const draw = function (x, seed) { const s = new k.HouseKit.Sink(), h = house({ x: x }); k.HouseKit.addHouse(s, { ring: C.ring(h), base: -0.3, eaves: h.e, roof: 1, roofH: h.p, kind: 1, seed: seed, wallColor: new THREE.Color(h.c), roofColor: new THREE.Color(h.o) }, true); return s; };
  const a = draw(0, 0.5), b = draw(37.3, 0.5), d = draw(37.3), top = Math.max.apply(null, a.pos.filter(function (p, i) { return i % 3 === 1; }));
  check('a moved house keeps its look (a seed); without one its place decides, as before', JSON.stringify(a.col) === JSON.stringify(b.col) && JSON.stringify(a.col) !== JSON.stringify(d.col) && top >= 8, [a.count(), top]);
})();

// ---------- the page ----------
const save = read('arcade-save.js'), load = read('arcade-load.js');
check('arcade.html loads it after the kit\'s users can wait for it, and the flight asks it', /<script src="builder-houses\.js\?v=\d+"><\/script>/.test(html) && /window\.BuilderHouses\.hitAt\(threeX, threeZ, z\)/.test(html));
check('both saves keep the houses, every load sets them (also to none), clearing the course takes them', (save.match(/houses: window\.BuilderHouses \? window\.BuilderHouses\.toSave\(\) : undefined/g) || []).length === 2 &&
  /if \(window\.BuilderHouses\) window\.BuilderHouses\.load\(arr\.theme_data\);/.test(load) && /window\.BuilderHouses\.load\(null\)/.test(html));
check('they are in the undo steps', /houses: window\.BuilderHouses \? window\.BuilderHouses\.keep\(\)/.test(html) && /window\.BuilderHouses\.restore\(state\.houses\)/.test(html));
check('the free-hand blocks\' tool is gone, the blocks of an older course are still built', /if \(toolName === 'BLOCK'\) toolName = 'HOUSE'/.test(html) && !/ghostBlock/.test(html) && /createTargetAbsolute\(/.test(load));
console.log(failed ? '\n' + failed + ' FAILED' : '\nAll checks passed.');
process.exit(failed ? 1 : 0);
