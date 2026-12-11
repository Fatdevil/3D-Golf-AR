// The landing effects (arcade-landing-fx.js, 2026-12): where the ball comes down the ground answers (sand, grass, a splash ...).
// Scenery only: it reads the flight's path and never changes it.
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
let failed = 0;
function check(name, ok, detail) { if (!ok) failed++; console.log((ok ? '  ✅ ' : '  ❌ ') + name + (detail ? '  ' + detail : '')); }
const F = require(path.join(root, 'arcade-landing-fx.js'));
if (!global.window) global.window = { GREEN_STIMP: 10, matchSettings: {} };
require(path.join(root, 'physics.js'));
const GP = global.window.GolfPhysics;
const html = fs.readFileSync(path.join(root, 'arcade.html'), 'utf8');
const src = fs.readFileSync(path.join(root, 'arcade-landing-fx.js'), 'utf8');

// a path in physics order (x, y north, z up): flies, comes down at -15 m/s, bounces at 5 m/s, comes down at -5, rolls
function shot() {
  const p = [], dt = 0.005;
  let x = 0, y = 0, z = 0, vx = 0, vy = 30, vz = 15, phase = 'flight', bounces = 0;
  for (let i = 0; i < 4000; i++) {
    vz -= 9.81 * dt; x += vx * dt; y += vy * dt; z += vz * dt;
    if (z <= 0 && vz < 0) {
      z = 0;
      if (bounces === 0) { vz = 5; vy *= 0.6; phase = 'bounce'; bounces++; }
      else if (bounces === 1) { vz = 0; vy *= 0.5; phase = 'roll'; bounces++; }
      else vz = 0;
    }
    p.push({ x: x, y: y, z: z, vx: vx, vy: vy, vz: vz, phase: phase });
  }
  return p;
}

console.log('The touchdowns');
const P = shot(), flat = function () { return 0; };
const hits = F.findImpacts(P, 0, P.length - 1, flat);
check('the landing and the bounce, not the roll', hits.length === 2, JSON.stringify(hits.map(function (h) { return [h.k, +h.vz.toFixed(1)]; })));
check('the landing comes down hard, the bounce softer', hits.length === 2 && hits[0].vz < -12 && hits[1].vz > -6 && hits[1].vz < -3);
check('the ball direction is kept (north)', hits.length && hits[0].vy > 0 && hits[0].vx === 0);
const parts = F.findImpacts(P, 0, Math.floor(P.length / 3), flat).concat(F.findImpacts(P, Math.floor(P.length / 3) + 1, P.length - 1, flat));
check('the same touchdowns when the path is looked at in pieces', parts.length === 2 && parts[0].k === hits[0].k);
const inTree = F.findImpacts(P, 0, P.length - 1, function () { return -5; });
check('a hit well above the ground (a tree) is not a landing', inTree.length === 0);
const soft = F.findImpacts([{ x: 0, y: 0, z: 0.01, vx: 0, vy: 2, vz: -1 }, { x: 0, y: 0.01, z: 0, vx: 0, vy: 2, vz: 0 }], 0, 1, flat);
check('a soft touch (a chip running out) throws nothing', soft.length === 0);
check('an empty path is fine', F.findImpacts([], 0, 10, flat).length === 0 && F.findImpacts(null, 0, 10, flat).length === 0);
const before = JSON.stringify(P); F.findImpacts(P, 0, P.length - 1, flat);
check('the path is not changed', JSON.stringify(P) === before);

console.log('What the ground throws');
check('a bunker: sand', F.kindFor('SAND', 'GLOBAL', false) === 'sand');
check('waste: grit', F.kindFor('WASTE', 'GLOBAL', false) === 'grit');
check('fairway, tee, foregreen: turf; the green: a few flecks', F.kindFor('FAIRWAY') === 'turf' && F.kindFor('TEE') === 'turf' && F.kindFor('FOREGREEN') === 'turf' && F.kindFor('GREEN') === 'green');
check('the rough (all kinds): rough', ['ROUGH', 'SEMI-ROUGH', 'DEEP ROUGH', 'FESCUE'].every(function (t) { return F.kindFor(t, 'GLOBAL', false) === 'rough'; }));
check('water: a splash, also on the moon and in snow', F.kindFor('WATER', 'GLOBAL', false) === 'water' && F.kindFor('WATER', 'MOON', true) === 'water');
check('snow on the ground: powder', F.kindFor('FAIRWAY', 'WINTER', true) === 'snow' && F.kindFor('SAND', 'WINTER', true) === 'snow');
check('the moon: dust', F.kindFor('ROUGH', 'MOON', false) === 'dust' && F.KINDS.dust.moon === true);
check('out of bounds: nothing', F.kindFor('OB') === null);
check('strength from the falling speed, 0.15 to 1', F.strengthFor(-1) === 0.15 && F.strengthFor(-20) === 1 && F.strengthFor(-40) === 1 && Math.abs(F.strengthFor(-10) - 0.5) < 1e-9);
check('every kind has its dots', Object.keys(F.KINDS).every(function (k) { const K = F.KINDS[k]; return K.n > 0 && K.size[0] > 0 && K.size[1] >= K.size[0]; }));

console.log('Into the water (the path ends at the water, with no rebound)');
// real physics: water from 120 m on (physics y north); a full iron comes down in it, a low runner rolls in
function sim(speed, launch, spin, waterFrom) {
  const env = { getTerrainAt: function (x, y) { return { z: 0, normal: [0, 0, 1], type: y > waterFrom ? 'WATER' : 'FAIRWAY' }; }, checkCollisionCallback: function () { return null; }, wind: [0, 0, 0], temperatureC: 15 };
  const log = console.log; console.log = function () {};
  try { return GP.simulateFlight({ startPos: [0, 0, 0.3], azimDeg: 0, spinAxisDeg: 0, ballSpeedMph: speed, launchAngleDeg: launch, totalSpinRpm: spin, isLiveData: false, isTeeShot: true }, env); }
  finally { console.log = log; }
}
const surfFor = function (waterFrom) { return function (x, y) { return { type: y > waterFrom ? 'WATER' : 'FAIRWAY', z: 0 }; }; };
const inWater = sim(123, 16.1, 6000, 120);
check('a shot coming down in the water ends in it', inWater.metrics.finalTerrainType === 'WATER', inWater.metrics.finalTerrainType);
check('findImpacts finds no rebound there (why endInWater exists)', F.findImpacts(inWater.path, 0, inWater.path.length - 1, flat).every(function (h) { return h.y < 120; }));
const wEnd = F.endInWater(inWater.path, surfFor(120));
const lastP = inWater.path[inWater.path.length - 1];
check('endInWater: a splash where it went in (by the path\'s last point, in the water), coming down', !!wEnd && wEnd.y > 120 && Math.abs(wEnd.y - lastP.y) < 1 && wEnd.vz < -5, JSON.stringify(wEnd));
const runner = sim(60, 6, 2500, 80);
const rEnd = F.endInWater(runner.path, surfFor(80));
check('a ball rolling into the water: a splash too', runner.metrics.finalTerrainType === 'WATER' && !!rEnd && rEnd.vz <= -2, runner.metrics.finalTerrainType + ' ' + JSON.stringify(rEnd));
const dry = sim(123, 16.1, 6000, 1e9);
check('a ball that stops on dry ground: no splash', F.endInWater(dry.path, surfFor(1e9)) === null);
check('a holed ball: no splash', F.endInWater([{ x: 0, y: 0, z: -0.05, vx: 0, vy: 0, vz: -1, phase: 'holed' }], surfFor(-1)) === null);
check('scan looks at the end of the path once', /to >= path\.length - 1 && \(!seen \|\| done < path\.length - 1\)/.test(src) && /burst\('water', w\.x, w\.z, -w\.y/.test(src));

console.log('In the game');
check('arcade.html loads it', /<script src="arcade-landing-fx\.js\?v=\d+"><\/script>/.test(html));
check('the flight playback hands it the path and the playback speed', /window\.LandingFx\.scan\(flightData\.path, window\._lastProcessedTick, newTick, speedMultiplier\)/.test(html));
check('it never touches the physics or the placed props', !/placedTrees|physics\.|simulateShot|ballPos\s*=/.test(src.replace(/\/\/.*$/gm, '')));
check('off with ?landfx=0 / golf_landfx, none at the automatic graphics level 5', /landfx=0/.test(src) && /golf_landfx/.test(src) && /quality\(\) >= 5/.test(src));

if (failed) { console.log('\n' + failed + ' failed'); process.exit(1); }
console.log('\nAll landing effect checks passed');
