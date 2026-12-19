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
check('the look and the particles are in Miljö → Gräs & Partiklar', grp > 0 && ['grass-cards-rough-amount', 'grass-cards-deep-height', 'grass-cards-links-amount', 'grass-cards-links-height', 'grass-cards-semi-1', 'flowers-amount', 'flowers-size', 'set-particle-intensity', 'set-particle-size'].every(inGroup));
const inPanel = function (id) { const i = page.indexOf('id="' + id + '"'); return i > gfx && i < page.indexOf('id="confirm-modal"'); };
check('the device settings stay in ☰ → Grafik', ['grass-x-cards-1', 'grass-cq-AUTO', 'grass-x-flowers-1'].every(inPanel) && !inPanel('set-particle-intensity'));
check('the tab is there and switches its group', /id="flyout-env-grass"/.test(page) && /safeSetDisplay\('env-grass-group', \(cat === 'GRASS'\)/.test(page));
check('a change to the particles saves the course', (page.match(/setIntensity\(this\.value\); if \(window\.markEnvEdited\)/g) || []).length === 1 && (page.match(/setSize\(this\.value\); if \(window\.markEnvEdited\)/g) || []).length === 1);
check('at the LOW and MED levels the course amount is capped at 200 %, in proportion (grass and flowers)', /const AMOUNT_CAP_LOW = 2;/.test(shells) && /density: p\.density \* this\.cardAmountScale\(\)/.test(shells) && /density: p\.density \* this\.flowerAmountScale\(\)/.test(shells));

// The links fescue has its own amount and height (2026-12-19): run the real methods on a bare manager, without a renderer
const noop = function () { return noop; };
const THREE = new Proxy({}, { get: function () { return function () {}; } });
const win = { location: { search: '' }, addEventListener: noop, matchMedia: function () { return { matches: false }; } };
const ctx = { window: win, THREE: THREE, navigator: { userAgent: '', maxTouchPoints: 0 }, localStorage: { getItem: function () { return null; }, setItem: noop, removeItem: noop },
    document: { createElement: function () { return { getContext: noop }; }, addEventListener: noop }, URLSearchParams: URLSearchParams, console: console, performance: { now: function () { return 0; } },
    Image: function () {}, fetch: function () { return new Promise(function () {}); }, setTimeout: setTimeout, clearTimeout: clearTimeout };
require('vm').runInNewContext(shells, ctx);
const M = win.TerrainShellManager, sh = Object.create(M.prototype);
Object.assign(sh, { cardTune: { rough: { amount: 1, height: 1 }, deep: { amount: 1, height: 1 }, links: { amount: 1, height: 1 } }, cardSemi: true, flowerAmount: 1, flowerSize: 1, _clearCards: noop, _clearFlowers: noop });
const tune = function () { return JSON.stringify([sh.cardTune.deep, sh.cardTune.links]); };
sh.setCourseLook({ deep: { amount: 2, height: 3 } });
check('a course saved before: the fescue takes the deep rough\'s amount and height, also above 200 %', tune() === '[{"amount":2,"height":3},{"amount":2,"height":3}]', tune());
sh.setCourseLook({ deep: { amount: 1, height: 0.5 }, links: { amount: 0, height: 1.8 } });
check('a course with its own fescue look keeps the two apart, saved and loaded again', tune() === '[{"amount":1,"height":0.5},{"amount":0,"height":1.8}]' && (function () { const l = JSON.parse(JSON.stringify(sh.courseLook())), was = tune(); sh.setCourseLook(null); sh.setCourseLook(l); return tune() === was; })(), tune());
sh.setCourseLook(null);
check('no look: the defaults', tune() === '[{"amount":1,"height":1},{"amount":1,"height":1}]', tune());
check('the shader gives the fescue its own height', /iClass > 3\.5 \? uCardH\.w/.test(shells) && /uCardH\.value\.set\([^;]*this\.cardTune\.links\.height\)/.test(shells));
check('the tall grasses\' sliders stop at 200 %, and reach up to a course saved higher', /id="grass-cards-deep-height" min="0.25" max="2"/.test(page) && /id="grass-cards-links-height" min="0.25" max="2"/.test(page) && /el\.max = String\(Math\.max\(2, v\)\)/.test(page));
check('the paint panel links to the sliders for the tall grasses', /id="sp-grass-link"[^>]*openGrassHeight/.test(page));

if (failed) { console.log('\n' + failed + ' failed'); process.exit(1); }
console.log('\nall passed');
