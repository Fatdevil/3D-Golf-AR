// The ready-made surroundings (surround-presets.js): what each puts on the four sides, that wet plate edges stay water, winter and desert,
// the side hole 1 starts from, and the window the two maps share (course-map.js shellSize).
const SP = require('../surround-presets.js');
global.document = { createElement: function () { return {}; } };   // course-map.js only loads in a page
const CM = require('../course-map.js');
delete global.document;
let failed = 0;
function check(name, ok, detail) { console.log((ok ? '✅ ' : '❌ ') + name + (ok || detail === undefined ? '' : '  ' + JSON.stringify(detail))); if (!ok) failed++; }
const range = b => ({ backdropRange: true, biomes: b });
const REG = {
  toon_range_alps: range(['GLOBAL', 'WINTER', 'AUTUMN']), toon_range_highland: range(['GLOBAL', 'WINTER', 'AUTUMN']), toon_range_fjord: range(['GLOBAL', 'WINTER', 'AUTUMN']),
  toon_range_skiresort: range(['GLOBAL', 'WINTER', 'AUTUMN']), toon_range_mesa: range(['DESERT']), 'toon_range_mesa-b': range(['DESERT']), boat: { biomes: ['GLOBAL'] }
};
const fits = (biomes, b) => biomes.some(x => x === b || (x === 'DESERT' && b.indexOf('DESERT') === 0));
const env = (o) => Object.assign({ biome: 'GLOBAL', wet: () => false, waterKey: 'waterColor', registry: REG, fits: fits }, o || {});
const all = s => ['N', 'E', 'S', 'W'].map(k => s[k]).join();

const KEYS = ['roughColor', 'fescueColor', 'linksColor', 'wasteColor', 'waterColor', 'oceanColor', 'horizonColor'];
SP.LIST.forEach(function (p) {
  const pl = SP.plan(p.id, env({ biome: p.worlds[0] === 'desert' ? 'DESERT' : p.worlds[0] === 'moon' ? 'MOON' : 'GLOBAL' }));
  check(p.id + ': a ground and a planting on every side, named in both languages', SP.SIDES.every(s => KEYS.indexOf(pl.sides[s]) >= 0 && ['AUTO', 'NONE'].indexOf(pl.veg[s]) >= 0) && !!(p.sv && p.en && p.subSv && p.subEn && p.icon), pl);
  check(p.id + ': every mountain it names exists', Object.keys(p.ranges || {}).every(s => !!REG[p.ranges[s]]));
});
check('alps: a range on each side; forest, sea, links and open have none', Object.keys(SP.plan('alps', env()).ranges).length === 4 && ['forest', 'sea', 'links', 'open'].every(id => !Object.keys(SP.plan(id, env()).ranges).length));
check('alps: the builder\'s own backdrop mountains come first', SP.plan('alps', env({ registry: Object.assign({ mine: { backdropRange: true, isCloud: true, biomes: ['GLOBAL'] } }, REG) })).ranges.N === 'mine');
check('desert: mesas, and the south left open', JSON.stringify(SP.plan('desert', env({ biome: 'DESERT_WINTER' })).ranges) === JSON.stringify({ N: 'toon_range_mesa', E: 'toon_range_mesa-b', W: 'toon_range_mesa-b' }));
check('a mountain that does not belong in the season\'s world is left out', !Object.keys(SP.plan('desert', env({ biome: 'GLOBAL' })).ranges).length);
const wet = SP.plan('alps', env({ wet: s => s === 'E', waterKey: 'oceanColor' }));
check('a side where the plate runs out into the sea stays sea in every surrounding', wet.sides.E === 'oceanColor' && wet.sides.N === 'roughColor', wet);
check('winter: rough is the snow (deep rough)', all(SP.plan('alps', env({ biome: 'WINTER' })).sides) === 'fescueColor,fescueColor,fescueColor,fescueColor');
check('open: the plate\'s start ground, nothing growing', all(SP.plan('open', env({ biome: 'DESERT' })).sides) === 'wasteColor,wasteColor,wasteColor,wasteColor' && all(SP.plan('open', env()).veg) === 'NONE,NONE,NONE,NONE');
check('an unknown surrounding gives no plan', SP.plan('nope', env()) === null);
check('every world has choices, all of them its own', ['grass', 'desert', 'moon'].every(w => SP.forWorld(w).length >= 2 && SP.forWorld(w).every(p => p.worlds.indexOf(w) >= 0)));

check('hole 1 starts opposite the view', SP.startSide({ N: 3, E: 0, S: 0, W: 0 }) === 'S' && SP.startSide({ N: 0, E: 3, S: 0, W: 0 }) === 'W' && SP.startSide({ N: 0, E: 0, S: 1, W: 0 }) === 'N');
check('views all round: from the south; nothing to see: any side', SP.startSide({ N: 3, E: 3, S: 3, W: 3 }) === 'S' && SP.startSide({ N: 0, E: 0, S: 0, W: 0 }) === null);

// the window of the two maps: the map, the panel and the main button all fit, whatever the screen
[[1440, 900], [1920, 1080], [1024, 768], [768, 1024], [900, 1000], [390, 844], [844, 390], [667, 375], [320, 568], [360, 640]].forEach(function (v) {
  const z = CM.shellSize(v[0], v[1]), w = z.wide ? z.C + 4 + 16 + z.panel + 20 : Math.max(z.C + 4, z.panel) + 16, h = z.wide ? z.C + 4 + 20 : z.C + 4 + 16 + 24 + 82 + 52 + 90;
  check(v.join('x') + ': the map fits with its panel' + (z.wide ? ' beside it' : ' under it'), w <= v[0] && h <= v[1] && z.C >= 200 && z.panel >= 280, [z, w, h]);
});
check('a phone on its side gets the full height for the map (it was 240 px)', CM.shellSize(844, 390).C >= 350, CM.shellSize(844, 390));
console.log(failed ? '\n' + failed + ' check(s) failed' : '\nAll surrounding checks passed');
process.exit(failed ? 1 : 0);
