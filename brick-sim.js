// ================================================================
//  KLOSSKROSSEN: THE LOOSE BRICKS (window.BrickSim) — how bricks that have come loose fly, tumble, knock others loose and pile up.
//
//  Rapier (vendor/rapier, Apache 2.0, WebAssembly) does the rigid bodies. A brick that still stands is a fixed body, which costs next to
//  nothing; it becomes a moving one the moment the rules (brick-core.js) let go of it, so only what has been hit is worked out. A loose brick that
//  strikes a standing one hard knocks it out too, and after each change the rules are asked what no longer holds.
//
//  Everything is in the building's own local metres (brick-core.js box()), y up. No page and no three.js here: the same file runs in
//  tests/test_brick_game.js. create(RAPIER, structure, { ground, pads, budget }) with RAPIER after its init(); ground(x, z) is the ground's height there;
//  pads: the foundations it stands on (brick-core.js footing());
//  budget: no new step is begun when this many ms of the picture have gone (a slow phone then shows the fall slower, and the game does not stutter).
// ================================================================
(function (root) {
    'use strict';
    const C = typeof module !== 'undefined' && module.exports ? require('./brick-core.js') : root.BrickCore;

    const DT = 1 / 60, MAX_STEPS = 3;       // a slow machine shows the fall slower, never in ever longer frames
    const GAP = 0.006;                      // the bodies are this much smaller than the bricks, so that neighbours do not start inside each other
    const KNOCK = 9;                        // a strike this hard (the speed it takes from a 2 x 4 brick, m/s) knocks a standing brick out
    const FAR = 70, CELL = 2;               // the ground: a grid of this half size and cell, metres
    const DRAG = 0.02, DRAG_FROM = 10;      // the air brakes a brick faster than this (m/s): it loses DRAG x speed x speed a second (else the car's parts flew off the ground's edge)
    const SEAT = 0.25;                      // a loose brick this near its place still sits there, metres (settle)
    const FALL_WAIT = 0.12;                 // what loses its hold hangs a moment before it goes, seconds

    const TIRED = 5, DONE = 8;              // a loose brick that has only rocked about (under 2 m/s) for this long is held back, and then put to rest, seconds (a ridge squeezed against the ground rocked for ever)
    const BUSY = 5;                         // with this many bricks on their way the fall is not over (busy)
    const FUSE = 0.3;                       // from a tank being knocked loose until it goes off, seconds

    function create(R, s, opts) {
        const ground = (opts && opts.ground) || function () { return 0; }, rnd = (opts && opts.random) || Math.random;
        const cells = Math.round(FAR * 2 / CELL), row = cells + 1, H = new Float32Array(row * row);
        for (let a = 0; a < row; a++) for (let b = 0; b < row; b++) H[a * row + b] = ground(-FAR + a * CELL, -FAR + b * CELL);
        // the ground's height from the grid (the same surface the bodies meet, near enough)
        const groundAt = function (x, z) {
            const u = Math.min(cells - 1e-3, Math.max(0, (x + FAR) / CELL)), v = Math.min(cells - 1e-3, Math.max(0, (z + FAR) / CELL)), a = Math.floor(u), b = Math.floor(v), p = u - a, q = v - b;
            return (H[a * row + b] * (1 - q) + H[a * row + b + 1] * q) * (1 - p) + (H[(a + 1) * row + b] * (1 - q) + H[(a + 1) * row + b + 1] * q) * p;
        };
        let world = null, bodies = [], byCollider = new Map(), standing = [], events = null, acc = 0, time = 0, checkAt = Infinity, moved = 0, push = { x: 0, z: 1 }, hurt = [], fuses = [], spent = [], slow = [];   // push: the way the last hit went; fuses: the tanks about to go off ({ i, at }), spent: those that have been knocked loose
        const api = {};

        function shape(b, q) {
            // (side: a shape turned a quarter is the same one with x and z in each other's place)
            const side = !!C.SIDEWAYS[b.shape], form = C.SIDEWAYS[b.shape] || b.shape, hx = (side ? q.hz : q.hx) - GAP, hy = q.hy - GAP, hz = (side ? q.hx : q.hz) - GAP, pts = C.PROFILE[form];
            if (form === 'wheel') return R.ColliderDesc.cylinder(hz, Math.min(hx, hy)).setRotation({ x: side ? 0 : Math.SQRT1_2, y: 0, z: side ? Math.SQRT1_2 : 0, w: Math.SQRT1_2 });   // round, its axle along z (x)
            if (!pts) return R.ColliderDesc.cuboid(side ? hz : hx, hy, side ? hx : hz);
            const v = [];
            pts.forEach(function (p) { [-hx, hx].forEach(function (x) { if (side) v.push(p[0] * hz, p[1] * hy, x); else v.push(x, p[1] * hy, p[0] * hz); }); });
            return R.ColliderDesc.convexHull(new Float32Array(v));
        }
        function build() {
            if (world) world.free();
            if (events) events.free();
            world = new R.World({ x: 0, y: -9.81, z: 0 });
            world.timestep = DT;
            events = new R.EventQueue(true);
            byCollider = new Map(); acc = 0; time = 0; checkAt = Infinity; moved = 0; hurt = []; fuses = []; spent = []; slow = new Array(s.n).fill(0);   // (slow: for how long each loose brick has only rocked about)
            const vs = new Float32Array(row * row * 3), ix = [];
            for (let a = 0; a < row; a++) for (let b = 0; b < row; b++) vs.set([-FAR + a * CELL, H[a * row + b], -FAR + b * CELL], (a * row + b) * 3);
            for (let a = 0; a < cells; a++) for (let b = 0; b < cells; b++) { const k = a * row + b; ix.push(k, k + 1, k + row, k + row, k + 1, k + row + 1); }
            world.createCollider(R.ColliderDesc.trimesh(vs, new Uint32Array(ix)).setFriction(0.9).setRestitution(0.15));
            (opts && opts.pads || []).forEach(function (q) { world.createCollider(R.ColliderDesc.cuboid(q.hx, q.hy, q.hz).setTranslation(q.cx, q.cy, q.cz).setFriction(0.9).setRestitution(0.15)); });
            standing = new Array(s.n).fill(true);
            bodies = s.model.bricks.map(function (b, i) {
                const q = s.boxes[i], body = world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(q.cx, q.cy, q.cz).setLinearDamping(0.05).setAngularDamping(0.35));
                // a brick's mass is its units; a light material, so the forces below are in units x m/s per step
                const col = world.createCollider(shape(b, q).setMass(s.size[i]).setFriction(0.55).setRestitution(0.25).setActiveEvents(R.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(8 * KNOCK * 0.35 / DT), body);
                byCollider.set(col.handle, i);
                return body;
            });
        }
        function calm(i, along, round) { bodies[i].setLinearDamping(along); bodies[i].setAngularDamping(round); }
        function fresh(i) { if (slow[i] >= TIRED) calm(i, 0.05, 0.35); slow[i] = 0; }
        // one brick lets go, with a speed and a tumble (turn: the turning it shares with the others, when all of a figure tips over)
        function release(i, v, spin, turn) {
            if (!standing[i]) return false;
            standing[i] = false; hurt[s.of[i]] = true;   // (the figures the rules are asked about next)
            const b = bodies[i];
            b.setBodyType(R.RigidBodyType.Dynamic, true);
            b.setLinvel(v, true);
            b.setAngvel({ x: (rnd() - 0.5) * spin + (turn ? turn.x : 0), y: (rnd() - 0.5) * spin, z: (rnd() - 0.5) * spin + (turn ? turn.z : 0) }, true);
            checkAt = Math.min(checkAt, time + FALL_WAIT);
            if (s.model.bricks[i].tank && !spent[i]) { spent[i] = true; fuses.push({ i: i, at: time + FUSE }); }
            return true;
        }
        // a tank goes off where it is now: standing bricks near it are thrown out, the loose ones are thrown again, and another tank among them is next
        function goOff(i) {
            const p = bodies[i].translation(), at = { x: p.x, y: p.y, z: p.z };
            C.boom(s, standing, at, rnd).forEach(function (q) { release(q.i, q.v, 14); });
            for (let k = 0; k < s.n; k++) {
                if (standing[k]) continue;
                const o = bodies[k].translation(), v = k === i ? { x: 0, y: 14, z: 0 } : C.thrust(s, k, o.x - at.x, o.y - at.y, o.z - at.z, rnd);
                if (!v) continue;
                const was = bodies[k].linvel();   // (never more than twice: three pumps at once would send a brick off the range)
                if (bodies[k].isFixed()) continue;
                if (Math.hypot(was.x, was.y, was.z) < 14) bodies[k].setLinvel({ x: was.x + v.x * 0.6, y: was.y + v.y * 0.6, z: was.z + v.z * 0.6 }, true);
            }
            return at;
        }
        // Which way a tall house in a town goes over: towards the nearest house still standing within 60 degrees of the way it was hit, so that it takes that
        // one with it; null when there is none that near
        function towards(k) {
            const g = s.groups[k], up = s.groups.map(function () { return 0; });
            for (let i = 0; i < s.n; i++) if (standing[i]) up[s.of[i]]++;
            let best = null, near = 16;
            s.groups.forEach(function (o, j) {
                const x = o.cx - g.cx, z = o.cz - g.cz, d = Math.hypot(x, z);
                if (j !== k && d < near && up[j] > o.n * 0.3 && o.top > 2.9 && (x * push.x + z * push.z) / d > 0.5) { near = d; best = { x: x / d, z: z / d }; }
            });
            return best;
        }
        // the ball's hit, as BrickCore.flight() gave it: what it knocked loose goes (a brick already gone stays where it lies). How many went
        api.hit = function (h) {
            let n = 0, x = 0, z = 0;
            h.loose.forEach(function (q) { x += q.v.x; z += q.v.z; });
            const len = Math.hypot(x, z);
            if (len > 0.01) push = { x: x / len, z: z / len };
            h.loose.forEach(function (q) { const sp = Math.hypot(q.v.x, q.v.y, q.v.z); if (release(q.i, q.v, Math.min(24, 4 + sp))) n++; });
            return n;
        };
        function tick() {
            world.step(events);
            time += DT;
            const out = { hits: 0, hard: 0, fell: 0, group: -1, booms: [] };
            let gone = false;
            const due = fuses.filter(function (f) { return f.at <= time; });
            if (due.length) { fuses = fuses.filter(function (f) { return f.at > time; }); due.forEach(function (f) { out.booms.push(goOff(f.i)); }); gone = true; }
            events.drainContactForceEvents(function (e) {
                const f = e.maxForceMagnitude() * DT / 8, a = byCollider.get(e.collider1()), b = byCollider.get(e.collider2());   // f: m/s taken from a 2 x 4 brick
                out.hits++; out.hard = Math.max(out.hard, f);
                [[a, b], [b, a]].forEach(function (q) {
                    if (q[0] === undefined || q[1] === undefined || !standing[q[0]] || standing[q[1]] || f < KNOCK * s.groups[s.of[q[0]]].knock) return;
                    const v = bodies[q[1]].linvel();
                    release(q[0], { x: v.x * 0.4, y: v.y * 0.4 + 0.5, z: v.z * 0.4 }, 5); gone = true;
                });
            });
            if (time >= checkAt) {
                checkAt = Infinity;
                const asked = hurt;
                hurt = [];
                const aims = {};
                C.falling(s, standing, asked).forEach(function (q) {
                    // down, and a little out from the middle of the figure and the way it topples, so that a wall comes apart as it goes
                    const g = s.groups[s.of[q.i]], p = s.boxes[q.i], ox = p.cx - g.cx, oz = p.cz - g.cz, r = Math.hypot(ox, oz) || 1, up = p.cy / (g.top || 1);
                    out.fell++; out.group = s.of[q.i]; gone = true;
                    if (g.topples) {   // a tree: all of it over the same way, as one piece until it lands
                        if (s.whole && aims[s.of[q.i]] === undefined) aims[s.of[q.i]] = towards(s.of[q.i]);
                        const w = g.topples, d = aims[s.of[q.i]] || (q.tx || q.tz ? { x: q.tx, z: q.tz } : push);
                        release(q.i, { x: d.x * w * p.cy + (rnd() - 0.5) * 0.3, y: 0, z: d.z * w * p.cy + (rnd() - 0.5) * 0.3 }, 0.4, { x: d.z * w, z: -d.x * w });
                        return;
                    }
                    release(q.i, { x: ox / r * 0.8 + q.tx * 2.5 * up + (rnd() - 0.5) * 1.6, y: -0.5, z: oz / r * 0.8 + q.tz * 2.5 * up + (rnd() - 0.5) * 1.6 }, 2.5);
                });
            }
            // (a brick asleep on one that stood does not notice that it has gone, and would hang in the air)
            if (gone) bodies.forEach(function (b, i) { if (!standing[i] && !b.isFixed()) { fresh(i); b.wakeUp(); } });
            moved = 0;
            for (let i = 0; i < s.n; i++) {
                if (standing[i] || bodies[i].isFixed() || bodies[i].isSleeping()) continue;
                const p = bodies[i].translation(), v = bodies[i].linvel(), speed = Math.hypot(v.x, v.y, v.z);
                if (speed > 0.5) moved++;
                if (speed > 2) fresh(i);
                else { if (slow[i] < TIRED && slow[i] + DT >= TIRED) calm(i, 3, 8); slow[i] += DT; if (slow[i] >= DONE && speed < 1) bodies[i].sleep(); }   // (held back it still falls, at 3 m/s: none is put to rest in the air)
                if (speed > DRAG_FROM) { const k = 1 - DRAG * speed * DT; v.x *= k; v.y *= k; v.z *= k; bodies[i].setLinvel(v, true); }
                else if (speed < 0.6 && /^wheel/.test(s.model.bricks[i].shape)) bodies[i].setLinvel({ x: v.x * 0.95, y: v.y, z: v.z * 0.95 }, false);   // a wheel comes to a stop (it crept on for a minute, and the picture was worked out all that time)
                // through the ground (a fast brick between two steps) or off the ground's edge
                if (Math.abs(p.x) > FAR - 1 || Math.abs(p.z) > FAR - 1) {
                    if (p.y > groundAt(p.x, p.z) + 1) { const c = FAR - 1; bodies[i].setTranslation({ x: Math.max(-c, Math.min(c, p.x)), y: p.y, z: Math.max(-c, Math.min(c, p.z)) }, true); bodies[i].setLinvel({ x: 0, y: v.y, z: 0 }, true); }   // still in the air: straight down
                    else { bodies[i].setTranslation({ x: p.x, y: groundAt(p.x, p.z) + 0.2, z: p.z }, false); bodies[i].setBodyType(R.RigidBodyType.Fixed, false); }
                    continue;
                }
                const g = groundAt(p.x, p.z);
                if (p.y < g - 0.05) { bodies[i].setTranslation({ x: p.x, y: g + 0.3, z: p.z }, true); bodies[i].setLinvel({ x: v.x * 0.5, y: Math.abs(v.y) * 0.2, z: v.z * 0.5 }, true); }
            }
            return out;
        }
        // Moves everything dt seconds on. What happened: { hits, hard, fell, group, booms } (bricks striking something, the hardest strike in m/s, how many lost their hold and in which figure, where tanks went off)
        api.step = function (dt) {
            const sum = { hits: 0, hard: 0, fell: 0, group: -1, booms: [] };
            acc = Math.min(acc + dt, MAX_STEPS * DT);
            const until = opts && opts.budget ? performance.now() + opts.budget : Infinity;
            while (acc >= DT) { if (performance.now() > until) { acc = 0; break; } acc -= DT; const o = tick(); sum.hits += o.hits; sum.hard = Math.max(sum.hard, o.hard); sum.fell += o.fell; if (o.fell) sum.group = o.group; o.booms.forEach(function (p) { sum.booms.push(p); }); }
            return sum;
        };
        // When the fall is over: a brick that let go but still sits where it was built, on others that do, stands after all (a piece of wall that came
        // through it): the ball meets it, and it does not count as down. It stays as it lies; the next hit asks the rules about it again. How many.
        // None while the fall goes on: a brick that has only just let go is still in its place, and a stump of a falling tower would freeze there
        api.settle = function () {
            if (api.busy()) return 0;
            const home = standing.map(function (up, i) {
                if (up) return true;
                const p = bodies[i].translation(), q = bodies[i].rotation(), v = bodies[i].linvel(), b = s.boxes[i];
                return Math.hypot(p.x - b.cx, p.y - b.cy, p.z - b.cz) < SEAT && Math.abs(q.w) > 0.985 && Math.hypot(v.x, v.y, v.z) < 0.3;
            }), held = home.map(function (h, i) { return h && s.model.bricks[i].y === 0; }), todo = [];
            let n = 0;
            held.forEach(function (h, i) { if (h) todo.push(i); });
            while (todo.length) s.links[todo.pop()].forEach(function (j) { if (home[j] && !held[j]) { held[j] = true; todo.push(j); } });
            held.forEach(function (h, i) { if (h && !standing[i]) { standing[i] = true; bodies[i].setBodyType(R.RigidBodyType.Fixed, false); n++; } });
            return n;
        };
        api.standing = function () { return standing; };
        api.moving = function () { return fuses.length ? s.n : checkAt < Infinity ? Math.max(1, moved) : moved; };       // how many bricks are on their way somewhere
        api.busy = function () { return api.moving() >= BUSY; };
        api.asleep = function () { return !fuses.length && checkAt === Infinity && bodies.every(function (b, i) { return standing[i] || b.isSleeping() || b.isFixed(); }); };
        api.pose = function (i) { return { p: bodies[i].translation(), q: bodies[i].rotation() }; };
        api.awake = function (i) { return !standing[i] && !bodies[i].isFixed() && !bodies[i].isSleeping(); };
        api.rebuild = build;
        api.free = function () { if (world) world.free(); if (events) events.free(); world = events = null; bodies = []; };
        build();
        return api;
    }

    const api = { create: create };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    root.BrickSim = api;
})(typeof window !== 'undefined' ? window : globalThis);
