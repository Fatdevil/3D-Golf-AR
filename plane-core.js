// ================================================================
//  FLYGJAKTEN / PLANE HUNT (window.PlaneCore) — the rules of the fourth kids' party game, no page needed.
//
//  Three toys hang in the air over the range at the same time, and go to pieces when the ball hits them (breakable.js): an airship, near and
//  large (1 point), an aeroplane (2, and 3 in the body: the body, the engine, the canopy, the propeller), and a helicopter, farthest away
//  and smallest to the eye (4, and 5 in the rotor). The player picks a safe shot or a hard one. Five shots each, taking turns; most points
//  wins. The players at one level share its three toys, so a helicopter that is taken is gone for the others; a toy that was hit is followed
//  by the next of its kind, one that was missed stays. Each level has its own three. Alone: for up to three stars.
//
//  The toys hang where the game's own shots pass (measured on the range: the swing meter's plan for `aim` metres is `up` metres high after
//  `dist` metres), so that the club and the power it suggests go through them, and in three directions, a kind in each (the round's id says
//  which), so that none hangs in the way of another.
//
//  What a shot did is worked out before the ball flies, from its whole path (plane-play.js); here it is only { target, part }, or a miss.
//  Turns and tokens as in Ballongjakt (balloon-core.js): exactly one result per finished shot, by the shot's token. Tested in
//  tests/test_plane_game.js.
// ================================================================
(function (root) {
    'use strict';

    const KINDS = ['ship', 'plane', 'heli'];
    // points for the parts named in best, and for any other part
    const TOYS = {
        ship:  { file: 'toon-airship', points: 1, bestPoints: 1, best: [] },
        plane: { file: 'toon-plane', points: 2, bestPoints: 3, best: ['body', 'cowl', 'canopy', 'prop', 'engine'] },
        heli:  { file: 'toon-helicopter', points: 4, bestPoints: 5, best: ['rotor'] }
    };
    // scale: of the model (they are 11, 9 and 8 m across as they are made); spots: [dist, up, aim]: metres from the tee along the ground, metres
    // over the tee, and where the shot through it comes down. Each kind has three places, taken in turn
    const LEVELS = {
        near:   { scale: { ship: 0.7, plane: 0.75, heli: 0.6 }, spots: { ship: [[18, 4.1, 25], [15, 4.5, 25], [21, 4.8, 30]], plane: [[24, 8.6, 40], [28, 7.8, 40], [25, 11.4, 50]], heli: [[35, 10.7, 50], [32, 6.2, 40], [40, 8.6, 50]] } },
        middle: { scale: { ship: 1.3, plane: 1.25, heli: 1.1 }, spots: { ship: [[40, 8.6, 50], [35, 10.7, 50], [42, 14.2, 60]], plane: [[48, 11.7, 60], [54, 7.5, 60], [53, 16.1, 75]], heli: [[60, 13.1, 75], [72, 18.6, 90], [68, 8, 75]] } },
        far:    { scale: { ship: 2.4, plane: 2.2, heli: 1.85 }, spots: { ship: [[72, 18.6, 90], [81, 11.7, 90], [77, 23, 110]], plane: [[88, 19.3, 110], [99, 12, 110], [91, 20, 130]], heli: [[104, 16.9, 130], [117, 10.3, 130], [110, 14, 130]] } }
    };
    const LEVEL_KEYS = ['near', 'middle', 'far'];
    const SHOTS_PER_PLAYER = 5, MAX_PLAYERS = 4;
    const SIDE = 16, SHIFT = [0, -1.5, 1.5];   // degrees between the three directions, and how a place differs from the one before
    // how near a piece the middle of the ball has to come, in metres of a toy at scale 1: to hit it, and to have gone close by
    const HIT = 0.75, CLOSE = 2.6;
    const STAR_POINTS = { near: [2, 6, 11], middle: [2, 6, 11], far: [2, 6, 10] };   // alone: one, two, three stars, of 25

    // which way each kind hangs at a level in this round: -1, 0 and 1 (left, middle, right), a kind in each
    function sides(id, level) {
        let h = 2166136261;
        (id + level).split('').forEach(function (c) { h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0; });
        h = (h ^ (h >>> 13)) >>> 0;
        const free = [-1, 0, 1], out = {};
        KINDS.forEach(function (k) { out[k] = free.splice(h % free.length, 1)[0]; h = Math.floor(h / 7); });
        return out;
    }
    // where a kind's toy number n hangs (they start over after the third), in the range frame, and the ground point to aim at
    function place(level, kind, n, side) {
        const L = LEVELS[level], q = L.spots[kind][n % L.spots[kind].length], a = (side * SIDE + SHIFT[n % 3]) * Math.PI / 180, s = Math.sin(a), c = Math.cos(a);
        return { kind: kind, along: q[0] * c, across: q[0] * s, up: q[1], dist: q[0], scale: L.scale[kind], aimAlong: q[2] * c, aimAcross: q[2] * s };
    }
    // the toy of that kind that is up now at a level
    function spot(state, level, kind) { return place(level, kind, state.air[level][kind], sides(state.id, level)[kind]); }
    // what a shot did, from how near it came to a toy: 'hit', 'close' or null
    function reach(d, scale) { return typeof d === 'number' && d <= HIT * scale ? 'hit' : typeof d === 'number' && d <= CLOSE * scale ? 'close' : null; }
    function pointsFor(kind, part) { const t = TOYS[kind]; return !t ? 0 : t.best.indexOf(part) >= 0 ? t.bestPoints : t.points; }

    // Which way a ball missed, from where it was (range frame a, and metres over the tee) when it had come as far out as the toy s (spot)
    function wrong(a, up, s) {
        const turn = Math.atan2(a.across, a.along) - Math.atan2(s.across, s.along), side = Math.sin(turn) * s.dist, high = up - s.up;
        return Math.abs(high) >= Math.abs(side) ? (high > 0 ? 'high' : 'low') : (side > 0 ? 'right' : 'left');
    }

    // A new round: 1-4 players, each { level }. first: the slot that hits first (a rematch lets the next player begin)
    function newRound(players, id, first) {
        const list = (Array.isArray(players) ? players : []).slice(0, MAX_PLAYERS).map(function (p, i) {
            return { slot: i, level: p && LEVELS[p.level] ? p.level : 'near', points: 0, hits: 0, shots: [] };
        });
        if (!list.length) return null;
        const air = {};   // how many of each kind have been shot down, at each level
        LEVEL_KEYS.forEach(function (l) { air[l] = { ship: 0, plane: 0, heli: 0 }; });
        return { id: String(id || ('f' + Date.now().toString(36))), players: list, air: air, shotsPerPlayer: SHOTS_PER_PLAYER, first: Math.max(0, Math.floor(first) || 0) % list.length, taken: 0, done: false };
    }
    function turn(state) { return !state || state.done ? null : (state.taken + state.first) % state.players.length; }
    function token(state) { return !state || state.done ? null : state.id + ':' + state.taken; }

    // The finished shot started with `tok` did `what`: { kind: 'hit', target, part }, { kind: 'close', target } or anything else
    // for a miss (a ball close by gives no points, but is told). Gives
    // { state, result } with the new state, or null (another turn's shot, or after the round: no result, the turn stays)
    function applyShot(state, tok, what) {
        if (!state || state.done || !tok || tok !== token(state)) return null;
        const pi = turn(state), of = what && TOYS[what.target] ? what.target : null, hit = !!(of && what.kind === 'hit' && what.part), close = !!(of && what.kind === 'close');
        const points = hit ? pointsFor(of, what.part) : 0, kind = hit ? 'hit' : close ? 'close' : 'miss';
        const s = Object.assign({}, state, { players: state.players.map(function (p) { return Object.assign({}, p, { shots: p.shots.slice() }); }) }), p = s.players[pi];
        p.shots.push({ kind: kind, target: hit || close ? of : null, part: hit ? what.part : null, points: points });
        p.points += points;
        if (hit) {
            p.hits++;
            s.air = Object.assign({}, state.air);
            s.air[p.level] = Object.assign({}, state.air[p.level]);
            s.air[p.level][of]++;
        }
        s.taken++;
        if (s.taken >= s.players.length * s.shotsPerPlayer) s.done = true;
        return { state: s, result: { player: pi, shot: p.shots.length, kind: kind, target: hit || close ? of : null, part: hit ? what.part : null, points: points, next: turn(s), done: s.done } };
    }
    function stars(points, level) { return (STAR_POINTS[level] || STAR_POINTS.near).filter(function (p) { return points >= p; }).length; }

    // The standings: by points, then by toys shot down; the winner (null for a draw or alone), and the stars alone
    function standings(state) {
        const P = state.players, cmp = function (a, b) { return P[b].points - P[a].points || P[b].hits - P[a].hits; };
        const order = P.map(function (p) { return p.slot; }).sort(function (a, b) { return cmp(a, b) || a - b; });
        return { order: order, winner: order.length > 1 && cmp(order[0], order[1]) !== 0 ? order[0] : null, stars: order.length === 1 ? stars(P[0].points, P[0].level) : null };
    }

    // The path of a ball that met something at path[i], in the physics' own coordinates (x, y on the ground, z up; vx, vy, vz; 5 ms a point):
    // the points up to there drawn over to the place that was hit (so that the ball is seen to meet it), then the ball glances off, falls,
    // bounces and lies still, at least until `last` seconds after the hit (the wreck comes down while the camera waits)
    function glance(path, i, at, ground, last) {
        const out = [], q = path[i], dx = at.x - q.x, dy = at.y - q.y, dz = at.z - q.z;
        for (let k = 0; k <= i; k++) {
            const p = path[k], u = i ? k / i : 1, e = u * u * u;   // the most near the end, nothing at the tee
            out.push(Object.assign({}, p, { x: p.x + dx * e, y: p.y + dy * e, z: p.z + dz * e }));
        }
        const DT = 0.005, end = Math.min(8, Math.max(0.6, last || 0));
        let x = at.x, y = at.y, z = at.z, vx = q.vx * 0.10, vy = q.vy * 0.10, vz = Math.max(1, q.vz * 0.1 + 1.5), phase = 'flight', t = q.time, still = 0;
        for (let n = 1; n * DT < end || (still < 0.2 && n * DT < 12); n++) {
            t += DT;
            const g = ground(x, y);
            if (phase !== 'roll') {
                vz -= 9.81 * DT; x += vx * DT; y += vy * DT; z += vz * DT;
                if (z <= g) { z = g; if (phase === 'flight') phase = 'bounce'; vz *= -0.35; vx *= 0.6; vy *= 0.6; if (vz < 0.4) { vz = 0; phase = 'roll'; } }
            } else {
                x += vx * DT; y += vy * DT; z = ground(x, y); vx *= 0.985; vy *= 0.985; still += DT;
            }
            out.push({ x: x, y: y, z: z, vx: vx, vy: vy, vz: phase === 'roll' ? 0 : vz, time: t, phase: phase });
        }
        return out;
    }

    const api = { LEVELS: LEVELS, LEVEL_KEYS: LEVEL_KEYS, SHOTS_PER_PLAYER: SHOTS_PER_PLAYER, MAX_PLAYERS: MAX_PLAYERS, KINDS: KINDS, TOYS: TOYS, HIT: HIT, CLOSE: CLOSE, STAR_POINTS: STAR_POINTS,
                  sides: sides, place: place, spot: spot, pointsFor: pointsFor, reach: reach, wrong: wrong, newRound: newRound, turn: turn, token: token, applyShot: applyShot, stars: stars, standings: standings, glance: glance };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    root.PlaneCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
