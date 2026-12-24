// ================================================================
//  The robot that plays Klosskrossen's levels (brick-levels.js), again and again, with the game's own ball flight (physics.js), rules (brick-core.js) and
//  falling bricks (brick-sim.js): how often is each level cleared, with how many stars, and can a child do it as well as a hard hitter?
//
//  node tools/brick-levels-robot.js [--level b1] [--from near,middle] [--rounds 12]
//
//  Its players: kid (soft and scattered), club (an ordinary golfer), good (a low handicap), all three with a high ball down on the
//  front of the next building, and hammer, who hits every ball as hard as it can, low and straight at the same place. On a level for full shots also driver:
//  as hard, on a drive's usual way through the air. Run it after every change of a scene, balls or par; tests/test_brick_levels.js keeps a small part of it.
// ================================================================
const path = require('path'), url = require('url');
global.window = global.window || { performance: performance,   // (Rapier asks a window for its clock, and stops without one)
  GREEN_STIMP: 10, matchSettings: { greenFirmness: 'NORMAL' } };
require('../physics.js');
const C = require('../brick-core.js'), L = require('../brick-levels.js'), Sim = require('../brick-sim.js');
const G = global.window.GolfPhysics;

async function rapier() {
  const w = console.warn; console.warn = function () {};
  const R = await import(url.pathToFileURL(path.join(__dirname, '..', 'vendor', 'rapier', 'rapier3d-compat-0.19.3.mjs')).href);
  await R.init(); console.warn = w;
  return R;
}
function fly(cfg, wall) {
  const log = console.log; console.log = function () {};
  try {
    return G.simulateFlight(Object.assign({ startPos: [0, 0, 0.03], spinAxisDeg: 0, isLiveData: true }, cfg),
      { getTerrainAt: function () { return { z: 0, normal: [0, 0, 1], type: 'FAIRWAY' }; }, checkCollisionCallback: function () { return null; }, checkWallCollision: wall || null, wind: [0, 0, 0], temperatureC: 15 });
  } finally { console.log = log; }
}
// the ball's height when it has come so far down the range (Infinity: still going up there is no matter; -1: it came down before)
function heightAt(cfg, d) { const p = fly(cfg).path; for (let i = 1; i < p.length; i++) if (Math.hypot(p[i].x, p[i].y) >= d) return p[i].z; return -1; }
// the speed (mph) at which a ball of this launch comes DOWN through height h at distance d
const solved = new Map();
function solve(d, h, launch, spin) {
  const key = [d.toFixed(1), h.toFixed(1), launch, spin].join();
  if (solved.has(key)) return solved.get(key);
  let lo = 15, hi = 175;
  for (let k = 0; k < 12; k++) { const m = (lo + hi) / 2; if (heightAt({ ballSpeedMph: m, launchAngleDeg: launch, totalSpinRpm: spin, azimDeg: 0 }, d) < h) lo = m; else hi = m; }
  solved.set(key, hi);
  return hi;
}
// the launch (degrees) at which a hard low ball flies straight at a point
function straightAt(d, h, mph) {
  let lo = 0.5, hi = 14;
  for (let k = 0; k < 8; k++) { const m = (lo + hi) / 2; if (heightAt({ ballSpeedMph: mph, launchAngleDeg: m, totalSpinRpm: 3000, azimDeg: 0 }, d) < h) lo = m; else hi = m; }
  return hi;
}
const PLAYERS = {
  kid: { side: 4, long: 0.09, top: 62, high: true }, club: { side: 2.6, long: 0.06, top: 150, high: true }, good: { side: 1.4, long: 0.035, top: 165, high: true },
  hammer: { side: 2.6, long: 0.06, top: 150, high: false },
  driver: { side: 2.6, long: 0.06, top: 150, high: false, launch: 9 }   // an ordinary full drive, into the middle of a skyscraper (a level with distances of its own)
};
function gauss(r) { return Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r()); }

// one round of a level from a distance: { stars, shots, goal, cup }
function play(R, level, from, who, seed) {
  const along = L.along(level, from), rules = L.rules(level, from);
  const m = level.build(), s = C.structure(m), sim = Sim.create(R, s, {}), dice = C.random(seed), P = PLAYERS[who], rot = m.yaw, co = Math.cos(rot), si = Math.sin(rot);
  const local = function (x, f, z) { const dz = f - along; return { x: x * co - dz * si, y: z, z: x * si + dz * co }; };   // the range (across, forward, up) to the scene's metres
  let shots = 0, st = L.status(level, s, sim.standing());
  while (!L.over(rules, st, shots)) {
    const t = L.target(level, s, sim.standing()), tx = t.x * co + t.z * si, tf = along - t.x * si + t.z * co, d = Math.hypot(tx, tf);
    // a high ball down on it (a lower one at a car); the hammer: all it has, low into what it stands on
    const spin = 5500, launch = P.launch ? P.launch : P.high ? (level.smash ? 18 : d > 90 ? 22 : 30) : straightAt(d, Math.min(t.y, 2), P.top), want = P.high ? solve(d, t.y, launch, spin) : P.top;
    const cfg = { ballSpeedMph: Math.min(P.top, want) * (1 + P.long * 0.6 * gauss(dice)), launchAngleDeg: launch * (1 + 0.05 * gauss(dice)), totalSpinRpm: P.high ? spin : 3000, azimDeg: Math.atan2(tx, tf) * 180 / Math.PI + P.side * gauss(dice) };
    sim.seed(C.hash(level.key + seed, shots));
    const f = C.flight(s, sim.standing(), cfg.ballSpeedMph * 0.44704, C.random(C.hash(level.key + seed + 'ball', shots)), rules.reach);
    fly(cfg, function (p0, p1, v) {
      const r = f.step(local(p0[0], p0[1], p0[2]), local(p1[0], p1[1], p1[2]), { x: v[0] * co - v[1] * si, y: v[2], z: v[0] * si + v[1] * co });
      if (!r) return null;
      return { pos: [r.pos.x * co + r.pos.z * si, along - r.pos.x * si + r.pos.z * co, r.pos.y], vel: [r.vel.x * co + r.vel.z * si, -r.vel.x * si + r.vel.z * co, r.vel.y], spin: [0, 0, 0] };
    });
    if (f.hits.length) { sim.shoot(f.hits); sim.finish(); }
    shots++;
    st = L.status(level, s, sim.standing());
  }
  sim.free();
  return Object.assign({ shots: shots, broken: st.taken + st.smashed }, L.result(rules, st, shots));
}
function sum(list) {
  const n = list.length, avg = function (k) { return list.reduce(function (a, r) { return a + Number(r[k]); }, 0) / n; };
  return { goal: avg('goal'), par: avg('par'), cup: avg('cup'), stars: avg('stars'), shots: avg('shots') };
}
module.exports = { rapier: rapier, play: play, sum: sum, PLAYERS: PLAYERS, solve: solve, fly: fly };

if (require.main === module) (async function () {
  const arg = function (k, d) { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1]; };
  const R = await rapier(), rounds = Number(arg('rounds', 12)), pct = function (v) { return (Math.round(v * 100) + ' %').padStart(5); };
  for (const level of L.LEVELS.filter(function (l) { return !arg('level') || l.key === arg('level'); })) for (const from of arg('from', C.LEVEL_KEYS.join()).split(',')) {
    for (const who of Object.keys(PLAYERS)) {
      if (who === 'kid' && L.along(level, from) > 60) continue;   // (further than a child's ball goes)
      if (PLAYERS[who].launch && !level.at) continue;
      const o = []; for (let k = 0; k < rounds; k++) o.push(play(R, level, from, who, C.hash(who, k)));
      const q = sum(o);
      console.log([level.key, from.padEnd(6), who.padEnd(6), 'cleared' + pct(q.goal), 'par' + pct(q.par), 'cup' + pct(q.cup), 'stars ' + q.stars.toFixed(1), 'shots ' + q.shots.toFixed(1)].join('  '));
    }
  }
})();
