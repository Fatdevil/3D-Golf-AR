/*
 * Flygjakten (plane-core.js): where the planes hang, the points of a hit, taking turns with one result per finished shot, the stars and the
 * standings, the path of a ball that met the plane - and with the real plane (breakable.js, breakables/toon-plane.glb) and the real ball
 * flight (physics.js): the shot the game suggests goes through every plane, and a wild one does not. Run: node tests/test_plane_game.js
 */
const fs = require('fs'), path = require('path');
const C = require('../plane-core.js');
let failed = 0;
function check(name, ok, detail) { console.log((ok ? 'PASS  ' : '❌ FAIL  ') + name + (ok || detail === undefined ? '' : '  ' + JSON.stringify(detail))); if (!ok) failed++; }
const HIT = part => ({ kind: 'hit', part: part }), MISS = { kind: 'miss' }, CLOSE = { kind: 'close' };
const play = (s, list) => list.reduce((x, w) => C.applyShot(x, C.token(x), w).state, s);

console.log('\n1. Reglerna');
let s = C.newRound([{ level: 'near' }, { level: 'far' }], 'r1');
let r = C.applyShot(s, C.token(s), HIT('body'));
check('kroppen, motorn, huven och propellern ger 3, resten 2, nära 1, miss 0', ['body', 'cowl', 'canopy', 'prop', 'engine'].every(p => C.applyShot(s, C.token(s), HIT(p)).result.points === 3) &&
  ['wingL', 'wingR', 'tailL', 'fin', 'wheelR'].every(p => C.applyShot(s, C.token(s), HIT(p)).result.points === 2) && C.applyShot(s, C.token(s), CLOSE).result.points === 1 && C.applyShot(s, C.token(s), null).result.points === 0);
check('rundan före slaget är orörd, turen går vidare, och den träffade får nästa plan', s.taken === 0 && s.players[0].points === 0 && r.result.next === 1 && r.state.players[0].plane === 1 && r.state.players[1].plane === 0);
check('ett plan som missas eller nästan träffas hänger kvar', play(s, [CLOSE, MISS]).players.every(p => p.plane === 0));
check('ett resultat per slag: samma slag igen, ett annat slags eller inget märke ger inget', C.applyShot(r.state, C.token(s), HIT('body')) === null && C.applyShot(s, 'annat:0', HIT('body')) === null && C.applyShot(s, null, HIT('body')) === null);
s = play(s, [HIT('body'), HIT('wingL'), HIT('wingL'), MISS, HIT('fin'), MISS, MISS, MISS, MISS, HIT('body')]);
check('fem slag var, sedan är det slut', s.done && C.turn(s) === null && C.token(s) === null && s.players.every(p => p.shots.length === 5) && s.players[0].points === 7 && s.players[1].points === 5);
check('flest poäng vinner', C.standings(s).winner === 0 && C.standings(s).order.join() === '0,1' && C.standings(s).stars === null);
let t = play(C.newRound([{ level: 'near' }, { level: 'near' }], 'r2'), [HIT('body'), CLOSE, MISS, CLOSE, MISS, CLOSE, MISS, MISS, MISS, MISS]);
check('lika poäng: flest träffade plan; annars oavgjort', C.standings(t).winner === 0 && C.standings(play(C.newRound([{}, {}], 'r3'), Array(10).fill(CLOSE))).winner === null);
t = C.newRound([{}, {}, {}, {}, {}], 'r4', 2);
check('högst fyra spelare, vem som helst kan börja, okänd nivå blir nära, ingen spelare ger ingen runda', t.players.length === 4 && C.turn(t) === 2 && C.turn(play(t, [MISS, MISS])) === 0 && t.players[0].level === 'near' && C.newRound([], 'x') === null);
check('ensam: stjärnor efter nivåns gränser', C.LEVEL_KEYS.every(l => C.STAR_POINTS[l].every((p, i) => C.stars(p, l) === i + 1 && C.stars(p - 1, l) === i) && C.STAR_POINTS[l][2] <= 15) && C.standings(play(C.newRound([{ level: 'far' }], 'r5'), Array(5).fill(HIT('body')))).stars === 3);
check('planen: fem var, aldrig samma plats två gånger i rad, större längre bort, på väg nedåt eller mitt i banan', C.LEVEL_KEYS.every(l => C.LEVELS[l].spots.length === 5 && C.LEVELS[l].spots.every((q, i, a) => q.dist < q.aim && q.up > 3 * C.LEVELS[l].scale && Math.abs(q.side) <= 10 && q.dist !== a[(i + 1) % 5].dist)) &&
  C.LEVELS.near.scale < C.LEVELS.middle.scale && C.LEVELS.middle.scale < C.LEVELS.far.scale && C.spot('near', 5).dist === C.spot('near', 0).dist);
check('räckvidden följer planets storlek', C.reach(0.5, 1) === 'hit' && C.reach(0.6, 1) === 'close' && C.reach(1.2, 2.8) === 'hit' && C.reach(2.3, 1) === null && C.reach(undefined, 1) === null);
const q = C.spot('middle', 1), W = (deg, up) => C.wrong({ along: q.dist * Math.cos((9 + deg) * Math.PI / 180), across: q.dist * Math.sin((9 + deg) * Math.PI / 180) }, q.up + up, q);
check('en miss säger åt vilket håll det var mest fel', W(20, 3) === 'right' && W(-20, 3) === 'left' && W(2, 5) === 'high' && W(-2, -6) === 'low');

console.log('\n2. Bollen som träffar');
global.window = global; const log = console.log; console.log = () => {};
require('../physics.js'); const P = global.GolfPhysics;
const env = { wind: [0, 0, 0], altitudeFeet: 0, temperatureC: 15, getTerrainAt: () => ({ z: 0, normal: [0, 0, 1], type: 'FAIRWAY' }) };
const fly = (mph, launch, spin, azim) => P.simulateFlight({ startPos: [0, 0, 0.05], azimDeg: azim || 0, spinAxisDeg: 0, ballSpeedMph: mph, launchAngleDeg: launch, totalSpinRpm: spin, isLiveData: true, isTeeShot: true }, env).path;
const f = fly(67, 34, 8500), i = Math.round(f.findIndex(q => q.phase !== 'flight') * 0.7), at = { x: f[i].x + 0.3, y: f[i].y, z: f[i].z - 0.4 };
const g = C.glance(f, i, at, () => 0, 3);
console.log = log;
check('banan leder till träffen, börjar på tee, och originalet är orört', Math.hypot(g[i].x - at.x, g[i].y - at.y, g[i].z - at.z) < 1e-9 && g[0].x === f[0].x && g[0].z === f[0].z && f[i].z === at.z + 0.4);
check('sedan faller bollen nära träffen, studsar och ligger still minst så länge kameran ska vänta', (() => { const e = g[g.length - 1]; return e.time >= f[i].time + 3 - 0.02 && e.phase === 'roll' && e.z === 0 && Math.hypot(e.x - at.x, e.y - at.y) < 12 && g.some(q => q.phase === 'bounce'); })(), g[g.length - 1]);
check('inga hopp: högst en halv meter mellan två punkter, tiden går alltid framåt, aldrig under marken', g.every((q, k) => !k || (Math.hypot(q.x - g[k - 1].x, q.y - g[k - 1].y, q.z - g[k - 1].z) < 0.5 && q.time > g[k - 1].time && q.z >= 0)));
check('en träff alldeles efter utslaget går också bra', C.glance(f, 0, { x: 0, y: 0, z: 0.1 }, () => 0, 1).length > 100);

const NM = path.join(__dirname, 'node_modules');
function end() { console.log(failed ? '\n❌ ' + failed + ' check(s) failed' : '\nAll checks passed'); process.exit(failed ? 1 : 0); }
if (!fs.existsSync(path.join(NM, 'three'))) { console.log('SKIP  three is not installed (npm --prefix tests install)'); end(); }
console.log('\n3. Med det riktiga planet');
global.self = global;
const THREE = global.THREE = Object.assign({}, require(path.join(NM, 'three')));
new Function('THREE', fs.readFileSync(path.join(NM, 'three/examples/js/loaders/GLTFLoader.js'), 'utf8'))(THREE);
const B = require('../breakable.js');
const buf = fs.readFileSync(path.join(__dirname, '..', 'breakables', 'toon-plane.glb'));
// ball speed, launch and spin of the swing meter's plan for each aim distance, read from the range (arcade-shot-plan.js, no wind)
const PLAN = { 25: [39, 33, 6000], 30: [43, 33, 6300], 40: [51, 34, 7000], 50: [59, 34, 7800], 60: [67, 34, 8500], 75: [76, 30, 8500], 90: [87, 30, 9300], 110: [98, 24, 8700], 130: [106, 16, 6500] };
B.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length), model => {
  const out = [], wild = [];
  C.LEVEL_KEYS.forEach(l => {
    const c = new B.Copy(B.scaled(model, C.LEVELS[l].scale), {});
    C.LEVELS[l].spots.forEach((q, k) => {
      const at = C.spot(l, k), what = (azim, launch) => {
        c.reset(); c.place(new THREE.Vector3(at.across, at.up, -at.along), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, k % 2 ? -0.93 : 4.07, 0)));
        console.log = () => {};
        const p = fly(PLAN[q.aim][0], launch, PLAN[q.aim][2], azim); console.log = log;
        const m = c.meet(p.filter(z => z.phase === 'flight').map(z => new THREE.Vector3(z.x, z.z, -z.y)), C.CLOSE * at.scale);
        return m ? C.reach(m.d, at.scale) + ':' + m.piece.def.part : null;
      };
      out.push(l + k + ' ' + what(q.side, PLAN[q.aim][1]));
      wild.push(what(q.side + 25, PLAN[q.aim][1]), what(q.side, 3));
    });
  });
  check('slaget som spelet föreslår träffar alla femton planen mitt i', out.length === 15 && out.every(o => /hit:(body|cowl|canopy|prop|engine)/.test(o)), out);
  check('25 grader fel eller längs marken träffar inget', wild.every(w => !/^hit/.test(w)), wild);

  const big = B.scaled(model, 2.8), c = new B.Copy(big, { groundY: () => 0, random: Math.random });
  check('ett större plan: bitarna är lika många, lika tunga och 2,8 gånger så stora, förlagan är orörd', big.pieces.length === model.pieces.length && big.pieces.every((p, k) => p.mass === model.pieces[k].mass && Math.abs(p.r / model.pieces[k].r - 2.8) < 1e-9) && big.pieces[0].geo !== model.pieces[0].geo);
  c.place(new THREE.Vector3(0, 18, 0));
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  check('banan rätt igenom träffar, 30 m vid sidan gör det inte', c.meet([V(0, 18, 30), V(0, 18, 0)], 5).d < 0.1 && c.meet([V(0, 48, 0)], 5) === null);
  c.hit(V(0, 18, 0), V(0, -5, -30));
  let n = 0; while (!c.resting && n++ < 4000) c.update(1 / 60);
  check('och det går i bitar som lägger sig på marken', c.state === 'broken' && c.resting, n);
  end();
}, e => { console.log('❌ FAIL  the file could not be read: ' + (e && e.message)); process.exit(1); });
