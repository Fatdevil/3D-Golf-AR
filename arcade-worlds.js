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

    // x, y: the plate's middle in the world. ready: it can be built on (the others are drawn round these but not finished yet).
    // sides: what the builder's own tools read of each side (where hole 1 looks); view only, the land is the world's
    const LIST = [
        { id: 'klippkusten', v: 1, icon: '🌊', world: 'grass', sv: 'Klippkusten', en: 'The Cliff Coast',
            subSv: 'Ängar, dyner och höga klippor runt samma hav', subEn: 'Meadows, dunes and high cliffs round the same sea',
            plates: [
                { n: 1, x: -600, y: 300, sv: 'Ängarna', en: 'The Meadows', subSv: 'Mjuka vågor vid stranden', subEn: 'Soft waves by the beach', sea: ['N', 'W'] },
                { n: 2, x: 0, y: 300, sv: 'Dynerna', en: 'The Dunes', subSv: 'Linksdyner och en lång sandstrand', subEn: 'Links dunes and a long beach', sea: ['N'], bare: true, ready: true },
                { n: 3, x: 600, y: 300, sv: 'Klippan', en: 'The Cliff', subSv: '25 m över havet, med klippstoder i vattnet', subEn: '25 m over the sea, with sea stacks below', sea: ['N', 'E'], bare: true, ready: true },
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
            const n = 478 + 34 * f(X / 190, 1.3, 501, 2) + 14 * f(X / 60, 4.1, 502, 2) - 48 * G(X - 10, 170) + 46 * G(X + 560, 150) - 70 * G(X + 790, 90) - 62 * G(X - 470, 48) + 34 * G(X - 640, 90) + c * 16 * f(X / 26, 9.7, 503, 2);
            const e = 775 + 26 * f(Y / 150, 2.2, 511, 2) + 15 * f(Y / 34, 7.9, 512, 2) - 105 * G(Y + 40, 70) + 34 * G(Y - 190, 90) + 92 * G(Y + 320, 105) - 120 * G(Y + 640, 130) + 1500 * ss(-700, -1350, Y);
            const w = -842 + 22 * f(Y / 160, 5.5, 521, 2) + 195 * G(Y + 345, 105) + 46 * G(Y - 330, 90) - 40 * G(Y - 90, 110) + 70 * G(Y + 760, 120) - 1500 * ss(-820, -1500, Y);
            const d = smin(smin(n - Y, e - X, 70), X - w, 50);
            if (d > 90 || d < -240) return d;   // (the small bends of the waterline and the stacks lie nearer than that)
            let st = -99;
            for (let i = 0; i < STACKS.length; i++) { const r = STACKS[i][2] - Math.hypot(X - STACKS[i][0], Y - STACKS[i][1]); if (r > -12) st = Math.max(st, r + 4 * f(X / 9, Y / 9, 533, 2)); }
            return Math.max(st * 0.9, d + (1 - c) * 3 * f(X / 22, Y / 22, 531, 2) + c * 5 * f(X / 15, Y / 15, 532, 3));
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
        // the ground without its shore
        function land(X, Y) {
            const roll = 8.5 * f(X / 170, Y / 170, 561, 2) + 3 * f(X / 62, Y / 62, 562, 3);
            const tip = Math.hypot(X - 850, Y + 320), up = ss(110, 450, X + 45 * f(X / 160, Y / 160, 563, 2));
            let h = mix(9 + roll, 25.5 + 0.95 * roll - 8 * G(tip, 190), up);
            h += 4.6 * ss(-420, -560, X) * ss(60, 160, Y) * Math.sin((Y - 0.35 * X) / 62) * ss(-820, -700, X);   // the long waves of the meadows
            h -= 9 * G(Math.hypot(X - 455, Y - 330), 62) * up;                                                   // a bowl up on the cliff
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
            const c = cliff(X, Y), L = D > -10 ? land(X, Y) : 0;
            const soft = D < 0 ? Math.max(-6, -0.6 + D * 0.09) : -0.55 + 1.9 * ss(0, 26, D) + Math.max(0, L - 1.35) * ss(14, 100, D);
            let h = soft;
            if (c > 0) {
                const step = 0.70 * ss(1.5, 9, D) + 0.30 * ss(9, 20, D);
                h = mix(soft, D < -4 ? Math.max(-6, -3.5 + (D + 4) * 0.06) : D < 1.5 ? -3.5 + 4 * ss(-4, 1.5, D) : 0.5 + (L - 0.5) * step, c);
            }
            if (D > -8) {
                const q = creek(X, Y);
                if (q < 90) h = Math.min(h, q < 0 ? Math.max(-1.7, -0.75 + q * 0.4) : -0.75 + 0.5 * ss(0, 2.5, q) + 0.16 * Math.max(0, q - 1.5) + 0.004 * Math.pow(Math.max(0, q - 20), 2));
            }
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
    // how fine a spot on the open course is for a green (0-1): beside the sea, above all on the edge of a cliff. The blueprint map looks for holes
    // that have one (blueprint.js replan). null: not in a world, or on a plate without a sea
    function scenic() {
        const h = here();
        if (!h || !h.plate.sea.length) return null;
        const W = world(h.world.id, h.world.v), X0 = h.plate.x, Y0 = h.plate.y;
        return function (x, z) { const D = W.shore(X0 + x, Y0 - z); return D < 12 ? 0 : ss(150, 45, D) * (0.75 + 0.25 * W.cliff(X0 + x, Y0 - z)); };
    }
    function nameOf(o, lang) { return o ? (lang === 'en' ? o.en : o.sv) : ''; }
    // the plate to build after this one: the next that is ready, else null
    function next(w, n) { return w.plates.filter(function (p) { return p.ready && p.n > n; })[0] || null; }

    // ---- in the builder: a world's surroundings are not changed ---------------------------------------------------------------------
    function lang() { return root.getGolfLanguage && root.getGolfLanguage() === 'en' ? 'en' : 'sv'; }
    function label(h) { return h.world.icon + ' ' + nameOf(h.world, lang()) + ' · ' + nameOf(h.plate, lang()); }
    function tr(key, fallback) { const v = root.t ? root.t(key) : key; return v && v !== key ? v : fallback; }
    // true (and says why) when the open course lies in a world: whoever would change its surroundings asks first
    function locked(quiet) {
        const h = here();
        if (h && !quiet && typeof root.showBuildToast === 'function') root.showBuildToast('🔒 ' + tr('cw_locked', 'Omgivningen hör till {w} och ändras inte. Hålen lägger du som du vill.').replace('{w}', nameOf(h.world, lang())), '#38bdf8');
        return !!h;
    }
    // the tab Omgivning: a line about the world in place of the choices (the season and the trees in the OB areas stay)
    function syncUI() {
        const doc = root.document, box = doc && doc.getElementById('env-world-lock');
        if (!box) return;
        const h = here();
        doc.getElementById('env-surround-group').classList.toggle('in-world', !!h);
        if (h) box.textContent = '🔒 ' + label(h) + '. ' + tr('cw_locked_env', 'Havet, bergen och skogen runt plattan hör till världen och ändras inte.');
    }

    root.CourseWorlds = { locked: locked, label: label, syncUI: syncUI, SIZE: SIZE, LIST: LIST, C: C, get: get, parse: parse, recipe: recipe, clean: clean, sides: sides, plate: plate, land: land, here: here, scenic: scenic, nameOf: nameOf, next: next, _world: world };
    if (typeof module !== 'undefined' && module.exports) module.exports = root.CourseWorlds;
})(typeof window !== 'undefined' ? window : globalThis);
