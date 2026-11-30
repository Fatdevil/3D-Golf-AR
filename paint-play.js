// ================================================================
//  FÄRGKRIGET ON THE PRACTICE RANGE (window.PaintPlay) — the second kids' game as it is played, on top of the ready practice range.
//
//  Opened from the hub's Games card: arcade.html?autorun=new_build&mode=range&template=flat&practice=1&play=1&game=paint. The cards, the
//  bar, the words and the hand-over of each shot are minigame-shell.js; the rules are paint-core.js.
//  Here: the field on the ground (a picture drawn from the squares, redrawn after each shot, with a white border), a splash ring in the
//  player's colour where the ball came down, what the shot did (+ squares, taken from the other player, outside), the shares on the bar
//  and the result card. The game's shots are not booked in the range session, the shot bank or the bag.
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
              outside: 'Utanför planen 🙈', of: 'av planen', confirmQuit: 'Avsluta Färgkriget?', stars: 'stjärnor' },
        en: { title: 'Paint War', intro: 'Paint the field in your colour. Where the ball lands it splashes, and you can paint over the other player. Most squares wins.',
              introOne: 'Paint the field in your colour. Where the ball lands it splashes. How much can you paint in five shots?',
              field: 'The field', level: { near: 'Near', middle: 'Middle', far: 'Far' }, painted: '+{n} m² 🎨', took: '+{n} m², took {k}! 🎨', same: 'Already your colour',
              outside: 'Off the field 🙈', of: 'of the field', confirmQuit: 'Quit Paint War?', stars: 'stars' }
    };
    const PCOL = S.PCOL, fill = S.fill, pname = S.pname;
    const PX = 8;   // canvas pixels per square
    function L() { return TXT[S.lang()]; }

    let state = null, setup = { count: 1, levels: ['near', 'near'] }, tee = null, group = null, fieldMesh = null, canvas = null, tex = null, fx = [], raf = 0;

    const api = { TXT: TXT };
    api.on = function () { return S.GAME === 'paint'; };
    api.active = function () { return !!(api.on() && state && !state.done); };
    api.state = function () { return state ? JSON.parse(JSON.stringify(state)) : null; };
    api.token = function () { return api.active() ? C.token(state) : null; };
    api.ready = function () { return S.ready(); };

    // ---- the field in 3D ----------------------------------------------------------------------------------
    function clearField() {
        if (group && fieldMesh) { group.remove(fieldMesh); fieldMesh = null; }
        if (group) group.children.slice().forEach(function (c) { if (c.userData.border) group.remove(c); });
    }
    // the field: a grid of vertices on the ground (it follows the terrain), its picture from the squares, and a white border
    function build() {
        const sc = S.sceneRef(), THREE = root.THREE;
        if (!sc || !THREE || !tee || !state) return;
        if (!group) { group = new THREE.Group(); group.name = 'paint-war'; sc.add(group); }
        clearField();
        const f = C.field(state.level), SA = 12, SC = 6;
        const pos = [], uv = [], idx = [];
        for (let a = 0; a <= SA; a++) for (let c = 0; c <= SC; c++) {
            const along = f.along0 + (f.along1 - f.along0) * a / SA, across = f.across0 + (f.across1 - f.across0) * c / SC;
            const w = S.world(tee, along, across);
            pos.push(w.x, S.groundY(w.x, w.z, tee.y) + 0.07, w.z);
            uv.push(c / SC, a / SA);
        }
        for (let a = 0; a < SA; a++) for (let c = 0; c < SC; c++) {
            const k = a * (SC + 1) + c;
            idx.push(k, k + SC + 1, k + 1, k + 1, k + SC + 1, k + SC + 2);
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
        geo.setIndex(idx);
        canvas = document.createElement('canvas');
        canvas.width = f.nC * PX; canvas.height = f.nA * PX;
        tex = new THREE.CanvasTexture(canvas);
        const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
        fieldMesh = new THREE.Mesh(geo, mat);
        fieldMesh.renderOrder = 2;
        group.add(fieldMesh);
        // the border, a little above the picture
        const edge = [[f.along0, f.across0], [f.along0, f.across1], [f.along1, f.across1], [f.along1, f.across0], [f.along0, f.across0]].map(function (p) {
            const w = S.world(tee, p[0], p[1]);
            return new THREE.Vector3(w.x, S.groundY(w.x, w.z, tee.y) + 0.12, w.z);
        });
        const border = new THREE.Line(new THREE.BufferGeometry().setFromPoints(edge), new THREE.LineBasicMaterial({ color: 0xffffff }));
        border.userData.border = true; border.renderOrder = 3;
        group.add(border);
        draw();
    }
    // the picture from the squares: a faint field, each painted square a soft round dab of its player's colour (so splashes look round)
    function draw() {
        if (!canvas || !state) return;
        const f = C.field(state.level), ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = 'rgba(255,255,255,0.14)';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.strokeStyle = 'rgba(255,255,255,0.10)'; ctx.lineWidth = 1;
        for (let a = 5; a < f.nA; a += 5) { ctx.beginPath(); ctx.moveTo(0, a * PX); ctx.lineTo(canvas.width, a * PX); ctx.stroke(); }
        for (let i = 0; i < f.nA; i++) for (let j = 0; j < f.nC; j++) {
            const o = state.grid[i * f.nC + j];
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
                if (k >= 1) { group.remove(e.obj); return false; }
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
        S.setupCard({ icon: '🎨', title: t.title, intro: function (su) { return su.count > 1 ? t.intro : t.introOne; }, setup: setup, onStart: start, shared: true, sharedLabel: t.field,
            levels: C.LEVEL_KEYS.map(function (k) { const f = C.field(k); return { key: k, label: t.level[k], sub: S.span(f.along0, f.along1) }; }) });
    }
    function resultCard() {
        const t = L(), st = C.standings(state), one = state.players.length === 1;
        S.resultCard({
            title: one ? S.t().over : (st.winner !== null ? fill(S.t().wins, { p: pname(st.winner) }) : S.t().draw),
            sub: one ? '⭐'.repeat(st.stars) + '☆'.repeat(3 - st.stars) : null,
            rows: st.order.map(function (i) { const c = st.coverage[i]; return { color: PCOL[i], name: pname(i), sub: t.level[state.level], value: '🎨 ' + c.pct + ' %', valueSub: c.cells + ' m² ' + t.of }; }),
            onAgain: start, onChange: function () { state = null; clearField(); bar(); setupCard(); }
        });
    }
    function bar() {
        if (!state || state.done) { S.hideBar(); return; }
        const pi = C.turn(state), p = state.players[pi], cov = C.coverage(state);
        S.bar({ turn: '🎨 ' + fill(S.t().turn, { p: pname(pi), i: p.shots.length + 1, n: state.shotsPerPlayer }), color: PCOL[pi], quitText: L().confirmQuit,
                chips: state.players.map(function (q, i) { return { text: cov[i].pct + '%', color: PCOL[i], up: i === pi && state.players.length > 1 }; }),
                onQuit: function () { state = null; clearField(); bar(); setupCard(); } });
    }
    // the aim: the middle of the field
    function aimAtField() {
        if (!api.active()) return;
        const f = C.field(state.level);
        S.aimAt(tee, (f.along0 + f.along1) / 2, (f.across0 + f.across1) / 2);
    }

    // ---- the round --------------------------------------------------------------------------------------
    function start() {
        tee = S.tee();
        if (!tee) return;
        state = C.newRound(setup.levels[0], setup.count, S.newId('pw'));
        S.hideCard();
        build();
        bar();
        if (typeof root.placeRangeBall === 'function') try { root.placeRangeBall(true); } catch (e) { /* not ready */ }
        aimAtField();
        if (state.players.length > 1) S.word(fill(S.t().upNext, { p: pname(0) }), PCOL[0], 1400);
    }
    // A finished shot (handed on by minigame-shell.js when the ball has stopped): exactly one result per shot, by its token; a shot with no
    // token, another turn's token or no landing gives none, and the turn stays. Returns the result, or null.
    api.landed = function (tok, out) {
        if (!api.active() || !tok || !out || typeof out.landX !== 'number' || typeof out.landZ !== 'number' || !isFinite(out.landX) || !isFinite(out.landZ)) return null;
        const land = S.frame(tee, out.landX, out.landZ);
        const r = C.applyShot(state, tok, land);
        if (!r) return null;
        state = r.state;
        const t = L(), res = r.result, col = PCOL[res.player];
        draw();
        splashRing(out.landX, out.landZ, res.outside ? '#94a3b8' : col, C.field(state.level).r);
        if (res.outside) S.word(t.outside, '#94a3b8', 1300);
        else if (res.gained === 0) S.word(t.same, '#e2e8f0', 1200);
        else if (res.stolen > 0 && state.players.length > 1) S.word(fill(t.took, { n: res.gained, k: res.stolen }), col);
        else S.word(fill(t.painted, { n: res.gained }), col);
        if (!res.outside && res.gained > 0 && root.AudioEngine && root.AudioEngine.playPop) try { root.AudioEngine.playPop(); } catch (e) { /* no sound */ }
        // the aim and the bar follow the turn at once (a launch monitor shot that came in during the flight is played as soon as the ball
        // is back on the tee); only the words wait
        if (!state.done) aimAtField();
        bar();
        const roundId = state.id, shotNo = state.taken;
        setTimeout(function () {
            if (!state || state.id !== roundId || state.taken !== shotNo) return;
            if (state.done) { resultCard(); return; }
            if (state.players.length > 1) S.word(fill(S.t().upNext, { p: pname(res.next) }), PCOL[res.next], 1400);
        }, 1200);
        return res;
    };
    api.start = function (level, players) {   // for tests
        if (!S.ready()) return false;
        if (C.LEVELS[level]) setup.levels[0] = level;
        setup.count = Math.max(1, Math.min(C.MAX_PLAYERS, players || 1));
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
    S.register('paint', { icon: '🎨', start: setupCard, token: api.token, landed: api.landed });
})(typeof window !== 'undefined' ? window : globalThis);
