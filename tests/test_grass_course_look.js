// The grass's look (2D grass amount and height per class, semi-rough, the flowers' amount and size) is the course's: saved in
// theme_data.grass with the draft and the published course, applied on load, and set in Miljö → Gräs & Partiklar, not on the device.
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
let failed = 0;
function check(name, ok, detail) { if (!ok) failed++; console.log((ok ? '  ✅ ' : '  ❌ ') + name + (detail ? '  ' + detail : '')); }
const read = function (f) { return fs.readFileSync(path.join(root, f), 'utf8'); };
const save = read('arcade-save.js'), load = read('arcade-load.js'), shells = read('terrain-shells.js'), page = read('arcade.html');

check('the draft and the published course both save the look', (save.match(/grass: window\._terrainShells && window\._terrainShells\.courseLook \? window\._terrainShells\.courseLook\(\)/g) || []).length === 2);
check('the load applies it (an older course: the old device look, else the defaults)', /setCourseLook\(look \|\| null\)/.test(load) && /legacyLook\(\)/.test(load));
check('the engine no longer reads the look from the device at start', !/getItem\('golf_grass_cards_' \+ c/.test(shells) && !/getItem\('golf_flowers_amount'\)/.test(shells));
check('the sliders no longer store the look on the device', !/setItem\('golf_grass_cards_' \+ cls/.test(page) && !/setItem\('golf_flowers_' \+ kind/.test(page) && !/setItem\('golf_grass_cards_semi'/.test(page));
const grp = page.indexOf('id="env-grass-group"'), gfx = page.indexOf('id="graphics-panel"');
const inGroup = function (id) { const i = page.indexOf('id="' + id + '"'); return grp >= 0 && i > grp && i < page.indexOf('<!-- 3. OMGIVANDE HORISONT -->'); };
check('the look and the particles are in Miljö → Gräs & Partiklar', grp > 0 && ['grass-cards-rough-amount', 'grass-cards-deep-height', 'grass-cards-semi-1', 'flowers-amount', 'flowers-size', 'set-particle-intensity', 'set-particle-size'].every(inGroup));
const inPanel = function (id) { const i = page.indexOf('id="' + id + '"'); return i > gfx && i < page.indexOf('id="confirm-modal"'); };
check('the device settings stay in ☰ → Grafik', ['grass-x-cards-1', 'grass-cq-AUTO', 'grass-x-flowers-1'].every(inPanel) && !inPanel('set-particle-intensity'));
check('the tab is there and switches its group', /id="flyout-env-grass"/.test(page) && /safeSetDisplay\('env-grass-group', \(cat === 'GRASS'\)/.test(page));
check('a change to the particles saves the course', (page.match(/setIntensity\(this\.value\); if \(window\.markEnvEdited\)/g) || []).length === 1 && (page.match(/setSize\(this\.value\); if \(window\.markEnvEdited\)/g) || []).length === 1);
check('at the LOW and MED levels the course amount is capped at 200 %, in proportion (grass and flowers)', /const AMOUNT_CAP_LOW = 2;/.test(shells) && /density: p\.density \* this\.cardAmountScale\(\)/.test(shells) && /density: p\.density \* this\.flowerAmountScale\(\)/.test(shells));

if (failed) { console.log('\n' + failed + ' failed'); process.exit(1); }
console.log('\nall passed');
