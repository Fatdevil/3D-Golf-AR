/*
 * Flygjakten (plane-core.js): where the three toys hang, the points of a hit, taking turns with one result per finished shot, the players at a
 * level sharing its toys, the stars and the standings, the path of a ball that met one - and with the real toys (breakable.js,
 * breakables/toon-*.glb) and the real ball flight (physics.js): the shot the game suggests goes through each of them and no other, and a wild
 * one does not. Run: node tests/test_plane_game.js
 */
const fs = require('fs'), path = require('path');
const C = require('../plane-core.js');
let failed = 0;
function check(name, ok, detail) { console.log((ok ? 'PASS  ' : '❌ FAIL  ') + name + (ok || detail === undefined ? '' : '  ' + JSON.stringify(detail))); if (!ok) failed++; }
const HIT = (target, part) => ({ kind: 'hit', target: target, part: part || 'body' }), MISS = { kind: 'miss' }, CLOSE = { kind: 'close', target: 'plane' };
const play = (s, list) => list.reduce((x, w) => C.applyShot(x, C.token(x), w).state, s);

console.log('\n1. Reglerna');
let s = C.newRound([{ level: 'near' }, { level: 'far' }], 'r1');
const pts = w => C.applyShot(s, C.token(s), w).result.points;
check('luftskeppet ger 1, planet 2 och mitt i 3, helikoptern 4 och rotorn 5', pts(HIT('ship')) === 1 && pts(HIT('ship', 'gondola')) === 1 && pts(HIT('plane', 'wingL')) === 2 && pts(HIT('plane', 'tailR')) === 2 &&
  ['body', 'cowl', 'canopy', 'prop', 'engine'].every(p => pts(HIT('plane', p)) === 3) && pts(HIT('heli', 'boom')) === 4 && pts(HIT('heli')) === 4 && pts(HIT('heli', 'rotor')) === 5);
check('en boll nära sägs till men ger inga poäng, en miss och ett okänt mål inget', pts(CLOSE) === 0 && C.applyShot(s, C.token(s), CLOSE).result.kind === 'close' && pts(MISS) === 0 && pts(null) === 0 && C.applyShot(s, C.token(s), HIT('ballong')).result.kind === 'miss');
let r = C.applyShot(s, C.token(s), HIT('heli'));
check('rundan före slaget är orörd, turen går vidare, och bara det träffade målet byts, bara på den nivån', s.taken === 0 && s.players[0].points === 0 && s.air.near.heli === 0 && r.result.next === 1 && JSON.stringify(r.state.air) === JSON.stringify({ near: { ship: 0, plane: 0, heli: 1 }, middle: { ship: 0, plane: 0, heli: 0 }, far: { ship: 0, plane: 0, heli: 0 } }));
check('mål som missas eller nästan träffas hänger kvar', JSON.stringify(play(s, [CLOSE, MISS]).air) === JSON.stringify(s.air));
let two = C.newRound([{ level: 'near' }, { level: 'near' }], 'r1');
two = play(two, [HIT('heli')]);
check('två på samma nivå delar på målen: den enes helikopter är borta för den andre', C.turn(two) === 1 && C.spot(two, 'near', 'heli').dist !== C.spot(C.newRound([{}], 'r1'), 'near', 'heli').dist);
check('ett resultat per slag: samma slag igen, ett annat slags eller inget märke ger inget', C.applyShot(r.state, C.token(s), HIT('ship')) === null && C.applyShot(s, 'annat:0', HIT('ship')) === null && C.applyShot(s, null, HIT('ship')) === null);
s = play(s, [HIT('plane'), HIT('ship'), HIT('heli'), MISS, HIT('ship'), MISS, MISS, HIT('heli', 'rotor'), MISS, MISS]);
check('fem slag var, sedan är det slut', s.done && C.turn(s) === null && C.token(s) === null && s.players.every(p => p.shots.length === 5) && s.players[0].points === 8 && s.players[1].points === 6);
check('flest poäng vinner', C.standings(s).winner === 0 && C.standings(s).order.join() === '0,1' && C.standings(s).stars === null);
let t = play(C.newRound([{}, {}], 'r2'), [HIT('ship'), HIT('plane'), HIT('ship'), MISS, HIT('ship'), MISS, MISS, MISS, MISS, MISS]);
check('lika poäng: flest träffar; annars oavgjort', C.standings(t).winner === 0 && C.standings(play(C.newRound([{}, {}], 'r3'), Array(10).fill(HIT('ship')))).winner === null);
t = C.newRound([{}, {}, {}, {}, {}], 'r4', 2);
check('högst fyra spelare, vem som helst kan börja, okänd nivå blir nära, ingen spelare ger ingen runda', t.players.length === 4 && C.turn(t) === 2 && C.turn(play(t, [MISS, MISS])) === 0 && t.players[0].level === 'near' && C.newRound([], 'x') === null);
check('ensam: stjärnor efter nivåns gränser', C.LEVEL_KEYS.every(l => C.STAR_POINTS[l].every((p, i) => C.stars(p, l) === i + 1 && C.stars(p - 1, l) === i) && C.STAR_POINTS[l][2] <= 25) && C.standings(play(C.newRound([{ level: 'far' }], 'r5'), Array(5).fill(HIT('plane')))).stars === 3);

const seen = {}; let apart = 1e9, order = true;
for (let i = 0; i < 200; i++) C.LEVEL_KEYS.forEach(l => { const q = C.sides('r' + i, l); seen[C.KINDS.map(k => q[k]).join()] = 1; if (C.KINDS.map(k => q[k]).sort().join() !== '-1,0,1') order = false; });
C.LEVEL_KEYS.forEach(l => [[-1, 0], [0, 1], [-1, 1]].forEach(([x, y]) => { for (let m = 0; m < 3; m++) for (let n = 0; n < 3; n++) { const f = (k, i, z) => { const q = C.place(l, k, i, z); return Math.atan2(q.across, q.along) * 180 / Math.PI; }; apart = Math.min(apart, f('plane', n, y) - f('ship', m, x)); } }));
check('ett mål åt varje håll, rundans id ger vilket: alla sex ordningar förekommer, minst 13 grader isär', order && Object.keys(seen).length === 6 && apart >= 12.99 && JSON.stringify(C.sides('r1', 'near')) === JSON.stringify(C.sides('r1', 'near')), { seen: seen, apart: apart });
check('luftskeppet är närmast och ser störst ut, helikoptern längst bort och ser minst ut, på varje nivå', C.LEVEL_KEYS.every(l => { const L = C.LEVELS[l], far = k => L.spots[k].map(q => q[0]), size = k => ({ ship: 11, plane: 9.2, heli: 8 })[k] * L.scale[k] / (far(k).reduce((x, y) => x + y) / 3);
  return Math.max(...far('ship')) < Math.min(...far('plane')) && Math.max(...far('plane')) < Math.min(...far('heli')) && size('ship') > size('plane') && size('plane') > size('heli'); }));
check('tre platser var, i tur och ordning, över marken', C.LEVEL_KEYS.every(l => C.KINDS.every(k => C.LEVELS[l].spots[k].length === 3 && C.LEVELS[l].spots[k].every(q => q[0] < q[2] && q[1] > 3 * C.LEVELS[l].scale[k]) && C.place(l, k, 3, 0).dist === C.place(l, k, 0, 0).dist)));
check('räckvidden följer målets storlek', C.reach(0.7, 1) === 'hit' && C.reach(0.9, 1) === 'close' && C.reach(1.7, 2.4) === 'hit' && C.reach(2.7, 1) === null && C.reach(undefined, 1) === null);
const q = C.place('middle', 'plane', 0, 1), W = (deg, up) => { const a = Math.atan2(q.across, q.along) + deg * Math.PI / 180; return C.wrong({ along: q.dist * Math.cos(a), across: q.dist * Math.sin(a) }, q.up + up, q); };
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
console.log('\n3. Med de riktiga målen');
global.self = global;
const THREE = global.THREE = Object.assign({}, require(path.join(NM, 'three')));
new Function('THREE', fs.readFileSync(path.join(NM, 'three/examples/js/loaders/GLTFLoader.js'), 'utf8'))(THREE);
const B = require('../breakable.js');
const read = kind => new Promise((ok, no) => { const f = fs.readFileSync(path.join(__dirname, '..', 'breakables', C.TOYS[kind].file + '.glb')); B.parse(f.buffer.slice(f.byteOffset, f.byteOffset + f.length), ok, no); });
// ball speed, launch and spin of the swing meter's plan for each aim distance, read from the range (arcade-shot-plan.js, no wind)
const PLAN = { 25: [39, 33, 6000], 30: [43, 33, 6300], 40: [51, 34, 7000], 50: [59, 34, 7800], 60: [67, 34, 8500], 75: [76, 30, 8500], 90: [87, 30, 9300], 110: [98, 24, 8700], 130: [106, 16, 6500] };
Promise.all(C.KINDS.map(read)).then(models => {
  const out = [], wild = [];
  C.LEVEL_KEYS.forEach(l => {
    const c = C.KINDS.map((k, i) => new B.Copy(B.scaled(models[i], C.LEVELS[l].scale[k]), {}));
    // every order of the three directions and every number: all three hang there, and each is aimed at in turn
    ['r0', 'r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7'].forEach((id, m) => {
      const st = C.newRound([{ level: l }], id); st.air[l] = { ship: m % 3, plane: (m + 1) % 3, heli: (m * 2) % 3 };
      const at = C.KINDS.map(k => C.spot(st, l, k));
      c.forEach((x, i) => { x.reset(); x.place(new THREE.Vector3(at[i].across, at[i].up, -at[i].along), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI / 2 + (m % 2 ? 0.7 : -0.7), 0))); });
      const what = (i, azim, launch) => {
        const P0 = PLAN[C.LEVELS[l].spots[C.KINDS[i]][st.air[l][C.KINDS[i]]][2]];
        console.log = () => {};
        const p = fly(P0[0], launch || P0[1], P0[2], azim); console.log = log;
        const pt = p.filter(z => z.phase === 'flight').map(z => new THREE.Vector3(z.x, z.z, -z.y));
        return C.KINDS.filter((k, n) => { const w = c[n].meet(pt, C.CLOSE * at[n].scale); return w && C.reach(w.d, at[n].scale) === 'hit'; }).join('+');
      };
      C.KINDS.forEach((k, i) => { const az = Math.atan2(at[i].across, at[i].along) * 180 / Math.PI, w = what(i, az); if (w !== k) out.push([l, id, k, w]); wild.push(what(i, 45), what(i, az, 3)); });
    });
  });
  check('slaget som spelet föreslår träffar det mål det gäller och inget annat, i alla lägen', out.length === 0, out);
  check('45 grader fel eller längs marken träffar inget', wild.every(w => w === ''), wild.filter(Boolean));

  const model = models[1], big = B.scaled(model, 2.8), c = new B.Copy(big, { groundY: () => 0, random: Math.random });
  check('ett större plan: bitarna är lika många, lika tunga och 2,8 gånger så stora, förlagan är orörd', big.pieces.length === model.pieces.length && big.pieces.every((p, k) => p.mass === model.pieces[k].mass && Math.abs(p.r / model.pieces[k].r - 2.8) < 1e-9) && big.pieces[0].geo !== model.pieces[0].geo);
  c.place(new THREE.Vector3(0, 18, 0));
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  check('banan rätt igenom träffar, 30 m vid sidan gör det inte', c.meet([V(0, 18, 30), V(0, 18, 0)], 5).d < 0.1 && c.meet([V(0, 48, 0)], 5) === null);
  c.hit(V(0, 18, 0), V(0, -5, -30));
  let n = 0; while (!c.resting && n++ < 4000) c.update(1 / 60);
  check('och det går i bitar som lägger sig på marken', c.state === 'broken' && c.resting, n);
  end();
}).catch(e => { console.log('❌ FAIL  the files could not be read or a check threw: ' + (e && e.stack)); process.exit(1); });
