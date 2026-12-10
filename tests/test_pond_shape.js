// The water tool's pond shape (water-core.js pondTarget / pondReach): a soft bowl inside the water's edge, a gentle bank (1 in 5) out past
// it that eases into the ground without a step, never deeper than the bowl, and the tool in arcade.html digs toward it.
const fs = require('fs');
const path = require('path');
const W = require(path.join(__dirname, '..', 'water-core.js'));

let failed = 0;
function check(name, ok, detail) { console.log((ok ? '✅ ' : '❌ ') + name + (ok ? '' : '  ' + JSON.stringify(detail))); if (!ok) failed++; }

const R = 8, level = -2, ground = 0, reach = W.pondReach(ground, level);
const T = d => W.pondTarget(d, R, level, ground, reach);

console.log('1. The bowl');
check('the middle is POND_DEPTH under the water', Math.abs(T(0) - (level - W.POND_DEPTH)) < 1e-9, T(0));
check('the water\'s edge (0.85 of the radius) is at the water\'s level', Math.abs(T(R * W.POND_EDGE) - level) < 1e-9, T(R * W.POND_EDGE));
let mono = true; for (let d = 0; d < R * W.POND_EDGE; d += 0.1) if (T(d + 0.1) < T(d) - 1e-9) mono = false;
check('the bowl rises steadily from the middle to the edge', mono);

console.log('2. The bank');
let maxSlope = 0, prev = T(R * W.POND_EDGE);
for (let d = R * W.POND_EDGE + 0.1; d < R * W.POND_EDGE + reach * 0.7; d += 0.1) { const h = T(d); maxSlope = Math.max(maxSlope, (h - prev) / 0.1); prev = h; }
check('the bank climbs no steeper than 1 in 5 (until it eases in)', maxSlope <= W.POND_SLOPE + 1e-6, maxSlope);
check('on flat ground 2 m over the water the bank reaches the ground (no step at its end)', Math.abs(T(R * W.POND_EDGE + reach) - ground) < 1e-9 && Math.abs(T(R * W.POND_EDGE + reach - 0.05) - ground) < 0.01, [T(R * W.POND_EDGE + reach - 0.05)]);
let maxStep = 0; prev = T(0);
for (let d = 0.05; d < R + reach + 2; d += 0.05) { const h = T(d); maxStep = Math.max(maxStep, Math.abs(h - prev)); prev = h; }
check('no step anywhere (under 3 cm per 5 cm)', maxStep < 0.03, maxStep);
check('beyond the reach the ground is left as it is', T(R * W.POND_EDGE + reach + 1) === ground);

console.log('3. Never deeper, never higher');
check('ground already below the shape is not lowered (the target is the ground itself)', W.pondTarget(2, R, level, -5, reach) === -5);
check('a hill 6 m over the water gets a longer bank (reach grows, at most 30 m)', W.pondReach(4, -2) > W.pondReach(0, -2) && W.pondReach(40, -2) === 30 && W.pondReach(-1.9, -2) === 3);
let steep = 0; prev = W.pondTarget(0, R, -2, 4, W.pondReach(4, -2));
for (let d = 0.1; d < 40; d += 0.1) { const h = W.pondTarget(d, R, -2, 4, W.pondReach(4, -2)); steep = Math.max(steep, (h - prev) / 0.1); prev = h; }
check('on a hill 6 m over the water the steepest bank is gentle (under 1 in 3)', steep < 0.34, steep);

console.log('4. The tool');
const html = fs.readFileSync(path.join(__dirname, '..', 'arcade.html'), 'utf8');
check('the water tool digs toward WaterCore.pondTarget and no longer toward a flat bottom 2.5 m down', /WaterCore\.pondTarget\(/.test(html) && !/waterLevelTarget - 2\.5/.test(html));

console.log(failed ? '\n❌ ' + failed + ' failed' : '\nAll pond shape checks passed');
process.exit(failed ? 1 : 0);
