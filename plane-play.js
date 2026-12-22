// ================================================================
//  FLYGJAKTEN ON THE PRACTICE RANGE (window.PlanePlay) — the fourth kids' game as it is played, on top of the ready practice range.
//
//  Opened from the hub's Games card: arcade.html?autorun=new_build&mode=range&template=flat&practice=1&play=1&game=plane. The cards, the bar,
//  the words and the hand-over of each shot are minigame-shell.js; the rules are plane-core.js; the plane and how it breaks are breakable.js
//  and breakables/toon-plane.glb.
//  How a shot is judged: arcade.html works out the whole flight before the ball moves and offers it here (flight). The path is laid against
//  the plane's pieces where it hangs; if the ball meets it, the rest of the path is changed: it glances off and falls (PlaneCore.glance), and
//  the camera, which is planned from the path, stays with the wreck. When the ball is there on the screen (moving), the plane breaks. The turn
//  moves on when the ball has stopped (landed), one result per shot. The plane holds still while a ball is in the air.
//  The carry on the screen is still the shot's own. The game's shots are not booked in the range session, the shot bank or the bag.
// ================================================================
(function (root) {
    'use strict';
    if (typeof document === 'undefined') return;
    const C = root.PlaneCore, S = root.MiniGameShell, B = root.Breakable;
    if (!C || !S || !B) return;
    const FILE = 'breakables/toon-plane.glb?v=1';
    const TXT = {
        sv: { title: 'Flygjakten', intro: 'Träffa planet i luften, så går det i bitar. 3 poäng mitt i, 2 i vingen eller stjärten, 1 om bollen går nära. Fem slag var.',
              level: { near: 'Nära', middle: 'Mellan', far: 'Långt' }, up: '{d} upp', p: '{n} p', points: 'poäng', shot: '{n} plan', hit: { body: 'Mitt i! +{n} 💥', other: 'Träff! +{n} 💥' }, close: 'Nära! +{n}',
              miss: { high: 'För högt', low: 'För lågt', left: 'För långt åt vänster', right: 'För långt åt höger', short: 'För kort' }, loading: 'Hämtar planet …', failed: 'Planet gick inte att hämta. Tryck Starta igen.',
              confirmQuit: 'Avsluta Flygjakten?', next: 'nästa stjärna vid {p} poäng' },
        en: { title: 'Plane Hunt', intro: 'Hit the plane in the air and it falls to pieces. 3 points in the middle, 2 in a wing or the tail, 1 for a ball close by. Five shots each.',
              level: { near: 'Near', middle: 'Middle', far: 'Far' }, up: '{d} up', p: '{n} pts', points: 'points', shot: '{n} planes', hit: { body: 'Bullseye! +{n} 💥', other: 'Hit! +{n} 💥' }, close: 'Close! +{n}',
              miss: { high: 'Too high', low: 'Too low', left: 'Too far left', right: 'Too far right', short: 'Too short' }, loading: 'Fetching the plane …', failed: 'The plane could not be fetched. Press Start again.',
              confirmQuit: 'Quit Plane Hunt?', next: 'next star at {p} points' }
    };
    const PCOL = S.PCOL, fill = S.fill, pname = S.pname;
    function L() { return TXT[S.lang()]; }

    let state = null, setup = S.loadSetup('plane', C.LEVEL_KEYS), first = 0, best = null, tee = null, group = null, marks = null, sign = null, fx = null;
    let model = null, loading = null, pool = {}, plane = null, wreck = null, base = null, pend = null, raf = 0, then = 0, sway = 1, smoke = 0;

    const api = { TXT: TXT };
    api.on = function () { return S.GAME === 'plane'; };
    api.active = function () { return !!(api.on() && state && !state.done); };
    api.state = function () { return state ? JSON.parse(JSON.stringify(state)) : null; };
    api.token = function () { return api.active() ? C.token(state) : null; };
    api.ready = function () { return S.ready(); };

    // ---- the plane ------------------------------------------------------------------------------------------
    // the file, once; a failed try is thrown away, so that the next Start tries again
    function load() {
        if (!loading) {
            loading = fetch(FILE).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); })
                .then(function (buf) { return new Promise(function (ok, no) { B.parse(buf, ok, no); }); })
                .then(function (m) { model = m; return m; });
            loading.catch(function () { loading = null; });
        }
        return loading;
    }
    function ground(x, z) { return S.groundY(x, z, tee ? tee.y : 0); }
    // a whole plane of the level's size that is not the wreck lying on the ground (two of each size are made, and used in turn)
    function fresh(level) {
        const p = pool[level] = pool[level] || { model: B.scaled(model, C.LEVELS[level].scale), copies: [] };
        let c = p.copies.find(function (x) { return x !== wreck; });
        if (!c) { c = new B.Copy(p.model, { groundY: ground }); p.copies.push(c); }
        c.reset();
        c.crashed = null;
        return c;
    }
    function away(c) { if (c && c.group.parent) c.group.parent.remove(c.group); }
    function clear() { away(plane); away(wreck); plane = wreck = base = pend = null; unmark(); }
    function unmark() { if (marks) { S.discard(marks); marks = null; sign = null; } }
    // the plane of the player up, where it hangs; the wreck of the one before stays on the ground until the next one falls
    function show() {
        const sc = S.sceneRef(), THREE = root.THREE;
        if (!sc || !model || !tee || !state || state.done) return;
        if (!group) { group = new THREE.Group(); group.name = 'plane-hunt'; sc.add(group); fx = new B.Fx(group); }
        if (plane && plane.state !== 'whole') { away(wreck); wreck = plane; } else away(plane);
        const p = state.players[C.turn(state)], s = C.spot(p.level, p.plane), w = S.world(tee, s.along, s.across), f = S.world(tee, s.along + 1, s.across);
        // its nose towards the tee and to one side, so that both its length and its span are seen
        const yaw = Math.atan2(-(f.z - w.z), f.x - w.x) + (p.plane % 2 ? -2.5 : 2.5);
        base = { spot: s, at: new THREE.Vector3(w.x, tee.y + s.up, w.z), q: new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0)), yaw: yaw };
        plane = fresh(p.level);
        plane.place(base.at, base.q);
        group.add(plane.group);
        mark();
        S.aimAt(tee, s.aimAlong, s.aimAcross);
        if (!raf) { then = performance.now(); raf = requestAnimationFrame(tick); }
    }
    // how high and how far away it hangs: a soft shadow on the ground, a line up to it, and a sign over it
    function mark() {
        const THREE = root.THREE, s = base.spot, y = ground(base.at.x, base.at.z), c = { x: base.at.x, y: y, z: base.at.z };
        unmark();
        marks = new THREE.Group(); group.add(marks);
        const disc = S.drapeRing(c, 0, 2.6 * s.scale, 0.06, S.groundMat({ color: 0x0f172a, opacity: 0.28 }));
        disc.renderOrder = 2; marks.add(disc);
        const low = base.at.y - 1.9 * s.scale, line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(c.x, y + 0.1, c.z), new THREE.Vector3(c.x, Math.max(y + 0.2, low), c.z)]),
            new THREE.LineDashedMaterial({ color: 0xffffff, dashSize: 0.3 * s.scale, gapSize: 0.25 * s.scale, transparent: true, opacity: 0.8 }));
        line.computeLineDistances(); marks.add(line);
        signUp();
    }
    function unsign() { if (sign) { S.discard(sign); sign = null; } }   // the camera comes close during a flight: the sign would fill the picture
    function signUp() {
        const THREE = root.THREE;
        if (!marks || !base) return;
        unsign();
        const s = base.spot, cv = document.createElement('canvas'), x = cv.getContext('2d');
        cv.width = 512; cv.height = 176;
        x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round'; x.strokeStyle = 'rgba(2,6,23,0.85)'; x.fillStyle = '#ffffff';
        const line = function (t, px, yy) { x.font = '900 ' + px + 'px Inter, system-ui, sans-serif'; x.lineWidth = px * 0.22; x.strokeText(t, 256, yy); x.fillText(t, 256, yy); };
        line(S.dist(s.dist), 78, 48);
        line(fill(L().up, { d: root.useMeters === false ? Math.round(s.up * 3.28084) + ' ft' : Math.round(s.up) + ' m' }), 54, 130);
        const wide = 3.5 + s.dist * 0.17;
        sign = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), transparent: true, depthTest: false, depthWrite: false }));
        sign.scale.set(wide, wide * 176 / 512, 1);
        // over the plane; under it on a phone held sideways, where the bar covers the top of the picture
        sign.position.set(base.at.x, root.innerHeight < 480 ? base.at.y - 2 * s.scale - wide * 0.17 : base.at.y + 1.9 * s.scale + wide * 0.2, base.at.z); sign.renderOrder = 6;
        marks.add(sign);
    }
    let _v = null, _e = null, _q = null;
    function tick(now) {
        raf = 0;
        if (!plane && !wreck) return;
        const THREE = root.THREE, dt = Math.min(0.05, Math.max(0, (now - then) / 1000)), t = now / 1000;
        then = now;
        _v = _v || new THREE.Vector3(); _e = _e || new THREE.Euler(0, 0, 0, 'YXZ'); _q = _q || new THREE.Quaternion();
        if (plane && plane.state === 'whole' && base) {
            // it sways a little, and holds still for a ball in the air (it is judged where it hangs)
            sway += ((pend && pend.kind !== 'close' ? 0 : 1) - sway) * Math.min(1, dt * 6);
            const shake = pend && pend.kind === 'close' && pend.shown ? Math.max(0, 1 - (now - pend.t0) / 1400) : 0;   // a ball close by: it wobbles
            _v.copy(base.at); _v.y += Math.sin(t * 1.5) * 0.16 * base.spot.scale * (pend && !pend.shown ? 0 : sway);
            _e.set(Math.sin(t * 1.1) * 0.07 * sway + Math.sin(t * 22) * 0.28 * shake, base.yaw, Math.sin(t * 1.7) * 0.03 * sway);
            plane.place(_v, _q.setFromEuler(_e));
        }
        [plane, wreck].forEach(function (c) {
            if (!c || (c !== plane && c.resting)) return;
            const was = c.state;
            c.update(dt);
            if (c.state === 'falling') {
                smoke -= dt;
                if (smoke < 0) { smoke = 0.06; fx.puff(c.body.position, (0.5 + Math.random() * 0.4) * base.spot.scale, 1500, Math.random() < 0.5 ? '#6b6470' : '#97909c', _v.set(0, 1.4, 0)); }
            }
            if (was === 'falling' && c.state === 'broken' && c.crashed) crash(c.crashed);
        });
        fx.update(dt, ground);
        raf = requestAnimationFrame(tick);
    }
    function boom(at, v, n) {
        const k = base ? base.spot.scale : 1, V3 = root.THREE.Vector3;
        fx.chips(at, v, n, k);
        for (let i = 0; i < 5; i++) fx.puff(new V3(at.x + (Math.random() - 0.5) * k, at.y + (Math.random() - 0.5) * k, at.z + (Math.random() - 0.5) * k), (0.6 + Math.random() * 0.5) * k, 900, '#ffffff');
    }
    function crash(at) {
        const V3 = root.THREE.Vector3, k = base ? base.spot.scale : 1;
        fx.chips(at, new V3(0, 24, 0), 36, k);
        for (let i = 0; i < 8; i++) fx.puff(new V3(at.x + (Math.random() * 4 - 2) * k, at.y + 0.4, at.z + (Math.random() * 4 - 2) * k), (0.5 + Math.random() * 0.5) * k, 1100, '#e9dcc0', new V3(Math.random() * 4 - 2, 1.2, Math.random() * 4 - 2));
        sound('playTreeHit');
    }
    function sound(name) { if (root.AudioEngine && root.AudioEngine[name]) try { root.AudioEngine[name](); } catch (e) { /* no sound */ } }

    // ---- a shot ---------------------------------------------------------------------------------------------
    // The shot of the turn now is about to fly: what it will meet. pend: { tok, i (the point of the path where it happens), kind, part, at, v }
    api.flight = function (tok, result) {
        if (!api.active() || tok !== C.token(state) || !plane || !result || !result.path || !result.path.length) return;
        const THREE = root.THREE, path = result.path, s = base.spot, pts = [];
        plane.place(base.at, base.q);
        for (let i = 0; i < path.length && path[i].phase === 'flight'; i++) pts.push(new THREE.Vector3(path[i].x, path[i].z, -path[i].y));
        const m = plane.meet(pts, C.CLOSE * s.scale), kind = m ? C.reach(m.d, s.scale) : null;
        if (kind === 'hit') {
            const q = path[m.i];
            pend = { tok: tok, i: m.i, kind: 'hit', part: m.piece.def.part, at: m.at, v: new THREE.Vector3(q.vx, q.vz, -q.vy) };
            unsign();
            result.room = 11 * s.scale;   // the whole plane, and its pieces, stay in the picture
            const falls = Math.sqrt(2 * Math.max(1, m.at.y - ground(m.at.x, m.at.z)) / 9.81);
            result.path = C.glance(path, m.i, { x: m.at.x, y: -m.at.z, z: m.at.y }, function (x, y) { return ground(x, -y); }, falls + 1.8);
            return;
        }
        // past it: where it was when it had come as far out as the plane, and which way that was wrong
        let i = pts.findIndex(function (p) { return Math.hypot(p.x - tee.x, p.z - tee.z) >= s.dist; });
        const why = i < 0 ? 'short' : C.wrong(S.frame(tee, pts[i].x, pts[i].z), pts[i].y - tee.y, s);
        if (i < 0) i = pts.length - 1;
        pend = { tok: tok, i: m ? m.i : i, kind: kind || 'miss', why: why };
        if (kind) result.room = 11 * s.scale;
        unsign();
    };
    // the ball is at that point of its path now
    api.moving = function (tok, tick) {
        if (!pend || pend.shown || pend.tok !== tok || tick < pend.i || !api.active()) return;
        pend.shown = true; pend.t0 = performance.now();
        const t = L(), r = C.applyShot(state, tok, pend).result, col = PCOL[r.player];
        if (r.kind === 'hit') {
            unmark();
            boom(pend.at, pend.v, 30);
            plane.hit(pend.at, pend.v);
            S.word(fill(r.points === C.POINTS.body ? t.hit.body : t.hit.other, { n: r.points }), col);
            sound('playTreeHit'); sound('playPop');
        } else if (r.kind === 'close') S.word(fill(t.close, { n: r.points }) + ' · ' + t.miss[pend.why], col, 1700);
        else S.word(t.miss[pend.why], '#e2e8f0', 1500);
    };
    // The finished shot (handed on by minigame-shell.js when the ball has stopped): exactly one result per shot, by its token; a shot that was
    // never seen to fly, or another turn's, gives none, and the turn stays. Returns the result, or null.
    api.landed = function (tok) {
        if (!api.active() || !pend || pend.tok !== tok) return null;
        api.moving(tok, Infinity);   // a skipped flight
        const r = C.applyShot(state, tok, pend);
        pend = null;
        if (!r) return null;
        const res = r.result;
        state = r.state;
        // the next plane, the aim and the bar are up at once (a launch monitor shot that came in during the flight is played as soon as the ball
        // is back on the tee); only the words wait
        if (!state.done) show();   // (a plane that was missed stays, and gets its sign again)
        else { unmark(); if (state.players.length === 1) best = S.record('plane:' + state.players[0].level, state.players[0].points); }
        bar();
        const roundId = state.id, shotNo = state.taken;
        setTimeout(function () {
            if (!state || state.id !== roundId || state.taken !== shotNo) return;
            if (state.done) { resultCard(); if (state.players.some(function (p) { return p.points > 0; })) S.cheer(); return; }
            if (state.players.length > 1) S.word(S.upNext(res.next), PCOL[res.next], 1400);
        }, 1100);
        return res;
    };
    // a tap on the plane aims at it again
    api.pick = function (rc) {
        if (!api.active() || !plane || plane.state !== 'whole' || (root.isBallFlying && root.isBallFlying())) return false;
        if (!rc.intersectObject(plane.whole).length) return false;
        S.aimAt(tee, base.spot.aimAlong, base.spot.aimAcross);
        return true;
    };

    // ---- the cards and the bar --------------------------------------------------------------------------------
    function setupCard() {
        const t = L();
        document.body.classList.add('mg-air');
        load().catch(function () { /* Start tries again and says so */ });
        S.setupCard({ icon: '🛩️', title: t.title, intro: t.intro, setup: setup, onStart: function () { first = 0; begin(); },
            levels: C.LEVEL_KEYS.map(function (k) { const d = C.LEVELS[k].spots.map(function (s) { return s.dist; }); return { key: k, label: t.level[k], sub: S.span(Math.min.apply(null, d), Math.max.apply(null, d)) }; }) });
    }
    function quit() { state = null; clear(); bar(); setupCard(); }
    function begin() {
        if (model) { start(); return; }
        S.word(L().loading, '#e2e8f0', 20000);
        load().then(function () { S.word('', '#fff', 1); if (S.cardKind() === 'setup' && !api.active()) start(); }, function () { S.word(L().failed, '#e2e8f0', 3000); });
    }
    function resultCard() {
        const t = L(), st = C.standings(state), one = state.players.length === 1, lv = state.players[0].level;
        S.resultCard({
            title: one ? S.t().over : (st.winner !== null ? fill(S.t().wins, { p: pname(st.winner) }) : S.t().draw),
            sub: one ? '⭐'.repeat(st.stars) + '☆'.repeat(3 - st.stars) + (st.stars < 3 ? ' · ' + fill(t.next, { p: C.STAR_POINTS[lv][st.stars] }) : '') +
                (best ? ' · ' + fill(best.isNew ? S.t().newRecord : S.t().record, { v: best.best }) : '') : null,
            rows: st.order.map(function (i) { const p = state.players[i]; return { color: PCOL[i], name: pname(i), sub: t.level[p.level], value: '🛩️ ' + p.points, valueSub: t.points + ' · 💥 ' + fill(t.shot, { n: p.hits }) }; }),
            onAgain: function () { first = (first + 1) % setup.count; start(); },   // a rematch: the next player begins
            onChange: quit
        });
    }
    function bar() {
        if (!state || state.done) { S.hideBar(); return; }
        const pi = C.turn(state), p = state.players[pi], one = state.players.length === 1;
        const chips = state.players.map(function (q, i) { return { text: fill(L().p, { n: q.points }), color: PCOL[i], up: i === pi && !one }; });
        const won = C.stars(p.points, p.level);
        if (one) chips.push({ text: won < 3 ? '⭐'.repeat(won + 1) + ' ' + fill(L().p, { n: C.STAR_POINTS[p.level][won] }) : '⭐⭐⭐', color: '#facc15' });
        S.bar({ turn: '🛩️ ' + pname(pi), shot: fill(S.t().shot, { i: p.shots.length + 1, n: state.shotsPerPlayer }), color: PCOL[pi], quitText: L().confirmQuit, chips: chips, onQuit: quit });
    }

    // ---- the round ------------------------------------------------------------------------------------------
    function start() {
        tee = S.tee();
        if (!tee || !model) return;
        const list = [];
        for (let i = 0; i < setup.count; i++) list.push({ level: setup.levels[i] });
        clear();
        state = C.newRound(list, S.newId('fj'), first);
        best = null;
        S.saveSetup('plane', setup);
        S.hideCard();
        if (typeof root.placeRangeBall === 'function') try { root.placeRangeBall(true); } catch (e) { /* not ready */ }
        show();
        bar();
        if (state.players.length > 1) S.word(S.upNext(C.turn(state)), PCOL[C.turn(state)], 1400);
    }
    api.load = load;
    api.start = function (levels) {   // for tests: a level for each player (load() first)
        if (!S.ready() || !model) return false;
        levels.forEach(function (l, i) { if (C.LEVELS[l]) setup.levels[i] = l; });
        setup.count = Math.max(1, Math.min(C.MAX_PLAYERS, levels.length));
        first = 0;
        start();
        return true;
    };
    // for tests: where the plane up now hangs, and what is left of it
    api.info = function () { return plane && base ? { at: base.at.clone(), spot: base.spot, state: plane.state, loose: plane.pieces.filter(function (p) { return p.loose; }).length, wreck: wreck ? wreck.state : null, marks: !!marks, pend: pend && pend.kind } : null; };

    root.PlanePlay = api;
    S.register('plane', { icon: '🛩️', start: setupCard, token: api.token, landed: api.landed, flight: api.flight, moving: api.moving, pick: api.pick, refresh: function () { if (api.active()) { bar(); signUp(); } } });
})(typeof window !== 'undefined' ? window : globalThis);
