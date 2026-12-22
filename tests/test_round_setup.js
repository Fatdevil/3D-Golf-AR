/**
 * Rundans startdialog (Round Setup) och namnet som resultatet sparas under.
 * 1. arcade-auth.js resultName(): det inskrivna namnet gäller; ett orört "Spelare 1" / "Player 1" blir kontots namn (bara plats 0).
 * 2. Sidorna: båda använder samma formulär (round-setup.js), och namnen går in som värden, inte som HTML.
 * 3. Överlämningen från mobilsidan: samma nyckel i båda sidorna, och bara när valen gäller den banan.
 * 4. round-setup.js: spelformerna, texterna som skrivs ur reglerna (svenska / engelska, fot / meter), det som är ovanligt, och namnen.
 * 5. Banans tee till dialogen (collections-core.js teesOf).
 * Formuläret självt, utseendet på smala skärmar och tangentbordet provas i webbläsaren (tests/smoke/shot-shape-smoke.js, "round setup").
 * Run: node tests/test_round_setup.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let failed = 0;
function check(name, ok, detail) {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (ok || detail === undefined ? '' : '  ' + JSON.stringify(detail)));
  if (!ok) failed++;
}
const read = function (f) { return fs.readFileSync(path.join(__dirname, '..', f), 'utf8'); };

console.log('1. Namnet på topplistan');
function auth(user, stored) {
  const box = { window: {}, console: console, localStorage: { getItem: function () { return stored === undefined ? null : stored; }, setItem: function () {} } };
  vm.runInNewContext(read('arcade-auth.js'), box);
  box.window.GolfAuth.user = user;
  return box.window.GolfAuth;
}
const golfer = auth({ display_name: 'Golfer' }), kim = auth({ display_name: 'Kim Bana' }), none = auth(null);
check('det inskrivna namnet gäller, också när kontot har ett namn', golfer.resultName('Anna', 0) === 'Anna' && kim.resultName(' Anna ', 0) === 'Anna');
check('ett orört eller tomt namn på plats 0 blir kontots namn', kim.resultName('Player 1', 0) === 'Kim Bana' && kim.resultName('', 0) === 'Kim Bana' && golfer.resultName('Player 1', 0) === 'Golfer');
check('också på svenska: ett orört "Spelare 1"', kim.resultName('Spelare 1', 0) === 'Kim Bana' && kim.resultName('Spelare 2', 1) === 'Spelare 2' && kim.resultName('Spelare 2', 0) === 'Spelare 2');
check('en gäst får aldrig kontots namn', kim.resultName('Player 2', 1) === 'Player 2' && kim.resultName('', 1) === 'Player 2' && kim.resultName('Bo', 1) === 'Bo');
check('utan konto: det inskrivna, annars Player 1', none.resultName('Anna', 0) === 'Anna' && none.resultName(undefined, 0) === 'Player 1');
const long = auth({ display_name: 'Alexandra Testarsson-Bana' });
check('ett långt kontonamn som mobilsidan kortat till 16 tecken sparas helt', long.resultName('Alexandra Testarsson-Bana'.slice(0, 16), 0) === 'Alexandra Testarsson-Bana' && long.resultName('Alex', 0) === 'Alex');
check('ownName(): kontots namn, annars det sparade, och tomt så länge det är förvalet', kim.ownName() === 'Kim Bana' && golfer.ownName() === '' && none.ownName() === '' && auth(null, 'Kim').ownName() === 'Kim' && auth(null, 'Golfer').ownName() === '');

console.log('\n2. Sidorna');
const arcade = read('arcade.html'), mobile = read('arcade_mobile.html'), hub = read('arcade_mobile_hub.html'), result = read('arcade-round-result.js');
check('båda spelsidorna sparar under resultName()', /GolfAuth\.resultName\(pl\.name, pi\)/.test(result) && /GolfAuth\.resultName\(pl\.name, seat\)/.test(mobile));
const form = read('round-setup.js');
check('dator och mobil har samma formulär', [arcade, hub].every(function (h) { return /RoundSetup\.create\(/.test(h) && h.indexOf('i18n.js') < h.indexOf('src="round-setup.js') && h.indexOf('src="arcade-round-config.js') < h.indexOf('src="round-setup.js'); }));
check('ett namn går in som värde i raden, inte i HTML (ett citattecken förstör inte raden)', /put\('setup-name-', nameOf\(i\)\)/.test(form) && !/innerHTML[^;]*nameOf/.test(form));
check('mobilsidans spelare 1 börjar med kontots namn', /ownName: \(\) => \{ try \{ const n = localStorage\.getItem\('golf_os_display_name'\)/.test(hub));

console.log('\n3. Överlämningen från mobilsidan');
const RC = require('../arcade-round-config.js');
check('en nyckel för båda sidorna', typeof RC.HANDOVER_KEY === 'string' && /RoundConfig\.save\(sessionStorage, window\.RoundConfig\.HANDOVER_KEY, cfg\)/.test(mobile) && /RoundConfig\.takeOver\(sessionStorage, new URLSearchParams\(window\.location\.search\)\)/.test(arcade));
check('mobilsidan laddar rundkonfigurationen före sitt skript', mobile.indexOf('arcade-round-config.js') > 0 && mobile.indexOf('arcade-round-config.js') < mobile.indexOf('async function initMobileArcade'));
const cfg = RC.fromMatchSettings({ gimmeDist: 20, autoPutt: 'OFF', autoConcede: 99 }, [{ name: 'Anna', color: '#ef4444' }, { name: 'Bo', color: '#3b82f6' }], { code: 'abc' });
check('mobilens val blir en konfiguration: spelare, gimme och auto-putt; resten är förval', cfg && cfg.course.code === 'ABC' && cfg.players.map(function (p) { return p.name; }).join() === 'Anna,Bo' && cfg.rules.gimmeDist === 20 &&
  cfg.rules.autoPutt === 'OFF' && cfg.rules.autoConcede === 99 && cfg.rules.mulligans === true && cfg.conditions.windStrength === 0, cfg);

console.log('\n4. Formuläret');
const box = { console: { log: function () {}, warn: function () {} }, document: { addEventListener: function () {}, querySelectorAll: function () { return []; }, documentElement: {} }, CustomEvent: function () {},
  localStorage: { d: {}, getItem: function (k) { return k in this.d ? this.d[k] : null; }, setItem: function (k, v) { this.d[k] = String(v); } }, addEventListener: function () {}, dispatchEvent: function () {} };
box.window = box; box.globalThis = box;
vm.createContext(box);
['i18n.js', 'arcade-round-config.js', 'round-setup.js'].forEach(function (f) { vm.runInContext(read(f), box, { filename: f }); });
const RS = box.RoundSetup, NC = function (o) { return box.RoundConfig.normalize(Object.assign({ v: 1 }, o)); };
const of = function (style, more) { const s = RS.STYLES[style]; return NC({ ruleset: s.ruleset, rules: Object.assign({}, s.rules, more), conditions: {} }); };
check('varje spelform läses tillbaka som sig själv, och tävlingens regler ryms i dess gränser', ['relaxed', 'quick', 'tournament'].every(function (k) { return RS.styleOf(of(k)) === k; }) &&
  JSON.stringify(of('tournament').rules) === JSON.stringify(Object.assign({}, RS.STYLES.tournament.rules, { autoConcede: 99 })));
check('första gången: avslappnat, en spelare, vindstilla', RS.styleOf(RS.firstTime()) === 'relaxed' && RS.firstTime().players.length === 1 && RS.summary(RS.firstTime(), 1, true) === '1 spelare, avslappnat, vindstilla', RS.summary(RS.firstTime(), 1, true));
box.useMeters = false;
check('texten säger det som gäller', RS.describe(of('relaxed'), 1, true) === 'Du puttar själv med siktlinje och lutning. Omslag är tillåtna. Puttar under 10 fot skänks.' &&
  RS.describe(of('relaxed', { gimmeDist: 6, puttAssist: 'OFF', mulligans: false, autoConcede: 3 }), 2, true) === 'Ni puttar själva utan putthjälp. Inga omslag. Puttar under 6 fot skänks. Högst par + 3 på ett hål.', RS.describe(of('relaxed'), 1, true));
check('snabbt: spelet puttar, och skänkta puttar nämns inte', /^Spelet puttar åt er\./.test(RS.describe(of('quick'), 3, true)) && !/skänks/.test(RS.describe(of('quick'), 3, true)));
check('mobilens egen spelare: bara det den har (inga omslag, ingen hjälp, ingen vind)', RS.describe(of('relaxed'), 2, false) === 'Ni puttar själva. Puttar under 10 fot skänks.' && RS.summary(of('quick'), 2, false) === '2 spelare, snabbt');
box.useMeters = true;
check('i meter: skänkta puttar, vind och höjd', RS.gimmeText(10) === '3 m' && RS.gimmeText(4) === '1,2 m' && /^4–8 m\/s/.test(RS.windText(2)) && RS.altitudeText(3300) === '1\u00a0010 m', [RS.gimmeText(10), RS.gimmeText(4), RS.windText(2), RS.altitudeText(3300)]);
box.setGolfLanguage('en'); box.useMeters = false;
check('på engelska', RS.describe(of('tournament'), 1, true) === 'You putt yourself, without help. No mulligans. Putts under 4 ft are given. Out of bounds is played again from the same spot, with a penalty stroke.' && RS.windText(1).indexOf('5–10 mph') === 0 && RS.altitudeText(3300) === '3,300 ft', [RS.describe(of('tournament'), 1, true), RS.altitudeText(3300)]);
box.setGolfLanguage('sv');
check('det som är ovanligt nämns i rubriken, annars inget', RS.unusual(RS.firstTime()) === '' && RS.unusual(NC({ conditions: { greenStimp: 11.5, temperatureC: 5, timeOfDay: 17, fog: 'HAZE', greenFirmness: 'FIRM' } })) === 'stimp 11,5, hårda greener, 5 °C, kvällssol, lätt dis',
  RS.unusual(NC({ conditions: { greenStimp: 11.5, temperatureC: 5, timeOfDay: 17, fog: 'HAZE', greenFirmness: 'FIRM' } })));
check('"Player 2" och "Spelare 3" är inget namn, "Spelare Persson" är det', RS.realName('Player 2') === '' && RS.realName(' Spelare 3 ') === '' && RS.realName('Spelare Persson') === 'Spelare Persson' && RS.realName(null) === '');
const words = read('i18n.js'), langs = [words.slice(0, words.indexOf('"rs_player": "Spelare')), words.slice(words.indexOf('"rs_player": "Spelare') - 4000)];
const used = Array.from(new Set((read('round-setup.js').match(/'rs_[a-zA-Z_]+[a-zA-Z]'/g) || []).concat(hub.match(/(?:t\(|say\(|label\(|data-i18n=)['"](?:mh|rs)_[a-z_]+/g) || []).map(function (s) { return s.replace(/^.*['"]((?:mh|rs)_\w+)['"]?$/, '$1'); })));
const lost = used.filter(function (k) { return !langs.every(function (w) { return w.indexOf('"' + k + '"') >= 0; }); });
check('varje text som används finns på båda språken (' + used.length + ')', used.length > 40 && lost.length === 0, lost);

console.log('\n5. Banans tee');
const core = require('../collections-core.js');
check('alla tee som något spelbart hål har, från röd till svart; ett hål utan flagga räknas inte', core.teesOf([{ tees: { white: {}, yellow: {} }, flag: {} }, { tees: { red: {} }, flag: {} }, { tees: { black: {} } }]).join() === 'red,yellow,white' && core.teesOf(null).length === 0);

if (failed) { console.log('\n❌ ' + failed + ' check(s) failed'); process.exit(1); }
console.log('\nAll round setup checks passed');
