/*
 * Walls, fences, OB stakes and hedges in the painted style (2026-12).
 *
 * The builder draws them along a line (executeSplinePath in smart-builder.js: WOOD_FENCE, STONE_WALL, OB_STAKES, HEDGE); a saved course
 * builds them again from that line (arcade-save.js), and so does a change of the ground (arcade.html). They were plain boxes and
 * cylinders in a realistic light; they are now built like the painted rocks and trees:
 *  - the game's painted light (TOON_LIGHT_GLSL: the lit colour in flat steps, a cool shade, the time of day's tints), on faceted shapes
 *    (a normal a face), so each face is one tone;
 *  - a few fixed tones per material, not a random grey: a dry-stone wall of irregular stones with its cope of upright stones, a
 *    post-and-rail fence of darker posts and lighter rails, white stakes, a hedge of rounded clumps in three greens;
 *  - a dark ink outline (an inverted shell round each piece, no shadow), shown with the other outlines (Konturer: setInk / inkOn);
 *  - the stones of a wall sit on a dark core, so the joints between them read as dark lines whatever the outline setting;
 *  - the same wall is built the same way every time (a random sequence seeded by its line), so moving the ground does not reshuffle it.
 * The collision is unchanged: the same points (every 3 m for a fence, 2 m for a wall, 5 m for stakes) and the same heights in
 * arcade.html (fence 1.2 m, wall 0.85 m, stakes 1.2 m); a hedge has none, as before. The shapes keep inside those heights.
 */
(function (root) {
    'use strict';
    const THREE = root.THREE;
    if (!THREE) return;

    // ---- small helpers ----
    function rng(seed) {   // mulberry32
        let a = seed >>> 0;
        return function () {
            a = (a + 0x6D2B79F5) >>> 0;
            let t = a;
            t = Math.imul(t ^ (t >>> 15), t | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }
    function seedOf(type, pts) {
        let h = 2166136261;
        const s = type + ':' + pts.map(function (p) { return p.x.toFixed(2) + ',' + p.z.toFixed(2); }).join(';');
        for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
        return h >>> 0;
    }
    function groundAt(x, z) {
        const f = root.localGetTerrainAt;
        const s = typeof f === 'function' ? f(x, -z) : null;
        return s && isFinite(s.z) ? s.z : 0;
    }
    function pick(r, list) { return list[Math.min(list.length - 1, Math.floor(r() * list.length))]; }

    // the world's palette for stone: grey in the green worlds, warm sandstone in the desert, pale grey on the moon
    function stoneTones() {
        const b = String(root.ACTIVE_BIOME || 'GLOBAL');
        if (b.indexOf('DESERT') === 0) return { stone: ['#c49a6c', '#b88c5f', '#d0a77a', '#a97e55'], cope: ['#a27650', '#956b47'], core: '#7a5a3e', ink: '#2e2016' };
        if (b === 'MOON') return { stone: ['#a3a3a8', '#93939a', '#b2b2b6', '#86868e'], cope: ['#7d7d85', '#707078'], core: '#55555c', ink: '#1c1c20' };
        return { stone: ['#b3ad9f', '#a49e91', '#c0b9a9', '#978f82', '#aba999'], cope: ['#8f8a7e', '#9a9487', '#847f74'], core: '#5e5a51', ink: '#24221e' };
    }

    // geometry pieces put into one (non-indexed, so flat shading gives one tone a face)
    function merge(geos) {
        const pos = [];
        geos.forEach(function (g) {
            const n = g.index ? g.toNonIndexed() : g;
            const a = n.attributes.position.array;
            for (let i = 0; i < a.length; i++) pos.push(a[i]);
        });
        const out = new THREE.BufferGeometry();
        out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        out.computeVertexNormals();
        return out;
    }
    // a stone: a block 1 long (z), 1 wide (x), 0.87 high (y), six faces round its length (a flat top and bottom, two faces either side,
    // so the light falls on it in steps) and its ends bevelled in
    function stoneGeometry() {
        const g = new THREE.CylinderGeometry(0.5, 0.5, 1, 6, 2, false);
        const a = g.attributes.position;
        for (let i = 0; i < a.count; i++) {
            if (Math.abs(a.getY(i)) > 0.49) { a.setX(i, a.getX(i) * 0.72); a.setZ(i, a.getZ(i) * 0.72); a.setY(i, a.getY(i) * 0.86); }
        }
        g.rotateX(Math.PI / 2);   // its length along z
        g.rotateZ(Math.PI / 6);   // a flat face up and one down
        g.computeBoundingBox();
        const b = g.boundingBox, sz = new THREE.Vector3(); b.getSize(sz);
        g.scale(1 / sz.x, 0.87 / sz.y, 1 / sz.z);
        g.userData = { dims: [1, 0.87, 1] };
        return g;
    }
    // a square post 1 m tall (origin at its foot), a little narrower at the top, with a pointed cap of four faces
    function postGeometry(w, capH) {
        const body = new THREE.CylinderGeometry(w * 0.5 * 0.9 * Math.SQRT2, w * 0.5 * Math.SQRT2, 1, 4, 1, true);
        body.rotateY(Math.PI / 4); body.translate(0, 0.5, 0);
        const cap = new THREE.ConeGeometry(w * 0.5 * 0.9 * Math.SQRT2, capH, 4, 1, true);
        cap.rotateY(Math.PI / 4); cap.translate(0, 1 + capH / 2, 0);
        const g = merge([body, cap]);
        g.userData = { dims: [w, 1 + capH, w] };
        return g;
    }

    // a shape with one normal a face (r128's Lambert light has no flat shading: a face of its own vertices is one tone)
    function faceted(g) {
        const dims = g.userData && g.userData.dims;
        const n = g.index ? g.toNonIndexed() : g;
        n.deleteAttribute('normal'); n.computeVertexNormals();
        n.userData = { dims: dims };
        return n;
    }

    // ---- materials ----
    // the painted light of the props (TOON_LIGHT_GLSL), with the instances' own colours; realistic light when the player chose it
    function paintedMaterial(name) {
        const m = new THREE.MeshLambertMaterial({ color: 0xffffff });
        m.name = name;
        m.onBeforeCompile = function (shader) {
            if (typeof root.toonUniforms !== 'function' || !root.TOON_PARS_GLSL || !root.TOON_LIGHT_GLSL) return;
            root.toonUniforms(shader, null);
            shader.uniforms.uKeepColors = { value: 1.0 };
            shader.fragmentShader = root.TOON_PARS_GLSL + shader.fragmentShader.replace('#include <tonemapping_fragment>', root.TOON_LIGHT_GLSL);
        };
        m.customProgramCacheKey = function () { return 'painted-fence'; };
        return m;
    }
    function inkMaterial(color) {
        const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(color), side: THREE.BackSide });
        m.name = 'fence_ink';
        return m;
    }
    function inkShown() { return typeof root.inkOn === 'function' ? !!root.inkOn() : false; }

    // the pieces of one kind: an instanced mesh, and its ink shell (the same pieces pushed out by `grow` metres on every side)
    function Pieces(geo, mat, cap) {
        this.geo = faceted(geo); this.mat = mat; this.cap = cap;
        this.mats = []; this.cols = []; this.dims = [];
    }
    Pieces.prototype.add = function (pos, quat, scale, color) {
        this.mats.push({ p: pos.clone(), q: quat.clone(), s: scale.clone() });
        this.cols.push(new THREE.Color(color));
    };
    Pieces.prototype.build = function (group, opts) {
        const n = this.mats.length;
        if (!n) return;
        const big = new THREE.Sphere(new THREE.Vector3(), 99999);
        const mesh = new THREE.InstancedMesh(this.geo, this.mat, n);
        const ink = opts.ink ? new THREE.InstancedMesh(this.geo, opts.ink, n) : null;
        const m4 = new THREE.Matrix4(), sc = new THREE.Vector3();
        for (let i = 0; i < n; i++) {
            const it = this.mats[i];
            m4.compose(it.p, it.q, it.s);
            mesh.setMatrixAt(i, m4);
            mesh.setColorAt(i, this.cols[i]);
            if (ink) {
                // the shell: as much bigger on every side, whatever the piece's size (a long rail and a short stone get the same line)
                // (the piece's size at scale 1 is the geometry's: dims)
                const g = opts.grow, D = (this.geo.userData && this.geo.userData.dims) || [1, 1, 1];
                sc.set(it.s.x + 2 * g / D[0], it.s.y + (opts.footed ? g : 2 * g) / D[1], it.s.z + 2 * g / D[2]);
                const p = it.p.clone();
                if (opts.footed) p.y -= g * 0.5;   // a post's foot is its origin: the shell grows up from a little below it
                m4.compose(p, it.q, sc);
                ink.setMatrixAt(i, m4);
            }
        }
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        mesh.castShadow = opts.shadow !== false; mesh.receiveShadow = true; mesh.boundingSphere = big;
        group.add(mesh);
        if (ink) {
            ink.instanceMatrix.needsUpdate = true;
            ink.castShadow = false; ink.receiveShadow = false; ink.boundingSphere = big;
            ink.userData.fenceInk = true;
            ink.visible = inkShown();
            group.add(ink);
        }
    };

    // a point and the direction along the line, every `step` metres, on the ground
    function along(curve, step) {
        const len = curve.getLength(), n = Math.max(1, Math.round(len / step)), out = [];
        for (let i = 0; i <= n; i++) {
            const u = i / n, p = curve.getPointAt(u), t = curve.getTangentAt(u);
            t.y = 0; if (t.lengthSq() < 1e-8) t.set(1, 0, 0); t.normalize();
            out.push({ p: new THREE.Vector3(p.x, groundAt(p.x, p.z), p.z), t: t, d: u * len });
        }
        return out;
    }
    const UP = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
    function facing(dir, tilt) {   // local Z along `dir` (on the level), then a small tilt
        const q = new THREE.Quaternion().setFromUnitVectors(Z, new THREE.Vector3(dir.x, 0, dir.z).normalize());
        if (tilt) q.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt.x || 0, tilt.y || 0, tilt.z || 0)));
        return q;
    }

    // ---- the four kinds ----
    // A dry-stone wall (a dyke, as round the links): 0.85 m (the collision's height), battered from 0.7 m at the foot to 0.45 m under
    // the cope; three courses of flat irregular stones in a few greys, each course with its own joints, and a cope of upright stones
    // on edge. The stones sit on a dark core, so the joints read as dark lines.
    function stoneWall(group, curve, r) {
        const T = stoneTones();
        const len = curve.getLength();
        const stoneGeo = stoneGeometry();   // a faceted stone (scaled flat and long per stone)
        const stones = new Pieces(stoneGeo, paintedMaterial('fence_stone'));
        const coreGeo = new THREE.BoxGeometry(1, 1, 1);
        const core = new Pieces(coreGeo, paintedMaterial('fence_core'));
        const H = 0.85, COPE = 0.24, BODY = H - COPE, COURSES = 3, CH = BODY / COURSES;
        const widthAt = function (y) { return 0.7 - (0.7 - 0.47) * Math.min(1, y / BODY); };
        // the core: a dark box along the line, a little inside the stones, every metre
        const pts = along(curve, 1.0);
        for (let i = 0; i < pts.length - 1; i++) {
            const a = pts[i], b = pts[i + 1], mid = a.p.clone().lerp(b.p, 0.5), dir = b.p.clone().sub(a.p);
            const dl = Math.hypot(dir.x, dir.z);
            mid.y = Math.min(a.p.y, b.p.y) - 0.1 + (BODY + 0.1) / 2;
            core.add(mid, facing(dir), new THREE.Vector3(widthAt(BODY * 0.5) * 0.6, BODY + 0.05, dl + 0.02), T.core);
        }
        // the courses: stones laid end to end, each 0.32-0.62 m, the course started at a random place so the joints do not line up
        for (let c = 0; c < COURSES; c++) {
            const y0 = c * CH, w = widthAt(y0 + CH / 2);
            let d = -r() * 0.4;
            while (d < len) {
                const sl = 0.32 + r() * 0.3, d0 = Math.max(0, d), d1 = Math.min(len, d + sl);
                if (d1 - d0 > 0.08) {
                    const u = ((d0 + d1) / 2) / len, p = curve.getPointAt(u), t = curve.getTangentAt(u);
                    const g = groundAt(p.x, p.z);
                    const h = CH * (1.05 + r() * 0.35);
                    const pos = new THREE.Vector3(p.x, g + y0 + CH * 0.5 - (c === 0 ? 0.05 : 0), p.z);
                    const tilt = { x: (r() - 0.5) * 0.08, y: (r() - 0.5) * 0.1, z: (r() - 0.5) * 0.1 };
                    stones.add(pos, facing(t, tilt), new THREE.Vector3(w * (0.98 + r() * 0.06), h / 0.87, (d1 - d0) * 1.0), pick(r, T.stone));
                }
                d += sl;
            }
        }
        // the cope: narrow stones on edge, 0.12-0.2 m along the wall, leaning a little as a real cope does
        let d = r() * 0.1;
        while (d < len) {
            const sl = 0.12 + r() * 0.08, u = Math.min(1, (d + sl / 2) / len), p = curve.getPointAt(u), t = curve.getTangentAt(u);
            const g = groundAt(p.x, p.z), h = COPE * (0.85 + r() * 0.25);
            const pos = new THREE.Vector3(p.x, g + BODY + h * 0.4, p.z);
            stones.add(pos, facing(t, { x: (r() - 0.5) * 0.18, y: (r() - 0.5) * 0.12, z: 0 }), new THREE.Vector3(widthAt(BODY) * 0.95, h / 0.87, sl * 1.05), pick(r, T.cope));
            d += sl;
        }
        const ink = inkMaterial(T.ink);
        core.build(group, { ink: null });
        stones.build(group, { ink: ink, grow: 0.025 });
    }

    // A post-and-rail fence: square posts with a pointed top every 2.4 m (a darker wood), two rails (a lighter wood) from post to post
    // on the ground's slope; 1.15 m, inside the collision's 1.2 m.
    // white: the painted white rails round a links' home green and along its streets (as by the 18th at St Andrews), the same shape
    function woodFence(group, curve, r, white) {
        const posts = new Pieces(postGeometry(0.14, 0.1), paintedMaterial('fence_post'));
        const rails = new Pieces(new THREE.BoxGeometry(1, 1, 1), paintedMaterial('fence_rail'));
        const POST = white ? ['#f3f0e7', '#ebe7dc', '#f8f6ef'] : ['#6b4a2e', '#73502f', '#5f4128'];
        const RAIL = white ? ['#fbfaf5', '#f4f1e9', '#efebe1'] : ['#9b6d40', '#a77745', '#8f6439'];
        const pts = along(curve, 2.4);
        const tops = [];
        pts.forEach(function (a, i) {
            const lean = { x: (r() - 0.5) * 0.05, y: (r() - 0.5) * 0.4, z: (r() - 0.5) * 0.05 };
            const h = 1.05;   // the body; the cap puts it at 1.15 m
            const pos = a.p.clone(); pos.y -= 0.05;
            posts.add(pos, facing(a.t, lean), new THREE.Vector3(1, h, 1), pick(r, POST));
            tops.push(a.p);
            void i;
        });
        [0.42, 0.88].forEach(function (y) {
            for (let i = 0; i < tops.length - 1; i++) {
                const a = tops[i].clone(), b = tops[i + 1].clone();
                a.y += y; b.y += y;
                const mid = a.clone().lerp(b, 0.5), dir = b.clone().sub(a), dl = dir.length();
                const q = new THREE.Quaternion().setFromUnitVectors(Z, dir.clone().normalize());
                // a rail turned a little about its own length, so its faces catch the light differently from the next one
                q.multiply(new THREE.Quaternion().setFromAxisAngle(Z, (r() - 0.5) * 0.12));
                mid.y += (r() - 0.5) * 0.03;
                rails.add(mid, q, new THREE.Vector3(0.06, 0.13, dl + 0.1), pick(r, RAIL));
            }
        });
        const ink = inkMaterial(white ? '#55534e' : '#2b1c10');
        posts.build(group, { ink: ink, grow: 0.018, footed: true });
        rails.build(group, { ink: ink, grow: 0.018 });
    }

    // OB stakes: white square stakes with a pointed top, 1.1 m, each leaning a little; a dark outline
    function obStakes(group, pts, r) {
        const stakes = new Pieces(postGeometry(0.11, 0.12), paintedMaterial('fence_stake'));
        const WHITE = ['#fbfaf6', '#f6f4ee', '#ffffff'];
        pts.forEach(function (p) {
            const g = groundAt(p.x, p.z);
            stakes.add(new THREE.Vector3(p.x, g - 0.04, p.z), facing(new THREE.Vector3(r() - 0.5, 0, r() - 0.5).normalize(), { x: (r() - 0.5) * 0.06, z: (r() - 0.5) * 0.06 }),
                new THREE.Vector3(1, 1.02, 1), pick(r, WHITE));
        });
        stakes.build(group, { ink: inkMaterial('#3a3a3a'), grow: 0.014, footed: true });
    }

    // A hedge: rounded faceted clumps every 0.8 m, 1.2-1.5 m tall, in three greens (the darker low), a few smaller clumps on top
    function hedge(group, curve, r) {
        const clumpGeo = new THREE.IcosahedronGeometry(0.5, 1);
        clumpGeo.userData = { dims: [0.95, 0.95, 0.95] };
        const clumps = new Pieces(clumpGeo, paintedMaterial('fence_hedge'));
        const GREEN = ['#3f7a3a', '#4b8843', '#367034'], TOP = ['#5a9a4c', '#65a653'];
        along(curve, 0.8).forEach(function (a) {
            const s = 1.25 + r() * 0.3;
            clumps.add(new THREE.Vector3(a.p.x, a.p.y + s * 0.42, a.p.z), facing(a.t, { y: r() * 6 }), new THREE.Vector3(1.3 + r() * 0.2, s, 1.15 + r() * 0.2), pick(r, GREEN));
            if (r() < 0.55) {
                const off = (r() - 0.5) * 0.5;
                clumps.add(new THREE.Vector3(a.p.x + a.t.z * off * 0.4, a.p.y + s * 0.82, a.p.z - a.t.x * off * 0.4), facing(a.t, { y: r() * 6 }),
                    new THREE.Vector3(0.8, 0.55 + r() * 0.2, 0.8), pick(r, TOP));
            }
        });
        clumps.build(group, { ink: inkMaterial('#1d3a1c'), grow: 0.04 });
    }

    // A stone footbridge (as the Swilken Bridge over its burn): a humped single arch, drawn along a line from bank to bank.
    // The body: two faces of coursed stone (a quad a stone, each its own tone of the wall's palette) from below the ground up to the
    // deck, with the arch cut out of them where the ground is low enough, the vault's underside dark; a ring of voussoirs round the arch
    // on both faces, a parapet of stones and a cope along both sides, and a deck of flags. The deck rises in a hump from the banks
    // (up to 1.4 m). No collision yet: the ball flies through it, as it does through a hedge.
    function stoneBridge(group, curve, r) {
        // old weathered stone, paler and warmer than a dyke's, some of it grey-green with lichen
        const T0 = stoneTones(), green = String(root.ACTIVE_BIOME || 'GLOBAL').indexOf('DESERT') !== 0 && root.ACTIVE_BIOME !== 'MOON';
        const T = green ? { stone: ['#cfc6b4', '#c3b9a5', '#d8d0bf', '#b8ae9a', '#c9c3ae', '#b7b4a0'], cope: ['#bdb4a2', '#c8bfad', '#ada592'], core: T0.core, ink: '#3a362f' } : T0;
        const len = Math.max(2, curve.getLength());
        const HW = 1.55, PAR = 0.34, PH = 0.5;                 // half its width, the parapets' thickness and height above the deck
        const ga = groundAt(curve.getPointAt(0).x, curve.getPointAt(0).z), gb = groundAt(curve.getPointAt(1).x, curve.getPointAt(1).z);
        const RISE = Math.min(1.4, 0.12 * len + 0.2);
        const deck = function (u) { return ga + (gb - ga) * u + 0.06 + RISE * Math.sin(Math.PI * u); };
        const frame = function (u) {
            const p = curve.getPointAt(Math.min(1, Math.max(0, u))), t = curve.getTangentAt(Math.min(1, Math.max(0, u)));
            t.y = 0; if (t.lengthSq() < 1e-8) t.set(1, 0, 0); t.normalize();
            return { p: p, t: t, n: new THREE.Vector3(t.z, 0, -t.x) };
        };
        // the arch: from the low ground between the banks, its crown 0.55 m under the deck
        const STEP = 0.4, N = Math.max(6, Math.ceil(len / STEP));
        let low = Infinity, lowU = 0.5;
        // the bed under it (the terrain itself: over water the lie's height is the water's)
        const bedAt = function (x, z) { return typeof root.getTerrainHeight === 'function' && root._arcadePlaneGeo ? root.getTerrainHeight(x, z) : groundAt(x, z); };
        for (let i = 0; i <= N; i++) { const f = frame(i / N), g = Math.min(groundAt(f.p.x, f.p.z), bedAt(f.p.x, f.p.z)); if (g < low) { low = g; lowU = i / N; } }
        const crown = deck(0.5) - 0.55, spring = low - 0.15, archH = crown - spring;
        const half = Math.min(0.32, 0.5 * (archH + 0.6) / len);   // the arch's half span, as a share of the length
        const hasArch = archH > 0.45 && Math.min(ga, gb) - low > 0.3;   // only over a dip (a burn, a ditch)
        const archAt = function (u) {   // the arch's soffit at u, or null outside it
            if (!hasArch) return null;
            const x = (u - 0.5) / half;
            if (Math.abs(x) >= 1) return null;
            return spring + archH * Math.sqrt(1 - x * x);
        };
        void lowU;
        // the faces: quads of about 0.45 m along by 0.3 m up, each a stone
        const pos = [], col = [], c = new THREE.Color();
        const tone = function (dark) { c.set(pick(r, T.stone)); if (dark) c.multiplyScalar(0.4); const k = 0.95 + r() * 0.1; return [c.r * k, c.g * k, c.b * k]; };
        const quad = function (a, b, cc, d, rgb) {   // a b c d counter-clockwise seen from the outside
            [a, b, cc, a, cc, d].forEach(function (v) { pos.push(v.x, v.y, v.z); col.push(rgb[0], rgb[1], rgb[2]); });
        };
        const V = function (f, side, y) { return new THREE.Vector3(f.p.x + f.n.x * side, y, f.p.z + f.n.z * side); };
        const CH = 0.3;
        const NS = Math.max(4, Math.ceil(len / 0.45));
        for (let i = 0; i < NS; i++) {
            const u0 = i / NS, u1 = (i + 1) / NS, f0 = frame(u0), f1 = frame(u1);
            const top0 = deck(u0), top1 = deck(u1);
            const bot0 = archAt(u0) !== null ? archAt(u0) : groundAt(f0.p.x, f0.p.z) - 0.4;
            const bot1 = archAt(u1) !== null ? archAt(u1) : groundAt(f1.p.x, f1.p.z) - 0.4;
            [-1, 1].forEach(function (s) {
                const side = s * HW;
                const rows = Math.max(1, Math.ceil(Math.max(top0 - bot0, top1 - bot1) / CH));
                const stagger = (i % 2) * 0.5;
                for (let k = 0; k < rows; k++) {
                    const ka = Math.min(1, (k + (k ? stagger : 0)) / rows), kb = Math.min(1, (k + 1 + (k + 1 < rows ? stagger : 0)) / rows);
                    const ya0 = bot0 + (top0 - bot0) * ka, yb0 = bot0 + (top0 - bot0) * kb, ya1 = bot1 + (top1 - bot1) * ka, yb1 = bot1 + (top1 - bot1) * kb;
                    const A = V(f0, side, ya0), B = V(f1, side, ya1), C = V(f1, side, yb1), D = V(f0, side, yb0);
                    if (s > 0) quad(A, B, C, D, tone(false)); else quad(B, A, D, C, tone(false));
                }
            });
            // the vault's underside (dark) where the arch is, the ground's hidden part elsewhere
            if (archAt(u0) !== null || archAt(u1) !== null) {
                quad(V(f0, -HW, bot0), V(f0, HW, bot0), V(f1, HW, bot1), V(f1, -HW, bot1), tone(true));
            }
        }
        // the ends: down into the bank
        [0, 1].forEach(function (u) {
            const f = frame(u), top = deck(u), bot = groundAt(f.p.x, f.p.z) - 0.4;
            const a = V(f, -HW, bot), b = V(f, HW, bot), cc = V(f, HW, top), d = V(f, -HW, top);
            if (u === 0) quad(b, a, d, cc, tone(false)); else quad(a, b, cc, d, tone(false));
        });
        const body = new THREE.BufferGeometry();
        body.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        body.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
        body.computeVertexNormals();
        const bm = paintedMaterial('fence_bridge'); bm.vertexColors = true; bm.side = THREE.DoubleSide;
        const bodyMesh = new THREE.Mesh(body, bm);
        bodyMesh.castShadow = true; bodyMesh.receiveShadow = true;
        group.add(bodyMesh);
        // the pieces: voussoirs, parapets, cope and deck
        const stones = new Pieces(stoneGeometry(), paintedMaterial('fence_stone'));
        if (hasArch) {
            const NV = 13;
            [-1, 1].forEach(function (s) {
                for (let k = 0; k <= NV; k++) {
                    const a = Math.PI * k / NV, x = -Math.cos(a), u = 0.5 + x * half;
                    const f = frame(u), y = spring + archH * Math.sin(a);
                    const out = new THREE.Vector3(-Math.cos(a) * half * len, Math.sin(a) * archH, 0).normalize();   // radial, in the face's plane
                    const p = V(f, s * (HW + 0.04), y + out.y * 0.16);
                    p.addScaledVector(f.t, out.x * 0.16);
                    const q = new THREE.Quaternion().setFromUnitVectors(Z, f.n.clone().multiplyScalar(s));
                    q.multiply(new THREE.Quaternion().setFromAxisAngle(Z, -Math.atan2(out.x, out.y)));
                    stones.add(p, q, new THREE.Vector3(0.22 + r() * 0.05, 0.4 / 0.87, 0.16), pick(r, T.cope));
                }
            });
        }
        [-1, 1].forEach(function (s) {
            const off = s * (HW - PAR / 2);
            let d = -r() * 0.3;
            while (d < len) {   // the parapet: one course of long stones, then the cope
                const sl = 0.45 + r() * 0.35, d0 = Math.max(0, d), d1 = Math.min(len, d + sl);
                if (d1 - d0 > 0.1) {
                    const u = ((d0 + d1) / 2) / len, f = frame(u);
                    const slope = Math.atan2(deck(Math.min(1, u + 0.01)) - deck(Math.max(0, u - 0.01)), 0.02 * len);
                    const p = V(f, off, deck(u) + PH * 0.36);
                    const q = facing(f.t, { x: -slope + (r() - 0.5) * 0.05, y: (r() - 0.5) * 0.06, z: (r() - 0.5) * 0.06 });
                    stones.add(p, q, new THREE.Vector3(PAR, PH * 0.74 / 0.87, (d1 - d0) * 1.02), pick(r, T.stone));
                }
                d += sl;
            }
            d = r() * 0.1;
            while (d < len) {
                const sl = 0.3 + r() * 0.25, u = Math.min(1, (d + sl / 2) / len), f = frame(u);
                const slope = Math.atan2(deck(Math.min(1, u + 0.01)) - deck(Math.max(0, u - 0.01)), 0.02 * len);
                const p = V(f, off, deck(u) + PH * 0.86);
                stones.add(p, facing(f.t, { x: -slope + (r() - 0.5) * 0.08, y: (r() - 0.5) * 0.08, z: 0 }), new THREE.Vector3(PAR * 1.12, 0.17 / 0.87, sl * 1.04), pick(r, T.cope));
                d += sl;
            }
        });
        const flags = new Pieces(new THREE.BoxGeometry(1, 1, 1), paintedMaterial('fence_flag'));
        const FLAG = ['#a8a090', '#b4ab99', '#9d9584', '#bbb2a0'];
        for (let d = 0.2; d < len - 0.1; d += 0.55) {
            const u = d / len, f = frame(u);
            const slope = Math.atan2(deck(Math.min(1, u + 0.01)) - deck(Math.max(0, u - 0.01)), 0.02 * len);
            for (let x = -(HW - PAR) + 0.3; x < HW - PAR - 0.1; x += 0.62) {
                const w = Math.min(0.6, HW - PAR - x + 0.3);
                const p = V(f, x + (r() - 0.5) * 0.06, deck(u) - 0.02);
                flags.add(p, facing(f.t, { x: -slope + (r() - 0.5) * 0.04, y: (r() - 0.5) * 0.08, z: (r() - 0.5) * 0.04 }), new THREE.Vector3(w * 0.94, 0.1, 0.5), pick(r, FLAG));
            }
        }
        const ink = inkMaterial(T.ink);
        stones.build(group, { ink: ink, grow: 0.025 });
        flags.build(group, { ink: null });
        group.userData.bridge = { len: len, rise: RISE, arch: hasArch ? archH : 0 };
    }

    // ---- the builder's entry ----
    root.buildFenceMesh = function (pathType, splinePoints, opts) {
        // roads and paths are drawn with the same tool and kept the same way (arcade-roads.js)
        if (root.Roads && root.Roads.isRoad(pathType)) return root.Roads.buildMesh(pathType, splinePoints, opts && opts.width);
        const curve = new THREE.CatmullRomCurve3(splinePoints);
        const len = curve.getLength();
        // the collision's points, as before (arcade.html's spline collision): a fence every 3 m, a wall every 2 m, the rest every 5 m
        const spacing = (pathType === 'WOOD_FENCE' || pathType === 'WHITE_FENCE') ? 3.0 : (pathType === 'STONE_WALL' ? 2.0 : 5.0);
        const count = Math.max(2, Math.floor(len / spacing));
        const pts = curve.getSpacedPoints(count);
        const r = rng(seedOf(pathType, splinePoints));
        const group = new THREE.Group();
        group.userData.paintedFence = pathType;
        if (pathType === 'STONE_WALL') stoneWall(group, curve, r);
        else if (pathType === 'WOOD_FENCE') woodFence(group, curve, r);
        else if (pathType === 'WHITE_FENCE') woodFence(group, curve, r, true);
        else if (pathType === 'STONE_BRIDGE') { stoneBridge(group, curve, r); group.userData.collisionPts = []; return group; }
        else if (pathType === 'OB_STAKES') {
            pts.forEach(function (p) { p.y = groundAt(p.x, p.z); });   // the stakes stand on the points the collision uses
            obStakes(group, pts, r);
        } else if (pathType === 'HEDGE') hedge(group, curve, r);
        group.userData.collisionPts = pts.map(function (p) { return { x: p.x, y: p.y, z: p.z }; });
        return group;
    };

    // the outline switch (Konturer) shows and hides the walls' and fences' outlines too
    function showInk(on) {
        const scene = root._arcadeScene || root.scene;
        if (!scene || !scene.traverse) return;
        scene.traverse(function (o) { if (o.userData && o.userData.fenceInk) o.visible = !!on; });
    }
    function hookInk() {
        if (typeof root.setInk !== 'function' || root.setInk._fences) return false;
        const orig = root.setInk;
        root.setInk = function (on) { const out = orig.apply(this, arguments); showInk(on); return out; };
        root.setInk._fences = true;
        return true;
    }
    if (!hookInk()) {
        // arcade.html defines setInk in its main script: hook it once it is there
        let tries = 0;
        const t = setInterval(function () { if (hookInk() || ++tries > 120) clearInterval(t); }, 500);
    }

    root.PaintedFences = { stoneTones: stoneTones, seedOf: seedOf, rng: rng, showInk: showInk };
})(typeof window !== 'undefined' ? window : globalThis);
