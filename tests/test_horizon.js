/**
 * The horizon round a real course (tools/osm-course/horizon.js, arcade-horizon.js): the ring of heights read the right way round (east
 * at angle 0, south at a quarter turn, as the builder's x and z), the sea's floor read as just below the sea, the real courses' plates
 * each with their own ring (and the same again when converted again), the ring built as ground facing up, hidden under the plane inside
 * the land cover's square, the plane stopped at that square while it is there, what is kept checked, and the page's wiring.
 * Run: node tests/test_horizon.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const zlib = require('zlib');
const read = function (f) { return fs.readFileSync(path.join(__dirname, '..', f), 'utf8'); };
let failed = 0;
function check(name, ok, detail) { console.log((ok ? '  ✅ ' : '  ❌ ') + name + (detail ? '  ' + detail : '')); if (!ok) failed++; }

const HZ = require(path.join(__dirname, '..', 'tools', 'osm-course', 'horizon.js'));
const core = require(path.join(__dirname, '..', 'tools', 'osm-course', 'osm-course-core.js'));
const dem = require(path.join(__dirname, '..', 'tools', 'osm-course', 'dem.js'));
const LCV = require(path.join(__dirname, '..', 'tools', 'osm-course', 'landcover.js'));
const DIR = path.join(__dirname, '..', 'data', 'osm-courses');
const i16 = function (b64) { const b = Buffer.from(b64, 'base64'); return new Int16Array(b.buffer, b.byteOffset, b.length >> 1); };

// ---------- the converter ----------
// a made-up world, the plate's x east and y north given straight as lon and lat: hills (300 m) to the east, the sea (its floor at
// -40 m) to the north, low land (10 m) elsewhere; the plate's level 10 m
const world = function (lat, lon) { return lon > 3000 ? 300 : (lat > 3000 ? -40 : 10); };
const ring = HZ.plateHorizon(world, function (x, y) { return { lat: y, lon: x }; }, 10);
const hv = i16(ring.h), far = HZ.NR - 1, at = function (i, j) { return hv[j * HZ.NA + i] / HZ.UNIT; };
check('a ring of ' + HZ.NA + ' angles x ' + HZ.NR + ' radii, from ' + HZ.R0 + ' to ' + HZ.R1 + ' m', hv.length === HZ.NA * HZ.NR && ring.na === HZ.NA && ring.nr === HZ.NR && Math.abs(HZ.radius(far) - HZ.R1) < 1e-6);
check('angle 0 is east (+x): the hills', at(0, far) === 300, String(at(0, far)));
check('a quarter turn is south (+z, the plate\'s -y): the low land', at(HZ.NA / 4, far) === 10, String(at(HZ.NA / 4, far)));
check('three quarters is north (-z): the sea, its floor read as just below the sea', at(HZ.NA * 3 / 4, far) === HZ.SEA_FLOOR, String(at(HZ.NA * 3 / 4, far)));
check('the plate\'s level, the highest and the sea\'s share kept', ring.zero === 10 && ring.max === 300 && ring.sea > 0.1 && ring.sea < 0.4, JSON.stringify({ z: ring.zero, max: ring.max, sea: ring.sea }));

// the real courses: every plate has its ring, the same again when converted again
['oldcourse', 'valderrama'].forEach(function (name) {
    const c = JSON.parse(fs.readFileSync(path.join(DIR, name + '.json'), 'utf8'));
    const all = c.plates.every(function (p) { return p.horizon && p.horizon.na === HZ.NA && p.horizon.nr === HZ.NR && isFinite(p.horizon.zero) && i16(p.horizon.h).length === HZ.NA * HZ.NR; });
    check(name + ': every plate has its ring', all);
    if (!fs.existsSync(path.join(DIR, name + '.far.dem.gz'))) { check(name + ': its far heights are kept', false); return; }
    const raw = zlib.gunzipSync(fs.readFileSync(path.join(DIR, name + '.osm.gz'))).toString('utf8');
    const sel = name === 'valderrama' ? { name: 'Valderrama' } : { id: c.osm.id };
    const sur = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(DIR, name + '.surround.json.gz'))).toString('utf8'));
    const again = core.convert(raw, sel, { height: dem.sampler(dem.readGrid(path.join(DIR, name + '.dem.gz'))), horizon: { api: HZ, height: dem.sampler(dem.readGrid(path.join(DIR, name + '.far.dem.gz'))) },
        landCover: LCV.forCourse(core, raw, sel, sur), ground: dem.blend(dem.readGrid(path.join(DIR, name + '.dem.gz')), dem.readGrid(path.join(DIR, name + '.mid.dem.gz')), 150), bareEarth: require(path.join(__dirname, '..', 'tools', 'osm-course', 'bare-earth.js')) });
    const same = again.plates.length === c.plates.length && again.plates.every(function (p, k) { return p.horizon && JSON.stringify(p.horizon) === JSON.stringify(c.plates[k].horizon); });
    check(name + ': converted again from the kept heights, the same rings', same);
});
const oc = JSON.parse(fs.readFileSync(path.join(DIR, 'oldcourse.json'), 'utf8'));
check('St Andrews: the sea in its ring (the bay and the Eden), its plates near the sea\'s level', oc.plates.every(function (p) { return p.horizon.sea > 0.15 && p.horizon.zero < 20; }));
const va = JSON.parse(fs.readFileSync(path.join(DIR, 'valderrama.json'), 'utf8'));
check('Valderrama: on its hill (60–110 m), higher hills round it, the bay below', va.plates.every(function (p) { return p.horizon.zero > 60 && p.horizon.zero < 110 && p.horizon.max > 200 && p.horizon.sea > 0.02; }));

// ---------- the page ----------
const html = read('arcade.html'), save = read('arcade-save.js'), load = read('arcade-load.js'), imp = read('arcade-osm-import.js');
check('the page loads arcade-horizon.js', /<script src="arcade-horizon\.js\?v=\d+"><\/script>/.test(html));
check('the plane stops at the square while there is a horizon (surroundMat uHorizonR)', /horizonR: \{ value: 0 \}/.test(html) && /if \(uHorizonR > 0\.0 && max\(abs\(vSurroundWorldPos\.x\), abs\(vSurroundWorldPos\.z\)\) > uHorizonR\) discard;/.test(html));
check('a plate from the map sets its ring', /root\.MapHorizon\.set\(plate\.horizon \|\| null\)/.test(imp));
check('both saves keep it (theme_data.mapHorizon), a load reads it back', (save.match(/mapHorizon: window\._mapHorizon \|\| undefined/g) || []).length === 2 && /td\.mapHorizon && window\.MapHorizon\) window\.MapHorizon\.set\(td\.mapHorizon\)/.test(load));
check('a new biome paints it again', /window\.MapHorizon\.refresh\(\)/.test(html));

(function () {
    let THREE = null;
    try { THREE = require(path.join(__dirname, 'node_modules', 'three', 'build', 'three.min.js')); } catch (e) { /* none */ }
    if (!THREE) { console.log('  (three.js not installed here: the mesh checks are skipped)'); return; }
    const scene = new THREE.Scene();
    const surroundMat = { userData: { horizonR: { value: 0 } } };
    const win = { THREE: THREE, scene: scene, surroundMat: surroundMat, CURRENT_BIOME_CONFIG: { oceanColor: '#1e3a5f', roughColor: '#4c7d32', fescueColor: '#7a8a45' },
        setTimeout: function () {}, atob: function (s) { return Buffer.from(s, 'base64').toString('binary'); } };
    win.window = win;
    vm.runInNewContext(read('arcade-horizon.js'), win);
    const MH = win.MapHorizon;
    check('a ring is kept as it came', !!MH.set(ring) && win._mapHorizon && win._mapHorizon.na === HZ.NA);
    const m = MH.mesh();
    check('built as one mesh in the scene, the plane stopped at the square', !!m && scene.children.indexOf(m) >= 0 && surroundMat.userData.horizonR.value === MH.SQUARE);
    const pos = m.geometry.attributes.position, nrm = m.geometry.attributes.normal;
    let up = true, hidden = true, highEast = -Infinity;
    for (let k = 0; k < pos.count; k++) {
        if (nrm.getY(k) <= 0) up = false;
        const x = pos.getX(k), z = pos.getZ(k), y = pos.getY(k);
        if (Math.max(Math.abs(x), Math.abs(z)) < MH.SQUARE && y > -1) hidden = false;
        if (x > 8000 && Math.abs(z) < 500) highEast = Math.max(highEast, y);
    }
    check('every face looks up', up);
    // a made land, every season: one colour and one normal per corner of the mesh (its own colour per face drew zigzags of snow and rock)
    const wall = Buffer.from(ring.h, 'base64'), hs = new Int16Array(wall.buffer.slice(wall.byteOffset, wall.byteOffset + wall.length));
    const shape = function (w) { win.ACTIVE_BIOME = w ? 'WINTER' : 'GLOBAL'; win.CURRENT_BIOME_CONFIG.fescueColor = w ? '#fafcff' : '#7a8a45'; win.MapHorizon.set({ na: ring.na, nr: ring.nr, r0: ring.r0, r1: ring.r1, zero: 0, max: ring.max, scale: 1, unit: ring.unit, h: hs, made: true, snow: true });
        const g = MH.mesh().geometry, p = g.attributes.position, c = g.attributes.color, seen = {}; let split = 0;
        for (let k = 0; k < p.count; k++) { if (p.getY(k) < 20) continue; const id = [p.getX(k), p.getZ(k)].map(Math.round).join(), v = [c.getX(k), c.getY(k), c.getZ(k)].map(function (q) { return q.toFixed(3); }).join(); if (seen[id] && seen[id] !== v) split++; seen[id] = v; }
        return { n: p.count, normals: g.attributes.normal.count, split: split, flat: Array.from(p.array).every(isFinite), top: Array.from(g.attributes.hzTop.array).filter(function (q, k) { return k % 2 === 0 && q > 0.5; }).length, tops: g.attributes.hzTop.count, box: [0, 1, 2].map(function (o) { let t = 0; for (let k = o; k < p.array.length; k += 3) t += p.array[k]; return Math.round(t); }).join() }; };
    win.SurroundGround = { active: function () { return true; }, heightAt: function () { return 4; }, get: function () { return { seaY: -0.6 }; } };   // the ring's inner corners lie on the land's edge
    const wi = shape(true), su = shape(false);
    const even = function (q) { return q.split === 0 && q.normals === q.n && q.tops === q.n && q.flat; };
    check('the mountains round a made land: coloured evenly over their corners, winter and summer, the same mesh', even(wi) && even(su) && wi.box === su.box, JSON.stringify([wi, su]));
    check('summer: snow on the peaks only (the shader draws its edge)', su.top > 0 && su.top < su.n && wi.top === 0, su.top + ' of ' + su.n);
    delete win.ACTIVE_BIOME; delete win.SurroundGround; win.CURRENT_BIOME_CONFIG.fescueColor = '#7a8a45'; MH.set(ring);
    check('a real course\'s horizon has neither', Array.from(MH.mesh().geometry.attributes.hzTop.array).every(function (q) { return q === 0; }));
    check('inside the land cover\'s square it lies under the plane', hidden);
    check('the hills in the east stand at their height over the plate\'s level (300 - 10 m)', Math.abs(highEast - 290) < 0.5, String(highEast));
    const col = m.geometry.attributes.color, sea = new THREE.Color('#1e3a5f');
    let seaNorth = false;
    for (let k = 0; k < pos.count; k++) if (pos.getZ(k) < -8000 && Math.abs(pos.getX(k)) < 300 && Math.abs(col.getX(k) - sea.r) < 0.05 && Math.abs(col.getZ(k) - sea.b) < 0.05) seaNorth = true;
    check('the sea in the north in the biome\'s sea colour, at the sea\'s level (10 m under the plate)', seaNorth);
    check('what is kept is checked: a broken ring is refused', !MH.clean({ na: 3, nr: 2, r0: 1, r1: 2, unit: 4, zero: 0, h: 'AAAA' }) && !MH.clean({ na: HZ.NA, nr: HZ.NR, r0: 1100, r1: 9500, unit: 4, zero: 0, h: 'AAAA' }) && !!MH.clean(ring));
    // a course whose ground runs on round the plate (c.free): the ring starts on that ground's edge, no ditch round it
    const land = function (x, z) { return 20 + x * 0.02; };
    win.SurroundGround = { active: function () { return true; }, heightAt: land, get: function () { return {}; } };
    MH.set(Object.assign({}, ring, { free: true }));
    const E = 1200, fp = MH.mesh().geometry.attributes.position; let low = Infinity, touch = 0, off = 0;
    for (let k = 0; k < fp.count; k++) {
        const x = fp.getX(k), y = fp.getY(k), z = fp.getZ(k), d = Math.max(Math.abs(x), Math.abs(z));
        low = Math.min(low, y);
        if (Math.abs(d - (E - 6)) < 0.01) { if (Math.abs(y - land(x, z)) < 0.5) touch++; else if (Math.abs(y - land(x, z) + 40) > 0.5) off++; } else if (d < E) off++;
    }
    check('fri mark: ringen börjar på markens kant runt om (och en kjol 40 m ned under den), inget annat innanför', touch > 500 && off === 0, touch + ' ' + off);
    check('ingenting 80 m under marken längre', low > -45, low);
    // one broken height far above all round it is not a mountain; a real top is
    const bad = i16(ring.h).slice(), at2 = 20 * HZ.NA + 90; bad[at2] = 400 * HZ.UNIT; const top2 = 12 * HZ.NA + 90; bad[top2] = 90 * HZ.UNIT;
    const V = MH._vertices(MH.clean(Object.assign({}, ring, { h: Buffer.from(bad.buffer).toString('base64') })));
    check('en trasig höjdpunkt (390 m över allt runt om) blir ingen pyramid, en vanlig topp står kvar', V[at2][5] < 20 && V[top2][5] === 90, V[at2][5] + ' ' + V[top2][5]);
    win.SurroundGround = undefined;
    MH.set(null);
    check('cleared: no mesh, the plane whole again', !MH.mesh() && scene.children.length === 0 && surroundMat.userData.horizonR.value === 0 && win._mapHorizon === undefined);
})();

console.log(failed ? '\n❌ ' + failed + ' failed' : '\n✅ All horizon checks passed');
process.exit(failed ? 1 : 0);
