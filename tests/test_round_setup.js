/**
 * Rundans startdialog (Round Setup) och namnet som resultatet sparas under.
 * 1. arcade-auth.js resultName(): det inskrivna namnet gäller; ett orört "Player 1" blir kontots namn (bara plats 0).
 * 2. Båda spelsidorna använder den, och spelarraden får namnet som text (inte som HTML).
 * 3. Överlämningen från mobilsidan: samma nyckel i båda sidorna, och bara när valen gäller den banan.
 * Dialogens utseende på smala skärmar, turneringsläget och tangentbordet provas i webbläsaren (tests/smoke/shot-shape-smoke.js, "round setup").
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
check('en gäst får aldrig kontots namn', kim.resultName('Player 2', 1) === 'Player 2' && kim.resultName('', 1) === 'Player 2' && kim.resultName('Bo', 1) === 'Bo');
check('utan konto: det inskrivna, annars Player 1', none.resultName('Anna', 0) === 'Anna' && none.resultName(undefined, 0) === 'Player 1');
const long = auth({ display_name: 'Alexandra Testarsson-Bana' });
check('ett långt kontonamn som mobilsidan kortat till 16 tecken sparas helt', long.resultName('Alexandra Testarsson-Bana'.slice(0, 16), 0) === 'Alexandra Testarsson-Bana' && long.resultName('Alex', 0) === 'Alex');
check('ownName(): kontots namn, annars det sparade, och tomt så länge det är förvalet', kim.ownName() === 'Kim Bana' && golfer.ownName() === '' && none.ownName() === '' && auth(null, 'Kim').ownName() === 'Kim' && auth(null, 'Golfer').ownName() === '');

console.log('\n2. Sidorna');
const arcade = read('arcade.html'), mobile = read('arcade_mobile.html'), hub = read('arcade_mobile_hub.html'), result = read('arcade-round-result.js');
check('båda spelsidorna sparar under resultName()', /GolfAuth\.resultName\(pl\.name, pi\)/.test(result) && /GolfAuth\.resultName\(pl\.name, seat\)/.test(mobile));
const roster = arcade.slice(arcade.indexOf('window.renderPlayerRoster = function'), arcade.indexOf('window.addPlayerToRoster = function'));
check('spelarradens namn sätts som värde, inte i HTML (ett citattecken i namnet förstör inte raden)', roster.length > 0 && roster.indexOf('${p.name}') < 0 && /\.value = p\.name;/.test(roster));
check('de kontrollerade namnen och handicapen går in i rundan', /cfg\.players\.forEach\(function \(p, i\) \{[^\n]*setupPlayers\[i\]\.name = p\.name;[^\n]*setupPlayers\[i\]\.hcp = p\.hcp;/.test(arcade));
check('mobilsidans spelare 1 börjar med kontots namn', /getItem\('golf_os_display_name'\)/.test(hub));

console.log('\n3. Överlämningen från mobilsidan');
const RC = require('../arcade-round-config.js');
check('en nyckel för båda sidorna', typeof RC.HANDOVER_KEY === 'string' && /RoundConfig\.save\(sessionStorage, window\.RoundConfig\.HANDOVER_KEY, cfg\)/.test(mobile) && /RoundConfig\.load\(sessionStorage, window\.RoundConfig\.HANDOVER_KEY\)/.test(arcade));
check('mobilsidan laddar rundkonfigurationen före sitt skript', mobile.indexOf('arcade-round-config.js') > 0 && mobile.indexOf('arcade-round-config.js') < mobile.indexOf('async function initMobileArcade'));
const cfg = RC.fromMatchSettings({ gimmeDist: 20, autoPutt: 'OFF', autoConcede: 99 }, [{ name: 'Anna', color: '#ef4444' }, { name: 'Bo', color: '#3b82f6' }], { code: 'abc' });
check('mobilens val blir en konfiguration: spelare, gimme och auto-putt; resten är förval', cfg && cfg.course.code === 'ABC' && cfg.players.map(function (p) { return p.name; }).join() === 'Anna,Bo' && cfg.rules.gimmeDist === 20 &&
  cfg.rules.autoPutt === 'OFF' && cfg.rules.autoConcede === 99 && cfg.rules.mulligans === true && cfg.conditions.windStrength === 0, cfg);

if (failed) { console.log('\n❌ ' + failed + ' check(s) failed'); process.exit(1); }
console.log('\nAll round setup checks passed');
