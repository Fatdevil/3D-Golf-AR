/*
 * Närmast flaggan (pin-core.js): the five flags of each level, the rings' points, one shot each at every flag, the nearest's extra points,
 * who hits first, one result per finished shot (the shot's token), the standings and the stars. Run: node tests/test_pin_game.js
 */
const P = require('../pin-core.js');
let failed = 0;
function check(name, ok, detail) { console.log((ok ? 'PASS  ' : '❌ FAIL  ') + name + (ok || detail === undefined ? '' : '  ' + JSON.stringify(detail))); if (!ok) failed++; }
// a shot of the turn now, d metres beyond the flag up
const shot = (s, d) => { const f = s.flags[P.flagNo(s)]; return P.applyShot(s, P.token(s), { along: f.along + d, across: f.across }); };
const play = (s, ds) => ds.reduce((x, d) => shot(x, d).state, s);

console.log('\n1. Flaggorna');
check('varje nivå har alltid sina fem avstånd, i en ordning som rundans id ger', P.LEVEL_KEYS.every(l => ['a', 'b', 'c', 'd'].every(id =>
  P.flags(l, id).map(f => f.along).sort((x, y) => x - y).join() === P.LEVELS[l].dist.join())));
check('samma id ger samma flaggor, olika id olika', JSON.stringify(P.flags('near', 'x')) === JSON.stringify(P.flags('near', 'x')) && new Set(['a', 'b', 'c', 'd', 'e'].map(i => JSON.stringify(P.flags('near', i)))).size === 5);
let clear = true, spread = 0;
for (let i = 0; i < 300; i++) P.LEVEL_KEYS.forEach(l => P.flags(l, 'r' + i).forEach(f => {
  if (Math.abs(f.across) > P.LEVELS[l].side || f.along - f.r < 5 || f.r !== P.radiusAt(f.along)) clear = false;
  spread = Math.max(spread, Math.abs(f.across));
}));
check('300 rundor: ingen flagga för långt åt sidan, ingen ring närmare utslaget än 5 m, och flaggorna står åt sidorna', clear && spread > 15, spread);

console.log('\n2. Ringarna, ensam');
let s = P.newRound('near', 1, 'p1');
let f = s.flags[0], r = shot(s, 0);
check('mitt i: 3 poäng, nästa flagga, ingen närmast-poäng ensam', r.result.points === 3 && r.result.d === 0 && r.result.nearest === null && P.flagNo(r.state) === 1 && r.state.players[0].points === 3);
check('ringarna: 3, 2, 1 och 0 poäng utåt', [0.3, 0.5, 0.9, 1.1].map(k => shot(s, f.r * k).result.points).join() === '3,2,1,0');
check('avståndet är åt alla håll, i decimeter', P.applyShot(s, P.token(s), { along: f.along + 3, across: f.across - 4 }).result.d === 5);
check('rundan före slaget är orörd', s.taken === 0 && s.players[0].shots.length === 0 && s.players[0].points === 0);
s = play(s, [0, 0, 0, 0, 0]);
check('fem slag avslutar rundan: 15 poäng, tre stjärnor, ingen vinnare', s.done && s.players[0].points === 15 && P.standings(s).stars === 3 && P.standings(s).winner === null && P.turn(s) === null && P.token(s) === null);
check('stjärngränserna stiger på varje nivå och går att nå', P.LEVEL_KEYS.every(l => { const q = P.STAR_POINTS[l]; return q[0] < q[1] && q[1] < q[2] && q[2] <= 15 && P.stars(q[0] - 1, l) === 0 && P.stars(q[0], l) === 1 && P.stars(q[1], l) === 2 && P.stars(q[2], l) === 3; }));

console.log('\n3. Flera spelare');
s = P.newRound('near', 2, 'p2');
r = shot(s, 2);
check('spelare 1 slår först och leder; flaggan står kvar för spelare 2', r.result.player === 0 && r.result.leads && r.result.next === 1 && P.flagNo(r.state) === 0 && r.result.nearest === null);
check('bäst hittills: det spelare 2 ska slå', P.best(r.state, 0).d === 2 && P.best(r.state, 0).players.join() === '0' && P.best(s, 0) === null);
let q = shot(r.state, 1);
check('spelare 2 närmare: 2 poäng extra till spelare 2, och ny flagga', q.result.leads && q.result.nearest.join() === '1' && q.state.players[1].points === q.result.points + 2 && q.state.players[1].nearest === 1 && q.state.players[0].nearest === 0 && P.flagNo(q.state) === 1);
check('nästa flagga börjar spelare 2 (den som slår sist vet vad som ska slås)', P.turn(q.state) === 1 && P.turn(shot(q.state, 0).state) === 0);
q = shot(r.state, 2);
check('lika nära: båda får 2 poäng, och den som kom efter leder inte', !q.result.leads && q.result.nearest.join() === '0,1' && q.state.players.every(p => p.nearest === 1));
q = play(s, [60, 50]);
check('ingen når ringarna: den närmaste får ändå 2 poäng', q.players[0].points === 0 && q.players[1].points === 2);
s = P.newRound('far', 4, 'p3', 2);
const order = [];
while (!s.done) { r = shot(s, order.length % 7); order.push(r.result.player); s = r.state; }
check('fyra spelare, spelare 3 börjar: alla har ett slag på varje flagga, och första slaget går runt', order.length === 20 && order.slice(0, 4).join() === '2,3,0,1' && [0, 4, 8, 12, 16].map(i => order[i]).join() === '2,3,0,1,2' && s.players.every(p => p.shots.length === 5));
check('högst fyra spelare, minst en, okänd nivå blir nära', P.newRound('x', 9, 'p4').players.length === 4 && P.newRound('near', 0, 'p5').players.length === 1 && P.newRound('x', 1, 'p6').level === 'near');

console.log('\n4. Ställningen');
const st = (a) => P.standings({ players: a.map((x, i) => ({ slot: i, points: x[0], nearest: x[1], shots: [] })) });
check('flest poäng vinner', st([[5, 3], [9, 1], [7, 2]]).order.join() === '1,2,0' && st([[5, 3], [9, 1], [7, 2]]).winner === 1);
check('lika poäng: flest gånger närmast vinner; lika även där: oavgjort', st([[9, 1], [9, 3]]).winner === 1 && st([[9, 2], [9, 2]]).winner === null);

console.log('\n5. Exakt ett resultat per slag');
s = P.newRound('near', 2, 'p7');
const tok = P.token(s);
r = shot(s, 1);
check('samma slag en gång till, fel token, ingen landning eller efter rundan: inget resultat', P.applyShot(r.state, tok, { along: 20, across: 0 }) === null && P.applyShot(s, 'annan:0', { along: 20, across: 0 }) === null &&
  P.applyShot(s, tok, null) === null && P.applyShot(s, tok, { along: NaN, across: 0 }) === null && P.applyShot(play(s, Array(10).fill(1)), tok, { along: 20, across: 0 }) === null);

console.log(failed ? '\n❌ ' + failed + ' check(s) failed' : '\nAll checks passed');
process.exit(failed ? 1 : 0);
