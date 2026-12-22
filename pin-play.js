// ================================================================
//  NÄRMAST FLAGGAN ON THE PRACTICE RANGE (window.PinPlay) — the third kids' game as it is played, on top of the ready practice range.
//
//  Opened from the hub's Games card: arcade.html?autorun=new_build&mode=range&template=flat&practice=1&play=1&game=pin. The cards, the bar,
//  the words and the hand-over of each shot are minigame-shell.js; the rules are pin-core.js.
//  Here: the flag up now with its three rings on the ground, its distance and the shot to beat over it, a ball in the player's colour where
//  each shot at it came down, what the shot did, the aim at the flag, the points on the bar, and the result card. The game's shots are not
//  booked in the range session, the shot bank or the bag.
// ================================================================
(function (root) {
    'use strict';
    if (typeof document === 'undefined') return;
    const C = root.PinCore, S = root.MiniGameShell;
    if (!C || !S) return;
    const TXT = {
        sv: { title: 'Närmast flaggan', intro: 'Fem flaggor, ett slag var på varje. Ringarna ger 3, 2 och 1 poäng, och den som landar närmast får 2 till.',
              introOne: 'Fem flaggor, ett slag på varje. Ringarna ger 3, 2 och 1 poäng. Hur många poäng kan du få?',
              dist: 'Avstånd', level: { near: 'Nära', middle: 'Mellan', far: 'Långt' }, flag: 'flagga {i}/{n}', p: '{n} p', gain: '{d} +{n} 🎯', miss: '{d} från flaggan', lead: 'Närmast! ',
              best: 'närmast {d}', nearest: '{p} närmast! +{n}', shared: 'Lika nära! +{n} var', points: 'poäng', times: 'närmast {n} av {k}', confirmQuit: 'Avsluta Närmast flaggan?', next: 'nästa stjärna vid {p} poäng' },
        en: { title: 'Closest to the Pin', intro: 'Five flags, one shot each at every flag. The rings give 3, 2 and 1 points, and the nearest gets 2 more.',
              introOne: 'Five flags, one shot at each. The rings give 3, 2 and 1 points. How many can you get?',
              dist: 'Distance', level: { near: 'Near', middle: 'Middle', far: 'Far' }, flag: 'flag {i}/{n}', p: '{n} pts', gain: '{d} +{n} 🎯', miss: '{d} from the flag', lead: 'Closest! ',
              best: 'closest {d}', nearest: '{p} is closest! +{n}', shared: 'As close! +{n} each', points: 'points', times: 'closest at {n} of {k}', confirmQuit: 'Quit Closest to the Pin?', next: 'next star at {p} points' }
    };
    const PCOL = S.PCOL, fill = S.fill, pname = S.pname;
    function L() { return TXT[S.lang()]; }

    let state = null, setup = S.loadSetup('pin', C.LEVEL_KEYS), first = 0, best = null, shown = null, tee = null, group = null, sign = null, marks = [];

    const api = { TXT: TXT };
    api.on = function () { return S.GAME === 'pin'; };
    api.active = function () { return !!(api.on() && state && !state.done); };
    api.state = function () { return state ? JSON.parse(JSON.stringify(state)) : null; };
    api.token = function () { return api.active() ? C.token(state) : null; };
    api.ready = function () { return S.ready(); };

    // ---- the flag in 3D -----------------------------------------------------------------------------------
    function clear() { if (group) group.children.slice().forEach(S.discard); sign = null; marks = []; }
    function flagNow() { return state.flags[C.flagNo(state)]; }
    // a flag's height, big enough to read from the tee: it grows with the distance
    function height(f) { return 3 + f.along * 0.075; }
    function build() {
        const sc = S.sceneRef(), THREE = root.THREE;
        if (!sc || !THREE || !tee || !state || state.done) return;
        if (!group) { group = new THREE.Group(); group.name = 'pin-game'; sc.add(group); }
        clear();
        const f = flagNow(), w = S.world(tee, f.along, f.across), y = S.groundY(w.x, w.z, tee.y), c = { x: w.x, y: y, z: w.z }, h = height(f);
        // the rings on the ground, following it: a target in red and white (no player's colour), a white edge that is seen from the tee
        const edge = Math.max(0.2, f.along * 0.007);
        [[0, 1, 0xef4444, 0.8], [1, 2, 0xffffff, 0.55], [2, 3, 0xef4444, 0.5]].forEach(function (q) {
            const m = S.drapeRing(c, f.r * q[0] / 3, f.r * q[1] / 3, 0.06, S.groundMat({ color: q[2], opacity: q[3] }));
            m.renderOrder = 2; group.add(m);
        });
        const rim = S.drapeRing(c, f.r, f.r + edge, 0.08, S.groundMat({ color: 0xffffff, opacity: 0.95 }));
        rim.renderOrder = 3; group.add(rim);
        // the pole and the cloth, across the line from the tee
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(h * 0.014, h * 0.014, h, 8), new THREE.MeshBasicMaterial({ color: 0xffffff }));
        pole.position.set(w.x, y + h / 2, w.z); group.add(pole);
        const cloth = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: 0xf97316, side: THREE.DoubleSide }));
        const side = S.world(tee, f.along, f.across + h * 0.5);
        cloth.geometry.setAttribute('position', new THREE.Float32BufferAttribute([w.x, y + h, w.z, side.x, y + h * 0.83, side.z, w.x, y + h * 0.66, w.z], 3));
        group.add(cloth);
        signUp();
    }
    // over the flag: how far away it stands, and the shot to beat in its player's colour
    function signUp() {
        const THREE = root.THREE;
        if (!group || !state || state.done) return;
        if (sign) S.discard(sign);
        const f = flagNow(), w = S.world(tee, f.along, f.across), h = height(f), b = state.players.length > 1 ? C.best(state, C.flagNo(state)) : null;
        const cv = document.createElement('canvas'), x = cv.getContext('2d');
        cv.width = 512; cv.height = 176;
        x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round'; x.strokeStyle = 'rgba(2,6,23,0.85)';
        const line = function (s, px, yy, col) { x.font = '900 ' + px + 'px Inter, system-ui, sans-serif'; x.lineWidth = px * 0.22; x.strokeText(s, 256, yy); x.fillStyle = col; x.fillText(s, 256, yy); };
        if (b) line(fill(L().best, { d: near(b.d) }), 60, 40, S.ink(PCOL[b.players[0]]));
        line(S.dist(Math.hypot(f.along, f.across)), 76, 122, '#ffffff');
        const wide = 3.5 + f.along * 0.2;   // the words stay readable from the tee
        sign = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), transparent: true, depthTest: false, depthWrite: false }));
        sign.scale.set(wide, wide * 176 / 512, 1);
        sign.position.set(w.x, S.groundY(w.x, w.z, tee.y) + h + wide * 0.18, w.z); sign.renderOrder = 6;
        group.add(sign);
    }
    // where a shot came down: a ball in the player's colour, seen from the tee
    function mark(x, z, player) {
        const THREE = root.THREE;
        if (!group || !THREE) return;
        const r = 0.3 + flagNow().along * 0.006, y = S.groundY(x, z, tee.y), col = new THREE.Color(PCOL[player]);
        const rim = new THREE.Mesh(new THREE.SphereGeometry(r * 1.22, 16, 12), new THREE.MeshBasicMaterial({ color: 0x0f172a, side: THREE.BackSide }));
        const ball = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), new THREE.MeshBasicMaterial({ color: col }));
        const g = new THREE.Group();
        g.add(rim); g.add(ball); g.position.set(x, y + r, z);
        group.add(g); marks.push(g);
    }
    // a distance to the flag as golf gives it: metres with a decimal, or feet
    function near(d) {
        if (root.useMeters === false) return Math.round(d * 3.28084) + ' ft';
        const s = d < 10 ? d.toFixed(1) : String(Math.round(d));
        return (S.lang() === 'sv' ? s.replace('.', ',') : s) + ' m';
    }

    // ---- the cards and the bar --------------------------------------------------------------------------
    function setupCard() {
        const t = L();
        S.setupCard({ icon: '🚩', title: t.title, intro: function (su) { return su.count > 1 ? t.intro : t.introOne; }, setup: setup, onStart: function () { first = 0; start(); }, shared: true, sharedLabel: t.dist,
            levels: C.LEVEL_KEYS.map(function (k) { const d = C.LEVELS[k].dist; return { key: k, label: t.level[k], sub: S.span(d[0], d[d.length - 1]) }; }) });
    }
    function quit() { state = null; clear(); bar(); setupCard(); }
    function resultCard() {
        const t = L(), st = C.standings(state), one = state.players.length === 1;
        S.resultCard({
            title: one ? S.t().over : (st.winner !== null ? fill(S.t().wins, { p: pname(st.winner) }) : S.t().draw),
            sub: one ? '⭐'.repeat(st.stars) + '☆'.repeat(3 - st.stars) + (st.stars < 3 ? ' · ' + fill(t.next, { p: C.STAR_POINTS[state.level][st.stars] }) : '') +
                (best ? ' · ' + fill(best.isNew ? S.t().newRecord : S.t().record, { v: best.best }) : '') : null,
            rows: st.order.map(function (i) {
                const p = state.players[i], d = Math.min.apply(null, p.shots.map(function (s) { return s.d; }));
                return { color: PCOL[i], name: pname(i), sub: one ? t.level[state.level] + ' · ' + fill(t.best, { d: near(d) }) : fill(t.times, { n: p.nearest, k: C.FLAGS }), value: '🚩 ' + p.points, valueSub: t.points };
            }),
            onAgain: function () { first = (first + 1) % setup.count; start(); },   // a rematch: the next player begins
            onChange: quit
        });
    }
    function bar() {
        if (!state || state.done) { S.hideBar(); return; }
        const pi = C.turn(state), one = state.players.length === 1;
        const chips = state.players.map(function (q, i) { return { text: fill(L().p, { n: q.points }), color: PCOL[i], up: i === pi && !one }; });
        // alone: the next star and what it takes
        const won = C.stars(state.players[0].points, state.level);
        if (one) chips.push({ text: won < 3 ? '⭐'.repeat(won + 1) + ' ' + fill(L().p, { n: C.STAR_POINTS[state.level][won] }) : '⭐⭐⭐', color: '#facc15' });
        S.bar({ turn: '🚩 ' + pname(pi), shot: fill(L().flag, { i: C.flagNo(state) + 1, n: C.FLAGS }), color: PCOL[pi], quitText: L().confirmQuit, chips: chips, onQuit: quit });
    }
    function aimAtFlag() { if (api.active()) S.aimAt(tee, flagNow().along, flagNow().across); }

    // ---- the round --------------------------------------------------------------------------------------
    function start() {
        tee = S.tee();
        if (!tee) return;
        state = C.newRound(setup.levels[0], setup.count, S.newId('nf'), first);
        best = null; shown = null;
        S.saveSetup('pin', setup);
        S.hideCard();
        build();
        bar();
        if (typeof root.placeRangeBall === 'function') try { root.placeRangeBall(true); } catch (e) { /* not ready */ }
        aimAtFlag();
        if (state.players.length > 1) S.word(S.upNext(C.turn(state)), PCOL[C.turn(state)], 1400);
    }
    // what the shot of the turn now does where it came down ({ state, result }), the round itself not changed; null when it does not count
    function judge(tok, out) {
        if (!api.active() || !tok || !out || typeof out.landX !== 'number' || typeof out.landZ !== 'number' || !isFinite(out.landX) || !isFinite(out.landZ)) return null;
        return C.applyShot(state, tok, S.frame(tee, out.landX, out.landZ));
    }
    // The ball has just come down: its mark and what it gave are shown there and then, with the camera at the landing. The turn itself waits
    // for landed(), which judges the same point by the same rule.
    api.touched = function (tok, out) {
        const r = judge(tok, out);
        if (!r || shown === tok) return;
        shown = tok;
        show(r, out);
    };
    function show(r, out) {
        const t = L(), res = r.result, col = PCOL[res.player], lead = res.leads && state.players.length > 1 && state.taken % state.players.length > 0 ? t.lead : '';
        mark(out.landX, out.landZ, res.player);
        S.splashRing(group, out.landX, out.landZ, tee.y, res.points ? col : '#94a3b8', flagNow().r / 3);
        if (res.points) S.word(lead + fill(t.gain, { d: near(res.d), n: res.points }), col);
        else S.word(lead + fill(t.miss, { d: near(res.d) }), lead ? col : '#e2e8f0', 1500);
        if (res.points && root.AudioEngine && root.AudioEngine.playPop) try { root.AudioEngine.playPop(); } catch (e) { /* no sound */ }
    }
    // A finished shot (handed on by minigame-shell.js when the ball has stopped): exactly one result per shot, by its token; a shot with no
    // token, another turn's token or no landing gives none, and the turn stays. Returns the result, or null.
    api.landed = function (tok, out) {
        const r = judge(tok, out);
        if (!r) return null;
        const res = r.result, was = C.flagNo(state);
        if (shown !== tok) show(r, out);   // not shown at the touch-down (a flight that ended where it came down)
        state = r.state;
        // the flag, the aim and the bar follow the turn at once (a launch monitor shot that came in during the flight is played as soon as the
        // ball is back on the tee); only the words wait
        if (!state.done) { if (C.flagNo(state) !== was) build(); else signUp(); aimAtFlag(); }
        else if (state.players.length === 1) best = S.record('pin:' + state.level, state.players[0].points);
        bar();
        const roundId = state.id, shotNo = state.taken, many = state.players.length > 1;
        const later = function (ms, fn) { setTimeout(function () { if (state && state.id === roundId && state.taken === shotNo) fn(); }, ms); };
        const who = res.nearest;
        if (who) later(1200, function () { S.word(who.length === 1 ? fill(L().nearest, { p: pname(who[0]), n: C.NEAREST }) : fill(L().shared, { n: C.NEAREST }), who.length === 1 ? PCOL[who[0]] : '#ffffff', 1500); });
        later(who ? 2800 : 1200, function () {
            if (state.done) { resultCard(); if (state.players.some(function (p) { return p.points > 0; })) S.cheer(); return; }
            if (many) S.word(S.upNext(res.next), PCOL[res.next], 1400);
        });
        return res;
    };
    api.start = function (level, players) {   // for tests
        if (!S.ready()) return false;
        if (C.LEVELS[level]) setup.levels[0] = level;
        setup.count = Math.max(1, Math.min(C.MAX_PLAYERS, players || 1));
        first = 0;
        start();
        return true;
    };
    // for tests: where the flag up now stands in the scene, and how many shots at it are marked
    api.flagInfo = function () { return state && !state.done && tee ? { at: S.world(tee, flagNow().along, flagNow().across), flag: flagNow(), marks: marks.length, up: !!(group && group.children.length) } : null; };

    root.PinPlay = api;
    S.register('pin', { icon: '🚩', start: setupCard, token: api.token, landed: api.landed, touched: api.touched, refresh: function () { if (api.active()) { bar(); signUp(); } } });
})(typeof window !== 'undefined' ? window : globalThis);
