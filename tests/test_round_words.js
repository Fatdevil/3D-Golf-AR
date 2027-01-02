/**
 * The round in one language and one distance unit: every word of the round (i18n.js, pl_ and clr_) exists in Swedish and English with the
 * same numbers in it, the pages start with the Swedish words, the code has no English words of its own, and every page asks i18n.js for
 * the unit: what was chosen on the device, otherwise metres in Swedish and yards in English.
 * Run: node tests/test_round_words.js
 */
const fs = require('fs'), path = require('path');
const load = require('./load_i18n.js'), root = path.join(__dirname, '..'), read = f => fs.readFileSync(path.join(root, f), 'utf8');
let failed = 0;
function check(name, ok, detail) { console.log((ok ? '  ✅ ' : '  ❌ ') + name + (ok || !detail ? '' : '  ' + detail)); if (!ok) failed++; }

const src = read('i18n.js'), cut = src.search(/\n\s*sv\s*:\s*\{/), KEY = /"((?:pl|clr)_\w+)": "((?:[^"\\]|\\.)*)"/g;
const words = part => new Map(Array.from(part.matchAll(KEY), m => [m[1], m[2]])), en = words(src.slice(0, cut)), sv = words(src.slice(cut));
const vars = s => (s.match(/\{\w+\}/g) || []).sort().join();

console.log('The words');
check('the same words in both languages', en.size > 300 && en.size === sv.size && Array.from(en.keys()).every(k => sv.has(k)), en.size + '/' + sv.size);
check('with the same numbers filled in', Array.from(en.keys()).every(k => vars(en.get(k)) === vars(sv.get(k) || '')), Array.from(en.keys()).filter(k => vars(en.get(k)) !== vars(sv.get(k) || '')).join());
const files = fs.readdirSync(root).filter(f => /\.(js|html)$/.test(f) && f !== 'i18n.js'), missing = [];
files.forEach(f => { for (const m of read(f).matchAll(/['"`]((?:pl|clr)_\w*[A-Za-z0-9])['"`]/g)) if (!en.has(m[1])) missing.push(f + ': ' + m[1]); });
check('every word that is asked for exists', !missing.length, missing.join(', '));
const other = [];
['arcade.html', 'arcade_mobile.html'].forEach(f => { for (const m of read(f).matchAll(/data-i18n="((?:pl|clr)_\w+)"[^>]*>([^<]*)</g)) if (m[2].replace(/&amp;/g, '&').trim() !== sv.get(m[1]).trim()) other.push(m[1] + ': ' + m[2].trim()); });
check('the pages start with the Swedish words (no English before the language is read)', !other.length, other.slice(0, 5).join(' | '));

console.log('No words of its own in the code');
const round = ['arcade.html', 'arcade_mobile.html', 'arcade-rules.js', 'arcade-relief.js', 'arcade-swing-engine.js', 'arcade-round-result.js', 'arcade-leaderboard.js', 'arcade-load.js', 'arcade-lm-bridge.js', 'arcade-tracer-engine.js'];
const old = /CONFIRM DROP|'✖ CANCEL'|MULLIGAN!|HOLED FROM|GIMME!|AUTO-PUTT \(|AUTO CONCEDE|OUT OF BOUNDS|WATER HAZARD|UNPLAYABLE BALL|OFFICIAL SCORECARD|COURSE RECORD|ROUND COMPLETE|COULD NOT LOAD|TAP TO (?:AIM|SET)|FRONT 9|BACK 9|'S TURN|'Try again'|>YARDS<|Cannot drop|LM Brygga|HÅL SPELADE/;
const hits = [];
round.forEach(f => read(f).replace(/<!--[\s\S]*?-->/g, '').replace(/(^|\s)\/\/.*$/gm, '').split('\n').forEach((l, i) => { const m = l.match(old); if (m) hits.push(f + ': ' + m[0]); }));
check('the round\'s old mixed texts are gone', !hits.length, hits.join(', '));

console.log('The unit');
check('nothing chosen: metres in Swedish, yards in English', load().golfMeters() === true && load({ golf_os_lang: 'sv' }).golfMeters() === true && load({ golf_os_lang: 'en' }).golfMeters() === false);
check('what was chosen is kept, whatever the language', load({ golf_os_lang: 'sv', golfos_units: 'yd' }).golfMeters() === false && load({ golf_os_lang: 'en', golfos_units: 'm' }).golfMeters() === true);
const own = files.filter(f => /getItem\('golfos_units'\)/.test(read(f)));
check('no page reads the saved unit in its own way', !own.length, own.join());
const arcade = read('arcade.html'), mobile = read('arcade_mobile.html');
check('the round on a computer and on a phone ask for it', /window\.useMeters = window\.golfMeters\(\);/.test(arcade) && /window\.useMeters = window\.golfMeters\(\);/.test(mobile));
const D = new Function('window', arcade.slice(arcade.indexOf('        window.mmText = function'), arcade.indexOf('        window.surfaceColour')) .split('\n').filter(l => !/surfaceLabel/.test(l)).join('\n') + '\n' + arcade.slice(arcade.indexOf('        window.formatDistRaw = function'), arcade.indexOf('        window.formatPutt = function')) + arcade.slice(arcade.indexOf('        window.formatPutt = function')).split('\n')[0]);
const shown = function (stored) { const w = load(stored); w.useMeters = w.golfMeters(); D(w); return [w.formatDistStr(100, 0), w.formatDistStr(2.5), w.formatPutt(2)].join(' | '); };
check('a distance and a putt in Swedish', shown({ golf_os_lang: 'sv' }) === '100 m | 2,5 m | 2,0 m', shown({ golf_os_lang: 'sv' }));
check('and in English', shown({ golf_os_lang: 'en' }) === '109 yd | 2.7 yd | 6.6 ft', shown({ golf_os_lang: 'en' }));
check('a change of language or unit leaves the menu\'s other switches (sound, particles, grid ...) as they were', /\.hb-toggle input\[data-tile\]/.test(arcade) && !/\.hb-toggle input'/.test(arcade));
console.log(failed ? '\n' + failed + ' failed' : '\nAll passed');
process.exit(failed ? 1 : 0);
