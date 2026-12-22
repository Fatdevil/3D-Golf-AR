// ================================================================
//  NÄRMAST FLAGGAN / CLOSEST TO THE PIN (window.PinCore) — the rules of the third kids' party game, no page needed.
//
//  Five flags down the range, one at a time, the same flag for everyone. Each player has one shot at each flag. Three rings round it give
//  3, 2 and 1 points from the middle out, and when all have hit, the nearest gets 2 points more, also when nobody reached a ring (so there
//  is always something to win). Most points wins. Alone: the rings only, 15 points at most, for up to three stars.
//  Who hits first moves on one player with each flag: the last to hit knows what there is to beat.
//  The level is chosen for the round (near, middle, far). Its five distances are always the same, so that a record compares; their order and
//  how far to the side the flags stand come from the round's id.
//
//  Where the ball came down is given in the range frame of arcade-range-session.js (along: metres down the range, across: to the right), the
//  same point and the same kind of turns as Ballongjakt (balloon-core.js): exactly one result per finished shot, by the shot's token; a shot
//  without a landing, another turn's or round's, or after the round gives none and the turn stays. Tested in tests/test_pin_game.js.
// ================================================================
(function (root) {
    'use strict';

    // dist: the flags' distances down the range in metres; side: the most a flag stands to the side
    const LEVELS = {
        near:   { dist: [12, 17, 22, 27, 32],    side: 6 },
        middle: { dist: [35, 45, 55, 65, 75],    side: 12 },
        far:    { dist: [70, 85, 100, 115, 130], side: 18 }
    };
    const LEVEL_KEYS = ['near', 'middle', 'far'];
    const FLAGS = 5, MAX_PLAYERS = 4, RING_POINTS = [3, 2, 1], NEAREST = 2;
    // alone: one, two, three stars, of 15 points. A longer shot scatters more than the rings grow, so the limits are lower farther out
    const STAR_POINTS = { near: [4, 7, 10], middle: [3, 6, 9], far: [2, 5, 8] };

    function num(v) { return typeof v === 'number' && isFinite(v); }
    // the outer ring's radius follows the distance, as Ballongjakt's zones do: 5 m at the nearest flag, 21 m at the farthest
    function radiusAt(along) { return Math.round((3 + along * 0.14) * 2) / 2; }

    // numbers 0-1 that always come out the same for the same text
    function random(text) {
        let h = 2166136261;
        for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
        return function () {
            h = (h + 0x6D2B79F5) | 0;
            let t = Math.imul(h ^ (h >>> 15), 1 | h);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }
    // the round's flags: the level's distances shuffled, each somewhere across
    function flags(level, id) {
        const L = LEVELS[level], rnd = random(String(id)), d = L.dist.slice();
        for (let i = d.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)), t = d[i]; d[i] = d[j]; d[j] = t; }
        return d.map(function (a) { return { along: a, across: Math.round((rnd() * 2 - 1) * L.side), r: radiusAt(a) }; });
    }

    // A new round for 1-4 players. first: the slot that hits first at the first flag (a rematch lets the next player begin)
    function newRound(level, players, id, first) {
        const lv = LEVELS[level] ? level : 'near', n = Math.max(1, Math.min(MAX_PLAYERS, Math.floor(players) || 1)), list = [];
        const rid = String(id || ('n' + Date.now().toString(36)));
        for (let i = 0; i < n; i++) list.push({ slot: i, points: 0, nearest: 0, shots: [] });
        return { id: rid, level: lv, flags: flags(lv, rid), players: list, first: Math.max(0, Math.floor(first) || 0) % n, taken: 0, done: false };
    }
    function flagNo(state) { return Math.min(FLAGS - 1, Math.floor(state.taken / state.players.length)); }
    function turn(state) {
        if (!state || state.done) return null;
        const n = state.players.length;
        return (state.first + flagNo(state) + state.taken % n) % n;
    }
    function token(state) { return !state || state.done ? null : state.id + ':' + state.taken; }
    function ringPoints(flag, d) {
        for (let i = 0; i < RING_POINTS.length; i++) if (d <= flag.r * (i + 1) / RING_POINTS.length) return RING_POINTS[i];
        return 0;
    }
    // the best shot so far at flag k: { d, players } (more than one when they are as near), or null before the first
    function best(state, k) {
        let d = Infinity, who = [];
        state.players.forEach(function (p) {
            const s = p.shots[k];
            if (!s) return;
            if (s.d < d) { d = s.d; who = [p.slot]; } else if (s.d === d) who.push(p.slot);
        });
        return who.length ? { d: d, players: who } : null;
    }

    // The finished shot started with `tok` came down at `land`: { state, result } with the new state, or null (no result, the turn stays)
    function applyShot(state, tok, land) {
        if (!state || state.done || tok !== token(state) || !land || !num(land.along) || !num(land.across)) return null;
        const pi = turn(state), k = flagNo(state), flag = state.flags[k];
        // to the decimetre, as it is shown: two shots that read the same are as near
        const d = Math.round(Math.hypot(land.along - flag.along, land.across - flag.across) * 10) / 10, points = ringPoints(flag, d), was = best(state, k);
        const s = Object.assign({}, state, { players: state.players.map(function (p) { return { slot: p.slot, points: p.points, nearest: p.nearest, shots: p.shots.slice() }; }) });
        s.players[pi].shots.push({ along: Math.round(land.along * 10) / 10, across: Math.round(land.across * 10) / 10, d: d, points: points });
        s.players[pi].points += points;
        s.taken++;
        // all have hit at this flag: the nearest gets the extra points (every one of them when several are as near)
        let nearest = null;
        if (s.players.length > 1 && s.taken % s.players.length === 0) {
            nearest = best(s, k).players;
            nearest.forEach(function (i) { s.players[i].points += NEAREST; s.players[i].nearest++; });
        }
        if (s.taken >= s.players.length * FLAGS) s.done = true;
        return { state: s, result: { player: pi, flag: k, d: d, points: points, leads: !was || d < was.d, nearest: nearest, next: turn(s), done: s.done } };
    }
    function stars(points, level) { return (STAR_POINTS[level] || STAR_POINTS.near).filter(function (p) { return points >= p; }).length; }

    // The standings: the players by points, then by the flags they were nearest at; the winner (null for a draw or alone), and the stars alone
    function standings(state) {
        const P = state.players, cmp = function (a, b) { return P[b].points - P[a].points || P[b].nearest - P[a].nearest; };
        const order = P.map(function (p) { return p.slot; }).sort(function (a, b) { return cmp(a, b) || a - b; });
        return { order: order, winner: order.length > 1 && cmp(order[0], order[1]) !== 0 ? order[0] : null, stars: order.length === 1 ? stars(P[0].points, state.level) : null };
    }

    const api = { LEVELS: LEVELS, LEVEL_KEYS: LEVEL_KEYS, FLAGS: FLAGS, MAX_PLAYERS: MAX_PLAYERS, RING_POINTS: RING_POINTS, NEAREST: NEAREST, STAR_POINTS: STAR_POINTS,
                  radiusAt: radiusAt, flags: flags, newRound: newRound, flagNo: flagNo, turn: turn, token: token, best: best, applyShot: applyShot, stars: stars, standings: standings };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    root.PinCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
