/**
 * The ground round a real course's plate at its real heights (the plate's edge free): the tiles' false steps repaired
 * (tools/osm-course/dem.js repairSteps: a sheer-sided block goes, a hill stays), the roofs taken out of the ground
 * (bare-earth.js: lowered under a roof, never raised, a house that stands on the ground left as it is), the real courses' plates with
 * a free edge and the ground round them meeting it, and the mesh (arcade-surround-ground.js): faces up, sewn to the plate's edge, the
 * plane cut away inside, the heights outside the plate asked of it, what is kept checked, and the page's wiring.
 * Run: node tests/test_surround_ground.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const read = function (f) { return fs.readFileSync(path.join(__dirname, '..', f), 'utf8'); };
let failed = 0;
function check(name, ok, detail) { console.log((ok ? '  ✅ ' : '  ❌ ') + name + (detail ? '  ' + detail : '')); if (!ok) failed++; }

const dem = require(path.join(__dirname, '..', 'tools', 'osm-course', 'dem.js'));
const BE = require(path.join(__dirname, '..', 'tools', 'osm-course', 'bare-earth.js'));
const DIR = path.join(__dirname, '..', 'data', 'osm-courses');

// ---------- the tiles' false steps ----------
// a grid of ~5 m (0.000045° of latitude at the equator), 80 x 80: a gentle hill, a sheer block of 12 m (40 x 40 m) on it
const W = 80, grid = { format: 'dem/1', west: 0, south: 0, dLat: 0.000045, dLon: 0.000045, w: W, h: W, base: 0 };
const hill = function (c, r) { return 3 * Math.exp(-((c - 20) * (c - 20) + (r - 60) * (r - 60)) / 200); };
const vals = new Int16Array(W * W);
for (let r = 0; r < W; r++) for (let c = 0; c < W; c++) vals[r * W + c] = Math.round((hill(c, r) + (c >= 40 && c < 48 && r >= 20 && r < 28 ? 12 : 0)) * 10);
grid.dm = Buffer.from(vals.buffer).toString('base64');
const smp = dem.sampler(grid);
const at = function (c, r) { return smp(r * grid.dLat, c * grid.dLon); };
check('a sheer block in the tiles is taken out and filled from the ground round it', grid.repaired === 64 && Math.abs(at(44, 24) - hill(44, 24)) < 0.3, grid.repaired + ' cells, ' + at(44, 24).toFixed(2));
check('a hill is left as it is', Math.abs(at(20, 60) - 3) < 0.05 && Math.abs(at(25, 55) - hill(25, 55)) < 0.05);
check('a coarse grid (cells over 10 m) is not touched', (function () { const g = Object.assign({}, grid, { dLat: 0.00018, dLon: 0.00018 }); dem.sampler(g); return g.repaired === 0; })());
check('raw: the grid as it is', Math.abs(dem.sampler(grid, { raw: true })(24 * grid.dLat, 44 * grid.dLon) - (12 + hill(44, 24))) < 0.1);

// ---------- the roofs out of the ground ----------
const proj = { fwd: function (lat, lon) { return { x: lon, y: lat }; }, inv: function (x, y) { return { lat: y, lon: x }; } };
const sq = function (x, y, s) { return [{ x: x, y: y }, { x: x + s, y: y }, { x: x + s, y: y + s }, { x: x, y: y + s }]; };
const roofs = function (lat, lon) { return lon > 0 && lon < 20 && lat > 0 && lat < 20 ? 9 : 0; };   // a roof of 9 m on flat ground
const bare = BE.bareEarth(roofs, [{ ring: sq(0, 0, 20) }], proj);
check('under a roof the ground is put back at the level round it', Math.abs(bare(10, 10)) < 0.01 && Math.abs(bare(2, 18)) < 0.01, bare(10, 10).toFixed(2));
check('round it the ground is as it was', bare(-30, 10) === 0 && bare(10, 60) === 0);
const slope = function (lat, lon) { return lon * 0.1; };   // a slope, a house standing on it (the tiles read the ground there)
const onSlope = BE.bareEarth(slope, [{ ring: sq(40, 40, 15) }], proj);
check('a house that stands on the ground (no roof in the tiles) is left as it is', Math.abs(onSlope(47, 47) - 4.7) < 1e-9 && Math.abs(onSlope(42, 54) - 5.4) < 1e-9);
check('the ground is never raised', [[10, 10], [5, -3], [25, 25]].every(function (p) { return bare(p[0], p[1]) <= roofs(p[0], p[1]) + 1e-9; }));

// ---------- the real courses ----------
['oldcourse', 'valderrama'].forEach(function (name) {
    const c = JSON.parse(fs.readFileSync(path.join(DIR, name + '.json'), 'utf8'));
    const bad = [];
    c.plates.forEach(function (p) {
        const r = p.relief, s = p.surround && p.surround.relief;
        if (!r || r.edge !== 'free' || !s || s.n !== 121 || s.step !== 20) { bad.push(p.plate + ': no free edge or ground round it'); return; }
        // the plate's edge and the ground round it there: the same ground (the plate's is blurred a little)
        const cm = new Int16Array(new Uint8Array(Buffer.from(r.cm, 'base64')).buffer), N = r.n;
        const dm = new Int16Array(new Uint8Array(Buffer.from(s.dm, 'base64')).buffer), n = s.n, half = (n - 1) * s.step / 2;
        let sum = 0, k = 0;
        for (let i = 0; i <= 30; i++) {
            const x = -300 + i * 20;
            [[x, -300], [x, 300], [-300, x], [300, x]].forEach(function (q) {
                const pe = cm[Math.round((q[1] + 300) / r.step) * N + Math.round((q[0] + 300) / r.step)] / 100;
                const ge = (dm[Math.round((q[1] + half) / s.step) * n + Math.round((q[0] + half) / s.step)] / 10 - s.zero) * s.scale;
                if (ge > -s.zero + 0.5) { sum += Math.abs(pe - ge); k++; }
            });
        }
        if (k && sum / k > 0.8) bad.push(p.plate + ': edge and ground round it ' + (sum / k).toFixed(2) + ' m apart');
    });
    check(name + ': every plate\'s edge free, and the ground round it meets it (under 0.8 m apart on average)', bad.length === 0, bad.join('; '));
});
check('the heights round the courses are kept (mid.dem.gz)', fs.existsSync(path.join(DIR, 'oldcourse.mid.dem.gz')) && fs.existsSync(path.join(DIR, 'valderrama.mid.dem.gz')));

// ---------- the page ----------
const html = read('arcade.html'), lc = read('arcade-landcover.js'), mb = read('arcade-map-buildings.js');
check('the page loads arcade-surround-ground.js before the land cover', html.indexOf('arcade-surround-ground.js') > 0 && html.indexOf('arcade-surround-ground.js') < html.indexOf('arcade-landcover.js'));
check('outside the plate getTerrainHeight asks the ground round it', /window\.SurroundGround && window\.SurroundGround\.active\(\) && \(Math\.abs\(worldX\) > TERRAIN_SIZE \/ 2/.test(html));
check('the plane is cut away inside the ground round the plate (holeR), not the ground itself (SURROUND_GROUND)', /holeR: \{ value: 0 \}/.test(html) && /#ifndef SURROUND_GROUND[\s\S]{0,400}uHoleR > 0\.0[\s\S]{0,200}#endif/.test(html));
check('the land cover keeps its heights and hands them on', /SurroundGround\.clean\(s\.relief, extent\)/.test(lc) && /root\.SurroundGround\.set\(cur && cur\.relief \? cur\.relief : null/.test(lc));
check('the buildings off the plate stand on it', /root\.SurroundGround\.heightAt\(x, z\)/.test(mb));

(function () {
    let THREE = null;
    try { THREE = require(path.join(__dirname, 'node_modules', 'three', 'build', 'three.min.js')); } catch (e) { /* none */ }
    if (!THREE) { console.log('  (three.js not installed here: the mesh checks are skipped)'); return; }
    const scene = new THREE.Scene();
    const surroundMat = new THREE.MeshLambertMaterial();
    surroundMat.userData = { holeR: { value: 0 } };
    surroundMat.onBeforeCompile = function () {};
    // the plate: a slope of 1 % east (its edge at x = 300 is 3 m up); the ground round it: 20 m over the sea, the plate's level 15 m
    const plateH = function (x, z) { x = Math.max(-300, Math.min(300, x)); return x * 0.01; };
    const win = { THREE: THREE, scene: scene, surroundMat: surroundMat, TERRAIN_SIZE: 600, setTimeout: function () {}, setInterval: function () { return 1; }, clearInterval: function () {},
        atob: function (s) { return Buffer.from(s, 'base64').toString('binary'); }, getTerrainHeight: plateH };
    win.window = win;
    vm.runInNewContext(read('arcade-surround-ground.js'), win);
    const SG = win.SurroundGround;
    const n = 121, dmv = new Int16Array(n * n).fill(200);
    const rel = { n: n, step: 20, zero: 15, scale: 1, dm: Buffer.from(dmv.buffer).toString('base64') };
    check('kept as it came, and checked', !!SG.set(rel, 2400) && SG.active() && !SG.clean({ n: 3, step: 20, zero: 0, dm: 'AAAA' }, 2400) && !SG.clean(rel, 1000));
    const m = SG.mesh();
    check('built as one mesh, the plane cut away inside its square', !!m && scene.children.indexOf(m) >= 0 && surroundMat.userData.holeR.value === 1200);
    const pos = m.geometry.attributes.position, idx = m.geometry.index;
    let up = true, inside = 0, seamOk = true, farOk = true;
    for (let t = 0; t < idx.count; t += 3) {
        const a = idx.getX(t), b = idx.getX(t + 1), c = idx.getX(t + 2);
        const ny = (pos.getZ(b) - pos.getZ(a)) * (pos.getX(c) - pos.getX(a)) - (pos.getX(b) - pos.getX(a)) * (pos.getZ(c) - pos.getZ(a));
        if (ny <= 0) up = false;
        const cx = (pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3, cz = (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3;
        if (Math.abs(cx) < 299 && Math.abs(cz) < 299) inside++;
    }
    for (let k = 0; k < pos.count; k++) {
        const x = pos.getX(k), z = pos.getZ(k), y = pos.getY(k);
        if (Math.max(Math.abs(x), Math.abs(z)) === 300 && Math.abs(y - (plateH(x, z) - 0.03)) > 1e-6) seamOk = false;
        if (Math.max(Math.abs(x), Math.abs(z)) >= 400 && Math.abs(y - 5) > 1e-6) farOk = false;
    }
    check('every face looks up, none over the plate', up && inside === 0, inside + ' over the plate');
    check('sewn to the plate\'s edge (just under it)', seamOk);
    check('beyond, the ground at its height over the plate\'s level (20 - 15 m)', farOk);
    check('heights outside the plate: the ground round it, blended from the plate\'s edge in the first band', Math.abs(SG.heightAt(800, 0) - 5) < 1e-9 && Math.abs(SG.heightAt(300.001, 0) - (3 - 0.03)) < 0.01 && Math.abs(SG.heightAt(310, 0) - ((3 - 0.03) * 0.5 + 5 * 0.5)) < 0.01);
    SG.set(null);
    check('cleared: no mesh, the plane whole again', !SG.mesh() && scene.children.length === 0 && surroundMat.userData.holeR.value === 0 && !SG.active());
})();

console.log(failed ? '\n❌ ' + failed + ' failed' : '\n✅ All surround ground checks passed');
process.exit(failed ? 1 : 0);
