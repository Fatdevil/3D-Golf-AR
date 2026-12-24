/*
 * Klosskrossen's levels (brick-levels.js) with the falling bricks (brick-sim.js): every scene can be built and stands by itself, a diamond stands the ball but not
 * the fall, the stars, the same shots giving the same result whatever the screen's speed, and each level cleared by the robot (tools/brick-levels-robot.js).
 * Run: node tests/test_brick_levels.js
 */
const B = require('../tools/brick-levels-robot.js');
const C = require('../brick-core.js'), L = require('../brick-levels.js'), Sim = require('../brick-sim.js');
let failed = 0;
function check(name, ok, detail) { console.log((ok ? 'PASS  ' : '❌ FAIL  ') + name + (ok || detail === undefined ? '' : '  ' + JSON.stringify(detail))); if (!ok) failed++; }
const scenes = L.LEVELS.map(l => { const m = l.build(); return { level: l, m: m, s: C.structure(m) }; });
const all = (s) => new Array(s.n).fill(true);
// a straight ball at a point of the scene, from 8 m in front of it
function straight(s, standing, t, speed, seed, reach) {
  const f = C.flight(s, standing, speed, C.random(seed), reach);
  let p = { x: t.x, y: t.y, z: t.z - 8 }, v = { x: 0, y: 0, z: speed };
  for (let i = 0; i < 1500 && Math.abs(p.z - t.z) < 40; i++) { const q = { x: p.x + v.x * 0.005, y: p.y, z: p.z + v.z * 0.005 }, h = f.step(p, q, v); if (h) { p = h.pos; v = h.vel; } else p = q; }
  return f.hits;
}

console.log('\n1. Banorna');
check('sex banor, var och en går att bygga och står av sig själv', scenes.length === 6 && scenes.every(q => C.falling(q.s, all(q.s)).length === 0));
check('varje bana har ett mål och en guldpokal', scenes.every(q => q.m.bricks.filter(b => b.keep).length === 1 && (q.level.smash ? q.level.smash.n < q.m.bricks.filter(b => q.m.groups[b.group].id === q.level.smash.id).length : q.m.bricks.some(b => b.gem))));
check('par är färre än antalet bollar, och fler längre bort', scenes.every(q => C.LEVEL_KEYS.map(k => L.rules(q.level, k)).every((r, i, a) => r.par < r.balls && (!i || r.balls >= a[i - 1].balls && r.par >= a[i - 1].par))));

const sky = scenes[5];
check('Skyline: en skyskrapa på drygt 50 m, med egna avstånd för fulla slag', sky.level.key === 'b6' && Math.abs(sky.s.groups[0].top - 52) < 3 && L.along(sky.level, 'full') === 180 && L.along(scenes[0].level, 'full') === C.LEVELS.full && L.along(null, 'near') === C.LEVELS.near);
const paved = sky.s.model.paved, cross = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.z < b.z + b.d && b.z < a.z + a.d;
const onRoad = new Set(sky.s.model.bricks.filter(b => paved.roads.some(r => cross(b, r))).map(b => sky.s.model.groups[b.group].id));
check('Skyline: staden står på sin mark, och bara taxibilarna på gatorna', onRoad.size === 1 && onRoad.has('car') &&
      sky.s.model.bricks.every(b => b.x >= paved.x && b.z >= paved.z && b.x + b.w <= paved.x + paved.w && b.z + b.d <= paved.z + paved.d), [...onRoad]);
check('varje hus i en scen räknas för sig', sky.s.units.length === sky.s.groups.length && sky.s.units.reduce((a, u) => a + u.bricks.length, 0) === sky.s.n);
{
  // hole after hole anywhere in a scene: looking only at what a hole can have changed finds the same bricks as looking at it all
  const same = scenes.every((q, k) => { const dice = C.random(k + 1); return [1, 2, 3, 4, 5, 6].every(() => {
    const u = all(q.s);
    return [1, 2, 3, 4].every(() => {
      const tops = q.s.units.map(() => 0), c = q.s.boxes[Math.floor(dice() * q.s.n)], r = 0.6 + 2 * dice();
      q.s.boxes.forEach((b, i) => { if (u[i] && Math.hypot(b.cx - c.cx, b.cy - c.cy, b.cz - c.cz) < r) { u[i] = false; tops[q.s.unit[i]] = Math.max(tops[q.s.unit[i]], q.m.bricks[i].y + q.m.bricks[i].h); } });
      const part = C.falling(q.s, u, tops), whole = C.falling(q.s, u), ids = (l) => l.map(x => x.i).sort((a, b) => a - b).join();
      part.forEach(x => { u[x.i] = false; });
      return ids(part) === ids(whole);
    });
  }); });
  check('den snabba raskollen hittar samma klossar som den fulla', same);
}

console.log('\n2. Målet och stjärnorna');
const v = scenes[0], up = all(v.s), gem = v.m.bricks.findIndex(b => b.gem), cup = v.m.bricks.findIndex(b => b.keep), rules = L.rules(v.level, 'near');
const st = (g, c) => { const u = up.slice(); u[gem] = !g; u[cup] = c; return L.status(v.level, v.s, u); };
check('tre stjärnor: målet, inom par, och pokalen står', L.result(rules, st(true, true), rules.par).stars === 3 && L.result(rules, st(true, true), rules.par + 1).stars === 2 && L.result(rules, st(true, false), rules.par + 1).stars === 1);
check('utan målet: inga stjärnor, även om pokalen står', L.result(rules, st(false, true), 1).stars === 0);
check('banan är slut när målet är nått eller bollarna är slut', L.over(rules, st(true, true), 1) && L.over(rules, st(false, true), rules.balls) && !L.over(rules, st(false, true), rules.balls - 1));
check('siktet är lågt på byggnaden (på skyskrapan strax över stenfoten), inte på diamanten', scenes.every(q => { const t = L.target(q.level, q.s, all(q.s)); return t.y < 2.7 + q.s.groups[t.group].aim && q.s.groups[t.group].id !== 'cup'; }));

(async function () {
  const R = await B.rapier();
  console.log('\n3. Diamanten tål bollen men inte raset');
  const box = v.s.boxes[gem], direct = straight(v.s, up, { x: box.cx, y: box.cy, z: box.cz }, 60, 3);
  check('en boll rakt på diamanten studsar, och varken den eller det som bär den lossnar', direct.length > 0 && direct[0].i === gem && direct.every(h => h.loose.every(q => !v.m.bricks[q.i].hard)), direct.map(h => h.i));
  const one = Sim.create(R, v.s, {});
  one.shoot(direct); one.finish();
  check('huset står, och diamanten ligger kvar på taket', one.standing()[gem] && !one.gone(gem));
  let o = null, shots = 0;
  while (!one.gone(gem) && shots < 12) { one.seed(shots); const t = L.target(v.level, v.s, one.standing()); one.shoot(straight(v.s, one.standing(), t, 45, 20 + shots, rules.reach)); o = one.finish(); shots++; }
  const done = L.status(v.level, v.s, one.standing());
  check('när huset rasar krossas den, en gång, långt under sin plats', one.gone(gem) && o.crushed.length === 1 && o.crushed[0].at.y < box.cy * 0.7 && done.done, { shots: shots, crushed: o && o.crushed });
  one.rebuild();
  check('uppbyggt igen: diamanten är tillbaka', one.standing().every(Boolean) && !one.gone(gem) && one.done());
  one.free();

  console.log('\n4. Samma slag ger samma ras');
  const w = scenes[4], reach = L.rules(w.level, 'middle').reach;
  const run = (hz, quick) => {
    const sim = Sim.create(R, w.s, {}), out = [];
    for (let k = 0; k < 2; k++) {
      sim.seed(C.hash('x', k));
      sim.shoot(straight(w.s, sim.standing(), L.target(w.level, w.s, sim.standing()), 50, k, reach));
      if (quick) sim.finish(); else for (let i = 0; i < 12 * hz && !sim.done(); i++) sim.step(1 / hz);
      out.push(sim.done(), sim.standing().map(Number).join(''));
    }
    sim.free();
    return out.join();
  };
  const base = run(60);
  check('på en skärm med 24, 60 och 144 bilder i sekunden, och när resten räknas ut på en gång', /0/.test(base) && !/false/.test(base) && [run(144), run(24), run(60, true)].every(x => x === base));

  {
    // Skyline is made for several good hits: a hard ball straight into the tower takes it at once now and then, not as a rule
    let once = 0; for (let k = 0; k < 6; k++) { const sim = Sim.create(R, sky.s, {}), g = sky.s.groups[0], x = g.cx + (k - 2.5) * 0.9; sim.seed(k); sim.shoot(straight(sky.s, sim.standing(), { x: x, y: 8 + 2 * k, z: g.cz }, 60, k, L.rules(sky.level, 'middle').reach)); sim.finish(); if (L.status(sky.level, sky.s, sim.standing()).done) once++; sim.free(); }
    check('Skyline: ett enda hårt slag fäller för det mesta inte skyskrapan', once <= 1, once);
  }

  console.log('\n5. Roboten');
  // a good golfer clears every level from near and from middle in one of two rounds
  const got = L.LEVELS.map(l => { let n = 0, s = 0; for (let k = 0; k < 2; k++) { const r = B.play(R, l, k % 2 ? 'middle' : 'near', 'good', 100 + k); n += r.goal ? 1 : 0; s += r.stars; } return { key: l.key, cleared: n, stars: s }; });
  check('en bra golfare klarar varje bana', got.every(g => g.cleared >= 1), got);
  check('ett barn klarar den första banan från nära håll', [1, 2, 3, 4].some(k => B.play(R, L.LEVELS[0], 'near', 'kid', k).goal));
  console.log(failed ? '\n' + failed + ' failed' : '\nAll passed');
  process.exit(failed ? 1 : 0);
})();
