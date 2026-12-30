/**
 * arcade-surround-land.js: a landscape made round a new course (window.SurroundLand).
 *
 * The ready-made surroundings (surround-presets.js) were four colours on one flat plane: no dune, no beach, and the plate lay on it as a
 * square. A surrounding can now have a land of its own: hills with their feet at the plate's edge, a coast with bays, a point and a
 * beach, and hills on the horizon. It is shown by the same three parts as the ground round a real course: the kinds of ground
 * (arcade-landcover.js), the heights (arcade-surround-ground.js) and the horizon (arcade-horizon.js), here with grids made on the spot.
 *
 * What is saved is the recipe, not the grids: surroundConfig.land = { kind, seed, v }, with the four sides on the holes. The same recipe
 * gives the same land on every device, undo and redo bring it back with the sides, and a course saved before has none and looks as it did.
 *   kind 'links'  dunes in long ridges along the coast, straw grass, blown-out sand, a lighthouse on the point
 *   kind 'world'  the land of a ready-made world, seen from the plate's place in it (arcade-worlds.js; { world, plate } in place of the seed)
 *   kind 'coast'  low ground; it only carries a plate's own sea on past its edge (a coastal plate by the sea: the shore was a ruled line)
 * The sides say where the sea is (oceanColor), and the plate's edge what meets it: where the plate runs out into water the sea goes on
 * there, and next to the edge the ground is the grass the plate has, so no square shows. sync() makes the land again when any of it changes.
 * v: the version of the recipe. A change that would move a coast or a dune on saved courses gets a new number, and keeps the old one.
 *
 * land(o) is plain arithmetic (no scene): tests/test_surround_land.js runs it in Node.
 */
(function (root) {
    'use strict';
    const V = 1, KINDS = ['links', 'coast'], SIDES = ['N', 'E', 'S', 'W'];
    const EXT = 2400;                    // m a side: the square of the heights and the kinds of ground
    const STEP_H = 10, STEP_C = 5;       // m between heights, m a cell of the kinds
    const DRY_SEA = 8;                   // m the sea lies under the plate's level when no edge of the plate is wet
    const WET_SEA = 0.3;                 // and when one is: level with the plate's own water
    const RING = { na: 288, nr: 32, r0: 1100, r1: 9500 };
    const EDGE_STEP = 10;                // m between the looks along the plate's edge
    // the kinds of ground, as arcade-landcover.js numbers them
    const C = { sea: 1, sand: 2, dune: 3, grass: 4, fairway: 5, water: 12, deep: 13, hollow: 14 };

    function clean(l) {
        if (l && l.kind === 'world') return root.CourseWorlds ? root.CourseWorlds.clean(l) : null;
        if (!l || typeof l !== 'object' || KINDS.indexOf(l.kind) < 0) return null;
        const seed = Math.floor(+l.seed), v = Math.round(+l.v || 1);
        return { kind: l.kind, seed: isFinite(seed) ? Math.abs(seed) % 1000000 : 1, v: Math.max(1, Math.min(V, v)) };
    }
    function hash2(s, i, j) { let h = (Math.imul(i | 0, 374761393) + Math.imul(j | 0, 668265263) + Math.imul(s | 0, 2147483587)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
    function noise(s, x, y) {
        const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
        const a = hash2(s, i, j), b = hash2(s, i + 1, j), c = hash2(s, i, j + 1), d = hash2(s, i + 1, j + 1);
        return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
    }
    function smooth(a, b, x) { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }
    function mix(a, b, t) { return a + (b - a) * t; }

    // out from side k, and along it: x, z to { u, v }; and back
    const AXIS = { N: function (x, z) { return [-z, x]; }, S: function (x, z) { return [z, -x]; }, E: function (x, z) { return [x, z]; }, W: function (x, z) { return [-x, -z]; } };
    const BACK = { N: function (u, v) { return [v, -u]; }, S: function (u, v) { return [-v, u]; }, E: function (u, v) { return [u, v]; }, W: function (u, v) { return [-u, -v]; } };

    /**
     * The land. o: { kind, seed, half (of the plate), sides: { N: palette key, ... }, edge: { N: [{ wet, cls }, ...], ... } (along v, from
     * -half to half; leave out for a dry plate of its own grass) }.
     * Returns { shore(x, z) (m inland of the waterline; the sea is under 0), height(x, z) (m over the plate's level), cls(x, z), seaY,
     * light (where the lighthouse stands, or null), shrub(x, z) (0-1: how many bushes) }
     */
    function land(o) {
        const seed = (o.seed || 1) * 7 + 3, H = o.half || 300, links = o.kind === 'links';
        const seaKey = function (k) { return o.sides[k] === 'oceanColor' || o.sides[k] === 'waterColor'; };
        const seaSides = SIDES.filter(seaKey), edge = o.edge || {};
        const anyWet = SIDES.some(function (k) { return (edge[k] || []).some(function (e) { return e.wet; }); });
        const seaDrop = anyWet ? WET_SEA : DRY_SEA;

        // ---- the coast of a side that is the sea: how far out the waterline lies, along the side. A point (with the lighthouse) on one
        // hand, a bay on the other, and a wandering line between
        const hand = hash2(seed, 1, 1) < 0.5 ? -1 : 1, at = 150 + 70 * hash2(seed, 2, 1);
        function coast(k, v) {
            const s = seed + 100 * (SIDES.indexOf(k) + 1), w = noise(s, v / 210, 0.5) - 0.5, f = noise(s + 1, v / 62, 0.5) - 0.5;
            const near = 108 + w * 40 + f * 20;
            const q = (v * hand - at) / (v * hand < at ? 118 : 84), point = links ? (170 + f * 40) * Math.exp(-q * q * q * q) : 0;
            const far = smooth(H + 40, H + 420, Math.abs(v)), big = (noise(s + 2, v / 900, 0.5) - 0.42) * 760;
            const bay = links ? -120 * smooth(H + 20, H + 260, -v * hand) : 0;
            return H + Math.max(88, near + point) * (1 - far) + (near + bay + big) * far;
        }
        // ---- the plate's own water: along an edge that is partly wet the waterline goes on out from where the plate has it
        const wet = {};
        SIDES.forEach(function (k) {
            const e = edge[k]; if (!e || !e.some(function (q) { return q.wet; })) return;
            const n = e.length, st = 2 * H / (n - 1), out = new Float32Array(n);   // signed distance along the edge to the nearest change
            for (let i = 0; i < n; i++) {
                let d = 220;
                for (let j = 1; j < n; j++) if (e[j].wet !== e[j - 1].wet) d = Math.min(d, Math.abs(i - (j - 0.5)) * st);
                out[i] = e[i].wet ? -d : d;
            }
            wet[k] = function (v) { const f = Math.max(0, Math.min(n - 1.001, (v + H) / st)), i = Math.floor(f); return mix(out[i], out[i + 1], f - i); };
        });
        function shore(x, z) {
            // under the plate: as at its nearest edge (it was land all over, and a strip of grass lay in the sea along a wet edge)
            const m = Math.max(Math.abs(x), Math.abs(z));
            if (anyWet && m < H) { if (Math.abs(x) >= Math.abs(z)) x = x < 0 ? -H : H; else z = z < 0 ? -H : H; }
            let s = 600;
            seaSides.forEach(function (k) {
                const a = AXIS[k](x, z);
                s = Math.min(s, wet[k] && wet[k](a[1]) < 0 && a[0] < H + 60 ? 600 : coast(k, a[1]) - a[0]);
            });
            // each edge with water of its own, over the ground in front of it
            SIDES.forEach(function (k) {
                if (!wet[k]) return;
                const a = AXIS[k](x, z), d = a[0] - H;
                if (d < 0 || Math.abs(a[1]) > H + d) return;
                const sea = seaKey(k), next = SIDES.filter(function (q) { return q !== k && AXIS[q](BACK[k](0, a[1] > 0 ? H : -H)[0], BACK[k](0, a[1] > 0 ? H : -H)[1])[0] > 0; })[0];
                const wander = (noise(seed + 61, a[1] / 170 + 5, d / 150) - 0.5) * Math.min(150, d * 0.9);
                let e = wet[k](a[1]) + wander;
                // on a side of land the plate's water is a bay: it closes some way out, unless the sea lies round that corner
                if (!sea && !(next && seaKey(next) && e < 0)) e = Math.max(e, d - 150 - 60 * noise(seed + 62, a[1] / 120, 3.5));
                s = Math.min(s, e);
            });
            return s;
        }

        // ---- the heights over the plate's level
        const light = (function () {
            if (!links || !seaSides.length) return null;
            const k = seaSides[0]; let best = null;
            for (let v = -H; v <= H; v += 10) { const u = coast(k, v); if (!best || u > best[0]) best = [u, v]; }
            const p = BACK[k](best[0] - 46, best[1]);
            return shore(p[0], p[1]) > 25 ? { x: p[0], z: p[1], side: k } : null;
        })();
        // the ridges lie along the nearest coast: x, z turned to (along, out)
        const main = seaSides[0] || 'W';
        function dunes(x, z) {
            const a = AXIS[main](x, z), bend = (noise(seed + 11, x / 260, z / 260) - 0.5) * 150;
            const v = a[1] + bend, u = a[0] + bend * 0.7;
            const r1 = 1 - Math.abs(2 * noise(seed + 12, v / 230, u / 96) - 1), r2 = 1 - Math.abs(2 * noise(seed + 13, v / 96, u / 52) - 1);
            const much = 0.45 + 0.75 * noise(seed + 15, x / 330, z / 330);   // high dunes here, low ground there
            const lump = noise(seed + 14, x / 34, z / 34);
            return (r1 * r1 * 0.76 + r2 * r2 * 0.2) * much + (lump - 0.5) * 0.12;
        }
        // land across the water: low islands far out, off to the side the point is not on
        const isles = [];
        if (links && seaSides.length) for (let i = 0; i < 3; i++) {
            const far = 3000 + 2300 * hash2(seed, 5, i), off = -hand * (500 + i * 1150 + 500 * hash2(seed, 6, i)), p = BACK[seaSides[0]](far, off);
            isles.push({ x: p[0], z: p[1], a: seaSides[0] === 'N' || seaSides[0] === 'S', w: 620 + 520 * hash2(seed, 7, i), h: 95 + 85 * hash2(seed, 8, i) });
        }
        function isle(x, z) {
            let h = 0;
            isles.forEach(function (q) { const dx = (x - q.x) / (q.a ? q.w * 1.5 : q.w * 0.7), dz = (z - q.z) / (q.a ? q.w * 0.7 : q.w * 1.5), r = dx * dx + dz * dz; if (r < 1) h = Math.max(h, q.h * (1 - r) * (0.55 + 0.75 * noise(seed + 71, x / 330, z / 330))); });
            return h;
        }
        function hills(x, z) {
            const r = Math.max(Math.abs(x), Math.abs(z)), k = smooth(900, 5200, r);
            if (k <= 0) return 0;
            const n = noise(seed + 21, x / 1500, z / 1500) * 0.62 + noise(seed + 22, x / 620, z / 620) * 0.38;
            return k * Math.max(0, n - 0.3) * 190;
        }
        function height(x, z, s) {
            if (s === undefined) s = shore(x, z);
            if (s <= 0) { const q = isles.length ? isle(x, z) : 0; return q > 3 ? q - seaDrop : -seaDrop - 0.3; }
            const d = Math.hypot(Math.max(0, Math.abs(x) - H), Math.max(0, Math.abs(z) - H));
            // the ground rises from the waterline to the plate's level all the way: it falls off from the plate's edge at once, so the sea
            // shows over it from the course
            const base = -seaDrop * (1 - 0.6 * Math.min(1, s / 88) - 0.4 * smooth(0, 88, s));
            if (!links) return Math.min(0, base) + smooth(30, 160, d) * smooth(20, 120, s) * (noise(seed + 31, x / 170, z / 170) - 0.25) * 5 + hills(x, z) * smooth(40, 400, s);
            // dunes: their feet at the plate's edge, growing outwards; low between the course and the sea, so the sea is seen over them
            const grow = smooth(0, 78, d) * 0.8 + smooth(90, 560, d) * 0.4;
            let front = 1;
            seaSides.forEach(function (k) { const a = AXIS[k](x, z); if (a[0] > H - 40) front = Math.min(front, mix(0.04, 1, smooth(H - 90, H + 130, Math.abs(a[1])))); });
            const back = smooth(8, 70, s), y = base + dunes(x, z) * 31 * grow * front * back + hills(x, z) * smooth(40, 400, s);
            if (!light) return y;
            const q = Math.hypot(x - light.x, z - light.z);   // the point's own height, level under the lighthouse
            return Math.max(y, mix(y, 4.2, 1 - smooth(16, 74, q)));
        }

        // ---- what the ground is
        const own = { linksColor: C.dune, roughColor: C.grass, fescueColor: C.deep, wasteColor: C.sand };
        function edgeCls(x, z) {
            let k = 'E', b = -1e9; SIDES.forEach(function (q) { const u = AXIS[q](x, z)[0]; if (u > b) { b = u; k = q; } });
            const e = edge[k]; if (!e) return 0;
            const i = Math.round((Math.max(-H, Math.min(H, AXIS[k](x, z)[1])) + H) / (2 * H) * (e.length - 1));
            return e[i].cls || 0;
        }
        function sideKey(x, z) { let k = 'E', b = -1e9; SIDES.forEach(function (q) { const u = AXIS[q](x, z)[0]; if (u > b && !seaKey(q)) { b = u; k = q; } }); return o.sides[k]; }
        function cls(x, z, s, h) {
            if (s === undefined) s = shore(x, z);
            if (s <= 0) return o.fresh ? C.water : C.sea;
            const d = Math.hypot(Math.max(0, Math.abs(x) - H), Math.max(0, Math.abs(z) - H));
            const n = noise(seed + 41, x / 52, z / 52), n2 = noise(seed + 42, x / 19, z / 19);
            if (s < 24 + n * 30) return C.sand;
            // next to the plate its own grass, out to an uneven line
            const e = edgeCls(x, z);
            if (e && d < 6 + 230 * smooth(0.36, 0.8, noise(seed + 43, x / 130, z / 130)) * (0.4 + n) + n2 * 14) return e;
            if (!links) return own[sideKey(x, z)] || C.grass;
            const r = dunes(x, z);
            // blown-out sand on the crests, most of it by the sea; green hollows; else the straw grass of the dunes
            if (r > 0.46 && n > 0.52 && d > 26 && n2 > 0.3 && (s < 300 || n > 0.64)) return C.sand;
            if (r < 0.17 && n < 0.5) return C.hollow;
            return C.dune;
        }
        function shrub(x, z) {
            if (!links) return 0;
            const s = shore(x, z); if (s < 60) return 0;
            const r = dunes(x, z); if (r > 0.6) return 0;
            return smooth(0.56, 0.72, noise(seed + 51, x / 58, z / 58)) * 0.9;
        }
        // where the tall dune grass stands: most of it on the crests and along the beach
        function tall(x, z) {
            if (!links) return 0;
            const s = shore(x, z); if (s < 34) return 0;
            const r = dunes(x, z);
            let open = 1;   // few of them between the course and the sea: they hid it
            seaSides.forEach(function (k) { const a = AXIS[k](x, z); if (a[0] > H && Math.abs(a[1]) < H) open = 0.22; });
            return open * Math.max(smooth(0.22, 0.5, r), 0.35 * (1 - smooth(60, 110, s))) * smooth(0.3, 0.55, noise(seed + 52, x / 24, z / 24));
        }
        return { tall: tall, kind: o.kind, seed: o.seed, shore: shore, height: height, cls: cls, shrub: shrub, light: light, seaY: -seaDrop - 0.3, drop: seaDrop, sea: seaSides.length > 0 || anyWet };
    }

    // the three grids the scene's parts read
    function grids(L) {
        const nh = EXT / STEP_H + 1, hs = new Int16Array(nh * nh), sh = new Float32Array(nh * nh), nc = EXT / STEP_C, cover = new Uint8Array(nc * nc);
        const zero = 100;   // the plate's level over the grid's 0: every height positive (arcade-surround-ground.js reads 0 and under as the sea)
        for (let j = 0; j < nh; j++) for (let i = 0; i < nh; i++) {
            const x = -EXT / 2 + i * STEP_H, z = -EXT / 2 + j * STEP_H, s = L.shore(x, z);
            sh[j * nh + i] = s;
            hs[j * nh + i] = Math.round((L.height(x, z, s) + zero) * 100);
        }
        for (let j = 0; j < nc; j++) for (let i = 0; i < nc; i++) {
            const fx = (i + 0.5) / 2, fz = (j + 0.5) / 2, a = Math.floor(fx), b = Math.floor(fz), tx = fx - a, tz = fz - b;
            const s = (sh[b * nh + a] * (1 - tx) + sh[b * nh + a + 1] * tx) * (1 - tz) + (sh[(b + 1) * nh + a] * (1 - tx) + sh[(b + 1) * nh + a + 1] * tx) * tz;
            cover[j * nc + i] = L.cls(-EXT / 2 + (i + 0.5) * STEP_C, -EXT / 2 + (j + 0.5) * STEP_C, s);
        }
        const ring = new Float32Array(RING.na * RING.nr);
        for (let j = 0; j < RING.nr; j++) {
            const r = RING.r0 * Math.pow(RING.r1 / RING.r0, j / (RING.nr - 1));
            for (let i = 0; i < RING.na; i++) { const t = i * 2 * Math.PI / RING.na, x = r * Math.cos(t), z = r * Math.sin(t), s = L.shore(x, z); const y = L.height(x, z, s); ring[j * RING.na + i] = y <= L.seaY + 0.01 ? -1 : y + L.drop; }
        }
        return {
            cover: { made: true, n: nc, step: STEP_C, extent: EXT, cells: cover, relief: { made: true, n: nh, step: STEP_H, zero: zero, scale: 1, cm: hs, seaY: L.seaY } },
            horizon: { made: true, na: RING.na, nr: RING.nr, r0: RING.r0, r1: RING.r1, zero: L.drop, scale: 1, free: true, h: ring, snow: L.snow }
        };
    }

    // ---- in the scene -------------------------------------------------------------------------------------------------------------------
    let cur = null, sig = '', watch = null, tower = null, grass = [], ms = 0;

    function half() { return ((root.G && root.G.TERRAIN_SIZE) || root.TERRAIN_SIZE || 600) / 2; }
    // what the plate has along its edge: water, and which grass
    const TYPE = { 'ROUGH': C.grass, 'DEEP ROUGH': C.deep, 'FESCUE': C.dune, 'WASTE': C.sand, 'SEMI ROUGH': C.grass, 'SEMI-ROUGH': C.grass, 'FAIRWAY': C.fairway };
    function readEdge() {
        const H = half(), out = {}, G = root.Ground;
        SIDES.forEach(function (k) {
            const list = [];
            for (let v = -H; v <= H + 0.01; v += EDGE_STEP) {
                const p = BACK[k](H - 2, Math.max(-H + 2, Math.min(H - 2, v))), w = typeof root.waterSampleAt === 'function' ? root.waterSampleAt(p[0], p[1]) : null;
                const wet = !!(w && w.wet > 0.5);
                list.push({ wet: wet, cls: wet || !G || !G.typeAt ? 0 : (TYPE[G.typeAt(p[0], p[1])] || 0) });
            }
            out[k] = list;
        });
        return out;
    }
    function sceneOf() { return root.scene || (root.G && root.G.scene) || root._arcadeScene; }
    function clearTower() {
        if (!tower) return;
        if (tower.parent) tower.parent.remove(tower);
        tower.geometry.dispose(); tower.material.dispose(); tower = null;
    }
    // the lighthouse: one mesh, its colours in the vertices (white with two red bands, a glass lantern, the keeper's house at its foot)
    function buildTower(L) {
        clearTower();
        const THREE = root.THREE, scene = sceneOf(); if (!L.light || !THREE || !scene) return;
        const pos = [], nor = [], col = [];
        const add = function (g, c, x, y, z) {
            g = g.index ? g.toNonIndexed() : g; const k = new THREE.Color(c), p = g.attributes.position, n = g.attributes.normal;
            for (let i = 0; i < p.count; i++) { pos.push(p.getX(i) + x, p.getY(i) + y, p.getZ(i) + z); nor.push(n.getX(i), n.getY(i), n.getZ(i)); col.push(k.r, k.g, k.b); }
            g.dispose();
        };
        const cyl = function (r1, r0, h, c, y, n) { add(new THREE.CylinderGeometry(r1, r0, h, n || 16), c, 0, y + h / 2, 0); };
        const white = 0xf3efe4, red = 0xb5402f, dark = 0x3a4148;
        cyl(5.2, 5.6, 1.6, 0xb8b0a0, -0.8);
        const hs = [0.8, 7.4, 12.6, 18.2, 23.2, 28], rr = function (y) { return 3.9 - 1.5 * y / 28; };
        for (let i = 0; i < 5; i++) cyl(rr(hs[i + 1]), rr(hs[i]), hs[i + 1] - hs[i], i % 2 ? red : white, hs[i]);
        cyl(3.3, 2.7, 0.8, dark, 28); cyl(1.7, 1.7, 3.1, 0xf6e6a2, 28.8, 10); cyl(0.2, 2.3, 2.1, red, 31.9, 10); cyl(0.12, 0.12, 1.6, dark, 34, 5);
        add(new THREE.BoxGeometry(11, 4.2, 6.4), white, 10.5, 2, 0);
        const roof = new THREE.CylinderGeometry(0.01, 4.9, 3, 4, 1); roof.rotateY(Math.PI / 4); roof.scale(1.75, 1, 1.02); add(roof.toNonIndexed(), 0x8a4a3c, 10.5, 5.6, 0);
        add(new THREE.BoxGeometry(0.9, 2.2, 0.9), 0xb8b0a0, 13, 7, 0);
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
        g.computeVertexNormals();
        tower = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true }));
        tower.name = 'surround_lighthouse';
        tower.position.set(L.light.x, L.height(L.light.x, L.light.z) - 0.3, L.light.z);
        tower.rotation.y = L.light.side === 'N' || L.light.side === 'S' ? 0.35 : 1.9;
        tower.raycast = function () {};   // not picked by the builder's tools
        scene.add(tower);
    }
    // THE TALL GRASS: tussocks of dune grass round the plate, thickest on the crests, so the dunes have an outline and not a bare edge.
    // Nine narrow blades (a triangle each), an instanced mesh per half side so what lies behind the camera is not drawn; fewer on the lower graphics levels (arcade-auto-quality.js)
    const GRASS_OUT = 190, GRASS_N = 4800;
    let share = 1;
    function clearGrass() { grass.forEach(function (g) { if (g.parent) g.parent.remove(g); g.geometry.dispose(); g.material.dispose(); if (g.dispose) g.dispose(); }); grass = []; }
    function buildGrass(L, seed) {
        clearGrass();
        const THREE = root.THREE, scene = sceneOf(), G = root.SurroundGround;
        if ((L.kind !== 'links' && L.kind !== 'world') || !THREE || !scene || !G || !G.active()) return;
        const H = half(), at = [], sides = { N: [], E: [], S: [], W: [] };
        for (let i = 0; i < GRASS_N * 9 && at.length < GRASS_N * share; i++) {
            const d = Math.pow(hash2(seed + 81, i, 1), 1.35) * GRASS_OUT, a = hash2(seed + 82, i, 2) * 4, v = (a % 1 * 2 - 1) * (H + d), k = SIDES[Math.floor(a)], p = BACK[k](H + 1.5 + d, v);
            if (hash2(seed + 83, i, 3) > L.tall(p[0], p[1]) * 0.93 + 0.02 || L.cls(p[0], p[1]) !== C.dune) continue;
            const o = [p[0], p[1], hash2(seed + 84, i, 4), hash2(seed + 85, i, 5)];
            at.push(o); sides[k].push(o);
        }
        if (!at.length) return;
        const pos = [], col = [], nor = [];
        for (let b = 0; b < 9; b++) {
            const t = b * 2.4, r = 0.1 + 0.2 * hash2(9, b, 1), h = 0.62 + 0.38 * hash2(9, b, 2), lean = 0.2 + 0.4 * hash2(9, b, 3), w = 0.055;
            const x = Math.cos(t) * r, z = Math.sin(t) * r, px = -Math.sin(t) * w, pz = Math.cos(t) * w;
            pos.push(x - px, -0.08, z - pz, x + px, -0.08, z + pz, x + Math.cos(t) * lean, h, z + Math.sin(t) * lean);
            col.push(0.86, 0.88, 0.8, 0.86, 0.88, 0.8, 1.35, 1.32, 1.2);
            for (let q = 0; q < 3; q++) nor.push(0, 1, 0);   // lit as the ground it stands on
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
        const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
        const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), ps = new THREE.Vector3(), sc = new THREE.Vector3(), cfg = (root.ColourPlan ? root.ColourPlan.shown(root.CURRENT_BIOME_CONFIG) : root.CURRENT_BIOME_CONFIG) || {};
        const straw = new THREE.Color(parseInt(String(cfg.linksColor || '#a8984e').replace('#', '0x'))), green = new THREE.Color(parseInt(String(cfg.roughColor || '#4c7d32').replace('#', '0x'))), c = new THREE.Color();
        const halves = [], snowy = /^(WINTER|SNOW)$/.test(String(root.ACTIVE_BIOME || ''));   // winter: bleached straw, none of the green
        SIDES.forEach(function (k) { [-1, 1].forEach(function (e) { halves.push(sides[k].filter(function (p) { return (AXIS[k](p[0], p[1])[1] < 0) === (e < 0); })); }); });
        halves.forEach(function (list) {
            if (!list.length) return;
            const gs = g.clone(), mesh = new THREE.InstancedMesh(gs, mat, list.length), box = new THREE.Box3();
            list.forEach(function (p, i) {
                const s = 1.0 + p[2] * 0.9;
                q.setFromAxisAngle(up, p[3] * 6.283); ps.set(p[0], G.heightAt(p[0], p[1]), p[1]); sc.set(s * 1.25, s, s * 1.25);
                box.expandByPoint(ps);
                mesh.setMatrixAt(i, m.compose(ps, q, sc));
                mesh.setColorAt(i, c.copy(straw).lerp(green, snowy ? 0 : 0.05 + 0.22 * p[2]).multiplyScalar(1.05 + 0.25 * p[3]));
            });
            gs.boundingSphere = box.getBoundingSphere(new THREE.Sphere()); gs.boundingSphere.radius += 4;
            mesh.name = 'surround_grass';
            mesh.castShadow = false; mesh.receiveShadow = false;
            mesh.frustumCulled = true;   // three.js r128 turns it off for an InstancedMesh: all eight halves were drawn, also behind the camera
            mesh.raycast = function () {};
            scene.add(mesh); grass.push(mesh);
        });
        g.dispose();
    }
    // the biome's colours, the plate's edge or the graphics level changed
    function setShare(s) { share = Math.max(0, Math.min(1, +s || 0)); if (cur) buildGrass(cur, cur.seed); }
    function clear() {
        clearGrass();
        if (cur) {
            if (root.LandCover && !root.LandCover.real()) root.LandCover.set(null);
            if (root.MapHorizon && !root.MapHorizon.real()) root.MapHorizon.set(null);
        }
        cur = null; sig = ''; clearTower();
        if (watch) { clearInterval(watch); watch = null; }
    }
    // the recipe in use: none on a plate from the map (its own land lies there)
    function recipe() { return root.LandCover && root.LandCover.real && !root.LandCover.real() ? clean((root.surroundConfig || {}).land) : null; }
    // makes the land when the recipe, the sides or the plate's edge changed. Returns true when it did
    function sync() {
        const r = recipe();
        if (!r) { const had = !!cur; if (had) clear(); return had; }
        if (!sceneOf() || !root.THREE || !root.surroundMat) return false;
        const sides = {}; SIDES.forEach(function (k) { sides[k] = root.surroundConfig[k]; });
        const world = r.kind === 'world', edge = world ? {} : readEdge(), fresh = root.currentWaterType !== 'OCEAN' && !SIDES.some(function (k) { return sides[k] === 'oceanColor'; });
        const now = JSON.stringify([r, sides, fresh, world ? 0 : SIDES.map(function (k) { return edge[k].map(function (e) { return e.wet ? 'w' : e.cls; }).join(''); })]);
        if (!watch) watch = setInterval(function () { if (sync() && root.applySurroundColors) root.applySurroundColors(); }, 2000);
        if (now === sig && cur) { if (cur.biome !== root.ACTIVE_BIOME) { cur.biome = root.ACTIVE_BIOME; buildGrass(cur, cur.seed); } return false; }
        const t0 = Date.now(), L = world ? root.CourseWorlds.land(r) : land({ kind: r.kind, seed: r.seed, sides: sides, edge: edge, half: half(), fresh: fresh }), g = grids(L);
        sig = now; cur = L; cur.biome = root.ACTIVE_BIOME;
        root.LandCover.set(g.cover);
        if (root.MapHorizon) root.MapHorizon.set(g.horizon);
        buildTower(L); buildGrass(L, L.seed);
        ms = Date.now() - t0;
        return true;
    }

    root.SurroundLand = {
        V: V, KINDS: KINDS, C: C, clean: clean, land: land, grids: grids, sync: sync, clear: clear, readEdge: readEdge,
        active: function () { return !!cur; }, kind: function () { return cur ? cur.kind : null; }, shrub: function (x, z) { return cur ? cur.shrub(x, z) : 0; },
        forest: function (x, z) { return cur && cur.forest ? cur.forest(x, z) : 0; },   // how thick the world's own woods are there
        sea: function () { return !!cur && cur.sea; }, seaY: function () { return cur ? cur.seaY : 0; },
        grassMeshes: function () { return grass; },   // the dune grass (the minimap leaves it out)
        info: function () { return cur ? { ms: ms, light: cur.light, seaY: cur.seaY } : null; }, tower: function () { return tower; }, grass: function () { return grass.reduce(function (a, g) { return a + g.count; }, 0); }, setShare: setShare
    };
    if (typeof module !== 'undefined' && module.exports) module.exports = root.SurroundLand;
})(typeof window !== 'undefined' ? window : globalThis);
