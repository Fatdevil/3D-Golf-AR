/**
 * Hur bollen rör sig när den landar på greenen (physics.js only, no browser): farten efter varje studs, inte bara slutläget.
 * 1. Studsen: friktionen bromsar glidet mot marken men vänder det aldrig, så bollen hoppar inte bakåt för att sedan skjutas framåt.
 * 2. Vändpunkten: en boll som inte orkar uppför en brant green rullar tillbaka direkt, som en rullande boll ska.
 * 3. Brant uppförsbacke: en boll på väg ut ur marken studsar inte en gång till (den trycktes ner i marken och hoppet försvann).
 * 4. Vatten: ytan är plan även när bottnen lutar (höjden är vattnets, normalen bottnens).
 * 5. En hård låg boll bromsas av greenen som av annat gräs, och puttarna följer stimp som förut.
 * Run: node tests/test_green_landing.js
 */
global.window = { GREEN_STIMP: 10, matchSettings: { greenFirmness: 'NORMAL' } };
require('../physics.js');
const G = global.window.GolfPhysics, MPH = 0.44704, R = 0.021335;
let failed = 0;
function check(name, ok, detail) { console.log((ok ? '  ✅ ' : '  ❌ ') + name + (detail ? '  ' + detail : '')); if (!ok) failed++; }
function sim(input, env) {
  const log = console.log; console.log = function () {};
  try { return G.simulateFlight(Object.assign({ spinAxisDeg: 0, azimDeg: 0, startPos: [0, 0, 0.022], isTeeShot: true }, input), env); } finally { console.log = log; }
}
// ground: fairway at z 0 up to y0, then a plane of the given slope along +y
function envFor(slope, type, y0) {
  const L = Math.hypot(slope, 1), N = [0, -slope / L, 1 / L], from = y0 || -Infinity, base = y0 || 0;
  return { getTerrainAt: (x, y) => (y < from ? { z: 0, normal: [0, 0, 1], type: 'FAIRWAY' } : { z: slope * (y - base), normal: N, type: type || 'GREEN' }),
    checkCollisionCallback: () => null, wind: [0, 0, 0], temperatureC: 15 };
}
// the speed along the ground after each contact with it (a contact: the vertical speed jumps up)
function contacts(path) {
  const out = [];
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i];
    if ((a.phase === 'flight' || a.phase === 'bounce') && b.vz - a.vz > 0.3) out.push({ i: i, before: a.vy, after: b.vy, phase: b.phase });
  }
  return out;
}
// a later contact gives the ball speed forward: it goes on faster than it came, or a ball on its way back is thrown forward (a ball that spins
// back and slows down, -0.5 -> -0.25, is not)
const kicked = c => c.some((q, i) => i > 0 && q.after > Math.max(q.before, 0) + 0.05);
const SHOTS = { '5-järn': [135, 11.9, 5280], '7-järn': [123, 16.1, 7124], '9-järn': [112, 20, 8793], PW: [104, 23.7, 9316], 'pitch 45 mph': [45, 30, 6000], 'chip 25 mph': [25, 28, 3500] };
const input = s => ({ ballSpeedMph: s[0], launchAngleDeg: s[1], totalSpinRpm: s[2] });

console.log('1. Studsen på plan green');
for (const firm of ['SOFT', 'NORMAL', 'FIRM']) {
  window.matchSettings.greenFirmness = firm;
  for (const k in SHOTS) {
    const c = contacts(sim(input(SHOTS[k]), envFor(0)).path);
    check(firm + ' ' + k + ': ingen studs skjuter bollen framåt', c.length >= 2 && !kicked(c), '(' + c[0].before.toFixed(1) + ' → ' + c.map(q => q.after.toFixed(2)).join(' → ') + ' m/s)');
  }
}
window.matchSettings.greenFirmness = 'NORMAL';
for (const k of ['5-järn', '7-järn', '9-järn']) {
  const c = contacts(sim(input(SHOTS[k]), envFor(0)).path);
  check(k + ': bollen fortsätter framåt efter första studsen', c[0].after > 0.3, '(' + c[0].after.toFixed(2) + ' m/s)');
}
{ // many shots
  let bad = 0, n = 0;
  for (let mph = 30; mph <= 130; mph += 10) for (const la of [10, 20, 30]) for (const sp of [2000, 5000, 9000]) {
    const c = contacts(sim({ ballSpeedMph: mph, launchAngleDeg: la, totalSpinRpm: sp }, envFor(0)).path);
    n++;
    if (kicked(c)) bad++;
  }
  check(n + ' slag (30-130 mph, 10-30°, 2 000-9 000 rpm): ingen skjuts framåt av en senare studs', bad === 0, '(' + bad + ' fel)');
}

console.log('\n2. Vändpunkten på en brant green');
for (const slope of [0.10, 0.12]) for (const v0 of [2, 4]) {
  const p = sim({ ballSpeedMph: v0 / MPH, launchAngleDeg: 1.5, totalSpinRpm: 300 }, envFor(slope)).path;
  const top = p.reduce((a, q) => (q.y > a.y ? q : a)), back = p.find(q => q.time > top.time && top.y - q.y > 0.1);
  const c = 1 / Math.hypot(1, slope), a = 9.81 * c * (5 / 7 * slope - G.greenMu(10)), t = Math.sqrt(2 * (0.1 / c) / a);
  check(slope * 100 + ' %, ' + v0 + ' m/s: första decimetern tillbaka tar teorins tid', back && Math.abs(back.time - top.time - t) < 0.1 * t,
    '(' + (back ? (back.time - top.time).toFixed(2) : 'aldrig') + ' s, teori ' + t.toFixed(2) + ' s)');
}

console.log('\n3. Studs i en brant uppförsbacke');
{
  let seed = 1, lost = 0, hops = 0;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const slope of [0.15, 0.2, 0.3]) {
    const L = Math.hypot(slope, 1), out = q => (-slope * q.vy + q.vz) / L;   // speed out from the slope
    for (let i = 0; i < 150; i++) {
      const p = sim({ ballSpeedMph: 25 + rnd() * 110, launchAngleDeg: 6 + rnd() * 25, totalSpinRpm: 2000 + rnd() * 6000 }, envFor(slope, 'GREEN', 5)).path;
      const first = p.findIndex(q => q.phase !== 'flight');
      if (first < 0 || p[first].phase !== 'bounce') continue;
      hops++;
      // on its way out, the next ticks change the speed off the slope by gravity only (0.05 m/s a tick)
      for (let j = first + 1; j < first + 4; j++) if (out(p[j - 1]) > 0.2 && out(p[j - 1]) - out(p[j]) > 0.15) { lost++; break; }
    }
  }
  check('ingen av ' + hops + ' studsar på 15-30 % vänds ner i marken på väg ut', hops > 100 && lost === 0, '(' + lost + ' fel)');
}

console.log('\n4. Vatten över en botten som lutar brant nedåt i slagriktningen');
{
  const L = Math.hypot(1, 1);
  const env = { getTerrainAt: (x, y) => (y < 40 ? { z: 0, normal: [0, 0, 1], type: 'FAIRWAY' } : { z: -0.2, normal: [0, 1 / L, 1 / L], type: 'WATER' }),
    checkCollisionCallback: () => null, wind: [0, 0, 0], temperatureC: 15 };
  const r = sim({ ballSpeedMph: 70, launchAngleDeg: 20, totalSpinRpm: 5000 }, env), low = Math.min.apply(null, r.path.map(q => q.z));
  check('bollen plumsar i vid ytan', r.metrics.inWater === true && r.metrics.finalTerrainType === 'WATER' && low > -0.5, '(lägst ' + low.toFixed(2) + ' m, ' + r.metrics.finalTerrainType + ')');
}

console.log('\n5. Hårda låga bollar och puttar');
{
  // the speed left 30 m (a deep green) after the ball has come down
  const left = (s, type) => {
    const r = sim(input(s), envFor(0, type)), q = r.path.find(p => p.y > r.metrics.carryMeters + 30);
    return q ? Math.hypot(q.vx, q.vy) : 0;
  };
  for (const s of [[60, 8, 3000], [90, 8, 4000], [74, 12, 3500]]) {
    const g = left(s, 'GREEN'), f = left(s, 'FAIRWAY');
    check(s[0] + ' mph / ' + s[1] + '°: greenen bromsar nästan som fairway över 30 m', g > f && g - f < 2, '(' + g.toFixed(1) + ' mot ' + f.toFixed(1) + ' m/s kvar)');
  }
  const putt = v => sim({ startPos: [0, 0, 0], ballSpeedMph: v / MPH, launchAngleDeg: 1.5, totalSpinRpm: 300 }, envFor(0)).path.pop().y;
  for (const v of [1.83, 3, 5]) {
    const want = v * v / (2 * G.greenMu(10) * 9.81);
    check('putt ' + v + ' m/s rullar som stimp säger', Math.abs(putt(v) - want) < 0.03 * want, '(' + putt(v).toFixed(2) + ' m, stimp ' + want.toFixed(2) + ' m)');
  }
  let prev = 0, grows = true;
  for (let v = 1; v <= 10; v += 0.25) { const d = putt(v); if (d <= prev) grows = false; prev = d; }
  check('hårdare putt rullar alltid längre (1-10 m/s)', grows);
}

console.log(failed ? '\nOVERALL:  ❌ REGRESSION (' + failed + ' failed)' : '\nOVERALL:  ✅ ALL PASS');
process.exit(failed ? 1 : 0);
