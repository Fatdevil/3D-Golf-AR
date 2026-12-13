/**
 * arcade-gardens.js: the gardens round the houses of a real course, in the painted style (window.Gardens).
 *
 * The houses from the map (arcade-map-buildings.js) stood on bare grass, cut out and pasted on. Each small house (a house, a row, a
 * building of no kind, a shed) now gets a garden round it, grown the same way every time from where it stands:
 *   - a hedge along its front (the wall facing the nearest road on the map, arcade-landcover.js), when the road is 6 m or more away, with a gap where the
 *     path goes through; a few fronts have none;
 *   - a gravel path from the front wall to the gap and on to the road;
 *   - bushes along its walls (green, a few in flower);
 *   - one to three garden trees behind it, where they fit, tall enough to show over the roof; a small one in a deep front garden.
 * Nothing grows on another house, within 2.5 m of a road, on water, sand, or the plate's fairways, greens, tees and bunkers. A house
 * that stands on the street (the road closer than 6 m to its front, as the rows along the 18th at St Andrews) has no front garden at all. The bushes, hedges and trees are
 * rounded clumps of a few flat faces each (the hedges' and the stones' shapes, arcade-fences.js), one tone a face in the plate's painted
 * light, merged into a few meshes: one near the plate (casting shadows; the nearest clumps rounder) and one for the rest (half the bushes). They are not in the ball's
 * way (the houses are): a garden on the plate is out of play anyway.
 * The lawn round the houses is painted in the surroundings' shader (arcade.html: the garden flag of arcade-landcover.js).
 */
(function (root) {
    'use strict';
    const NEAR = 450;            // m from the plate's centre: shadows, every bush
    const FINE = 220;            // m: rounder clumps (four times the faces)
    const MAX_R = 900;           // m: no gardens beyond (too small to see)
    const MAX_AREA = 700;        // m² of footprint: bigger buildings get no garden
    const ROAD_CLEAR = 2.5;      // m kept clear of a road (its pavement and verge)
    const FRONT_MIN = 6;         // m from the front wall to the road for a front garden (a hedge and a path); closer: the house is on the street
    const KINDS = { 0: 1, 1: 1, 2: 1, 7: 1 };
    const NO_GROW = { road: 1, sea: 1, water: 1, sand: 1, fairway: 1, green: 1 };
    const NO_GROW_PLATE = { FAIRWAY: 1, GREEN: 1, FOREGREEN: 1, TEE: 1, BUNKER: 1, SAND: 1, WATER: 1, 'SEMI-ROUGH': 1, WASTE: 1 };
    const GREENS = ['#3f7a3a', '#4b8843', '#367034', '#55914a', '#46803f'];
    const HEDGE = ['#3d7638', '#477f40', '#376f34'];
    const TOPS = ['#5a9a4c', '#65a653', '#6aa158'];
    const FLOWERS = ['#e39aa8', '#f1e7d4', '#b590c9', '#efc95a', '#e07a5f'];
    const TREE = ['#4f8a45', '#5b9449', '#447c3f', '#6b9a4c', '#8aa34f'];
    const TRUNK = ['#6e5642', '#5e4a3a', '#7a6049'];
    const GRAVEL = ['#c9b99a', '#bfae8f', '#d2c3a4'];
    const BLOSSOM = ['#e8b4c0', '#efdcd6', '#dca2b4'];   // a small tree in flower: cherry and apple, pale
    const FAR_MIN = 0.6;         // the automatic graphics level's share below which the far gardens are hidden

    let meshes = [];
    let stats = {};
    let autoScale = 1;

    function rng(seed) { let a = seed >>> 0; return function () { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
    function pick(r, list) { return list[Math.floor(r() * list.length) % list.length]; }
    function area(ring) { let a = 0; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += (ring[j].x + ring[i].x) * (ring[j].z - ring[i].z); return Math.abs(a) / 2; }
    function inRing(x, z, ring) {
        let inside = false;
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
            const a = ring[i], b = ring[j];
            if ((a.z > z) !== (b.z > z) && x < (b.x - a.x) * (z - a.z) / (b.z - a.z) + a.x) inside = !inside;
        }
        return inside;
    }
    function distToRing(x, z, ring) {
        let best = Infinity;
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
            const a = ring[j], b = ring[i], dx = b.x - a.x, dz = b.z - a.z, L = dx * dx + dz * dz;
            const t = L ? Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / L)) : 0;
            best = Math.min(best, Math.hypot(a.x + t * dx - x, a.z + t * dz - z));
        }
        return best;
    }

    // ---------- where things may grow ----------
    // the houses in cells of 25 m, to find those near a point quickly
    function Grid(list) {
        this.cells = new Map();
        const C = 25, self = this;
        list.forEach(function (b) {
            let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
            b.ring.forEach(function (p) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); });
            b._gbox = { x0: x0, x1: x1, z0: z0, z1: z1 };
            for (let i = Math.floor(x0 / C); i <= Math.floor(x1 / C); i++) for (let k = Math.floor(z0 / C); k <= Math.floor(z1 / C); k++) {
                const key = i + ',' + k; let c = self.cells.get(key); if (!c) self.cells.set(key, c = []); c.push(b);
            }
        });
        this.C = C;
    }
    // a building within r of x, z (inside it, or closer than r to a wall)
    Grid.prototype.blocked = function (x, z, r) {
        const C = this.C;
        for (let i = Math.floor((x - r) / C); i <= Math.floor((x + r) / C); i++) for (let k = Math.floor((z - r) / C); k <= Math.floor((z + r) / C); k++) {
            const c = this.cells.get(i + ',' + k);
            if (!c) continue;
            for (let n = 0; n < c.length; n++) {
                const b = c[n], g = b._gbox;
                if (x < g.x0 - r || x > g.x1 + r || z < g.z0 - r || z > g.z1 + r) continue;
                if (inRing(x, z, b.ring) || distToRing(x, z, b.ring) < r) return true;
            }
        }
        return false;
    };
    function half() { return ((root.G && root.G.TERRAIN_SIZE) || root.TERRAIN_SIZE || 600) / 2; }
    // the ground at x, z lets a garden grow (the map's class off the plate and on it, the plate's own paint on it)
    function grows(x, z) {
        const LC = root.LandCover;
        const nm = LC && typeof LC.at === 'function' ? LC.at(x, z) : null;
        if (nm && NO_GROW[nm]) return false;
        const h = half();
        if (Math.abs(x) < h && Math.abs(z) < h && typeof root.localGetTerrainAt === 'function') {
            const g = root.localGetTerrainAt(x, -z);
            if (g && NO_GROW_PLATE[g.type]) return false;
        }
        return true;
    }
    function isRoad(x, z) {
        if (root.Roads && root.Roads.typeAt(x, z)) return true;   // a road or path drawn on the plate (arcade-roads.js)
        const LC = root.LandCover; return !!(LC && typeof LC.at === 'function' && LC.at(x, z) === 'road');
    }
    // a road within m of x, z (the map's 5 m cells: the point and eight round it). A house that fronts on the street has its pavement
    // there, not a garden: nothing grows within ROAD_CLEAR m of a road
    function nearRoad(x, z, m) {
        if (isRoad(x, z)) return true;
        for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; if (isRoad(x + Math.cos(a) * m, z + Math.sin(a) * m)) return true; }
        return false;
    }

    // ---------- the shapes ----------
    // a clump: an icosahedron (finer near), squashed a little at the bottom, its faces' tones varied; pushed into `sink` as triangles
    let BASE = null;
    function base(THREE, fine) {
        if (!BASE) BASE = {};
        const k = fine ? 'f' : 'c';
        if (!BASE[k]) {
            const g0 = fine ? new THREE.IcosahedronGeometry(0.5, 1) : new THREE.IcosahedronGeometry(0.5, 0), g = g0.index ? g0.toNonIndexed() : g0;
            const a = g.attributes.position;
            for (let i = 0; i < a.count; i++) if (a.getY(i) < -0.15) a.setY(i, -0.15 + (a.getY(i) + 0.15) * 0.45);   // a flatter foot
            BASE[k] = Array.from(a.array);
        }
        return BASE[k];
    }
    function Sink() { this.pos = []; this.col = []; }
    // a clump of size (sx, sy, sz) at x, y (its middle), z, turned by `ang`, colour hex `c`; its faces lighter on top, a little varied
    Sink.prototype.clump = function (THREE, fine, x, y, z, sx, sy, sz, ang, c, r) {
        const b = base(THREE, fine), cs = Math.cos(ang), sn = Math.sin(ang), col = new THREE.Color(c);
        for (let i = 0; i < b.length; i += 9) {
            const j = 0.92 + r() * 0.16, top = (b[i + 1] + b[i + 4] + b[i + 7]) / 3;   // the face's height in the clump: lighter up top
            const k = j * (0.9 + 0.22 * (top + 0.5));
            for (let v = 0; v < 9; v += 3) {
                const px = b[i + v] * sx, py = b[i + v + 1] * sy, pz = b[i + v + 2] * sz;
                this.pos.push(x + px * cs - pz * sn, y + py, z + px * sn + pz * cs);
                this.col.push(Math.min(1, col.r * k), Math.min(1, col.g * k), Math.min(1, col.b * k));
            }
        }
    };
    // a trunk: a six-sided post from y0 up h, radius rad
    Sink.prototype.trunk = function (THREE, x, y0, z, h, rad, c) {
        const col = new THREE.Color(c);
        for (let s = 0; s < 6; s++) {
            const a0 = s / 6 * Math.PI * 2, a1 = (s + 1) / 6 * Math.PI * 2, k = 0.85 + 0.15 * Math.cos(a0 - 0.8);
            const x0 = x + Math.cos(a0) * rad, z0 = z + Math.sin(a0) * rad, x1 = x + Math.cos(a1) * rad, z1 = z + Math.sin(a1) * rad;
            const t0x = x + Math.cos(a0) * rad * 0.7, t0z = z + Math.sin(a0) * rad * 0.7, t1x = x + Math.cos(a1) * rad * 0.7, t1z = z + Math.sin(a1) * rad * 0.7;
            this.pos.push(x0, y0, z0, t1x, y0 + h, t1z, x1, y0, z1, x0, y0, z0, t0x, y0 + h, t0z, t1x, y0 + h, t1z);
            for (let v = 0; v < 6; v++) this.col.push(col.r * k, col.g * k, col.b * k);
        }
    };
    // a flat strip on the ground from a to b, w wide (the path), lifted a little; its own sink (drawn over the ground)
    Sink.prototype.strip = function (THREE, a, b, w, ground, c, r) {
        const dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz);
        if (L < 0.5) return;
        const ux = dx / L, uz = dz / L, nx = -uz * w / 2, nz = ux * w / 2, n = Math.max(1, Math.ceil(L / 1.5));
        for (let i = 0; i < n; i++) {
            const t0 = i / n, t1 = (i + 1) / n, col = new THREE.Color(pick(r, GRAVEL));
            const p0x = a.x + dx * t0, p0z = a.z + dz * t0, p1x = a.x + dx * t1, p1z = a.z + dz * t1;
            const q = [[p0x + nx, p0z + nz], [p0x - nx, p0z - nz], [p1x - nx, p1z - nz], [p1x + nx, p1z + nz]].map(function (p) { return [p[0], ground(p[0], p[1]) + 0.05, p[1]]; });
            [q[0], q[1], q[2], q[0], q[2], q[3]].forEach(function (p) { this.pos.push(p[0], p[1], p[2]); this.col.push(col.r, col.g, col.b); }, this);
        }
    };
    Sink.prototype.geometry = function (THREE) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
        g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
        g.computeVertexNormals();
        return g;
    };

    // ---------- one garden ----------
    // the house's walls: { a, b, len, nx, nz (out), mx, mz (middle) }
    function walls(ring) {
        let s = 0;
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) s += (ring[j].x - ring[i].x) * (ring[j].z + ring[i].z);
        const ccw = s < 0, out = [];
        for (let i = 0; i < ring.length; i++) {
            const a = ring[i], b = ring[(i + 1) % ring.length], dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz);
            if (L < 1.5) continue;
            let nx = dz / L, nz = -dx / L;
            if (!ccw) { nx = -nx; nz = -nz; }
            out.push({ a: a, b: b, len: L, ux: dx / L, uz: dz / L, nx: nx, nz: nz, mx: (a.x + b.x) / 2, mz: (a.z + b.z) / 2 });
        }
        // the normals point out of the house: checked on the longest wall (a ring of either winding)
        const w = out.slice().sort(function (p, q) { return q.len - p.len; })[0];
        if (w && inRing(w.mx + w.nx * 0.5, w.mz + w.nz * 0.5, ring)) out.forEach(function (o) { o.nx = -o.nx; o.nz = -o.nz; });
        return out;
    }
    // the front: the wall whose outside reaches a road first (within 22 m), else null; and how far the road is
    function front(ws) {
        let best = null, bd = Infinity;
        ws.forEach(function (w) {
            if (w.len < 3) return;
            for (let d = 3; d <= 22; d += 1.5) {
                if (d >= bd) break;
                if (isRoad(w.mx + w.nx * d, w.mz + w.nz * d)) { bd = d; best = w; break; }
            }
        });
        return best ? { w: best, d: bd } : null;
    }
    function garden(THREE, b, ground, grid, sink, paths, fine, near) {
        let cx = 0, cz = 0;
        b.ring.forEach(function (p) { cx += p.x; cz += p.z; });
        cx /= b.ring.length; cz /= b.ring.length;
        const r = rng((Math.round(cx * 10) * 73856093) ^ (Math.round(cz * 10) * 19349663) ^ 0x5eed);
        const ws = walls(b.ring);
        if (!ws.length) return;
        const fr = front(ws);
        const free = function (x, z, rad) { return grows(x, z) && !nearRoad(x, z, rad + ROAD_CLEAR) && !grid.blocked(x, z, rad); };
        // the hedge along the front, with a gap for the path; a path from the wall to the road
        const onStreet = !!fr && fr.d < FRONT_MIN;
        if (fr && !onStreet && b.kind !== 7) {
            const w = fr.w, off = Math.min(fr.d - ROAD_CLEAR - 0.8, 2.5 + r() * 2.5);
            const doorT = w.len * (0.35 + r() * 0.3), gap = 1.6;
            if (off > 1.4 && r() < 0.8) {
                const ext = 0.5 + r() * 1.2;
                for (let t = -ext; t <= w.len + ext; t += fine ? 0.75 : 1.0) {
                    if (Math.abs(t - doorT) < gap / 2) continue;
                    const x = w.a.x + w.ux * t + w.nx * off, z = w.a.z + w.uz * t + w.nz * off;
                    if (!free(x, z, 0.6)) continue;
                    const s = 1.05 + r() * 0.3, y = ground(x, z);
                    sink.clump(THREE, fine, x, y + s * 0.42, z, 1.15 + r() * 0.2, s, 1.0 + r() * 0.2, Math.atan2(w.uz, w.ux) + (r() - 0.5) * 0.4, pick(r, HEDGE), r);
                    if (fine && r() < 0.4) sink.clump(THREE, fine, x + (r() - 0.5) * 0.3, y + s * 0.8, z + (r() - 0.5) * 0.3, 0.7, 0.45 + r() * 0.2, 0.7, r() * 6, pick(r, TOPS), r);
                }
            }
            // a small tree in a deep front garden, off to one side of the path
            if (off > 3.5 && r() < 0.4) {
                const t = doorT < w.len / 2 ? doorT + 2 + r() * (w.len - doorT - 2) : r() * (doorT - 2), dd = off * (0.45 + r() * 0.2);
                const x = w.a.x + w.ux * t + w.nx * dd, z = w.a.z + w.uz * t + w.nz * dd, cr = 1.1 + r() * 0.5;
                if (t > 0 && t < w.len && free(x, z, 1.0)) {
                    const y = ground(x, z), th = 1.6 + r() * 0.8, c = r() < 0.3 ? pick(r, BLOSSOM) : pick(r, TREE);
                    sink.trunk(THREE, x, y - 0.2, z, th + cr * 0.4, 0.12, pick(r, TRUNK));
                    sink.clump(THREE, fine, x, y + th + cr * 0.55, z, cr * 2.0, cr * 1.7, cr * 2.0, r() * 6, c, r);
                    sink.clump(THREE, fine, x + (r() - 0.5) * cr * 0.6, y + th + cr * 1.0, z + (r() - 0.5) * cr * 0.6, cr * 1.3, cr * 1.1, cr * 1.3, r() * 6, c, r);
                }
            }
            const px = w.a.x + w.ux * doorT, pz = w.a.z + w.uz * doorT;
            paths.strip(THREE, { x: px + w.nx * 0.2, z: pz + w.nz * 0.2 }, { x: px + w.nx * (fr.d + 0.5), z: pz + w.nz * (fr.d + 0.5) }, 1.2 + r() * 0.3, ground, null, r);
        }
        // the bushes along the walls (not in front of the path), a few in flower
        const nb = Math.round(Math.min(10, 2 + r() * 3 + area(b.ring) / 40) * (near ? 1 : 0.5));
        for (let i = 0; i < nb; i++) {
            const w = ws[Math.floor(r() * ws.length) % ws.length];
            const t = r() * w.len, d = 0.9 + r() * 1.8;
            const x = w.a.x + w.ux * t + w.nx * d, z = w.a.z + w.uz * t + w.nz * d;
            if (fr && w === fr.w && (onStreet || Math.abs(t - w.len * 0.5) < w.len * 0.2)) continue;
            const s = 0.6 + r() * 0.8;
            stats.bush0 = (stats.bush0 || 0) + 1;
            if (!free(x, z, s * 0.5)) continue;
            stats.bush = (stats.bush || 0) + 1;
            const y = ground(x, z), flower = r() < 0.28, c = flower ? pick(r, FLOWERS) : pick(r, GREENS);
            sink.clump(THREE, fine, x, y + s * 0.38, z, s * (1.1 + r() * 0.4), s * (0.8 + r() * 0.3), s * (1.0 + r() * 0.3), r() * 6, flower ? pick(r, GREENS) : c, r);
            if (flower) sink.clump(THREE, fine, x + (r() - 0.5) * s * 0.3, y + s * 0.62, z + (r() - 0.5) * s * 0.3, s * 0.85, s * 0.5, s * 0.85, r() * 6, c, r);
            else if (r() < 0.5) sink.clump(THREE, fine, x + (r() - 0.5) * s * 0.6, y + s * 0.3, z + (r() - 0.5) * s * 0.6, s * 0.8, s * 0.65, s * 0.8, r() * 6, pick(r, GREENS), r);
        }
        // garden trees behind (away from the front): one to three, where they fit (a few tries: rows of houses have narrow back gardens)
        const back = fr ? ws.filter(function (w) { return w.nx * fr.w.nx + w.nz * fr.w.nz < -0.5; }) : ws;
        const tw = back.length ? back : ws;
        let want = (r() < 0.85 ? 1 : 0) + (r() < 0.45 ? 1 : 0) + (area(b.ring) > 150 && r() < 0.5 ? 1 : 0);
        for (let tries = 0; want > 0 && tries < 8; tries++) {
            const w = tries < 5 ? tw[Math.floor(r() * tw.length) % tw.length] : ws[Math.floor(r() * ws.length) % ws.length];
            const t = w.len * (0.1 + r() * 0.8), d = 3.5 + r() * 6, cr = 1.8 + r() * 1.4;
            const x = w.a.x + w.ux * t + w.nx * d, z = w.a.z + w.uz * t + w.nz * d;
            stats.trees0 = (stats.trees0 || 0) + 1;
            if (!free(x, z, Math.min(2.2, cr * 0.7))) continue;
            stats.trees = (stats.trees || 0) + 1;
            want--;
            const y = ground(x, z), th = 2.8 + r() * 3.2, c = pick(r, TREE);   // over the eaves of the house in front, as old garden trees are
            sink.trunk(THREE, x, y - 0.2, z, th + cr * 0.5, 0.18 + r() * 0.08, pick(r, TRUNK));
            const n = fine ? 4 + Math.floor(r() * 3) : 3;
            for (let k = 0; k < n; k++) {
                const a = r() * Math.PI * 2, o = k ? cr * (0.35 + r() * 0.35) : 0, s = cr * (k ? 0.75 + r() * 0.35 : 1.25);
                sink.clump(THREE, fine, x + Math.cos(a) * o, y + th + cr * (0.5 + (k ? r() * 0.7 : 0.25)), z + Math.sin(a) * o, s * 1.6, s * 1.35, s * 1.6, r() * 6, k && r() < 0.5 ? pick(r, TREE) : c, r);
            }
        }
    }

    // ---------- the meshes ----------
    function material(THREE, name, flat) {
        const m = new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true });
        m.name = name;
        if (flat) { m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -2; }
        m.onBeforeCompile = function (shader) {
            if (typeof root.toonUniforms !== 'function' || !root.TOON_PARS_GLSL || !root.TOON_LIGHT_GLSL) return;
            root.toonUniforms(shader, null);
            shader.uniforms.uKeepColors = { value: 1.0 };
            shader.fragmentShader = root.TOON_PARS_GLSL + shader.fragmentShader.replace('#include <tonemapping_fragment>', root.TOON_LIGHT_GLSL);
        };
        m.customProgramCacheKey = function () { return 'painted-garden'; };
        return m;
    }
    function clear() {
        meshes.forEach(function (m) { if (m.parent) m.parent.remove(m); m.geometry.dispose(); });
        meshes = [];
    }
    // the gardens of `list` (the map's buildings, world x, z rings with their kind), on the ground `ground(x, z)`, into `scene`
    function build(list, ground, scene) {
        const THREE = root.THREE;
        clear();
        if (!THREE || !scene || !list || !list.length) return 0;
        const grid = new Grid(list);
        stats = {};
        const near = new Sink(), far = new Sink(), paths = new Sink();
        let n = 0;
        list.forEach(function (b) {
            if (!KINDS[b.kind || 0] || !b.ring || b.ring.length < 3 || area(b.ring) > MAX_AREA) return;
            let cx = 0, cz = 0;
            b.ring.forEach(function (p) { cx += p.x; cz += p.z; });
            const d = Math.max(Math.abs(cx / b.ring.length), Math.abs(cz / b.ring.length));
            if (d > MAX_R) return;
            const isNear = d < NEAR;
            garden(THREE, b, ground, grid, isNear ? near : far, paths, d < FINE, isNear);
            n++;
        });
        [[near, true, 'map_gardens_near'], [far, false, 'map_gardens_far'], [paths, false, 'map_gardens_paths']].forEach(function (p) {
            const sk = p[0];
            if (!sk.pos.length) return;
            const flat = sk === paths, m = new THREE.Mesh(sk.geometry(THREE), material(THREE, p[2], flat));
            m.castShadow = p[1]; m.receiveShadow = true;
            m.name = p[2];
            m.userData.mapBuildings = true;
            if (flat) m.renderOrder = 1;
            if (sk === far) m.visible = autoScale >= FAR_MIN;
            m.raycast = function () {};
            scene.add(m);
            meshes.push(m);
        });
        return n;
    }

    root.Gardens = {
        build: build, clear: clear, stats: function () { return stats; },
        // the automatic graphics level (arcade-auto-quality.js, as the belt of trees): the far gardens hidden on a slow device
        setAutoScale: function (f) { autoScale = +f || 1; meshes.forEach(function (m) { if (m.name === 'map_gardens_far') m.visible = autoScale >= FAR_MIN; }); }, meshes: function () { return meshes.slice(); },
        _walls: walls, _front: front, _grows: grows, _Grid: Grid, KINDS: KINDS, NEAR: NEAR, FINE: FINE, MAX_R: MAX_R
    };
})(typeof window !== 'undefined' ? window : globalThis);
