/**
 * Ballongjakt (balloon-core.js) with known values: the three levels (zones big and well apart), which balloon a landing pops, stars and
 * waves, one result per finished shot (the shot's token), turns for two players, and the standings. Run: node tests/test_balloon_hunt.js
 */
const B = require('../balloon-core.js');
const RS = require('../arcade-range-session.js');
let failed = 0;
function check(name, ok, detail) { console.log((ok ? 'PASS  ' : '❌ FAIL  ') + name + (ok ? '' : '  ' + JSON.stringify(detail))); if (!ok) failed++; }

console.log('1. Arenan');
check('tre nivåer med tre ballonger var, närmast först', B.LEVEL_KEYS.every(l => B.targets(l).length === 3 && B.targets(l).every((t, i, a) => i === 0 || t.along > a[i - 1].along)));
check('zonerna ligger glest: minst 3 m mellan två zoners kanter på varje nivå', B.LEVEL_KEYS.every(l => B.wellApart(B.targets(l))));
check('zonerna är stora: minst 4 m radie, och större längre bort', B.LEVEL_KEYS.every(l => B.targets(l).every((t, i, a) => t.r >= 4 && (i === 0 || t.r > a[i - 1].r))));
check('nära under 40 m, långt bortom 50 m', B.targets('near')[2].along < 40 && B.targets('far')[0].along > 50);
check('en, två och tre stjärnor från närmast till längst bort', B.targets('middle').map(t => t.points).join() === '1,2,3');
check('okänd nivå ger ingen arena', B.targets('moon') === null);
check('wellApart fångar zoner som ligger för nära', !B.wellApart([{ along: 10, across: 0, r: 5 }, { along: 20, across: 0, r: 4 }]));

console.log('\n2. Träffregeln');
const near = B.targets('near');   // (12,-6) r4, (24,6) r5, (36,-4) r6
check('mitt i en zon poppar den', B.judge(near, null, { along: 24, across: 6 }).hit === 1);
check('precis på kanten poppar (r = 5)', B.judge(near, null, { along: 29, across: 6 }).hit === 1);
check('strax utanför poppar inte, och missen mäts till zonens kant', (() => { const j = B.judge(near, null, { along: 30, across: 6 }); return j.hit === null && j.nearest === 1 && Math.abs(j.miss - 1) < 1e-9; })());
check('en redan poppad ballong kan inte poppa igen: närmaste kvar räknas', (() => { const j = B.judge(near, [false, true, false], { along: 24, across: 6 }); return j.hit === null && j.nearest !== 1; })());
check('utan landning inget besked', B.judge(near, null, null) === null && B.judge(near, null, { along: NaN, across: 0 }) === null);
check('överlappande zoner (egen arena): den vars mitt ligger närmast i förhållande till storleken poppar',
  B.judge([{ along: 10, across: 0, r: 6 }, { along: 16, across: 0, r: 6 }], null, { along: 14, across: 0 }).hit === 1);
check('landningen i rangens ram (RangeSession.rangeFrame): ett slag rakt ner mot mittballongen på övningsrangen poppar den', (() => {
  const tee = { x: 0, z: 150, rot: Math.PI }, t = B.targets('near')[1], w = RS.fromRangeFrame(tee, t.along, t.across);
  return B.judge(near, null, RS.rangeFrame(tee, w.x, w.z)).hit === 1;
})());

console.log('\n3. En spelare: fem slag, stjärnor och vågor');
let s = B.newRound([{ level: 'near' }], 'r1');
const at = i => ({ along: near[i].along, across: near[i].across });
const shot = (st, land) => B.applyShot(st, B.token(st), land);
let r = shot(s, at(0));
check('första slaget poppar röd: 1 stjärna', r.result.hit === 0 && r.result.stars === 1 && r.state.players[0].stars === 1 && r.result.next === 0);
check('applyShot ändrar inte det gamla läget', s.taken === 0 && s.players[0].stars === 0);
s = r.state;
r = shot(s, { along: 50, across: 30 });
check('en miss förbrukar slaget och ger 0 stjärnor', r.result.hit === null && r.result.stars === 0 && r.state.taken === 2);
s = r.state;
s = shot(s, at(1)).state;
r = shot(s, at(2));
check('alla tre poppade: en ny våg med alla tre uppe igen', r.result.newWave && r.state.players[0].popped.every(p => !p) && r.state.players[0].wave === 2 && r.state.players[0].stars === 6);
s = r.state;
r = shot(s, at(2));
check('femte slaget avslutar rundan', r.result.done && r.state.done && r.result.next === null && r.state.players[0].stars === 9 && r.state.players[0].shots.length === 5);
check('efter rundan räknas inget slag', B.applyShot(r.state, B.token(r.state), at(0)) === null && B.token(r.state) === null);

console.log('\n4. Exakt ett resultat per slag');
s = B.newRound([{ level: 'near' }], 'r2');
const tok = B.token(s);
r = B.applyShot(s, tok, at(0));
check('samma slag (samma token) en gång till ger inget nytt resultat', B.applyShot(r.state, tok, at(1)) === null);
check('ett slag utan landning ger inget resultat och turen står kvar', B.applyShot(s, tok, null) === null && B.turn(s) === 0 && s.taken === 0);
check('ett slag från en tidigare runda räknas inte', B.applyShot(s, 'r1:0', at(0)) === null);

console.log('\n5. Två spelare med olika nivåer');
s = B.newRound([{ level: 'near' }, { level: 'far' }], 'r3');
const far = B.targets('far');
check('spelare 1 börjar', B.turn(s) === 0);
r = shot(s, at(2));
check('efter ett slag är det spelare 2:s tur', r.result.next === 1 && B.turn(r.state) === 1);
s = r.state;
r = shot(s, { along: far[0].along, across: far[0].across });
check('spelare 2 slår mot sina egna ballonger (långt): poppar röd långt bort', r.result.player === 1 && r.result.hit === 0 && r.state.players[1].stars === 1 && r.state.players[0].stars === 3);
s = r.state;
r = shot(s, { along: far[0].along, across: far[0].across });
check('spelarnas ballonger är sina egna: spelare 1:s röda står kvar och landningen vid spelare 2:s röda poppar inget för spelare 1', r.result.player === 0 && r.result.hit === null && !r.state.players[0].popped[0]);
for (let i = 0; i < 7; i++) s = (r = shot(r.state, { along: 0, across: 0 })).state;
check('tio slag (fem var) avslutar rundan', r.state.done && r.state.players.every(p => p.shots.length === 5));
let st = B.standings(r.state);
check('flest stjärnor vinner', st.winner === 0 && st.order.join() === '0,1');
check('lika: ingen vinnare', B.standings(Object.assign({}, r.state, { players: [Object.assign({}, r.state.players[0], { stars: 2, pops: 1 }), Object.assign({}, r.state.players[1], { stars: 2, pops: 1 })] })).winner === null);
check('högst fyra spelare, okänd nivå blir nära', (() => { const x = B.newRound([{ level: 'x' }, {}, {}, {}, {}], 'r4'); return x.players.length === 4 && x.players[0].level === 'near'; })());
check('ingen spelare: ingen runda', B.newRound([], 'r5') === null);

console.log('\n6. En egen arena (karteditorn)');
check('zonens radie efter avståndet: 4 m nära, större längre bort, högst 12 m', B.radiusAt(10) === 4 && B.radiusAt(24) === 5 && B.radiusAt(70) === 8.5 && B.radiusAt(140) === 12 && B.radiusAt(200) === 12);
const own = { v: 1, targets: [{ along: 60, across: 10 }, { along: 20, across: -8 }, { along: 100, across: 0 }] };
check('en giltig arena läses, med tre ballonger', B.normalizeArena(own) && B.normalizeArena(own).targets.length === 3);
const ot = B.arenaTargets(own);
check('ballongerna sorteras efter avstånd: närmast röd 1 stjärna, längst bort blå 3', ot.map(t => t.along).join() === '20,60,100' && ot.map(t => t.points).join() === '1,2,3' && ot[0].color === B.COLORS[0] && ot[2].r === B.radiusAt(100));
const pts = own.targets;
check('en ballong kan inte stå utanför arenan', B.checkPlacement(pts, 0, { along: 150, across: 0 }) === 'outside' && B.checkPlacement(pts, 0, { along: 60, across: 31 }) === 'outside' && B.checkPlacement(pts, 0, { along: 9, across: 0 }) === 'outside');
check('...eller så nära en annan att zonerna kommer inom 3 m', B.checkPlacement(pts, 0, { along: 25, across: -8 }) === 'close' && B.checkPlacement(pts, 0, { along: 40, across: -8 }) === null);
check('...och en ballong får stå där den står (den jämförs inte med sig själv)', B.checkPlacement(pts, 1, pts[1]) === null);
check('zonen når aldrig utslaget: närmast 10 m ut med radie 4 (6 m fritt)', B.checkPlacement([], 0, { along: 10, across: 0 }) === null && 10 - B.radiusAt(10) >= B.TEE_CLEAR);
check('en arena som bryter mot en regel används inte (två ballonger på varandra, fel antal, inte tal)', B.normalizeArena({ targets: [{ along: 20, across: 0 }, { along: 21, across: 0 }, { along: 90, across: 0 }] }) === null &&
  B.normalizeArena({ targets: pts.slice(0, 2) }) === null && B.normalizeArena({ targets: [{ along: '20', across: 0 }, pts[1], pts[2]] }) === null && B.normalizeArena(null) === null);
check('de färdiga nivåerna går att bygga vidare på (giltiga som egna arenor)', B.LEVEL_KEYS.every(l => B.normalizeArena(B.presetArena(l)) !== null));
s = B.newRound([{ level: 'custom', arena: own }, { level: 'near' }], 'r6');
check('en runda på egen arena: spelaren har arenans ballonger, den andra sin nivå', s.players[0].level === 'custom' && s.players[0].targets.map(t => t.along).join() === '20,60,100' && s.players[1].targets.length === 3 && s.players[1].level === 'near');
r = B.applyShot(s, B.token(s), { along: 60, across: 10 });
check('ett slag i den egna mittballongen poppar den: 2 stjärnor', r.result.hit === 1 && r.result.stars === 2);
own.targets[1].along = 25;
check('rundans ballonger står kvar om arenan ändras under rundan', r.state.players[0].targets[0].along === 20);
check('en ogiltig egen arena blir nära', B.newRound([{ level: 'custom', arena: { targets: [] } }], 'r7').players[0].level === 'near');

const re = B.newRound([{ level: 'near' }, { level: 'far' }], 'r8', 1), re1 = B.applyShot(re, B.token(re), { along: 60, across: -14 });
check('returmatch: spelare 2 börjar mot sina egna ballonger, sedan spelare 1', B.turn(re) === 1 && re1.result.player === 1 && re1.result.hit === 0 && re1.result.next === 0, re1);
check('ensam börjar alltid spelare 1', B.turn(B.newRound([{ level: 'near' }], 'r9', 1)) === 0);

console.log(failed ? '\n❌ ' + failed + ' check(s) failed' : '\nAll checks passed');
process.exit(failed ? 1 : 0);
