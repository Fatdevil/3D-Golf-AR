// ================================================================
//  KLOSSKROSSEN / BRICK SMASH (window.BrickCore) — the rules of a building of bricks that a golf ball knocks down, no page needed.
//
//  A building is a list of bricks on a grid, never a model: { x, y, z, w, d, h, shape, color }. x, z, w and d are counted in units (UNIT
//  metres), y and h in layers (LAYER metres); x is along the building's front, z goes into it from the front, y up from the ground. So a
//  building made by a player later on is the same kind of list. The figures so far: house(), tree() and car(),
//  and street(), which is all three in one list. city(seed) is a town of nine lots, each building made by a recipe (building()) with its own size,
//  floors, roof and colours, the same town for the same seed. town(plan) is the player's own on the same lots and streets: the plan (readTown()) says
//  what stands on each lot, which dice made it and which way it faces, and brick-town.js is where it is built.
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

    const UNIT = 0.4, LAYER = 0.4;   // a wooden building block's proportions: the common one is 4 : 2 : 1
    const BEECH = '#d3b487';          // bare wood
    const BALL_R = 0.12;      // the ball is given a little size: a graze counts as a hit
    const PAD_EDGE = 0.1;     // a foundation reaches this far outside the bricks on it, metres
    const RESTS = 12;         // a ball that has touched down this many times on top of the bricks without breaking any lies still there
    const BOOM = 5, BOOM_V = 9;   // how far a tank that goes off reaches, metres, and the speed it gives a 2 x 4 brick next to it, m/s (more, and one shot at a filling station takes half the town)
    const LOAD_MARGIN = 1.35;  // a layer gives way when each unit left in it has to carry this many times what the hardest loaded one did from the start

    // milk paint on wood: dull colours, and bare wood in between
    const COLORS = { base: '#a98a63', wall: '#e6d5b1', wall2: '#dccaa2', roof: '#a8533f', roof2: '#9a4937', ridge: '#843c2e', glass: '#93b3b8', door: '#3f6c6c', chimney: '#8f6249',
        trunk: '#8a633f', trunk2: '#795535', leaf: ['#6d8c55', '#5f7c4a', '#7c9961', '#546f43'], apple: '#b4483a',
        paint: '#4f7294', paint2: '#456684', tyre: '#4a3426', under: '#7b6853', chrome: BEECH, lamp: '#ead69a', tail: '#a5452f' };

    // the shapes that are not a plain block, seen from the side: [inwards, up], -1..1 of the brick's half size (a slope's low edge is at the front, F, or the back, B)
    const PROFILE = { slopeF: [[-1, -1], [-1, -0.7], [0, 1], [1, 1], [1, -1]], slopeB: [[1, -1], [1, -0.7], [0, 1], [-1, 1], [-1, -1]], ridge: [[-1, -1], [-1, -0.7], [0, 1], [1, -0.7], [1, -1]] };

    // the cuts of a wall from a to b (units): bricks of four, their joints at phase (mod 4), so that two layers never share a joint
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

    // The house: 24 x 16 units (9.6 x 6.4 m), nine layers of wall with a door and windows, a roof of sloped bricks and a chimney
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
        const N = 10, TRUNK = 9, CROWN = [2.2, 3.5, 4.3, 4.7, 4.7, 4.5, 4.1, 3.5, 2.7, 1.7], bricks = [], C2 = N / 2;   // N: cells of 2 x 2 units, CROWN: each layer's radius in cells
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
        // tougher than a house: margin (instead of LOAD_MARGIN), lean (units its crown may hang outside the trunk), brake (m/s the ball loses in the
        // leaves; it is caught in them instead of digging its way down to the trunk). topples: all that falls tips over, away from the hit (radians/s).
        // look: where the game's camera looks, share of the height (0.33)
        return { id: 'tree', w: 2 * N, d: 2 * N, topples: 1, lean: 2.5, margin: 3, brake: 10, look: 0.56, bricks: bricks };
    }
    // The car: 14 x 6 units (5.6 x 2.4 m), seen from its side. It stands on its four wheels, which are round and roll away. Light: its bricks fly
    // further than others (kick), and it stays up on three wheels (margin, lean)
    function car(paint) {   // paint: [body, lower body], or the blue one
        const bricks = [], C1 = Object.assign({}, COLORS, paint ? { paint: paint[0], paint2: paint[1] } : null);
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

    // ---- the town ---------------------------------------------------------------------------------------------------------------------------
    const FLOOR = 5;          // layers in a storey: four of wall, and the floor above it
    // the windows along a wall of L units: four wide with two between them, in the middle of it; a narrow wall has one of two
    function windows(L) {
        const n = Math.floor((L - 6) / 6), out = [];
        if (n < 1) return [{ a: L / 2 - 1, b: L / 2 + 1 }];
        for (let i = 0, a = (L - 6 * n + 2) / 2; i < n; i++, a += 6) out.push({ a: a, b: a + 4 });
        return out;
    }
    // A building by recipe. o: { id, w, d (units, even; d a multiple of four under a gable), floors, roof: 'gable' | 'flat' | 'point', wall, wall2, band (the floors
    // between the storeys), top (the roof), door, chimney, sign (a colour: a sign on a flat roof), and the figure's own measures }
    function building(o) {
        const W = o.w, D = o.d, H = o.floors * FLOOR, bricks = [];
        const add = function (x, y, z, w, d, color, shape, h) { bricks.push({ x: x, y: y, z: z, w: w, d: d, h: h || 1, shape: shape || 'brick', color: color }); };
        // a ring of wall in layer y, two units thick, round the openings of its front and back (fr, bk) and its sides (sd); the corners change sides every other layer
        const ring = function (y, color, fr, bk, sd) {
            const even = y % 2 === 0, run = function (holes, a, b, phase, put) {
                let s = a;
                holes.concat([{ a: b, b: b }]).forEach(function (h) { if (h.a > s) cuts(s, h.a, phase).forEach(function (c) { put(c[0], c[1] - c[0]); }); s = h.b; });
            };
            [[fr, 0], [bk, D - 2]].forEach(function (q) { run(q[0], even ? 0 : 2, even ? W : W - 2, even ? 2 : 0, function (x, w) { add(x, y, q[1], w, 2, color); }); });
            [0, W - 2].forEach(function (x) { run(sd, even ? 2 : 0, even ? D - 2 : D, even ? 0 : 2, function (z, d) { add(x, y, z, 2, d, color); }); });
        };
        const front = windows(W), side = windows(D);
        for (let f = 0; f < o.floors; f++) {
            const y = f * FLOOR;
            // the door: in the middle window's place, or between the two in the middle
            const mid = front.filter(function (h) { return h.a < W / 2 && h.b > W / 2; })[0], door = f ? null : mid || { a: W / 2 - 1, b: W / 2 + 1 };
            const wins = front.filter(function (h) { return h !== door; });
            for (let j = 0; j < 4; j++) {
                const open = j > 0, fr = (open ? wins : []).concat(door ? [door] : []).sort(function (a, b) { return a.a - b.a; });
                ring(y + j, j === 0 && f === 0 ? COLORS.base : j % 2 ? o.wall : o.wall2, fr, open ? front : [], open ? side : []);
            }
            wins.forEach(function (h) { add(h.a, y + 1, 0, h.b - h.a, 1, COLORS.glass, 'pane', 3); });
            front.forEach(function (h) { add(h.a, y + 1, D - 1, h.b - h.a, 1, COLORS.glass, 'pane', 3); });
            side.forEach(function (h) { [0, W - 1].forEach(function (x) { add(x, y + 1, h.a, 1, h.b - h.a, COLORS.glass, 'pane', 3); }); });
            if (door) add(door.a, y, 0, door.b - door.a, 1, o.door, 'pane', 4);
            cuts(0, W, f % 2 ? 0 : 2).forEach(function (c) { add(c[0], y + 4, 0, c[1] - c[0], D, o.band); });   // planks from the front wall to the back one
        }
        if (o.roof === 'gable') {   // as the house's: rows of slopes from both sides up to a ridge, and gables of wall
            const K = D / 4, ridge = cuts(-2, W + 2, K % 2 ? 0 : 2), at = o.chimney ? ridge.filter(function (c) { return c[1] - c[0] === 4; }).pop() : null;
            for (let k = 0; k < K; k++) {
                cuts(-2, W + 2, k % 2 ? 0 : 2).forEach(function (c) {
                    const w = c[1] - c[0]; add(c[0], H + k, -2 + 2 * k, w, 4, o.top, 'slopeF'); add(c[0], H + k, D - 2 - 2 * k, w, 4, o.top, 'slopeB');
                });
                if (k < K - 1) [0, W - 2].forEach(function (x) { cuts(2 + 2 * k, D - 2 - 2 * k, k % 2 ? 0 : 2).forEach(function (c) { add(x, H + k, c[0], 2, c[1] - c[0], o.wall); }); });
            }
            ridge.forEach(function (c) { if (c !== at) add(c[0], H + K, D / 2 - 2, c[1] - c[0], 4, o.top, 'ridge'); });
            if (at) for (let k = 0; k < 3; k++) [0, 1].forEach(function (i) { if (k % 2) add(at[0] + 2 * i, H + K + k, D / 2 - 2, 2, 4, COLORS.chimney); else add(at[0], H + K + k, D / 2 - 2 + 2 * i, 4, 2, COLORS.chimney); });
        } else if (o.roof === 'point') {   // steps up to a point, across in one layer and inwards in the next
            for (let k = 0; k < Math.min(W, D) / 2; k++) {
                if (k % 2) for (let x = k; x < W - k; x += 2) add(x, H + k, k, 2, D - 2 * k, o.top); else for (let z = k; z < D - k; z += 2) add(k, H + k, z, W - 2 * k, 2, o.top);
            }
        } else {   // flat: a low wall round it, and a sign over the door or a hut for the lift
            ring(H, o.top, [], [], []);
            if (o.sign) add(W / 2 - 4, H + 1, 0, 8, 1, o.sign, 'brick', 2);
            else for (let k = 0; k < 2; k++) [0, 2].forEach(function (i) { if (k) add(W / 2 - 2 + i, H + k, D / 2 - 2, 2, 4, o.band); else add(W / 2 - 2, H + k, D / 2 - 2 + i, 4, 2, o.band); });
        }
        return { id: o.id, w: W, d: D, margin: o.margin, lean: o.lean, topples: o.topples, look: o.look, bricks: bricks };
    }
    // a little fir: a trunk and a stepped crown
    function fir() {
        const N = 10, bricks = [], add = function (x, y, z, w, d, color) { bricks.push({ x: x, y: y, z: z, w: w, d: d, h: 1, shape: 'brick', color: color }); };
        for (let y = 0; y < 3; y++) [0, 1].forEach(function (k) { if (y % 2) add(3 + 2 * k, y, 3, 2, 4, COLORS.trunk); else add(3, y, 3 + 2 * k, 4, 2, COLORS.trunk2); });
        [10, 10, 8, 8, 6, 6, 4, 2].forEach(function (m, n) {
            const a = (N - m) / 2;
            for (let r = 0; r < m; r += 2) cuts(a, a + m, (n >> 1) % 2 ? a : a + 2).forEach(function (c, j) { const col = COLORS.leaf[(n + r + j) % 2 ? 1 : 3]; if (n % 2) add(a + r, 3 + n, c[0], 2, c[1] - c[0], col); else add(c[0], 3 + n, a + r, c[1] - c[0], 2, col); });
        });
        return { id: 'tree', w: N, d: N, topples: 1, lean: 2, margin: 3, brake: 8, look: 0.5, bricks: bricks };
    }
    // The filling station: 22 x 16 units. A roof on four posts over the pumps, a kiosk behind them and a sign on a pole. o: { band: its own colour, wall (a pair of
    // WALLS), door, pumps: 2 or 3, wide: the kiosk's width, flip: the sign on the other side }. The pumps are tanks: one that is knocked loose goes off (boom())
    function station(o) {
        const W = 22, bricks = [], add = function (x, y, z, w, d, color, h, tank) { const b = { x: x, y: y, z: z, w: w, d: d, h: h || 1, shape: 'brick', color: color }; if (tank) b.tank = true; bricks.push(b); };
        building({ w: o.wide, d: 8, floors: 1, roof: 'flat', wall: o.wall[0], wall2: o.wall[1], band: BEECH, top: o.band, door: o.door, sign: o.band }).bricks.forEach(function (b) { bricks.push(Object.assign({}, b, { x: b.x + 9 - o.wide / 2, z: b.z + 8 })); });
        // the posts, beams across them, and the roof: along in one layer, inwards in the next
        [1, 15].forEach(function (x) { [0, 5].forEach(function (z) { for (let k = 0; k < 3; k++) add(x, 2 * k, z, 2, 2, k ? o.wall[k - 1] : o.band, 2); }); add(x, 6, 0, 2, 7, BEECH); });
        [0, 2, 4, 6].forEach(function (z, k) { cuts(0, 18, k % 2 ? 0 : 2).forEach(function (c) { add(c[0], 7, z, c[1] - c[0], 2, o.wall[k % 2]); }); });
        cuts(0, 18, 0).forEach(function (c) { add(c[0], 8, 0, c[1] - c[0], 8, o.band); });   // (whole from front to back: they hold the rows under them together)
        // the pumps on their island, in a colour of their own: that is what to aim at
        cuts(4, 14, 2).forEach(function (c) { add(c[0], 0, 2, c[1] - c[0], 3, COLORS.base); });
        (o.pumps > 2 ? [4, 8, 12] : [5, 11]).forEach(function (x) { add(x, 1, 3, 2, 1, o.band === '#ad4a3c' ? '#d3a445' : '#ad4a3c', 2, true); add(x, 3, 3, 2, 1, COLORS.glass); add(x, 4, 3, 2, 1, o.wall[0]); });
        // the sign: the price of nothing at all, in stripes
        for (let k = 0; k < 4; k++) add(19, 2 * k, 2, 2, 2, COLORS.chimney, 2);
        for (let k = 0; k < 4; k++) add(18, 8 + k, 2, 4, 2, k % 2 ? o.wall[0] : o.band);
        return { id: 'gas', w: W, d: 16, margin: 1.5, look: 0.5, bricks: o.flip ? bricks.map(function (b) { return Object.assign({}, b, { x: W - b.x - b.w }); }) : bricks };
    }
    function stationOf(r, pick) { return station({ band: pick(['#ad4a3c', '#4f7294', '#d3a445', '#648a5e']), wall: pick([WALLS[0], WALLS[5]]), door: pick(DOORS), pumps: pick([2, 3]), wide: pick([12, 14, 16]), flip: r() < 0.5 }); }
    const WALLS = [['#e6d5b1', '#dccaa2'], ['#d9a996', '#cf9d89'], ['#9fb8c2', '#93adb8'], ['#a9bd98', '#9db18c'], ['#b06a53', '#a56049'], ['#e9e5da', '#ded9cc'], ['#d9b25f', '#cea654'], ['#b5a5bd', '#aa99b2']],
        ROOFS = ['#a8533f', '#51677a', '#5f7c55', '#75523a', '#6e5a7c', '#b17a45'], DOORS = ['#3f6c6c', '#8f3f32', '#486347', '#5e4a75', '#bb8a42'], PAINTS = [['#4f7294', '#456684'], ['#ad4a3c', '#9f4134'], ['#d3a445', '#c7983b'], ['#648a5e', '#597d54'], ['#e6e1d5', '#d9d3c5']];
    // the recipes' sorts, each with its own dice (r: 0..1 again and again, pick: one of a list)
    const SORTS = {
        house: function (r, pick) { return { id: 'house', w: pick([12, 14, 16, 18]), d: pick([12, 16]), floors: r() < 0.55 ? 1 : 2, roof: 'gable', chimney: r() < 0.6 }; },
        shop: function (r, pick) { return { id: 'shop', w: pick([14, 16, 18, 20]), d: pick([12, 14]), floors: 1, roof: 'flat', sign: pick(['#ad4a3c', '#4f7294', '#d3a445', '#6e5a7c']) }; },
        block: function (r, pick) { return { id: 'block', w: pick([12, 14, 16]), d: 12, floors: pick([3, 4]), roof: 'flat', topples: 1.2, margin: 1.6 }; },
        tower: function (r, pick) { return { id: 'tower', w: 8, d: 8, floors: pick([3, 4, 5]), roof: 'point', topples: 1.2, margin: 1.8 }; }
    };

    // ---- the other buildings and the parks: each at most a lot wide (24) and 16 deep. c: a colour of its own, w: a pair of WALLS ----------------------
    const WATER = '#7fa9b8', STONE = ['#a9a49a', '#9b968c'], BRASS = '#d3a445', LEAF = '#5f7c4a';
    // a list of bricks being laid: put(x, y, z, w, d, colour, h, shape); row: a wall from x to x + w cut in fours, phase as cuts()
    function laying() {
        const bricks = [], put = function (x, y, z, w, d, color, h, shape) { bricks.push({ x: x, y: y, z: z, w: w, d: d, h: h || 1, shape: shape || 'brick', color: color }); };
        return { bricks: bricks, put: put,
            row: function (x, y, z, w, d, color, phase) { cuts(x, x + w, phase).forEach(function (c) { put(c[0], y, z, c[1] - c[0], d, color); }); },
            deep: function (x, y, z, w, d, color, phase) { cuts(z, z + d, phase).forEach(function (c) { put(x, y, c[0], w, c[1] - c[0], color); }); },
            add: function (m, x, y, z) { m.bricks.forEach(function (b) { bricks.push(Object.assign({}, b, { x: b.x + x, y: b.y + y, z: b.z + z })); }); },
            // a round-ish slab of n x n units: its corners cut off, across in one layer and inwards in the next
            disc: function (x, y, z, n, color) { for (let r = 0; r < n; r += 2) { const e = r === 0 || r === n - 2 ? 2 : 0; if (y % 2) put(x + r, y, z + e, 2, n - 2 * e, color); else put(x + e, y, z + r, n - 2 * e, 2, color); } } };
    }
    // a tower with a spire, a low way between them, and the nave
    function church(o) {
        const q = laying(), wall = { wall: o.w[0], wall2: o.w[1], band: BEECH, top: o.c, door: o.door };
        q.add(building(Object.assign({ w: 8, d: 8, floors: 3, roof: 'point' }, wall)), 0, 0, 4);
        for (let k = 0; k < 2; k++) q.put(3, 19 + 2 * k, 7, 2, 2, k ? BRASS : o.c, 2 - k);
        for (let y = 0; y < 4; y++) q.put(8, y, 6, 2, 4, o.w[y % 2]);
        q.add(building(Object.assign({ w: 12, d: 12, floors: 1, roof: 'gable' }, wall)), 10, 0, 2);
        return { id: 'church', w: 24, d: 16, margin: 1.7, topples: 1, bricks: q.bricks };
    }
    // four corner towers, a wall with a gate between them, and a keep in the yard
    function castle(o) {
        const q = laying(), H = 9;
        [[0, 0], [18, 0], [0, 10], [18, 10]].forEach(function (p) {
            for (let y = 0; y < H; y++) { const c = STONE[y % 2]; [0, 4].forEach(function (k) { if (y % 2) { q.put(p[0] + k, y, p[1], 2, 6, c); q.put(p[0] + 2, y, p[1] + k, 2, 2, c); } else { q.put(p[0], y, p[1] + k, 6, 2, c); q.put(p[0] + k, y, p[1] + 2, 2, 2, c); } }); }
            [0, 2, 4].forEach(function (k) { q.put(p[0] + k, H, p[1], 2, 6, BEECH); });
            [[0, 0], [4, 0], [0, 4], [4, 4]].forEach(function (k) { q.put(p[0] + k[0], H + 1, p[1] + k[1], 2, 2, STONE[0]); });
            q.put(p[0] + 2, H + 1, p[1] + 2, 1, 1, COLORS.chimney, 4); q.put(p[0] + 1, H + 5, p[1] + 2, 3, 1, o.c, 2);   // a flag
        });
        for (let y = 0; y < 5; y++) {
            const c = STONE[y % 2], f = y % 2 ? 0 : 2;
            if (y < 4) { q.row(6, y, 2, 4, 2, c, f); q.row(14, y, 2, 4, 2, c, f); } else q.row(6, y, 2, 12, 2, c, f);
            q.row(6, y, 12, 12, 2, c, f); [2, 20].forEach(function (x) { q.put(x, y, 6, 2, 4, c); });
        }
        q.put(10, 0, 2, 4, 1, o.door, 4, 'pane');
        [6, 10, 12, 16].forEach(function (x) { q.put(x, 5, 2, 1, 2, STONE[0]); });
        q.add(building({ w: 8, d: 8, floors: 2, roof: 'point', wall: STONE[0], wall2: STONE[1], band: BEECH, top: o.c, door: o.door }), 8, 0, 4);
        return { id: 'castle', w: 24, d: 16, margin: 1.7, bricks: q.bricks };
    }
    // a tank on four legs: it goes over as a tower does
    function waterTower(o) {
        const q = laying(), legs = [[2, 2], [8, 2], [2, 8], [8, 8]];
        [0, 5].forEach(function (y) {
            legs.forEach(function (p) { [0, 2].forEach(function (k) { q.put(p[0], y + k, p[1], 2, 2, o.w[k / 2], 2); }); });
            [2, 8].forEach(function (k) { if (y) q.put(2, y + 4, k, 8, 2, BEECH); else q.put(k, y + 4, 2, 2, 8, BEECH); });
        });
        for (let y = 10; y < 15; y++) q.disc(0, y, 0, 12, y === 10 || y === 14 ? BEECH : y % 2 ? o.c : WATER);
        for (let k = 0; k < 3; k++) { const n = 8 - 2 * k; for (let r = 0; r < n; r += 2) if (k % 2) q.put(2 + k + r, 15 + k, 2 + k, 2, n, o.c); else q.put(2 + k, 15 + k, 2 + k + r, n, 2, o.c); }
        return { id: 'water', w: 12, d: 12, margin: 1.8, topples: 1.2, bricks: q.bricks };
    }
    // rows of seats round a pitch, and lamps on masts
    function stadium(o) {
        const q = laying(), seat = [STONE[0], o.c, o.w[0], o.c];
        for (let y = 0; y < 4; y++) {
            const n = 4 - y, f = y % 2 ? 0 : 2;
            q.row(0, y, 0, 24, n, seat[y], f); q.row(0, y, 16 - n, 24, n, seat[y], f);
            q.deep(0, y, 4, n, 8, seat[y], f); q.deep(24 - n, y, 4, n, 8, seat[y], f);
        }
        [4, 12].forEach(function (x) { [4, 8].forEach(function (z) { q.put(x, 0, z, 8, 4, (x + z) % 16 ? '#6d8c55' : '#7c9961'); }); });
        [[0, 0], [23, 0], [0, 15], [23, 15]].forEach(function (p) { for (let k = 0; k < 4; k++) q.put(p[0], 4 + 2 * k, p[1], 1, 1, COLORS.under, 2); q.put(p[0] ? 21 : 0, 12, p[1], 3, 1, COLORS.lamp, 2); });
        [6, 17].forEach(function (x) { q.put(x, 1, 7, 1, 1, '#e9e5da', 1); q.put(x, 1, 9, 1, 1, '#e9e5da', 1); q.put(x, 2, 7, 1, 3, '#e9e5da'); });   // the goals
        return { id: 'stadium', w: 24, d: 16, margin: 2.5, lean: 1.5, kick: 1.1, bricks: q.bricks };
    }
    // water with stones round it, a jetty, two ducks and bushes
    function pond(o) {
        const q = laying();
        [[4, 2, 6, 10], [10, 0, 6, 12], [16, 2, 4, 10]].forEach(function (p) { q.put(p[0], 0, p[1], p[2], p[3], WATER); });
        q.row(4, 0, 12, 16, 2, STONE[0], 2); q.row(4, 0, 0, 6, 2, STONE[1], 2); q.row(16, 0, 0, 4, 2, STONE[1], 0); q.deep(2, 0, 2, 2, 10, STONE[0], 0); q.deep(20, 0, 2, 2, 10, STONE[1], 0);
        [2, 6].forEach(function (x) { q.put(x, 1, 8, 4, 2, BEECH); });   // the jetty
        [[12, 4], [16, 8]].forEach(function (p, i) { q.put(p[0], 1, p[1], 2, 1, i ? o.c : '#e9e5da'); q.put(p[0], 2, p[1], 1, 1, i ? LEAF : BRASS); });
        [[0, 0], [21, 13], [0, 13]].forEach(function (p, i) { for (let k = 0; k < 2 + i % 2; k++) q.put(p[0], k, p[1], 2 + (i + k) % 2, 2, COLORS.leaf[(i + k) % 4]); });
        q.put(8, 1, 12, 1, 2, COLORS.trunk); q.put(12, 1, 12, 1, 2, COLORS.trunk); q.put(8, 2, 12, 5, 2, o.c);   // a bench
        return { id: 'pond', w: 24, d: 16, margin: 3, lean: 1, look: 0.5, bricks: q.bricks };
    }
    // swings, a tower with a slide, a sandpit and blocks to climb on
    function playground(o) {
        const q = laying();
        [0, 9].forEach(function (x) { for (let k = 0; k < 3; k++) q.put(x, 2 * k, 2, 1, 2, k % 2 ? o.w[0] : o.c, 2); });
        q.put(0, 6, 2, 10, 2, BEECH);
        [2, 6].forEach(function (x) { q.put(x, 4, 2, 1, 1, COLORS.under, 2); q.put(x, 2, 2, 1, 1, COLORS.under, 2); q.put(x - 1, 1, 2, 3, 1, BRASS); });   // (they hang from the beam)
        [[14, 2], [18, 2], [14, 6], [18, 6]].forEach(function (p) { for (let k = 0; k < 2; k++) q.put(p[0], 2 * k, p[1], 2, 2, k ? BEECH : o.w[0], 2); q.put(p[0], 5, p[1], 2, 2, o.w[0], 2); });
        [14, 17].forEach(function (x) { q.put(x, 4, 2, 3, 6, BEECH); });
        for (let k = 0; k < 3; k++) { const n = 6 - 2 * k; for (let r = 0; r < n; r += 2) if (k % 2) q.put(14 + k + r, 7 + k, 2 + k, 2, n, o.c); else q.put(14 + k, 7 + k, 2 + k + r, n, 2, o.c); }
        for (let y = 0; y < 4; y++) { const n = 2 * (4 - y); q.put(20, y, 4, n > 4 ? 2 : n, 2, BRASS); }
        q.row(0, 0, 9, 10, 1, COLORS.trunk, 2); q.row(0, 0, 15, 10, 1, COLORS.trunk, 2); [0, 9].forEach(function (x) { q.put(x, 0, 10, 1, 5, COLORS.trunk); }); q.put(1, 0, 10, 8, 5, COLORS.lamp);   // the sandpit
        [[12, 12, 3], [15, 13, 2], [18, 11, 4], [21, 12, 1]].forEach(function (p, i) { for (let y = 0; y < p[2]; y++) q.put(p[0], y, p[1], 2, 2, PAINTS[(i + y) % 4][0]); });
        return { id: 'play', w: 24, d: 16, margin: 3, lean: 1.5, look: 0.5, bricks: q.bricks };
    }
    // a basin, a pillar with a bowl on it, and a ball of brass at the top: 10 x 10, for a narrow lot too
    function fountain(o) {
        const q = laying();
        [0, 1].forEach(function (y) { const c = STONE[y]; [0, 8].forEach(function (k) { q.row(2, y, k, 6, 2, c, y ? 0 : 2); q.deep(k, y, 2, 2, 6, c, y ? 0 : 2); }); });
        [2, 6].forEach(function (z) { q.put(2, 0, z, 6, 2, WATER); }); [2, 6].forEach(function (x) { q.put(x, 0, 4, 2, 2, WATER); });
        for (let k = 0; k < 3; k++) q.put(4, 2 * k, 4, 2, 2, o.w[k % 2], 2);
        [2, 4, 6].forEach(function (z) { q.put(2, 6, z, 6, 2, STONE[0]); });
        [2, 6].forEach(function (x) { q.put(x, 7, 2, 2, 6, WATER); }); q.put(4, 7, 4, 2, 2, o.w[0], 2); q.put(4, 9, 4, 2, 2, BRASS);
        return { id: 'fountain', w: 10, d: 10, margin: 2.5, lean: 0.5, topples: 0.8, look: 0.5, bricks: q.bricks };
    }
    // a big wheel on two legs, its eight cars in colours of their own round the rim, and a ticket booth
    function fair(o) {
        const q = laying(), R = 10, rim = '#e9e5da', cars1 = [o.c, BRASS, '#4f7294', '#ad4a3c'];
        q.row(2, 0, 3, 16, 6, BEECH, 2);
        for (let y = 0; y < 2 * R; y++) {   // layer by layer: what of the wheel lies in this one, in runs of one colour
            const color = function (x) {
                const dx = x + 0.5 - R, dy = y + 0.5 - R, l = Math.hypot(dx, dy), turn1 = (Math.atan2(dy, dx) / Math.PI * 4 + 8.5) % 8, car1 = Math.abs(turn1 % 1 - 0.5) < 0.24;
                if (x < 0 || x >= 2 * R || l > R + 0.2) return null;
                if (l > R - 2.7 && car1) return cars1[Math.floor(turn1) % 4];
                if (l > R - 1.9) return rim;
                return l < 2 ? o.c : Math.abs(dx) < 1 ? COLORS.trunk : null;
            };
            // (whole planks across the middle and at the top: they carry the upper half and hold it together)
            if (y === R - 1) { q.put(0, y + 1, 5, 2 * R, 2, COLORS.trunk); continue; }
            if (y === 2 * R - 1) { q.put(R - 5, y + 1, 5, 10, 2, rim); continue; }
            for (let x = 0, from = 0; x <= 2 * R; x++) if (color(x) !== color(from)) { if (color(from)) cuts(from, x, y % 2 ? 0 : 2).forEach(function (c) { q.put(c[0], y + 1, 5, c[1] - c[0], 2, color(from)); }); from = x; }
        }
        [3, 7].forEach(function (z) { for (let k = 0; k < 5; k++) q.put(9, 1 + 2 * k, z, 2, 2, o.w[k % 2], 2); });
        for (let y = 0; y < 4; y++) q.put(0, y, 10, 4, 4, y % 3 ? o.w[0] : o.c);
        return { id: 'fair', w: 20, d: 14, margin: 4, lean: 1, topples: 1, bricks: q.bricks };
    }
    const OTHERS = { church: church, castle: castle, water: waterTower, stadium: stadium, pond: pond, play: playground, fountain: fountain, fair: fair };
    function otherOf(k, r, pick) { return OTHERS[k]({ c: pick(ROOFS), w: k === 'church' ? pick([WALLS[0], WALLS[4], WALLS[5]]) : pick(WALLS), door: pick(DOORS) }); }
    // dice of a seed (a whole number): the same row of numbers 0..1 every time
    function dice(seed) {
        let a = (seed >>> 0) || 1;
        return function () { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    }
    const LOT = 24, ROW = 26;   // a lot's width, and from one street to the next, units
    // a town being put together: figures on their places in one list of bricks
    function site() {
        const bricks = [], groups = [];
        // (knock: what falls on a house in the town takes its bricks with it at a softer strike than elsewhere, so that one house can bring down the next)
        return { bricks: bricks, groups: groups, put: function (m, x, z, own) { groups.push(Object.assign({}, m, { bricks: null, knock: 0.35 }, own)); m.bricks.forEach(function (b) { bricks.push(Object.assign({}, b, { x: b.x + x, z: b.z + z, group: groups.length - 1 })); }); } };
    }
    // the building of a sort's measures (o: from SORTS), painted: c is its colour in WALLS
    function painted(sort, o, c, pick) {
        return building(Object.assign({ wall: WALLS[c][0], wall2: WALLS[c][1], band: sort === 'house' ? WALLS[c][1] : BEECH, top: sort === 'shop' || sort === 'block' ? '#b39469' : pick(ROOFS), door: pick(DOORS) }, o));
    }
    // a town's measures and its streets, one in front of each row, under its car: paint on the ground (brick-play.js), nothing the ball or the bricks meet.
    // The front one has room for two lanes
    function laid(id, q) {
        const roads = [0, 1, 2].map(function (row) { return row ? { x: -6, z: row * ROW - 1, w: 3 * LOT + 12, d: 8 } : { x: -6, z: -7, w: 3 * LOT + 12, d: 14 }; });
        return { id: id, roads: roads, w: 3 * LOT, d: 3 * ROW, whole: 0.3, yaw: 0.2, ahead: 10, groups: q.groups, bricks: q.bricks };
    }
    // The town of a seed (a whole number): three rows of lots with a street in front of each. The middle row stands between the others, so that no gap goes
    // straight through; something tall stands in the front and in the middle, with something to fall on behind it. down: whole (score())
    // (plain: without the filling station, for the test that the rest of the town is the same)
    function city(seed, plain) {
        const r = dice(seed), pick = function (l) { return l[Math.floor(r() * l.length)]; }, q = site(), put = q.put;
        // (in two towns of three one of the low houses in the front row is a filling station; its dice are its own, so that the rest of the town does not mind)
        const r2 = dice(seed + 5000011), gas = !plain && r2() < 0.67 ? Math.floor(r2() * 2) : -1;
        let last = -1, low1 = 0;
        const lot = function (sort, x, row) {
            const o = SORTS[sort](r, pick); let c = Math.floor(r() * WALLS.length);
            if (c === last) c = (c + 1) % WALLS.length;   // never the neighbour's colour
            last = c;
            const m = painted(sort, o, c, pick), in1 = o.roof === 'gable' ? 0 : 2 * Math.floor(r() * 2);   // (all of a house's dice are thrown before a station takes its place)
            if (row === 0 && (sort === 'house' || sort === 'shop') && low1++ === gas) { put(stationOf(r2, function (l) { return l[Math.floor(r2() * l.length)]; }), x + 1, 8); return; }
            put(m, x + 2 * Math.round((LOT - m.w) / 4), row * ROW + 8 + in1);
        };
        const tall = Math.floor(r() * 3), low = ['house', 'shop', 'house'];
        [0, 1, 2].forEach(function (i) { lot(i === tall ? pick(['tower', 'block']) : pick(low), i * LOT, 0); });
        const two = r() < 0.5 ? ['block', pick(low)] : [pick(low), 'tower'];
        two.forEach(function (k, i) { lot(k, LOT / 2 + i * LOT, 1); });
        [0, 62].forEach(function (x) { put(fir(), x, ROW + 10); });
        const far = Math.floor(r() * 3);
        [0, 1, 2].forEach(function (i) { lot(i === far ? 'block' : pick(['house', 'house', 'shop', 'tower']), i * LOT, 2); });
        cars(r, pick, put);
        return laid('city', q);
    }
    // a car on the street in front of a row: always on the front one, now and then on the others
    function cars(r, pick, put) { [0, 1, 2].forEach(function (row) { if (row === 0 || r() < 0.7) put(car(pick(PAINTS)), 2 * Math.floor(r() * 29), row * ROW, { row: row }); }); }

    // ---- the player's own town -------------------------------------------------------------------------------------------------------------
    // A figure turned a quarter: what faced the street faces the left, seen from the tee (n: that many quarters). The slopes, ridges and wheels have a shape of their own for
    // it (SIDEWAYS: the same one with x and z in each other's place)
    const SIDEWAYS = { slopeL: 'slopeF', slopeR: 'slopeB', ridgeZ: 'ridge', wheelX: 'wheel' };
    const QUARTER = { slopeF: 'slopeR', slopeR: 'slopeB', slopeB: 'slopeL', slopeL: 'slopeF', ridge: 'ridgeZ', ridgeZ: 'ridge', wheel: 'wheelX', wheelX: 'wheel' };
    function turn(m, n) {
        for (let k = ((n || 0) % 4 + 4) % 4; k > 0; k--) {
            const D = m.d;
            m = Object.assign({}, m, { w: m.d, d: m.w, bricks: m.bricks.map(function (b) { return Object.assign({}, b, { x: D - b.z - b.d, z: b.x, w: b.d, d: b.w, shape: QUARTER[b.shape] || b.shape }); }) });
        }
        return m;
    }
    // the lots, where the town's houses stand too: three in the front, two in the middle with a narrow one on each side of them, three at the back. From the
    // left to the right as the player at the tee sees them, which is from the high x to the low (x is to the right seen from the other side)
    const PLOTS = [[48, 0], [24, 0], [0, 0], [60, 1, 1], [36, 1], [12, 1], [0, 1, 1], [48, 2], [24, 2], [0, 2]].map(function (p) { return { x: p[0], row: p[1], z: p[1] * ROW, w: p[2] ? LOT / 2 : LOT, small: !!p[2] }; });
    // what can stand on a lot, and on a narrow one
    const KINDS = ['house', 'shop', 'block', 'tower', 'gas', 'church', 'castle', 'water', 'stadium', 'park', 'pond', 'play', 'fountain', 'fair', 'parking'], KINDS_SMALL = ['fir', 'fountain'];
    // the same in the map's three drawers
    const DRAWERS = [['house', 'shop', 'block', 'tower'], ['gas', 'church', 'castle', 'water', 'stadium'], ['park', 'pond', 'play', 'fountain', 'fair', 'parking']];
    // the ways a kind can be turned: one that is wider than a lot is deep to the street or away from it only; one that looks the same all round not at all
    function turnsOf(k) { return ['gas', 'church', 'castle', 'stadium', 'pond', 'play', 'fair'].indexOf(k) >= 0 ? [0, 2] : ['fir', 'park', 'water', 'fountain'].indexOf(k) >= 0 ? [0] : [0, 1, 2, 3]; }
    // what the player can choose about a house: how many storeys (at most), the roof (one of these) and the colour (one of WALLS)
    const TOPS = ['gable', 'flat', 'point'], STOREYS = { house: 3, shop: 3, block: 6, tower: 6 };
    const FULL = 2600;   // no more bricks than this in a town of the player's own: what a phone can move is not known yet
    function kindsOf(i) { return PLOTS[i].small ? KINDS_SMALL : KINDS; }
    // What a lot holds: [{ m, x, z }], a figure and its place on the lot. o: { k: the kind, s: the seed of its dice, t: quarters turned }
    function onPlot(o) {
        const r = dice(o.s), pick = function (l) { return l[Math.floor(r() * l.length)]; };
        if (o.k === 'fir') return [{ m: fir(), x: 1, z: 10 }];
        if (o.k === 'park') return r() < 0.5 ? [{ m: tree(), x: 2, z: 5 }] : [{ m: fir(), x: 1, z: 8 + 2 * Math.floor(r() * 4) }, { m: fir(), x: 13, z: 8 + 2 * Math.floor(r() * 4) }];
        if (o.k === 'gas') return [{ m: turn(stationOf(r, pick), o.t), x: 1, z: 8 }];
        if (OTHERS[o.k]) { const m = turn(otherOf(o.k, r, pick), o.t), wide = PLOTS[o.i || 0].w; return [{ m: m, x: Math.floor((wide - m.w) / 2), z: 8 + Math.max(0, Math.floor((16 - m.d) / 4) * 2) }]; }
        if (o.k === 'parking') {   // three side by side, or (turned) two one behind the other
            const from = Math.floor(r() * PAINTS.length), flip = 2 * Math.floor(r() * 2);
            return (o.t % 2 ? [[5, 8], [5, 17]] : [[1, 9], [9, 9], [17, 9]]).map(function (p, i) { return { m: turn(car(PAINTS[(from + i) % PAINTS.length]), (o.t % 2 ? 0 : 1) + (i % 2 ? flip : 0) + (o.t > 1 ? 2 : 0)), x: p[0], z: p[1] }; });
        }
        let c = Math.floor(r() * WALLS.length);
        const q = SORTS[o.k](r, pick), in1 = 2 * Math.floor(r() * 2);
        if (o.f) q.floors = o.f;
        if (o.r !== undefined) { q.roof = TOPS[o.r]; if (q.roof === 'gable') q.d -= q.d % 4; if (q.roof !== 'gable') q.chimney = false; }
        if (o.c !== undefined) c = o.c;
        if (q.floors > 2 && !q.topples) Object.assign(q, { topples: 1.2, margin: 1.6 });
        if (o.t % 2) q.w = Math.min(16, q.w);   // (a longer one, turned, would stand out in the street)
        const m = turn(painted(o.k, q, c, pick), o.t);
        return [{ m: m, x: 2 * Math.round((LOT - m.w) / 4), z: Math.min(8 + (q.roof === 'gable' ? 0 : in1), 24 - m.d) }];
    }
    // how a house on a lot looks now, for the map's buttons: { f, r, c } as chosen(), whether the player or the dice chose them
    function looksOf(o) {
        if (!o || !STOREYS[o.k]) return null;
        const r = dice(o.s), pick = function (l) { return l[Math.floor(r() * l.length)]; }, c = Math.floor(r() * WALLS.length), q = SORTS[o.k](r, pick);
        return { f: o.f || q.floors, r: o.r === undefined ? TOPS.indexOf(q.roof) : o.r, c: o.c === undefined ? c : o.c };
    }
    // The plan as it may have been kept (anything at all) as one that can be built: { v, lots: [{ k, s, t } or null for each of PLOTS], cars: the seed of the cars'
    // dice, 0: none }
    function readTown(o) {
        const whole = function (v, max) { v = Math.floor(Number(v)); return v > 0 && v <= max ? v : 0; }, lots = o && Array.isArray(o.lots) ? o.lots : [];
        return { v: 1, lots: PLOTS.map(function (p, i) { const l = lots[i]; return l && kindsOf(i).indexOf(l.k) >= 0 ? { k: l.k, s: whole(l.s, 999999) || 1, t: turnsOf(l.k).indexOf(whole(l.t, 3)) >= 0 ? whole(l.t, 3) : 0 } : null; }).map(function (l, i) { return l && STOREYS[l.k] ? chosen(l, lots[i]) : l; }), cars: whole(o && o.cars, 999999) };
    }
    // the player's own choices for a house, as far as they are any: f (storeys, 1 ..), r (roof, in TOPS), c (colour, in WALLS)
    function chosen(l, o) {
        const ok = function (v, a, b) { return typeof v === 'number' && v % 1 === 0 && v >= a && v <= b; };
        if (ok(o.f, 1, STOREYS[l.k])) l.f = o.f;
        if (ok(o.r, 0, TOPS.length - 1)) l.r = o.r;
        if (ok(o.c, 0, WALLS.length - 1)) l.c = o.c;
        return l;
    }
    // the town of a plan: each group knows its lot (plot, -1 for a car in the street) and its row
    function town(plan) {
        const p = readTown(plan), q = site();
        p.lots.forEach(function (l, i) { if (l) onPlot(Object.assign({ i: i }, l)).forEach(function (f) { q.put(f.m, PLOTS[i].x + f.x, PLOTS[i].z + f.z, { plot: i, row: PLOTS[i].row }); }); });
        if (p.cars) { const r = dice(p.cars); cars(r, function (l) { return l[Math.floor(r() * l.length)]; }, function (m, x, z, own) { q.put(m, x, z, { plot: -1, row: own.row }); }); }
        return laid('own', q);
    }
    // the empty lots filled at random (rnd: 0..1), as far as the bricks go (FULL); the others are left as they are
    function fillTown(plan, rnd) {
        const p = readTown(plan), r = rnd || Math.random, mix = ['house', 'house', 'house', 'shop', 'block', 'block', 'tower', 'tower', 'gas', 'church', 'castle', 'water', 'stadium', 'park', 'pond', 'play', 'fountain', 'fair', 'parking'];
        let n = town(p).bricks.length;
        p.lots.forEach(function (l, i) {
            for (let k = 0; !p.lots[i] && k < 6; k++) {
                const kind = PLOTS[i].small ? (r() < 0.7 ? 'fir' : 'fountain') : mix[Math.floor(r() * mix.length)], s = 1 + Math.floor(r() * 999998), t = [0, 0, 1, 3][Math.floor(r() * 4)];
                if (!PLOTS[i].small && k < 4 && ['house', 'shop', 'block', 'tower'].indexOf(kind) < 0 && p.lots.some(function (o) { return o && o.k === kind; })) continue;   // (one of each of the others, as long as there is something else)
                const lot = { k: kind, s: s, t: turnsOf(kind).indexOf(t) >= 0 ? t : 0 }, m = onPlot(Object.assign({ i: i }, lot)).reduce(function (a, f) { return a + f.m.bricks.length; }, 0);
                if (n + m <= FULL) { p.lots[i] = lot; n += m; }
            }
        });
        return p;
    }
    const FIGURES = { house: house, tree: tree, car: car, street: street, city: city, own: town }, FIGURE_KEYS = ['house', 'tree', 'car', 'street', 'city', 'own'];   // (own: the player's plan is given to it)

    // a brick's middle and half size, local metres
    function box(model, b) {
        return { cx: (b.x + b.w / 2 - model.w / 2) * UNIT, cy: (b.y + b.h / 2) * LAYER, cz: (b.z + b.d / 2 - model.d / 2) * UNIT, hx: b.w * UNIT / 2, hy: b.h * LAYER / 2, hz: b.d * UNIT / 2 };
    }

    // What the rules need of a building: each brick's box and size in units, and which bricks lie on each other (above and below), over
    // how many. Throws when two bricks are in the same place (a building list that cannot be built).
    function structure(model) {
        const n = model.bricks.length, cells = new Map(), key = function (x, y, z) { return x + ',' + y + ',' + z; };
        const boxes = model.bricks.map(function (b) { return box(model, b); }), size = model.bricks.map(function (b) { return b.w * b.d * b.h; });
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
            return { id: m.id, n: q.length, load: 0, cx: (lo('x') + hi('x')) / 2, cz: (lo('z') + hi('z')) / 2, top: hi('y'), margin: m.margin || LOAD_MARGIN, lean: m.lean || 0, brake: m.brake || 0, topples: m.topples || 0, kick: m.kick || 1, knock: m.knock || 1, look: m.look || 0.33 };
        });
        // What the rules go through one at a time: figures that do not hold each other up fall each by themselves (parts: { list, joints, layers }, one for each group);
        // one that stands on another makes them all one part
        const apart = joints.every(function (q) { return s.of[q.lo] === s.of[q.hi]; }), part = function (k) { return apart ? k : 0; };
        s.parts = (apart ? s.groups : [0]).map(function () { return { list: [], joints: [], layers: 0 }; });
        model.bricks.forEach(function (b, i) { const p = s.parts[part(s.of[i])]; p.list.push(i); p.layers = Math.max(p.layers, b.y + b.h); });
        joints.forEach(function (q) { s.parts[part(s.of[q.lo])].joints.push(q); });
        // (a room round each part, so that the ball asks only the bricks it is near)
        s.parts.forEach(function (p) { p.min = [0, 1, 2].map(function (a) { const c = 'xyz'[a]; return Math.min.apply(null, p.list.map(function (i) { return boxes[i]['c' + c] - boxes[i]['h' + c]; })); }); p.max = [0, 1, 2].map(function (a) { const c = 'xyz'[a]; return Math.max.apply(null, p.list.map(function (i) { return boxes[i]['c' + c] + boxes[i]['h' + c]; })); }); });
        s.whole = model.whole || 0;   // (a town: down when no more than this share of all of it stands)
        const all = new Array(n).fill(true);
        s.parts.forEach(function (part) { for (let y = 1; y < part.layers; y++) above(s, all, y, part).forEach(function (p) { const g = s.groups[s.of[p.bricks[0]]]; if (p.units) g.load = Math.max(g.load, p.weight / p.units); }); });
        s.groups.forEach(function (g) { g.load *= g.margin; });
        return s;
    }

    // The parts of the building above the joint at layer y that hang together (a brick that passes y belongs below it), each with its
    // weight (units), its centre of mass (unit grid), the units it stands on there and their corners
    // (of: the part of the structure it is asked about)
    function above(s, standing, y, of) {
        const B = s.model.bricks, seen = new Map(), part = new Map(), out = [];
        for (let n = 0; n < of.list.length; n++) {
            const i = of.list[n];
            if (!standing[i] || seen.has(i) || B[i].y < y) continue;
            const p = { bricks: [], weight: 0, x: 0, z: 0, units: 0, corners: [] }, todo = [i];
            seen.set(i, true);
            while (todo.length) {
                const k = todo.pop(), b = B[k], m = s.size[k];
                part.set(k, out.length); p.bricks.push(k); p.weight += m; p.x += m * (b.x + b.w / 2); p.z += m * (b.z + b.d / 2);
                s.links[k].forEach(function (j) { if (standing[j] && !seen.has(j) && B[j].y >= y) { seen.set(j, true); todo.push(j); } });
            }
            p.x /= p.weight; p.z /= p.weight;
            out.push(p);
        }
        of.joints.forEach(function (q) {
            if (!part.has(q.hi) || !standing[q.lo] || B[q.lo].y >= y) return;
            const p = out[part.get(q.hi)];
            p.units += q.cells.length;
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

    // Where a figure stands on ground that is not flat (ground(x, z): the ground's height at a point of the building's plan, metres): { y, pads }.
    // y is the highest ground under its bottom bricks, so that no brick is dug into the hill, and pads is a stone foundation for each figure whose
    // ground falls away under it, from there down into the ground: boxes like box(), with y as their zero. None on flat ground
    function footing(s, ground) {
        const plans = s.groups.map(function () { return null; });
        s.model.bricks.forEach(function (b, i) {
            if (b.y !== 0) return;
            const q = s.boxes[i], p = plans[s.of[i]] || (plans[s.of[i]] = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity });
            p.x0 = Math.min(p.x0, q.cx - q.hx); p.x1 = Math.max(p.x1, q.cx + q.hx); p.z0 = Math.min(p.z0, q.cz - q.hz); p.z1 = Math.max(p.z1, q.cz + q.hz);
        });
        let y = -Infinity;
        plans.forEach(function (p) {
            if (!p) return;
            p.lo = Infinity; p.x0 -= PAD_EDGE; p.x1 += PAD_EDGE; p.z0 -= PAD_EDGE; p.z1 += PAD_EDGE;
            const nx = Math.ceil((p.x1 - p.x0) / UNIT), nz = Math.ceil((p.z1 - p.z0) / UNIT);
            for (let i = 0; i <= nx; i++) for (let k = 0; k <= nz; k++) {
                const g = ground(p.x0 + (p.x1 - p.x0) * i / nx, p.z0 + (p.z1 - p.z0) * k / nz);
                p.lo = Math.min(p.lo, g); y = Math.max(y, g);
            }
        });
        const pads = plans.filter(function (p) { return p && y - p.lo > 0.03; }).map(function (p) {
            const h = y - p.lo + 0.3;   // (a little into the ground)
            return { cx: (p.x0 + p.x1) / 2, cy: -h / 2, cz: (p.z0 + p.z1) / 2, hx: (p.x1 - p.x0) / 2, hy: h / 2, hz: (p.z1 - p.z0) / 2 };
        });
        return { y: y, pads: pads };
    }

    // The bricks still standing that do not hold any longer: [{ i, tx, tz }] with the way each part topples (a unit vector in the building's
    // plan, 0 when it comes straight down). standing is not changed. hit: only the figures marked in it ([true at a
    // group's number]), the ones that have lost a brick since they were asked about last; without it all of them
    function falling(s, standing, hit) {
        const up = standing.slice(), out = [], B = s.model.bricks;
        const drop = function (list, tx, tz) { list.forEach(function (i) { if (up[i]) { up[i] = false; out.push({ i: i, tx: tx, tz: tz }); } }); };
        const asked = !hit || s.parts.length < s.groups.length ? s.parts : s.parts.filter(function (p, k) { return hit[k]; });
        asked.forEach(function (part) { for (let again = true; again;) {
            again = false;
            // no way down to the ground
            const held = [], todo = [];
            part.list.forEach(function (i) { if (up[i] && B[i].y === 0) { held[i] = true; todo.push(i); } });
            while (todo.length) s.links[todo.pop()].forEach(function (j) { if (up[j] && !held[j]) { held[j] = true; todo.push(j); } });
            drop(part.list.filter(function (i) { return up[i] && !held[i]; }), 0, 0);
            // too little to stand on, or standing beside it: from the bottom up, and all over again after each fall
            for (let y = 1; y < part.layers && !again; y++) {
                above(s, up, y, part).forEach(function (p) {
                    // (a part held from the side only, such as a brick hanging down from one above, has nothing under it at this layer: the way to the ground above decides)
                    if (!p.units) return;
                    const g = s.groups[s.of[p.bricks[0]]];
                    let mx = 0, mz = 0;
                    p.corners.forEach(function (c) { mx += c[0] / p.corners.length; mz += c[1] / p.corners.length; });
                    // (lean: so many units further out than its support a tough figure may lean before it goes over)
                    const dx = p.x - mx, dz = p.z - mz, len = Math.hypot(dx, dz), in1 = len ? Math.max(0, 1 - g.lean / len) : 0;
                    const topples = !inHull(p.corners, mx + dx * in1, mz + dz * in1);
                    if (!topples && p.weight / p.units <= g.load) return;
                    drop(p.bricks, len > 0.5 ? dx / len : 0, len > 0.5 ? dz / len : 0);
                    again = true;
                });
            }
        } });
        return out;
    }

    // Where the way from p0 to p1 (local metres, { x, y, z }) first runs into a standing brick: { i, t, at, n } (t 0..1, n the side's outward
    // normal), or null
    function sweep(s, standing, p0, p1) {
        const a = [p0.x, p0.y, p0.z], d = [p1.x - p0.x, p1.y - p0.y, p1.z - p0.z];
        const past = function (q) { for (let k = 0; k < 3; k++) if (Math.max(a[k], a[k] + d[k]) < q.min[k] - BALL_R || Math.min(a[k], a[k] + d[k]) > q.max[k] + BALL_R) return true; return false; };
        if (past(s)) return null;
        let best = null;
        for (let m = 0; m < s.parts.length; m++) if (!past(s.parts[m])) for (let e = 0, list = s.parts[m].list; e < list.length; e++) {
            const i = list[e];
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

    // the same for a foundation (footing()): its sides only, and not for a ball that is already inside its box
    function padHit(pads, p0, p1) {
        for (let j = 0; j < pads.length; j++) {
            const q = pads[j], dx = p1.x - p0.x, dz = p1.z - p0.z, ax = p0.x - q.cx, az = p0.z - q.cz, hx = q.hx + BALL_R, hz = q.hz + BALL_R;
            if (Math.abs(ax) < hx && Math.abs(az) < hz) continue;
            const ux = Math.abs(dx) < 1e-9 ? (Math.abs(ax) < hx ? -Infinity : Infinity) : ((dx > 0 ? -hx : hx) - ax) / dx, uz = Math.abs(dz) < 1e-9 ? (Math.abs(az) < hz ? -Infinity : Infinity) : ((dz > 0 ? -hz : hz) - az) / dz;
            const t = Math.max(ux, uz), y = p0.y + (p1.y - p0.y) * t;
            if (!(t >= 0 && t <= 1) || y > q.cy + q.hy - 0.02 || y < q.cy - q.hy) continue;
            const x = p0.x + dx * t, z = p0.z + dz * t;
            if (Math.abs(x - q.cx) > hx + 1e-6 || Math.abs(z - q.cz) > hz + 1e-6) continue;
            return { t: t, at: { x: x, y: y, z: z }, n: ux > uz ? { x: dx > 0 ? -1 : 1, y: 0, z: 0 } : { x: 0, y: 0, z: dz > 0 ? -1 : 1 } };
        }
        return null;
    }

    // How hard a hit is: the ball's speed into the brick, and a part of the speed it left the club with. A high shot comes down at much the
    // same speed whoever hit it (the air brakes it), so with the first alone a full shot would do no more than a child's pitch. m/s
    function power(impact, launch) { return Math.max(0, impact) + 0.3 * Math.max(0, launch || 0); }
    // how far round the hit the bricks come loose, metres
    function radius(p) { return Math.min(4, 0.95 + 0.034 * p); }

    // The bricks a hit knocks loose: [{ i, v: { x, y, z } }], the hit one always. at: where, dir: the way the ball went (unit vector), rnd: 0..1
    function blast(s, standing, hit, dir, p, rnd) {
        const R = radius(p), out = [], random = rnd || Math.random;
        for (let i = 0; i < s.n; i++) {
            if (!standing[i]) continue;
            const q = s.boxes[i], dx = Math.max(0, Math.abs(hit.at.x - q.cx) - q.hx), dy = Math.max(0, Math.abs(hit.at.y - q.cy) - q.hy), dz = Math.max(0, Math.abs(hit.at.z - q.cz) - q.hz);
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

    // A tank that goes off at a point (local metres): the standing bricks it throws, as blast() does: [{ i, v }]. All of them near it, fewer and fewer out to BOOM
    // metres, straight out from it and up
    function boom(s, standing, at, rnd) {
        const out = [], random = rnd || Math.random;
        for (let i = 0; i < s.n; i++) {
            if (!standing[i]) continue;
            const v = thrust(s, i, s.boxes[i].cx - at.x, s.boxes[i].cy - at.y, s.boxes[i].cz - at.z, random);
            if (v && Math.hypot(s.boxes[i].cx - at.x, s.boxes[i].cy - at.y, s.boxes[i].cz - at.z) < BOOM * (0.55 + 0.45 * random())) out.push({ i: i, v: v });
        }
        return out;
    }
    // the speed a tank going off gives brick i, that far from it; null out of its reach
    function thrust(s, i, x, y, z, random) {
        const l = Math.hypot(x, y, z) || 0.1;
        if (l > BOOM) return null;
        const v = BOOM_V * (1 - 0.7 * l / BOOM) * (0.7 + 0.6 * random()) / Math.pow(s.size[i] / 8, 0.25);
        return { x: v * x / l, y: v * (0.35 * y / l + 0.5), z: v * z / l };
    }

    // One shot's flight through the building as it stood when the ball was hit (standing is copied). step(p0, p1, v) is asked for each step of the flight
    // (local metres and m/s): null when the ball flies on, else { pos, vel }: where the ball is now and how it goes on. hits: what it did,
    // [{ step, i, at, dir, power, loose }], step counted from 1; the page shows each when the ball gets there. pads: the foundations (footing()),
    // which no ball moves.
    function flight(s, standing, launch, rnd, pads) {
        const up = standing.slice(), hits = [], caught = {};   // caught: the figures it has hit
        let steps = 0, rests = 0, through = false;
        return {
            hits: hits,
            step: function (p0, p1, v) {
                steps++;
                if (through) return null;
                const brick = sweep(s, up, p0, p1), pad = pads && pads.length ? padHit(pads, p0, p1) : null, hit = pad && (!brick || pad.t < brick.t) ? pad : brick;
                if (!hit) return null;
                const speed = Math.hypot(v.x, v.y, v.z), n = hit.n, into = -(v.x * n.x + v.y * n.y + v.z * n.z);
                const pos = { x: hit.at.x + n.x * 0.02, y: hit.at.y + n.y * 0.02, z: hit.at.z + n.z * 0.02 };
                if (into <= 0) return null;                                           // on its way out already
                const back = function (e, keep) { return { x: (v.x + (1 + e) * into * n.x) * keep, y: (v.y + (1 + e) * into * n.y) * keep, z: (v.z + (1 + e) * into * n.z) * keep }; };
                if (hit === pad) return { pos: pos, vel: back(0.25, 0.6) };
                const of = s.of[hit.i], brake = s.groups[of].brake;
                if (speed < (caught[of] && brake ? 12 : 4)) {   // rolling into a wall, or caught by the leaves: it only stops
                    // lying on top of the bricks: it slips down between them to the ground (else the flight, and the game with it, went on for 25 s)
                    if (n.y > 0 && ++rests > RESTS) { through = true; return null; }
                    return { pos: pos, vel: back(0.3, 0.7) };
                }
                caught[of] = true;
                const dir = { x: v.x / speed, y: v.y / speed, z: v.z / speed }, p = power(speed, launch), loose = blast(s, up, hit, dir, p, rnd);
                loose.forEach(function (q) { up[q.i] = false; });
                hits.push({ step: steps, i: hit.i, at: hit.at, dir: dir, power: p, loose: loose });
                // a hard ball goes on through the hole it made, slower; a soft one falls back
                if (speed < 13) return { pos: pos, vel: back(0.25, 0.6) };
                const keep = Math.max(0.1, speed - (brake || 6)) * 0.75 / speed;   // (brake: m/s lost on the way in, more in a crown of leaves than in a wall)
                return { pos: pos, vel: { x: v.x * keep, y: v.y * keep, z: v.z * keep } };
            }
        };
    }

    // where the figure can stand, metres down the range to its middle (a deep one, a town, that much further out: ahead)
    const LEVELS = { near: 25, middle: 42, far: 79, full: 120 }, LEVEL_KEYS = ['near', 'middle', 'far', 'full'];
    // the figure is down when no more than this share of its bricks still stands
    const DOWN = 0.2;
    // (s, the structure: a street is down when each of its figures is, a town (whole) when so much of all of it is)
    function score(standing, s) {
        const n = standing.length, up = standing.filter(Boolean).length;
        return { total: n, broken: n - up, share: (n - up) / n, down: s && s.groups.length > 1 && !s.whole ? scores(s, standing).every(function (g) { return g.down; }) : up <= n * (s && s.whole || DOWN) };
    }
    // the same for each figure in it: [{ id, total, broken, share, down }]
    function scores(s, standing) {
        return s.groups.map(function (g, k) { return Object.assign({ id: g.id }, score(standing.filter(function (v, i) { return s.of[i] === k; }))); });
    }

    const api = { UNIT: UNIT, LAYER: LAYER, COLORS: COLORS, LEVELS: LEVELS, LEVEL_KEYS: LEVEL_KEYS, DOWN: DOWN, FIGURES: FIGURES, FIGURE_KEYS: FIGURE_KEYS, house: house, tree: tree, car: car, street: street, building: building, fir: fir, station: station, OTHERS: OTHERS, otherOf: otherOf, turnsOf: turnsOf, boom: boom, thrust: thrust, BOOM: BOOM, city: city, turn: turn, SIDEWAYS: SIDEWAYS, PROFILE: PROFILE, PLOTS: PLOTS, DRAWERS: DRAWERS, TOPS: TOPS, STOREYS: STOREYS, WALLS: WALLS, FULL: FULL, looksOf: looksOf, LOT: LOT, ROW: ROW, kindsOf: kindsOf, readTown: readTown, town: town, fillTown: fillTown, box: box, structure: structure, footing: footing, falling: falling,
        sweep: sweep, power: power, radius: radius, blast: blast, flight: flight, score: score, scores: scores };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    root.BrickCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
