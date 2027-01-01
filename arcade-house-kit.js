/**
 * arcade-house-kit.js: houses in the painted style (window.HouseKit), built from a footprint, a height to the eaves, a roof and a kind.
 *
 * One kit for every house in the game: the buildings round a real course (arcade-map-buildings.js, from the map) and the
 * builder's own houses (builder-houses.js: with a seed, so a house looks the same wherever it is moved). A house is filled into a Sink (flat faces, one colour each) and drawn with one material:
 *  - the shape: a plinth, walls, a roof with a thickness that reaches past the walls (its fascia and soffit), a ridge, chimneys with
 *    pots on houses and on the party walls of a row of houses, a parapet with a coping and plant on the roof of a flat-roofed block;
 *    a long row of houses is cut into houses of ~7 m, each a little different (its tone, its roof, its door);
 *  - painted on the walls (no geometry, fading out with the distance so nothing shimmers): stone courses or harling or boards, corner
 *    stones, windows with frames, glazing bars, sills and lintels, glass that holds the sky, and doors in the colours of the place,
 *    each kind of building its own windows (a house's sash windows, a hotel's rows, a clubhouse's wide windows, a shop front, a church's
 *    tall arched ones, a shed's none);
 *  - slates (or tiles) in courses on the roofs;
 *  - a line on every edge of every face (a little darker always, the dark ink with the outlines on: Konturer, setInk), as wide on the
 *    screen near and far, fading out far away;
 *  - the game's painted light (TOON_LIGHT_GLSL): flat steps, a cool shade, the time of day's tints.
 * The colours are the place's: grey and ochre sandstone, white harling and blue-grey slate in the north; whitewash and terracotta in
 * the south (a desert biome, or a course on the map that says so). Colours from the map win.
 */
(function (root) {
    'use strict';
    const SINK = 0.3;             // m into the ground under the lowest corner (no gap on a slope)
    const EAVE = 0.6;             // m the roof reaches past the long walls
    const VERGE = 0.4;            // m past the gable ends
    const SLAB = 0.35;            // m: the roof's thickness (its fascia)
    const PLINTH = 0.55, PLINTH_OUT = 0.07;
    const PARAPET = 0.7, COPING = 0.32;
    // kinds (tools/osm-course/landcover.js kindOf)
    const K = { UNKNOWN: 0, HOUSE: 1, ROW: 2, HOTEL: 3, CLUB: 4, SHOP: 5, CHURCH: 6, SHED: 7, WORKS: 8, CIVIC: 9 };
    // materials (painted on the walls): 0 stone, 1 harling or render, 2 brick, 3 boards, 4 sheet metal
    const PAL = {
        north: {
            // honey and ochre sandstone, grey and rose-grey stone; harling in the colours of a Fife town (cream, butter, pale pink,
            // pale blue, sage, white); slate blue-grey, purple-grey and green-grey; orange pantiles
            stone: ['#d9b77e', '#cfa96f', '#c8a470', '#d3b48a', '#c2ad8e', '#cba584', '#c9ab84', '#d6bd92'],
            render: ['#efe4c8', '#f0e0b4', '#ead9b0', '#e3c79a', '#d7dcc0', '#efdca2', '#e8cfa8', '#e9dcbf', '#d3d9cc', '#e6cfae'],
            brick: ['#a95d45', '#9c5440', '#b2684c', '#a66a4e'],
            slate: ['#66788f', '#5f7189', '#6b7d93', '#627a86', '#6a7690', '#5d7086'],
            tiles: ['#c06a40', '#b05b3e', '#bb7046'],
            flat: ['#8f8d87', '#97958e', '#85847f'],
            shed: ['#8e3e31', '#6f7a5e', '#7a5c44', '#5d6a72'],
            metal: ['#8f99a3', '#9aa39a', '#7f8c99']
        },
        south: {
            stone: ['#dcc39a', '#d2b78c', '#e0cba6', '#d9b48a'],
            render: ['#efe6d2', '#eee2c6', '#f0e4c4', '#eedcb4', '#efdfc0', '#ecd6bc', '#eee3c8', '#e6dcc4'],
            brick: ['#b86a4a', '#ad6045'],
            slate: ['#c4653f', '#b7593a', '#cb7350', '#ad532f'],
            tiles: ['#c4653f', '#b7593a', '#cb7350'],
            flat: ['#d9cfbd', '#cfc5b2', '#e0d7c6'],
            shed: ['#b0805a', '#8a6a4a', '#c9b48e'],
            metal: ['#a3a7a6', '#9aa0a0']
        }
    };
    const POTS = '#b8673f', TRIM = { north: '#f1ece0', south: '#ffffff' };

    function hash(x, y) { let h = Math.imul((x * 10) | 0, 374761393) ^ Math.imul((y * 10) | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
    function rng(seed) { let s = (seed * 4294967296) >>> 0 || 1; return function () { s = (s + 0x6D2B79F5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
    function pick(a, r) { return a[Math.floor(r * a.length) % a.length]; }
    function region() { return root._mapBuildings && root._mapBuildings.south || /DESERT|SAVANNA|MEDITERR|CANYON/.test(String(root.ACTIVE_BIOME || '')) ? 'south' : 'north'; }

    // ---------- the sink: triangles with a colour, a wall's place (wallUv), the wall's style and the edges to line ----------
    const NO_UV = [0, -1, 0, 0], NO_STYLE = [0, 0, 0, 0];
    function Sink() { this.pos = []; this.col = []; this.uv = []; this.st = []; this.bary = []; }
    // edges: [ab, bc, ca] lined (a hidden edge, as a quad's diagonal, is never 0 in its barycentric coordinate)
    Sink.prototype.tri = function (a, b, c, col, out, uv, style, edges) {
        const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        const e = edges || [1, 1, 1];
        // a's coordinate is 0 on bc, b's on ca, c's on ab: a hidden edge keeps its coordinate at 1
        const hx = e[1] ? 0 : 1, hy = e[2] ? 0 : 1, hz = e[0] ? 0 : 1;
        let ba = [1, hy, hz], bb = [hx, 1, hz], bc = [hx, hy, 1];
        let ua = uv ? uv[0] : NO_UV, ub = uv ? uv[1] : NO_UV, uc = uv ? uv[2] : NO_UV;
        if (nx * out[0] + ny * out[1] + nz * out[2] < 0) { let t = b; b = c; c = t; t = ub; ub = uc; uc = t; t = bb; bb = bc; bc = t; }
        const s = style || NO_STYLE;
        this.pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
        this.uv.push(ua[0], ua[1], ua[2], ua[3], ub[0], ub[1], ub[2], ub[3], uc[0], uc[1], uc[2], uc[3]);
        this.bary.push(ba[0], ba[1], ba[2], bb[0], bb[1], bb[2], bc[0], bc[1], bc[2]);
        for (let i = 0; i < 3; i++) { this.col.push(col.r, col.g, col.b); this.st.push(s[0], s[1], s[2], s[3]); }
    };
    // a quad a-b-c-d (its four sides lined, not its diagonal; lines: [ab, bc, cd, da], each 1 or 0)
    Sink.prototype.quad = function (a, b, c, d, col, out, uv, style, lines) {
        const l = lines || [1, 1, 1, 1];
        this.tri(a, b, c, col, out, uv ? [uv[0], uv[1], uv[2]] : null, style, [l[0], l[1], 0]);
        this.tri(a, c, d, col, out, uv ? [uv[0], uv[2], uv[3]] : null, style, [0, l[2], l[3]]);
    };
    Sink.prototype.count = function () { return this.pos.length / 9; };
    Sink.prototype.geometry = function () {
        const THREE = root.THREE, g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
        g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
        g.setAttribute('wallUv', new THREE.Float32BufferAttribute(this.uv, 4));
        g.setAttribute('wallStyle', new THREE.Float32BufferAttribute(this.st, 4));
        g.setAttribute('bary', new THREE.Float32BufferAttribute(this.bary, 3));
        g.computeVertexNormals();
        g.computeBoundingSphere();
        return g;
    };

    // a box standing on y0 (h tall), its middle at (x, z), turned so its u axis is (c, s): five faces
    function block(sink, x, z, y0, h, hu, hv, c, s, col) {
        const P = function (u, v, y) { return [x + u * c - v * s, y, z + u * s + v * c]; };
        const y1 = y0 + h, cs = [[-hu, -hv], [hu, -hv], [hu, hv], [-hu, hv]];
        for (let i = 0; i < 4; i++) {
            const a = cs[i], b = cs[(i + 1) % 4], mu = (a[0] + b[0]) / 2, mv = (a[1] + b[1]) / 2;
            const o = P(mu, mv, 0), out = [o[0] - x, 0, o[2] - z];
            sink.quad(P(a[0], a[1], y0), P(b[0], b[1], y0), P(b[0], b[1], y1), P(a[0], a[1], y1), col, out);
        }
        sink.quad(P(-hu, -hv, y1), P(hu, -hv, y1), P(hu, hv, y1), P(-hu, hv, y1), col, [0, 1, 0]);
    }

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
        if (best.v1 - best.v0 > best.u1 - best.u0) best = { ar: best.ar, c: -best.s, s: best.c, u0: best.v0, u1: best.v1, v0: -best.u1, v1: -best.u0 };
        return best;
    }
    function areaXZ(ring) { let a = 0; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += ring[j].x * ring[i].z - ring[i].x * ring[j].z; return a / 2; }
    function inRing(x, z, ring) {
        let inside = false;
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
            const a = ring[i], b = ring[j];
            if ((a.z > z) !== (b.z > z) && x < (b.x - a.x) * (z - a.z) / (b.z - a.z) + a.x) inside = !inside;
        }
        return inside;
    }
    // the ring moved out (d > 0) or in by d along each corner's mitre (the mitre kept short at a sharp corner)
    function offsetRing(ring, d, ccw) {
        const n = ring.length, out = [];
        for (let i = 0; i < n; i++) {
            const p = ring[(i + n - 1) % n], q = ring[i], r = ring[(i + 1) % n];
            const n1 = normalOut(p, q, ccw), n2 = normalOut(q, r, ccw);
            let mx = n1[0] + n2[0], mz = n1[1] + n2[1];
            const ml = Math.hypot(mx, mz) || 1;
            mx /= ml; mz /= ml;
            const cosh = Math.max(0.5, mx * n1[0] + mz * n1[1]);
            out.push({ x: q.x + mx * d / cosh, z: q.z + mz * d / cosh });
        }
        return out;
    }
    function normalOut(a, b, ccw) { const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1; return ccw ? [dz / l, -dx / l] : [-dz / l, dx / l]; }

    // the house's colours and stuff, from the map's where given, else the place's
    function looks(b, r) {
        const THREE = root.THREE, reg = region(), pal = PAL[reg], kind = b.kind || 0;
        let mat, wall, roof;
        if (kind === K.SHED) { mat = 3; wall = pick(pal.shed, r()); roof = pick(pal.metal.concat(pal.slate), r()); }
        else if (kind === K.WORKS) { mat = 4; wall = pick(pal.metal, r()); roof = pick(pal.metal, r()); }
        else if (kind === K.CHURCH) { mat = 0; wall = pick(pal.stone, r()); roof = pick(pal.slate, r()); }
        else {
            const stone = reg === 'north' ? (kind === K.HOTEL || kind === K.SHOP ? 0.4 : (kind === K.CLUB || kind === K.CIVIC ? 0.85 : 0.6)) : 0.12;
            const x = r();
            if (x < stone) { mat = 0; wall = pick(pal.stone, r()); }
            else if (x < 0.93 || reg === 'south') { mat = 1; wall = pick(pal.render, r()); }
            else { mat = 2; wall = pick(pal.brick, r()); }
            roof = reg === 'north' && r() < 0.12 ? pick(pal.tiles, r()) : pick(pal.slate, r());
        }
        const out = { mat: mat, wall: new THREE.Color(wall), roof: new THREE.Color(roof), flat: new THREE.Color(pick(pal.flat, r())), trim: new THREE.Color(TRIM[reg]), region: reg };
        if (b.wallColor) { out.wall = b.wallColor.clone(); if (out.mat === 0 || out.mat === 2) out.mat = 1; }
        if (b.roofColor) { out.roof = b.roofColor.clone(); out.flat = b.roofColor.clone(); }
        // each house its own shade of its colours, as a painter mixes them anew for each (hue, saturation, lightness)
        // (a colour chosen in the builder stays the one chosen: a hint of a shade only)
        const m = typeof b.seed === 'number' ? 0.25 : 1;
        out.wall.offsetHSL((r() - 0.5) * 0.035 * m, (r() - 0.35) * 0.12 * m, (r() - 0.5) * 0.07 * m);
        out.roof.offsetHSL((r() - 0.5) * 0.05 * m, (r() - 0.3) * 0.12 * m, (r() - 0.5) * 0.08 * m);
        out.flat.offsetHSL((r() - 0.5) * 0.04 * m, (r() - 0.5) * 0.06 * m, (r() - 0.5) * 0.06 * m);
        // no wall lighter than the clouds: in the painted light a white wall would glare
        const hsl = {};
        out.wall.getHSL(hsl);
        if (hsl.l > 0.86) out.wall.setHSL(hsl.h, hsl.s, 0.86);
        return out;
    }

    // ---------- a house ----------
    // b: { ring: [{x, z}] (world metres), base (y of the walls' foot, SINK under the lowest corner), eaves (m above the ground), roof
    // (0 flat, 1 gabled, 2 hipped), roofH (m), kind, wallColor/roofColor (THREE.Color or none), seed (0-1: its small differences; none:
    // from its place) }; near: the details (chimneys, plinth,
    // parapet, the roof's thickness) too
    function addHouse(sink, b, near) {
        const THREE = root.THREE, ring = b.ring, n = ring.length;
        let cx = 0, cz = 0;
        ring.forEach(function (p) { cx += p.x; cz += p.z; });
        cx /= n; cz /= n;
        const own = typeof b.seed === 'number', seed = own ? b.seed : hash(cx, cz), r = rng(seed), kind = b.kind || 0, lk = looks(b, r);
        if (b.roofH > 0 && !own) b = Object.assign({}, b, { roofH: b.roofH * (0.92 + r() * 0.16) });   // each roof a little steeper or flatter
        const ground = b.base + SINK, top = ground + b.eaves;
        const ccw = areaXZ(ring) > 0;
        const bx = box(ring), fill = bx ? Math.abs(areaXZ(ring)) / bx.ar : 0;
        const pitched = b.roof > 0 && fill >= 0.8 && b.roofH >= 0.3 && b.eaves >= 2;
        // the walls (a flat roof's run up to the parapet's top)
        const wallTop = pitched || b.eaves < 3 || kind === K.SHED ? top : top + (near ? PARAPET : 0.4);
        let longest = 0;
        for (let i = 0; i < n; i++) longest = Math.max(longest, Math.hypot(ring[(i + 1) % n].x - ring[i].x, ring[(i + 1) % n].z - ring[i].z));
        // a corner is where the wall turns by more than 25 degrees (a curved front's short pieces have none between them)
        const corner = [];
        for (let i = 0; i < n; i++) {
            const p = ring[(i + n - 1) % n], q = ring[i], r2 = ring[(i + 1) % n];
            const ax = q.x - p.x, az = q.z - p.z, bx2 = r2.x - q.x, bz = r2.z - q.z;
            const cosT = (ax * bx2 + az * bz) / ((Math.hypot(ax, az) * Math.hypot(bx2, bz)) || 1);
            corner.push(cosT < 0.906 ? 1 : 0);
        }
        for (let i = 0; i < n; i++) {
            const a = ring[i], c = ring[(i + 1) % n], dx = c.x - a.x, dz = c.z - a.z, len = Math.hypot(dx, dz);
            const no = normalOut(a, c, ccw), out = [no[0], 0, no[1]];
            const door = len >= Math.max(3, longest * 0.6) ? 1 : 0, c0 = corner[i], c1 = corner[(i + 1) % n];
            // style: kind, stuff, seed, and door + 2 (a corner at its start) + 4 (a corner at its end)
            const st = [kind, lk.mat, seed, door + 2 * c0 + 4 * c1];
            const hTop = wallTop - ground;
            sink.quad([a.x, b.base, a.z], [c.x, b.base, c.z], [c.x, wallTop, c.z], [a.x, wallTop, a.z], lk.wall, out,
                [[0, -SINK, b.eaves, len], [len, -SINK, b.eaves, len], [len, hTop, b.eaves, len], [0, hTop, b.eaves, len]], st, [0, c1, 1, c0]);
        }
        // the plinth: a band of darker stone a little proud of the walls
        if (near && b.eaves >= 2.2 && kind !== K.SHED && kind !== K.WORKS) {
            const pr = offsetRing(ring, PLINTH_OUT, ccw), pc = lk.wall.clone().multiplyScalar(0.74);
            for (let i = 0; i < n; i++) {
                const a = pr[i], c = pr[(i + 1) % n], no = normalOut(ring[i], ring[(i + 1) % n], ccw);
                sink.quad([a.x, b.base, a.z], [c.x, b.base, c.z], [c.x, ground + PLINTH, c.z], [a.x, ground + PLINTH, a.z], pc, [no[0], 0, no[1]], null, null, [0, 0, 0, 0]);
                sink.quad([a.x, ground + PLINTH, a.z], [c.x, ground + PLINTH, c.z], [ring[(i + 1) % n].x, ground + PLINTH, ring[(i + 1) % n].z], [ring[i].x, ground + PLINTH, ring[i].z], pc, [0, 1, 0], null, null, [0, 0, 0, 0]);
            }
        }
        if (pitched) pitchedRoof(sink, b, bx, top, lk, r, near, seed);
        else flatRoof(sink, b, ring, ccw, top, wallTop, lk, r, near);
    }

    function flatRoof(sink, b, ring, ccw, top, wallTop, lk, r, near) {
        const THREE = root.THREE, n = ring.length, kind = b.kind || 0;
        const contour = ring.map(function (p) { return new THREE.Vector2(p.x, p.z); });
        const tris = THREE.ShapeUtils.triangulateShape(contour, []);
        const roofY = wallTop > top ? top + 0.05 : top;
        const fc = b.roofColor ? lk.flat : (kind === K.SHED || kind === K.WORKS ? lk.roof : lk.flat);
        tris.forEach(function (t) { sink.tri([ring[t[0]].x, roofY, ring[t[0]].z], [ring[t[1]].x, roofY, ring[t[1]].z], [ring[t[2]].x, roofY, ring[t[2]].z], fc, [0, 1, 0], [[ring[t[0]].x, ring[t[0]].z, 0, -2], [ring[t[1]].x, ring[t[1]].z, 0, -2], [ring[t[2]].x, ring[t[2]].z, 0, -2]], [kind, 0, hash(ring[0].x, ring[0].z), 0], [0, 0, 0]); });
        if (wallTop <= top) return;
        // the parapet: its inside and its coping (a band of lighter stone)
        const inner = offsetRing(ring, -COPING, ccw), cop = lk.wall.clone().lerp(lk.trim, 0.45).multiplyScalar(0.98), ins = lk.wall.clone().multiplyScalar(0.86);
        for (let i = 0; i < n; i++) {
            const a = ring[i], c = ring[(i + 1) % n], ia = inner[i], ic = inner[(i + 1) % n], no = normalOut(a, c, ccw);
            sink.quad([ia.x, roofY, ia.z], [ic.x, roofY, ic.z], [ic.x, wallTop, ic.z], [ia.x, wallTop, ia.z], ins, [-no[0], 0, -no[1]]);
            const oa = { x: a.x + no[0] * 0.05, z: a.z + no[1] * 0.05 }, oc = { x: c.x + no[0] * 0.05, z: c.z + no[1] * 0.05 };
            sink.quad([oa.x, wallTop, oa.z], [oc.x, wallTop, oc.z], [ic.x, wallTop, ic.z], [ia.x, wallTop, ia.z], cop, [0, 1, 0]);
            sink.quad([oa.x, wallTop - 0.14, oa.z], [oc.x, wallTop - 0.14, oc.z], [oc.x, wallTop, oc.z], [oa.x, wallTop, oa.z], cop, [no[0], 0, no[1]]);
        }
        // plant on the roof of a large block: a box or two, a little back from the edge
        if (!near) return;
        const area = Math.abs(areaXZ(ring));
        if (area < 220 || kind === K.SHED) return;
        const bx = box(ring), um = (bx.u0 + bx.u1) / 2, vm = (bx.v0 + bx.v1) / 2;
        const count = area > 900 ? 2 : 1, plant = new THREE.Color('#a7a49c');
        for (let k = 0; k < count; k++) {
            const u = um + (count > 1 ? (k ? 1 : -1) * (bx.u1 - bx.u0) * 0.22 : (r() - 0.5) * (bx.u1 - bx.u0) * 0.2);
            const x = u * bx.c - vm * bx.s, z = u * bx.s + vm * bx.c;
            if (!inRing(x, z, ring)) continue;
            const hu = Math.min(4, (bx.u1 - bx.u0) * 0.12 + 1), hv = Math.min(2.5, (bx.v1 - bx.v0) * 0.15 + 0.8);
            block(sink, x, z, roofY, 2 + r() * 0.8, hu, hv, bx.c, bx.s, plant);
        }
    }

    function pitchedRoof(sink, b, bx, top, lk, r, near, seed) {
        const THREE = root.THREE, kind = b.kind || 0;
        const c = bx.c, s = bx.s, P = function (u, v, y) { return [u * c - v * s, y, u * s + v * c]; };
        const half = (bx.v1 - bx.v0) / 2, k = b.roofH / half, vm = (bx.v0 + bx.v1) / 2;
        const ridge = top + b.roofH, eaveY = top - k * EAVE;
        const u0 = bx.u0 - VERGE, u1 = bx.u1 + VERGE, v0 = bx.v0 - EAVE, v1 = bx.v1 + EAVE;
        const hipped = b.roof === 2;
        const hip = hipped ? Math.min(half + EAVE, (u1 - u0) / 2 - 0.05) : 0;
        const ua = hipped ? bx.u0 - EAVE : u0, ub = hipped ? bx.u1 + EAVE : u1;   // a hipped roof reaches EAVE past every wall
        // a long row (or a long house of unknown kind): houses of ~7 m along it, each its own tone of the roof, a chimney on each party wall
        const L = bx.u1 - bx.u0, row = !hipped && (kind === K.ROW || (kind === K.UNKNOWN && L >= 16)) && L >= 12;
        const nseg = row ? Math.max(2, Math.round(L / 7)) : 1;
        const roofs = [];
        for (let i = 0; i < nseg; i++) { const t = lk.roof.clone(); if (nseg > 1) t.multiplyScalar(0.94 + r() * 0.12); roofs.push(t); }
        const rst = [kind, lk.mat, seed, 0];
        const slate = function (u, v, y, vEave) { return [u, Math.abs(v - vEave) * Math.sqrt(1 + k * k), 0, -1]; };
        // the two slopes (a hipped roof's run between its hips), house by house along a row
        const sideOut = function (sg) { const d = P(0, sg, 0); return [d[0], 1, d[2]]; };
        for (let i = 0; i < nseg; i++) {
            const a0 = nseg > 1 ? (i === 0 ? ua : bx.u0 + L * i / nseg) : ua, a1 = nseg > 1 ? (i === nseg - 1 ? ub : bx.u0 + L * (i + 1) / nseg) : ub;
            const ra0 = Math.max(a0, ua + hip), ra1 = Math.min(a1, ub - hip);
            [[v0, -1], [v1, 1]].forEach(function (sd) {
                const ve = sd[0];
                sink.quad(P(a0, ve, eaveY), P(a1, ve, eaveY), P(ra1, vm, ridge), P(ra0, vm, ridge), roofs[i], sideOut(sd[1]),
                    [slate(a0, ve, eaveY, ve), slate(a1, ve, eaveY, ve), slate(ra1, vm, ridge, ve), slate(ra0, vm, ridge, ve)], rst,
                    [1, i === nseg - 1 ? 1 : 0, 1, i === 0 ? 1 : 0]);
            });
        }
        const endOut = function (sg) { const d = P(sg, 0, 0); return [d[0], 0.25, d[2]]; };
        if (hipped) {
            const hs = function (u, v, y, uE) { return [v, Math.abs(u - uE) * Math.sqrt(1 + k * k), 0, -1]; };
            sink.tri(P(ua, v0, eaveY), P(ua, v1, eaveY), P(ua + hip, vm, ridge), roofs[0], endOut(-1), [hs(ua, v0, 0, ua), hs(ua, v1, 0, ua), hs(ua + hip, vm, 0, ua)], rst);
            sink.tri(P(ub, v0, eaveY), P(ub, v1, eaveY), P(ub - hip, vm, ridge), roofs[nseg - 1], endOut(1), [hs(ub, v0, 0, ub), hs(ub, v1, 0, ub), hs(ub - hip, vm, 0, ub)], rst);
        } else {
            // the gables: wall up to the roof, inside the walls' line
            [[bx.u0, -1], [bx.u1, 1]].forEach(function (g) {
                const len = bx.v1 - bx.v0, st = [kind, lk.mat, seed, 6];
                sink.tri(P(g[0], bx.v0, top), P(g[0], bx.v1, top), P(g[0], vm, ridge), lk.wall, endOut(g[1]),
                    [[0, b.eaves, b.eaves, len], [len, b.eaves, b.eaves, len], [len / 2, b.eaves + b.roofH, b.eaves, len]], st, [0, 1, 1]);
            });
        }
        if (!near) return;
        // the roof's thickness: the fascia along the eaves, the verges up the gables, the soffit under the overhang
        const fas = lk.roof.clone().multiplyScalar(0.72), sof = lk.wall.clone().multiplyScalar(0.62);
        const T = SLAB;
        [[v0, -1], [v1, 1]].forEach(function (sd) {
            const ve = sd[0], o = sideOut(sd[1]);
            sink.quad(P(ua, ve, eaveY - T), P(ub, ve, eaveY - T), P(ub, ve, eaveY), P(ua, ve, eaveY), fas, [o[0], 0, o[2]]);
            // the soffit: from the eaves back to the wall, under the slope
            const vw = sd[1] < 0 ? bx.v0 : bx.v1, yw = top - T;
            sink.quad(P(ua, ve, eaveY - T), P(ub, ve, eaveY - T), P(ub, vw, yw), P(ua, vw, yw), sof, [0, -1, 0]);
        });
        if (hipped) {
            [[ua, -1], [ub, 1]].forEach(function (g) {
                const o = endOut(g[1]);
                sink.quad(P(g[0], v0, eaveY - T), P(g[0], v1, eaveY - T), P(g[0], v1, eaveY), P(g[0], v0, eaveY), fas, [o[0], 0, o[2]]);
                const uw = g[1] < 0 ? bx.u0 : bx.u1;
                sink.quad(P(g[0], v0, eaveY - T), P(g[0], v1, eaveY - T), P(uw, v1, top - T), P(uw, v0, top - T), sof, [0, -1, 0]);
            });
        } else {
            [[u0, -1], [u1, 1]].forEach(function (g) {
                const o = endOut(g[1]), oo = [o[0], 0, o[2]];
                sink.quad(P(g[0], v0, eaveY - T), P(g[0], vm, ridge - T), P(g[0], vm, ridge), P(g[0], v0, eaveY), fas, oo);
                sink.quad(P(g[0], vm, ridge - T), P(g[0], v1, eaveY - T), P(g[0], v1, eaveY), P(g[0], vm, ridge), fas, oo);
                // under the verge
                const uw = g[1] < 0 ? bx.u0 : bx.u1;
                sink.quad(P(g[0], v0, eaveY - T), P(g[0], vm, ridge - T), P(uw, vm, ridge - T), P(uw, v0, eaveY - T), sof, [0, -1, 0]);
                sink.quad(P(g[0], vm, ridge - T), P(g[0], v1, eaveY - T), P(uw, v1, eaveY - T), P(uw, vm, ridge - T), sof, [0, -1, 0]);
            });
        }
        // the ridge: a row of darker ridge tiles
        const rc = lk.roof.clone().multiplyScalar(0.78), ra = ua + hip, rb = ub - hip;
        if (rb - ra > 0.4) {
            const m = (ra + rb) / 2;
            block(sink, m * c - vm * s, m * s + vm * c, ridge - 0.08, 0.2, (rb - ra) / 2, 0.16, c, s, rc);
        }
        // chimneys: a house's at its gables (or one on a hipped roof), a row's on its party walls; none on a church, a shed or a works
        if (kind === K.CHURCH || kind === K.SHED || kind === K.WORKS || b.eaves < 2.5) return;
        const stack = lk.mat === 0 ? lk.wall.clone().multiplyScalar(0.94) : lk.wall.clone().lerp(new THREE.Color('#b9ab94'), 0.35);
        const at = [];
        if (row) for (let i = 0; i <= nseg; i++) at.push(bx.u0 + L * i / nseg + (i === 0 ? 0.5 : (i === nseg ? -0.5 : 0)));
        else if (hipped) { if (L > 6) at.push(bx.u0 + L * (r() < 0.5 ? 0.3 : 0.7)); }
        else { at.push(bx.u0 + 0.5); if (L > 7 || r() < 0.5) at.push(bx.u1 - 0.5); }
        const pots = new THREE.Color(POTS), capC = stack.clone().multiplyScalar(0.85);
        at.forEach(function (u, i) {
            const wide = row && i > 0 && i < at.length - 1, hu = wide ? 0.7 : 0.5, hv = wide ? 0.55 : 0.62;
            const x = u * c - vm * s, z = u * s + vm * c, h = 1.1 + r() * 0.3, y0 = ridge - 0.9;
            block(sink, x, z, y0, 0.9 + h, hu, hv, c, s, stack);
            block(sink, x, z, ridge + h, 0.12, hu + 0.07, hv + 0.07, c, s, capC);
            const np = wide ? 3 : 1 + Math.floor(r() * 2);
            for (let p = 0; p < np; p++) {
                const pu = (np === 1 ? 0 : (p / (np - 1) - 0.5) * hu * 1.2), pxx = x + pu * c, pzz = z + pu * s;
                block(sink, pxx, pzz, ridge + h + 0.12, 0.32 + r() * 0.12, 0.11, 0.11, c, s, pots);
            }
        });
    }

    // ---------- the foot's shade: a cool dark band on the ground round the house (it stands in the ground, not on it) ----------
    // ap: { pos: [], shade: [] }; groundAt(x, z) the ground's height. The band reaches APRON m out, darkest at the wall, its points
    // every ~3 m along each wall so it follows the ground.
    const APRON = 2.2, APRON_DARK = 0.58;
    function addApron(ap, ring, groundAt) {
        const n = ring.length, ccw = areaXZ(ring) > 0, out = offsetRing(ring, APRON, ccw);
        for (let i = 0; i < n; i++) {
            const a = ring[i], c = ring[(i + 1) % n], oa = out[i], oc = out[(i + 1) % n];
            const k = Math.max(1, Math.ceil(Math.hypot(c.x - a.x, c.z - a.z) / 3));
            for (let j = 0; j < k; j++) {
                const t0 = j / k, t1 = (j + 1) / k;
                const L = function (p, q, t) { return { x: p.x + (q.x - p.x) * t, z: p.z + (q.z - p.z) * t }; };
                const i0 = L(a, c, t0), i1 = L(a, c, t1), o0 = L(oa, oc, t0), o1 = L(oa, oc, t1);
                const P = function (p) { return [p.x, groundAt(p.x, p.z) + 0.06, p.z]; };
                const q = [P(i0), P(i1), P(o1), P(o0)], sh = [APRON_DARK, APRON_DARK, 0, 0];
                [[0, 1, 2], [0, 2, 3]].forEach(function (tr) {
                    // facing up
                    const A = q[tr[0]], B = q[tr[1]], C = q[tr[2]];
                    const ny = (B[2] - A[2]) * (C[0] - A[0]) - (B[0] - A[0]) * (C[2] - A[2]);
                    const order = ny >= 0 ? tr : [tr[0], tr[2], tr[1]];
                    order.forEach(function (v) { ap.pos.push(q[v][0], q[v][1], q[v][2]); ap.shade.push(sh[v]); });
                });
            }
        }
    }
    let apronMat = null;
    function apronMaterial() {
        if (apronMat) return apronMat;
        const THREE = root.THREE;
        apronMat = new THREE.ShaderMaterial({
            uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTint: { value: new THREE.Color(0.1, 0.16, 0.2) } }]),
            vertexShader: '#include <common>\n#include <fog_pars_vertex>\nattribute float shade;\nvarying float vShade;\nvoid main() {\n vShade = shade;\n vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);\n gl_Position = projectionMatrix * mvPosition;\n #include <fog_vertex>\n}',
            fragmentShader: '#include <common>\n#include <fog_pars_fragment>\nuniform vec3 uTint;\nvarying float vShade;\nvoid main() {\n gl_FragColor = vec4(uTint, pow(vShade / ' + APRON_DARK.toFixed(2) + ', 1.4) * ' + APRON_DARK.toFixed(2) + ');\n #include <fog_fragment>\n}',
            transparent: true, depthWrite: false, fog: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
        });
        apronMat.name = 'painted_houses_foot';
        return apronMat;
    }
    function apronGeometry(ap) {
        const THREE = root.THREE, g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(ap.pos, 3));
        g.setAttribute('shade', new THREE.Float32BufferAttribute(ap.shade, 1));
        g.computeBoundingSphere();
        return g;
    }

    // ---------- the material ----------
    const inkUniform = { value: 0 };
    let mat = null;
    const FACADE_GLSL = `
float hkH(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
// value noise (smooth), for the painted patches and strokes
float hkN(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hkH(i), hkH(i + vec2(1.0, 0.0)), f.x), mix(hkH(i + vec2(0.0, 1.0)), hkH(i + vec2(1.0, 1.0)), f.x), f.y); }
// a painter's broken colour: large soft patches, warmer and cooler, and short strokes along dir
vec3 hkPaint(vec3 c, vec2 p, float seed, vec2 dir, float near) {
    vec2 q = p + vec2(seed * 41.0, seed * 17.0);
    float big = hkN(q * 0.16), warm = hkN(q * 0.11 + 7.3);
    c *= 0.9 + big * 0.2;
    c = mix(c, c * vec3(1.07, 1.0, 0.88), smoothstep(0.45, 0.9, warm) * 0.8);
    c = mix(c, c * vec3(0.9, 0.97, 1.08), (1.0 - smoothstep(0.1, 0.5, warm)) * 0.7);
    vec2 sp = vec2(dot(q, dir), dot(q, vec2(-dir.y, dir.x)));
    float stroke = hkN(sp * vec2(0.45, 2.6)) - 0.5;   // long along dir, narrow across it
    c *= 1.0 + stroke * 0.1 * near * (1.15 - dot(c, vec3(0.299, 0.587, 0.114)));   // less on a light colour
    return c;
}
`;
    function material() {
        if (mat) return mat;
        const THREE = root.THREE;
        mat = new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true });
        mat.name = 'painted_houses';
        mat.extensions = { derivatives: true };
        mat.onBeforeCompile = function (shader) {
            shader.uniforms.uInk = inkUniform;
            const clouds = !!(root.CLOUD_SHADOW_GLSL && root.cloudShadowUniform);
            if (clouds) shader.uniforms.uCloudSh = root.cloudShadowUniform;
            shader.vertexShader = 'attribute vec4 wallUv;\nattribute vec4 wallStyle;\nattribute vec3 bary;\nvarying vec4 vWallUv;\nvarying vec4 vStyle;\nvarying vec3 vBary;\nvarying vec2 vHkW;\n' +
                shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vWallUv = wallUv; vStyle = wallStyle; vBary = bary; vHkW = (modelMatrix * vec4(transformed, 1.0)).xz;');
            shader.fragmentShader = (clouds ? '#define HK_CLOUDS\n' + root.CLOUD_SHADOW_GLSL + '\n' : '') + 'uniform float uInk;\nvarying vec4 vWallUv;\nvarying vec4 vStyle;\nvarying vec3 vBary;\nvarying vec2 vHkW;\n' + FACADE_GLSL +
                shader.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n' + root.HouseKit.FRAGMENT);
            if (typeof root.toonUniforms !== 'function' || !root.TOON_PARS_GLSL || !root.TOON_LIGHT_GLSL) return;
            root.toonUniforms(shader, null);
            shader.uniforms.uKeepColors = { value: 1.0 };
            shader.fragmentShader = root.TOON_PARS_GLSL + shader.fragmentShader.replace('#include <tonemapping_fragment>', root.TOON_LIGHT_GLSL);
        };
        mat.customProgramCacheKey = function () { return 'painted-houses-5'; };
        return mat;
    }

    // the walls and roofs painted (diffuseColor in, diffuseColor out)
    const FRAGMENT = `
{
    vec3 col = diffuseColor.rgb;
    float fw = length(fwidth(vWallUv.xy));                 // metres per pixel on the face
    float fine = 1.0 - smoothstep(0.05, 0.22, fw);         // stone joints, slates
    float mid = 1.0 - smoothstep(0.18, 0.6, fw);           // windows, doors
    if (vWallUv.w > 0.0) {
        // (the wall's length and eaves are the same at its corners: rounded, so a pixel's interpolation never changes the layout)
        float s = vWallUv.x, h = vWallUv.y, E = floor(vWallUv.z * 20.0 + 0.5) / 20.0, L = floor(vWallUv.w * 20.0 + 0.5) / 20.0;
        float kind = floor(vStyle.x + 0.5), mt = floor(vStyle.y + 0.5), seed = floor(vStyle.z * 997.0 + 0.5) / 997.0;
        float fl4 = floor(vStyle.w + 0.5), door = mod(fl4, 2.0), cS = mod(floor(fl4 / 2.0), 2.0), cE = floor(fl4 / 4.0);
        // a row of houses: each ~7 m its own tone
        bool row = (kind == 2.0 && L >= 12.0) || (kind == 0.0 && L >= 16.0);
        float nseg = row ? max(2.0, floor(L / 7.0 + 0.5)) : 1.0, segL = L / nseg;
        float seg = clamp(floor(s / segL), 0.0, nseg - 1.0), ss = s - seg * segL;
        float sh = hkH(vec2(seg + 3.0, seed * 97.0));
        if (nseg > 1.0) col *= 0.93 + sh * 0.13;
        // the stuff of the wall
        if (mt < 0.5) {
            float cy = h / 0.34, rowi = floor(cy), fy = fract(cy);
            float cx = (s + hkH(vec2(rowi, seed)) * 0.8) / (0.55 + 0.35 * hkH(vec2(rowi, 7.0))), fx = fract(cx);
            float tone = hkH(vec2(floor(cx), rowi + seed * 13.0));
            // a painter shows the stones here and there (about a third of the wall, and at its corners), the rest flat colour
            float jfine = 1.0 - smoothstep(0.03, 0.11, fw);
            float show = max(smoothstep(0.56, 0.74, hkN(vec2(s, h) * 0.3 + seed * 9.0)), 1.0 - smoothstep(0.6, 1.4, min(s, L - s)));
            col *= mix(1.0, 0.93 + tone * 0.12, jfine * (0.35 + 0.65 * show));
            float joint = max(1.0 - smoothstep(0.0, 0.1, fy), 1.0 - smoothstep(0.0, 0.07, min(fx, 1.0 - fx)));
            col *= 1.0 - joint * 0.16 * jfine * show;
        } else if (mt < 1.5) {
            col *= 1.0 + (hkH(floor(vec2(s * 0.8, h * 1.3)) + vec2(seed * 50.0)) - 0.5) * 0.025 * fine;
        } else if (mt < 2.5) {
            float cy = h / 0.075, rowi = floor(cy), fy = fract(cy), fx = fract(s / 0.225 + mod(rowi, 2.0) * 0.5);
            col *= mix(1.0, 0.92 + hkH(vec2(floor(s / 0.225), rowi)) * 0.14, fine);
            col *= 1.0 - max(1.0 - smoothstep(0.0, 0.18, fy), 1.0 - smoothstep(0.0, 0.06, min(fx, 1.0 - fx))) * 0.2 * fine;
        } else if (mt < 3.5) {
            float fx = fract(s / 0.18);
            col *= 1.0 - (1.0 - smoothstep(0.0, 0.14, min(fx, 1.0 - fx))) * 0.22 * fine;
            col *= 0.95 + hkH(vec2(floor(s / 0.18), seed)) * 0.08 * fine;
        } else {
            float fx = fract(s / 0.3);
            col *= 0.94 + 0.08 * smoothstep(0.3, 0.5, abs(fx - 0.5) * 2.0) * mid;
        }
        // painted: patches warm and cool, strokes, light at the top and darker at the foot (as a painter lights a wall)
        col = hkPaint(col, vec2(s, h), seed, vec2(0.0, 1.0), mid);
        col *= mix(0.84, 1.05, smoothstep(-0.3, max(E, 3.0) * 0.9, h));
        col = mix(col, col * vec3(0.7, 0.77, 0.92), (1.0 - smoothstep(0.0, 1.7, E - h)) * step(h, E) * 0.8);   // the eaves' wide cool shade
        // corner stones (not on boards or sheet)
        float corner = min(cS > 0.5 ? s : 99.0, cE > 0.5 ? L - s : 99.0);
        if (mt < 2.5 && kind != 7.0 && L > 3.0 && h < E) {
            float q = mod(floor(h / 0.42), 2.0), qw = mix(0.62, 0.36, q);
            if (corner < qw) col = mix(col, col * 1.1 + vec3(0.035), 0.85 * mid) * (1.0 - (1.0 - smoothstep(0.0, 0.05, abs(fract(h / 0.42)) )) * 0.12 * fine);
        }
        // a town building's string course over the ground floor and its cornice under the eaves (stone or render, not a cottage)
        if (mt < 1.5 && (kind == 0.0 || kind == 3.0 || kind == 5.0 || kind == 9.0) && E >= 6.0) {
            float sc = 1.0 - smoothstep(0.0, 0.02, abs(h - 3.15) - 0.11);
            float cn = h > E - 0.45 && h < E ? 1.0 : 0.0;
            col = mix(col, col * 1.1 + vec3(0.03), max(sc, cn) * mid);
            col *= 1.0 - (1.0 - smoothstep(0.0, 0.03, abs(h - 3.0))) * 0.25 * mid;
        }
        // the windows and doors of the kind: bay width, window width and height, sill over the floor, storey
        float bw = 2.6, ww = 0.95, wh = 1.45, sill = 0.95, st = 3.0, bars = 1.0;
        if (kind == 3.0) { bw = 3.0; ww = 1.25; wh = 1.55; bars = 0.0; }
        else if (kind == 4.0) { bw = 3.4; ww = 2.2; wh = 1.7; sill = 0.8; bars = 2.0; }
        else if (kind == 5.0) { bw = 3.2; ww = 1.3; wh = 1.6; bars = 0.0; }
        else if (kind == 6.0) { bw = 4.6; ww = 1.3; wh = max(2.0, E - 4.0); sill = 2.2; st = 1000.0; bars = 3.0; }
        else if (kind == 8.0) { bw = 6.0; ww = 4.0; wh = 0.9; sill = E - 1.6; st = 1000.0; bars = 0.0; }
        else if (kind == 9.0) { bw = 3.2; ww = 1.6; wh = 1.9; sill = 0.9; bars = 1.0; }
        float run = row ? segL : L;
        float nb = floor((run - 0.6) / bw + 0.001);
        float wsum = 0.0;
        if (kind != 7.0 && nb >= 1.0) {
            float off = (run - nb * bw) / 2.0, bpos = (ss - off) / bw, bi = floor(bpos);
            float fx = (fract(bpos) - 0.5) * bw;
            float fl = floor(h / st), fy = h - fl * st;
            if (st > 999.0) { fl = 0.0; fy = h; }
            // the shop front: the ground floor's windows wide and low
            float w = ww, hh = wh, sl = sill;
            if (kind == 5.0 && fl == 0.0) { w = bw - 0.7; hh = 2.3; sl = 0.45; }
            // the door: on the walls that have one (the longest), in one bay of each house (a row: the left or right bay by the house)
            float dbay = row ? (sh < 0.5 ? 0.0 : nb - 1.0) : floor(nb * 0.5);
            bool isDoor = door > 0.5 && fl == 0.0 && bi == dbay && kind != 6.0 && kind != 8.0;
            if (isDoor) { w = (kind == 3.0 || kind == 4.0 || kind == 9.0) ? 1.9 : 1.0; hh = 2.25; sl = 0.0; }
            bool inRun = bi >= 0.0 && bi < nb && (fl * st + sl + hh) < E - 0.35;
            if (inRun) {
                float gy = fy - sl, frame = 0.09;
                float ax = abs(fx);
                // a church's window: its top round
                float arch = kind == 6.0 ? max(0.0, gy - (hh - w * 0.5)) : 0.0;
                float rx = arch > 0.0 ? length(vec2(fx, arch)) : ax;
                bool inWin = rx < w * 0.5 && gy > 0.0 && gy < hh;
                bool inFrame = rx < w * 0.5 + frame && gy > -frame && gy < hh + frame;
                float tc = hkH(vec2(seed * 53.0, 2.0));
                vec3 trim = tc < 0.55 ? vec3(0.95, 0.93, 0.88) : (tc < 0.72 ? vec3(0.93, 0.88, 0.76) : (tc < 0.86 ? vec3(0.55, 0.63, 0.52) : vec3(0.2, 0.24, 0.27)));
                if (isDoor) {
                    float dc = hkH(vec2(seg + 11.0, seed * 31.0));
                    vec3 dcol = dc < 0.14 ? vec3(0.55, 0.16, 0.15) : (dc < 0.28 ? vec3(0.16, 0.38, 0.3) : (dc < 0.42 ? vec3(0.17, 0.27, 0.46) : (dc < 0.54 ? vec3(0.82, 0.64, 0.24)
                        : (dc < 0.64 ? vec3(0.2, 0.47, 0.5) : (dc < 0.74 ? vec3(0.42, 0.2, 0.32) : (dc < 0.84 ? vec3(0.76, 0.38, 0.18) : vec3(0.22, 0.22, 0.24)))))));
                    if (inWin) {
                        vec3 d = dcol;
                        float px = abs(fract(fx / (w * 0.5) * 0.5 + 0.5) - 0.5);
                        d *= 1.0 - (1.0 - smoothstep(0.0, 0.05, abs(gy - hh * 0.55))) * 0.25;   // its panels
                        if (gy > hh - 0.42) d = mix(vec3(0.62, 0.72, 0.8), vec3(0.4, 0.48, 0.56), (gy - hh + 0.42) / 0.42);   // a fanlight
                        col = mix(col, d, mid);
                        wsum = 1.0;
                    } else if (inFrame) { col = mix(col, trim, mid); }
                } else {
                    if (inWin) {
                        float t = clamp(gy / hh, 0.0, 1.0);
                        vec3 glass = mix(vec3(0.27, 0.34, 0.43), vec3(0.64, 0.74, 0.82), t);
                        glass += 0.07 * step(fract((fx * 0.8 + gy) * 0.9), 0.16);   // the sky's sheen
                        // some windows with their curtains drawn a little (warm), each window its own reflection
                        float wid = hkH(vec2(bi + seg * 13.0, fl + seed * 29.0));
                        glass *= 0.88 + wid * 0.24;
                        if (wid > 0.72) glass = mix(glass, vec3(0.86, 0.74, 0.58), (1.0 - smoothstep(0.0, 0.06, w * 0.5 - ax - 0.18)) * 0.85);
                        glass *= 1.0 - 0.25 * (1.0 - smoothstep(0.0, 0.14, hh - gy));   // the reveal's shade under the head
                        // glazing bars: a sash's middle rail and a middle bar; a clubhouse's two; a church's lead
                        float bar = 0.0;
                        if (bars == 1.0) bar = max(1.0 - smoothstep(0.02, 0.045, ax), 1.0 - smoothstep(0.02, 0.045, abs(gy - hh * 0.5)));
                        else if (bars == 2.0) bar = 1.0 - smoothstep(0.02, 0.05, abs(ax - w / 6.0));
                        else if (bars == 3.0) bar = max(1.0 - smoothstep(0.015, 0.035, abs(fract(gy / 0.45) - 0.5) * 0.45), 1.0 - smoothstep(0.015, 0.035, ax)) * 0.7;
                        glass = mix(glass, trim, bar * fine);
                        col = mix(col, glass, mid);
                        wsum = 1.0;
                    } else if (inFrame) {
                        col = mix(col, trim, mid);
                    } else if (gy < -frame && gy > -frame - 0.13 && ax < w * 0.5 + 0.16) {
                        col = mix(col, col * 1.14 + vec3(0.04), mid);                     // the sill
                    } else if (gy < -frame - 0.13 && gy > -frame - 0.22 && ax < w * 0.5 + 0.12) {
                        col = mix(col, col * 0.8, mid);                                    // its shadow
                    } else if (mt < 0.5 && gy > hh + frame && gy < hh + frame + 0.24 && ax < w * 0.5 + 0.14) {
                        col = mix(col, col * 1.07 + vec3(0.02), mid);                      // the lintel
                    }
                }
            }
            // far away: the windows' share of the wall, as a darker tone (no shimmer)
            float share = clamp((ww * wh) / (bw * min(st, E)), 0.0, 0.45);
            col = mix(col, diffuseColor.rgb * (1.0 - share * 0.55), 1.0 - mid);
        }
    } else if (vWallUv.w < -0.5 && vWallUv.w > -1.5) {
        // slates in courses up the slope, each a little different
        float cy = vWallUv.y / 0.3, rowi = floor(cy), fy = fract(cy);
        float fx = fract(vWallUv.x / 0.45 + mod(rowi, 2.0) * 0.5);
        col *= mix(1.0, 0.9 + hkH(vec2(floor(vWallUv.x / 0.45 + mod(rowi, 2.0) * 0.5), rowi)) * 0.16, fine);
        col *= 1.0 - (1.0 - smoothstep(0.0, 0.14, fy)) * 0.2 * fine;
        col *= 1.0 - (1.0 - smoothstep(0.0, 0.06, min(fx, 1.0 - fx))) * 0.1 * fine;
        float rseed = floor(vStyle.z * 997.0 + 0.5) / 997.0;
        col = hkPaint(col, vWallUv.xy, rseed, vec2(0.0, 1.0), mid);
        // lichen and moss in patches, most near the eaves (where the water runs); lighter toward the ridge (the sky on it)
        float moss = smoothstep(0.72, 0.86, hkN(vWallUv.xy * 0.9 + rseed * 23.0)) * (1.0 - smoothstep(0.3, 1.8, vWallUv.y));
        col = mix(col, vec3(0.7, 0.72, 0.44), moss * 0.25);
        col *= 0.92 + 0.14 * smoothstep(0.0, 5.0, vWallUv.y);
    } else if (vWallUv.w < -1.5) {
        col *= 1.0 + (hkH(floor(vWallUv.xy * 0.8)) - 0.5) * 0.05 * mid;          // a flat roof's felt and gravel
        col = hkPaint(col, vWallUv.xy, floor(vStyle.z * 997.0 + 0.5) / 997.0, vec2(1.0, 0.0), mid);
    }
    // the edges: a little darker always, the ink with the outlines on; as wide on the screen near and far, gone far away
    vec3 eb = vBary / max(fwidth(vBary), vec3(1e-5));
    float ed = min(min(eb.x, eb.y), eb.z);
    float wob = (hkN(vWallUv.xy * 2.3 + vBary.xy * 3.0) - 0.5) * 0.9;   // a hand's line: a little wider and thinner along its way
    float line = (1.0 - smoothstep(0.4 + wob, 1.4 + wob, ed)) * (1.0 - smoothstep(60.0, 300.0, 1.0 / gl_FragCoord.w));
    col = mix(col, col * vec3(0.45, 0.5, 0.6), line * mix(0.45, 0.95, uInk));   // the colour's own dark, cool tone, not black
    #ifdef HK_CLOUDS
    col *= mix(vec3(1.0), CLOUD_SHADE_TINT, cloudShade(vHkW));   // the clouds' shadows pass over the houses as over the ground
    #endif
    diffuseColor.rgb = col;
}
`;

    // the outlines' switch (Konturer, setInk) darkens the edges' lines
    function syncInk() { inkUniform.value = typeof root.inkOn === 'function' && root.inkOn() ? 1 : 0; }
    function hookInk() {
        if (typeof root.setInk !== 'function' || root.setInk._houses) return false;
        const orig = root.setInk;
        root.setInk = function () { const out = orig.apply(this, arguments); syncInk(); return out; };
        root.setInk._houses = true;
        syncInk();
        return true;
    }
    if (typeof root.setInterval === 'function' && !hookInk()) {
        let tries = 0;
        const t = root.setInterval(function () { if (hookInk() || ++tries > 120) root.clearInterval(t); }, 500);
    }

    root.HouseKit = {
        Sink: Sink, addHouse: addHouse, material: material, addApron: addApron, apronMaterial: apronMaterial, apronGeometry: apronGeometry, APRON: APRON, box: box, inRing: inRing, offsetRing: offsetRing, syncInk: syncInk,
        KINDS: K, SINK: SINK, FRAGMENT: FRAGMENT, PAL: PAL, region: region
    };
})(typeof window !== 'undefined' ? window : globalThis);
