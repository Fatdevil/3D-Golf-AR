/**
 * The buildings round a real course (tools/osm-course/landcover.js buildings, arcade-map-buildings.js): heights, roofs and colours from
 * the tags or from the kind of building, the packing and back, the plate's own taken through its frame, the mesh (walls facing out, a
 * gabled roof's ridge, a flat roof on a footprint that is no box), the ball pushed out of a building on the plate (and not out of one
 * off it, nor over its roof), and the page's wiring (import, save, load, the flight's obstacles).
 * Run: node tests/test_map_buildings.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const read = function (f) { return fs.readFileSync(path.join(__dirname, '..', f), 'utf8'); };
let failed = 0;
function check(name, ok, detail) { console.log((ok ? '  ✅ ' : '  ❌ ') + name + (detail ? '  ' + detail : '')); if (!ok) failed++; }

const core = require(path.join(__dirname, '..', 'tools', 'osm-course', 'osm-course-core.js'));
const LC = require(path.join(__dirname, '..', 'tools', 'osm-course', 'landcover.js'));
const G = core.geom;
const rect = function (x, y, w, h) { return [{ x: x, y: y }, { x: x + w, y: y }, { x: x + w, y: y + h }, { x: x, y: y + h }]; };

// ---------- the converter ----------
const house = LC.buildingShape({ building: 'house' }, rect(0, 0, 10, 8), G);
check('a house without tags: two storeys to the eaves, a gabled roof', house && Math.abs(house.eaves - 6.4) < 0.01 && house.roof === 1 && house.roofH > 2 && house.roofH < 5, JSON.stringify(house && { e: house.eaves, r: house.roof, h: house.roofH }));
const hotel = LC.buildingShape({ building: 'hotel' }, rect(0, 0, 60, 20), G);
check('a hotel: four storeys, flat', hotel.eaves === 12.4 && hotel.roof === 0);
const tagged = LC.buildingShape({ building: 'yes', 'building:levels': '5', 'roof:shape': 'hipped', 'roof:colour': '#808080', 'building:colour': 'white' }, rect(0, 0, 20, 12), G);
check('the tags win: levels, a hipped roof, the colours (named and #hex)', tagged.eaves === 15.4 && tagged.roof === 2 && tagged.roofCol === LC.rgb565('#808080') && tagged.wall === LC.rgb565('#ece8de'));
const tall = LC.buildingShape({ building: 'yes', height: '21 m', 'roof:shape': 'gabled', 'roof:height': '5' }, rect(0, 0, 12, 10), G);
check('a height in metres: the eaves under the roof', tall.eaves === 16 && tall.roofH === 5);
check('a shed is low, a slate roof is grey, a bridge and a tiny hut are left out', LC.buildingShape({ building: 'shed' }, rect(0, 0, 4, 4), G).eaves === 3.4 &&
  LC.buildingShape({ building: 'house', 'roof:material': 'slate' }, rect(0, 0, 9, 7), G).roofCol === LC.rgb565('#5b6470') &&
  LC.buildingShape({ building: 'bridge' }, rect(0, 0, 30, 8), G) === null && LC.buildingShape({ building: 'hut' }, rect(0, 0, 3, 3), G) === null);
const packed = LC.unpackBuildings(LC.packBuildings([house, tagged]));
check('buildings pack (0.2 m) and back', packed.length === 2 && packed[1].eaves === 15.4 && packed[1].roof === 2 && packed[1].roofCol === tagged.roofCol &&
  packed[0].ring.every(function (p, i) { return Math.abs(p.x - house.ring[i].x) < 0.11 && Math.abs(p.y - house.ring[i].y) < 0.11; }));

const oc = JSON.parse(read('data/osm-courses/oldcourse.json'));
check('the Old Course keeps the buildings round it once (not per plate)', oc.buildings && oc.buildings.count > 2000 && oc.buildings.data.length < 400000 && oc.plates.every(function (p) { return p.surround && p.surround.frame && !p.buildings; }), oc.buildings && oc.buildings.count + ' buildings, ' + Math.round(oc.buildings.data.length / 1024) + ' kB');

// ---------- the page ----------
const html = read('arcade.html'), save = read('arcade-save.js'), load = read('arcade-load.js'), imp = read('arcade-osm-import.js');
check('arcade.html loads arcade-map-buildings.js', /<script src="arcade-map-buildings\.js\?v=\d+"><\/script>/.test(html));
check('the flight asks it for the buildings in the way', /window\.MapBuildings\.hitAt\(threeX, threeZ, z\)/.test(html));
check('the import takes the plate\'s own from the course', /root\.MapBuildings\.set\(root\.MapBuildings\.fromCourse\(course, plate\)\)/.test(imp));
check('both saves keep them (theme_data.mapBuildings), a load reads them back', (save.match(/mapBuildings: window\._mapBuildings \|\| undefined/g) || []).length === 2 && /td\.mapBuildings && window\.MapBuildings\) window\.MapBuildings\.set\(td\.mapBuildings\)/.test(load));

(function () {
  let THREE = null;
  try { THREE = require(path.join(__dirname, 'node_modules', 'three', 'build', 'three.min.js')); } catch (e) { /* none */ }
  if (!THREE) { console.log('  (three.js not installed here: the mesh checks are skipped)'); return; }
  const scene = new THREE.Scene();
  const win = { THREE: THREE, scene: scene, TERRAIN_SIZE: 600, ACTIVE_BIOME: 'GLOBAL', setTimeout: function () {},
    atob: function (s) { return Buffer.from(s, 'base64').toString('binary'); }, btoa: function (s) { return Buffer.from(s, 'binary').toString('base64'); },
    getTerrainHeight: function (x, z) { return x * 0.05; } };
  win.window = win;
  vm.runInNewContext(read('arcade-house-kit.js'), win);
  vm.runInNewContext(read('arcade-map-buildings.js'), win);
  const MB = win.MapBuildings;
  // the course: a house at (100, 50) (y north), an L-shaped block, and a house 2 km away; the plate turned 90° and moved
  const L = [{ x: -40, y: -40 }, { x: -10, y: -40 }, { x: -10, y: -30 }, { x: -30, y: -30 }, { x: -30, y: -10 }, { x: -40, y: -10 }];
  const shapes = [LC.buildingShape({ building: 'house' }, rect(100, 50, 10, 6), G), LC.buildingShape({ building: 'house', 'building:levels': '2' }, L, G), LC.buildingShape({ building: 'house' }, rect(2000, 0, 10, 8), G)];
  const course = { buildings: { unit: 5, count: 3, data: LC.packBuildings(shapes) } };
  const plate = { surround: { frame: { angle: Math.PI / 2, ox: 20, oy: -10 } } };
  const mine = MB.fromCourse(course, plate);
  check('the plate takes the buildings in its surroundings, turned and moved by its frame', mine && mine.count === 2);
  MB.set(mine);
  check('built: the buildings in the scene, saved as set', MB.count() === 2 && MB.meshes().length >= 1 && win._mapBuildings && win._mapBuildings.data === mine.data && scene.children.indexOf(MB.meshes()[0]) >= 0);
  // the house: centre (105, 53) turned 90° -> (-53, 105), moved -> (-33, 95) north; in the world z = -95
  const g = MB.meshes()[0].geometry, pos = g.attributes.position.array, nor = g.attributes.normal.array;
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, yTop = -Infinity, lo = Infinity;
  const houseV = [];
  for (let i = 0; i < pos.length; i += 3) if (Math.abs(pos[i] + 33) < 8 && Math.abs(pos[i + 2] + 95) < 8) houseV.push(i);
  houseV.forEach(function (i) { x0 = Math.min(x0, pos[i]); x1 = Math.max(x1, pos[i]); z0 = Math.min(z0, pos[i + 2]); z1 = Math.max(z1, pos[i + 2]); yTop = Math.max(yTop, pos[i + 1]); lo = Math.min(lo, pos[i + 1]); });
  check('the house stands where the frame puts it (6 m across x, 10 m along z, the roof reaching past the walls)', Math.abs((x0 + x1) / 2 + 33) < 0.3 && Math.abs((z0 + z1) / 2 + 95) < 0.3 && x1 - x0 > 6 && x1 - x0 < 7.4 && z1 - z0 > 10 && z1 - z0 < 11.4, [x0, x1, z0, z1].map(function (v) { return v.toFixed(1); }).join(' '));
  const groundLo = Math.min(-36 * 0.05, -30 * 0.05);
  check('it stands on the ground, sunk under its lowest corner; its ridge above the eaves', Math.abs(lo - (groundLo - 0.3)) < 0.05 && yTop > lo + 0.3 + 6.4 + 1.5, lo.toFixed(2) + ' .. ' + yTop.toFixed(2));
  // every wall faces away from its building's middle
  let inward = 0, walls = 0;
  for (let i = 0; i < pos.length; i += 9) {
    const ny = nor[i + 1];
    if (Math.abs(ny) > 0.05) continue;
    walls++;
    const mx = (pos[i] + pos[i + 3] + pos[i + 6]) / 3, mz = (pos[i + 2] + pos[i + 5] + pos[i + 8]) / 3;
    // (the walls under the eaves: a chimney's sides face its own middle)
    const cx = Math.abs(mx + 33) < 8 && Math.abs(mz + 95) < 8 && (pos[i + 1] + pos[i + 4] + pos[i + 7]) / 3 < lo + 6 ? -33 : null;
    if (cx === null) continue;
    if ((mx - cx) * nor[i] + (mz + 95) * nor[i + 2] < 0) inward++;
  }
  check('the walls face out (their light falls on the outside)', walls > 0 && inward === 0, inward + ' of ' + walls + ' facing in');
  let flatTop = 0, slopes = 0;
  for (let i = 0; i < pos.length; i += 9) {
    const mx = (pos[i] + pos[i + 3] + pos[i + 6]) / 3, mz = (pos[i + 2] + pos[i + 5] + pos[i + 8]) / 3;
    if (nor[i + 1] > 0.99 && Math.abs(mz + 95) > 20) flatTop++;
    if (nor[i + 1] > 0.3 && nor[i + 1] < 0.99 && Math.abs(mx + 33) < 8 && Math.abs(mz + 95) < 8) slopes++;
  }
  check('the house has two roof slopes; the L-shaped block (no box) a flat roof', slopes === 4 && flatTop >= 4, slopes + ' slope triangles, ' + flatTop + ' flat');
  // the ball: inside the house below its roof -> out of the nearest wall; above it or off the plate -> nothing
  const hit = MB.hitAt(-33, -93, 1);
  check('a ball in the house is pushed out of its nearest wall, back the way it faces', hit && hit.solid && hit.type === 'BUILDING' && Math.abs(hit.safePos[1] - 89.9) < 0.2 && Math.abs(hit.n[1] + 1) < 1e-6, JSON.stringify(hit));
  check('a ball over its roof flies on', MB.hitAt(-33, -93, 20) === null);
  check('a ball beside it flies on', MB.hitAt(-33, -80, 1) === null);
  check('a saved set is checked', MB.clean({ unit: 5, data: 'AAA<b>A=' }).data === 'AAAbA=' && MB.clean({ unit: 0, data: 'AA' }) === null && MB.clean(null) === null);
  MB.set(null);
  check('cleared: out of the scene, nothing saved', MB.count() === 0 && scene.children.length === 0 && win._mapBuildings === undefined);
})();

console.log(failed ? '\n' + failed + ' check(s) failed' : '\nAll map building checks passed');
process.exit(failed ? 1 : 0);
