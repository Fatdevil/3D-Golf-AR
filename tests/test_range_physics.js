/**
 * Kartrangen (range.html) skjuter med samma fysik som spelet: bollen rullar på greenen den landar på, och på fairway utanför den.
 * Sidans egna funktioner körs (utan karta och DOM), så testet följer range.html.
 * Run: node tests/test_range_physics.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const html = fs.readFileSync(path.join(__dirname, '..', 'range.html'), 'utf8');
let failed = 0;
function check(name, ok, detail) { console.log((ok ? '  ✅ ' : '  ❌ ') + name + (detail ? '  ' + detail : '')); if (!ok) failed++; }
// one top-level function of the page: from its first line to the closing brace in the first column
function fn(name) {
  const m = html.match(new RegExp('^function ' + name + '\\([\\s\\S]*?^}', 'm'));
  if (!m) throw new Error('range.html saknar ' + name);
  return m[0];
}
global.window = { GREEN_STIMP: 10, matchSettings: {} };
require('../physics.js');
const G = global.window.GolfPhysics;

// shoot from the page; dist: the target (and the middle of its green) in metres, style: the page's target size
function shoot(shot, dist, style) {
  let result = null;
  const values = { 'target-dist': String(dist), 'target-lat': '0', 'target-style': style };
  const ctx = {
    window: { GolfPhysics: G }, console: { log: function () {} }, Math: Math, parseFloat: parseFloat,
    document: { getElementById: id => ({ value: values[id] }) },
    TEE_POS: { lat: 57.7, lng: 11.97 }, RANGE_HEADING: 40, targetPin: {}, activeClubId: 'x', myBag: { x: [] },
    saveBag: function () {}, fire3DTracer: function (r) { result = r; }
  };
  vm.createContext(ctx);
  vm.runInContext(['projectOffset', 'haversineDistance', 'getTerrainAtRange', 'executePhysicsShot'].map(fn).join('\n'), ctx);
  ctx.targetPin.position = ctx.projectOffset(ctx.TEE_POS, dist, ctx.RANGE_HEADING);
  const log = console.log; console.log = function () {};   // the physics logs every shot
  try { ctx.executePhysicsShot(Object.assign({}, shot)); } finally { console.log = log; }
  return result;
}
// the same shot on plain ground of one type, without a cup
function flat(shot, type) {
  const log = console.log; console.log = function () {};
  try { return G.simulateFlight(Object.assign({}, shot), { getTerrainAt: () => ({ z: 0, normal: [0, 0, 1], type: type }) }); } finally { console.log = log; }
}
const roll = r => r.metrics.totalMeters - r.metrics.carryMeters;
const chip = { ballSpeedMph: 25, launchAngleDeg: 28, totalSpinRpm: 3500, spinAxisDeg: 0, azimDeg: 0 };
const carry = flat(chip, 'GREEN').metrics.carryMeters, green = roll(flat(chip, 'GREEN')), fairway = roll(flat(chip, 'FAIRWAY'));

// the whole roll inside the large green (6 m), the cup just off the line of the roll's end: the ball stops before the middle
const on = shoot(chip, Math.round(carry + 5.6), 'large');
check('en chip på greenen rullar som på green', Math.abs(roll(on) - green) < 0.05, '(' + roll(on).toFixed(2) + ' m; green ' + green.toFixed(2) + ', fairway ' + fairway.toFixed(2) + ')');
check('och ligger på GREEN', on.metrics.finalTerrainType === 'GREEN' && on.metrics.restTerrainType === 'GREEN', on.metrics.finalTerrainType + ' / ' + on.metrics.restTerrainType);
const off = shoot(chip, 100, 'large');
check('utanför greenen rullar den som på fairway', Math.abs(roll(off) - fairway) < 0.05 && off.metrics.finalTerrainType === 'FAIRWAY', '(' + roll(off).toFixed(2) + ' m)');
const hidden = shoot(chip, Math.round(carry + 5.6), 'hidden');
check('utan mål är allt fairway', Math.abs(roll(hidden) - fairway) < 0.05, '(' + roll(hidden).toFixed(2) + ' m)');

console.log(failed ? '\nOVERALL:  ❌ REGRESSION (' + failed + ' failed)' : '\nOVERALL:  ✅ ALL PASS');
process.exit(failed ? 1 : 0);
