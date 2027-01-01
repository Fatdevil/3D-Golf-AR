/**
 * arcade-map-buildings.js: the buildings round a real course, from the map, in the painted style.
 *
 * The converter (tools/osm-course/landcover.js) keeps every building on and round the course with its footprint, its height to the eaves,
 * its roof (flat, gabled or hipped, and how high) and its colours where OSM has them (course.buildings, packed in the course's metres).
 * A plate built from it (arcade-osm-import.js fromCourse) takes those within its surroundings' grid (2.4 km round it), turned and moved
 * as its holes are, and builds them here with the painted houses' kit (arcade-house-kit.js: walls, windows, doors, roofs, chimneys in
 * the plate's painted light), one mesh for those near the plate (with all their details, casting shadows) and one for the rest. Where OSM gives no height the kind of building gives one (a house two
 * storeys, a hotel four, a shed one), and its kind (a house, a row, a hotel, a clubhouse, a shop, a church, a shed...) its windows,
 * doors and roof; the colours not given are the stone, harling and slate of the place, varied house by house.
 * Round the small houses grow their gardens (arcade-gardens.js: a hedge and a path at the front, bushes, a tree behind).
 * The buildings on the plate are in the way of the ball (hitAt, from the flight's obstacle check in arcade.html).
 *
 * Saved with the course (theme_data.mapBuildings, the plate's own in its metres) and read back when it is opened (arcade-load.js).
 */
(function (root) {
    'use strict';
    const UNIT = 5;               // packed in 0.2 m
    const EXTENT = 1200;          // m from the plate's centre: the surroundings' grid (arcade-landcover.js)
    const NEAR = 450;             // m: the mesh of the near ones casts shadows
    const MAX = 6000;
    const SINK = 0.3;             // m into the ground under the lowest corner (no gap on a slope)

    let cur = null;               // { unit, data } as saved (the plate's metres: x east, y north)
    let list = [];                // unpacked: { ring: [{x, z}], eaves, roofH, roof, wall, roofCol, base, top, box, onPlate }
    let meshes = [];

    function b64ToInt16(b64) {
        const bin = root.atob(b64), u = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
        return new Int16Array(u.buffer, 0, u.length >> 1);
    }
    function int16ToB64(a) {
        const u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
        let s = '';
        for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
        return root.btoa(s);
    }
    // [points, eaves, roof height, roof, wall colour, roof colour, x, y, ...] (landcover.js packBuildings); y north
    function unpack(a, unit) {
        const out = [];
        for (let i = 0; i + 6 <= a.length && out.length < MAX;) {
            const n = a[i];
            if (!(n >= 3 && n <= 64) || i + 6 + 2 * n > a.length) break;
            const b = { eaves: a[i + 1] / unit, roofH: a[i + 2] / unit, roof: a[i + 3] & 15, kind: a[i + 3] >> 4, wall: a[i + 4] + 32768, roofCol: a[i + 5] + 32768, ring: [] };
            for (let k = 0; k < n; k++) b.ring.push({ x: a[i + 6 + 2 * k] / unit, y: a[i + 7 + 2 * k] / unit });
            out.push(b);
            i += 6 + 2 * n;
        }
        return out;
    }
    function pack(bs, unit) {
        const a = [];
        bs.forEach(function (b) {
            const pts = [];
            for (const p of b.ring) {
                const x = Math.round(p.x * unit), y = Math.round(p.y * unit);
                if (Math.abs(x) > 32767 || Math.abs(y) > 32767) return;
                pts.push(x, y);
            }
            a.push(b.ring.length, Math.round(b.eaves * unit), Math.round(b.roofH * unit), (b.roof & 15) | ((b.kind || 0) << 4), b.wall - 32768, b.roofCol - 32768);
            for (const v of pts) a.push(v);
        });
        return new Int16Array(a);
    }
    function from565(v) { return new root.THREE.Color(((v >> 11) & 31) / 31, ((v >> 5) & 63) / 63, (v & 31) / 31); }

    // the plate's buildings from the course's (course.buildings) and the plate's frame (plate.surround.frame: turn, then move)
    function fromCourse(course, plate) {
        const cb = course && course.buildings, fr = plate && plate.surround && plate.surround.frame;
        if (!cb || !cb.data || !fr) return null;
        const unit = cb.unit || UNIT, all = unpack(b64ToInt16(cb.data), unit);
        const c = Math.cos(fr.angle), s = Math.sin(fr.angle), mine = [];
        all.forEach(function (b) {
            const ring = b.ring.map(function (p) { return { x: p.x * c - p.y * s + fr.ox, y: p.x * s + p.y * c + fr.oy }; });
            let cx = 0, cy = 0;
            ring.forEach(function (p) { cx += p.x; cy += p.y; });
            cx /= ring.length; cy /= ring.length;
            if (Math.abs(cx) > EXTENT - 20 || Math.abs(cy) > EXTENT - 20) return;
            b.ring = ring;
            mine.push(b);
        });
        // the nearest first (when there are more than MAX, the far ones are left)
        mine.sort(function (p, q) { return Math.hypot(p.ring[0].x, p.ring[0].y) - Math.hypot(q.ring[0].x, q.ring[0].y); });
        const out = { unit: UNIT, count: Math.min(mine.length, MAX), data: int16ToB64(pack(mine.slice(0, MAX), UNIT)) };
        // the landmarks (an obelisk, a turret: landcover.js landmarks), on the plate's frame, y north
        const lm = (course.landmarks || []).map(function (l) {
            const o = Object.assign({}, l);
            o.x = +(l.x * c - l.y * s + fr.ox).toFixed(2); o.y = +(l.x * s + l.y * c + fr.oy).toFixed(2);
            return o;
        }).filter(function (l) { return Math.abs(l.x) < EXTENT - 20 && Math.abs(l.y) < EXTENT - 20; });
        if (lm.length) out.landmarks = lm;
        if (course.look && course.look.south) out.south = true;   // whitewash and terracotta (arcade-house-kit.js region)
        return out;
    }

    // ---------- the mesh ----------
    function ground(x, z) {
        const half = ((root.G && root.G.TERRAIN_SIZE) || root.TERRAIN_SIZE || 600) / 2;
        // off the plate: the ground round it (arcade-surround-ground.js, a real course's real heights), else the flat surroundings
        if (Math.abs(x) > half || Math.abs(z) > half) return root.SurroundGround && root.SurroundGround.active() ? root.SurroundGround.heightAt(x, z) : 0;
        if (typeof root.getTerrainHeight !== 'function') return 0;
        return root.getTerrainHeight(x, z) || 0;
    }
    // the house itself: the painted houses' kit (arcade-house-kit.js), its colours from the map where it has them
    function addBuilding(sink, b, near) {
        const K = root.HouseKit;
        K.addHouse(sink, { ring: b.ring, base: b.base, eaves: b.eaves, roof: b.roof, roofH: b.roofH, kind: b.kind || 0,
            wallColor: b.wall ? from565(b.wall) : null, roofColor: b.roofCol ? from565(b.roofCol) : null }, near);
    }

    function clear() {
        const scene = root.scene || (root.G && root.G.scene) || root._arcadeScene;
        meshes.forEach(function (m) { if (scene) scene.remove(m); if (m.parent) m.parent.remove(m); m.geometry.dispose(); });
        meshes = [];
        if (root.Gardens) root.Gardens.clear();
    }
    function build() {
        const THREE = root.THREE, scene = root.scene || (root.G && root.G.scene) || root._arcadeScene;
        clear();
        if (!THREE || !scene || !list.length || !root.HouseKit) return 0;
        const half = ((root.G && root.G.TERRAIN_SIZE) || root.TERRAIN_SIZE || 600) / 2;
        const near = new root.HouseKit.Sink(), far = new root.HouseKit.Sink(), apron = { pos: [], shade: [] };
        list.forEach(function (b) {
            let lo = Infinity, x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, cx = 0, cz = 0;
            b.ring.forEach(function (p) { lo = Math.min(lo, ground(p.x, p.z)); x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); cx += p.x; cz += p.z; });
            cx /= b.ring.length; cz /= b.ring.length;
            b.base = lo - SINK;
            b.top = b.base + SINK + b.eaves + b.roofH * 0.6;
            b.box = { x0: x0, x1: x1, z0: z0, z1: z1 };
            b.onPlate = x1 > -half - 5 && x0 < half + 5 && z1 > -half - 5 && z0 < half + 5;
            const isNear = Math.max(Math.abs(cx), Math.abs(cz)) < NEAR;
            addBuilding(isNear ? near : far, b, isNear);
            root.HouseKit.addApron(apron, b.ring, ground);
        });
        [[near, true], [far, false]].forEach(function (p) {
            const sk = p[0];
            if (!sk.pos.length) return;
            const m = new THREE.Mesh(sk.geometry(), root.HouseKit.material());
            m.castShadow = p[1]; m.receiveShadow = true;
            m.name = 'map_buildings_' + (p[1] ? 'near' : 'far');
            m.userData.mapBuildings = true;
            m.raycast = function () {};   // not picked by the builder's tools
            scene.add(m);
            meshes.push(m);
        });
        // the cool shade at every house's foot, on the ground round it
        if (apron.pos.length) {
            const m = new THREE.Mesh(root.HouseKit.apronGeometry(apron), root.HouseKit.apronMaterial());
            m.name = 'map_buildings_foot';
            m.userData.mapBuildings = true;
            m.renderOrder = 1;
            m.raycast = function () {};
            scene.add(m);
            meshes.push(m);
        }
        // the landmarks the kit has no shape for
        const lmm = buildLandmarks(THREE);
        if (lmm) { scene.add(lmm); meshes.push(lmm); }
        // the gardens round the houses: hedges, paths, bushes and trees (arcade-gardens.js)
        if (root.Gardens) root.Gardens.build(list, ground, scene);
        return list.length;
    }

    // ---------- landmarks: an obelisk and a turret, faceted in the painted light (one tone a face) ----------
    let landmarkList = [];
    let lmMat = null;
    function landmarkMaterial(THREE) {
        if (lmMat) return lmMat;
        const m = new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true });
        m.name = 'map_landmark';
        m.onBeforeCompile = function (shader) {
            if (typeof root.toonUniforms !== 'function' || !root.TOON_PARS_GLSL || !root.TOON_LIGHT_GLSL) return;
            root.toonUniforms(shader, null);
            shader.uniforms.uKeepColors = { value: 1.0 };
            shader.fragmentShader = root.TOON_PARS_GLSL + shader.fragmentShader.replace('#include <tonemapping_fragment>', root.TOON_LIGHT_GLSL);
        };
        m.customProgramCacheKey = function () { return 'painted-landmark'; };
        lmMat = m;
        return m;
    }
    // a solid of revolution with `sides` faces: rings [[y, radius, colour]...] from the foot up, x, z its centre; the faces non-indexed
    function lathe(pos, col, x, z, sides, rings, turn) {
        const C = root.THREE.Color, c = new C();
        for (let k = 0; k < rings.length - 1; k++) {
            const a = rings[k], b = rings[k + 1];
            c.set(b[2] || a[2]);
            for (let i = 0; i < sides; i++) {
                const t0 = (i / sides) * Math.PI * 2 + (turn || 0), t1 = ((i + 1) / sides) * Math.PI * 2 + (turn || 0);
                const p = function (r, y, t) { return [x + Math.cos(t) * r, y, z + Math.sin(t) * r]; };
                const A = p(a[1], a[0], t0), B = p(a[1], a[0], t1), Cc = p(b[1], b[0], t1), D = p(b[1], b[0], t0);
                const k2 = 0.94 + ((i * 7 + k * 3) % 5) * 0.03;   // each face a little its own tone
                [A, D, Cc, A, Cc, B].forEach(function (v) { pos.push(v[0], v[1], v[2]); col.push(c.r * k2, c.g * k2, c.b * k2); });
            }
        }
    }
    function buildLandmarks(THREE) {
        if (!landmarkList.length) return null;
        const pos = [], col = [];
        landmarkList.forEach(function (l) {
            const x = l.x, z = -l.y, g = ground(x, z);
            if (l.kind === 'obelisk') {
                // on two steps and a die, a tapering shaft of pale sandstone, a pyramid on top
                const h = Math.max(6, Math.min(40, +l.h || 12)), w = h * 0.075, S = '#c9b996', D = '#b5a582';
                lathe(pos, col, x, z, 4, [[g - 0.5, w * 2.6 * Math.SQRT2, D], [g + 0.35, w * 2.6 * Math.SQRT2, D], [g + 0.35, w * 2.1 * Math.SQRT2, S], [g + 0.7, w * 2.1 * Math.SQRT2, S],
                    [g + 0.7, w * 1.6 * Math.SQRT2, S], [g + 2.2, w * 1.6 * Math.SQRT2, S], [g + 2.2, w * 1.25 * Math.SQRT2, D], [g + 2.5, w * Math.SQRT2, D],
                    [g + h - w * 1.6, w * 0.62 * Math.SQRT2, S], [g + h, 0.01, S]], Math.PI / 4);
            } else if (l.kind === 'turret') {
                // a round tower of the building's stone, string courses at each floor, its cone of the roof's slate and a finial
                const r = Math.max(1.5, Math.min(8, +l.r || 3)), h = Math.max(6, Math.min(80, +l.h || 20)), cone = Math.max(2, Math.min(20, +l.cone || r * 2));
                const wall = '#' + (l.wall ? from565(l.wall).getHexString() : 'a14e3a'), band = '#' + new THREE.Color(wall).multiplyScalar(0.78).getHexString();
                const roof = '#' + (l.roofCol ? from565(l.roofCol).getHexString() : '4e545e');
                const rings = [[g - 0.5, r, wall]];
                for (let y = 3.2; y < h - 0.4; y += 3.2) rings.push([g + y - 0.25, r, wall], [g + y - 0.25, r * 1.06, band], [g + y + 0.05, r * 1.06, band], [g + y + 0.05, r, band]);
                rings.push([g + h, r, wall], [g + h, r * 1.12, band], [g + h + 0.35, r * 1.12, band], [g + h + 0.35, r * 1.04, roof], [g + h + cone * 0.55, r * 0.5, roof], [g + h + cone, 0.08, roof],
                    [g + h + cone, 0.12, '#3a3c40'], [g + h + cone + 1.2, 0.02, '#3a3c40']);
                lathe(pos, col, x, z, 12, rings, 0);
            }
        });
        if (!pos.length) return null;
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
        geo.computeVertexNormals();
        const m = new THREE.Mesh(geo, landmarkMaterial(THREE));
        m.name = 'map_landmarks'; m.castShadow = true; m.receiveShadow = true;
        m.userData.mapBuildings = true;
        m.raycast = function () {};
        return m;
    }

    // ---------- in the way of the ball ----------
    function inRing(x, z, ring) {
        let inside = false;
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
            const a = ring[i], b = ring[j];
            if ((a.z > z) !== (b.z > z) && x < (b.x - a.x) * (z - a.z) / (b.z - a.z) + a.x) inside = !inside;
        }
        return inside;
    }
    // the ball at x, z (world), zUp m above the ground under it: inside a building on the plate lower than its roof -> pushed out of its
    // nearest wall (the same shape of hit as a wall's: arcade.html, the flight's obstacles)
    function hitAt(x, z, zUp) {
        for (let i = 0; i < list.length; i++) {
            const b = list[i];
            if (!b.onPlate || !b.box || x < b.box.x0 || x > b.box.x1 || z < b.box.z0 || z > b.box.z1) continue;
            if (zUp + ground(x, z) > b.top || !inRing(x, z, b.ring)) continue;
            let best = Infinity, px = x, pz = z;
            for (let k = 0, j = b.ring.length - 1; k < b.ring.length; j = k++) {
                const a = b.ring[j], c = b.ring[k], dx = c.x - a.x, dz = c.z - a.z, L = dx * dx + dz * dz;
                let t = L ? ((x - a.x) * dx + (z - a.z) * dz) / L : 0;
                t = Math.max(0, Math.min(1, t));
                const qx = a.x + t * dx, qz = a.z + t * dz, d = (qx - x) * (qx - x) + (qz - z) * (qz - z);
                if (d < best) { best = d; px = qx; pz = qz; }
            }
            const d = Math.sqrt(best) || 0.001, nx = (px - x) / d, nz = (pz - z) / d;
            return { type: 'BUILDING', solid: true, height: b.top - b.base, n: [nx, -nz, 0], safePos: [px + nx * 0.1, -(pz + nz * 0.1)] };
        }
        return null;
    }

    // what is kept with the course: checked (it is read back on every device that plays it)
    function clean(s) {
        if (!s || typeof s !== 'object' || typeof s.data !== 'string' || s.data.length > 4 * 1024 * 1024) return null;
        const unit = s.unit == null ? UNIT : +s.unit;
        if (!(unit > 0 && unit <= 100)) return null;
        const out = { unit: unit, count: +s.count || 0, data: s.data.replace(/[^A-Za-z0-9+/=]/g, '') };
        // the landmarks: at most 40, each a known kind with finite numbers
        if (Array.isArray(s.landmarks)) {
            const lm = s.landmarks.slice(0, 40).filter(function (l) { return l && (l.kind === 'obelisk' || l.kind === 'turret') && isFinite(l.x) && isFinite(l.y); })
                .map(function (l) { return { kind: l.kind, x: +l.x, y: +l.y, h: +l.h || 0, r: +l.r || 0, cone: +l.cone || 0, wall: (+l.wall | 0) & 0xffff, roofCol: (+l.roofCol | 0) & 0xffff }; });
            if (lm.length) out.landmarks = lm;
        }
        if (s.south === true) out.south = true;
        return out;
    }
    // set (as fromCourse makes it, or as saved), or clear with null; builds them when the scene is there
    function set(s) {
        cur = clean(s);
        root._mapBuildings = cur || undefined;   // saved with the course (arcade-save.js theme_data.mapBuildings)
        list = [];
        landmarkList = cur && cur.landmarks ? cur.landmarks : [];
        if (cur) {
            try {
                list = unpack(b64ToInt16(cur.data), cur.unit).map(function (b) { b.ring = b.ring.map(function (p) { return { x: p.x, z: -p.y }; }); return b; });
            } catch (e) { list = []; }
        }
        let tries = 0;
        const go = function () {
            const scene = root.scene || (root.G && root.G.scene) || root._arcadeScene;
            if (scene && root.THREE) { build(); return; }
            if (++tries < 60) setTimeout(go, 250);
        };
        go();
        return cur;
    }

    root.MapBuildings = {
        set: set, get: function () { return cur; }, fromCourse: fromCourse, build: build, clear: clear, hitAt: hitAt,
        count: function () { return list.length; }, landmarks: function () { return landmarkList.slice(); }, meshes: function () { return meshes.slice(); }, clean: clean,
        _list: function () { return list; }, _unpack: unpack, _pack: pack, _box: function (ring) { return root.HouseKit.box(ring); }
    };
})(typeof window !== 'undefined' ? window : globalThis);
