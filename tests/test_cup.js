/**
 * Hålet (physics.js only, no browser): bollar som kommer flygande eller studsande, och rullande puttar i lutning.
 * 1. En studsande boll kan gå i hål, och ingen boll faller genom marken.
 * 2. En direktträff avgörs av var bollen slår ner, inte av hur tidsstegen råkar ligga.
 * 3. En snabb låg boll går över hålet, och en studs mot kanten går inte i av sig själv.
 * 4. En putt fångas av farten och linjen (1,63 - 0,7 * avstånd / radie) i alla lutningar: i utförslut gick förut varje putt i.
 * Run: node tests/test_cup.js
 */
global.window = { GREEN_STIMP: 10, matchSettings: { greenFirmness: 'NORMAL' } };
require('../physics.js');
const G = global.window.GolfPhysics, MPH = 0.44704, CUP = 0.054;
let failed = 0;
function check(name, ok, detail) { console.log((ok ? '  ✅ ' : '  ❌ ') + name + (detail ? '  ' + detail : '')); if (!ok) failed++; }
function sim(input, env) {
  const log = console.log; console.log = function () {};
  try { return G.simulateFlight(Object.assign({ spinAxisDeg: 0, azimDeg: 0, startPos: [0, 0, 0.022], isTeeShot: true }, input), env); } finally { console.log = log; }
}
function green(slope, cup) {
  const L = Math.hypot(slope, 1), N = [0, -slope / L, 1 / L];
  const env = { getTerrainAt: (x, y) => ({ z: slope * y, normal: N, type: 'GREEN' }), checkCollisionCallback: () => null, wind: [0, 0, 0], temperatureC: 15 };
  if (cup) env.cupPositionLocal = [cup[0], cup[1], slope * cup[1]];
  return env;
}
const SHOTS = { '7-järn': [123, 16.1, 7124], PW: [104, 23.7, 9316], 'SW 80 mph': [80, 28, 9000], 'pitch 45 mph': [45, 30, 6000], 'chip 25 mph': [25, 28, 3500] };
const input = s => ({ ballSpeedMph: s[0], launchAngleDeg: s[1], totalSpinRpm: s[2] });
const deepest = (r, slope) => Math.min.apply(null, r.path.map(q => q.z - slope * q.y));
const done = r => { const p = r.path[r.path.length - 1].phase; return p === 'stopped' || p === 'holed'; };

console.log('1. Studsande boll: koppen där den tar mark andra gången');
for (const k in SHOTS) {
  const free = sim(input(SHOTS[k]), green(0)), first = free.path.findIndex(q => q.phase === 'bounce');
  let i = first + 1; while (free.path[i].phase === 'bounce') i++;
  const r = sim(input(SHOTS[k]), green(0, [0, free.path[i].y]));
  check(k + ' studsar i', !!r.metrics.holed && deepest(r, 0) > -0.11, '(djupast ' + deepest(r, 0).toFixed(3) + ' m)');
}
{
  let n = 0, through = 0, open = 0, holed = 0;
  for (const slope of [-0.04, 0, 0.04]) for (const k in SHOTS) {
    const free = sim(input(SHOTS[k]), green(slope)), c = free.metrics.carryMeters, end = free.path[free.path.length - 1].y;
    for (let j = 0; j < 40; j++) {   // the cup anywhere from just before the pitch mark to where the ball stops
      const lo = Math.min(c, end) - 0.1, hi = Math.min(Math.max(c, end), c + 1.5) + 0.1;
      const r = sim(input(SHOTS[k]), green(slope, [0.01, lo + (hi - lo) * j / 39]));
      n++; if (deepest(r, slope) < -0.12) through++; if (/flight|bounce/.test(r.path[r.path.length - 1].phase)) open++; if (r.metrics.holed) holed++;
    }
  }
  check('ingen av ' + n + ' bollar faller genom marken eller blir kvar i luften', through === 0 && open === 0 && holed > 20, '(' + through + ' genom, ' + open + ' i luften, ' + holed + ' i hål)');
}

console.log('\n2. Direktträff: samma träffpunkt ger samma svar i alla lägen av tidsstegen');
for (const k of ['7-järn', 'PW', 'SW 80 mph']) {
  let mid = 0, wide = 0, n = 0, carryOk = true;
  for (let j = 0; j < 25; j++) {
    const s = SHOTS[k].slice(); s[0] += j * 0.013;   // moves the ticks against the ground, the shot is the same
    const c = sim(input(s), green(0)).metrics.carryMeters;
    const hit = sim(input(s), green(0, [0, c + 0.015]));   // the ball comes down over the middle of the cup
    n++; if (hit.metrics.holed) mid++;
    if (Math.abs(hit.metrics.carryMeters - c) > 0.1 || !(hit.metrics.flightTime > 1)) carryOk = false;
    if (sim(input(s), green(0, [0, c - 0.08])).metrics.holed) wide++;   // comes down 8 cm past the middle
  }
  check(k + ': mitt i koppen går alltid i', mid === n, '(' + mid + '/' + n + ')');
  check(k + ': 8 cm för långt går aldrig direkt i', wide === 0, '(' + wide + '/' + n + ')');
  check(k + ': slaget i hål har carry och flygtid', carryOk);
}

console.log('\n3. Kanten och snabba låga bollar');
{
  // a low bullet just after its first bounce, over the cup
  const s = [90, 8, 4000], free = sim(input(s), green(0)), c = free.metrics.carryMeters;
  let holed = 0;
  for (let j = 0; j < 40; j++) if (sim(input(s), green(0, [0, c + 6 + j * 0.13])).metrics.holed) holed++;
  check('en rullande / studsande boll i över 10 m/s går över hålet', holed === 0, '(' + holed + '/40)');
  let fast = 0, n = 0;
  for (const off of [0.045, 0.05, 0.053]) for (const k in SHOTS) { // the ball comes down on the far edge
    const cc = sim(input(SHOTS[k]), green(0)).metrics.carryMeters, r = sim(input(SHOTS[k]), green(0, [0, cc - off]));
    n++; if (!r.metrics.holed && r.metrics.bounceCount > 0 && done(r)) fast++;
  }
  check('ett nedslag på bortre kanten studsar vidare', fast === n, '(' + fast + '/' + n + ')');
}

console.log('\n4. Puttar i lutning: fart och linje avgör');
for (const slope of [-0.05, -0.03, 0, 0.03, 0.05]) {
  let wrong = 0, n = 0, holed = 0;
  for (let v = 0.8; v < 5; v += 0.3) for (const off of [0, 0.02, 0.04, -0.05]) {
    const putt = { ballSpeedMph: v / MPH, launchAngleDeg: 1.5, totalSpinRpm: 300 };
    const at = sim(putt, green(slope)).path.find(p => Math.hypot(p.x - off, p.y - 3) < CUP);
    if (!at) continue;
    const speed = Math.hypot(at.vx, at.vy), limit = 1.63 - 0.7 * Math.abs(off) / CUP;
    if (Math.abs(speed - limit) < 0.05) continue;
    const r = sim(putt, green(slope, [off, 3]));
    n++; if (r.metrics.holed) holed++;
    if (!!r.metrics.holed !== speed < limit) wrong++;
  }
  check(slope * 100 + ' %: går i om farten är under gränsen, annars inte', wrong === 0 && holed > 0 && holed < n, '(' + holed + ' av ' + n + ' i, ' + wrong + ' fel)');
}

console.log(failed ? '\nOVERALL:  ❌ REGRESSION (' + failed + ' failed)' : '\nOVERALL:  ✅ ALL PASS');
process.exit(failed ? 1 : 0);
