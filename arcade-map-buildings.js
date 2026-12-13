/**
 * arcade-map-buildings.js: the buildings round a real course, from the map, in the painted style.
 *
 * The converter (tools/osm-course/landcover.js) keeps every building on and round the course with its footprint, its height to the eaves,
 * its roof (flat, gabled or hipped, and how high) and its colours where OSM has them (course.buildings, packed in the course's metres).
 * A plate built from it (arcade-osm-import.js fromCourse) takes those within its surroundings' grid (2.4 km round it), turned and moved
 * as its holes are, and builds them here: walls and roofs with flat faces in the plate's painted light (TOON_LIGHT_GLSL), one mesh for
 * those near the plate (casting shadows) and one for the rest. Where OSM gives no height the kind of building gives one (a house two
 * storeys, a hotel four, a shed one); the colours not given are the stone, harling and slate of the place, varied house by house.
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
    const EAVE = 0.35;            // m the roof reaches past the walls
    // the place's own colours where OSM gives none: sandstone, grey stone and harling; slate and a few red tiles
    const WALLS = ['#c9b896', '#bfae8c', '#b3a48a', '#a9a396', '#e2ddd0', '#d8d0bd', '#cdbf9f'];
    const ROOFS = ['#59626e', '#4f5865', '#626a74', '#59626e', '#94503f'];
    const WALLS_DESERT = ['#efe6d4', '#e8dcc2', '#f3eee4', '#dccaa6'], ROOFS_DESERT = ['#b35a3c', '#a8553a', '#c0694a', '#8f8a82'];

    let cur = null;               // { unit, data } as saved (the plate's metres: x east, y north)
    let list = [];                // unpacked: { ring: [{x, z}], eaves, roofH, roof, wall, roofCol, base, top, box, onPlate }
    let meshes = [];
    let mat = null;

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
            const b = { eaves: a[i + 1] / unit, roofH: a[i + 2] / unit, roof: a[i + 3], wall: a[i + 4] + 32768, roofCol: a[i + 5] + 32768, ring: [] };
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
            a.push(b.ring.length, Math.round(b.eaves * unit), Math.round(b.roofH * unit), b.roof, b.wall - 32768, b.roofCol - 32768);
            for (const v of pts) a.push(v);
        });
        return new Int16Array(a);
    }
    function from565(v) { return new root.THREE.Color(((v >> 11) & 31) / 31, ((v >> 5) & 63) / 63, (v & 31) / 31); }
    function hash(x, y) { let h = Math.imul((x * 10) | 0, 374761393) ^ Math.imul((y * 10) | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
    function desert() { return /DESERT/.test(String(root.ACTIVE_BIOME || '')); }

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
        return { unit: UNIT, count: Math.min(mine.length, MAX), data: int16ToB64(pack(mine.slice(0, MAX), UNIT)) };
    }

    // ---------- the mesh ----------
    function ground(x, z) {
        const half = ((root.G && root.G.TERRAIN_SIZE) || root.TERRAIN_SIZE || 600) / 2;
        // off the plate: the ground round it (arcade-surround-ground.js, a real course's real heights), else the flat surroundings
        if (Math.abs(x) > half || Math.abs(z) > half) return root.SurroundGround && root.SurroundGround.active() ? root.SurroundGround.heightAt(x, z) : 0;
        if (typeof root.getTerrainHeight !== 'function') return 0;
        return root.getTerrainHeight(x, z) || 0;
    }
    function material() {
        if (mat) return mat;
        const THREE = root.THREE;
        mat = new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true });
        mat.name = 'map_buildings';
        mat.extensions = { derivatives: true };
        // the walls' windows and plinth, painted (no geometry): wallUv is (metres along the wall, metres up from the ground, the eaves'
        // height; y < 0 on roofs and gables). A window in each 3.2 m bay of each 3 m storey, fading out where they would shimmer.
        mat.onBeforeCompile = function (shader) {
            shader.vertexShader = 'attribute vec3 wallUv;\nvarying vec3 vWallUv;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vWallUv = wallUv;');
            shader.fragmentShader = 'varying vec3 vWallUv;\n' + shader.fragmentShader.replace('#include <color_fragment>', [
                '#include <color_fragment>',
                'if (vWallUv.y >= 0.0) {',
                '  float st = mod(vWallUv.y, 3.0), bay = mod(vWallUv.x, 3.2);',
                '  float win = step(1.0, st) * step(st, 2.2) * step(1.05, bay) * step(bay, 2.15) * step(vWallUv.y + 0.8, vWallUv.z);',
                '  win *= 1.0 - smoothstep(0.25, 0.7, length(fwidth(vWallUv.xy)));',
                '  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.19, 0.23, 0.29), win * 0.88);',
                '  diffuseColor.rgb *= mix(0.8, 1.0, step(0.7, vWallUv.y));',
                '}'
            ].join('\n'));
            if (typeof root.toonUniforms !== 'function' || !root.TOON_PARS_GLSL || !root.TOON_LIGHT_GLSL) return;
            root.toonUniforms(shader, null);
            shader.uniforms.uKeepColors = { value: 1.0 };
            shader.fragmentShader = root.TOON_PARS_GLSL + shader.fragmentShader.replace('#include <tonemapping_fragment>', root.TOON_LIGHT_GLSL);
        };
        mat.customProgramCacheKey = function () { return 'painted-map-buildings'; };
        return mat;
    }
    // a mesh being filled: triangles with one colour each, turned to face `out` (a direction away from the building)
    // (uv: each corner's wallUv, or none: not a wall)
    const NO_UV = [0, -1, 0];
    function Sink() { this.pos = []; this.col = []; this.uv = []; }
    Sink.prototype.tri = function (a, b, c, col, out, uv) {
        const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        let ua = uv ? uv[0] : NO_UV, ub = uv ? uv[1] : NO_UV, uc = uv ? uv[2] : NO_UV;
        if (nx * out[0] + ny * out[1] + nz * out[2] < 0) { let t = b; b = c; c = t; t = ub; ub = uc; uc = t; }
        this.pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
        this.uv.push(ua[0], ua[1], ua[2], ub[0], ub[1], ub[2], uc[0], uc[1], uc[2]);
        for (let i = 0; i < 3; i++) this.col.push(col.r, col.g, col.b);
    };
    Sink.prototype.quad = function (a, b, c, d, col, out, uv) {
        this.tri(a, b, c, col, out, uv ? [uv[0], uv[1], uv[2]] : null);
        this.tri(a, c, d, col, out, uv ? [uv[0], uv[2], uv[3]] : null);
    };

    // the footprint's smallest box: its long axis (u), short axis (v) and extents
    function box(ring) {
        let best = null;
        for (let i = 0; i < ring.length; i++) {
            const a = ring[i], b = ring[(i + 1) % ring.length], ang = Math.atan2(b.z - a.z, b.x - a.x), c = Math.cos(ang), s = Math.sin(ang);
            let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
            ring.forEach(function (p) { const u = p.x * c + p.z * s, v = -p.x * s + p.z * c; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); });
            const ar = (u1 - u0) * (v1 - v0);
            if (!best || ar < best.ar) best = { ar: ar, c: c, s: s, u0: u0, u1: u1, v0: v0, v1: v1 };
        }
        // u along the long side
        if (best.v1 - best.v0 > best.u1 - best.u0) best = { ar: best.ar, c: -best.s, s: best.c, u0: best.v0, u1: best.v1, v0: -best.u1, v1: -best.u0 };
        return best;
    }
    function areaXZ(ring) { let a = 0; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += ring[j].x * ring[i].z - ring[i].x * ring[j].z; return a / 2; }

    function addBuilding(sink, b) {
        const THREE = root.THREE, ring = b.ring, n = ring.length;
        let cx = 0, cz = 0;
        ring.forEach(function (p) { cx += p.x; cz += p.z; });
        cx /= n; cz /= n;
        const base = b.base, top = base + SINK + b.eaves;
        const r = hash(cx, cz), r2 = hash(cz + 7, cx - 3);
        const wallPal = desert() ? WALLS_DESERT : WALLS, roofPal = desert() ? ROOFS_DESERT : ROOFS;
        const wall = b.wall ? from565(b.wall) : new THREE.Color(wallPal[Math.floor(r * wallPal.length) % wallPal.length]);
        const roofC = b.roofCol ? from565(b.roofCol) : new THREE.Color(roofPal[Math.floor(r2 * roofPal.length) % roofPal.length]);
        // walls: each side of the footprint, facing away from the middle of the side's inside
        const ccw = areaXZ(ring) > 0;
        for (let i = 0; i < n; i++) {
            const a = ring[i], c = ring[(i + 1) % n], dx = c.x - a.x, dz = c.z - a.z;
            const out = ccw ? [dz, 0, -dx] : [-dz, 0, dx];   // (counter-clockwise in x, z: outside is to the right)
            // the windows' bays from the wall's middle (a short wall: none), counted from the ground (the base is sunk SINK under it)
            const len = Math.hypot(dx, dz), u0 = 1.6 - ((len / 2) % 3.2), e = len >= 2.6 ? b.eaves : 0;
            sink.quad([a.x, base, a.z], [c.x, base, c.z], [c.x, top, c.z], [a.x, top, a.z], wall, out,
                [[u0, -SINK, e], [u0 + len, -SINK, e], [u0 + len, b.eaves, e], [u0, b.eaves, e]]);
        }
        // the roof
        const bx = b.roof ? box(ring) : null;
        const fill = bx ? Math.abs(areaXZ(ring)) / bx.ar : 0;
        if (!bx || fill < 0.8 || b.roofH < 0.3) {
            // flat (or a footprint too far from a box for a pitched roof over it): the footprint at the eaves, its rim a little darker
            const contour = ring.map(function (p) { return new THREE.Vector2(p.x, p.z); });
            const tris = THREE.ShapeUtils.triangulateShape(contour, []);
            const fc = b.roof ? roofC : roofC.clone().lerp(wall, 0.55).multiplyScalar(0.92);
            tris.forEach(function (t) { sink.tri([ring[t[0]].x, top, ring[t[0]].z], [ring[t[1]].x, top, ring[t[1]].z], [ring[t[2]].x, top, ring[t[2]].z], fc, [0, 1, 0]); });
            return;
        }
        // pitched over the footprint's box, reaching EAVE past it: gabled (two slopes, the ends walls) or hipped (four slopes)
        const c = bx.c, s = bx.s, P = function (u, v, y) { return [u * c - v * s, y, u * s + v * c]; };
        const u0 = bx.u0 - EAVE, u1 = bx.u1 + EAVE, v0 = bx.v0 - EAVE, v1 = bx.v1 + EAVE, vm = (bx.v0 + bx.v1) / 2;
        const ridge = top + b.roofH, w = (v1 - v0) / 2;
        const hip = b.roof === 2 ? Math.min(w, (u1 - u0) / 2 - 0.05) : 0;
        const ra = P(u0 + hip, vm, ridge), rb = P(u1 - hip, vm, ridge);
        const e00 = P(u0, v0, top), e10 = P(u1, v0, top), e01 = P(u0, v1, top), e11 = P(u1, v1, top);
        const side = function (v) { const d = P(0, v, 0); return [d[0], 1, d[2]]; };
        sink.quad(e00, e10, rb, ra, roofC, side(-1));
        sink.quad(e01, e11, rb, ra, roofC, side(1));
        const endOut = function (u) { const d = P(u, 0, 0); return [d[0], 0.2, d[2]]; };
        if (hip > 0) {
            sink.tri(e00, e01, ra, roofC, endOut(-1));
            sink.tri(e10, e11, rb, roofC, endOut(1));
        } else {
            // the gable ends: wall up to the ridge (inside the walls' line, not out at the eaves)
            const g0 = P(bx.u0, bx.v0, top), g1 = P(bx.u0, bx.v1, top), gr0 = P(bx.u0, vm, ridge);
            const h0 = P(bx.u1, bx.v0, top), h1 = P(bx.u1, bx.v1, top), hr1 = P(bx.u1, vm, ridge);
            sink.tri(g0, g1, gr0, wall, endOut(-1));
            sink.tri(h0, h1, hr1, wall, endOut(1));
        }
    }

    function clear() {
        const scene = root.scene || (root.G && root.G.scene) || root._arcadeScene;
        meshes.forEach(function (m) { if (scene) scene.remove(m); if (m.parent) m.parent.remove(m); m.geometry.dispose(); });
        meshes = [];
    }
    function build() {
        const THREE = root.THREE, scene = root.scene || (root.G && root.G.scene) || root._arcadeScene;
        clear();
        if (!THREE || !scene || !list.length) return 0;
        const half = ((root.G && root.G.TERRAIN_SIZE) || root.TERRAIN_SIZE || 600) / 2;
        const near = new Sink(), far = new Sink();
        list.forEach(function (b) {
            let lo = Infinity, x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, cx = 0, cz = 0;
            b.ring.forEach(function (p) { lo = Math.min(lo, ground(p.x, p.z)); x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); cx += p.x; cz += p.z; });
            cx /= b.ring.length; cz /= b.ring.length;
            b.base = lo - SINK;
            b.top = b.base + SINK + b.eaves + b.roofH * 0.6;
            b.box = { x0: x0, x1: x1, z0: z0, z1: z1 };
            b.onPlate = x1 > -half - 5 && x0 < half + 5 && z1 > -half - 5 && z0 < half + 5;
            addBuilding(Math.max(Math.abs(cx), Math.abs(cz)) < NEAR ? near : far, b);
        });
        [[near, true], [far, false]].forEach(function (p) {
            const sk = p[0];
            if (!sk.pos.length) return;
            const g = new THREE.BufferGeometry();
            g.setAttribute('position', new THREE.Float32BufferAttribute(sk.pos, 3));
            g.setAttribute('color', new THREE.Float32BufferAttribute(sk.col, 3));
            g.setAttribute('wallUv', new THREE.Float32BufferAttribute(sk.uv, 3));
            g.computeVertexNormals();
            g.computeBoundingSphere();
            const m = new THREE.Mesh(g, material());
            m.castShadow = p[1]; m.receiveShadow = true;
            m.name = 'map_buildings_' + (p[1] ? 'near' : 'far');
            m.userData.mapBuildings = true;
            m.raycast = function () {};   // not picked by the builder's tools
            scene.add(m);
            meshes.push(m);
        });
        return list.length;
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
        return { unit: unit, count: +s.count || 0, data: s.data.replace(/[^A-Za-z0-9+/=]/g, '') };
    }
    // set (as fromCourse makes it, or as saved), or clear with null; builds them when the scene is there
    function set(s) {
        cur = clean(s);
        root._mapBuildings = cur || undefined;   // saved with the course (arcade-save.js theme_data.mapBuildings)
        list = [];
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
        count: function () { return list.length; }, meshes: function () { return meshes.slice(); }, clean: clean,
        _unpack: unpack, _pack: pack, _box: box
    };
})(typeof window !== 'undefined' ? window : globalThis);
