// ================================================================
//  KLOSSKROSSEN: THE LEVELS (window.BrickLevels) — what stands on each level, what the player has to do, and how many stars it gives. No page needed.
//
//  A level is a scene of figures (brick-core.js: one list of bricks, each figure a group of its own) with three things to do, one star each:
//    the goal    every diamond broken (a brick with gem: 1), or so many bricks of the named figures knocked down (smash)
//    par         the goal reached in at most so many shots
//    the cup     the golden cup still stands (its brick with keep: 1), whatever else has come down
//  Without the goal there are no stars. The balls are counted: the level is over when the goal is reached or they are gone.
//
//  A diamond is not a target for the ball: it is hard, and breaks when the building under it comes down. So the player has to find what holds each building up,
//  and the cup stands where a careless shot or a falling tower takes it. balls and par were set with tools/brick-levels-robot.js, which plays every level
//  over and over from every distance: change a scene, and run it again. Tested in tests/test_brick_levels.js.
// ================================================================
(function (root) {
    'use strict';
    const C = typeof module !== 'undefined' && module.exports ? require('./brick-core.js') : root.BrickCore;
    const K = C.COLORS;

    // ---- what the scenes are built of --------------------------------------------------------------------------------------------------
    // yaw: how far the scene is turned (radians).
    // add(figure, x, z, own): puts a figure on the scene's grid as a group of its own; own: its measures on this level
    function scene(id, yaw) {
        const bricks = [], groups = [];
        const add = function (m, x, z, own) {
            groups.push(Object.assign({}, m, { bricks: null }, own));
            m.bricks.forEach(function (b) { bricks.push(Object.assign({}, b, { x: b.x + x, z: b.z + z, group: groups.length - 1 })); });
        };
        // the grid starts at 0 whatever the figures' places were
        const done = function () {
            const lo = function (a) { return Math.min.apply(null, bricks.map(function (b) { return b[a]; })); }, x0 = lo('x'), z0 = lo('z');
            bricks.forEach(function (b) { b.x -= x0; b.z -= z0; });
            const hi = function (a, w) { return Math.max.apply(null, bricks.map(function (b) { return b[a] + b[w]; })); };
            return { id: id, yaw: yaw || 0, w: hi('x', 'w'), d: hi('z', 'd'), groups: groups, bricks: bricks };
        };
        return { add: add, done: done };
    }
    // a diamond on a figure, at x, z on its layer y (4 x 4 studs): it belongs to the figure it stands on. What carries it, from layer firm up, is as hard as
    // the diamond itself: a hole in a roof is not enough, the walls have to go
    function gemOn(m, x, y, z, firm) {
        const over = function (a, b) { return a.x < b.x + b.w && b.x < a.x + a.w && a.z < b.z + b.d && b.z < a.z + a.d; };
        let row = [{ x: x, y: y, z: z, w: 4, d: 4, h: 4, shape: 'gem', color: K.gem, gem: 1, hard: 1 }];
        m.bricks.push(row[0]);
        while (row.length) {
            const next = m.bricks.filter(function (b) { return !b.hard && b.y >= firm && row.some(function (a) { return b.y + b.h === a.y && over(a, b); }); });
            next.forEach(function (b) { b.hard = 1; });
            row = next;
        }
        return m;
    }
    // the golden cup on its stone: 6 x 6 studs, eight layers
    function cup() {
        const b = [], add = function (x, y, z, w, d, h, color, own) { b.push(Object.assign({ x: x, y: y, z: z, w: w, d: d, h: h, shape: 'brick', color: color }, own)); };
        add(0, 0, 0, 6, 3, 1, K.stone); add(0, 0, 3, 6, 3, 1, K.stone);
        add(1, 1, 1, 2, 4, 1, K.stone2); add(3, 1, 1, 2, 4, 1, K.stone2);
        add(1, 2, 1, 4, 4, 1, K.gold2); add(2, 3, 2, 2, 2, 2, K.gold); add(1, 5, 1, 4, 4, 1, K.gold2);
        add(0, 6, 0, 6, 6, 2, K.gold, { keep: 1 });
        return { id: 'cup', w: 6, d: 6, margin: 8, lean: 1, give: 0.5, look: 0.5, bricks: b };
    }
    function taxi() { const m = C.car(); m.bricks.forEach(function (b) { if (b.color === K.paint) b.color = K.taxi; else if (b.color === K.paint2) b.color = K.taxi2; }); return m; }
    // a bridge, 44 x 8 studs: four pillars of stone and a road in two layers, laid across each other, with a low edge. Three spans that do not hold on to each
    // other: a span falls when a pillar under it goes
    function bridge() {
        const b = [], add = function (x, y, z, w, d, c) { b.push({ x: x, y: y, z: z, w: w, d: d, h: 1, shape: 'brick', color: c }); }, H = 8;
        [0, 12, 28, 40].forEach(function (x) {
            for (let y = 0; y < H; y++) for (let k = 0; k < 2; k++) if (y % 2) add(x, y, 1 + 3 * k, 4, 3, (y + k) % 3 ? K.stone : K.stone2); else add(x + 2 * k, y, 1, 2, 6, (y + k) % 3 ? K.stone : K.stone2);
        });
        for (let k = 0; k < 4; k++) [[0, 14], [14, 30], [30, 44]].forEach(function (c) { add(c[0], H, 2 * k, c[1] - c[0], 2, K.trunk); });
        for (let x = 0; x < 44; x += 2) add(x, H + 1, 0, 2, 8, x % 4 ? K.wall : K.wall2);
        [0, 7].forEach(function (z) { for (let x = 0; x < 44; x += 4) add(x, H + 2, z, 4, 1, K.roof); });
        return { id: 'bridge', w: 44, d: 8, margin: 2, look: 0.5, bricks: b };
    }
    // a tower, 8 x 8 studs and hollow, with battlements; it goes over as one piece, away from the ball
    function tower(h, color, color2) {
        const b = [], add = function (x, y, z, w, d, c) { b.push({ x: x, y: y, z: z, w: w, d: d, h: 1, shape: 'brick', color: c }); };
        for (let y = 0; y < h; y++) {
            const c = y % 5 === 3 ? color2 : color;
            [0, 6].forEach(function (k) { [0, 4].forEach(function (u) { if (y % 2) add(k, y, u, 2, 4, c); else add(u, y, k, 4, 2, c); }); });
            [0, 6].forEach(function (k) { if (y % 2) add(2, y, k, 4, 2, c); else add(k, y, 2, 2, 4, c); });
        }
        for (let k = 0; k < 4; k++) add(0, h, 2 * k, 8, 2, K.stone2);
        [0, 6].forEach(function (x) { [0, 6].forEach(function (z) { add(x, h + 1, z, 2, 2, color); }); });
        return { id: 'tower', w: 8, d: 8, margin: 3, lean: 1, topples: 0.9, look: 0.5, bricks: b };
    }
    // ---- the levels --------------------------------------------------------------------------------------------------------------------
    // key: what it is called where it is kept; balls, par: see above; smash: { id, n } the goal is n bricks of the figures with that id
    const LEVELS = [
        { key: 'b1', icon: '🏡', balls: 6, par: 3, build: function () {
            const s = scene('b1', 0.42);
            s.add(gemOn(C.house(), 4, 14, 6, 9), 0, 0);
            s.add(cup(), 32, -4);
            return s.done();
        } },
        { key: 'b2', icon: '🚕', balls: 5, par: 2, smash: { id: 'car', n: 75 }, build: function () {
            const s = scene('b2', 0.2);
            s.add(taxi(), 0, 0);
            s.add(cup(), 18, 1);
            s.add(taxi(), 28, 0);
            return s.done();
        } },
        { key: 'b3', icon: '🌉', balls: 7, par: 4, build: function () {
            const s = scene('b3', 0.12);
            s.add(gemOn(gemOn(bridge(), 5, 10, 2, 8), 35, 10, 2, 8), 0, 0);
            s.add(cup(), 19, -12);
            return s.done();
        } },
        { key: 'b4', icon: '🗼', balls: 7, par: 4, build: function () {
            const s = scene('b4', 0.15);
            s.add(gemOn(tower(11, '#e8674f', '#f6dfae'), 2, 12, 2, 11), 0, 4);
            s.add(cup(), 13, 0);
            s.add(gemOn(tower(17, '#5b8def', '#e8eefc'), 2, 18, 2, 17), 22, 10);
            s.add(gemOn(tower(13, '#57b86a', '#f6dfae'), 2, 14, 2, 13), 40, 2);
            return s.done();
        } },
        { key: 'b5', icon: '🏘️', balls: 9, par: 6, build: function () {
            const s = scene('b5', 0.3);
            s.add(gemOn(C.house(), 4, 14, 6, 9), 0, 12);
            s.add(gemOn(C.tree(), 8, 19, 8, 9), 32, 9);
            s.add(gemOn(C.car(), 5, 7, 1, 6), 0, 0);
            s.add(cup(), 25, -8);
            return s.done();
        } }
    ];
    // From farther away the ball lands less sure, whoever hits it: more balls, a higher par, and each hit reaches farther round it.
    // reach (brick-core.js blast): so many times the usual, so that a soft ball gets somewhere, and at most so many metres, so that a hard one does not take it all
    const FROM = { near: { balls: 0, par: 0, reach: { times: 1.35, most: 2.7 } }, middle: { balls: 1, par: 0, reach: { times: 1.45, most: 2.8 } }, far: { balls: 2, par: 1, reach: { times: 1.7, most: 3.2 } }, full: { balls: 4, par: 2, reach: { times: 2.1, most: 3.8 } } };
    // a level's own numbers from a distance (brick-core.js LEVELS): { balls, par, reach }
    function rules(level, from) { const f = FROM[from] || FROM.near; return { balls: level.balls + f.balls, par: level.par + f.par, reach: f.reach }; }
    const KEYS = LEVELS.map(function (l) { return l.key; });
    function get(key) { return LEVELS[KEYS.indexOf(key)] || null; }
    function next(key) { return KEYS[KEYS.indexOf(key) + 1] || null; }

    // How the level stands: { gems, taken, smashed, need, cup, done }. s: the structure (brick-core.js), standing: brick-sim.js
    function status(level, s, standing) {
        const o = { gems: 0, taken: 0, smashed: 0, need: level.smash ? level.smash.n : 0, cup: true, done: false };
        s.model.bricks.forEach(function (b, i) {
            if (b.gem) { o.gems++; if (!standing[i]) o.taken++; }
            if (b.keep && !standing[i]) o.cup = false;
            if (level.smash && s.groups[s.of[i]].id === level.smash.id && !standing[i]) o.smashed++;
        });
        o.done = level.smash ? o.smashed >= o.need : o.taken === o.gems;
        return o;
    }
    // is the level over after so many shots (r: its rules)
    function over(r, st, shots) { return st.done || shots >= r.balls; }
    // the stars, and what each is for: { stars, goal, par, cup }
    function result(r, st, shots) {
        const goal = st.done, par = goal && shots <= r.par, kept = goal && st.cup;
        return { stars: (goal ? 1 : 0) + (par ? 1 : 0) + (kept ? 1 : 0), goal: goal, par: par, cup: kept };
    }
    // What to aim at next, a point in the scene's metres: the nearest figure with a diamond left (or, on a level to smash, the one with the most left of it), low
    // down on its front where most of it still stands: what holds it up. which: this figure (its number), whatever is nearest
    const LOW = 2.6;
    function target(level, s, standing, which) {
        const left = s.groups.map(function () { return 0; }), want = s.groups.map(function (g) { return level.smash && g.id === level.smash.id; });
        s.of.forEach(function (k, i) { if (!standing[i]) return; left[k]++; if (!level.smash && s.model.bricks[i].gem) want[k] = true; });
        let on = which === undefined ? -1 : which;
        if (on < 0) s.groups.forEach(function (g, k) { if (want[k] && left[k] && (on < 0 || (level.smash ? left[k] > left[on] : g.cz < s.groups[on].cz))) on = k; });
        if (on < 0) return null;
        const low = s.boxes.map(function (q, i) { return i; }).filter(function (i) { return s.of[i] === on && standing[i] && s.boxes[i].cy < LOW; });
        let best = null;
        low.forEach(function (i) {
            const q = s.boxes[i];
            if (q.cy < 0.6) return;
            const near = low.filter(function (j) { return Math.abs(s.boxes[j].cx - q.cx) < 1.3 && Math.abs(s.boxes[j].cy - q.cy) < 1.3 && Math.abs(s.boxes[j].cz - q.cz) < 1.3; }).length;
            const n = near - 0.8 * (q.cz - s.groups[on].cz) - 0.15 * Math.abs(q.cx - s.groups[on].cx);
            if (!best || n > best.n) best = { n: n, group: on, x: q.cx, y: q.cy, z: q.cz - q.hz };
        });
        return best || { group: on, x: s.groups[on].cx, y: 1, z: s.groups[on].cz };
    }

    const api = { LEVELS: LEVELS, KEYS: KEYS, get: get, next: next, rules: rules, status: status, over: over, result: result, target: target };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    root.BrickLevels = api;
})(typeof window !== 'undefined' ? window : globalThis);
