/**
 * The white fence and the stone bridge (arcade-fences.js): the white rails are white and keep the fence's height and collision, the
 * bridge humps over a low channel with an arch (none over level ground) and has no collision; the converter makes a white fence of a
 * fence mapped white and a stone bridge of a footbridge of cobbles (osm-course-core.js fenceKind, bridgeKind), the Old Course's 18th
 * has the Swilken Bridge and its white rails; the page's wiring.
 * Run: node tests/test_bridge_fence.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const read = function (f) { return fs.readFileSync(path.join(__dirname, '..', f), 'utf8'); };
let failed = 0;
function check(name, ok, detail) { console.log((ok ? '  ✅ ' : '  ❌ ') + name + (detail ? '  ' + detail : '')); if (!ok) failed++; }

let THREE = null;
try { THREE = require(path.join(__dirname, 'node_modules', 'three', 'build', 'three.min.js')); } catch (e) { /* none */ }
if (!THREE) console.log('  (three.js not installed here: the build checks are skipped)');
else {
    // a channel 2 m deep between x = 8 and x = 12
    const ground = function (x) { return x > 8 && x < 12 ? -2 : 0; };
    let flat = false;
    const win = { THREE: THREE, localGetTerrainAt: function (x) { return { z: flat ? 0 : ground(x) }; }, inkOn: function () { return false; }, ACTIVE_BIOME: 'GLOBAL' };
    win.window = win;
    vm.runInNewContext(read('arcade-fences.js'), { window: win, globalThis: win, setInterval: function () { return 0; }, clearInterval: function () {} });
    const line = function () { return [new THREE.Vector3(5, 0, 0), new THREE.Vector3(15, 0, 0)]; };
    // the white fence: the wood fence's shape, white
    const wf = win.buildFenceMesh('WHITE_FENCE', line()), wd = win.buildFenceMesh('WOOD_FENCE', line());
    let light = 0, all = 0;
    wf.children.forEach(function (m) { if (m.isInstancedMesh && !m.userData.fenceInk) for (let i = 0; i < m.count; i++) { const c = new THREE.Color(); m.getColorAt(i, c); all++; if (c.r > 0.85 && c.g > 0.85 && c.b > 0.8) light++; } });
    check('the white fence is white', all > 0 && light === all, light + ' / ' + all);
    check('it has the wood fence\'s collision points and pieces', wf.userData.collisionPts.length === wd.userData.collisionPts.length && wf.children.length === wd.children.length);
    // the bridge
    const br = win.buildFenceMesh('STONE_BRIDGE', line());
    const box = new THREE.Box3().setFromObject(br);
    check('the bridge humps above the banks', box.max.y > 0.9 && box.max.y < 2.2, box.max.y.toFixed(2) + ' m');
    check('over the low channel it has an arch', br.userData.bridge && br.userData.bridge.arch > 0.45, (br.userData.bridge.arch || 0).toFixed(2) + ' m');
    check('it is about 3 m wide', Math.abs((box.max.z - box.min.z) - 3.2) < 0.4, (box.max.z - box.min.z).toFixed(2) + ' m');
    check('no collision (the ball flies through, as through a hedge)', Array.isArray(br.userData.collisionPts) && br.userData.collisionPts.length === 0);
    flat = true;
    const lv = win.buildFenceMesh('STONE_BRIDGE', line());
    check('over level ground: an arch under a hump that is high enough, a short one is solid', lv.userData.bridge.arch > 0.45 && win.buildFenceMesh('STONE_BRIDGE', [new THREE.Vector3(0, 0, 0), new THREE.Vector3(3, 0, 0)]).userData.bridge.arch === 0, lv.userData.bridge.arch.toFixed(2) + ' m');
    check('the same line builds the same bridge', JSON.stringify(win.buildFenceMesh('STONE_BRIDGE', line()).children[0].geometry.attributes.color.array.slice(0, 30)) === JSON.stringify(lv.children[0].geometry.attributes.color.array.slice(0, 30)));
}

// the converter
const core = require(path.join(__dirname, '..', 'tools', 'osm-course', 'osm-course-core.js'));
check('a fence mapped white is a white fence; others as before', core.fenceKind({ barrier: 'fence', colour: 'white' }) === 'WHITE_FENCE' && core.fenceKind({ barrier: 'fence' }) === 'WOOD_FENCE' && core.fenceKind({ barrier: 'wall', colour: 'white' }) === 'STONE_WALL');
check('a footbridge of cobbles is a stone bridge', core.bridgeKind({ bridge: 'yes', highway: 'path', golf: 'path', surface: 'unhewn_cobblestone' }) === 'STONE_BRIDGE' && core.bridgeKind({ bridge: 'yes', highway: 'footway', 'bridge:structure': 'arch' }) === 'STONE_BRIDGE');
check('a timber bridge, a road\'s bridge and a path not on a bridge are not', !core.bridgeKind({ bridge: 'yes', highway: 'service', surface: 'wood' }) && !core.bridgeKind({ bridge: 'yes', highway: 'primary', surface: 'asphalt' }) && !core.bridgeKind({ highway: 'path', surface: 'sett' }));
const oc = JSON.parse(read('data/osm-courses/oldcourse.json'));
const p18 = oc.plates.find(function (p) { return p.plate === 18; });
const swilken = (p18.barriers || []).filter(function (b) { return b.kind === 'STONE_BRIDGE' && b.osm === 133791340; });
check('the 18th has the Swilken Bridge, and no road drawn under it', swilken.length === 1 && !(p18.roads || []).some(function (r) { return r.osm === 133791340; }));
check('and its white rails', (p18.barriers || []).filter(function (b) { return b.kind === 'WHITE_FENCE'; }).length >= 5);

// the course's corrections and its landmarks (landcover.js applyFix, landmarks)
const lc = require(path.join(__dirname, '..', 'tools', 'osm-course', 'landcover.js'));
const fixData = { nodes: new Map([[1, { id: 1, lat: 0, lon: 0, tags: { historic: 'monument' } }]]), ways: [{ id: 7, nodes: [], tags: { building: 'yes' } }], relations: [] };
lc.applyFix(fixData, { tags: { 'node/1': { memorial: 'obelisk', height: '14' }, 'way/7': { 'building:levels': '6' } } });
check('a correction puts its tags on the map\'s element, keeping its own', fixData.nodes.get(1).tags.memorial === 'obelisk' && fixData.nodes.get(1).tags.historic === 'monument' && fixData.ways[0].tags['building:levels'] === '6');
const lms = lc.landmarks([fixData], { fwd: function (la, lo) { return { x: lo * 1000, y: la * 1000 }; } }, core);
check('a monument mapped as an obelisk is a landmark, with its height', lms.length === 1 && lms[0].kind === 'obelisk' && lms[0].h === 14);
const fix = JSON.parse(read('data/osm-courses/oldcourse.fix.json'));
check('the Old Course\'s corrections: Hamilton Grand red and taller with its turret, the clubhouse, the Martyrs\' Monument', fix.tags['relation/19738624']['fix:turret'] === 'yes' && +fix.tags['relation/19738624']['building:levels'] >= 6 && !!fix.tags['way/1147638655'] && fix.tags['node/2696410145'].memorial === 'obelisk');
check('the course carries them: a turret and an obelisk', (oc.landmarks || []).some(function (l) { return l.kind === 'turret'; }) && (oc.landmarks || []).some(function (l) { return l.kind === 'obelisk' && l.h === 14; }));
check('the Swilken Burn walled in stone, narrow, without reeds (the course\'s shore), put on by the import', oc.shore && oc.shore.style === 'STONE' && oc.shore.plants === 'off' && /root\.setShoreStyle\(sh\.style, true\)/.test(read('arcade-osm-import.js')));
const imp = read('arcade-osm-import.js'), va = JSON.parse(read('data/osm-courses/valderrama.json'));
check('the Old Course is a links course: its rough painted fescue in drifts beyond a band round the play; Valderrama keeps its rough', oc.links && oc.links.fescue === true && oc.links.band >= 2 && !va.links && /if \(course\.links\) \{ try \{ summary\.fescue = paintLinksFescue\(plate, course\.links, !!course\.planned\)/.test(imp));
check('the fescue comes in over a ramp of masks in thinning clumps, and the heath\'s 5 m cells are looked up through a warp (no stepped edge)', /const ramp = \[mask\(W0\)/.test(imp) && /if \(p < 1 && clump > p\) continue/.test(imp) && /LC\.at\(wx, wz\) === 'dune'/.test(imp));
check('the ground under the fescue keeps a green-gold bottom between the tussocks', /fesGreen/.test(fs.readFileSync(path.join(__dirname, '..', 'arcade.html'), 'utf8')));
check('the fescue paints over the rough only, never the town on the plate, with the links fescue\'s colour', /if \(type !== ROUGH && type !== DEEP\) continue;/.test(imp) && /nm === 'road' \|\| nm === 'building' \|\| !planned && \(nm === 'town' \|\| nm === 'farm'\)/.test(imp) && /cfg\.linksColor/.test(imp));
const mb = read('arcade-map-buildings.js');
check('the plate takes the landmarks near it, saved with its buildings and checked when read back', /out\.landmarks = lm/.test(mb) && /l\.kind === 'obelisk' \|\| l\.kind === 'turret'/.test(mb) && /map_landmarks/.test(mb));

// the page
const html = read('arcade.html');
check('the builder has a white fence and a stone bridge', html.indexOf("executeSplinePath('WHITE_FENCE')") > 0 && html.indexOf("executeSplinePath('STONE_BRIDGE')") > 0);
check('the white fence stops the ball as the wood fence does', /obj\.type === 'WOOD_FENCE' \|\| obj\.type === 'WHITE_FENCE'\) \{ radius = 0\.2; height = 1\.2; \}/.test(html));
check('both are built again when the ground changes', /obj\.type === 'WHITE_FENCE' \|\| obj\.type === 'STONE_BRIDGE'/.test(html));
const i18n = read('i18n.js');
check('named in English and Swedish', /"spline_stone_bridge": "Stone bridge"/.test(i18n) && /"spline_stone_bridge": "Stenbro"/.test(i18n) && /"spline_white_fence": "Vitt staket"/.test(i18n));

if (failed) { console.log('\n' + failed + ' failed'); process.exit(1); }
console.log('\nAll bridge and fence checks passed');
