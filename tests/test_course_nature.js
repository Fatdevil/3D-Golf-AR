// What grows on a course drawn on real land (tools/course-land/nature.js) by the climate of the place (world-server/climate.js), and how it comes
// into the plates (plates.js) and the course's id (world-server/course-plan.js). Without network.
// Run: node tests/test_course_nature.js
const fs = require('fs'), path = require('path'), ROOT = path.join(__dirname, '..'), read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const Nature = require('../tools/course-land/nature.js'), climate = require('../world-server/climate.js'), Plan = require('../world-server/course-plan.js'), Plates = require('../tools/course-land/plates.js'), G = require('../tools/osm-course/osm-course-core.js').geom;
let failed = 0;
function check(name, ok, detail) { console.log((ok ? '✅ ' : '❌ ') + name + (ok || detail === undefined ? '' : '  ' + JSON.stringify(detail))); if (!ok) failed++; }

// the place
const PLACES = [['Norrmjöle', 63.66, 20.14, 'norden'], ['Lofoten', 68.24, 14.5, 'norden'], ['Stockholm', 59.3, 18, 'norden'], ['Reykjavik', 64.1, -21.8, 'norden'],
    ['St Andrews', 56.34, -2.8, 'lovskog'], ['London', 51.4, -0.3, 'lovskog'], ['Flevoland', 52.45, 5.55, 'lovskog'], ['Toronto', 43.7, -79.4, 'lovskog'], ['Augusta', 33.5, -82, 'lovskog'],
    ['Miami', 25.8, -80.3, 'tropikerna'], ['Orlando', 28.5, -81.4, 'tropikerna'], ['Hawaii', 20.9, -156.6, 'tropikerna'], ['Bali', -8.8, 115.2, 'tropikerna'], ['Singapore', 1.35, 103.8, 'tropikerna'],
    ['Mallorca', 39.62, 2.95, 'medelhavet'], ['Marbella', 36.52, -4.95, 'medelhavet'], ['Alicante', 38.35, -0.5, 'medelhavet'], ['Mykonos', 37.45, 25.37, 'medelhavet'], ['the Cape', -33.95, 18.45, 'medelhavet'], ['San Diego', 32.9, -117.25, 'medelhavet'],
    ['Dubai', 24.93, 55.42, 'oken'], ['Cairo', 30, 31.2, 'oken'], ['Scottsdale', 33.72, -111.8, 'oken'], ['Las Vegas', 36.1, -115.2, 'oken'], ['Alice Springs', -23.7, 133.9, 'oken']];
const wrong = PLACES.filter(p => Plan.natureOf(p[1], p[2]) !== p[3]).map(p => [p[0], climate.at(p[1], p[2]), Plan.natureOf(p[1], p[2])]);
check(PLACES.length + ' known places get their own nature', !wrong.length, wrong);
check('the middle of the ocean and the ends of the map do not stop it', [[0, -30], [85, 180], [-85, -180], [89.9, 540]].every(p => Nature.NAMES.indexOf(Plan.natureOf(p[0], p[1])) >= 0) && climate.at(0, -30) === null);
check('a longitude past 180 is the same place', climate.at(33.72, -111.8 + 360) === climate.at(33.72, -111.8));

// the natures: everything they name is in the game
const assets = read('arcade.html') + read('arcade-library.js'), biomes = read('arcade-biomes.js'), grass = require('../grass-character.js');
Nature.NAMES.forEach(name => {
    const N = Nature.get(name), kinds = [].concat(N.trees, N.open ? N.open.kinds : [], N.shore ? N.shore.kinds : [], N.floor ? N.floor.kinds : []).map(k => k[0]);
    check(name + ': its plants are in the library, at most four kinds of tree', N.trees.length <= 4 && kinds.every(k => assets.includes('ASSET_REGISTRY.' + k + ' =') || assets.includes("ASSET_REGISTRY['" + k + "'] =") || new RegExp('\\b' + k + ':').test(assets)), kinds);
    if (N.look) check(name + ': its world and its grass are the game\'s own', biomes.includes("CLOUD_BIOMES['" + N.look.biome + "']") && (!N.look.grass || grass.NAMES.includes(N.look.grass)));
});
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
const alone = R => R.trees.filter(t => R.land.cls[R.land.index(t.x, t.y)] !== R.land.C.FOREST);
check('bushes and single trees on the open ground, off the play', [med, des].every(R => alone(R).length > 20 && alone(R).every(t => !R.clear[R.land.index(t.x, t.y)])), [alone(med).length, alone(des).length]);
check('no tree within 10 m of a line of play', [med, des, leaf, trop].every(R => R.course.plates.every(p => { const l = p.holes[0].line.map(q => ({ x: q.x, y: q.z })); return p.trees.every(t => G.lineDist({ x: t.x, y: t.z }, l) >= 10); })));
const sand = R => { const s = R.course.plates[0].surround, b = Buffer.from(s.cover, 'base64'); let n = 0; for (let i = 0; i + 1 < b.length; i += 2) if (b[i] === 2) n += b[i + 1]; return n; };
check('the woods cleared for the holes are sand in the desert, grass elsewhere', sand(des) > sand(med) + 2000, [sand(des), sand(med)]);
const house = R => R.course.buildings.data; check('a clubhouse in the colours of the place', house(med) !== house(des));

console.log(failed ? failed + ' failed' : 'all passed'); process.exit(failed ? 1 : 0);
