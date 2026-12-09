// The built-in palettes (arcade-biomes.js) and the admin page's theme editor must agree: every colour the game uses has a picker, the pickers start
// at the GLOBAL palette, the theme list has the ids the game uses, and BUILTIN_BIOMES is a copy a database row can be filled in from.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const root = path.join(__dirname, '..');

const win = {};
vm.runInNewContext(fs.readFileSync(path.join(root, 'arcade-biomes.js'), 'utf8'), { window: win });
const admin = fs.readFileSync(path.join(root, 'admin_assets.html'), 'utf8');

let failed = 0;
function check(name, ok, detail) { console.log((ok ? 'PASS  ' : '❌ FAIL  ') + name + (ok ? '' : '  ' + detail)); if (!ok) failed++; }

const B = win.CLOUD_BIOMES, G = B.GLOBAL, keys = Object.keys(G);
check('GLOBAL has the 15 colours the game reads', keys.length === 15 && keys.includes('linksColor') && keys.includes('oceanColor') && keys.includes('horizonColor'), keys.join(','));

const missing = Object.keys(B).filter(function (id) { return keys.some(function (k) { return !B[id][k]; }); });
check('every built-in biome has every colour', missing.length === 0, 'lacking: ' + missing.join(','));

check('BUILTIN_BIOMES is a copy of every built-in palette',
  !!win.BUILTIN_BIOMES && Object.keys(B).every(function (id) { return win.BUILTIN_BIOMES[id] && win.BUILTIN_BIOMES[id] !== B[id] && JSON.stringify(win.BUILTIN_BIOMES[id]) === JSON.stringify(B[id]); }), '');

// the admin page: one picker per colour, starting at GLOBAL
const pickerId = function (k) { return 'theme-' + k.replace(/Color$/, ''); };
const wrong = [];
keys.forEach(function (k) {
  const m = admin.match(new RegExp('id="' + pickerId(k) + '" value="(#[0-9a-fA-F]{6})"'));
  if (!m) wrong.push(k + ' (no picker)'); else if (m[1].toLowerCase() !== G[k].toLowerCase()) wrong.push(k + ' ' + m[1] + ' != ' + G[k]);
});
check('the admin theme editor has a picker for every colour, starting at GLOBAL', wrong.length === 0, wrong.join('; '));

const saved = (admin.match(/async function saveThemeToCloud[\s\S]*?body: JSON\.stringify/) || [''])[0];
check('saving a theme sends every colour', keys.every(function (k) { return saved.indexOf(k + ':') >= 0; }), keys.filter(function (k) { return saved.indexOf(k + ':') < 0; }).join(','));

const options = (admin.match(/<select id="theme-selector"[\s\S]*?<\/select>/) || [''])[0];
const ids = ['GLOBAL', 'AUTUMN', 'WINTER', 'DESERT', 'DESERT_AUTUMN', 'DESERT_WINTER', 'MOON'];
check('the admin theme list has the ids the game and the new-course page use', ids.every(function (id) { return options.indexOf('value="' + id + '"') >= 0; }), ids.filter(function (id) { return options.indexOf('value="' + id + '"') < 0; }).join(','));

// one rule for which assets belong in a world (the builder's library, the 2D trees, the backdrop shelf)
const fits = win.assetFitsBiome;
check('assetFitsBiome: GLOBAL-tagged and untagged figures fit everywhere',
  !!fits && fits(['GLOBAL'], 'DESERT') && fits(undefined, 'MOON') && fits([], 'AUTUMN'), '');
check('assetFitsBiome: a desert cactus is in every desert world, not in summer',
  fits(['DESERT'], 'DESERT') && fits(['DESERT'], 'DESERT_SUNSET') && fits(['DESERT'], 'DESERT_WINTER') && !fits(['DESERT'], 'GLOBAL') && !fits(['DESERT'], 'AUTUMN'), '');
check('assetFitsBiome: winter and autumn figures follow the season (also in the desert)',
  fits(['SNOW'], 'WINTER') && fits(['WINTER'], 'SNOW') && fits(['SNOW'], 'DESERT_WINTER') && fits(['AUTUMN'], 'DESERT_AUTUMN') && !fits(['SNOW'], 'DESERT'), '');
check('assetFitsBiome: a SUMMER figure (the painted mountain ranges) is in the green world, not in the desert or on the moon',
  fits(['SUMMER', 'AUTUMN', 'WINTER'], 'GLOBAL') && fits(['SUMMER', 'AUTUMN', 'WINTER'], 'WINTER') && fits(['SUMMER', 'AUTUMN', 'WINTER'], 'AUTUMN') &&
  !fits(['SUMMER', 'AUTUMN', 'WINTER'], 'DESERT') && !fits(['SUMMER', 'AUTUMN', 'WINTER'], 'MOON') && !fits(['SUMMER'], 'AUTUMN'), '');
check('assetFitsBiome: no biome picked yet (ALL) shows everything', fits(['MOON'], 'ALL') && fits(['DESERT'], undefined) === false, '');

// The surface is read from the paint's colour (arcade-surface.js: the nearest palette colour), so every surface of a palette must read back as
// itself, and two surfaces must not lie so close that a pixel is both (isPaletteColor's tolerance). MOON had its fairway in the waste colour, so
// its whole fairway played as waste. A look (the painted style) is made in the shaders, never by changing these colours.
const SC = {};
vm.runInNewContext(fs.readFileSync(path.join(root, 'arcade-surface.js'), 'utf8'), { window: SC, module: undefined });
const CLASSIFIER = SC.SurfaceClassifier;
const SURF = { ob: 'OB', bunker: 'SAND', waste: 'WASTE', tee: 'TEE', green: 'GREEN', foregreen: 'FOREGREEN', fairway: 'FAIRWAY', semi: 'SEMI-ROUGH', rough: 'ROUGH', fescue: 'DEEP ROUGH', water: 'WATER' };
// Surfaces that may share a colour on purpose (none: the sunset and autumn deserts had their waste in the rough's colour, so the rough played as waste)
const SHARED = {};
const rgb = function (h) { return [1, 3, 5].map(function (i) { return parseInt(h.slice(i, i + 2), 16); }); };
const misread = [], tooClose = [];
Object.keys(B).forEach(function (id) {
  const cfg = B[id], ks = Object.keys(SURF);
  ks.forEach(function (k) {
    if ((SHARED[id] || []).indexOf(k) >= 0) return;
    const c = rgb(cfg[k + 'Color']), got = CLASSIFIER.classify(c[0], c[1], c[2], cfg);
    if (got !== SURF[k]) misread.push(id + ' ' + k + ' -> ' + got);
  });
  for (let i = 0; i < ks.length; i++) for (let j = i + 1; j < ks.length; j++) {
    if ((SHARED[id] || []).indexOf(ks[i]) >= 0 || (SHARED[id] || []).indexOf(ks[j]) >= 0) continue;
    const a = rgb(cfg[ks[i] + 'Color']), b = rgb(cfg[ks[j] + 'Color']);
    const d2 = (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
    if (d2 <= 12) tooClose.push(id + ' ' + ks[i] + '/' + ks[j] + ' ' + Math.sqrt(d2).toFixed(1));
  }
});
check('every built-in palette: each surface\'s colour is read back as that surface', !!CLASSIFIER && misread.length === 0, misread.join('; '));
check('every built-in palette: no two surfaces within the paint tolerance of each other', tooClose.length === 0, tooClose.join('; '));


process.exit(failed ? 1 : 0);
