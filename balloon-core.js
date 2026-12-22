// ================================================================
//  BALLONGJAKT / BALLOON HUNT (window.BalloonCore) — the rules of the kids' party game, no page needed.
//
//  A ready arena: three big balloons down the range, each with a hit zone on the ground (a circle round the point under it). A player
//  picks a level (near, middle, far: where the balloons stand and how big their zones are), then the players take turns, one shot each,
//  five shots per player. A ball that first comes down inside a balloon's zone pops it: one, two or three stars (near, middle, far).
//  When a player has popped all three, all three come back (a new wave). Most stars wins.
//
//  Where the ball came down is given in the range frame (along: metres down the range from the tee, across: metres to the side), the
//  frame arcade-range-session.js works in (RangeSession.rangeFrame). The rule only needs that point, so the swing meter and a launch
//  monitor shot are judged the same way: both are flown by the game's ball flight, and the first ground contact of that flight counts.
//
//  Turns: exactly one result per finished shot. applyShot takes the shot's token (the round and the shot number it was started for); a
//  shot without a landing, a shot started for another turn or another round, or a shot after the round is over gives no result and the
//  turn stays where it is. A playable shot uses up the turn whatever it was (topped, thin, estimated spin): this is a party game.
//  Tested in tests/test_balloon_hunt.js.
// ================================================================
(function (root) {
    'use strict';

    // Each level: three balloons, near to far, a little to either side. along/across in metres; r: the hit zone's radius. The zones are
    // big and stand well apart (at least MIN_GAP metres between two zones' edges), so a ball near one zone is never also near another:
    // which balloon should have popped is never in doubt, even where the game's ball flight for short shots is not yet checked.
    const LEVELS = {
        near:   [{ along: 12, across: -6, r: 4 },  { along: 24, across: 6, r: 5 },  { along: 36, across: -4, r: 6 }],
        middle: [{ along: 30, across: -9, r: 6 },  { along: 50, across: 9, r: 7 },  { along: 70, across: -6, r: 8 }],
        far:    [{ along: 60, across: -14, r: 9 }, { along: 90, across: 12, r: 10 }, { along: 120, across: -8, r: 12 }]
    };
    const LEVEL_KEYS = ['near', 'middle', 'far'];
    const COLORS = ['#ef4444', '#facc15', '#3b82f6'];
    const POINTS = [1, 2, 3];
    const SHOTS_PER_PLAYER = 5;
    const MAX_PLAYERS = 4;
    const MIN_GAP = 3;

    function num(v) { return typeof v === 'number' && isFinite(v); }

    // ---- an arena of one's own (the map editor, balloon-editor.js) -------------------------------------------------------------------
    // Three balloons anywhere on the range within ARENA, each zone's radius from its distance (radiusAt: a farther balloon is bigger, as on
    // the ready levels), never over the tee (the zone's near edge at least TEE_CLEAR metres out) and never closer than MIN_GAP metres to
    // another zone. Stored as { v: 1, targets: [{ along, across }, x3] }; stars go by distance (nearest one star, farthest three).
    const ARENA = { along: [10, 140], across: [-30, 30] };
    const TEE_CLEAR = 5;
    function radiusAt(along) { return Math.min(12, Math.max(4, Math.round((3 + 0.08 * along) * 2) / 2)); }
    // Why a balloon cannot stand at pos ({ along, across }) with the others (points; index i is the one moved), or null when it can:
    // outside (off the arena), tee (its zone reaches the tee), close (its zone comes within MIN_GAP of another's)
    function checkPlacement(points, i, pos) {
        if (!pos || !num(pos.along) || !num(pos.across)) return 'outside';
        if (pos.along < ARENA.along[0] || pos.along > ARENA.along[1] || pos.across < ARENA.across[0] || pos.across > ARENA.across[1]) return 'outside';
        const r = radiusAt(pos.along);
        if (pos.along - r < TEE_CLEAR) return 'tee';
        for (let k = 0; k < (points || []).length; k++) {
            if (k === i || !points[k]) continue;
            if (Math.hypot(pos.along - points[k].along, pos.across - points[k].across) - r - radiusAt(points[k].along) < MIN_GAP) return 'close';
        }
        return null;
    }
    // A stored arena as it may be used, or null: three balloons, each where it can stand (an older or edited copy that breaks a rule is not used)
    function normalizeArena(o) {
        const t = o && Array.isArray(o.targets) ? o.targets : null;
        if (!t || t.length !== 3) return null;
        const pts = t.map(function (p) { return p && num(p.along) && num(p.across) ? { along: Math.round(p.along * 10) / 10, across: Math.round(p.across * 10) / 10 } : null; });
        if (pts.some(function (p) { return !p; })) return null;
        if (pts.some(function (p, i) { return checkPlacement(pts, i, p); })) return null;
        return { v: 1, targets: pts };
    }
    // The balloons of an arena, near first, as targets(level) gives them
    function arenaTargets(arena) {
        const a = normalizeArena(arena);
        if (!a) return null;
        return a.targets.slice().sort(function (x, y) { return x.along - y.along; }).map(function (p, i) {
            return { index: i, along: p.along, across: p.across, r: radiusAt(p.along), points: POINTS[i], color: COLORS[i] };
        });
    }
    // A ready level as an arena to start building from (its balloons where they stand)
    function presetArena(level) {
        const L = LEVELS[level] || LEVELS.near;
        return { v: 1, targets: L.map(function (t) { return { along: t.along, across: t.across }; }) };
    }

    // The balloons of a level, near first: where, how big a zone, how many stars and which colour
    function targets(level) {
        const L = LEVELS[level];
        if (!L) return null;
        return L.map(function (t, i) { return { index: i, along: t.along, across: t.across, r: t.r, points: POINTS[i], color: COLORS[i] }; });
    }

    // Which balloon a ball that came down at `land` ({ along, across }) pops. Only a balloon still up can pop; when (on a level of one's own)
    // two zones should overlap, the one whose centre is nearest relative to its size pops. Also the nearest balloon still up and how far
    // outside its zone the ball came down (0 inside), for the "close!" message. null when there is no landing.
    function judge(ts, popped, land) {
        if (!Array.isArray(ts) || !land || !num(land.along) || !num(land.across)) return null;
        let hit = null, hitRel = Infinity, nearest = null, nearestOut = Infinity;
        ts.forEach(function (t, i) {
            if (popped && popped[i]) return;
            const d = Math.hypot(land.along - t.along, land.across - t.across);
            if (d <= t.r && d / t.r < hitRel) { hit = i; hitRel = d / t.r; }
            const out = Math.max(0, d - t.r);
            if (out < nearestOut) { nearest = i; nearestOut = out; }
        });
        return { hit: hit, nearest: nearest, miss: hit === null && nearest !== null ? nearestOut : 0 };
    }

    // A new round: 1-4 players, each with a level, or 'custom' with an arena of one's own ({ level: 'custom', arena }). Each player keeps the
    // balloons of the round (targets), so a later change to the arena never moves them mid-round. id: the round's own id (so that a shot
    // from an earlier round never counts in this one). first: the slot that hits first (a rematch lets the next player begin)
    function newRound(players, id, first) {
        const list = (Array.isArray(players) ? players : []).slice(0, MAX_PLAYERS).map(function (p, i) {
            const own = p && p.level === 'custom' ? arenaTargets(p.arena) : null;
            const level = own ? 'custom' : (p && LEVELS[p.level] ? p.level : 'near');
            return { slot: i, level: level, targets: own || targets(level), stars: 0, pops: 0, popped: [false, false, false], wave: 1, shots: [] };
        });
        if (!list.length) return null;
        return { id: String(id || ('b' + Date.now().toString(36))), players: list, shotsPerPlayer: SHOTS_PER_PLAYER, first: Math.max(0, Math.floor(first) || 0) % list.length, taken: 0, done: false };
    }
    // whose turn it is (the players take one shot each in turn), or null when the round is over
    function turn(state) {
        if (!state || state.done) return null;
        return (state.taken + (state.first || 0)) % state.players.length;
    }
    // the shot number of the turn now: a shot started now carries it, and only that shot's landing counts
    function token(state) {
        if (!state || state.done) return null;
        return state.id + ':' + state.taken;
    }
    function clone(o) { return JSON.parse(JSON.stringify(o)); }

    // The finished shot started with `tok` came down at `land`. Returns { state, result } with the new state, or null when the shot gives
    // no result (no landing, another turn's or round's shot, the round over): then the turn stays where it is.
    function applyShot(state, tok, land) {
        if (!state || state.done || tok !== token(state)) return null;
        const pi = turn(state), p0 = state.players[pi];
        const ts = p0.targets || targets(p0.level), j = judge(ts, p0.popped, land);
        if (!j) return null;
        const s = clone(state), p = s.players[pi];
        const stars = j.hit !== null ? ts[j.hit].points : 0;
        let newWave = false;
        if (j.hit !== null) {
            p.popped[j.hit] = true;
            p.pops++;
            p.stars += stars;
            if (p.popped.every(Boolean)) { p.popped = [false, false, false]; p.wave++; newWave = true; }
        }
        p.shots.push({ along: Math.round(land.along * 10) / 10, across: Math.round(land.across * 10) / 10, hit: j.hit, stars: stars });
        s.taken++;
        if (s.taken >= s.players.length * s.shotsPerPlayer) s.done = true;
        return { state: s, result: { player: pi, shot: p.shots.length, hit: j.hit, stars: stars, nearest: j.nearest, miss: j.miss, newWave: newWave,
                                     next: turn(s), done: s.done } };
    }

    // The standings once the round is over: the players by stars (then pops), and the winner, or null for a draw or a one-player round
    function standings(state) {
        if (!state) return null;
        const order = state.players.slice().sort(function (a, b) { return b.stars - a.stars || b.pops - a.pops || a.slot - b.slot; });
        let winner = null;
        if (order.length > 1 && (order[0].stars > order[1].stars || (order[0].stars === order[1].stars && order[0].pops > order[1].pops))) winner = order[0].slot;
        return { order: order.map(function (p) { return p.slot; }), winner: winner };
    }

    // Whether a level's zones stand well apart (at least MIN_GAP metres between any two zones' edges): checked in the tests for every level
    function wellApart(ts) {
        for (let i = 0; i < ts.length; i++) for (let k = i + 1; k < ts.length; k++) {
            if (Math.hypot(ts[i].along - ts[k].along, ts[i].across - ts[k].across) - ts[i].r - ts[k].r < MIN_GAP) return false;
        }
        return true;
    }

    const api = { LEVELS: LEVELS, LEVEL_KEYS: LEVEL_KEYS, COLORS: COLORS, POINTS: POINTS, SHOTS_PER_PLAYER: SHOTS_PER_PLAYER, MAX_PLAYERS: MAX_PLAYERS, MIN_GAP: MIN_GAP,
                  ARENA: ARENA, TEE_CLEAR: TEE_CLEAR, radiusAt: radiusAt, checkPlacement: checkPlacement, normalizeArena: normalizeArena, arenaTargets: arenaTargets, presetArena: presetArena,
                  targets: targets, judge: judge, newRound: newRound, turn: turn, token: token, applyShot: applyShot, standings: standings, wellApart: wellApart };
    root.BalloonCore = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
