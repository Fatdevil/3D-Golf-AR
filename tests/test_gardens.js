/**
 * The gardens round the map's houses (arcade-gardens.js, Gardens): a house's walls face out whichever way its ring runs, its front is
 * the wall facing the road, the hedge stands between the house and the road (never on it, never in the house), a house on the street
 * has no front garden (its pavement), nothing grows on a
 * fairway or round a hotel, the same garden grows every time, the far gardens hide on a slow device, and the page's wiring (the
 * script, the call from the map's buildings, the graphics level, the lawn painted in the surroundings).
 * Run: node tests/test_gardens.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const read = function (f) { return fs.readFileSync(path.join(__dirname, '..', f), 'utf8'); };
let failed = 0;
function check(name, ok, detail) { console.log((ok ? '  ✅ ' : '  ❌ ') + name + (detail ? '  ' + detail : '')); if (!ok) failed++; }

const ring = function (x, z, w, d) { return [{ x: x - w / 2, z: z - d / 2 }, { x: x + w / 2, z: z - d / 2 }, { x: x + w / 2, z: z + d / 2 }, { x: x - w / 2, z: z + d / 2 }]; };
const inRing = function (x, z, r) {
    let inside = false;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[i], b = r[j]; if ((a.z > z) !== (b.z > z) && x < (b.x - a.x) * (z - a.z) / (b.z - a.z) + a.x) inside = !inside; }
    return inside;
};

(function () {
    let THREE = null;
    try { THREE = require(path.join(__dirname, 'node_modules', 'three', 'build', 'three.min.js')); } catch (e) { /* none */ }
    if (!THREE) { console.log('  (three.js not installed here: the mesh checks are skipped)'); return; }
    // the map: a road from z = 14 on (south of the house), a fairway west of x = -60
    const win = { THREE: THREE, TERRAIN_SIZE: 600 };
    win.window = win;
    win.LandCover = { at: function (x, z) { return z >= 14 ? 'road' : (x < -60 ? 'fairway' : 'town'); } };
    win.localGetTerrainAt = function (x, nz) { return { type: x < -60 ? 'FAIRWAY' : 'ROUGH' }; };
    vm.runInNewContext(read('arcade-gardens.js'), win);
    const G = win.Gardens;

    // the walls face out, a ring of either winding
    const cw = ring(0, 0, 10, 7), ccw = cw.slice().reverse();
    [cw, ccw].forEach(function (r, i) {
        const ws = G._walls(r);
        check('the walls face out of the house (' + (i ? 'one' : 'the other') + ' winding)', ws.length === 4 && ws.every(function (w) { return !inRing(w.mx + w.nx * 0.5, w.mz + w.nz * 0.5, r); }));
    });
    const fr = G._front(G._walls(cw));
    check('the front is the wall facing the road (south, z +)', fr && fr.w.nz > 0.9 && fr.d > 9 && fr.d < 12, fr ? fr.w.nz + ' at ' + fr.d : 'none');

    // a scene: a house by the road, a hotel, a house on the fairway's side
    const scene = new THREE.Scene();
    const ground = function () { return 0; };
    const house = { ring: cw, kind: 1 }, hotel = { ring: ring(200, 0, 12, 10), kind: 3 }, onFw = { ring: ring(-80, -40, 4, 4), kind: 1 };
    const neighbour = { ring: ring(14, 0, 8, 7), kind: 1 };
    const built = G.build([house, hotel, onFw, neighbour], ground, scene);
    check('gardens round the small houses only (not the hotel)', built === 3, built + ' gardens');
    const near = G.meshes().filter(function (m) { return m.name === 'map_gardens_near'; })[0];
    const paths = G.meshes().filter(function (m) { return m.name === 'map_gardens_paths'; })[0];
    check('the near gardens and a path are built', !!near && !!paths && near.geometry.attributes.position.count > 100);
    const P = near.geometry.attributes.position;
    let inHouse = 0, onRoad = 0, onFairway = 0, hedge = 0, tall = 0, maxY = 0;
    const deep = function (x, z, r) {   // more than 0.5 m inside the ring
        if (!inRing(x, z, r)) return false;
        return [[0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]].every(function (d) { return inRing(x + d[0], z + d[1], r); });
    };
    for (let i = 0; i < P.count; i++) {
        const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
        maxY = Math.max(maxY, y);
        if (y < 6 && (deep(x, z, cw) || deep(x, z, neighbour.ring))) inHouse++;
        if (z > 14.05) onRoad++;
        if (x < -60.05) onFairway++;
        if (z > 5 && z < 14 && x > -6 && x < 6 && y < 2) hedge++;
        if (y > 6) tall++;
    }
    check('nothing grows inside a house', inHouse === 0, inHouse + ' points');
    check('nothing grows on the road', onRoad === 0, onRoad + ' points');
    check('nothing grows on the fairway', onFairway === 0, onFairway + ' points');
    check('a hedge in the front garden, between the house and the road', hedge > 100, hedge + ' points');
    check('a garden tree shows over the eaves', tall > 0, 'top ' + maxY.toFixed(1) + ' m');
    let pathOk = true;
    const PP = paths.geometry.attributes.position;
    for (let i = 0; i < PP.count; i++) if (PP.getZ(i) < 3.4 || PP.getZ(i) > 15) pathOk = false;
    check('the path runs from the front wall to the road', pathOk && PP.count >= 6);

    // a row on the street (as along the 18th at St Andrews): the road 3 m from its front wall. No hedge, path or bush in front, nothing
    // within 2.5 m of the road
    win.LandCover.at = function (x, z) { return z >= 6.5 ? 'road' : 'town'; };
    G.build([{ ring: ring(0, 0, 30, 7), kind: 2 }], ground, scene);
    const sm = G.meshes().filter(function (m) { return m.name === 'map_gardens_near'; })[0];
    let front = 0;
    if (sm) for (let i = 0; i < sm.geometry.attributes.position.count; i++) if (sm.geometry.attributes.position.getZ(i) > 3.5 && sm.geometry.attributes.position.getY(i) < 3 && Math.abs(sm.geometry.attributes.position.getX(i)) < 14) front++;
    check('a row on the street: nothing in front of it (the pavement), no path', front === 0 && !G.meshes().some(function (m) { return m.name === 'map_gardens_paths'; }), front + ' points in front');
    let nearR = 0;
    if (sm) for (let i = 0; i < sm.geometry.attributes.position.count; i++) if (sm.geometry.attributes.position.getZ(i) > 4.0) nearR++;
    check('nothing within 2.5 m of the road', nearR === 0, nearR + ' points');
    win.LandCover.at = function (x, z) { return z >= 14 ? 'road' : (x < -60 ? 'fairway' : 'town'); };

    // the same garden every time
    const a = Array.from(P.array);
    G.build([house, hotel, onFw, neighbour], ground, scene);
    const b = Array.from(G.meshes().filter(function (m) { return m.name === 'map_gardens_near'; })[0].geometry.attributes.position.array);
    check('the same garden grows every time', a.length === b.length && a.every(function (v, i) { return v === b[i]; }));
    check('built again, the old meshes are gone', scene.children.filter(function (m) { return /^map_gardens/.test(m.name); }).length === G.meshes().length);

    // far away: fewer faces; hidden on a slow device
    const farHouse = { ring: ring(600, 0, 10, 7), kind: 1 };
    G.build([farHouse], ground, scene);
    const far = G.meshes().filter(function (m) { return m.name === 'map_gardens_far'; })[0];
    check('a garden far from the plate goes in the far mesh, without shadows', !!far && !far.castShadow);
    G.setAutoScale(0.4);
    check('on a slow device the far gardens are hidden', far && far.visible === false);
    G.setAutoScale(1);
    check('and shown again on a faster one', far && far.visible === true);
    G.build([{ ring: ring(1200, 0, 10, 7), kind: 1 }], ground, scene);
    check('no garden beyond ' + G.MAX_R + ' m', G.meshes().length === 0);
})();

// ---------- the page ----------
const html = read('arcade.html');
const iKit = html.indexOf('<script src="arcade-house-kit.js'), iG = html.indexOf('<script src="arcade-gardens.js'), iMB = html.indexOf('<script src="arcade-map-buildings.js');
check('the page loads the gardens after the house kit, before the map\'s buildings', iKit > 0 && iG > iKit && iG < iMB);
check('the map\'s buildings grow their gardens and clear them', /Gardens\.build\(list, ground, scene\)/.test(read('arcade-map-buildings.js')) && /Gardens\.clear\(\)/.test(read('arcade-map-buildings.js')));
check('the graphics level reaches the gardens', /Gardens\.setAutoScale\(L\.veg\)/.test(read('arcade-auto-quality.js')));
check('the town is painted as gardens round the plate (the garden flag and its shader)', /GARDEN = \{ town: 1 \}/.test(read('arcade-landcover.js')) && /float sGard = sLandF\.b \* sLandW;/.test(html));

if (failed) { console.log('\n' + failed + ' failed'); process.exit(1); }
console.log('\nAll garden checks passed');
