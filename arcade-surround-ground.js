/**
 * arcade-surround-ground.js: the ground round a real course's plate at its real heights.
 *
 * A plate built by hand has its edge at 0 and a flat plane round it (arcade.html surroundPlane). A plate from the map
 * (tools/osm-course, plate.relief.edge 'free') keeps its real ground out to its edge instead, and carries the real heights round it:
 * plate.surround.relief, a grid of 20 m over the land cover's square (2.4 km a side), in decimetres above the sea, with the real
 * height of the plate's level (zero). Here that becomes one mesh round the plate, painted by the surroundings' own shader (the land
 * cover's colours, its sea, the painted grass: a copy of surroundMat), so the hill behind the first tee, the town above the course and
 * the slope down to the beach run on past the plate's edge as they do there.
 *
 * The plate's edge: the mesh meets it exactly. Its first band (one grid step wide) is sewn to the plate's own edge, read every 2 m
 * from the plate (getTerrainHeight), and sewn again when the edge changes (a tool used near it). The plate's terrain pieces have
 * skirts below their edges (terrain-chunks.js), so no gap shows.
 * The sea: where the land cover has sea, the ground lies just under the sea's level (the real sea level, zero below the plate), and the
 * shader draws the sea there. The flat plane is cut away inside the square (surroundMat holeR), and beyond it where the horizon lies
 * (arcade-horizon.js).
 * Heights outside the plate: getTerrainHeight (arcade.html) asks heightAt here, so the trees of the belt, the buildings and anything
 * else set outside the plate stand on this ground.
 * Detail: a vertex every 10 m in Ultra (arcade-auto-quality.js), every 20 m otherwise; the heights are the same.
 *
 * Saved with the land cover (theme_data.landCover.relief: arcade-landcover.js keeps it).
 */
(function (root) {
    'use strict';
    const SEAM = 2;            // m between the points sewn to the plate's edge
    const UNDER = 0.03;        // m the seam lies under the plate's edge
    const SEA_DROP = 0.3;      // m under the sea's level where the map has sea

    let cur = null, hs = null, mesh = null, mat = null, edgeSig = '', watch = null;

    function half() { return ((root.G && root.G.TERRAIN_SIZE) || root.TERRAIN_SIZE || 600) / 2; }
    function b64ToInt16(b64) {
        const bin = root.atob(b64), u8 = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
        return new Int16Array(u8.buffer, 0, u8.length >> 1);
    }
    // what is kept with the land cover: checked (it is read back on every device that plays it)
    function clean(r, extent) {
        if (!r || typeof r !== 'object' || typeof r.dm !== 'string') return null;
        const n = Math.round(+r.n), step = +r.step, zero = +r.zero, scale = r.scale == null ? 1 : +r.scale;
        if (!(n >= 2 && n <= 512) || !(step > 0) || !isFinite(zero) || !(scale >= 0 && scale <= 5)) return null;
        if (extent && Math.abs((n - 1) * step - extent) > step) return null;
        const dm = r.dm.replace(/[^A-Za-z0-9+/=]/g, '');
        if (Math.floor(dm.length * 3 / 4) < n * n * 2 - 2 || dm.length > 4 * n * n) return null;
        return { n: n, step: step, zero: zero, scale: scale, dm: dm };
    }

    // a land made round a new course (arcade-surround-land.js): { made, n, step, zero, scale, cm (Int16Array, centimetres), seaY }. Its
    // finer grid (10 m) is drawn whole near the plate and every other line beyond NEAR
    const NEAR = 560;
    // the grid's height at x, z over the plate's level (bilinear), the sea's level where the map has sea
    function seaY() { return cur.made ? cur.seaY : -cur.zero * cur.scale - SEA_DROP; }
    function gridY(x, z) {
        const n = cur.n, ext = (n - 1) * cur.step, fx = (x + ext / 2) / cur.step, fz = (z + ext / 2) / cur.step;
        const c = Math.max(0, Math.min(n - 2, Math.floor(fx))), r = Math.max(0, Math.min(n - 2, Math.floor(fz))), tx = Math.max(0, Math.min(1, fx - c)), tz = Math.max(0, Math.min(1, fz - r));
        const h = ((hs[r * n + c] * (1 - tx) + hs[r * n + c + 1] * tx) * (1 - tz) + (hs[(r + 1) * n + c] * (1 - tx) + hs[(r + 1) * n + c + 1] * tx) * tz) / (cur.made ? 100 : 10);
        if (cur.made) return h - cur.zero;   // (its sea is in the heights)
        const sea = root.LandCover && root.LandCover.at ? root.LandCover.at(x, z) === 'sea' : false;
        if (sea || h <= 0.3) return seaY();
        return (h - cur.zero) * cur.scale;
    }
    function plateEdge(x, z) {
        const H = half(), ex = Math.max(-H, Math.min(H, x)), ez = Math.max(-H, Math.min(H, z));
        const y = (typeof root.getTerrainHeight === 'function' ? (root.getTerrainHeight(ex, ez) || 0) : 0) - UNDER;
        return cur.made ? Math.max(y, cur.seaY + 0.1) : y;   // the plate's own sea at its edge: its surface (arcade-plates.js WATER_Z), not its bed; lower, the bed's light blue showed in the gap
    }
    let meshStep = 20;
    // the ground at x, z outside the plate: in the first band blended from the plate's edge to the grid (as the mesh is sewn)
    function heightAt(x, z) {
        if (!cur) return 0;
        const H = half(), d = Math.max(Math.abs(x), Math.abs(z)) - H;
        if (d < meshStep) {
            const t = Math.max(0, d) / meshStep;
            return plateEdge(x, z) * (1 - t) + gridY(x, z) * t;
        }
        return gridY(x, z);
    }

    function material() {
        if (mat) return mat;
        const sm = root.surroundMat;
        if (!sm) return null;
        mat = sm.clone();
        mat.defines = Object.assign({}, mat.defines || {}, { SURROUND_GROUND: 1 });
        mat.onBeforeCompile = sm.onBeforeCompile;
        mat.customProgramCacheKey = function () { return 'surround-ground'; };
        mat.name = 'surround_ground';
        return mat;
    }
    function sceneOf() { return root.scene || (root.G && root.G.scene) || root._arcadeScene; }
    function setPlaneHole(r) {
        const u = root.surroundMat && root.surroundMat.userData && root.surroundMat.userData.holeR;
        if (u) u.value = r;
    }
    function clear() {
        const scene = sceneOf();
        if (mesh) { if (scene) scene.remove(mesh); if (mesh.parent) mesh.parent.remove(mesh); mesh.geometry.dispose(); }
        mesh = null;
        setPlaneHole(0);
    }

    // the mesh: the grid outside the first band, and the band sewn between the plate's edge and the grid
    function build() {
        const THREE = root.THREE, scene = sceneOf();
        clear();
        if (!THREE || !scene || !cur || !root.surroundMat) return 0;
        const ultra = !!(root.AutoQuality && root.AutoQuality.ultra && root.AutoQuality.ultra());
        const H = half(), made = !!cur.made, s = meshStep = ultra || made ? 10 : 20, E = (cur.n - 1) * cur.step / 2, Q = H + s;
        const pos = [], idx = [], keys = new Map();
        const vert = function (x, z, y) {
            const k = Math.round(x * 10) + ',' + Math.round(z * 10);
            let i = keys.get(k);
            if (i === undefined) { i = pos.length / 3; keys.set(k, i); pos.push(x, y, z); }
            return i;
        };
        const tri = function (a, b, c) {
            // facing up (counter-clockwise seen from above, +y): x right, z down the screen
            const ax = pos[a * 3], az = pos[a * 3 + 2], bx = pos[b * 3], bz = pos[b * 3 + 2], cx = pos[c * 3], cz = pos[c * 3 + 2];
            const ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
            if (Math.abs(ny) < 1e-9) return;
            if (ny > 0) idx.push(a, b, c); else idx.push(a, c, b);
        };
        // the grid
        const N = Math.round(2 * E / s);
        const gv = function (i, j) { const x = -E + i * s, z = -E + j * s; return vert(x, z, gridY(x, z)); };
        const wide = made && !ultra;   // beyond NEAR in cells twice as wide
        for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
            if (wide && Math.max(-E + i * s < 0 ? E - i * s : -E + (i + 1) * s, -E + j * s < 0 ? E - j * s : -E + (j + 1) * s) > NEAR) {
                if (i % 2 || j % 2) continue;
                // the cell's four corners; along the near square's edge the two halves of that side, so no gap opens there
                const X0 = -E + i * s, Z0 = -E + j * s, X1 = X0 + 2 * s, Z1 = Z0 + 2 * s, on = function (a, b, c) { return Math.abs(Math.abs(a) - NEAR) < 1e-6 && Math.min(Math.abs(b), Math.abs(c)) < NEAR; };
                const ring = [gv(i, j)];
                if (on(Z0, X0, X1)) ring.push(gv(i + 1, j)); ring.push(gv(i + 2, j));
                if (on(X1, Z0, Z1)) ring.push(gv(i + 2, j + 1)); ring.push(gv(i + 2, j + 2));
                if (on(Z1, X0, X1)) ring.push(gv(i + 1, j + 2)); ring.push(gv(i, j + 2));
                if (on(X0, Z0, Z1)) ring.push(gv(i, j + 1));
                if (ring.length === 4) { tri(ring[0], ring[1], ring[3]); tri(ring[1], ring[2], ring[3]); continue; }
                const mid = gv(i + 1, j + 1);
                for (let k = 0; k < ring.length; k++) tri(mid, ring[k], ring[(k + 1) % ring.length]);
                continue;
            }
            const x0 = -E + i * s, x1 = x0 + s, z0 = -E + j * s, z1 = z0 + s;
            // a cell inside the band's outer square is left to the band
            if (x0 >= -Q - 1e-6 && x1 <= Q + 1e-6 && z0 >= -Q - 1e-6 && z1 <= Q + 1e-6) continue;
            const a = gv(i, j), b = gv(i + 1, j), c = gv(i, j + 1), d = gv(i + 1, j + 1);
            tri(a, b, c); tri(b, d, c);
        }
        // the band: each side from corner to corner, the plate's edge every SEAM m (inner), the grid every s m (outer)
        const sides = [[[-H, -H], [H, -H], [-Q, -Q], [Q, -Q]], [[H, -H], [H, H], [Q, -Q], [Q, Q]], [[H, H], [-H, H], [Q, Q], [-Q, Q]], [[-H, H], [-H, -H], [-Q, Q], [-Q, -Q]]];
        sides.forEach(function (sd) {
            const inner = [], outer = [];
            const ni = Math.round(2 * H / SEAM), no = Math.round(2 * Q / s);
            for (let k = 0; k <= ni; k++) { const t = k / ni, x = sd[0][0] + (sd[1][0] - sd[0][0]) * t, z = sd[0][1] + (sd[1][1] - sd[0][1]) * t; inner.push({ t: t, i: vert(x, z, plateEdge(x, z)) }); }
            for (let k = 0; k <= no; k++) { const t = k / no, x = sd[2][0] + (sd[3][0] - sd[2][0]) * t, z = sd[2][1] + (sd[3][1] - sd[2][1]) * t; outer.push({ t: t, i: vert(x, z, gridY(x, z)) }); }
            let a = 0, b = 0;
            while (a < inner.length - 1 || b < outer.length - 1) {
                if (b >= outer.length - 1 || (a < inner.length - 1 && inner[a + 1].t <= outer[b + 1].t)) { tri(inner[a].i, inner[a + 1].i, outer[b].i); a++; }
                else { tri(inner[a].i, outer[b + 1].i, outer[b].i); b++; }
            }
        });
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setIndex(idx);
        g.computeVertexNormals();
        g.computeBoundingSphere();
        mesh = new THREE.Mesh(g, material());
        mesh.name = 'surround_ground';
        mesh.userData.surroundGround = true;
        mesh.receiveShadow = true;
        mesh.raycast = function () {};   // not picked by the builder's tools
        scene.add(mesh);
        setPlaneHole(made ? E - 4 : E);   // (made: the plane lies a hair lower and runs in under the edge, so no seam shows in the sea)
        edgeSig = signature();
        return idx.length / 3;
    }
    // the plate's edge, coarsely: when it changes (a tool used near it, the course's ground loaded), the band is sewn again
    function signature() {
        if (typeof root.getTerrainHeight !== 'function') return '';
        const H = half(), out = [];
        for (let k = -H; k <= H; k += 20) out.push(root.getTerrainHeight(k, -H).toFixed(2), root.getTerrainHeight(k, H).toFixed(2), root.getTerrainHeight(-H, k).toFixed(2), root.getTerrainHeight(H, k).toFixed(2));
        return out.join(',');
    }
    function watchEdge() {
        if (watch) return;
        watch = setInterval(function () {
            if (!cur) { clearInterval(watch); watch = null; return; }
            if (!mesh) { if (sceneOf() && root.THREE && root.surroundMat) build(); return; }
            if (signature() !== edgeSig) build();
        }, 1500);
    }

    // set (plate.surround.relief, or as saved), or clear with null
    function set(r, extent) {
        cur = r && r.made ? r : clean(r, extent);
        hs = cur ? (cur.made ? cur.cm : b64ToInt16(cur.dm)) : null;
        if (!cur) { clear(); return null; }
        if (sceneOf() && root.THREE && root.surroundMat) build();
        watchEdge();
        return cur;
    }
    // the land cover's kinds changed (its sea): build again
    function refresh() { if (cur && mesh) build(); }

    root.SurroundGround = {
        set: set, get: function () { return cur; }, active: function () { return !!cur; }, heightAt: heightAt, build: build, clear: clear,
        refresh: refresh, clean: clean, mesh: function () { return mesh; }
    };
})(typeof window !== 'undefined' ? window : globalThis);
