/**
 * Ballongjaktens mätning (balloon-validate.js, tools/balloon-validation.js) med kända värden: en referens (carry, sidled) läggs ut längs slagets
 * sikte i rangens ram, spelets och LM:ns landning bedöms mot samma ballonger (samma ballong, olika, spelet poppar men inte LM, tvärtom, bara
 * längd), sammanställning per nivå, carryband och låga slag, loggen som CSV, och verktyget som matchar loggen mot LM-appens export.
 * Run: node tests/test_balloon_validation.js
 */
const BV = require('../balloon-validate.js');
const B = require('../balloon-core.js');
const tool = require('../tools/balloon-validation.js');
let failed = 0;
function check(name, ok, detail) { console.log((ok ? 'PASS  ' : '❌ FAIL  ') + name + (ok ? '' : '  ' + JSON.stringify(detail))); if (!ok) failed++; }
const near = (a, b, e) => Math.abs(a - b) < (e || 1e-6);

console.log('1. Siktets ram');
check('rakt ner: carry 30 och sidled 4 höger hamnar 29,73 m ner och 4 m höger', (() => { const p = BV.refLanding({ along: 1, across: 0 }, 30, 4); return near(p.along, Math.sqrt(900 - 16)) && near(p.across, 4); })());
check('siktet 90° höger: "rakt fram" blir höger i rangens ram, och "höger" blir bakåt', (() => { const p = BV.refLanding({ along: 0, across: 1 }, 10, 2); return near(p.along, -2) && near(p.across, Math.sqrt(96)); })());
check('toAim är omvändningen av refLanding för ett snett sikte', (() => {
  const aim = { along: 12, across: -6 }, p = BV.refLanding(aim, 20, -3), q = BV.toAim(aim, p);
  return near(Math.hypot(q.down, q.side), 20) && near(q.side, -3);
})());
check('utan sidled ingen landning (en längd placerar ingen boll)', BV.refLanding({ along: 1, across: 0 }, 30, null) === null);
check('utan sikte ingen landning', BV.refLanding(null, 30, 0) === null && BV.refLanding({ along: 0, across: 0 }, 30, 0) === null);

console.log('\n2. Samma ballong eller inte');
const T = B.targets('near');   // röd (12,-6) r4, gul (24,6) r5, blå (36,-4) r6
const row = (land, aim, extra) => Object.assign({ level: 'near', popped: '000', hit: null, aim_along: aim.along, aim_across: aim.across, land_along: land.along, land_across: land.across, launch_deg: 20, ball_speed_mph: 40 }, extra || {});
const atRed = { along: 12, across: -6 }, aimRed = { along: 12, across: -6 }, dRed = Math.hypot(12, 6);
let c = BV.compare(row(atRed, aimRed, { hit: 0 }), { carry_m: dRed, side_m: 0 });
check('båda mitt i röd: samma ballong, inget fel', c.category === 'agree_pop' && c.gameHit === 0 && c.refHit === 0 && near(c.dDown, 0, 0.01) && near(c.dSide, 0, 0.01), c);
c = BV.compare(row(atRed, aimRed, { hit: 0 }), { carry_m: dRed + 3, side_m: 0 });
check('LM 3 m längre: fortfarande i röd (r 4), spelet 3 m kortare', c.category === 'agree_pop' && near(c.dDown, -3, 0.01), c);
c = BV.compare(row(atRed, aimRed, { hit: 0 }), { carry_m: dRed + 6, side_m: 0 });
check('LM 6 m längre: utanför zonen, spelet poppar men inte LM', c.category === 'false_pop' && c.refHit === null, c);
c = BV.compare(row({ along: 24, across: 6 }, { along: 1, across: 0 }, { hit: 1 }), { carry_m: Math.hypot(12, 6), side_m: -6 });
check('spelet poppar gul, LM:s landning ligger i röd: olika ballonger', c.category === 'wrong_balloon' && c.gameHit === 1 && c.refHit === 0, c);
c = BV.compare(row({ along: 50, across: 30 }, aimRed), { carry_m: dRed, side_m: 0 });
check('spelet missar allt, LM poppar röd', c.category === 'missed_pop', c);
c = BV.compare(row({ along: 50, across: 30 }, aimRed), { carry_m: 60, side_m: 25 });
check('båda missar', c.category === 'agree_miss', c);
c = BV.compare(row(atRed, aimRed, { popped: '100', hit: null }), { carry_m: dRed, side_m: 0 });
check('en redan poppad ballong räknas inte för någon av dem', c.category === 'agree_miss', c);
c = BV.compare(row(atRed, aimRed, { hit: 0 }), { carry_m: dRed - 2, side_m: null });
check('bara carry (livevärdet från bryggan): bara längden jämförs, ingen ballong', c.category === 'length_only' && near(c.dCarry, 2, 0.01) && c.refHit === null, c);

console.log('\n3. Sammanställning');
const res = [
  BV.compare(row(atRed, aimRed, { hit: 0, launch_deg: 8 }), { carry_m: dRed, side_m: 0 }),
  BV.compare(row(atRed, aimRed, { hit: 0, launch_deg: 8 }), { carry_m: dRed + 6, side_m: 0 }),
  BV.compare(row({ along: 50, across: 30 }, aimRed, { level: 'near' }), { carry_m: dRed, side_m: 0 }),
  BV.compare(row({ along: 30, across: -9 }, { along: 1, across: 0 }, { level: 'middle', hit: 0 }), { carry_m: Math.hypot(30, 9), side_m: -9 }),
  BV.compare(row(atRed, aimRed, { hit: 0 }), { carry_m: dRed, side_m: null })
];
const s = BV.summary(res);
check('alla: 4 med sidled, 2 fel (false_pop och missed_pop), 50 %, en bara längd', s.all.n === 4 && s.all.wrong === 2 && s.all.wrongRate === 0.5 && s.all.lengthOnly === 1, s.all);
check('per nivå: nära 3 med sidled (1 bara längd), mellan 1', s.byLevel.near.n === 3 && s.byLevel.near.lengthOnly === 1 && s.byLevel.middle.n === 1 && s.byLevel.middle.wrong === 0, s.byLevel);
check('per LM-carry: 0–20 m och 20–40 m', s.byBand.map(b => b.band + ':' + (b.n + b.lengthOnly)).join() === '0–20 m:4,20–40 m:1', s.byBand);
check('låga slag (under 12°) för sig: två, ett fel', s.low.n === 2 && s.low.wrong === 1, s.low);
check('loggens besked mot regeln: allt stämmer', s.logMismatch === 0, s.logMismatch);
check('en logg vars besked inte stämmer med regeln räknas', BV.summary([BV.compare(row(atRed, aimRed, { hit: 2 }), { carry_m: dRed, side_m: 0 })]).logMismatch === 1);

console.log('\n4. Loggen som CSV');
const logRows = [
  { t: 1, round: 'bhA', level: 'near', player: 0, shot: 1, popped: '000', hit: 0, aim_along: 0.894, aim_across: -0.447, land_along: 12.4, land_across: -5.8, game_carry_m: 13.7, game_side_m: 0.2,
    ball_speed_mph: 38.5, launch_deg: 22.1, spin_rpm: 6100, spin_axis_deg: 1.5, hla_deg: -0.8, club_speed_mph: 30, measured: ['ballSpeedMph', 'launchAngleDeg'], estimated: ['spinAxisDeg'],
    lm_shot_number: 7, device: 'Open, Connect', lm_carry_m: 14.1, physics: 'v3' }
];
const csv = BV.toCSV(logRows), back = BV.parseLog(csv);
check('skrivs och läses tillbaka lika (listor, text med komma, tal)', !back.refused && back.rows.length === 1 && back.rows[0].level === 'near' && back.rows[0].popped === '000' && back.rows[0].hit === 0 &&
  back.rows[0].measured.join() === 'ballSpeedMph,launchAngleDeg' && back.rows[0].device === 'Open, Connect' && back.rows[0].lm_carry_m === 14.1 && back.rows[0].lm_shot_number === 7, back);
check('en annan fil (fel rubriker) avvisas', BV.parseLog('Shot,Carry\n1,2\n').refused === 'not_a_balloon_log' && BV.parseLog('').refused === 'empty_file');

console.log('\n4b. Egen arena och äldre loggar');
const ownRow = row({ along: 60, across: 10 }, { along: 60, across: 10 }, { level: 'custom', targets: '20:-8;60:10;100:0', hit: 1 });
c = BV.compare(ownRow, { carry_m: Math.hypot(60, 10), side_m: 0 });
check('ett slag på en egen arena bedöms mot arenans ballonger (targets-kolumnen): mittballongen', c.category === 'agree_pop' && c.gameHit === 1 && c.refHit === 1, c);
const oldCsv = BV.COLUMNS.filter(k => k !== 'targets').join(',') + '\n' + BV.COLUMNS.filter(k => k !== 'targets').map(k => k === 'level' ? 'near' : (k === 'popped' ? '000' : '')).join(',') + '\n';
check('en logg från före karteditorn (utan targets-kolumnen) läses ändå', (() => { const x = BV.parseLog(oldCsv); return !x.refused && x.rows.length === 1 && x.rows[0].level === 'near'; })());

console.log('\n5. Verktyget: loggen mot launch monitorns export');
const YD = 1.09361;
const L = (i, o) => Object.assign({ t: i, round: 'bhA', level: 'near', player: 0, shot: i, popped: '000', hit: null, aim_along: 1, aim_across: 0, land_along: 0, land_across: 0, game_carry_m: null, game_side_m: null,
  ball_speed_mph: 30 + i * 5, launch_deg: 20, spin_rpm: 6000, spin_axis_deg: 0, hla_deg: 0, club_speed_mph: null, measured: [], estimated: [], lm_shot_number: i, device: 'x', lm_carry_m: null, physics: 'v3' }, o);
const log = BV.toCSV([
  L(1, { land_along: 12, land_across: -6, hit: 0 }),                       // spelet: röd. LM: röd
  L(2, { land_along: 24, land_across: 6, hit: 1 }),                        // spelet: gul. LM: 10 m kort, ingen
  L(3, { land_along: 40, land_across: 20, lm_carry_m: 30 }),               // ingen rad i exporten: bara livevärdets längd
]);
const yd = m => (m * YD).toFixed(1);
const exportCsv = 'Shot,Ball Speed (mph),Launch Angle,Spin Rate,Launch Direction,Carry Distance (yds),Carry Deviation (yds)\n' +
  '1,35.0,20.0,6000,0.0,' + yd(Math.hypot(12, 6)) + ',' + yd(6) + ' L\n' +
  '2,40.0,20.0,6000,0.0,' + yd(Math.hypot(14, 6)) + ',' + yd(6) + ' R\n' +
  '9,99.0,10.0,3000,0.0,100,0\n';
const r = tool.run(log, exportCsv, {});
check('två rader matchade mot loggen, en utan motsvarighet', !r.refused && r.matched === 2 && r.unmatched.length === 1 && r.unmatched[0].reason === 'no_candidate', { refused: r.refused, matched: r.matched, unmatched: r.unmatched });
check('slag 1 samma ballong, slag 2 spelet poppar men inte LM, slag 3 bara längd', r.results[0].category === 'agree_pop' && r.results[1].category === 'false_pop' && r.results[2].category === 'length_only' &&
  near(r.results[2].dCarry, Math.hypot(40, 20) - 30, 0.01), r.results.map(x => x && x.category));
check('rapporten nämner andelen fel och att LM:s carry är en modell', /fel ballong-beslut: 1 av 2 \(50 %\)/.test(tool.report(r)) && /egen modell/.test(tool.report(r)));
check('utan export: bara livevärdena jämförs', (() => { const x = tool.run(log, null, {}); return !x.refused && x.matched === 0 && x.results.filter(Boolean).length === 1 && x.summary.all.n === 0 && x.summary.all.lengthOnly === 1; })());
check('en export utan enhet på carry avvisas (ingen gissning), med --unit läses den', tool.run(log, 'Ball Speed,Launch Angle,Spin Rate,Carry\n35,20,6000,14\n', {}).refused === 'export: unknown_distance_unit' &&
  !tool.run(log, 'Ball Speed,Launch Angle,Spin Rate,Carry\n35,20,6000,14\n', { unit: 'm' }).refused);

console.log(failed ? '\n❌ ' + failed + ' check(s) failed' : '\nAll checks passed');
process.exit(failed ? 1 : 0);
