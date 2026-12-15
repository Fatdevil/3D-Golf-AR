/**
 * The houses in the painted style (arcade-house-kit.js, HouseKit) and the kind of building from the map (tools/osm-course/landcover.js):
 * the kinds read from OSM and kept through the packing, a row of houses gabled however long it is, a house with its plinth, roof
 * thickness and chimneys, a row with a chimney on each party wall, a flat-roofed block with its parapet and plant, the far ones without
 * the details, a curved front without corners between its pieces, the walls' layout rounded (no pixel changes it), and the page's wiring.
 * Run: node tests/test_house_kit.js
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
const rect = function (x, y, w, d) { return [{ x: x - w / 2, y: y - d / 2 }, { x: x + w / 2, y: y - d / 2 }, { x: x + w / 2, y: y + d / 2 }, { x: x - w / 2, y: y + d / 2 }]; };

// ---------- the kinds ----------
const kinds = { house: 1, terrace: 2, hotel: 3, clubhouse: 4, retail: 5, church: 6, garage: 7, warehouse: 8, school: 9, yes: 0 };
const got = Object.keys(kinds).map(function (k) { const b = LC.buildingShape({ building: k }, rect(0, 0, 12, 8), G); return b ? b.kind : null; });
check('each building gets its kind from the map', got.join(',') === Object.keys(kinds).map(function (k) { return kinds[k]; }).join(','), got.join(','));
const row = LC.buildingShape({ building: 'terrace' }, rect(0, 0, 60, 9), G);
check('a long row of houses (540 m²) is gabled: its span is a house\'s', row.roof === 1 && row.roofH > 2);
const club = LC.buildingShape({ building: 'clubhouse' }, rect(0, 0, 30, 14), G);
check('a clubhouse is hipped, a hotel flat', club.roof === 2 && LC.buildingShape({ building: 'hotel' }, rect(0, 0, 40, 16), G).roof === 0);
const packed = LC.packBuildings([row, club]);
const back = LC.unpackBuildings ? LC.unpackBuildings(packed) : null;
check('the kind is packed with the roof and read back (old data: kind 0)', back && back[0].kind === 2 && back[0].roof === 1 && back[1].kind === 4 && back[1].roof === 2);

// ---------- the houses ----------
(function () {
    let THREE = null;
    try { THREE = require(path.join(__dirname, 'node_modules', 'three', 'build', 'three.min.js')); } catch (e) { /* none */ }
    if (!THREE) { console.log('  (three.js not installed here: the mesh checks are skipped)'); return; }
    const win = { THREE: THREE, ACTIVE_BIOME: 'GLOBAL' };
    win.window = win;
    vm.runInNewContext(read('arcade-house-kit.js'), win);
    const K = win.HouseKit;
    const ring = function (x, z, w, d) { return [{ x: x - w / 2, z: z - d / 2 }, { x: x + w / 2, z: z - d / 2 }, { x: x + w / 2, z: z + d / 2 }, { x: x - w / 2, z: z + d / 2 }]; };
    const build = function (b, near) { const s = new K.Sink(); K.addHouse(s, Object.assign({ base: -0.3, roofH: 0, roof: 0, kind: 0 }, b), near); return s; };
    const ys = function (s) { const y = []; for (let i = 1; i < s.pos.length; i += 3) y.push(s.pos[i]); return y; };
    // a house 10 x 7, gabled, 6.4 m to the eaves, 3 m of roof
    const house = build({ ring: ring(0, 0, 10, 7), eaves: 6.4, roof: 1, roofH: 3, kind: 1 }, true);
    const hy = ys(house), hMax = Math.max.apply(null, hy);
    check('a house: its chimneys stand above its ridge (6.4 + 3 m)', hMax > 9.4 + 0.8, hMax.toFixed(2));
    let xMin = Infinity, xMax = -Infinity;
    for (let i = 0; i < house.pos.length; i += 3) { xMin = Math.min(xMin, house.pos[i]); xMax = Math.max(xMax, house.pos[i]); }
    check('its roof reaches past its gables (and only a little)', xMax > 5.2 && xMax < 5.6 && xMin < -5.2 && xMin > -5.6, xMin.toFixed(2) + ' .. ' + xMax.toFixed(2));
    let under = 0;
    for (let t = 0; t < house.pos.length; t += 9) {
        const ux = house.pos[t + 3] - house.pos[t], uy = house.pos[t + 4] - house.pos[t + 1], uz = house.pos[t + 5] - house.pos[t + 2];
        const vx = house.pos[t + 6] - house.pos[t], vy = house.pos[t + 7] - house.pos[t + 1], vz = house.pos[t + 8] - house.pos[t + 2];
        const ny = uz * vx - ux * vz, l = Math.hypot(uy * vz - uz * vy, ny, ux * vy - uy * vx);
        if (l > 1e-6 && ny / l < -0.5 && house.pos[t + 1] > 5) under++;
    }
    check('its roof has a thickness: the soffit under the overhang', under >= 4, under + ' faces looking down');
    const far = build({ ring: ring(0, 0, 10, 7), eaves: 6.4, roof: 1, roofH: 3, kind: 1 }, false);
    check('far away: no chimneys, plinth or soffit (fewer faces)', far.count() < house.count() / 3 && Math.max.apply(null, ys(far)) <= 9.4 + 1e-6, far.count() + ' vs ' + house.count());
    // a row 42 x 9: houses of ~7 m, a chimney on each party wall and at each end (7 stacks with their caps and pots)
    const rw = build({ ring: ring(0, 0, 42, 9), eaves: 6.4, roof: 1, roofH: 3.6, kind: 2 }, true);
    const xs = [];
    for (let i = 0; i < rw.pos.length; i += 3) if (rw.pos[i + 1] > 6.4 + 3.6 + 0.5) xs.push(rw.pos[i]);
    xs.sort(function (a, b) { return a - b; });
    let stacks = xs.length ? 1 : 0;
    for (let i = 1; i < xs.length; i++) if (xs[i] - xs[i - 1] > 2) stacks++;
    check('a row of houses: a chimney on each party wall and at each end', stacks === 7, stacks + ' stacks');
    // a flat-roofed block 30 x 20: the parapet over its roof and plant on it
    const blk = build({ ring: ring(0, 0, 30, 20), eaves: 12.4, kind: 3 }, true);
    const by = ys(blk), bMax = Math.max.apply(null, by);
    check('a flat-roofed block: a parapet over the roof, plant on it', by.some(function (y) { return Math.abs(y - (12.4 + 0.7)) < 0.01; }) && bMax > 12.4 + 1.8, bMax.toFixed(2));
    // the walls' style: the corners of a curved front (pieces turning 10 degrees) are not corners
    const arc = [];
    for (let k = 0; k <= 9; k++) arc.push({ x: 20 * Math.cos(k * Math.PI / 18), z: -20 * Math.sin(k * Math.PI / 18) });
    arc.push({ x: 0, z: 0 });
    const cs = build({ ring: arc, eaves: 6.4, kind: 0 }, true);
    let inner = 0, outer = 0;
    for (let i = 0; i < cs.st.length; i += 4) { const f = Math.round(cs.st[i + 3]); if (cs.uv[i + 3] > 3 && cs.uv[i + 3] < 4) { if (f & 6) outer++; else inner++; } }
    check('a curved front: no corner stones or lines between its pieces', inner > 0 && outer <= 2 * 6, inner + ' vertices without, ' + outer + ' with');
    check('every face has its edges to line (barycentric), a quad\'s diagonal hidden', cs.bary.length === cs.pos.length && cs.bary.some(function (v) { return v === 1; }));
    // the shader: the wall's layout from rounded lengths, the hashes from a rounded seed
    check('the windows\' layout never changes from pixel to pixel (rounded lengths and seed)', /L = floor\(vWallUv\.w \* 20\.0 \+ 0\.5\)/.test(K.FRAGMENT) && /seed = floor\(vStyle\.z \* 997\.0 \+ 0\.5\)/.test(K.FRAGMENT) && /floor\(\(run - 0\.6\) \/ bw \+ 0\.001\)/.test(K.FRAGMENT));
    // the south: whitewash and terracotta
    win.ACTIVE_BIOME = 'DESERT';
    check('in the south the roofs are terracotta', K.region() === 'south' && K.PAL.south.slate[0] === '#c4653f');
})();

// ---------- the page ----------
const html = read('arcade.html');
check('the page loads the kit before the map\'s buildings', html.indexOf('<script src="arcade-house-kit.js') > 0 && html.indexOf('<script src="arcade-house-kit.js') < html.indexOf('<script src="arcade-map-buildings.js'));
check('the map\'s buildings are built with the kit', /root\.HouseKit\.addHouse|K\.addHouse/.test(read('arcade-map-buildings.js')));

console.log(failed ? '\n❌ ' + failed + ' failed' : '\n✅ All house kit checks passed');
process.exit(failed ? 1 : 0);
