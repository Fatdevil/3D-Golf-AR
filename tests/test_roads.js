/**
 * Roads and paths (arcade-roads.js, Roads): the ribbon laid on the ground, the lie on it (ROAD on a road and a cart path, PATH on
 * gravel and a footpath, nothing beside), the tufts kept off it, the ball's roll on it (physics.js: asphalt rolls farther than the
 * fairway, gravel less), a road's width saved and read back (arcade-save.js), the converter's roads from OSM tags and a pavement beside
 * its road left out (osm-course-core.js), the Old Course's plates carrying their roads, and the page's wiring.
 * Run: node tests/test_roads.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const read = function (f) { return fs.readFileSync(path.join(__dirname, '..', f), 'utf8'); };
let failed = 0;
function check(name, ok, detail) { console.log((ok ? '  ✅ ' : '  ❌ ') + name + (detail ? '  ' + detail : '')); if (!ok) failed++; }

// ---------- the module ----------
(function () {
    let THREE = null;
    try { THREE = require(path.join(__dirname, 'node_modules', 'three', 'build', 'three.min.js')); } catch (e) { /* none */ }
    if (!THREE) { console.log('  (three.js not installed here: the mesh checks are skipped)'); return; }
    const win = { THREE: THREE, courseHoles: [{ envObjects: [] }], localGetTerrainAt: function (x, nz) { return { z: 0.02 * x, type: 'ROUGH' }; } };
    win.window = win;
    let rebuilt = 0;
    win.debounceRebuildRoughMask = function () { rebuilt++; };
    vm.runInNewContext(read('arcade-roads.js'), win);
    const R = win.Roads;
    const V = function (x, z) { return new THREE.Vector3(x, 0, z); };
    const add = function (type, pts, w) { const m = R.buildMesh(type, pts, w); win.courseHoles[0].envObjects.push({ type: type, mesh: m, splineData: pts, width: w }); return m; };
    const road = add('ROAD_ASPHALT', [V(-50, 0), V(0, 0), V(50, 0)]);
    add('ROAD_FOOT', [V(-50, 20), V(50, 20)]);
    add('ROAD_GRAVEL', [V(0, -40), V(0, 40)], 4);   // crosses both
    check('the four kinds are roads; a wall is not', ['ROAD_ASPHALT', 'ROAD_CART', 'ROAD_GRAVEL', 'ROAD_FOOT'].every(R.isRoad) && !R.isRoad('STONE_WALL'));
    check('a road is 6 m wide by default, a footpath 1.4 m, a width given wins', R.widthOf('ROAD_ASPHALT') === 6 && R.widthOf('ROAD_FOOT') === 1.4 && R.widthOf('ROAD_GRAVEL', 4) === 4);
    const P = road.geometry.attributes.position;
    let lift = Infinity, wide = 0;
    for (let i = 0; i < P.count; i++) { lift = Math.min(lift, P.getY(i) - 0.02 * P.getX(i)); wide = Math.max(wide, Math.abs(P.getZ(i))); }
    check('the ribbon lies on the ground, a few centimetres up', lift > 0.02 && lift < 0.06, lift.toFixed(3) + ' m');
    check('it reaches its verge beyond its edge (3 m + 0.9 m)', Math.abs(wide - 3.9) < 0.05, wide.toFixed(2) + ' m');
    let up = 0;
    const N = road.geometry.attributes.normal;
    for (let i = 0; i < N.count; i++) if (N.getY(i) > 0.9) up++;
    check('it faces up (drawn from above, not culled)', up === N.count, up + ' / ' + N.count);
    check('the lie on the road: ROAD', R.typeAt(10, 2.5) === 'ROAD' && R.typeAt(-30, -2.9) === 'ROAD');
    check('beside it: nothing (the paint decides)', R.typeAt(10, 3.6) === null && R.typeAt(10, 10) === null);
    check('on the footpath and the gravel: PATH', R.typeAt(30, 20.6) === 'PATH' && R.typeAt(1.8, -30) === 'PATH');
    check('where a road crosses a path: ROAD', R.typeAt(0, 0) === 'ROAD');
    check('a road drawn over a path where they meet (drawn later)', road.renderOrder > win.courseHoles[0].envObjects[1].mesh.renderOrder);
    // the tufts: the class map's cells on a road are cleared, those beside it kept
    const n = 1024, size = 600, cls = new Uint8Array(n * n).fill(1);
    const cleared = R.clearClassMap(cls, n, size);
    const cellOf = function (x, z) { return Math.floor((z + size / 2) / (size / n)) * n + Math.floor((x + size / 2) / (size / n)); };
    check('no tufts on the road, the path or the gravel; grass beside them', cleared > 0 && cls[cellOf(12, 0)] === 0 && cls[cellOf(12, 20)] === 0 && cls[cellOf(12, 12)] === 1 && cls[cellOf(200, 200)] === 1, cleared + ' cells');
    // removed: the lie follows at once (the index sees the set of meshes change)
    win.courseHoles[0].envObjects.shift();
    R.changed();   // the eraser and undo say so
    check('a road removed: its ground is the paint again', R.typeAt(10, 2.5) === null);
    check('and the tufts are grown again', rebuilt > 0);
})();

// ---------- the ball ----------
global.window = { GREEN_STIMP: 10, matchSettings: { greenFirmness: 'NORMAL' } };
require('../physics.js');
const GP = global.window.GolfPhysics;
const SE = require('./load_swing_engine.js')();
function total(terrain) {
    Math.random = function () { return 0.5; };
    const d = SE.mapCircleToPhysics(1, 0, 'I7', 0);
    const env = { getTerrainAt: () => ({ z: 0, normal: [0, 0, 1], type: terrain }), checkCollisionCallback: () => null, wind: [0, 0, 0], temperatureC: 15 };
    const m = GP.simulateFlight(Object.assign({}, d, { startPos: [0, 0, 0], isLiveData: false, isTeeShot: false }), env).metrics;
    return { carry: m.carryMeters, total: m.totalMeters, end: m.finalTerrainType };
}
const fw = total('FAIRWAY'), rd = total('ROAD'), pa = total('PATH');
check('on a road the ball runs on farther than on the fairway', rd.total - rd.carry > (fw.total - fw.carry) * 1.5, 'roll ' + (rd.total - rd.carry).toFixed(1) + ' m against ' + (fw.total - fw.carry).toFixed(1) + ' m');
check('on gravel it stops sooner than on the road', pa.total < rd.total, pa.total.toFixed(1) + ' vs ' + rd.total.toFixed(1) + ' m');
check('the carry is the same (the ground only changes the landing)', Math.abs(rd.carry - fw.carry) < 0.01 && Math.abs(pa.carry - fw.carry) < 0.01);

// ---------- the converter ----------
const core = require(path.join(__dirname, '..', 'tools', 'osm-course', 'osm-course-core.js'));
const K = core.roadKind;
const kinds = [
    [{ highway: 'residential' }, 'ROAD_ASPHALT', 5.5], [{ highway: 'primary' }, 'ROAD_ASPHALT', 9], [{ highway: 'service', surface: 'gravel' }, 'ROAD_GRAVEL', 4],
    [{ highway: 'track' }, 'ROAD_GRAVEL', 3], [{ highway: 'footway' }, 'ROAD_FOOT', 1.4], [{ highway: 'footway', footway: 'sidewalk' }, 'ROAD_CART', 2],
    [{ highway: 'path', golf: 'cartpath' }, 'ROAD_CART', 2.4], [{ golf: 'cartpath', surface: 'compacted' }, 'ROAD_GRAVEL', 2.4], [{ highway: 'cycleway', width: '3.5' }, 'ROAD_CART', 3.5]
];
const bad = kinds.filter(function (k) { const r = K(k[0]); return !r || r.kind !== k[1] || r.width !== k[2]; });
check('OSM roads and paths become the builder\'s kinds and widths', bad.length === 0, bad.map(function (k) { return JSON.stringify(k[0]); }).join(' '));
check('steps, a tunnel and a road being built are left out', !K({ highway: 'steps' }) && !K({ highway: 'residential', tunnel: 'yes' }) && !K({ highway: 'construction' }) && !K({ building: 'yes' }));
check('a pavement is known as one (left out beside its road)', K({ highway: 'footway', footway: 'sidewalk' }).sidewalk === true && /besideStreet/.test(read('tools/osm-course/osm-course-core.js')));
const oc = JSON.parse(read('data/osm-courses/oldcourse.json'));
const p1 = oc.plates.find(function (p) { return p.plate === 1; }), p18 = oc.plates.find(function (p) { return p.plate === 18; });
const streets = function (p) { return (p.roads || []).filter(function (r) { return r.kind === 'ROAD_ASPHALT'; }); };
check('the Old Course\'s plates 1 and 18 carry their streets (The Links beside the 18th)', streets(p1).length > 5 && streets(p18).length > 5, streets(p1).length + ' and ' + streets(p18).length + ' streets');
check('every road on a plate has a kind, a width and a line in the plate\'s metres', oc.plates.every(function (p) { return (p.roads || []).every(function (r) { return /^ROAD_/.test(r.kind) && r.width > 0 && r.line.length >= 2 && r.line.every(function (q) { return Math.abs(q.x) <= 320 && Math.abs(q.z) <= 320; }); }); }));

// ---------- saved and read back ----------
const save = read('arcade-save.js');
check('a road\'s width is saved with its line and read back', /o\.width \? \{ width: o\.width \}/.test(save) && /buildFenceMesh\(eo\.type, pts, \{ width: width \}\)/.test(save));

// ---------- the page ----------
const html = read('arcade.html');
check('the page loads the roads before the fences', html.indexOf('<script src="arcade-roads.js') > 0 && html.indexOf('<script src="arcade-roads.js') < html.indexOf('<script src="arcade-fences.js'));
const lie = html.slice(html.indexOf('window.localGetTerrainAt = function'), html.indexOf('const greenBeadsGroup'));
const phys = html.slice(html.indexOf('function physicsTerrainAt('), html.indexOf('function physicsTerrainAt(') + 4000);
check('the lie and the ball physics ask the roads before the paint (and the water after)', /Roads\.typeAt\(threeX, threeZ\)/.test(lie) && lie.indexOf('Roads.typeAt') < lie.indexOf('WaterCore.isWaterAt') && /Roads\.typeAt\(threeX, threeZ\)/.test(phys));
check('the tufts keep off the roads', /Roads\.clearClassMap\(cls, n, TERRAIN_SIZE\)/.test(html));
check('the builder has the four kinds and a width', ['ROAD_ASPHALT', 'ROAD_CART', 'ROAD_GRAVEL', 'ROAD_FOOT'].every(function (t) { return html.indexOf("executeSplinePath('" + t + "')") > 0; }) && /window\.setRoadWidth = function/.test(html));
check('the walls\' builder draws roads through the roads\' module', /Roads\.isRoad\(pathType\)\) return root\.Roads\.buildMesh/.test(read('arcade-fences.js')));
check('a plate from the map builds its roads', /summary\.roads = buildRoads\(plate\.roads\)/.test(read('arcade-osm-import.js')));
const i18n = read('i18n.js');
check('the lie names a road and a path, in English and Swedish', /"surf_road": "Road"/.test(i18n) && /"surf_road": "Väg"/.test(i18n) && /"surf_path": "Stig"/.test(i18n));

if (failed) { console.log('\n' + failed + ' failed'); process.exit(1); }
console.log('\nAll road checks passed');
