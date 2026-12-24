// ================================================================
//  KLOSSKROSSEN: THE LOOSE BRICKS (window.BrickSim) — how bricks that have come loose fly, tumble, knock others loose and pile up.
//
//  Rapier (vendor/rapier, Apache 2.0, WebAssembly) does the rigid bodies. A brick that still stands is a fixed body, which costs next to
//  nothing; it becomes a moving one the moment the rules (brick-core.js) let go of it, so only what has been hit is worked out. A loose brick that
//  strikes a standing one hard knocks it out too, and after each change the rules are asked what no longer holds.
//
//  Everything is in the building's own local metres (brick-core.js box()), y up. No page and no three.js here: the same file runs in
//  tests/test_brick_game.js. create(RAPIER, structure, { ground, budget }) with RAPIER after its init(); ground(x, z) is the ground's height there;
//  The dice are seeded (seed) and everything happens on the steps of the physics (shoot, done), never on the pictures: the same shots at the same bricks
//  do the same whatever the screen's speed. finish() works out the rest of a fall at once.
//  budget: no new step is begun when this many ms of the picture have gone (a slow phone then shows the fall slower, and the game does not stutter).
// ================================================================
(function (root) {
    'use strict';
    const C = typeof module !== 'undefined' && module.exports ? require('./brick-core.js') : root.BrickCore;

    const DT = 1 / 60, MAX_STEPS = 3;       // a slow machine shows the fall slower, never in ever longer frames
    const GAP = 0.006;                      // the bodies are this much smaller than the bricks, so that neighbours do not start inside each other
    const KNOCK = 9;                        // a strike this hard (the speed it takes from a 2 x 4 brick, m/s) knocks a standing brick out (a firm figure's: so many times as hard)
    const FAR = 70, CELL = 2;               // the ground: a grid of this half size and cell, metres
    const SEAT = 0.25;                      // a loose brick this near its place still sits there, metres (settle)
    const HOLD_MIN = 156, HOLD_MAX = 420;   // a shot is over when so many steps have gone since its last hit and the bricks lie (nearly) still, or at the latest here
    const GEM_DROP = 0.45;                  // a diamond breaks when it strikes something after it has come down by this share of its height (or when the shot is over)
    const FALL_WAIT = 0.12;                 // what loses its hold hangs a moment before it goes, seconds

    function create(R, s, opts) {
        const ground = (opts && opts.ground) || function () { return 0; }, free = (opts && opts.random) || Math.random;
        const cells = Math.round(FAR * 2 / CELL), row = cells + 1, H = new Float32Array(row * row);
        for (let a = 0; a < row; a++) for (let b = 0; b < row; b++) H[a * row + b] = ground(-FAR + a * CELL, -FAR + b * CELL);
        // the ground's height from the grid (the same surface the bodies meet, near enough)
        const groundAt = function (x, z) {
            const u = Math.min(cells - 1e-3, Math.max(0, (x + FAR) / CELL)), v = Math.min(cells - 1e-3, Math.max(0, (z + FAR) / CELL)), a = Math.floor(u), b = Math.floor(v), p = u - a, q = v - b;
            return (H[a * row + b] * (1 - q) + H[a * row + b + 1] * q) * (1 - p) + (H[(a + 1) * row + b] * (1 - q) + H[(a + 1) * row + b + 1] * q) * p;
        };
        let rnd = free;
        let gone = [], queue = [], ticks = 0, lastHit = -1, closed = true;   // gone: diamonds that are broken; queue: the ball's hits to come, each on its step; closed: no shot is being worked out
        const gems = s.model.bricks.map(function (b, i) { return b.gem ? i : -1; }).filter(function (i) { return i >= 0; });
        let world = null, bodies = [], byCollider = new Map(), standing = [], events = null, acc = 0, time = 0, checkAt = Infinity, moved = 0, tops = [], push = { x: 0, z: 1 };   // push: the way the last hit went; tops: where bricks have gone since the rules were last asked (BrickCore.falling)
        const api = {};

        function shape(b, q) {
            const hx = q.hx - GAP, hy = q.hy - GAP, hz = q.hz - GAP;
            let pts = null;
            if (b.shape === 'gem') return R.ColliderDesc.convexHull(new Float32Array(C.gemPoints(hx, hy, hz).reduce(function (a, p) { return a.concat(p); }, [])));
            if (b.shape === 'slopeF') pts = [[-1, -1], [-1, -0.7], [0, 1], [1, 1], [1, -1]];          // [z, y]: the slope at the front, flat behind it
            else if (b.shape === 'slopeB') pts = [[1, -1], [1, -0.7], [0, 1], [-1, 1], [-1, -1]];
            else if (b.shape === 'wheel') return R.ColliderDesc.cylinder(hz, Math.min(hx, hy)).setRotation({ x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 });   // round, its axle along z
            else if (b.shape === 'ridge') pts = [[-1, -1], [-1, -0.7], [0, 1], [1, -0.7], [1, -1]];
            if (!pts) return R.ColliderDesc.cuboid(hx, hy, hz);
            const v = [];
            pts.forEach(function (p) { v.push(-hx, p[1] * hy, p[0] * hz, hx, p[1] * hy, p[0] * hz); });
            return R.ColliderDesc.convexHull(new Float32Array(v));
        }
        function build() {
            if (world) world.free();
            if (events) events.free();
            world = new R.World({ x: 0, y: -9.81, z: 0 });
            world.timestep = DT;
            events = new R.EventQueue(true);
            byCollider = new Map(); acc = 0; time = 0; checkAt = Infinity; moved = 0;
            const vs = new Float32Array(row * row * 3), ix = [];
            for (let a = 0; a < row; a++) for (let b = 0; b < row; b++) vs.set([-FAR + a * CELL, H[a * row + b], -FAR + b * CELL], (a * row + b) * 3);
            for (let a = 0; a < cells; a++) for (let b = 0; b < cells; b++) { const k = a * row + b; ix.push(k, k + 1, k + row, k + row, k + 1, k + row + 1); }
            world.createCollider(R.ColliderDesc.trimesh(vs, new Uint32Array(ix)).setFriction(0.9).setRestitution(0.15));
            standing = new Array(s.n).fill(true); gone = new Array(s.n).fill(false);
            tops = s.units.map(function () { return 0; });
            queue = []; ticks = 0; lastHit = -1; closed = true;
            bodies = s.model.bricks.map(function (b, i) {
                const q = s.boxes[i], body = world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(q.cx, q.cy, q.cz).setLinearDamping(0.05).setAngularDamping(0.35));
                // a brick's mass is its studs; a light material, so the forces below are in studs x m/s per step
                const col = world.createCollider(shape(b, q).setMass(s.size[i]).setFriction(0.55).setRestitution(0.25).setActiveEvents(R.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(8 * KNOCK * 0.35 / DT), body);
                byCollider.set(col.handle, i);
                return body;
            });
        }
        function changed(i) { const b = s.model.bricks[i], u = s.unit[i]; tops[u] = Math.max(tops[u], b.y + b.h); }
        // one brick lets go, with a speed and a tumble (turn: the turning it shares with the others, when all of a figure tips over)
        function release(i, v, spin, turn) {
            if (!standing[i]) return false;
            standing[i] = false; changed(i);
            const b = bodies[i];
            b.setBodyType(R.RigidBodyType.Dynamic, true);
            b.setLinvel(v, true);
            b.setAngvel({ x: (rnd() - 0.5) * spin + (turn ? turn.x : 0), y: (rnd() - 0.5) * spin, z: (rnd() - 0.5) * spin + (turn ? turn.z : 0) }, true);
            checkAt = Math.min(checkAt, time + FALL_WAIT);
            return true;
        }
        // a diamond breaks: it is gone, out of the way of the others
        function crush(i, out) {
            if (gone[i]) return;
            const p = bodies[i].translation();
            gone[i] = true; standing[i] = false; changed(i);
            bodies[i].setEnabled(false);
            checkAt = Math.min(checkAt, time + FALL_WAIT);
            out.crushed.push({ i: i, at: { x: p.x, y: p.y, z: p.z } });
        }
        // The ball's hits in one flight (BrickCore.flight().hits), the first of them now and the others so many steps later as the ball needs to get there.
        // done() tells when all of it is over; the steps say what happened (struck, crushed, done)
        api.shoot = function (hits) {
            closed = false; lastHit = ticks;
            queue = queue.concat(hits.map(function (h) { return { at: ticks + Math.round((h.step - hits[0].step) * 0.005 / DT), h: h }; }));
        };
        api.done = function () { return closed; };
        api.since = function () { return closed ? 0 : (ticks - lastHit) * DT; };   // seconds since the last hit
        // the dice from here on (one seed for each shot)
        api.seed = function (n) { rnd = C.random(n); };
        api.gone = function (i) { return gone[i]; };
        // the rest of the fall at once, for at most ms milliseconds (then it is over as it stands)
        api.finish = function (ms) {
            const sum = blank(), until = performance.now() + (ms || Infinity);
            while (!closed) { add(sum, tick()); if (!closed && performance.now() > until) { while (queue.length) add(sum, strike()); close(sum); } }
            return sum;
        };
        function blank() { return { hits: 0, hard: 0, fell: 0, group: -1, struck: [], crushed: [], done: false }; }
        function add(sum, o) {
            sum.hits += o.hits; sum.hard = Math.max(sum.hard, o.hard); sum.fell += o.fell; if (o.fell) sum.group = o.group;
            sum.struck = sum.struck.concat(o.struck); sum.crushed = sum.crushed.concat(o.crushed); sum.done = sum.done || o.done;
        }
        // the next hit in the queue
        function strike(out) {
            out = out || blank();
            const h = queue.shift().h, n = api.hit(h);
            lastHit = ticks;
            out.struck.push({ hit: h, n: n });
            return out;
        }
        // The shot is over: what still sits in its place stands, a diamond that has come loose is broken, and nothing more is counted until the next shot
        function close(out) {
            api.settle();
            gems.forEach(function (i) { if (!standing[i]) crush(i, out); });
            checkAt = Infinity; closed = true; out.done = true;
        }
        // the ball's hit, as BrickCore.flight() gave it: what it knocked loose goes (a brick already gone stays where it lies). How many went
        api.hit = function (h) {
            let n = 0, x = 0, z = 0;
            h.loose.forEach(function (q) { x += q.v.x; z += q.v.z; });
            const len = Math.hypot(x, z) || 1;
            push = { x: x / len, z: z / len };
            h.loose.forEach(function (q) { const sp = Math.hypot(q.v.x, q.v.y, q.v.z); if (release(q.i, q.v, Math.min(24, 4 + sp))) n++; });
            return n;
        };
        function tick() {
            const out = blank(), idle = lastHit >= 0 && closed;   // idle: the shot is over, what still rolls about knocks nothing out
            ticks++;
            while (queue.length && queue[0].at < ticks) strike(out);
            world.step(events);
            time += DT;
            events.drainContactForceEvents(function (e) {
                const f = e.maxForceMagnitude() * DT / 8, a = byCollider.get(e.collider1()), b = byCollider.get(e.collider2());   // f: m/s taken from a 2 x 4 brick
                out.hits++; out.hard = Math.max(out.hard, f);
                if (idle) return;
                [a, b].forEach(function (i) { if (i !== undefined && s.model.bricks[i].gem && !standing[i] && !gone[i] && bodies[i].translation().y < s.boxes[i].cy * (1 - GEM_DROP)) crush(i, out); });
                if (f < KNOCK) return;
                [[a, b], [b, a]].forEach(function (q) {
                    if (q[0] === undefined || q[1] === undefined || !standing[q[0]] || standing[q[1]] || gone[q[1]] || s.model.bricks[q[0]].hard || f < KNOCK * s.groups[s.of[q[0]]].firm) return;
                    const v = bodies[q[1]].linvel();
                    release(q[0], { x: v.x * 0.4, y: v.y * 0.4 + 0.5, z: v.z * 0.4 }, 5);
                });
            });
            if (time >= checkAt) {
                checkAt = Infinity;
                const fell = C.falling(s, standing, tops);
                fell.forEach(function (q) {
                    // down, and a little out from the middle of the figure and the way it topples, so that a wall comes apart as it goes
                    const g = s.groups[s.of[q.i]], p = s.boxes[q.i], ox = p.cx - g.cx, oz = p.cz - g.cz, r = Math.hypot(ox, oz) || 1, up = p.cy / (g.top || 1);
                    out.fell++; out.group = s.of[q.i];
                    if (g.topples) {   // a tree: all of it over the same way, as one piece until it lands
                        const w = g.topples, d = q.tx || q.tz ? { x: q.tx, z: q.tz } : push;
                        release(q.i, { x: d.x * w * p.cy + (rnd() - 0.5) * 0.3, y: 0, z: d.z * w * p.cy + (rnd() - 0.5) * 0.3 }, 0.4, { x: d.z * w, z: -d.x * w });
                        return;
                    }
                    release(q.i, { x: ox / r * 0.8 + q.tx * 2.5 * up + (rnd() - 0.5) * 1.6, y: -0.5, z: oz / r * 0.8 + q.tz * 2.5 * up + (rnd() - 0.5) * 1.6 }, 2.5);
                });
                tops.fill(0);   // (what is left holds: the rules have just said so)
            }
            moved = 0;
            for (let i = 0; i < s.n; i++) {
                if (standing[i] || gone[i] || bodies[i].isSleeping()) continue;
                const p = bodies[i].translation(), v = bodies[i].linvel();
                if (v.x * v.x + v.y * v.y + v.z * v.z > 0.25) moved++;
                // through the ground (a fast brick between two steps) or off the ground's edge
                if (Math.abs(p.x) > FAR - 1 || Math.abs(p.z) > FAR - 1) { bodies[i].setTranslation({ x: p.x, y: groundAt(p.x, p.z) + 0.2, z: p.z }, false); bodies[i].setBodyType(R.RigidBodyType.Fixed, false); continue; }
                const g = groundAt(p.x, p.z);
                if (p.y < g - 0.05) { bodies[i].setTranslation({ x: p.x, y: g + 0.3, z: p.z }, true); bodies[i].setLinvel({ x: v.x * 0.5, y: Math.abs(v.y) * 0.2, z: v.z * 0.5 }, true); }
            }
            if (!closed) {
                if (!queue.length && (ticks - lastHit >= HOLD_MAX || ticks - lastHit >= HOLD_MIN && checkAt === Infinity && moved < 5)) close(out);
            }
            return out;
        }
        // Moves everything dt seconds on. What happened: { hits, hard, fell, group, struck, crushed, done } (bricks striking something, the hardest strike in
        // m/s, how many lost their hold and in which figure, the ball's hits [{ hit, n }], the diamonds that broke [{ i, at }], and whether the shot is over)
        api.step = function (dt) {
            const sum = blank();
            acc = Math.min(acc + dt, MAX_STEPS * DT);
            const until = opts && opts.budget ? performance.now() + opts.budget : Infinity;
            while (acc >= DT) { if (performance.now() > until) { acc = 0; break; } acc -= DT; add(sum, tick()); }
            return sum;
        };
        // When the fall is over: a brick that let go but still sits where it was built, on others that do, stands after all (a piece of wall that came
        // through it): the ball meets it, and it does not count as down. It stays as it lies; the next hit asks the rules about it again. How many
        api.settle = function () {
            const home = standing.map(function (up, i) {
                if (up) return true;
                if (gone[i]) return false;
                const p = bodies[i].translation(), q = bodies[i].rotation(), v = bodies[i].linvel(), b = s.boxes[i];
                return Math.hypot(p.x - b.cx, p.y - b.cy, p.z - b.cz) < SEAT && Math.abs(q.w) > 0.985 && Math.hypot(v.x, v.y, v.z) < 0.3;
            }), held = home.map(function (h, i) { return h && s.model.bricks[i].y === 0; }), todo = [];
            let n = 0;
            held.forEach(function (h, i) { if (h) todo.push(i); });
            while (todo.length) s.links[todo.pop()].forEach(function (j) { if (home[j] && !held[j]) { held[j] = true; todo.push(j); } });
            held.forEach(function (h, i) { if (h && !standing[i]) { standing[i] = true; tops[s.unit[i]] = s.layers; bodies[i].setBodyType(R.RigidBodyType.Fixed, false); n++; } });
            return n;
        };
        api.standing = function () { return standing; };
        api.moving = function () { return checkAt < Infinity ? Math.max(1, moved) : moved; };       // how many bricks are on their way somewhere
        api.asleep = function () { return closed && checkAt === Infinity && bodies.every(function (b, i) { return standing[i] || gone[i] || b.isSleeping() || b.isFixed(); }); };
        api.pose = function (i) { return { p: bodies[i].translation(), q: bodies[i].rotation() }; };
        api.awake = function (i) { return !standing[i] && !gone[i] && !bodies[i].isSleeping(); };
        api.rebuild = build;
        api.free = function () { if (world) world.free(); if (events) events.free(); world = events = null; bodies = []; };
        build();
        return api;
    }

    const api = { create: create };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    root.BrickSim = api;
})(typeof window !== 'undefined' ? window : globalThis);
