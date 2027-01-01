// Which nature (tools/course-land/nature.js) the world's ecoregions have (RESOLVE Ecoregions 2017, data/world/ecoregions.json: number, name, and
// the realm and biome it belongs to, as AU04). A region's own line goes before its realm and biome's; what stands in neither, and what says
// null, goes by its climate (Nature.of).
// Realms: AU Australasia, AF Africa south of the Sahara, PA Europe, the north of Africa and of Asia, IN India and the south-east of Asia,
// NE North America, NO South and Central America, OC the Pacific, AN Antarctica. Biomes: 1 wet and 2 dry tropical broadleaf, 3 tropical conifer,
// 4 temperate broadleaf, 5 temperate conifer, 6 boreal, 7 savanna, 8 temperate grassland, 9 flooded grassland, 10 mountain grassland, 11 tundra,
// 12 mediterranean, 13 desert, 14 mangrove.
'use strict';
const BIOMES = {
    australien: ['AU04', 'AU07', 'AU08', 'AU10', 'AU12', 'AU13'],
    savann: ['AF02', 'AF07', 'AF09', 'AF10', 'AF13'],
    fjall: ['PA10', 'PA11', 'NE11', 'NO10', 'AU11', 'AN11', 'ICE'],
    klippiga: ['NE05'],
    norden: ['PA06', 'NE06'],
    medelhavet: ['PA12'],
    ostasien: ['PA01', 'IN04', 'IN05'],
    tropikerna: ['IN01', 'IN02', 'IN07', 'OC01']
};
const REGIONS = {
    // the beech and podocarp woods and the tussock of New Zealand
    nyazeeland: [167, 169, 170, 171, 172, 173, 174, 175, 180, 190, 194],
    // China, Korea and Japan: their broadleaf woods, the conifers of their mountains, the meadows between, and the evergreen woods of the south coast
    ostasien: [653, 655, 656, 657, 659, 666, 667, 669, 670, 671, 673, 677, 680, 681, 682, 683, 685, 696, 697, 698, 699, 702, 704, 705, 706, 742, 743, 746, 748].concat(NAMED(/^(Jian Nan subtropical|South China-Vietnam subtropical|Taiwan subtropical|Nansei Islands subtropical|Hainan Island)/)),
    // the grass and the sagebrush between the Rockies and round them
    klippiga: [386, 394, 396, 398, 402, 429, 430, 434, 438],
    // the forests that lie in a tropical biome but high up, with the savanna round them; and the thorn woods
    savann: [8, 12],
    // moors above the trees, and the bare north Atlantic
    fjall: [78, 80, 86, 196, 578, 711, 713, 729],
    norden: [689, 691, 692],
    lovskog: [347, 363, 389, 395, 397, 403],
    medelhavet: [385, 668, 688, 701],
    tropikerna: [195],
    climate: [91, 93, 94, 96, 98, 101, 102, 103, 105, 107, 108, 109, 110, 209, 210, 211, 214, 215, 592, 756, 757, 758, 761]   // real deserts, and dry mountains far from any fell
};
function NAMED(what) { const all = require('../data/world/ecoregions.json'); return Object.keys(all).filter(function (k) { return what.test(all[k][0]); }).map(Number); }
const turned = function (o) { const r = {}; Object.keys(o).forEach(function (n) { o[n].forEach(function (k) { r[k] = n === 'climate' ? null : n; }); }); return r; };
module.exports = { biomes: turned(BIOMES), regions: turned(REGIONS) };
