// ================================================================
//  FÄRGKRIGET ON THE PRACTICE RANGE (window.PaintPlay) — the second kids' game as it is played, on top of the ready practice range.
//
//  Opened from the hub's Games card: arcade.html?autorun=new_build&mode=range&template=flat&practice=1&play=1&game=paint. The cards, the
//  bar, the words and the hand-over of each shot are minigame-shell.js; the rules are paint-core.js.
//  Here: the field on the ground (a picture drawn from the squares, redrawn the moment a ball comes down, with a white border), a splash
//  ring in the player's colour where it did, what the shot did (+ squares, taken from the other player, outside), the aim at the spot that
//  gives the most, the shares (alone: the next star's as well) on the bar, and the result card. The game's shots are not booked in the range session, the shot bank or the bag.
// ================================================================
(function (root) {
    'use strict';
    if (typeof document === 'undefined') return;
    const C = root.PaintCore, S = root.MiniGameShell;
    if (!C || !S) return;
    const TXT = {
        sv: { title: 'Färgkriget', intro: 'Måla planen i din färg. Där bollen landar blir det en färgklick, och du kan måla över den andras. Flest rutor vinner.',
              introOne: 'Måla planen i din färg. Där bollen landar blir det en färgklick. Hur mycket hinner du måla på fem slag?',
              field: 'Planen', level: { near: 'Nära', middle: 'Mellan', far: 'Långt' }, painted: '+{n} m² 🎨', took: '+{n} m², tog {k}! 🎨', same: 'Redan din färg',
              outside: 'Utanför planen 🙈', of: 'av planen', confirmQuit: 'Avsluta Färgkriget?', next: 'nästa stjärna vid {p} %' },
        en: { title: 'Paint War', intro: 'Paint the field in your colour. Where the ball lands it splashes, and you can paint over the other player. Most squares wins.',
              introOne: 'Paint the field in your colour. Where the ball lands it splashes. How much can you paint in five shots?',
              field: 'The field', level: { near: 'Near', middle: 'Middle', far: 'Far' }, painted: '+{n} m² 🎨', took: '+{n} m², took {k}! 🎨', same: 'Already your colour',
              outside: 'Off the field 🙈', of: 'of the field', confirmQuit: 'Quit Paint War?', next: 'next star at {p}%' }
    };
    const PCOL = S.PCOL, fill = S.fill, pname = S.pname;
    const PX = 8;   // canvas pixels per square
    function L() { return TXT[S.lang()]; }

    let state = null, setup = S.loadSetup('paint', C.LEVEL_KEYS), first = 0, best = null, shown = null, tee = null, group = null, fieldMesh = null, canvas = null, tex = null, fx = [], raf = 0;

    const api = { TXT: TXT };
    api.on = function () { return S.GAME === 'paint'; };
    api.active = function () { return !!(api.on() && state && !state.done); };
    api.state = function () { return state ? JSON.parse(JSON.stringify(state)) : null; };
    api.token = function () { return api.active() ? C.token(state) : null; };
    api.ready = function () { return S.ready(); };

    // ---- the field in 3D ----------------------------------------------------------------------------------
    function clearField() {
        if (fieldMesh) { S.discard(fieldMesh); fieldMesh = null; }
        if (group) group.children.slice().forEach(function (c) { if (c.userData.border) S.discard(c); });
    }
    // the field: on the ground, following it (MiniGameShell.drapeRect), its picture from the squares, and a white border
    function build() {
        const sc = S.sceneRef(), THREE = root.THREE;
        if (!sc || !THREE || !tee || !state) return;
        if (!group) { group = new THREE.Group(); group.name = 'paint-war'; sc.add(group); }
        clearField();
        const f = C.field(state.level);
        canvas = document.createElement('canvas');
        canvas.width = f.nC * PX; canvas.height = f.nA * PX;
        tex = new THREE.CanvasTexture(canvas);
        fieldMesh = S.drapeRect(tee, f.along0, f.along1, f.across0, f.across1, 0.07, S.groundMat({ map: tex }));
        fieldMesh.renderOrder = 2;
        group.add(fieldMesh);
        // the border, a little above the picture: bands on the ground (a line is one pixel wide, whatever the distance), wider farther away
        const bw = function (along) { return Math.max(0.25, along * 0.008); }, w0 = bw(f.along0), w1 = bw(f.along1);
        [[f.along0 - w0, f.along0, f.across0 - w1, f.across1 + w1], [f.along1, f.along1 + w1 * 2, f.across0 - w1, f.across1 + w1],
         [f.along0, f.along1, f.across0 - w1, f.across0], [f.along0, f.along1, f.across1, f.across1 + w1]].forEach(function (q) {
            const m = S.drapeRect(tee, q[0], q[1], q[2], q[3], 0.09, S.groundMat({ color: 0xffffff, opacity: 0.9 }));
            m.userData.border = true; m.renderOrder = 3;
            group.add(m);
        });
        draw();
    }
    // the picture from the squares: a faint field, each painted square a soft round dab of its player's colour (so splashes look round)
    function draw(grid) {   // grid: the squares to show (the shot's own at the touch-down, before the turn moves on), or the round's
        if (!canvas || !state) return;
        const f = C.field(state.level), ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = 'rgba(255,255,255,0.26)';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 1.5;
        for (let a = 5; a < f.nA; a += 5) { ctx.beginPath(); ctx.moveTo(0, a * PX); ctx.lineTo(canvas.width, a * PX); ctx.stroke(); }
        for (let i = 0; i < f.nA; i++) for (let j = 0; j < f.nC; j++) {
            const o = (grid || state.grid)[i * f.nC + j];
            if (o < 0) continue;
            // row 0 of the squares is nearest the tee: the bottom of the picture (the texture's v runs from the near edge up)
            const x = (j + 0.5) * PX, y = (f.nA - i - 0.5) * PX;
            ctx.fillStyle = PCOL[o];
            ctx.beginPath(); ctx.arc(x, y, PX * 0.78, 0, Math.PI * 2); ctx.fill();
        }
        if (tex) tex.needsUpdate = true;
    }
    function loop() {
        if (raf) return;
        const tick = function (now) {
            raf = 0;
            if (!group) return;
            fx = fx.filter(function (e) {
                const k = (now - e.t0) / e.ms;
                if (k >= 1) { S.discard(e.obj); return false; }
                e.step(k);
                return true;
            });
            if (fx.length) raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
    }
    // where the ball came down: a ring in the player's colour that grows to the splash's size and fades
    function splashRing(x, z, color, r) {
        const THREE = root.THREE;
        if (!group || !THREE) return;
        const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(color), transparent: true, depthWrite: false, side: THREE.DoubleSide });
        const ring = new THREE.Mesh(new THREE.RingGeometry(0.82, 1.0, 48), mat);
        ring.rotation.x = -Math.PI / 2; ring.position.set(x, S.groundY(x, z, tee.y) + 0.15, z); ring.renderOrder = 4;
        group.add(ring);
        fx.push({ obj: ring, t0: performance.now(), ms: 1100, step: function (k) { const s = r * (0.3 + 0.7 * Math.sqrt(k)); ring.scale.set(s, s, s); mat.opacity = 1 - k; } });
        loop();
    }

    // ---- the cards and the bar --------------------------------------------------------------------------
    function setupCard() {
        const t = L();
        S.setupCard({ icon: '🎨', title: t.title, intro: function (su) { return su.count > 1 ? t.intro : t.introOne; }, setup: setup, onStart: function () { first = 0; start(); }, shared: true, sharedLabel: t.field,
            levels: C.LEVEL_KEYS.map(function (k) { const f = C.field(k); return { key: k, label: t.level[k], sub: S.span(f.along0, f.along1) }; }) });
    }
    function resultCard() {
        const t = L(), st = C.standings(state), one = state.players.length === 1;
        S.resultCard({
            title: one ? S.t().over : (st.winner !== null ? fill(S.t().wins, { p: pname(st.winner) }) : S.t().draw),
            sub: one ? '⭐'.repeat(st.stars) + '☆'.repeat(3 - st.stars) + (st.stars < 3 ? ' · ' + fill(t.next, { p: C.STAR_PCT[state.level][st.stars] }) : '') +
                (best ? ' · ' + fill(best.isNew ? S.t().newRecord : S.t().record, { v: best.best + ' %' }) : '') : null,
            rows: st.order.map(function (i) { const c = st.coverage[i]; return { color: PCOL[i], name: pname(i), sub: t.level[state.level], value: '🎨 ' + c.pct + ' %', valueSub: c.cells + ' m² ' + t.of }; }),
            onAgain: function () { first = 1 - first; start(); },   // a rematch: the other player begins (the last shot cannot be painted over)
            onChange: function () { state = null; clearField(); bar(); setupCard(); }
        });
    }
    function bar() {
        if (!state || state.done) { S.hideBar(); return; }
        const pi = C.turn(state), p = state.players[pi], cov = C.coverage(state);
        const chips = state.players.map(function (q, i) { return { text: cov[i].pct + '%', color: PCOL[i], up: i === pi && state.players.length > 1 }; });
        // alone: the next star and what it takes
        const won = C.stars(cov[0].pct, state.level);
        if (state.players.length === 1) chips.push({ text: won < 3 ? '⭐'.repeat(won + 1) + ' ' + C.STAR_PCT[state.level][won] + '%' : '⭐⭐⭐', color: '#facc15' });
        S.bar({ turn: '🎨 ' + pname(pi), shot: fill(S.t().shot, { i: p.shots.length + 1, n: state.shotsPerPlayer }), color: PCOL[pi], quitText: L().confirmQuit,
                chips: chips,
                onQuit: function () { state = null; clearField(); bar(); setupCard(); } });
    }
    // the aim: where a splash gives the player up the most (the middle of the field for the first shot)
    function aimAtField() {
        if (!api.active()) return;
        const s = C.bestSpot(state);
        S.aimAt(tee, s.along, s.across);
    }

    // ---- the round --------------------------------------------------------------------------------------
    function start() {
        tee = S.tee();
        if (!tee) return;
        state = C.newRound(setup.levels[0], setup.count, S.newId('pw'), first);
        best = null; shown = null;
        S.saveSetup('paint', setup);
        S.hideCard();
        build();
        bar();
        if (typeof root.placeRangeBall === 'function') try { root.placeRangeBall(true); } catch (e) { /* not ready */ }
        aimAtField();
        if (state.players.length > 1) S.word(fill(S.t().upNext, { p: pname(C.turn(state)) }), PCOL[C.turn(state)], 1400);
    }
    // A finished shot (handed on by minigame-shell.js when the ball has stopped): exactly one result per shot, by its token; a shot with no
    // token, another turn's token or no landing gives none, and the turn stays. Returns the result, or null.
    api.landed = function (tok, out) {
        const r = judge(tok, out);
        if (!r) return null;
        const res = r.result;
        if (shown !== tok) show(r, out);   // not shown at the touch-down (a flight that ended where it came down)
        state = r.state;
        // the aim and the bar follow the turn at once (a launch monitor shot that came in during the flight is played as soon as the ball
        // is back on the tee); only the words wait
        if (!state.done) aimAtField();
        else if (state.players.length === 1) best = S.record('paint:' + state.level, C.coverage(state)[0].pct);
        bar();
        const roundId = state.id, shotNo = state.taken;
        setTimeout(function () {
            if (!state || state.id !== roundId || state.taken !== shotNo) return;
            if (state.done) { resultCard(); if (state.grid.some(function (o) { return o >= 0; })) S.cheer(); return; }
            if (state.players.length > 1) S.word(fill(S.t().upNext, { p: pname(res.next) }), PCOL[res.next], 1400);
        }, 1200);
        return res;
    };
    // what the shot of the turn now does where it came down ({ state, result }), the round itself not changed; null when it does not count
    function judge(tok, out) {
        if (!api.active() || !tok || !out || typeof out.landX !== 'number' || typeof out.landZ !== 'number' || !isFinite(out.landX) || !isFinite(out.landZ)) return null;
        return C.applyShot(state, tok, S.frame(tee, out.landX, out.landZ));
    }
    // The ball has just come down: the splash is shown there and then, with the camera at the landing. The turn itself waits for landed(),
    // which judges the same point by the same rule.
    api.touched = function (tok, out) {
        const r = judge(tok, out);
        if (!r || shown === tok) return;
        shown = tok;
        show(r, out);
    };
    function show(r, out) {
        const t = L(), res = r.result, col = PCOL[res.player];
        draw(r.state.grid);
        splashRing(out.landX, out.landZ, res.outside ? '#94a3b8' : col, C.field(state.level).r);
        if (res.outside) S.word(t.outside, '#e2e8f0', 1300);
        else if (res.gained === 0) S.word(t.same, '#e2e8f0', 1200);
        else if (res.stolen > 0 && state.players.length > 1) S.word(fill(t.took, { n: res.gained, k: res.stolen }), col);
        else S.word(fill(t.painted, { n: res.gained }), col);
        if (!res.outside && res.gained > 0 && root.AudioEngine && root.AudioEngine.playPop) try { root.AudioEngine.playPop(); } catch (e) { /* no sound */ }
    }
    api.start = function (level, players) {   // for tests
        if (!S.ready()) return false;
        if (C.LEVELS[level]) setup.levels[0] = level;
        setup.count = Math.max(1, Math.min(C.MAX_PLAYERS, players || 1));
        first = 0;
        start();
        return true;
    };
    // for tests: the field's corners in the scene, and the colour of the picture at a square (null: not painted)
    api.fieldInfo = function () {
        if (!state || !tee) return null;
        const f = C.field(state.level);
        return { field: f, near: S.world(tee, f.along0, 0), far: S.world(tee, f.along1, 0), mesh: !!fieldMesh };
    };
    api.pixelAt = function (i, j) {
        if (!canvas || !state) return null;
        const f = C.field(state.level), d = canvas.getContext('2d').getImageData(Math.floor((j + 0.5) * PX), Math.floor((f.nA - i - 0.5) * PX), 1, 1).data;
        return [d[0], d[1], d[2], d[3]];
    };

    root.PaintPlay = api;
    S.register('paint', { icon: '🎨', start: setupCard, token: api.token, landed: api.landed, touched: api.touched, refresh: function () { if (api.active()) bar(); } });
})(typeof window !== 'undefined' ? window : globalThis);
