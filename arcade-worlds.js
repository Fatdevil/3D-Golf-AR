/**
 * arcade-worlds.js: ready-made worlds for a whole course (window.CourseWorlds).
 *
 * A world is one landscape, 1800 x 1200 m, with room for six plates of 600 x 600 m beside each other: the sea, the cliffs, the hills
 * and the mountains are the same all over it, and each plate lies at its own place in it. The builder places the holes, the greens and the
 * bunkers as they like; the plate's big shapes and everything round it belong to the world and are not changed.
 *
 * One pair of functions gives both the plate's own ground and the ground round it: height(X, Y) and kind(X, Y) over the world's
 * coordinates (X east, Y north, metres, the middle of the world at 0, 0). So a plate's edge is not brought down to 0 as the other
 * plates' are (arcade-plates.js edgeHeight), and nothing can come apart along it.
 *   plate(id, n)   the plate as arcade-plates.js builds one: { height, water, paint, ocean, free } over the plate's own x, y
 *   land(id, n)    the ground round it as arcade-surround-land.js shows one: { height, cls, shore, forest, ... } over the scene's x, z
 * A template id is '<world>-<n>' ('klippkusten-3'). A course saves its plate's ground as any course does, and of the land round it only
 * the recipe on the holes: surroundConfig.land = { kind: 'world', world, plate, v }.
 *
 * v: the version of a world. A PUBLISHED WORLD IS NEVER CHANGED: the land would move under courses that are built on it. A change that
 * moves anything gets a new number and keeps the old functions. tests/test_worlds.js holds a fingerprint of each version.
 *
 * Plain arithmetic, no DOM and no scene: the test runs it in Node.
 */
(function (root) {
    'use strict';
    const SIZE = 600;                    // m a side of a plate
    const SEA = -0.5;                    // the water's level (PlateKit.WATER_Z)
    // the kinds of ground, as arcade-landcover.js numbers them
    const C = { sea: 1, sand: 2, dune: 3, grass: 4, forest: 7, water: 12, rock: 15 };

    // x, y: the plate's middle in the world. ready: it can be built on, and stands as a card among the starter plates
    // (new_course.html). The other four are only the land one sees from these two: whole courses are made from the map of the world instead (2027-01).
    // plans: sets of three holes that look out over the best of the plate, [par, x, z, degrees, seed, type] each in the plate's scene metres (x east,
    // z south). The blueprint map suggests one of them, the next one each time; the builder moves and changes the holes as they like. Found with
    // tools/worlds/plans.js. A set the hole generator no longer has room for is only where the search starts.
    // sides: what the builder's own tools read of each side (where hole 1 looks); view only, the land is the world's
    const LIST = [
        { id: 'klippkusten', v: 1, icon: '🌊', world: 'grass', sv: 'Klippkusten', en: 'The Cliff Coast',
            subSv: 'Ängar, dyner och höga klippor runt samma hav', subEn: 'Meadows, dunes and high cliffs round the same sea',
            plates: [
                { n: 1, x: -600, y: 300, sv: 'Ängarna', en: 'The Meadows', subSv: 'Mjuka vågor vid stranden', subEn: 'Soft waves by the beach', sea: ['N', 'W'] },
                { n: 2, x: 0, y: 300, sv: 'Dynerna', en: 'The Dunes', badge: 'DYNKUST', subSv: 'Höga linksdyner ovanför en lång sandstrand. Havet och bergen runt om följer med plattan.', subEn: 'High links dunes above a long beach. The sea and the mountains round it come with the plate.', sea: ['N'], bare: true, ready: true, plans: [
                    [[4, 262, 56, 225, 165086645, 'ELBOW4'], [3, -133, -75, 221.4, 20219677], [5, 240, 217, 179.2, 788997472]],
                    [[4, 258, 10, 209.7, 995143929], [3, -146, -75, 216.7, 247483039], [5, -250, 143, 347.6, 675587392]],
                    [[4, 162, -32, 199.2, 431103447], [3, 257, -81, 210.1, 629993491, 'SHORT3'], [5, 255, 203, 178.9, 72288080]]] },
                { n: 3, x: 600, y: 300, sv: 'Klippan', en: 'The Cliff', badge: 'KLIPPKUST', subSv: 'Gräsmark 25 m över havet, med branta klippor och klippstoder i vattnet. Havet och bergen runt om följer med plattan.', subEn: 'Grassland 25 m over the sea, with steep cliffs and sea stacks below. The sea and the mountains round it come with the plate.', sea: ['N', 'E'], bare: true, ready: true, plans: [
                    [[4, -206, 87, 290.6, 296141031, 'DRIVE4'], [3, 39, 190, 301.3, 254917409, 'LONG3'], [5, 24, -167, 98, 272661906]],
                    [[4, 134, 183, 185.7, 528385576, 'MIDDLE4'], [3, 70, -53, 264.7, 192776331], [5, 188, 88, 191.9, 631902062, 'ARC5']],
                    [[4, 33, 254, 268.6, 640709002, 'DRIVE4'], [3, -235, -47, 279.5, 588626369, 'SHORT3'], [5, -99, -168, 101.8, 433941317, 'POND5']],
                    [[4, 186, 86, 233.3, 676296859, 'DRIVE4'], [3, -54, 255, 352.8, 937138730], [5, 92, 189, 214.8, 243122226, 'S5']],
                    [[4, 53, 255, 261.4, 483206687], [3, 178, 63, 248.8, 613523937, 'LONG3'], [5, -40, 257, 238.2, 398318776]]] },
                { n: 4, x: 600, y: -300, sv: 'Fyrudden', en: 'Lighthouse Point', subSv: 'Udden med fyren', subEn: 'The point with the lighthouse', sea: ['E'] },
                { n: 5, x: 0, y: -300, sv: 'Ådalen', en: 'The Valley', subSv: 'Å, sjö och skog', subEn: 'A stream, a lake and woods', sea: [] },
                { n: 6, x: -600, y: -300, sv: 'Viken', en: 'The Bay', subSv: 'Åmynningen och bukten', subEn: 'The river mouth and the bay', sea: ['W'] }
            ] }
    ];

    function clamp(t) { return t < 0 ? 0 : (t > 1 ? 1 : t); }
    function ss(a, b, x) { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); }
    function mix(a, b, t) { return a + (b - a) * t; }
    function G(x, w) { return Math.exp(-(x / w) * (x / w)); }
    function smin(a, b, k) { const h = clamp(0.5 + 0.5 * (b - a) / k); return mix(b, a, h) - k * h * (1 - h); }

    // ---- the parts worlds are built of ------------------------------------------------------------------------------------------------
    // A shape gives metres: over 0 outside it, under 0 in it. D is metres inland of the waterline.
    // an inlet of the sea from a (out at sea) to b (its head), as wide as ra and rb say
    function inlet(X, Y, ax, ay, bx, by, ra, rb) {
        const t = clamp(((X - ax) * (bx - ax) + (Y - ay) * (by - ay)) / ((bx - ax) * (bx - ax) + (by - ay) * (by - ay)));
        return Math.hypot(X - ax - t * (bx - ax), Y - ay - t * (by - ay)) - mix(ra, rb, t);
    }
    // sea stacks [x, y, radius]: metres in from the edge of the nearest, -99 far from all of them
    function stacks(list, X, Y, f) {
        let st = -99;
        for (let i = 0; i < list.length; i++) { const r = list[i][2] - Math.hypot(X - list[i][0], Y - list[i][1]); if (r > -12) st = Math.max(st, r + 4 * f(X / 9, Y / 9, 533, 2)); }
        return st;
    }
    // the ground L where it meets the sea: over a beach, or as a cliff in two steps with stones at its foot
    function beach(D, L) { return D < 0 ? Math.max(-6, -0.6 + D * 0.09) : -0.55 + 1.9 * ss(0, 26, D) + Math.max(0, L - 1.35) * ss(14, 100, D); }
    function seaCliff(D, L) { return D < -4 ? Math.max(-6, -3.5 + (D + 4) * 0.06) : D < 1.5 ? -3.5 + 4 * ss(-4, 1.5, D) : 0.5 + (L - 0.5) * (0.70 * ss(1.5, 9, D) + 0.30 * ss(9, 20, D)); }
    // the bed and the banks of still or running water, q metres from its edge: never above the ground that is there
    function banks(h, q) {
        return q < 90 ? Math.min(h, q < 0 ? Math.max(-1.7, -0.75 + q * 0.4) : -0.75 + 0.5 * ss(0, 2.5, q) + 0.16 * Math.max(0, q - 1.5) + 0.004 * Math.pow(Math.max(0, q - 20), 2)) : h;
    }

    // ---- what a player sees ------------------------------------------------------------------------------------------------------------
    // How much of the picture from a tee is sea and how much is cliff (degrees of height, the mean over 60 degrees of width), from the eye
    // 3 m over the ground. h(x, z): the ground in the scene, the sea under 0. On top of a cliff nobody sees the cliff: it takes a bay with
    // another wall across it, and ground that falls towards the sea. The blueprint map and the test of every plate use this.
    function look(h, x, z, heading) {
        const eye = Math.max(0, h(x, z)) + 3;
        let sea = 0, cliff = 0;
        for (let a = -5; a <= 5; a++) {
            const c = Math.cos(heading + a * Math.PI / 30), s = Math.sin(heading + a * Math.PI / 30);
            let top = -1.2;
            for (let d = 8; d < 1300; d += Math.max(4, d * 0.025)) {
                const X = x + c * d, Z = z + s * d, y = h(X, Z), up = Math.atan2(y - eye, d);
                if (up <= top) continue;
                if (y < 0) sea += up - top;
                else if (y > 1.5 && Math.hypot(h(X + 4, Z) - h(X - 4, Z), h(X, Z + 4) - h(X, Z - 4)) > 8) cliff += up - top;
                top = up;
            }
        }
        const deg = 180 / Math.PI / 11;
        sea *= deg; cliff *= deg;
        return { sea: sea, cliff: cliff, fine: clamp(0.6 * clamp(sea / 3) + 0.7 * clamp(cliff / 1.2)) };
    }

    // ---- KLIPPKUSTEN, version 1 --------------------------------------------------------------------------------------------------------
    function klippkusten1(N) {
        const f = N.fbm, rg = N.ridged;
        const STACKS = [[505, 512, 15], [556, 540, 9], [845, 262, 12], [858, 95, 16], [880, 60, 8]];   // sea stacks: x, y, radius
        const LIGHT = [838, -322];
        // how much the shore is a cliff: the east coast and the north of it; elsewhere a beach
        const cliff = function (X, Y) { return ss(215, 400, X) * ss(-600, -470, Y); };
        // metres inland of the waterline; the sea is under 0
        function shore(X, Y) {
            const c = ss(215, 400, X);
            const n = 478 + 34 * f(X / 190, 1.3, 501, 2) + 14 * f(X / 60, 4.1, 502, 2) - 48 * G(X - 10, 170) + 46 * G(X + 560, 150) - 70 * G(X + 790, 90) + 34 * G(X - 640, 90) + c * 16 * f(X / 26, 9.7, 503, 2);
            const e = 775 + 26 * f(Y / 150, 2.2, 511, 2) + 15 * f(Y / 34, 7.9, 512, 2) - 105 * G(Y + 40, 70) + 34 * G(Y - 190, 90) + 92 * G(Y + 320, 105) - 120 * G(Y + 640, 130) + 1500 * ss(-700, -1350, Y);
            const w = -842 + 22 * f(Y / 160, 5.5, 521, 2) + 195 * G(Y + 345, 105) + 46 * G(Y - 330, 90) - 40 * G(Y - 90, 110) + 70 * G(Y + 760, 120) - 1500 * ss(-820, -1500, Y);
            let d = smin(smin(n - Y, e - X, 70), X - w, 50);
            // two bays cut into the cliff: a point with the sea on three sides, and walls to look at
            const bay = smin(inlet(X, Y, 590, 640, 540, 350, 62, 24), inlet(X, Y, 980, 120, 690, 172, 62, 22), 70);
            if (bay < d + 18) d = smin(d, bay < 160 ? bay + 13 * f(X / 55, Y / 55, 504, 2) * ss(160, 90, bay) : bay, 18);
            if (d > 90 || d < -240) return d;   // (the small bends of the waterline and the stacks lie nearer than that)
            return Math.max(stacks(STACKS, X, Y, f) * 0.9, d + (1 - c) * 3 * f(X / 22, Y / 22, 531, 2) + c * 5 * f(X / 15, Y / 15, 532, 3));
        }
        // the valley, the stream in it, its lake and the pond of the meadows
        const vy = function (X) { return -335 + 46 * Math.sin(X / 165 + 0.6); }, vMask = function (X) { return ss(400, 210, X); };
        const cy = function (X) { return vy(X) + 24 * Math.sin(X / 52) + 10 * f(X / 60, 3, 541, 2); }, cw = function (X) { return mix(8.5, 4, ss(-640, 180, X)); };
        function creek(X, Y) {   // m from the water's edge; under 0 in it
            const lake = Math.min(Math.hypot((X - 205) / 1.35, Y + 292) - 34, Math.hypot((X + 505) / 1.2, Y - 130) - 24);
            let d = lake < 60 ? lake - 9 * f(X / 40, Y / 40, 551, 2) : lake;
            if (X < 215 && X > -760 && Y < -180 && Y > -480) d = Math.min(d, Math.abs(Y - cy(X)) - cw(X));
            return d;
        }
        const dune = function (X, Y) { return ss(-420, -250, X) * ss(330, 190, X) * ss(-10, 150, Y); };
        // the ground without its shore. On the cliff it falls towards the sea, so the sea is seen from all of it
        function land(X, Y, D) {
            const roll = 8.5 * f(X / 170, Y / 170, 561, 2) + 3 * f(X / 62, Y / 62, 562, 3);
            const tip = Math.hypot(X - 850, Y + 320), up = ss(110, 450, X + 45 * f(X / 160, Y / 160, 563, 2));
            let h = mix(9 + roll, 18 + 13 * ss(12, 190, D) + 0.6 * roll - 3 * G(tip, 190), up);
            h += 4.6 * ss(-420, -560, X) * ss(60, 160, Y) * Math.sin((Y - 0.35 * X) / 62) * ss(-820, -700, X);   // the long waves of the meadows
            const d = dune(X, Y);
            if (d > 0) h += d * (12 * (rg(X / 210, Y / 78, 571, 3) - 0.42) - 1.5);
            h += 5 * G(Y - 20, 95) * ss(-650, -350, X) * ss(330, 120, X);                                        // the ridge between the dunes and the valley
            h += 34 * ss(-500, -800, Y) * ss(760, 420, X) + 45 * ss(-800, -1250, Y);                             // the wooded hills in the south
            const v = Math.abs(Y - vy(X)), open = vMask(X);
            if (open > 0 && v < 225) h = mix(h, Math.min(h, 2.0 + 2.2 * ss(-500, 260, X) + 0.7 * f(X / 60, Y / 60, 581, 2)), open * ss(225, 70, v));
            return h;
        }
        function height(X, Y, D) {
            if (D === undefined) D = shore(X, Y);
            const c = cliff(X, Y), L = D > -10 ? land(X, Y, D) : 0;
            let h = c < 1 ? beach(D, L) : 0;
            if (c > 0) h = mix(h, seaCliff(D, L), c);
            if (D > -8) h = banks(h, creek(X, Y));
            if (Y < -1050) h += 330 * ss(-1050, -2000, Y) * rg(X / 900, Y / 700, 591, 4);                        // the mountains
            return h;
        }
        // 0-1: how thick the wood is
        function forest(X, Y, D) {
            if ((D === undefined ? shore(X, Y) : D) < 45 || creek(X, Y) < 12) return 0;
            const south = ss(-440, -560, Y) * ss(640, 480, X), side = vMask(X) * G(Math.abs(Y - vy(X)) - 190, 55) * ss(-560, -420, X) * 0.8;
            const wood = Math.max(G(Math.hypot(X + 700, Y - 215), 70), G(Math.hypot((X + 440) / 1.6, Y - 235), 45), G(Math.hypot(X + 560, (Y - 380) / 0.6), 55)) * 1.05;
            const most = Math.max(south * 1.25, side, wood);
            return most < 0.02 ? 0 : clamp((most + 0.55 * f(X / 85, Y / 85, 601, 3)) * 1.4 - 0.45);
        }
        // sea, water, rock (the cliffs), scree (the stones at their feet), sand, fescue or rough
        function kind(X, Y, D, h) {
            if (D === undefined) D = shore(X, Y);
            if (h === undefined) h = height(X, Y, D);
            if (h < SEA) return D < 3 ? 'sea' : 'water';
            const c = cliff(X, Y);
            if (c > 0.3 && h < 3.5 && D < 12) return 'scree';
            if (c > 0.2 && D < 34 && Math.hypot(height(X + 2, Y) - height(X - 2, Y), height(X, Y + 2) - height(X, Y - 2)) > 2.48) return 'rock';
            if (c < 0.5 && D < 33 && D < 24 + 9 * f(X / 50, Y / 50, 611, 2)) return 'sand';
            const d = dune(X, Y);
            if (d > 0.5 && f(X / 34, Y / 20, 612, 3) > 0.42) return 'sand';
            if (d > 0.35 + 0.3 * f(X / 60, Y / 60, 613, 2) || f(X / 90, Y / 90, 614, 2) > 0.42 - 0.55 * ss(380, 720, X)) return 'fescue';
            return 'rough';
        }
        // where the tall dune grass stands: on the crests of the dunes
        function tall(X, Y) { const d = dune(X, Y); return d > 0.4 && shore(X, Y) > 34 ? d * ss(0.34, 0.7, rg(X / 210, Y / 78, 571, 3)) : 0; }
        function shrub(X, Y) { return dune(X, Y) > 0.4 && shore(X, Y) > 60 ? 0.9 * ss(0.1, 0.42, f(X / 58, Y / 58, 621, 2)) : 0; }
        return { height: height, shore: shore, kind: kind, forest: forest, tall: tall, shrub: shrub, cliff: cliff, light: LIGHT };
    }

    const MAKE = { 'klippkusten@1': klippkusten1 }, made = {};
    function kit() { return root.PlateKit && root.PlateKit._noise; }
    function get(id) { return LIST.filter(function (w) { return w.id === id; })[0] || null; }
    function world(id, v) {
        const k = id + '@' + v;
        if (!made[k]) { if (!MAKE[k] || !kit()) return null; made[k] = MAKE[k](kit()); }
        return made[k];
    }
    // a template id ('klippkusten-3') to { world, plate }, null for any other
    function parse(template) {
        const m = /^([a-z]+)-([1-6])$/.exec(String(template || '')), w = m && get(m[1]);
        return w ? { world: w, plate: w.plates[+m[2] - 1] } : null;
    }
    // what a course saves of the land round it, checked (it is read back on every device that plays it)
    function clean(l) {
        if (!l || typeof l !== 'object' || l.kind !== 'world') return null;
        const w = typeof l.world === 'string' ? get(l.world) : null, n = Math.round(+l.plate), v = Math.round(+l.v || 1);
        return w && w.plates[n - 1] && MAKE[w.id + '@' + v] ? { kind: 'world', world: w.id, plate: n, v: v } : null;
    }
    function recipe(template) { const p = parse(template); return p ? { kind: 'world', world: p.world.id, plate: p.plate.n, v: p.world.v } : null; }
    // the four sides as palette keys, for the parts of the builder that ask what lies there (which way hole 1 looks)
    function sides(p) { const o = {}; ['N', 'E', 'S', 'W'].forEach(function (k) { o[k] = p.sea.indexOf(k) >= 0 ? 'oceanColor' : 'roughColor'; }); return o; }

    const PAINT = { sea: 'waterColor', water: 'waterColor', sand: 'bunkerColor', scree: 'wasteColor', fescue: 'linksColor' };   // rough: the plate's own start; rock: the ground's shader paints it
    function plate(template) {
        const p = parse(template), W = p && p.plate.ready ? world(p.world.id, p.world.v) : null;
        if (!W) return null;
        const X0 = p.plate.x, Y0 = p.plate.y;
        return {
            fine: true,      // its paint is drawn with smooth edges (PlateKit.apply)
            free: true,      // its edge stays at the world's own height
            ocean: p.plate.sea.length > 0,
            height: function (x, y) { return W.height(X0 + x, Y0 + y); },
            water: function (x, y) { return W.height(X0 + x, Y0 + y) < SEA; },
            paint: function (x, y) { return PAINT[W.kind(X0 + x, Y0 + y)] || null; }
        };
    }
    // the ground round the plate, in the scene (z south). Under the sea it lies at seaY, as the other lands made here do
    function land(l) {
        const r = clean(l), W = r && world(r.world, r.v);
        if (!W) return null;
        const p = get(r.world).plates[r.plate - 1], X0 = p.x, Y0 = p.y, drop = 0.3, seaY = -drop - 0.3;
        const CLS = { sea: C.sea, water: C.water, rock: C.rock, scree: C.rock, sand: C.sand, fescue: C.dune, rough: C.grass };
        const shore = function (x, z) { return W.shore(X0 + x, Y0 - z); };
        return {
            kind: 'world', world: r.world, plate: r.plate, seed: 1, sea: true, drop: drop, seaY: seaY, snow: true,
            shore: shore,
            height: function (x, z, s) { return Math.max(seaY, W.height(X0 + x, Y0 - z, s)); },
            cls: function (x, z, s) {
                if (s === undefined) s = shore(x, z);
                const k = W.kind(X0 + x, Y0 - z, s);
                return (k === 'rough' || k === 'fescue') && W.forest(X0 + x, Y0 - z, s) > 0.35 ? C.forest : CLS[k];
            },
            forest: function (x, z) { return W.forest(X0 + x, Y0 - z); },
            shrub: function (x, z) { return W.shrub(X0 + x, Y0 - z); },
            tall: function (x, z) { return W.tall(X0 + x, Y0 - z); },
            light: { x: W.light[0] - X0, z: Y0 - W.light[1], side: 'E' }
        };
    }
    // the world the open course lies in, null for a course with other surroundings: { world, plate } of LIST
    function here() {
        const r = clean((root.surroundConfig || {}).land);
        if (!r || (root.LandCover && root.LandCover.real && root.LandCover.real())) return null;
        const w = get(r.world);
        return { world: w, plate: w.plates[r.plate - 1] };
    }
    // how fine a hole is on the open course (0-185), for the blueprint map, which looks for the finest ones (blueprint.js replan): what is seen from
    // its tee, a green by the sea, a shot over water. tee, aim, green: { x, z }; carry: metres over water. null: not in a world
    function scenic() {
        const h = here();
        if (!h) return null;
        const W = world(h.world.id, h.world.v), X0 = h.plate.x, Y0 = h.plate.y, sea = h.plate.sea.length > 0, ground = root.getTerrainHeight;
        const fine = function (tee, aim, green, carry) {
            const D = sea ? W.shore(X0 + green.x, Y0 - green.z) : 999;
            // the mean from the tee and from the ground round it: a view that is gone four steps away is none
            const a = Math.atan2(aim.z - tee.z, aim.x - tee.x), c = Math.cos(a), n = Math.sin(a);
            let v = 0;
            [[0, 0], [14, 0], [-6, 0], [4, 7], [4, -7]].forEach(function (q) { v += 20 * look(ground, tee.x + q[0] * c - q[1] * n, tee.z + q[0] * n + q[1] * c, a).fine; });
            return v + (D < 12 ? 0 : 35 * ss(150, 45, D)) + 50 * ss(15, 40, carry || 0);
        };
        // a spot for a tee and the way to play from it, drawn at random until one has a fine view (null: this draw had none)
        fine.tee = function (limit) {
            const x = (Math.random() * 2 - 1) * limit, z = (Math.random() * 2 - 1) * limit, a = Math.random() * 2 * Math.PI;
            if (Math.abs(x + 120 * Math.cos(a)) > limit || Math.abs(z + 120 * Math.sin(a)) > limit || ground(x, z) < 1.5) return null;
            if (Math.hypot(ground(x + 8, z) - ground(x - 8, z), ground(x, z + 8) - ground(x, z - 8)) > 3) return null;
            const at = function (d) { return ground(x + d * Math.cos(a), z + d * Math.sin(a)); };
            const over = at(0) > 1.5 && at(75) < 0 && at(125) > 1.5 && at(150) > 1.5;   // a short hole over an inlet
            return over || look(ground, x, z, a).fine > 0.5 ? { x: x, z: z, heading: a, over: over } : null;
        };
        fine.plans = h.plate.plans || [];
        return fine;
    }
    // THE REVIEW every plate passes before it is ready (tests/test_worlds.js, tools/worlds/review.js): what is seen on holes laid at random over it, and
    // the finest tees that lie apart from each other. { dry, flat: share of the plate, seen: share of the holes with a fine view, best: [{ x, z, heading, fine, sea, cliff }] }
    function review(template, count) {
        const p = parse(template), W = p && world(p.world.id, p.world.v);
        if (!W) return null;
        const G = 4, R = 900, M = 2 * R / G + 1, H = new Float32Array(M * M).fill(NaN), K = SIZE / 2 - 30;
        const h = function (x, z) {
            const i = Math.round((x + R) / G), j = Math.round((z + R) / G);
            if (i < 0 || j < 0 || i >= M || j >= M) return Math.min(-0.6, 0);
            const k = j * M + i;
            if (H[k] !== H[k]) H[k] = W.height(p.plate.x - R + i * G, p.plate.y + R - j * G);
            return H[k];
        };
        let seed = 7, dry = 0, flat = 0, all = 0, seen = 0;
        const rnd = function (a, b) { seed = (seed * 16807) % 2147483647; return a + (b - a) * seed / 2147483647; };
        for (let z = -K; z <= K; z += 10) for (let x = -K; x <= K; x += 10) {
            all++;
            if (h(x, z) > 0.5) { dry++; if (Math.hypot(h(x + 8, z) - h(x - 8, z), h(x, z + 8) - h(x, z - 8)) / 16 < 0.15) flat++; }
        }
        const list = [];
        for (let t = 0; t < 40 * count && list.length < count; t++) {
            const x = rnd(-K, K), z = rnd(-K, K), a = rnd(0, 2 * Math.PI), L = rnd(110, 430), gx = x + Math.cos(a) * L, gz = z + Math.sin(a) * L;
            if (Math.max(Math.abs(gx), Math.abs(gz)) > K || h(x, z) < 1.5 || h(gx, gz) < 1.5) continue;
            const v = look(h, x, z, a);
            if (v.fine > 0.5) seen++;
            list.push({ x: Math.round(x), z: Math.round(z), heading: a, fine: v.fine, sea: v.sea, cliff: v.cliff });
        }
        const best = [];
        list.slice().sort(function (a, b) { return b.fine - a.fine; }).forEach(function (o) { if (best.length < 3 && best.every(function (b) { return Math.hypot(b.x - o.x, b.z - o.z) > 90; })) best.push(o); });
        return { dry: dry / all, flat: flat / all, seen: seen / list.length, best: best };
    }
    function nameOf(o, lang) { return o ? (lang === 'en' ? o.en : o.sv) : ''; }
    // the plate to build after this one: the next that is ready, else null
    function next(w, n) { return w.plates.filter(function (p) { return p.ready && p.n > n; })[0] || null; }

    // ---- in the builder: a world's surroundings are not changed ---------------------------------------------------------------------
    function lang() { return root.getGolfLanguage && root.getGolfLanguage() === 'en' ? 'en' : 'sv'; }
    function label(h) { return h.world.icon + ' ' + nameOf(h.plate, lang()); }
    function tr(key, fallback) { const v = root.t ? root.t(key) : key; return v && v !== key ? v : fallback; }
    // true (and says why) when the open course lies in a world: whoever would change its surroundings asks first
    function locked(quiet) {
        const h = here();
        if (h && !quiet && typeof root.showBuildToast === 'function') root.showBuildToast('🔒 ' + tr('cw_locked', 'Omgivningen hör till {w} och ändras inte. Hålen lägger du som du vill.').replace('{w}', nameOf(h.plate, lang())), '#38bdf8');
        return !!h;
    }
    // the tab Omgivning: a line about the world in place of the choices (the season and the trees in the OB areas stay)
    function syncUI() {
        const doc = root.document, box = doc && doc.getElementById('env-world-lock');
        if (!box) return;
        const h = here();
        doc.getElementById('env-surround-group').classList.toggle('in-world', !!h);
        if (h) box.textContent = '🔒 ' + label(h) + '. ' + tr('cw_locked_env', 'Havet, bergen och skogen hör till plattan och ändras inte.');
    }

    root.CourseWorlds = { look: look, review: review, locked: locked, label: label, syncUI: syncUI, SIZE: SIZE, LIST: LIST, C: C, get: get, parse: parse, recipe: recipe, clean: clean, sides: sides, plate: plate, land: land, here: here, scenic: scenic, nameOf: nameOf, next: next, _world: world };
    if (typeof module !== 'undefined' && module.exports) module.exports = root.CourseWorlds;
})(typeof window !== 'undefined' ? window : globalThis);
