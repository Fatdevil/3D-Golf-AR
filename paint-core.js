// ================================================================
//  FÄRGKRIGET / PAINT WAR (window.PaintCore) — the rules of the second kids' party game, no page needed.
//
//  A field on the ground down the range, split in squares of one metre. The players share it: each shot that comes down on it (or near
//  enough that its splash reaches it) paints a round splash in the player's colour, over whatever colour was there, so a later shot can
//  take squares back. Five shots each, taking turns; most squares wins. Alone: as much of the field as possible, for up to three stars.
//  The field is chosen for the round (near, middle, far: where it lies and how big a splash is). On the near field a shot that flies too
//  far lands beyond it and paints nothing, so a player who hits far has no head start there: control counts, not length. A low, topped
//  shot that comes down a few metres out still paints on the near field (it starts 5 m from the tee).
//
//  Where the ball came down is given in the range frame of arcade-range-session.js (along: metres down the range, across: to the right),
//  the same point and the same turns as Ballongjakt (balloon-core.js): exactly one result per finished shot, by the shot's token; a shot
//  without a landing, another turn's or round's, or after the round gives none and the turn stays. Tested in tests/test_paint_war.js.
// ================================================================
(function (root) {
    'use strict';

    // along / across: the field's edges in metres; r: the splash's radius
    const LEVELS = {
        near:   { along: [5, 35],   across: [-12, 12], r: 5 },
        middle: { along: [15, 65],  across: [-16, 16], r: 7 },
        far:    { along: [40, 120], across: [-22, 22], r: 10 }
    };
    const LEVEL_KEYS = ['near', 'middle', 'far'];
    const SHOTS_PER_PLAYER = 5;
    const MAX_PLAYERS = 4;
    // alone: one, two, three stars at this much of the field. Five whole splashes side by side are 54, 48 and 45 % of the near, middle and
    // far field: each field has its own limits, at about the same share of what can be reached (28, 52 and 74 %)
    const STAR_PCT = { near: [15, 28, 40], middle: [13, 25, 36], far: [12, 23, 33] };

    function num(v) { return typeof v === 'number' && isFinite(v); }

    // The field of a level: its edges, the splash radius, and the number of squares down (nA) and across (nC)
    function field(level) {
        const L = LEVELS[level];
        if (!L) return null;
        return { level: level, along0: L.along[0], along1: L.along[1], across0: L.across[0], across1: L.across[1], r: L.r,
                 nA: L.along[1] - L.along[0], nC: L.across[1] - L.across[0] };
    }
    // the squares whose middle a splash at `land` covers (index i * nC + j: i down the range, j across), on the field only
    function splash(f, land, r) {
        if (!f || !land || !num(land.along) || !num(land.across)) return null;
        const rad = num(r) ? r : f.r, out = [];
        const i0 = Math.max(0, Math.floor(land.along - rad - f.along0)), i1 = Math.min(f.nA - 1, Math.ceil(land.along + rad - f.along0));
        const j0 = Math.max(0, Math.floor(land.across - rad - f.across0)), j1 = Math.min(f.nC - 1, Math.ceil(land.across + rad - f.across0));
        for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
            const a = f.along0 + i + 0.5, c = f.across0 + j + 0.5;
            if ((a - land.along) * (a - land.along) + (c - land.across) * (c - land.across) <= rad * rad) out.push(i * f.nC + j);
        }
        return out;
    }
    function onField(f, land) { return land.along >= f.along0 && land.along <= f.along1 && land.across >= f.across0 && land.across <= f.across1; }

    // A new round on one field for 1-4 players. first: the slot that hits first (the last shot cannot be painted over, so a rematch lets
    // the next player begin)
    function newRound(level, players, id, first) {
        const f = field(LEVELS[level] ? level : 'near');
        const n = Math.max(1, Math.min(MAX_PLAYERS, Math.floor(players) || 1));
        const list = [];
        for (let i = 0; i < n; i++) list.push({ slot: i, shots: [] });
        const grid = [];
        for (let k = 0; k < f.nA * f.nC; k++) grid.push(-1);
        return { id: String(id || ('p' + Date.now().toString(36))), level: f.level, players: list, grid: grid, shotsPerPlayer: SHOTS_PER_PLAYER, first: Math.max(0, Math.floor(first) || 0) % n, taken: 0, done: false };
    }
    function turn(state) { return !state || state.done ? null : (state.taken + (state.first || 0)) % state.players.length; }
    function token(state) { return !state || state.done ? null : state.id + ':' + state.taken; }

    // How many squares each player holds, and that as a share of the field (whole per cent)
    function coverage(state) {
        const cells = state.players.map(function () { return 0; });
        state.grid.forEach(function (o) { if (o >= 0 && o < cells.length) cells[o]++; });
        return cells.map(function (c) { return { cells: c, pct: Math.round(100 * c / state.grid.length) }; });
    }
    function stars(pct, level) { return (STAR_PCT[level] || STAR_PCT.near).filter(function (p) { return pct >= p; }).length; }

    // Where a splash of the player up gives the most: free squares count whole, another player's half (so the field fills up before the
    // players paint over each other), their own nothing. The nearest to the middle of the field when several are as good: the first shot's is
    // the middle. The aim of each turn: always the middle, a straight player painted the same splash five times.
    function bestSpot(state) {
        const pi = turn(state);
        if (pi === null) return null;
        const f = field(state.level), ma = (f.along0 + f.along1) / 2, mc = (f.across0 + f.across1) / 2, spots = [];
        for (let a = f.along0 + 1; a < f.along1; a++) for (let c = f.across0 + 1; c < f.across1; c++) spots.push({ along: a, across: c, d: Math.hypot(a - ma, c - mc) });
        spots.sort(function (x, y) { return x.d - y.d; });
        let best = null, most = -1;
        spots.forEach(function (s) {
            let v = 0;
            splash(f, s).forEach(function (k) { const o = state.grid[k]; if (o !== pi) v += o < 0 ? 1 : 0.5; });
            if (v > most) { most = v; best = { along: s.along, across: s.across }; }
        });
        return best;
    }

    // The finished shot started with `tok` came down at `land`: { state, result } with the new state, or null (no result, the turn stays)
    function applyShot(state, tok, land) {
        if (!state || state.done || tok !== token(state)) return null;
        const f = field(state.level), cells = splash(f, land);
        if (!cells) return null;
        const pi = turn(state);
        const s = { id: state.id, level: state.level, players: state.players.map(function (p) { return { slot: p.slot, shots: p.shots.slice() }; }),
                    grid: state.grid.slice(), shotsPerPlayer: state.shotsPerPlayer, first: state.first, taken: state.taken, done: state.done };
        let gained = 0, stolen = 0;
        cells.forEach(function (k) {
            const was = s.grid[k];
            if (was === pi) return;
            if (was >= 0) stolen++;
            gained++;
            s.grid[k] = pi;
        });
        s.players[pi].shots.push({ along: Math.round(land.along * 10) / 10, across: Math.round(land.across * 10) / 10, gained: gained, stolen: stolen });
        s.taken++;
        if (s.taken >= s.players.length * s.shotsPerPlayer) s.done = true;
        return { state: s, result: { player: pi, shot: s.players[pi].shots.length, gained: gained, stolen: stolen, splash: cells.length,
                                     onField: onField(f, land), outside: cells.length === 0, next: turn(s), done: s.done, coverage: coverage(s) } };
    }

    // The standings: the players by squares, the winner (null for a draw or a one-player round), and the stars of a one-player round
    function standings(state) {
        const cov = coverage(state);
        const order = state.players.map(function (p) { return p.slot; }).sort(function (a, b) { return cov[b].cells - cov[a].cells || a - b; });
        const winner = order.length > 1 && cov[order[0]].cells > cov[order[1]].cells ? order[0] : null;
        return { order: order, winner: winner, coverage: cov, stars: order.length === 1 ? stars(cov[0].pct, state.level) : null };
    }

    const api = { LEVELS: LEVELS, LEVEL_KEYS: LEVEL_KEYS, SHOTS_PER_PLAYER: SHOTS_PER_PLAYER, MAX_PLAYERS: MAX_PLAYERS, STAR_PCT: STAR_PCT,
                  field: field, splash: splash, newRound: newRound, turn: turn, token: token, coverage: coverage, stars: stars, bestSpot: bestSpot, applyShot: applyShot, standings: standings };
    root.PaintCore = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
