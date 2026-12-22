/**
 * Kronan saktar ner bollen för alla träd, inte bara typen 'TREE': ett eget trädobjekt (t.ex. OAK_2) som svarar part 'CANOPY'
 * ska fånga bollen precis som det inbyggda trädet. Utan krona (null) flyger bollen igenom.
 * Run: node tests/test_canopy_custom.js
 */
global.window = { GREEN_STIMP: 10, matchSettings: {} };
require('../physics.js');
const G = global.window.GolfPhysics;
const SE = require('./load_swing_engine.js')();
let failed = 0;
function check(name, ok, detail) { console.log((ok ? '  ✅ ' : '  ❌ ') + name + (detail ? '  ' + detail : '')); if (!ok) failed++; }

function carry(canopyType, groundZ) {
  const z0 = groundZ || 0;
  Math.random = function () { return 0; };   // the canopy always catches when the ball is inside it
  const d = SE.mapCircleToPhysics(1, 0, 'PW', 0);
  const env = {
    getTerrainAt: () => ({ z: z0, normal: [0, 0, 1], type: 'FAIRWAY' }),
    checkCollisionCallback: (x, y, z) => (canopyType && Math.hypot(x, y) > 30 && Math.hypot(x, y) < 60 && z - z0 > 0.1 && z - z0 < 15 ? { type: canopyType, height: 15, part: 'CANOPY' } : null),
    wind: [0, 0, 0], temperatureC: 15
  };
  const log = console.log; console.log = function () {};
  try {
    const r = G.simulateFlight(Object.assign({}, d, { startPos: [0, 0, z0], isLiveData: false, isTeeShot: true }), env);
    return r.metrics.carryMeters;
  } finally { console.log = log; }
}
const free = carry(null), tree = carry('TREE'), custom = carry('OAK_2');
check('no canopy: the ball flies on past the trees', free > 100, free.toFixed(1) + ' m');
check('built-in TREE canopy catches the ball', tree < free - 20, tree.toFixed(1) + ' m');
check('custom asset (OAK_2) canopy catches the ball the same way', custom < free - 20 && Math.abs(custom - tree) < 1, custom.toFixed(1) + ' m');
// the crown's height is counted from the ground it stands on (as propHitAt answers), so the course's elevation changes nothing
[10, 30, -10].forEach(function (z0) {
  const c = carry('OAK_2', z0);
  check('ground at ' + z0 + ' m: the canopy catches the ball as on ground at 0 m', Math.abs(c - custom) < 1, c.toFixed(1) + ' m');
});
// a crown that hangs down to the ground is no ground: the ball lands on the green under it as on the open green
{
  const land = function (hit) {
    const env = { getTerrainAt: () => ({ z: 0, normal: [0, 0, 1], type: 'GREEN' }), checkCollisionCallback: (x, y, z) => (y > 100 && z <= 0.01 ? hit : null), wind: [0, 0, 0], temperatureC: 15 };
    const log = console.log; console.log = function () {};
    try {
      const r = G.simulateFlight({ ballSpeedMph: 104, launchAngleDeg: 23.7, totalSpinRpm: 9316, spinAxisDeg: 0, azimDeg: 0, startPos: [0, 0, 0.022], isTeeShot: true }, env);
      return { roll: r.metrics.totalMeters - r.metrics.carryMeters, type: r.metrics.finalTerrainType };
    } finally { console.log = log; }
  };
  const open = land(null), under = land({ type: 'hybrid_oak', height: 10, part: 'CANOPY' }), sand = land({ type: 'SAND' });
  check('landing under a low crown on the green: the green decides', under.type === 'GREEN' && Math.abs(under.roll - open.roll) < 0.01, under.roll.toFixed(2) + ' m, open green ' + open.roll.toFixed(2) + ' m');
  check('a ground type from the callback still counts', sand.type === 'SAND', sand.type);
}
if (failed) { console.log('\n' + failed + ' check(s) failed'); process.exit(1); }
console.log('\nAll canopy checks passed');
