/**
 * Plikt och lättnad: var bollen får släppas (arcade-relief.js, ingen webbläsare), var bollen är OB eller i vattnet (physics.js) och hur
 * spelet använder det (arcade-rules.js, arcade.html).
 *   - sidodroppning: inom två klubblängder, inte närmare hålet (bara 5 cm avrundning), inte i vatten eller OB
 *   - bakåt på linjen: bakom referenspunkten på linjen från hålet (vatten, ospelbar, +2 ut ur bunkern)
 *   - ospelbar i bunker: +1 i samma bunker (två klubblängder eller bakåt på linjen); +2 bakåt på linjen utanför bunkern (en annan bunker går bra)
 *   - lokalregel E-5 (OB, +2): mellan linjerna från hålet genom där bollen gick ut och genom närmaste fairway
 *   - OB avgörs där bollen stannar; en boll som skimmar över vattnet och stannar på land är inte i vattnet
 * Run: node tests/test_relief.js
 */
const fs = require('fs');
const path = require('path');
const Relief = require('../arcade-relief.js');
const words = require('./load_i18n.js')({ golf_os_lang: 'en' });
// checkDrop gives the text's key and its numbers: the checks below read what an English player is shown
const R = Object.assign({}, Relief, { checkDrop: o => { const no = Relief.checkDrop(o); return no && words.tv(no.key, no.vars && { d: no.vars.m + ' m' }); } });
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
let failed = 0;
function check(name, ok, detail) {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (ok || !detail ? '' : '  ' + detail));
  if (!ok) failed++;
}

const ref = { x: 0, z: 0 }, flag = { x: 0, z: -100 };   // hålet ligger åt -z; bakåt på linjen är +z
const lat = (drop, extra) => R.checkDrop(Object.assign({ ref, flag, drop, surface: 'FAIRWAY' }, extra || {}));

console.log('Sidodroppning (vatten, ospelbar)');
check('en droppning 2 m från bollen, åt sidan, är godkänd', lat({ x: 2, z: 0 }) === null, lat({ x: 2, z: 0 }));
check('längre bort än två klubblängder (2,5 m) är inte godkänt', /Too far away/.test(lat({ x: 4, z: 0 }) || ''));
check('närmare hålet än bollen är inte godkänt, inte heller 0,3 m närmare (förut fick man 0,5 m)', /closer to the hole/.test(lat({ x: 0, z: -2 }) || '') && /closer to the hole/.test(lat({ x: 0, z: -0.3 }) || ''));
check('i vatten eller OB är inte godkänt', /in the water/.test(lat({ x: 1, z: 0 }, { surface: 'WATER' }) || '') && /OB/.test(lat({ x: 1, z: 0 }, { surface: 'OB' }) || ''));

console.log('Bakåt på linjen');
const back = (drop, extra) => R.checkDrop(Object.assign({ ref, flag, drop, surface: 'FAIRWAY', mode: 'line' }, extra || {}));
check('10 m bakom referenspunkten på linjen: godkänt', back({ x: 0, z: 10 }) === null, back({ x: 0, z: 10 }));
check('framför referenspunkten (närmare hålet) är inte godkänt', /behind the ball/.test(back({ x: 0, z: -5 }) || ''));
check('3 m vid sidan av linjen är inte godkänt', /on the line/.test(back({ x: 3, z: 10 }) || ''));

console.log('Ospelbar i bunker');
const twoBunkers = (x, z) => (x >= 1.2 && x <= 2.2 ? 'FAIRWAY' : 'SAND');   // en 1 m bred remsa gräs mellan bunkrarna
check('+1 i bunker: en droppning i bunkern är godkänd', lat({ x: 1, z: 1 }, { surface: 'SAND', mustBeIn: 'SAND' }) === null);
check('+1 i bunker: en droppning utanför bunkern är inte godkänd (det kostar två slag)', /bunker/.test(lat({ x: 1, z: 1 }, { surface: 'FAIRWAY', mustBeIn: 'SAND' }) || ''));
check('+1 i bunker: en droppning i bunkern bredvid (med gräs emellan) är inte godkänd', /same bunker/.test(lat({ x: 2.4, z: 0 }, { surface: 'SAND', mustBeIn: 'SAND', surfaceAt: twoBunkers }) || ''));
check('och en droppning i samma bunker är godkänd', lat({ x: 1, z: 0.5 }, { surface: 'SAND', mustBeIn: 'SAND', surfaceAt: twoBunkers }) === null);
const allSand = () => 'SAND';
check('+1 bakåt på linjen i bunkern: godkänt i samma bunker', back({ x: 0, z: 2 }, { surface: 'SAND', mustBeIn: 'SAND', surfaceAt: allSand }) === null);
check('+1 bakåt på linjen i bunkern: utanför bunkern inte godkänt', /bunker/.test(back({ x: 0, z: 8 }, { surface: 'FAIRWAY', mustBeIn: 'SAND', surfaceAt: allSand }) || ''));

const line = (drop, surface, surfaceAt) => R.checkDrop({ ref, flag, drop, surface: surface || 'FAIRWAY', mode: 'line', mustBeOutOf: 'SAND', surfaceAt });
check('+2: bakåt på linjen, 10 m bakom bollen, utanför bunkern: godkänt', line({ x: 0, z: 10 }) === null, line({ x: 0, z: 10 }));
check('+2: en bit vid sidan om linjen (1 m) är godkänt, 3 m vid sidan är det inte', line({ x: 1, z: 10 }) === null && /on the line/.test(line({ x: 3, z: 10 }) || ''));
check('+2: framför bollen (närmare hålet) är inte godkänt', /behind the ball/.test(line({ x: 0, z: -5 }) || ''));
check('+2: längre bak än 60 m är inte godkänt', /Too far back/.test(line({ x: 0, z: 70 }) || ''));
check('+2: på linjen men kvar i bollens bunker är inte godkänt', /outside the bunker/.test(line({ x: 0, z: 3 }, 'SAND', allSand) || '') && /outside the bunker/.test(line({ x: 0, z: 3 }, 'SAND') || ''));
const bunkerBehind = (x, z) => (z < 3 ? 'SAND' : z < 6 ? 'FAIRWAY' : 'SAND');   // bollens bunker, gräs, en annan bunker längre bak
check('+2: en annan bunker längre bak på linjen är godkänd (bara bollens egen bunker är förbjuden)', line({ x: 0, z: 8 }, 'SAND', bunkerBehind) === null, line({ x: 0, z: 8 }, 'SAND', bunkerBehind));
check('+2: i vatten är inte godkänt', /in the water/.test(line({ x: 0, z: 10 }, 'WATER') || ''));
check('+2 utan hål (ingen linje) ger ett svar i stället för att krascha', /No line/.test(R.checkDrop({ ref, flag: null, drop: { x: 0, z: 5 }, surface: 'FAIRWAY', mode: 'line' }) || ''));

console.log('Lokalregel E-5 (OB)');
// hålet i (0,-100); bollen gick ut till höger i (30, 0); fairway är remsan |x| <= 10
const fairway = (x, z) => (Math.abs(x) <= 10 ? 'FAIRWAY' : x > 30 ? 'OB' : 'ROUGH');
const out = { x: 30, z: 0 };
const fwRef = R.fairwayReference(out, flag, fairway);
const rOut = Math.hypot(out.x - flag.x, out.z - flag.z);
check('fairwaypunkten är fairway, närmast bollen och inte närmare hålet än den', !!fwRef && fairway(fwRef.x, fwRef.z) === 'FAIRWAY' && Math.abs(fwRef.x - 10) < 1.1 &&
  Math.hypot(fwRef.x - flag.x, fwRef.z - flag.z) >= rOut - 0.06, JSON.stringify(fwRef));
check('ingen fairway inom räckhåll: null (bara bollens linje gäller då)', R.fairwayReference(out, flag, () => 'ROUGH') === null);
const e5 = (drop, surface) => R.checkDrop({ ref: out, flag, drop, surface: surface || 'ROUGH', mode: 'e5', fairwayRef: fwRef });
check('mellan linjerna, lite bakom: godkänt', e5({ x: 20, z: 5 }) === null, e5({ x: 20, z: 5 }));
check('på fairway, vid fairwaypunkten: godkänt', e5({ x: fwRef.x, z: fwRef.z + 1 }, 'FAIRWAY') === null, e5({ x: fwRef.x, z: fwRef.z + 1 }, 'FAIRWAY'));
check('två klubblängder utanför bollens linje: godkänt, fem meter utanför: inte', e5({ x: 32, z: 1 }) === null && /between the two blue lines/.test(e5({ x: 36, z: 4 }) || ''));
check('närmare hålet än där bollen gick ut: inte godkänt', /closer to the hole/.test(e5({ x: 20, z: -10 }) || ''));
check('på andra sidan fairway: inte godkänt', /between the two blue lines/.test(e5({ x: -15, z: 5 }) || ''));
check('i bunker: inte godkänt (E-5-området ligger i allmänna området)', /bunker/.test(e5({ x: 20, z: 5 }, 'SAND') || '') && e5({ x: 20, z: 5 }, 'WASTE') === null);
check('på green, i vatten eller OB: inte godkänt', /putting green/.test(e5({ x: 20, z: 5 }, 'GREEN') || '') && /OB/.test(e5({ x: 20, z: 5 }, 'OB') || '') && /in the water/.test(e5({ x: 20, z: 5 }, 'WATER') || ''));

console.log('OB och vatten avgörs där bollen stannar (physics.js)');
global.window = global.window || { GREEN_STIMP: 10, matchSettings: {} };
require('../physics.js');
const GP = global.window.GolfPhysics;
function fly(typeAt, speed, launch, spin) {
  const env = { getTerrainAt: (x, y) => ({ z: 0, normal: [0, 0, 1], type: typeAt(x, y) }), checkCollisionCallback: () => null, wind: [0, 0, 0], temperatureC: 15 };
  const log = console.log; console.log = function () {};
  try { return GP.simulateFlight({ startPos: [0, 0, 0.3], azimDeg: 0, spinAxisDeg: 0, ballSpeedMph: speed, launchAngleDeg: launch, totalSpinRpm: spin, isLiveData: false, isTeeShot: true }, env); }
  finally { console.log = log; }
}
const base = fly(() => 'FAIRWAY', 100, 14, 4000);
const endY = r => r.path[r.path.length - 1].y;
const landY = r => { for (const q of r.path) if (q.phase && q.phase !== 'flight') return q.y; return null; };
const carry = landY(base);
check('referensslaget landar och rullar ut på fairway', carry > 50 && endY(base) > carry + 3, carry + ' ' + endY(base));
// OB bara precis där bollen landar: den studsar och rullar vidare in på banan igen
const obStrip = fly((x, y) => (y > carry - 2 && y < carry + 2 ? 'OB' : 'FAIRWAY'), 100, 14, 4000);
check('en boll som landar i OB och rullar tillbaka in på banan är i spel', obStrip.metrics.finalTerrainType !== 'OB' && endY(obStrip) > carry + 2,
  obStrip.metrics.finalTerrainType + ' ' + endY(obStrip).toFixed(1));
// OB efter landningen: bollen rullar ut och stannar där
const obAfter = fly((x, y) => (y > carry + 1 ? 'OB' : 'FAIRWAY'), 100, 14, 4000);
check('en boll som rullar ut och stannar i OB är OB', obAfter.metrics.finalTerrainType === 'OB', obAfter.metrics.finalTerrainType);
const obAll = fly((x, y) => (y > carry - 5 ? 'OB' : 'FAIRWAY'), 100, 14, 4000);
check('en boll som landar och stannar i OB är OB', obAll.metrics.finalTerrainType === 'OB', obAll.metrics.finalTerrainType);
const water = fly((x, y) => (y > carry - 5 ? 'WATER' : 'FAIRWAY'), 100, 14, 4000);
check('en boll som landar i vattnet är i vattnet', water.metrics.finalTerrainType === 'WATER' && water.metrics.inWater === true, water.metrics.finalTerrainType);
const green = fly((x, y) => (y > carry + 8 ? 'ROUGH' : 'GREEN'), 100, 14, 4000);
check('annars är finalTerrainType fortfarande nedslagsunderlaget (landar på green, rullar in i rough)', green.metrics.finalTerrainType === 'GREEN', green.metrics.finalTerrainType);

console.log('Spelet använder det');
const rules = read('arcade-rules.js'), html = read('arcade.html');
const code = rules.replace(/\/\/.*$/gm, '');
check('arcade.html laddar arcade-relief.js före arcade-rules.js', html.indexOf('arcade-relief.js') > 0 && html.indexOf('arcade-relief.js') < html.indexOf('arcade-rules.js'));
check('droppningens kontroller kommer från ReliefRules.checkDrop (inga egna kopior)', /ReliefRules\.checkDrop\(|RR\.checkDrop\(/.test(rules) && !/Too far away/.test(rules) && !/Cannot drop closer/.test(rules));
check('droppen provas mot marken mellan bollen och droppen (samma bunker)', /surfaceAt: surfaceAt/.test(rules));
check('en bekräftad droppning skriver inte över prevPos (en mulligan efter droppen spelar om slaget varifrån det slogs)', !/prevPos\s*=\s*\{\s*x:\s*dropX/.test(code));
check('bollen läggs på marken efter en droppning (bollradien, inte 10 cm över)', /BALL_REST = 0\.0213/.test(rules) && !/\+ 0\.1;/.test(code));
check('ospelbar boll: ett val med Avbryt, plikten räknas först när ett alternativ väljs (inget window.confirm)', !/window\.confirm/.test(code) && /relief-opt-cancel/.test(rules) && /p\.penaltyStrokes \+= penalty/.test(rules));
check('ospelbar utanför bunker: spela om, två klubblängder, bakåt på linjen (+1)', /relief-opt-stroke/.test(rules) && /label: T\('pl_un_2'\), pick: drop\(1, \{\}\)/.test(rules) && /2 CLUB LENGTHS \(\+1\)/.test(words.t('pl_un_2')) && /label: T\('pl_un_line'\), pick: drop\(1, \{ mode: 'line' \}\)/.test(rules));
check('ospelbar i bunker: två klubblängder och bakåt på linjen i bunkern (+1), bakåt på linjen utanför (+2)',
  /drop\(1, \{ mustBeIn: 'SAND' \}\)/.test(rules) && /drop\(1, \{ mode: 'line', mustBeIn: 'SAND' \}\)/.test(rules) && /drop\(2, \{ mode: 'line', mustBeOutOf: 'SAND' \}\)/.test(rules));
check('inte ospelbar innan spelaren slagit ut, och inte medan turen avgörs (bollen låst: ett väntande turbyte skulle flytta turen med valet öppet)', /p\.strokes > 0/.test(rules) && /!window\._pendingDrop && !window\.ballLocked;/.test(rules));
check('en droppning kan avbrytas (knapp), och då går man tillbaka till valet', /btn-cancel-drop/.test(rules) && /onCancel: function \(\) \{ window\.showPenaltyDecision\(type\); \}/.test(rules));
check('vatten: spela om, sidodroppning och bakåt på linjen', /penalty-btn-rehit/.test(rules) && /penalty-btn-drop/.test(rules) && /penalty-btn-line/.test(rules));
check('OB: E-5 (+2) utom i turnering, och i turnering slag och distans direkt', /penalty-btn-e5/.test(rules) && /tournamentMode/.test(rules) && /penaltyType === 'OB' && window\.matchSettings && window\.matchSettings\.tournamentMode/.test(html));
check('mulligan och rehit sätter spelaren på tur via switchTurnTo (puttläge, kamera, sikte nollställs) och mulligan stänger plikt-rutan',
  /\n    function switchTurnTo\(idx\)/.test(html) && !/window\.switchTurnTo\s*=/.test(html) && /resumeTurn\(lastIdx\)/.test(rules) && /hideReliefChoice\(\);\s*\/\/ a water/.test(rules));
check('rehit gäller spelaren som är på tur (hans eget förra slag)', /if \(pu && pu\.prevPos && !pu\.penaltyResolved && !pu\.holedOut\) return up;/.test(rules));
check('bollen sjunker i rough räknat från marken (inte en gång till efter rehit eller OB)', /window\.ballMesh\.position\.y = ground \+ ballRadius - ballRadius \* sinkFactor;/.test(html));
check('ingångspunkten i vattnet / ut ur banan letas i varje punkt av banan', /window\.lastPointOutside = function/.test(rules) && /for \(let i = path\.length - 1; i >= 0; i--\)/.test(rules));

check('arcade-rules.js har ett eget scope (en funktion på toppnivå är window-egenskap: window.cancelPendingDrop = ... ersatte funktionen den anropade)',
  /\(function \(\) \{\s*const BALL_REST/.test(rules) && /\}\)\(\);\s*$/.test(rules));
check('arcade.html skriver inte över sina egna globala funktioner med en omslagsfunktion av samma namn', !/window\.(switchTurnTo|evaluateNextTurn) = function \(idx\) \{ \1\(/.test(html));

console.log(failed ? '\n' + failed + ' failed' : '\nall passed');
process.exit(failed ? 1 : 0);
