// The minimap (2026-12): the aim line and distances from the first look (the aim is the flag until the player aims), one label when
// aiming at the flag, the ball and the flag marked, its words in the player's language, a calm map with outlines (MAP MODE), and a
// rounded box with the hole, par and length in its header.
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
let failed = 0;
function check(name, ok, detail) { if (!ok) failed++; console.log((ok ? '  ✅ ' : '  ❌ ') + name + (detail ? '  ' + detail : '')); }
const html = fs.readFileSync(path.join(root, 'arcade.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'arcade.css'), 'utf8');
const i18n = fs.readFileSync(path.join(root, 'i18n.js'), 'utf8');
const pass = html.slice(html.indexOf('// --- THE GSPRO MINIMAP PASS ---'), html.indexOf('// LM Bridge extracted'));

console.log('The aim and the distances');
check('the aim is the flag until the player aims (texts, lines, wind)', /const mmAimNow = window\.aimTarget \|\| fv;/.test(pass) && /let aimV = window\.aimTarget \|\| fv;/.test(pass) && /let wAim = window\.aimTarget \|\|/.test(html));
check('aiming at the flag: one line, one distance', /let atFlag = Math\.hypot\(aimV\.x - fv\.x, aimV\.z - fv\.z\) < 1\.5;/.test(pass) && /dF\.style\.display = atFlag \? 'none' : 'block';/.test(pass));
check('the labels are not measured every frame (no forced layout)', !/offsetWidth|getBoundingClientRect/.test(pass.slice(pass.indexOf('The overlay (2026-12)'), pass.indexOf('the header: the hole'))));
check('the ball, the aim and the flag are marked', /id="mm-dot-ball"/.test(html) && /id="mm-dot-target"/.test(html) && /<g id="mm-flag"/.test(html) && /set\('mm-flag'/.test(pass));
check('the small phone box shows the distance to the flag', /id="mm-mini-dist"/.test(html) && /#mm-mini-dist \{ display: inline !important; \}/.test(css));

console.log('Words');
const en = i18n.slice(0, i18n.indexOf('"mtn_kind_grass": "🌿 Gräsberg"'));
const sv = i18n.slice(i18n.indexOf('"mtn_kind_grass": "🌿 Gräsberg"'));
const keys = ['mm_hole', 'mm_up', 'mm_down', 'mm_left', 'mm_right', 'mm_straight', 'surf_fairway', 'surf_rough', 'surf_semi', 'surf_deep', 'surf_fescue', 'surf_sand', 'surf_waste', 'surf_green', 'surf_foregreen', 'surf_tee', 'surf_water', 'surf_ob'];
check('every word in English and Swedish', keys.every(function (k) { return en.indexOf('"' + k + '"') >= 0 && sv.indexOf('"' + k + '"') >= 0; }), keys.filter(function (k) { return en.indexOf('"' + k + '"') < 0 || sv.indexOf('"' + k + '"') < 0; }).join(','));
check('no English words left in the footer', !/" MPH"|° UP|° DN|RIGHT'|LEFT'/.test(pass) && /" m\/s" : Math\.round\(window\.currentWindMph\) \+ " mph"/.test(html));
check('the aim\'s surface by name and colour', /window\.surfaceLabel\(surf\.type\)/.test(pass) && /window\.surfaceColour\(surf\.type\)/.test(pass));
const ctx = { window: {}, }; ctx.window.window = ctx.window;
// the helpers, run
const helpers = html.slice(html.indexOf('        window.mmText = function'), html.indexOf('        window.formatDistStr = function'));
const W = { t: function (k) { return ({ mm_hole: 'Hål {n} · Par {p}', surf_semi: 'Semiruff' })[k] || k; }, getGolfLanguage: function () { return 'sv'; } };
new Function('window', helpers)(W);
check('mmText fills in, mmNum writes a Swedish decimal comma', W.mmText('mm_hole', { n: 3, p: 5 }) === 'Hål 3 · Par 5' && W.mmNum(2.04) === '2,0');
check('surfaceLabel and surfaceColour', W.surfaceLabel('SEMI-ROUGH') === 'Semiruff' && W.surfaceColour('WATER') === '#38bdf8' && W.surfaceLabel('X') === 'X');

console.log('The map');
check('MAP MODE on while the map is drawn, put back after (the ink and the cloud shadows too)', /mmU\.uMapMode\.value = 1;[\s\S]*renderer\.render\(scene, minimapCamera\)[\s\S]*mmU\.uMapMode\.value = 0;/.test(pass) && /mmInk\.value = mmInkWas;/.test(pass) && /mmCs\.value\.z = mmCsWas;/.test(pass));
check('the shader: no cloud shadows, no painted rough, faint fields on the map', /cloudShade\(vTerrW\.xz\) \* \(1\.0 - uMapMode\)/.test(html) && /\(1\.0 - uMapMode\);   \/\/ none on the minimap/.test(html) && /pAmp \*= 1\.0 - 0\.75 \* uMapMode;/.test(html));
check('the shader: outlines round the short grass (faded close in) and the green, from five taps', /gMapEdge = max\(fwidth\(step\(2\.5, sh\)\) \* smoothstep\(0\.22, 0\.35, pxm\), fwidth\(step\(2\.5, gn\)\)\);/.test(html) && /float mapShort\(vec3 c\)/.test(html) && /float mapGreen\(vec3 c\)/.test(html));
check('a rounded box: the border and the copy\'s corners', /id="minimap-container"[^>]*border-radius:12px/.test(html) && /uniform vec2 uSize; uniform float uR;/.test(pass) && /renderer\.clear\(false, true, false\);/.test(pass));
check('the header: the hole, par and length', /mmText\('mm_hole', \{ n: window\.holeNumber\(playingHoleIndex\), p: hole\.par \|\| 4 \}\)/.test(pass) && /id="minimap-hole-len"/.test(html));

if (failed) { console.log('\n' + failed + ' failed'); process.exit(1); }
console.log('\nAll minimap checks passed');
