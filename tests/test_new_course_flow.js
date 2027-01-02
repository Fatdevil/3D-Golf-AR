// The new-course page and how the builder takes it over (new_course.html → arcade.html?autorun=new_build → arcade-load.js):
// every plate card is a built-in plate with a picture, every mood points at a card of its own world, the builder gives each
// mood its surroundings, a new plate starts on plain rough, a late /api/biomes answer keeps the chosen season, and the builder
// has season buttons.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const root = path.join(__dirname, '..');
const read = function (f) { return fs.readFileSync(path.join(root, f), 'utf8'); };
let bad = 0;
function check(name, ok, info) { console.log((ok ? '✅ ' : '❌ ') + name + (ok || info === undefined ? '' : '  → ' + info)); if (!ok) bad++; }

const page = read('new_course.html');
const load = read('arcade-load.js');
const arcade = read('arcade.html');
const i18n = read('i18n.js');

// the page's catalogue and moods, evaluated as they are written
function block(src, start, end) { const i = src.indexOf(start); const j = src.indexOf(end, i); return src.slice(i, j); }
global.window = global.window || {};
require(path.join(root, 'arcade-plates.js')); require(path.join(root, 'arcade-worlds.js'));
const ctx = { window: global.window };
vm.runInNewContext(block(page, 'const CATALOG = {', 'const SEASONS = {').replace('const CATALOG', 'this.CATALOG'), ctx);
vm.runInNewContext(block(page, 'const MOODS = {', 'function selectMood').replace('const MOODS', 'this.MOODS'), ctx);
const CATALOG = ctx.CATALOG, MOODS = ctx.MOODS;
check('the catalogue has grass, desert and moon plates', CATALOG && CATALOG.grass.length >= 8 && CATALOG.desert.length >= 6 && CATALOG.moon.length >= 3,
  CATALOG && [CATALOG.grass.length, CATALOG.desert.length, CATALOG.moon.length].join('/'));
check('each world starts with its flat plate', CATALOG.grass[0].id === 'flat' && CATALOG.desert[0].id === 'flat_sand' && CATALOG.moon[0].id === 'lunar_flat');

check('the dunes and the cliff by the sea are cards among the other plates, and nothing is said to come later', ['klippkusten-2', 'klippkusten-3'].every(function (id) { return CATALOG.grass.some(function (v) { return v.id === id && v.badge; }); }) &&
  CATALOG.grass.filter(function (v) { return /^klippkusten/.test(v.id); }).length === 2 && !/cw-sections|cw_soon/.test(page + i18n), CATALOG.grass.map(function (v) { return v.id; }).join());

const templates = new Set((load.match(/template === '([a-z_]+)'/g) || []).map(function (m) { return m.slice("template === '".length, -1); }));
const Kit = global.window.PlateKit;
['grass', 'desert', 'moon'].forEach(function (w) {
  CATALOG[w].forEach(function (v) {
    check(w + '/' + v.id + ': a built-in plate', templates.has(v.id) || Kit.has(v.id, w));
    check(w + '/' + v.id + ': a designed plate unless it is the flat one', Kit.has(v.id, w) || /flat/.test(v.id));
    check(w + '/' + v.id + ': names and texts in Swedish and English', !!(v.name_sv && v.name_en && v.desc_sv && v.desc_en));
    check(w + '/' + v.id + ': its picture exists', !!v.preview_image && fs.existsSync(path.join(root, v.preview_image)), v.preview_image);
  });
});

Object.keys(MOODS).forEach(function (k) {
  const m = MOODS[k];
  check('mood ' + k + ': its plate is a card of its world', (CATALOG[m.world] || []).some(function (v) { return v.id === m.variant; }), m.world + '/' + m.variant);
  check('mood ' + k + ': a card on the page', page.indexOf('data-mood="' + k + '"') >= 0);
  check('mood ' + k + ': named in Swedish and English', (i18n.match(new RegExp('"mood_' + k + '":', 'g')) || []).length >= 2);
});
['links', 'winter', 'moon'].forEach(function (k) { check('the new mood ' + k + ' exists', !!MOODS[k]); });
check('the moon card is shown', !/id="world-card-moon"[^>]*display:\s*none/.test(page));

// the builder: the surroundings of each earthly mood
// (surround-presets.js, checked in test_surround_presets.js: here that both pages use it)
const SP = require('../surround-presets.js');
Object.keys(MOODS).forEach(function (k) { const p = SP.get(SP.MOOD[k]); check('surroundings for the mood ' + k + ', of its world', !!p && p.worlds.indexOf(MOODS[k].world) >= 0); });
Object.keys(CATALOG).forEach(function (w) { CATALOG[w].forEach(function (v) { const p = SP.get(SP.suggestFor(w, v.id)); check('the plate ' + w + '/' + v.id + ' suggests surroundings of its world', !!p && p.worlds.indexOf(w) >= 0); }); });
check('the page and the builder load the same surroundings', /surround-presets\.js\?v=\d+/.test(page) && /surround-presets\.js\?v=\d+/.test(arcade) && page.match(/surround-presets\.js\?v=\d+/)[0] === arcade.match(/surround-presets\.js\?v=\d+/)[0]);
check('the page sends what was picked, and the builder reads it', /&surround=/.test(page) && /&seasonPick=1/.test(page) && /params\.get\('surround'\)/.test(load) && /params\.get\('seasonPick'\)/.test(load));
check('builder: links land is a surround choice', (arcade.match(/<option value="linksColor"/g) || []).length === 4);
check('surround-veg: links land grows a few trees', /'linksColor'\) return 'SPARSE'|groundKey === 'linksColor'/.test(read('arcade-surround-veg.js')));

// a new plate: plain rough (links fescue for Links, snow for winter, waste in the desert)
const fill = block(load, '// Base ground color re-fill based on biome', 'pCtx.fillRect(0, 0, 4096, 4096)');
// (the start ground itself: plateStartKey, checked below with the surround that starts on it)
check('a new plate fills its start ground from plateStartKey', /window\.plateStartKey\(biome, startMood\)/.test(fill));

// the season: a late answer from /api/biomes must not put a chosen winter back to summer
const fcb = block(arcade, 'fetchCloudBiomes', 'window.fetchCloudAssets();');
check('a late /api/biomes answer keeps the chosen season', !/changeBiome\('ALL'\)/.test(fcb) && /changeBiome\(window\.ACTIVE_BIOME\)/.test(fcb));
check('the builder has season buttons', /id="env-season-buttons"/.test(arcade) && /window\.setSeason = function/.test(arcade));
const setSeason = block(arcade, 'window.setSeason = function', '};');
check('a season change is marked unsaved before changeBiome saves the draft', setSeason.indexOf('_editRev') >= 0 && setSeason.indexOf('_editRev') < setSeason.indexOf('changeBiome(id)'));
const look = block(arcade, 'window.applyBiomeLook = function', '\n    };');
check('a reopened course draws its season buttons', /window\.applyBiomeLook\(td\.biomeId\)/.test(load) && /renderSeasonButtons\(\)/.test(look));
check('the page asks i18n.js for the language', !/window\.GolfI18n/.test(page) && /window\.getGolfLanguage/.test(page));

// the painted fields in the rough: round and soft, not the old square camouflage (one grid noise at 9 m in two hard steps)
check('painted ground fields are warped off the grid (no square camouflage)', /mat2\(0\.80, -0\.60, 0\.60, 0\.80\) \* gp/.test(arcade) && !/smoothstep\(0\.46, 0\.52, pn\)/.test(arcade));

// what lies beyond a new plate starts on the plate's own ground: a desert in waste, winter in snow, the moon in regolith, not a green
// rough ring round every plate; and a side where the plate runs out into the sea goes on as sea
const psk = (function () { const w = {}; const m = load.match(/window\.plateStartKey = function[\s\S]*?\n\};/); new Function('window', m[0])(w); return w.plateStartKey; })();
check('the start ground key per world (plain rough, links fescue for Links, snow in winter, waste in every desert, regolith on the moon)', psk('DESERT') === 'wasteColor' && psk('DESERT_COLD') === 'wasteColor' && psk('DESERT_SUNSET') === 'wasteColor' && psk('WINTER') === 'fescueColor' && psk('MOON') === 'roughColor' && psk('GLOBAL') === 'roughColor' && psk('AUTUMN') === 'roughColor' && psk('GLOBAL', 'links') === 'linksColor' && psk('WINTER', 'links') === 'linksColor');
check('the plate paints its start ground with that key', /const startKey = window\.plateStartKey\(biome, startMood\)/.test(load));
check('the surround starts on the same key, and a wet plate edge goes on as water', /const startKey = window\.plateStartKey\(biome, mood\)/.test(load) && /window\.plateEdgeWet\(side\) \? waterKey : startKey/.test(load));
check('a course without a saved surround falls back to the plate\'s ground, not rough', /window\.plateStartKey\(window\.ACTIVE_BIOME\)/.test(arcade));

console.log(bad ? '\n' + bad + ' check(s) failed' : '\nAll new-course checks passed');
process.exit(bad ? 1 : 0);
