// ================================================================
//  KLOSSKROSSEN / BRICK SMASH (window.BrickCore) — the rules of a building of bricks that a golf ball knocks down, no page needed.
//
//  A building is a list of bricks on a grid, never a model: { x, y, z, w, d, h, shape, color }. x, z, w and d are counted in studs (STUD
//  metres), y and h in layers (LAYER metres); x is along the building's front, z goes into it from the front, y up from the ground. So a
//  building made by a player later on is the same kind of list. The figures so far: house(), tree() and car(),
//  and street(), which is all three in one list.
//
//  What a ball does to it: a shot's whole flight is worked out before the ball moves (physics.js), so the flight asks here at every step
//  whether the ball ran into a brick still standing (flight().step). A hit knocks loose the bricks round it (blast: how far and how fast
//  follows the ball's speed, exaggerated: this is a party game) and slows the ball down or throws it back. What no longer holds falls
//  (falling): bricks with no way down to the ground through other bricks, and everything above a layer that has too little left to stand on
//  or that stands outside what holds it up. How the loose bricks then fly, tumble and pile up is brick-sim.js.
//
//  Local coordinates in metres: the origin on the ground in the middle of the building, x to the right along the front seen from outside
//  the back wall, y up, z into the building. Tested in tests/test_brick_game.js.
// ================================================================
(function (root) {
    'use strict';

    const STUD = 0.4, LAYER = 0.48;
    const BALL_R = 0.12;      // the ball is given a little size: a graze counts as a hit
    // A diamond is a brick with gem: 1. It is hard, and so are the bricks that carry it (hard: 1): the ball bounces off them and nothing knocks them out,
    // they come down only when the building under them does
    const GEM_WEIGHT = 8;     // a diamond weighs as much as a 2 x 4 brick, whatever its size: it never brings down what it stands on
    const LOAD_MARGIN = 1.35;  // a layer gives way when each stud left in it has to carry this many times what the hardest loaded one did from the start

    const COLORS = { base: '#7d8794', wall: '#f6dfae', wall2: '#f1d293', roof: '#d8432b', roof2: '#c53a26', ridge: '#a92f20', glass: '#8fd3f4', door: '#1c7c8c', chimney: '#8a4a35',
        trunk: '#8b5a34', trunk2: '#7a4d2b', leaf: ['#4caf3f', '#3f9c38', '#5fbf49', '#378f35'], apple: '#e03127',
        gem: '#38e8ff', taxi: '#ffc400', taxi2: '#eab000', gold: '#ffc83d', gold2: '#f0ab1f', stone: '#9aa3af', stone2: '#878f9c',
        paint: '#2f7de1', paint2: '#2870cd', tyre: '#2a2e35', under: '#4b5563', chrome: '#c9d1db', lamp: '#ffe27a', tail: '#e5383b' };

    // a diamond's corners in a box of this half size: eight round its girdle, eight round its flat top, and the tip it stands on
    function gemPoints(hx, hy, hz) {
        const ring = function (y, r) { return [0, 1, 2, 3, 4, 5, 6, 7].map(function (j) { const a = (j + 0.5) / 8 * Math.PI * 2; return [Math.cos(a) * hx * r, y * hy, Math.sin(a) * hz * r]; }); };
        return ring(0.35, 1).concat(ring(1, 0.6), [[0, -hy, 0]]);
    }

    // the cuts of a wall from a to b (studs): bricks of four, their joints at phase (mod 4), so that two layers never share a joint
    function cuts(a, b, phase) {
        const out = [];
        let s = a;
        while (s < b) {
            let e = s + 1;
            while (e < b && ((e - phase) % 4 + 4) % 4 !== 0) e++;
            out.push([s, e]);
            s = e;
        }
        return out;
    }

    // The house: 24 x 16 studs (9.6 x 6.4 m), nine layers of wall with a door and windows, a roof of sloped bricks and a chimney
    function house() {
        const W = 24, D = 16, WALL = 9, bricks = [];
        const add = function (x, y, z, w, d, color, shape, h) { bricks.push({ x: x, y: y, z: z, w: w, d: d, h: h || 1, shape: shape || 'brick', color: color }); };
        const win = function (a, b) { return { a: a, b: b, y0: 2, y1: 6 }; };
        const front = [win(4, 8), win(16, 20), { a: 10, b: 14, y0: 0, y1: 5 }], back = [win(4, 8), win(10, 14), win(16, 20)], side = [win(6, 10)];
        // one wall's bricks in layer y between a and b, cut round its openings
        const wall = function (holes, y, a, b, phase, put) {
            let parts = [[a, b]];
            holes.forEach(function (o) {
                if (y < o.y0 || y >= o.y1) return;
                parts = parts.reduce(function (acc, p) {
                    if (o.b <= p[0] || o.a >= p[1]) return acc.concat([p]);
                    return acc.concat([[p[0], o.a], [o.b, p[1]]].filter(function (q) { return q[1] > q[0]; }));
                }, []);
            });
            parts.forEach(function (p) { cuts(p[0], p[1], phase).forEach(function (c) { put(c[0], c[1] - c[0]); }); });
        };
        for (let y = 0; y < WALL; y++) {
            const even = y % 2 === 0, color = y === 0 ? COLORS.base : (y % 3 === 0 ? COLORS.wall2 : COLORS.wall);
            // the corners belong to the front and the back in every other layer, to the sides in the others: the walls lock into each other
            [[front, 0], [back, D - 2]].forEach(function (q) { wall(q[0], y, even ? 0 : 2, even ? W : W - 2, even ? 2 : 0, function (x, w) { add(x, y, q[1], w, 2, color); }); });
            [0, W - 2].forEach(function (x) { wall(side, y, even ? 2 : 0, even ? D - 2 : D, even ? 0 : 2, function (z, d) { add(x, y, z, 2, d, color); }); });
        }
        [4, 16].forEach(function (x) { add(x, 2, 0, 4, 1, COLORS.glass, 'pane', 4); });
        add(10, 0, 0, 4, 1, COLORS.door, 'pane', 5);
        [4, 10, 16].forEach(function (x) { add(x, 2, D - 1, 4, 1, COLORS.glass, 'pane', 4); });
        add(0, 2, 6, 1, 4, COLORS.glass, 'pane', 4); add(W - 1, 2, 6, 1, 4, COLORS.glass, 'pane', 4);
        // the roof: each row of slopes stands on the flat half of the row below, from both sides up to the ridge; the gables fill the ends
        for (let k = 0; k < 4; k++) {
            const y = WALL + k;
            cuts(-2, W + 2, k % 2 ? 0 : 2).forEach(function (c, i) {
                const col = i % 2 ? COLORS.roof2 : COLORS.roof;
                add(c[0], y, -2 + 2 * k, c[1] - c[0], 4, col, 'slopeF'); add(c[0], y, D - 2 - 2 * k, c[1] - c[0], 4, col, 'slopeB');
            });
            [0, W - 2].forEach(function (x) { if (k < 3) cuts(2 + 2 * k, D - 2 - 2 * k, k % 2 ? 0 : 2).forEach(function (c) { add(x, y, c[0], 2, c[1] - c[0], COLORS.wall); }); });
        }
        cuts(-2, W + 2, 2).forEach(function (c) { if (c[0] !== 14) add(c[0], WALL + 4, 6, c[1] - c[0], 4, COLORS.ridge, 'ridge'); });
        for (let k = 0; k < 4; k++) [0, 1].forEach(function (i) { if (k % 2) add(14 + 2 * i, WALL + 4 + k, 6, 2, 4, COLORS.chimney); else add(14, WALL + 4 + k, 6 + 2 * i, 4, 2, COLORS.chimney); });
        return { id: 'house', w: W, d: D, bricks: bricks };
    }

    // The apple tree: a trunk of two bricks in each layer, crossed, and a solid round crown of leaves with apples round its outside. All of the
    // crown rests on the trunk, so a hit there brings the whole tree down
    function tree() {
        const N = 10, TRUNK = 9, CROWN = [2.2, 3.5, 4.3, 4.7, 4.7, 4.5, 4.1, 3.5, 2.7, 1.7], bricks = [], C2 = N / 2;   // N: cells of 2 x 2 studs, CROWN: each layer's radius in cells
        const add = function (x, y, z, w, d, color) { bricks.push({ x: x, y: y, z: z, w: w, d: d, h: 1, shape: 'brick', color: color }); };
        for (let y = 0; y < TRUNK; y++) [0, 1].forEach(function (k) {
            const c = (y + k) % 3 ? COLORS.trunk : COLORS.trunk2, a = N - 2;
            if (y % 2) add(a + 2 * k, y, a, 2, 4, c); else add(a, y, a + 2 * k, 4, 2, c);
        });
        CROWN.forEach(function (r, n) {
            const y = TRUNK + n, along = n % 2 === 0;       // the rows go across in one layer and inwards in the next, and the joints move over every other layer: the crown locks together
            const inside = function (i, k) { return Math.hypot(i + 0.5 - C2, k + 0.5 - C2) <= r; };
            for (let row = 0; row < N; row++) {
                let a = -1, b = -1;
                for (let i = 0; i < N; i++) if (inside(i, row)) { if (a < 0) a = i; b = i + 1; }
                if (a < 0) continue;
                (b - a === 2 ? [[2 * a, 2 * b]] : cuts(2 * a, 2 * b, (row + (n >> 1)) % 2 ? 0 : 2)).forEach(function (c, m) {
                    const edge = c[0] === 2 * a || c[1] === 2 * b, apple = edge && c[1] - c[0] === 2 && (n * 3 + row * 5 + m) % 4 === 0;
                    const color = apple ? COLORS.apple : COLORS.leaf[(n * 5 + row * 3 + m * 7) % 4];
                    if (along) add(c[0], y, 2 * row, c[1] - c[0], 2, color); else add(2 * row, y, c[0], 2, c[1] - c[0], color);
                });
            }
        });
        // tougher than a house: margin (instead of LOAD_MARGIN), lean (studs its crown may hang outside the trunk), brake (m/s the ball loses in the
        // leaves; it is caught in them instead of digging its way down to the trunk). topples: all that falls tips over, away from the hit (radians/s).
        // look: where the game's camera looks, share of the height (0.33)
        return { id: 'tree', w: 2 * N, d: 2 * N, topples: 1, lean: 2.5, margin: 3, brake: 10, look: 0.56, bricks: bricks };
    }
    // The car: 14 x 6 studs (5.6 x 2.4 m), seen from its side. It stands on its four wheels, which are round and roll away. Light: its bricks fly
    // further than others (kick), and it stays up on three wheels (margin, lean)
    function car() {
        const bricks = [], C1 = COLORS;
        const add = function (x, y, z, w, d, color, shape, h) { bricks.push({ x: x, y: y, z: z, w: w, d: d, h: h || 1, shape: shape || 'brick', color: color }); };
        [2, 9].forEach(function (x) { [0, 5].forEach(function (z) { add(x, 0, z, 3, 1, C1.tyre, 'wheel', 2); }); });
        // under the body, hanging in it: the floor, the sills and the bumpers
        [1, 3].forEach(function (z, k) { cuts(1, 13, k ? 1 : 3).forEach(function (c) { add(c[0], 1, z, c[1] - c[0], 2, C1.under); }); });
        [0, 5].forEach(function (z) { add(5, 1, z, 4, 1, C1.under); });
        [0, 13].forEach(function (x) { add(x, 1, 0, 1, 6, C1.chrome); });
        // the body: along in one layer, across in the next
        [0, 2, 4].forEach(function (z, k) { cuts(0, 14, k % 2 ? 0 : 2).forEach(function (c) { add(c[0], 2, z, c[1] - c[0], 2, C1.paint2); }); });
        for (let k = 0; k < 6; k++) cuts(0, 6, k % 2 ? 0 : 2).forEach(function (c) { add(1 + 2 * k, 3, c[0], 2, c[1] - c[0], C1.paint); });
        [[0, C1.lamp, C1.chrome], [13, C1.tail, C1.paint2]].forEach(function (q) { add(q[0], 3, 0, 1, 1, q[1]); add(q[0], 3, 1, 1, 4, q[2]); add(q[0], 3, 5, 1, 1, q[1]); });
        // the cabin: posts and panes, and a roof
        [0, 5].forEach(function (z) { [4, 7, 10].forEach(function (x) { add(x, 4, z, 1, 1, C1.paint, 'brick', 2); }); [5, 8].forEach(function (x) { add(x, 4, z, 2, 1, C1.glass, 'pane', 2); }); });
        [4, 10].forEach(function (x) { add(x, 4, 1, 1, 4, C1.glass, 'pane', 2); });
        [0, 2, 4].forEach(function (z, k) { cuts(4, 11, k % 2 ? 0 : 3).forEach(function (c) { add(c[0], 6, z, c[1] - c[0], 2, C1.paint); }); });
        return { id: 'car', w: 14, d: 6, margin: 4, lean: 1, kick: 1.3, look: 0.5, bricks: bricks };
    }

    // The street: several figures in one list, each on its place in the grid, so that a brick of one can knock into the next. Each is a group with its own
    // measures (margin, lean, brake ...). The car is in the middle, in front of the gap between the house and the tree: a straight low shot meets it
    function street() {
        const bricks = [], groups = [], put = function (m, x, z) {
            groups.push(Object.assign({}, m, { bricks: null }));
            m.bricks.forEach(function (b) { bricks.push(Object.assign({}, b, { x: b.x + x, z: b.z + z, group: groups.length - 1 })); });
        };
        put(house(), 0, 10); put(tree(), 28, 7); put(car(), 18, 0);
        return { id: 'street', w: 50, d: 26, groups: groups, bricks: bricks };
    }
    const FIGURES = { house: house, tree: tree, car: car, street: street }, FIGURE_KEYS = ['house', 'tree', 'car', 'street'];

    // Dice with a seed: the same numbers every time, on every device (mulberry32). hash: one seed out of a word and a number
    function random(seed) { let a = seed >>> 0; return function () { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
    function hash(word, n) { let h = 2166136261; const s = word + ':' + (n || 0); for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; }

    // a brick's middle and half size, local metres
    function box(model, b) {
        return { cx: (b.x + b.w / 2 - model.w / 2) * STUD, cy: (b.y + b.h / 2) * LAYER, cz: (b.z + b.d / 2 - model.d / 2) * STUD, hx: b.w * STUD / 2, hy: b.h * LAYER / 2, hz: b.d * STUD / 2 };
    }

    // What the rules need of a building: each brick's box and size in studs, and which bricks touch through studs (above and below), with
    // how many. Throws when two bricks are in the same place (a building list that cannot be built).
    function structure(model) {
        const n = model.bricks.length, cells = new Map(), key = function (x, y, z) { return x + ',' + y + ',' + z; };
        const boxes = model.bricks.map(function (b) { return box(model, b); }), size = model.bricks.map(function (b) { return b.gem ? GEM_WEIGHT : b.w * b.d * b.h; });
        model.bricks.forEach(function (b, i) {
            for (let x = b.x; x < b.x + b.w; x++) for (let z = b.z; z < b.z + b.d; z++) for (let y = b.y; y < b.y + b.h; y++) {
                const k = key(x, y, z);
                if (cells.has(k)) throw new Error('bricks ' + cells.get(k) + ' and ' + i + ' are both at ' + k);
                cells.set(k, i);
            }
        });
        const links = model.bricks.map(function () { return []; }), joints = [];   // joints: { lo, hi, y, cells: [[x, z]] } between a brick and one on top of it
        model.bricks.forEach(function (b, i) {
            const on = new Map();
            for (let x = b.x; x < b.x + b.w; x++) for (let z = b.z; z < b.z + b.d; z++) {
                const j = cells.get(key(x, b.y + b.h, z));
                if (j === undefined) continue;
                if (!on.has(j)) on.set(j, []);
                on.get(j).push([x, z]);
            }
            on.forEach(function (c, j) { links[i].push(j); links[j].push(i); joints.push({ lo: i, hi: j, y: b.y + b.h, cells: c }); });
        });
        const layers = model.bricks.reduce(function (m, b) { return Math.max(m, b.y + b.h); }, 0);
        const s = { model: model, n: n, boxes: boxes, size: size, links: links, joints: joints, layers: layers };
        s.min = ['x', 'y', 'z'].map(function (a) { return Math.min.apply(null, boxes.map(function (q) { return q['c' + a] - q['h' + a]; })); });
        s.max = ['x', 'y', 'z'].map(function (a) { return Math.max.apply(null, boxes.map(function (q) { return q['c' + a] + q['h' + a]; })); });
        // the figures it is made of, usually one: { id, n, load, cx, cz, top, half, and the figure's own measures }; of: which one each brick belongs to
        s.of = model.bricks.map(function (b) { return b.group || 0; });
        s.groups = (model.groups || [model]).map(function (m, k) {
            const q = boxes.filter(function (b, i) { return s.of[i] === k; }), lo = function (a) { return Math.min.apply(null, q.map(function (b) { return b['c' + a] - b['h' + a]; })); }, hi = function (a) { return Math.max.apply(null, q.map(function (b) { return b['c' + a] + b['h' + a]; })); };
            return { id: m.id, n: q.length, load: 0, cx: (lo('x') + hi('x')) / 2, cz: (lo('z') + hi('z')) / 2, top: hi('y'), margin: m.margin || LOAD_MARGIN, lean: m.lean || 0, brake: m.brake || 0, topples: m.topples || 0, firm: m.firm || 1, aim: m.aim || 0, kick: m.kick || 1, give: m.give || 1, look: m.look || 0.33 };
        });
        // what stands by itself: a unit for each figure (all of it one, should one figure stand on another): { bricks, layers, over: the joints that carry something
        // over each layer }; unit: which one each brick is in. work: marks for the ways through the links
        const one = joints.some(function (q) { return s.of[q.lo] !== s.of[q.hi]; });
        s.unit = s.of.map(function (k) { return one ? 0 : k; });
        s.units = (one ? [0] : s.groups).map(function () { return { bricks: [], layers: 0, over: [] }; });
        s.work = { stamp: 0, seen: new Int32Array(n), part: new Int32Array(n) };
        model.bricks.forEach(function (b, i) { const u = s.units[s.unit[i]]; u.bricks.push(i); u.layers = Math.max(u.layers, b.y + b.h); });
        joints.forEach(function (q) { const over = s.units[s.unit[q.lo]].over; for (let y = model.bricks[q.lo].y + 1; y <= q.y; y++) (over[y] = over[y] || []).push(q); });
        const all = new Array(n).fill(true);
        s.units.forEach(function (u) { for (let y = 1; y < u.layers; y++) above(s, all, y, u).forEach(function (p) { const g = s.groups[s.of[p.bricks[0]]]; if (p.studs) g.load = Math.max(g.load, p.weight / p.studs); }); });
        s.groups.forEach(function (g) { g.load *= g.margin; });
        return s;
    }

    // The parts of the building above the joint at layer y that hang together (a brick that passes y belongs below it), each with its
    // weight (studs), its centre of mass (stud grid), the studs it stands on there and their corners. u: the unit looked at (structure)
    function above(s, standing, y, u) {
        const B = s.model.bricks, W = s.work, seen = ++W.stamp, out = [];   // (W.seen, W.part: which part each brick is in, for this call only)
        u.bricks.forEach(function (i) {
            if (!standing[i] || W.seen[i] === seen || B[i].y < y) return;
            const p = { bricks: [], weight: 0, x: 0, z: 0, studs: 0, corners: [] }, todo = [i];
            W.seen[i] = seen;
            while (todo.length) {
                const k = todo.pop(), b = B[k], m = s.size[k];
                W.part[k] = out.length; p.bricks.push(k); p.weight += m; p.x += m * (b.x + b.w / 2); p.z += m * (b.z + b.d / 2);
                s.links[k].forEach(function (j) { if (standing[j] && W.seen[j] !== seen && B[j].y >= y) { W.seen[j] = seen; todo.push(j); } });
            }
            p.x /= p.weight; p.z /= p.weight;
            out.push(p);
        });
        // (only what passes y or ends there can carry anything over it)
        (u.over[y] || []).forEach(function (q) {
            if (W.seen[q.hi] !== seen || !standing[q.lo]) return;
            const p = out[W.part[q.hi]];
            p.studs += q.cells.length;
            q.cells.forEach(function (c) { p.corners.push([c[0], c[1]], [c[0] + 1, c[1]], [c[0], c[1] + 1], [c[0] + 1, c[1] + 1]); });
        });
        return out;
    }
    // is (x, z) inside the convex hull of the points (monotone chain)
    function inHull(pts, x, z) {
        if (pts.length < 3) return false;
        const p = pts.slice().sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; });
        const cross = function (o, a, b) { return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); };
        const half = function (list) { const h = []; list.forEach(function (q) { while (h.length > 1 && cross(h[h.length - 2], h[h.length - 1], q) <= 0) h.pop(); h.push(q); }); h.pop(); return h; };
        const hull = half(p).concat(half(p.reverse()));
        return hull.every(function (a, i) { return cross(a, hull[(i + 1) % hull.length], [x, z]) >= -1e-9; });
    }

    // The bricks still standing that do not hold any longer: [{ i, tx, tz }] with the way each part topples (a unit vector in the building's
    // plan, 0 when it comes straight down). standing is not changed. Each unit (a building that touches no other) is looked at by itself.
    // tops: for each unit the highest layer where a brick has gone since the last time (0: none, it still holds and is not looked at): higher up than that
    // nothing has changed. Without it all is looked at. A whole block of buildings took 0.3 s, and one low hit in it takes a few ms
    function falling(s, standing, tops) {
        const up = standing.slice(), out = [], B = s.model.bricks, W = s.work;
        s.units.forEach(function (u, n) {
            let top = tops ? tops[n] : u.layers;
            const drop = function (list, tx, tz) { list.forEach(function (i) { if (up[i]) { up[i] = false; top = Math.max(top, B[i].y + B[i].h); out.push({ i: i, tx: tx, tz: tz }); } }); };
            for (let again = top > 0; again;) {
                again = false;
                // no way down to the ground
                const held = ++W.stamp, todo = [];
                u.bricks.forEach(function (i) { if (up[i] && B[i].y === 0) { W.seen[i] = held; todo.push(i); } });
                while (todo.length) s.links[todo.pop()].forEach(function (j) { if (up[j] && W.seen[j] !== held) { W.seen[j] = held; todo.push(j); } });
                drop(u.bricks.filter(function (i) { return up[i] && W.seen[i] !== held; }), 0, 0);
                // too little to stand on, or standing beside it: from the bottom up, and all over again after each fall
                for (let y = 1; y < u.layers && y <= top && !again; y++) {
                    above(s, up, y, u).forEach(function (p) {
                        // (a part held from the side only, such as a brick hanging down from one above, has nothing under it at this layer: the way to the ground above decides)
                        if (!p.studs) return;
                        const g = s.groups[s.of[p.bricks[0]]];
                        let mx = 0, mz = 0;
                        p.corners.forEach(function (c) { mx += c[0] / p.corners.length; mz += c[1] / p.corners.length; });
                        // (lean: so many studs further out than its support a tough figure may lean before it goes over)
                        const dx = p.x - mx, dz = p.z - mz, len = Math.hypot(dx, dz), in1 = len ? Math.max(0, 1 - g.lean / len) : 0;
                        const topples = !inHull(p.corners, mx + dx * in1, mz + dz * in1);
                        if (!topples && p.weight / p.studs <= g.load) return;
                        drop(p.bricks, len > 0.5 ? dx / len : 0, len > 0.5 ? dz / len : 0);
                        again = true;
                    });
                }
            }
        });
        return out;
    }

    // Where the way from p0 to p1 (local metres, { x, y, z }) first runs into a standing brick: { i, t, at, n } (t 0..1, n the side's outward
    // normal), or null
    function sweep(s, standing, p0, p1) {
        const a = [p0.x, p0.y, p0.z], d = [p1.x - p0.x, p1.y - p0.y, p1.z - p0.z];
        for (let k = 0; k < 3; k++) if (Math.max(a[k], a[k] + d[k]) < s.min[k] - BALL_R || Math.min(a[k], a[k] + d[k]) > s.max[k] + BALL_R) return null;
        let best = null;
        for (let i = 0; i < s.n; i++) {
            if (!standing[i]) continue;
            const q = s.boxes[i], c = [q.cx, q.cy, q.cz], h = [q.hx, q.hy, q.hz];
            let t0 = 0, t1 = 1, axis = -1;
            for (let k = 0; k < 3; k++) {
                const lo = c[k] - h[k] - BALL_R - a[k], hi = c[k] + h[k] + BALL_R - a[k];
                if (Math.abs(d[k]) < 1e-9) { if (lo > 0 || hi < 0) { t0 = 2; break; } continue; }
                const u = Math.min(lo / d[k], hi / d[k]), v = Math.max(lo / d[k], hi / d[k]);
                if (u > t0) { t0 = u; axis = k; }
                if (v < t1) t1 = v;
            }
            if (t0 > t1 || (best && t0 >= best.t)) continue;
            // (inside a brick already, which only a ball that started there is: out against the way it goes)
            const n = [0, 0, 0];
            if (axis < 0) axis = Math.abs(d[0]) > Math.abs(d[2]) ? 0 : 2;
            n[axis] = d[axis] > 0 ? -1 : 1;
            best = { i: i, t: t0, at: { x: a[0] + d[0] * t0, y: a[1] + d[1] * t0, z: a[2] + d[2] * t0 }, n: { x: n[0], y: n[1], z: n[2] } };
        }
        return best;
    }

    // How hard a hit is: the ball's speed into the brick, and a part of the speed it left the club with. A high shot comes down at much the
    // same speed whoever hit it (the air brakes it), so with the first alone a full shot would do no more than a child's pitch. m/s
    function power(impact, launch) { return Math.max(0, impact) + 0.3 * Math.max(0, launch || 0); }
    // how far round the hit the bricks come loose, metres
    function radius(p) { return Math.min(4, 0.95 + 0.034 * p); }

    // The bricks a hit knocks loose: [{ i, v: { x, y, z } }], the hit one always. at: where, dir: the way the ball went (unit vector), rnd: 0..1,
    // reach: { times, most } so many times as far round the hit as usual, and at most so many metres (a level: a child's ball does more, a driver less). A figure's give: the share of it that reaches its bricks (stone), and a brick's own (tough)
    function blast(s, standing, hit, dir, p, rnd, reach) {
        const all = reach ? Math.min(reach.most, radius(p) * reach.times) : radius(p), out = [], random = rnd || Math.random;
        for (let i = 0; i < s.n; i++) {
            if (!standing[i]) continue;
            if (s.model.bricks[i].hard) continue;   // (a diamond and what carries it: only the fall of the building takes them)
            const R = all * s.groups[s.of[i]].give * (s.model.bricks[i].tough || 1), q = s.boxes[i], dx = Math.max(0, Math.abs(hit.at.x - q.cx) - q.hx), dy = Math.max(0, Math.abs(hit.at.y - q.cy) - q.hy), dz = Math.max(0, Math.abs(hit.at.z - q.cz) - q.hz);
            const dist = Math.hypot(dx, dy, dz);
            if (i !== hit.i && dist > R) continue;
            // onward with the ball, out from the hit and up; the nearest fastest, a big brick slower than a small one. Of a ball's way down only a
            // little: a pitch that comes down on the roof throws the tiles up in the air, it does not press them into the house
            const ox = q.cx - hit.at.x, oy = q.cy - hit.at.y, oz = q.cz - hit.at.z, ol = Math.hypot(ox, oy, oz) || 1;
            const speed = s.groups[s.of[i]].kick * (3.5 + p * 0.38) * (1 - 0.65 * Math.min(1, dist / R)) * (0.7 + 0.6 * random()) / Math.pow(s.size[i] / 8, 0.25);
            out.push({ i: i, v: { x: speed * (0.75 * dir.x + 0.75 * ox / ol + 0.3 * (random() - 0.5)), y: speed * ((dir.y < 0 ? 0.1 : 0.5) * dir.y + 0.45 * oy / ol + (dir.y < -0.35 ? 0.75 : 0.4)), z: speed * (0.75 * dir.z + 0.75 * oz / ol + 0.3 * (random() - 0.5)) } });
        }
        return out;
    }

    // One shot's flight through the building as it stood when the ball was hit (standing is copied). step(p0, p1, v) is asked for each step of the flight
    // (local metres and m/s): null when the ball flies on, else { pos, vel }: where the ball is now and how it goes on. hits: what it did,
    // [{ step, i, at, dir, power, loose }], step counted from 1; the page shows each when the ball gets there. rnd, reach: see blast.
    function flight(s, standing, launch, rnd, reach) {
        const up = standing.slice(), hits = [];
        let steps = 0;
        return {
            hits: hits,
            step: function (p0, p1, v) {
                steps++;
                const hit = sweep(s, up, p0, p1);
                if (!hit) return null;
                const speed = Math.hypot(v.x, v.y, v.z), n = hit.n, into = -(v.x * n.x + v.y * n.y + v.z * n.z);
                const pos = { x: hit.at.x + n.x * 0.02, y: hit.at.y + n.y * 0.02, z: hit.at.z + n.z * 0.02 };
                if (into <= 0) return null;                                           // on its way out already
                const back = function (e, keep) { return { x: (v.x + (1 + e) * into * n.x) * keep, y: (v.y + (1 + e) * into * n.y) * keep, z: (v.z + (1 + e) * into * n.z) * keep }; };
                const brake = s.groups[s.of[hit.i]].brake;
                if (speed < (hits.length && brake ? 12 : 4)) return { pos: pos, vel: back(0.3, 0.7) };   // rolling into a wall, or caught by the leaves: it only stops
                const dir = { x: v.x / speed, y: v.y / speed, z: v.z / speed }, p = power(speed, launch), loose = blast(s, up, hit, dir, p, rnd, reach);
                loose.forEach(function (q) { up[q.i] = false; });
                hits.push({ step: steps, i: hit.i, at: hit.at, dir: dir, power: p, loose: loose });
                // a hard ball goes on through the hole it made, slower; a soft one falls back
                if (speed < 13 || s.model.bricks[hit.i].hard) return { pos: pos, vel: back(0.25, 0.6) };
                const keep = Math.max(0.1, speed - (brake || 6)) * 0.75 / speed;   // (brake: m/s lost on the way in, more in a crown of leaves than in a wall)
                return { pos: pos, vel: { x: v.x * keep, y: v.y * keep, z: v.z * keep } };
            }
        };
    }

    // where the figure can stand, metres down the range to its middle (clear of the ready range's greens at 60, 100 and 140 m)
    const LEVELS = { near: 25, middle: 42, far: 79, full: 120 }, LEVEL_KEYS = ['near', 'middle', 'far', 'full'];
    // the figure is down when no more than this share of its bricks still stands
    const DOWN = 0.2;
    // (s, the structure: a street is down when each of its figures is)
    function score(standing, s) {
        const n = standing.length, up = standing.filter(Boolean).length;
        return { total: n, broken: n - up, share: (n - up) / n, down: s && s.groups.length > 1 ? scores(s, standing).every(function (g) { return g.down; }) : up <= n * DOWN };
    }
    // the same for each figure in it: [{ id, total, broken, share, down }]
    function scores(s, standing) {
        return s.groups.map(function (g, k) { return Object.assign({ id: g.id }, score(standing.filter(function (v, i) { return s.of[i] === k; }))); });
    }

    const api = { STUD: STUD, LAYER: LAYER, COLORS: COLORS, LEVELS: LEVELS, LEVEL_KEYS: LEVEL_KEYS, DOWN: DOWN, random: random, hash: hash, gemPoints: gemPoints, FIGURES: FIGURES, FIGURE_KEYS: FIGURE_KEYS, house: house, tree: tree, car: car, street: street, box: box, structure: structure, falling: falling,
        sweep: sweep, power: power, radius: radius, blast: blast, flight: flight, score: score, scores: scores };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    root.BrickCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
