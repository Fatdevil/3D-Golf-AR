/**
 * Färgkriget (paint-core.js) med kända värden: planerna (nära, mellan, långt), en klick målar rutorna vars mitt den täcker och bara på planen,
 * en senare klick tar rutor från den andra, ett slag utanför målar inget men förbrukar turen, exakt ett resultat per slag (token), turer för
 * två, täckning, stjärnor ensam och vinnare. Run: node tests/test_paint_war.js
 */
const P = require('../paint-core.js');
let failed = 0;
function check(name, ok, detail) { console.log((ok ? 'PASS  ' : '❌ FAIL  ') + name + (ok ? '' : '  ' + JSON.stringify(detail))); if (!ok) failed++; }

console.log('1. Planerna');
const near = P.field('near');
check('nära: 5–35 m ner, 24 m bred, 720 rutor, klick med radie 5', near.along0 === 5 && near.along1 === 35 && near.nA === 30 && near.nC === 24 && near.r === 5);
check('mellan och långt ligger längre bort och har större klickar', P.field('middle').along0 > near.along0 && P.field('far').along0 > P.field('middle').along0 && P.field('far').r > P.field('middle').r && P.field('middle').r > near.r);
check('fem slag med full klick hinner inte måla hela planen på någon nivå (det finns alltid mer att ta)', P.LEVEL_KEYS.every(l => { const f = P.field(l); return 5 * Math.PI * f.r * f.r < 0.6 * f.nA * f.nC; }));
check('nära börjar 5 m från utslaget: ett toppat slag som landar på 6 m målar', P.splash(near, { along: 6, across: 0 }).length > 0);
check('okänd nivå ger ingen plan', P.field('moon') === null);

console.log('\n2. En klick');
const mid = P.splash(near, { along: 20, across: 0 });
check('mitt på planen: en rund klick med radie 5 (ungefär 78 rutor)', mid.length >= 76 && mid.length <= 84, mid.length);
const edge = P.splash(near, { along: 35, across: 0 });
check('precis på kanten: ungefär halva klicken, den del som ligger på planen', edge.length > mid.length * 0.4 && edge.length < mid.length * 0.6, edge.length);
check('långt utanför: ingenting', P.splash(near, { along: 60, across: 0 }).length === 0 && P.splash(near, { along: 20, across: 40 }).length === 0);
check('strax utanför kanten (3 m bortom): en bit av klicken når in', P.splash(near, { along: 38, across: 0 }).length > 0);
check('utan landning inget', P.splash(near, null) === null && P.splash(near, { along: NaN, across: 0 }) === null);
check('rutan räknas när dess mitt ligger inom radien', (() => { const k = P.splash(near, { along: 5.5, across: -11.5 }, 0.1); return k.length === 1 && k[0] === 0; })());

console.log('\n3. En spelare');
let s = P.newRound('near', 1, 'p1');
const shot = (st, land) => P.applyShot(st, P.token(st), land);
let r = shot(s, { along: 20, across: 0 });
check('första klicken: allt nytt, inget taget, täckning i procent', r.result.gained === mid.length && r.result.stolen === 0 && r.result.coverage[0].cells === mid.length && r.result.coverage[0].pct === Math.round(100 * mid.length / 720));
check('applyShot ändrar inte det gamla läget', s.taken === 0 && s.grid.every(o => o === -1));
s = r.state;
r = shot(s, { along: 20, across: 0 });
check('samma ställe igen: inget nytt (egen färg), men slaget räknas', r.result.gained === 0 && r.state.taken === 2);
s = r.state;
r = shot(s, { along: 80, across: 0 });
check('utanför planen: inget målat, besked "utanför", turen förbrukad', r.result.outside && r.result.gained === 0 && r.state.taken === 3);
s = r.state;
s = shot(s, { along: 10, across: -6 }).state;
r = shot(s, { along: 30, across: 6 });
check('femte slaget avslutar rundan', r.result.done && r.state.done && P.token(r.state) === null);
const st1 = P.standings(r.state);
check('ensam: ingen vinnare, stjärnor efter täckning', st1.winner === null && st1.stars === P.stars(st1.coverage[0].pct, 'near') && st1.stars >= 1, st1);
check('stjärnor nära: 15, 28 och 40 %', P.stars(14, 'near') === 0 && P.stars(15, 'near') === 1 && P.stars(28, 'near') === 2 && P.stars(40, 'near') === 3 && P.stars(90, 'near') === 3);
check('stjärnorna är lika svåra på varje plan: gränserna är samma andel av fem hela klickar (28, 52 och 74 %, högst 3 ifrån)', P.LEVEL_KEYS.every(l => {
  const f = P.field(l), most = 100 * 5 * Math.PI * f.r * f.r / (f.nA * f.nC);
  return P.STAR_PCT[l].every((p, i) => Math.abs(100 * p / most - [28, 52, 74][i]) <= 3);
}), P.STAR_PCT);
check('siktet: första slaget mitt på planen, sedan där det finns mest kvar; fem raka slag på siktet ger tre stjärnor på varje plan', P.LEVEL_KEYS.every(l => {
  const f = P.field(l);
  let x = P.newRound(l, 1, 'b');
  const first = P.bestSpot(x);
  if (first.along !== (f.along0 + f.along1) / 2 || first.across !== 0) return false;
  while (!x.done) { const b = P.bestSpot(x), y = shot(x, b); if (y.result.gained < 0.7 * Math.PI * f.r * f.r) return false; x = y.state; }
  return P.standings(x).stars === 3 && P.bestSpot(x) === null;
}));

console.log('\n4. Två spelare: ta rutor från varandra');
s = P.newRound('near', 2, 'p2');
r = shot(s, { along: 20, across: 0 });
check('spelare 1 målar, sedan spelare 2:s tur', r.result.player === 0 && r.result.next === 1);
s = r.state;
r = shot(s, { along: 22, across: 3 });
check('spelare 2 målar delvis över: rutor tas från spelare 1', r.result.player === 1 && r.result.stolen > 0 && r.result.gained > r.result.stolen &&
  r.result.coverage[0].cells === mid.length - r.result.stolen, r.result);
s = r.state;
for (let i = 0; i < 8; i++) s = shot(s, { along: 8 + i * 3, across: i % 2 ? 8 : -8 }).state;
check('tio slag (fem var) avslutar rundan', s.done && s.players.every(p => p.shots.length === 5));
const st2 = P.standings(s);
check('flest rutor vinner', st2.winner === st2.order[0] && st2.coverage[st2.order[0]].cells > st2.coverage[st2.order[1]].cells, st2);
check('lika många rutor: oavgjort', (() => { const x = P.newRound('near', 2, 'p3'); return P.standings(x).winner === null; })());

s = P.newRound('near', 2, 'p7', 1);
r = shot(s, { along: 20, across: 0 });
check('returmatch: spelare 2 börjar, sedan spelare 1, och båda får fem slag', P.turn(s) === 1 && r.result.player === 1 && r.result.next === 0 && (() => {
  let x = r.state; while (!x.done) x = shot(x, { along: 20, across: 0 }).state; return x.players.every(p => p.shots.length === 5) && P.standings(x).winner === 0; })());
check('ensam börjar alltid spelare 1', P.turn(P.newRound('near', 1, 'p8', 1)) === 0);

console.log('\n5. Exakt ett resultat per slag');
s = P.newRound('near', 1, 'p4');
const tok = P.token(s);
r = P.applyShot(s, tok, { along: 20, across: 0 });
check('samma token igen ger inget', P.applyShot(r.state, tok, { along: 10, across: 0 }) === null);
check('utan landning inget, turen står kvar', P.applyShot(s, tok, null) === null && s.taken === 0);
check('ett slag från en annan runda räknas inte', P.applyShot(s, 'p1:0', { along: 20, across: 0 }) === null);
s = P.newRound('near', 4, 'p9', 3);
check('fyra spelare: den fjärde börjar när den ska, sedan ettan, och alla får fem slag', (() => {
  const order = []; while (!s.done) { r = shot(s, { along: 20, across: 0 }); order.push(r.result.player); s = r.state; }
  return order.slice(0, 5).join() === '3,0,1,2,3' && s.players.every(p => p.shots.length === 5) && P.standings(s).order.length === 4; })());
check('högst fyra spelare, okänd nivå blir nära', P.newRound('x', 5, 'p5').players.length === 4 && P.newRound('x', 1, 'p6').level === 'near');

console.log(failed ? '\n❌ ' + failed + ' check(s) failed' : '\nAll checks passed');
process.exit(failed ? 1 : 0);
