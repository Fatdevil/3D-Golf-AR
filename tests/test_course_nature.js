// What grows on a course drawn on real land (tools/course-land/nature.js) by the ecoregion and the climate of the place (world-server/nature-of.js), and how it comes
// into the plates (plates.js) and the course's id (world-server/course-plan.js). Without network.
// Run: node tests/test_course_nature.js
const crypto = require('crypto'), fs = require('fs'), path = require('path'), ROOT = path.join(__dirname, '..'), read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const Nature = require('../tools/course-land/nature.js'), climate = require('../world-server/climate.js'), ecoregion = require('../world-server/ecoregion.js'), RULES = require('../world-server/nature-rules.js'), natureOf = require('../world-server/nature-of.js'), Plan = require('../world-server/course-plan.js'), Plates = require('../tools/course-land/plates.js'), G = require('../tools/osm-course/osm-course-core.js').geom;
let failed = 0;
function check(name, ok, detail) { console.log((ok ? '✅ ' : '❌ ') + name + (ok || detail === undefined ? '' : '  ' + JSON.stringify(detail))); if (!ok) failed++; }

// the place
const PLACES = [['Norrmjöle', 63.66, 20.14, 'norden'], ['Lofoten', 68.24, 14.5, 'norden'], ['Stockholm', 59.3, 18, 'norden'], ['Umeå', 63.8, 20.3, 'norden'], ['Interlaken', 46.7, 7.9, 'norden'],
    ['St Andrews', 56.34, -2.8, 'lovskog'], ['London', 51.4, -0.3, 'lovskog'], ['Flevoland', 52.45, 5.55, 'lovskog'], ['Toronto', 43.7, -79.4, 'lovskog'], ['Augusta', 33.5, -82, 'lovskog'],
    ['Miami', 25.8, -80.3, 'tropikerna'], ['Orlando', 28.5, -81.4, 'tropikerna'], ['Hawaii', 20.9, -156.6, 'tropikerna'], ['Bali', -8.8, 115.2, 'tropikerna'], ['Singapore', 1.35, 103.8, 'tropikerna'],
    ['Mallorca', 39.62, 2.95, 'medelhavet'], ['Marbella', 36.52, -4.95, 'medelhavet'], ['Alicante', 38.35, -0.5, 'medelhavet'], ['Mykonos', 37.45, 25.37, 'medelhavet'], ['the Cape', -33.95, 18.45, 'medelhavet'], ['San Diego', 32.9, -117.25, 'medelhavet'],
    ['Dubai', 24.93, 55.42, 'oken'], ['Cairo', 30, 31.2, 'oken'], ['Scottsdale', 33.72, -111.8, 'oken'], ['Las Vegas', 36.1, -115.2, 'oken'],
    ['Skåne', 55.6, 13.2, 'lovskog'], ['Dublin', 53.3, -6.2, 'lovskog'], ['Marrakech', 31.6, -8, 'medelhavet'], ['Delhi', 28.6, 77.2, 'tropikerna'],
    ['Sydney', -33.87, 151.2, 'australien'], ['Melbourne', -37.9, 145, 'australien'], ['Perth', -31.95, 115.9, 'australien'], ['Hobart', -42.9, 147.3, 'australien'], ['Alice Springs', -23.7, 133.9, 'australien'],
    ['Nairobi', -1.3, 36.8, 'savann'], ['the Serengeti', -2.3, 34.8, 'savann'], ['the Kruger park', -24.9, 31.5, 'savann'], ['Johannesburg', -26.2, 28, 'savann'],
    ['Tokyo', 35.6, 139.6, 'ostasien'], ['Mount Fuji', 35.4, 138.8, 'ostasien'], ['Seoul', 37.5, 127, 'ostasien'], ['Shanghai', 31.2, 121.4, 'ostasien'], ['Hong Kong', 22.4, 114.1, 'ostasien'],
    ['Montana', 45.7, -111, 'klippiga'], ['Denver', 39.7, -105, 'klippiga'], ['Aspen', 39.2, -106.8, 'klippiga'], ['Vancouver', 49.2, -123, 'klippiga'],
    ['Kiruna', 67.85, 20.2, 'fjall'], ['Reykjavik', 64.1, -21.8, 'fjall'], ['Zermatt', 46, 7.75, 'fjall'], ['Nuuk', 64.2, -51.7, 'fjall'],
    ['Auckland', -36.9, 174.8, 'nyazeeland'], ['Queenstown', -45, 168.7, 'nyazeeland']];
const wrong = PLACES.filter(p => natureOf.at(p[1], p[2]) !== p[3]).map(p => [p[0], climate.at(p[1], p[2]), ecoregion.at(p[1], p[2]), natureOf.at(p[1], p[2])]);
check(PLACES.length + ' known places get their own nature', !wrong.length, wrong);
check('a small island out of reach of the climate map has the nature of its latitude: the Maldives are no northern woods', natureOf.at(3.2, 73) === 'tropikerna' && natureOf.at(4.17, 73.5) === 'tropikerna' && Nature.of(null, -33, 10) === 'medelhavet' && Nature.of(null, 50, -30) === 'lovskog' && Nature.of(null, 70, 0) === 'norden' && Nature.of(null) === 'norden', [natureOf.at(3.2, 73), natureOf.at(4.17, 73.5)]);
check('the middle of the ocean and the ends of the map do not stop it', [[0, -30], [85, 180], [-85, -180], [89.9, 540]].every(p => Nature.NAMES.indexOf(natureOf.at(p[0], p[1])) >= 0) && climate.at(0, -30) === null);
check('a place at the shore has the region of its land, the open sea none', ecoregion.at(49.2, -123).name === 'Puget lowland forests' && ecoregion.at(0, -30) === null && ecoregion.at(35.6, 139.6 + 360).name === ecoregion.at(35.6, 139.6).name);
// the regions' rules (nature-rules.js)
const regions = JSON.parse(read('data/world/ecoregions.json')), ids = Object.keys(RULES.regions), kinds0 = new Set(Object.values(regions).map(r => r[1]));
check('the rules speak of regions and biomes there are, and natures there are', ids.every(k => regions[k]) && Object.keys(RULES.biomes).every(k => kinds0.has(k)) && Object.values(RULES.regions).concat(Object.values(RULES.biomes)).every(n => n === null || Nature.NAMES.includes(n)), ids.filter(k => !regions[k]));
check('every region of New Zealand is New Zealand\'s', Object.keys(regions).filter(k => /New Zealand|Canterbury|Westland|Fiordland|Nelson Coast|Northland|Rakiura|Richmond temperate|Chatham Island/.test(regions[k][0])).every(k => RULES.regions[k] === 'nyazeeland'));
check('the licence lies beside the map', /Creative Commons Attribution 4.0/.test(read('data/world/ecoregions-LICENSE.txt')) && /RESOLVE Ecoregions/.test(read('course_plan.html')) && /RESOLVE Ecoregions/.test(read('world-map.js')) && /RESOLVE Ecoregions/.test(read('world-server/land-make.js')));
// a piece of land: what most of it is. Over the border between the deciduous woods and the savanna's: a corner on the other side does not decide
const box = (la, lo, h) => [[la + h, lo - h], [la + h, lo + h], [la - h, lo + h], [la - h, lo - h]];
check('the nature of a piece of land, wherever its first corner is', PLACES.every(p => { const r = box(p[1], p[2], 0.004), a = natureOf.ofRing(r); return [1, 2, 3].every(k => natureOf.ofRing(r.slice(k).concat(r.slice(0, k))) === a); }));
{ let la = 60, was = natureOf.at(la, 20.2); while (natureOf.at(la, 20.2) !== 'fjall') la += 0.05; const edge = [[la + 0.02, 20.1], [la + 0.02, 20.3], [la - 0.28, 20.3], [la - 0.28, 20.1]];
    check('a corner over the line does not decide', was === 'norden' && natureOf.at(la + 0.02, 20.2) === 'fjall' && natureOf.ofRing(edge) === 'norden', [la, natureOf.ofRing(edge)]); }
const fiji = [[-16.78, 179.995], [-16.78, -179.995], [-16.82, -179.995], [-16.82, 179.995]];   // on both sides of the date line
check('a piece of land across the date line is that piece, not the rest of the world', natureOf.ofRing(fiji) === 'tropikerna' && natureOf.ofRing(fiji.slice(1).concat(fiji.slice(0, 1))) === 'tropikerna', natureOf.ofRing(fiji));
check('a longitude past 180 is the same place', climate.at(33.72, -111.8 + 360) === climate.at(33.72, -111.8));

// the natures: everything they name is in the game
const assets = read('arcade.html') + read('arcade-library.js'), biomes = read('arcade-biomes.js'), grass = require('../grass-character.js');
Nature.NAMES.forEach(name => {
    const N = Nature.get(name), kinds = [].concat(N.trees, N.open ? N.open.kinds : [], N.shore ? N.shore.kinds : [], N.floor ? N.floor.kinds : []).map(k => k[0]);
    check(name + ': its plants are in the library, at most six kinds of tree', N.trees.length <= 6 && kinds.every(k => assets.includes('ASSET_REGISTRY.' + k + ' =') || assets.includes("ASSET_REGISTRY['" + k + "'] =") || new RegExp('\\b' + k + ':').test(assets)), kinds);
    if (N.look) check(name + ': its world and its grass are the game\'s own', biomes.includes("CLOUD_BIOMES['" + N.look.biome + "']") && (!N.look.grass || grass.NAMES.includes(N.look.grass)));
});
const text = read('course-plan-text.js'); check('every nature has its name in both languages', Nature.NAMES.every(n => text.split('cp_n_' + n + ':').length === 3));
check('without one it is the north\'s, as before there were others', Nature.get(undefined) === Nature.NATURES.norden && Nature.get('mars') === Nature.NATURES.norden && !Nature.get().look);

// the course's name
const mine = JSON.parse(read('data/lands/norrmjole.min.json')), ring = JSON.parse(read('data/lands/norrmjole.json')).ring, body = o => Object.assign({ name: 'Min bana', ring, plan: { style: 'natur', club: mine.club, holes: mine.holes.map(h => ({ par: h.par, pts: h.pts })), ponds: [] } }, o);
const own = Plan.read(body()), other = Plan.read(body({ nature: 'oken' }));
check('the place\'s nature when none is given, and nothing said of the north\'s', own.plan.nature === undefined && Plan.read(body({ nature: 'norden' })).id === own.id && Plan.read(body({ nature: 'mars' })).id === own.id);
check('another nature is another course', other.plan.nature === 'oken' && other.id !== own.id && Plan.read(body({ nature: 'medelhavet' })).id !== other.id);

// the plates
const build = nature => Plates.build(Object.assign({}, mine, { nature }), { name: 'x', holes: [4, 5] });
const count = R => { const n = {}; R.trees.forEach(t => n[t.type] = (n[t.type] || 0) + 1); return n; };
const med = build('medelhavet'), des = build('oken'), leaf = build('lovskog'), trop = build('tropikerna'), M = count(med), D = count(des), L = count(leaf), T = count(trop);
check('the Mediterranean: pines, oaks, olives and cypresses, no spruce, no birch and no fern', M.toon_umbrella > 200 && M.toon_oak > 200 && M.toon_olive > 200 && !M.toon_fern && M.toon_cypress > 50 && !M.toon_birch && !M.toon_spruce_b, M);
check('the desert: palms and thorn trees, and few of them', D.toon_palm > 50 && D.toon_umbrella > 20 && !D.toon_pine && des.trees.length < med.trees.length * 0.8, D);
check('... with lavender, oleander and bougainvillea at the edge of the woods and on its open ground', M.toon_lavender > 30 && M.toon_oleander > 10 && M.toon_bougainvillea > 5, M);
check('... with agaves, ocotillos and palo verde', D.toon_agave > 30 && D.toon_ocotillo > 8 && D.toon_yucca > 4 && D.toon_palo_verde > 20, D);
check('a broadleaf wood: beech and oak, no conifers; hawthorn and rowan at its edge', L.toon_beech > 200 && L.toon_oak > 200 && !L.toon_pine && !L.toon_spruce_b && L.toon_hawthorn > 5 && L.toon_rowan > 5 && !L.toon_palm, L);
check('the tropics: three kinds of palm and oaks with moss; bananas and hibiscus under them', T.toon_palm > 200 && T.toon_royal_palm > 100 && T.toon_fan_palm > 50 && T.toon_moss_oak > 50 && T.toon_banana > 20 && T.toon_hibiscus > 20 && !T.toon_birch, T);
check('whitewashed houses in the south only, and only where the nature says so links or sand', !leaf.course.look.south && trop.course.look.south && des.course.look.south && !leaf.course.links && !trop.course.links && leaf.course.planned.nature === 'lovskog');
check('at most 1 500 plants on a plate', [med, des, leaf, trop].every(R => R.course.plates.every(p => p.trees.length <= 1500)), [med, des, leaf, trop].map(R => R.course.plates.map(p => p.trees.length)));
check('the looks go with the course', med.course.look.grass === 'parched' && med.course.links.fescue && des.course.look.biome === 'DESERT' && des.course.links.sand && des.course.planned.nature === 'oken' && med.course.look.south);
// the newer ones: their own sizes, and more of a kind where it likes the lie of the land
const aus = build('australien'), sav = build('savann'), east = build('ostasien'), rock = build('klippiga'), fell = build('fjall'), nz = build('nyazeeland'), NEW = [aus, sav, east, rock, fell, nz];
const share = (R, type, near) => { const L = R.land, w = R.trees.filter(t => L.cls[L.index(t.x, t.y)] === L.C.FOREST && !/_(fern|log|stump|grass|heather|bush_low)$/.test(t.type) && near(L, t)); return w.filter(t => t.type === type).length / w.length; }, water = (L, t) => L.dWater[L.index(t.x, t.y)] < 25, dry = (L, t) => L.dWater[L.index(t.x, t.y)] > 80;
check('at most 1 500 plants on a plate of the newer ones too, and none in the play', NEW.every(R => R.course.plates.every(p => p.trees.length <= 1500 && p.trees.every(t => G.lineDist({ x: t.x, y: t.z }, p.holes[0].line.map(q => ({ x: q.x, y: q.z }))) >= 10))), NEW.map(R => R.course.plates.map(p => p.trees.length)));
check('the savanna is open, the gum trees are big, the fell\'s birches low', sav.trees.length < 0.6 * east.trees.length && aus.trees.filter(t => t.type === 'toon_olive').every(t => t.s > 1.2) && fell.trees.filter(t => t.type === 'toon_birch').every(t => t.s < 0.75), NEW.map(R => R.trees.length));
check('aspens by the water, pines away from it', share(rock, 'toon_aspen', water) > 1.25 * share(rock, 'toon_aspen', dry) && share(rock, 'toon_tall_pine', dry) > share(rock, 'toon_tall_pine', water), [share(rock, 'toon_aspen', water), share(rock, 'toon_aspen', dry)]);
const N6 = NEW.map(count);
check('each has the tree of its own land, and enough of it to be seen', N6[0].toon_eucalyptus > 200 && N6[1].toon_acacia > 100 && N6[2].toon_cedar > 100 && N6[3].toon_aspen > 80 && N6[4].toon_dwarf_birch > 80 && N6[5].toon_tree_fern > 100 && N6[5].toon_cabbage_tree > 40, N6);
check('no tree stands in for another any longer: no birch in Australia or the Rockies, no yucca in New Zealand, no spruce in Japan', !N6[0].toon_birch && !N6[3].toon_birch && !N6[5].toon_yucca && !N6[2].toon_spruce_c, N6);
check('the forest outside gets the same trees at the same size', NEW.every(R => { const r = R.course.look.round; return r.kinds.length >= 3 && r.kinds.every(k => R.trees.some(t => t.type === k)); }) && aus.course.look.round.sizes.toon_olive === 1.6 && sav.course.look.round.back === 'toon_acacia' && !med.course.look.round && !leaf.course.look.round);
// courses built before: what they are made of is the same to the last tree (the five older natures, and the north's without a name)
// (the sums are new since streams go under greens, tees and bunkers in a pipe, bunkers keep off the green and a par 3 has its apron: those changes are meant for
// every nature. A new nature, or a change of one, must not change them)
const sum = R => { const c = Object.assign({}, R.course); delete c.made; return crypto.createHash('md5').update(JSON.stringify(c)).digest('hex').slice(0, 8); };
check('the five older natures make the same plates as before there were more', JSON.stringify([build('norden'), leaf, med, des, trop].map(sum)) === JSON.stringify(['cadbfd50', '0588747b', '60340727', '969d85a7', '4eaf1a7d']), [build('norden'), leaf, med, des, trop].map(sum));
const alone = R => R.trees.filter(t => R.land.cls[R.land.index(t.x, t.y)] !== R.land.C.FOREST);
check('bushes and single trees on the open ground, off the play', [med, des].every(R => alone(R).length > 20 && alone(R).every(t => !R.clear[R.land.index(t.x, t.y)])), [alone(med).length, alone(des).length]);
check('no tree within 10 m of a line of play', [med, des, leaf, trop].every(R => R.course.plates.every(p => { const l = p.holes[0].line.map(q => ({ x: q.x, y: q.z })); return p.trees.every(t => G.lineDist({ x: t.x, y: t.z }, l) >= 10); })));
const sand = R => { const s = R.course.plates[0].surround, b = Buffer.from(s.cover, 'base64'); let n = 0; for (let i = 0; i + 1 < b.length; i += 2) if (b[i] === 2) n += b[i + 1]; return n; };
check('the woods cleared for the holes are sand in the desert, grass elsewhere', sand(des) > sand(med) + 2000, [sand(des), sand(med)]);
const house = R => R.course.buildings.data; check('a clubhouse in the colours of the place', house(med) !== house(des));

console.log(failed ? failed + ' failed' : 'all passed'); process.exit(failed ? 1 : 0);
