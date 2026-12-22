// ================================================================
//  FLYGJAKTEN / PLANE HUNT (window.PlaneCore) — the rules of the fourth kids' party game, no page needed.
//
//  A toy aeroplane hangs in the air over the range. Hit it with the ball while the ball flies and it goes to pieces (breakable.js): 3 points
//  in the body (the body, the engine, the canopy, the propeller), 2 in a wing, the tail or a wheel, 1 for a ball that goes close by. Five
//  shots each, taking turns; most points wins. Each player has their own planes at their own level: one that was hit is followed by the next
//  of the level's five, one that was missed stays, so that the next shot can be corrected. Alone: for up to three stars.
//
//  The planes hang where the game's own shots pass (measured on the range: the swing meter's plan for `aim` metres is `up` metres high after
//  `dist` metres), so that the club and the power it suggests go through them, and at heights that a launch monitor player reaches with one
//  club or another. They are larger the farther away they are.
//
//  What a shot did is worked out before the ball flies, from its whole path (plane-play.js); here it is only { part, d } or a miss. Turns
//  and tokens as in Ballongjakt (balloon-core.js): exactly one result per finished shot, by the shot's token. Tested in tests/test_plane_game.js.
// ================================================================
(function (root) {
    'use strict';

    // dist: metres from the tee along the ground, side: degrees to the right, up: metres over the tee, aim: where the shot through it comes down
    const LEVELS = {
        near:   { scale: 1.2, spots: [{ dist: 15, side: 0, up: 4.5, aim: 25 }, { dist: 20, side: -10, up: 4.8, aim: 30 }, { dist: 28, side: 9, up: 7.8, aim: 40 }, { dist: 24, side: -5, up: 3.8, aim: 30 }, { dist: 32, side: 6, up: 6.2, aim: 40 }] },
        middle: { scale: 1.9, spots: [{ dist: 35, side: 0, up: 10.7, aim: 50 }, { dist: 40, side: 9, up: 8.6, aim: 50 }, { dist: 48, side: -8, up: 11.7, aim: 60 }, { dist: 54, side: 5, up: 7.5, aim: 60 }, { dist: 60, side: -5, up: 13.1, aim: 75 }] },
        far:    { scale: 2.8, spots: [{ dist: 72, side: 0, up: 18.6, aim: 90 }, { dist: 81, side: -7, up: 11.7, aim: 90 }, { dist: 88, side: 7, up: 19.3, aim: 110 }, { dist: 99, side: -4, up: 12, aim: 110 }, { dist: 117, side: 5, up: 10.3, aim: 130 }] }
    };
    const LEVEL_KEYS = ['near', 'middle', 'far'];
    const SHOTS_PER_PLAYER = 5, MAX_PLAYERS = 4;
    const BODY = ['body', 'cowl', 'canopy', 'prop', 'engine'], POINTS = { body: 3, other: 2, close: 1 };
    // how near a piece the middle of the ball has to come, in metres of a plane at scale 1: to hit it, and to have gone close by
    const HIT = 0.5, CLOSE = 2.2;
    const STAR_POINTS = { near: [4, 7, 11], middle: [3, 7, 10], far: [3, 6, 9] };   // alone: one, two, three stars, of 15

    // a level's plane number k (they start over after the fifth): where it hangs, in the range frame, and the ground point to aim at
    function spot(level, k) {
        const L = LEVELS[level], s = L.spots[k % L.spots.length], a = s.side * Math.PI / 180;
        return { along: s.dist * Math.cos(a), across: s.dist * Math.sin(a), up: s.up, dist: s.dist, scale: L.scale, aimAlong: s.aim * Math.cos(a), aimAcross: s.aim * Math.sin(a) };
    }
    // the part that a shot reached, from how near it came to it: 'hit', 'close' or null
    function reach(d, scale) { return typeof d === 'number' && d <= HIT * scale ? 'hit' : typeof d === 'number' && d <= CLOSE * scale ? 'close' : null; }

    // Which way a ball missed, from where it was (range frame a, and metres over the tee) when it had come as far out as the plane s (spot)
    function wrong(a, up, s) {
        const turn = Math.atan2(a.across, a.along) - Math.atan2(s.across, s.along), side = Math.sin(turn) * s.dist, high = up - s.up;
        return Math.abs(high) >= Math.abs(side) ? (high > 0 ? 'high' : 'low') : (side > 0 ? 'right' : 'left');
    }

    // A new round: 1-4 players, each { level }. first: the slot that hits first (a rematch lets the next player begin)
    function newRound(players, id, first) {
        const list = (Array.isArray(players) ? players : []).slice(0, MAX_PLAYERS).map(function (p, i) {
            return { slot: i, level: p && LEVELS[p.level] ? p.level : 'near', plane: 0, points: 0, hits: 0, shots: [] };
        });
        if (!list.length) return null;
        return { id: String(id || ('f' + Date.now().toString(36))), players: list, shotsPerPlayer: SHOTS_PER_PLAYER, first: Math.max(0, Math.floor(first) || 0) % list.length, taken: 0, done: false };
    }
    function turn(state) { return !state || state.done ? null : (state.taken + state.first) % state.players.length; }
    function token(state) { return !state || state.done ? null : state.id + ':' + state.taken; }

    // The finished shot started with `tok` did `what`: { kind: 'hit', part }, { kind: 'close' } or anything else for a miss. Gives
    // { state, result } with the new state, or null (another turn's shot, or after the round: no result, the turn stays)
    function applyShot(state, tok, what) {
        if (!state || state.done || !tok || tok !== token(state)) return null;
        const pi = turn(state), hit = !!(what && what.kind === 'hit' && what.part), close = !!(what && what.kind === 'close');
        const points = hit ? (BODY.indexOf(what.part) >= 0 ? POINTS.body : POINTS.other) : close ? POINTS.close : 0;
        const s = Object.assign({}, state, { players: state.players.map(function (p) { return Object.assign({}, p, { shots: p.shots.slice() }); }) }), p = s.players[pi];
        p.shots.push({ plane: p.plane, kind: hit ? 'hit' : close ? 'close' : 'miss', part: hit ? what.part : null, points: points });
        p.points += points;
        if (hit) { p.hits++; p.plane++; }
        s.taken++;
        if (s.taken >= s.players.length * s.shotsPerPlayer) s.done = true;
        return { state: s, result: { player: pi, shot: p.shots.length, kind: hit ? 'hit' : close ? 'close' : 'miss', part: hit ? what.part : null, points: points, next: turn(s), done: s.done } };
    }
    function stars(points, level) { return (STAR_POINTS[level] || STAR_POINTS.near).filter(function (p) { return points >= p; }).length; }

    // The standings: by points, then by planes shot down; the winner (null for a draw or alone), and the stars alone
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

    const api = { LEVELS: LEVELS, LEVEL_KEYS: LEVEL_KEYS, SHOTS_PER_PLAYER: SHOTS_PER_PLAYER, MAX_PLAYERS: MAX_PLAYERS, BODY: BODY, POINTS: POINTS, HIT: HIT, CLOSE: CLOSE, STAR_POINTS: STAR_POINTS,
                  spot: spot, reach: reach, wrong: wrong, newRound: newRound, turn: turn, token: token, applyShot: applyShot, stars: stars, standings: standings, glance: glance };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    root.PlaneCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
