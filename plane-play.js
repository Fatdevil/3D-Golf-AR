// ================================================================
//  FLYGJAKTEN ON THE PRACTICE RANGE (window.PlanePlay) — the fourth kids' game as it is played, on top of the ready practice range.
//
//  Opened from the hub's Games card: arcade.html?autorun=new_build&mode=range&template=flat&practice=1&play=1&game=plane. The cards, the bar,
//  the words and the hand-over of each shot are minigame-shell.js; the rules are plane-core.js; the toys and how they break are breakable.js
//  and breakables/toon-airship.glb, toon-plane.glb and toon-helicopter.glb.
//  Three toys hang in the air at once. A tap on one, or the button, aims at it; what is hit is up to the ball.
//  How a shot is judged: arcade.html works out the whole flight before the ball moves and offers it here (flight). The path is laid against
//  the pieces of all three where they hang; at the first one the ball meets, the rest of the path is changed: it glances off and falls
//  (PlaneCore.glance), and the camera, which is planned from the path, stays with the wreck. When the ball is there on the screen (moving),
//  the toy breaks. The turn moves on when the ball has stopped (landed), one result per shot. The toys hold still while a ball is in the air.
//  The carry on the screen is still the shot's own. The game's shots are not booked in the range session, the shot bank or the bag.
// ================================================================
(function (root) {
    'use strict';
    if (typeof document === 'undefined') return;
    const C = root.PlaneCore, S = root.MiniGameShell, B = root.Breakable;
    if (!C || !S || !B) return;
    const FILES = 'breakables/', V = '.glb?v=2';
    const TXT = {
        sv: { title: 'Flygjakten', intro: 'Tre mål i luften som går i bitar. Luftskeppet är lättast (1 poäng), planet ger 2 eller 3 och helikoptern 4 eller 5. Tryck på det du vill sikta på. Fem slag var.',
              level: { near: 'Nära', middle: 'Mellan', far: 'Långt' }, up: '{d} upp', p: '{n} p', points: 'poäng', shot: '{n} träffar', next: '🎯 Byt',
              hit: { ship: 'Luftskeppet! +{n} 💥', plane: 'Planet! +{n} 💥', planeBest: 'Mitt i planet! +{n} 💥', heli: 'Helikoptern! +{n} 💥', heliBest: 'Rotorn! +{n} 💥' }, close: 'Nära!',
              miss: { high: 'För högt', low: 'För lågt', left: 'För långt åt vänster', right: 'För långt åt höger', short: 'För kort' }, loading: 'Hämtar målen …', failed: 'Målen gick inte att hämta. Tryck Starta igen.',
              confirmQuit: 'Avsluta Flygjakten?', star: 'nästa stjärna vid {p} poäng' },
        en: { title: 'Plane Hunt', intro: 'Three targets in the air that fall to pieces. The airship is easiest (1 point), the plane gives 2 or 3 and the helicopter 4 or 5. Tap the one you want to aim at. Five shots each.',
              level: { near: 'Near', middle: 'Middle', far: 'Far' }, up: '{d} up', p: '{n} pts', points: 'points', shot: '{n} hits', next: '🎯 Next',
              hit: { ship: 'The airship! +{n} 💥', plane: 'The plane! +{n} 💥', planeBest: 'Right in the plane! +{n} 💥', heli: 'The helicopter! +{n} 💥', heliBest: 'The rotor! +{n} 💥' }, close: 'Close!',
              miss: { high: 'Too high', low: 'Too low', left: 'Too far left', right: 'Too far right', short: 'Too short' }, loading: 'Fetching the targets …', failed: 'The targets could not be fetched. Press Start again.',
              confirmQuit: 'Quit Plane Hunt?', star: 'next star at {p} points' }
    };
    // the way each kind's nose points, from straight at the tee (radians), the colours of its chips, and half its width for the shadow
    const LOOK = { ship: { yaw: 2.0, chips: ['#e2b577', '#7a3fb0', '#f6ead0'], r: 3 }, plane: { yaw: 2.5, chips: ['#e2b577', '#d8392b', '#f6ead0'], r: 2.6 }, heli: { yaw: 2.4, chips: ['#e2b577', '#24599c', '#f5b82e'], r: 2.6 } };
    const PCOL = S.PCOL, fill = S.fill, pname = S.pname;
    function L() { return TXT[S.lang()]; }

    let state = null, setup = S.loadSetup('plane', C.LEVEL_KEYS), first = 0, best = null, tee = null, group = null, fx = null;
    // up: the three toys of the player up, by kind: { kind, n, level, copy, spot, at, q, yaw, marks, sign }. wreck: the toy that was hit last
    let models = null, loading = null, up = {}, wreck = null, aims = [], pend = null, raf = 0, then = 0, sway = 1, smoke = 0;
    const pool = {}, tints = {};

    const api = { TXT: TXT };
    api.on = function () { return S.GAME === 'plane'; };
    api.active = function () { return !!(api.on() && state && !state.done); };
    api.state = function () { return state ? JSON.parse(JSON.stringify(state)) : null; };
    api.token = function () { return api.active() ? C.token(state) : null; };
    api.ready = function () { return S.ready(); };

    // ---- the toys -------------------------------------------------------------------------------------------
    // the files, once; a failed try is thrown away, so that the next Start tries again
    function load() {
        if (!loading) {
            loading = Promise.all(C.KINDS.map(function (k) {
                return fetch(FILES + C.TOYS[k].file + V).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); })
                    .then(function (buf) { return new Promise(function (ok, no) { B.parse(buf, ok, no); }); });
            })).then(function (list) {
                const m = {};
                C.KINDS.forEach(function (k, i) { m[k] = list[i]; tints[k] = LOOK[k].chips.map(function (c) { return new root.THREE.Color(c); }); });
                models = m;
                return m;
            });
            loading.catch(function () { loading = null; });
        }
        return loading;
    }
    function ground(x, z) { return S.groundY(x, z, tee ? tee.y : 0); }
    function toys() { return C.KINDS.map(function (k) { return up[k]; }).filter(Boolean); }
    // a whole one of that kind and the level's size that is not in use (at most two of each are made: one up, one a wreck)
    function fresh(level, kind) {
        const key = level + kind, p = pool[key] = pool[key] || { model: B.scaled(models[kind], C.LEVELS[level].scale[kind]), copies: [] };
        let c = p.copies.find(function (x) { return !(wreck && wreck.copy === x) && !toys().some(function (t) { return t.copy === x; }); });
        if (!c) { c = new B.Copy(p.model, { groundY: ground }); p.copies.push(c); }
        c.reset();
        c.crashed = null;
        return c;
    }
    function unmark(t) { if (t && t.marks) { S.discard(t.marks); t.marks = null; t.sign = null; } }
    function away(t) { if (!t) return; unmark(t); if (t.copy.group.parent) t.copy.group.parent.remove(t.copy.group); }
    function clear() { toys().forEach(away); away(wreck); up = {}; wreck = pend = null; }
    // the three of the player up, where they hang; the one that was hit last stays on the ground as a wreck until the next one is hit
    function show() {
        const sc = S.sceneRef(), THREE = root.THREE;
        if (!sc || !models || !tee || !state || state.done) return;
        if (!group) { group = new THREE.Group(); group.name = 'plane-hunt'; sc.add(group); fx = new B.Fx(group); }
        const level = state.players[C.turn(state)].level;
        C.KINDS.forEach(function (kind) {
            const old = up[kind], n = state.air[level][kind];
            if (old && old.level === level && old.n === n && old.copy.state === 'whole') { if (old.sign) old.sign.visible = true; return; }
            delete up[kind];
            if (old && old.copy.state !== 'whole') { away(wreck); unmark(old); wreck = old; } else away(old);
            const s = C.spot(state, level, kind), w = S.world(tee, s.along, s.across);
            // its nose towards the tee and to one side, so that both its length and its width are seen
            const yaw = Math.atan2(-(tee.z - w.z), tee.x - w.x) + (n % 2 ? 1 : -1) * (Math.PI - LOOK[kind].yaw);
            const t = up[kind] = { kind: kind, n: n, level: level, copy: fresh(level, kind), spot: s, at: new THREE.Vector3(w.x, tee.y + s.up, w.z), q: new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0)), yaw: yaw, phase: n + C.KINDS.indexOf(kind) * 2 };
            t.copy.place(t.at, t.q);
            group.add(t.copy.group);
            mark(t);
        });
        aim(aimed());
        if (!raf) { then = performance.now(); raf = requestAnimationFrame(tick); }
    }
    // the kind the player up aims at: the one they aimed at last, the easiest to begin with
    function aimed() { return aims[C.turn(state)] || C.KINDS[0]; }
    function aim(kind) {
        aims[C.turn(state)] = kind;
        S.aimAt(tee, up[kind].spot.aimAlong, up[kind].spot.aimAcross);
        toys().forEach(signUp);
    }
    function aimNext() { if (api.active() && !(root.isBallFlying && root.isBallFlying())) aim(C.KINDS[(C.KINDS.indexOf(aimed()) + 1) % C.KINDS.length]); }
    // how high and how far away it hangs: a soft shadow on the ground, a line up to it, and a sign over it
    function mark(t) {
        const THREE = root.THREE, s = t.spot, y = ground(t.at.x, t.at.z), c = { x: t.at.x, y: y, z: t.at.z };
        t.marks = new THREE.Group(); group.add(t.marks);
        const disc = S.drapeRing(c, 0, LOOK[t.kind].r * s.scale, 0.06, S.groundMat({ color: 0x0f172a, opacity: 0.28 }));
        disc.renderOrder = 2; t.marks.add(disc);
        const low = t.at.y - under(t), line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(c.x, y + 0.1, c.z), new THREE.Vector3(c.x, Math.max(y + 0.2, low), c.z)]),
            new THREE.LineDashedMaterial({ color: 0xffffff, dashSize: 0.3 * s.scale, gapSize: 0.25 * s.scale, transparent: true, opacity: 0.8 }));
        line.computeLineDistances(); t.marks.add(line);
    }
    function under(t) { return (t.kind === 'ship' ? 2.9 : 1.9) * t.spot.scale; }
    // its points and its distance; of the one aimed at also how high it hangs, and the others are fainter
    function signUp(t) {
        const THREE = root.THREE;
        if (!t.marks) return;
        if (t.sign) { S.discard(t.sign); t.sign = null; }
        const s = t.spot, on = t.kind === aimed(), toy = C.TOYS[t.kind], cv = document.createElement('canvas'), x = cv.getContext('2d');
        cv.width = 512; cv.height = 250;
        x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round'; x.strokeStyle = 'rgba(2,6,23,0.85)';
        const line = function (txt, px, yy, col) { x.fillStyle = col; x.font = '900 ' + px + 'px Inter, system-ui, sans-serif'; x.lineWidth = px * 0.22; x.strokeText(txt, 256, yy); x.fillText(txt, 256, yy); };
        line(fill(L().p, { n: toy.points === toy.bestPoints ? toy.points : toy.points + '–' + toy.bestPoints }), 84, on ? 48 : 118, '#fde047');
        line(S.dist(s.dist), 68, on ? 132 : 204, '#ffffff');
        if (on) line(fill(L().up, { d: root.useMeters === false ? Math.round(s.up * 3.28084) + ' ft' : Math.round(s.up) + ' m' }), 52, 208, '#ffffff');
        // on a phone held sideways: larger, and under a toy that hangs so high that the bar would cover the sign
        const flat = root.innerHeight < 480, wide = (s.dist + 7) * (flat ? 0.28 : 0.19), tall = wide * 250 / 512, below = flat && s.up / s.dist > 0.2;
        const sign = t.sign = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), transparent: true, opacity: on ? 1 : 0.8, depthTest: false, depthWrite: false }));
        sign.scale.set(wide, tall, 1);
        sign.position.set(t.at.x, below ? t.at.y - under(t) - tall * (on ? 0.5 : 0.2) : t.at.y + 2.3 * s.scale + tall * 0.5, t.at.z); sign.renderOrder = on ? 7 : 6;
        t.marks.add(sign);
    }
    let _v = null, _e = null, _q = null;
    function tick(now) {
        raf = 0;
        if (!toys().length && !wreck) return;
        const THREE = root.THREE, dt = Math.min(0.05, Math.max(0, (now - then) / 1000));
        then = now;
        _v = _v || new THREE.Vector3(); _e = _e || new THREE.Euler(0, 0, 0, 'YXZ'); _q = _q || new THREE.Quaternion();
        // they sway a little, and hold still for a ball in the air (they are judged where they hang)
        const still = !!(pend && !pend.shown), cam = root.G && root.G.camera;
        sway += ((still ? 0 : 1) - sway) * Math.min(1, dt * 6);
        toys().concat(wreck ? [wreck] : []).forEach(function (o) {
            const c = o.copy, k = o.spot.scale;
            // the camera flies past a whole one on its way to the one that was hit: out of its way, not through it
            c.group.visible = !(cam && pend && c.state === 'whole' && cam.position.distanceTo(o.at) < 7 * k);
            if (c.state === 'whole') {
                const t = now / 1000 + o.phase, shake = pend && pend.kind === 'close' && pend.shown && pend.target === o.kind ? Math.max(0, 1 - (now - pend.t0) / 1400) : 0;   // a ball close by: it wobbles
                _v.copy(o.at); _v.y += Math.sin(t * 1.5) * 0.16 * k * (still ? 0 : sway);
                _e.set(Math.sin(t * 1.1) * 0.07 * sway + Math.sin(t * 22) * 0.28 * shake, o.yaw, Math.sin(t * 1.7) * 0.03 * sway);
                c.place(_v, _q.setFromEuler(_e));
            } else if (c.resting) return;
            const was = c.state;
            c.update(dt);
            if (c.state === 'falling') {
                smoke -= dt;
                if (smoke < 0) { smoke = 0.06; fx.puff(c.body.position, (0.5 + Math.random() * 0.4) * k, 1500, Math.random() < 0.5 ? '#6b6470' : '#97909c', _v.set(0, 1.4, 0)); }
            }
            if (was === 'falling' && c.state === 'broken' && c.crashed) crash(o);
        });
        fx.update(dt, ground);
        raf = requestAnimationFrame(tick);
    }
    function boom(o, at, v) {
        const k = o.spot.scale, V3 = root.THREE.Vector3;
        fx.chips(at, v, 30, k, tints[o.kind]);
        for (let i = 0; i < 5; i++) fx.puff(new V3(at.x + (Math.random() - 0.5) * k, at.y + (Math.random() - 0.5) * k, at.z + (Math.random() - 0.5) * k), (0.6 + Math.random() * 0.5) * k, 900, '#ffffff');
    }
    function crash(o) {
        const V3 = root.THREE.Vector3, k = o.spot.scale, at = o.copy.crashed;
        fx.chips(at, new V3(0, 24, 0), 36, k, tints[o.kind]);
        for (let i = 0; i < 8; i++) fx.puff(new V3(at.x + (Math.random() * 4 - 2) * k, at.y + 0.4, at.z + (Math.random() * 4 - 2) * k), (0.5 + Math.random() * 0.5) * k, 1100, '#e9dcc0', new V3(Math.random() * 4 - 2, 1.2, Math.random() * 4 - 2));
        sound('playTreeHit');
    }
    function sound(name) { if (root.AudioEngine && root.AudioEngine[name]) try { root.AudioEngine[name](); } catch (e) { /* no sound */ } }

    // ---- a shot ---------------------------------------------------------------------------------------------
    // The shot of the turn now is about to fly: what it will meet. pend: { tok, i (the point of the path where it happens), kind, target, part, at, v, why }
    api.flight = function (tok, result) {
        if (!api.active() || tok !== C.token(state) || !toys().length || !result || !result.path || !result.path.length) return;
        const THREE = root.THREE, path = result.path, pts = [];
        for (let i = 0; i < path.length && path[i].phase === 'flight'; i++) pts.push(new THREE.Vector3(path[i].x, path[i].z, -path[i].y));
        // each toy where it hangs: the first one that is hit, else the first one it goes close by
        let m = null, o = null, kind = null;
        toys().forEach(function (t) {
            t.copy.place(t.at, t.q);
            if (t.sign) t.sign.visible = false;   // the camera comes close during a flight: the signs would fill the picture
            const w = t.copy.meet(pts, C.CLOSE * t.spot.scale), k = w ? C.reach(w.d, t.spot.scale) : null;
            if (k && (!m || (k === 'hit' && kind !== 'hit') || (k === kind && w.i < m.i))) { m = w; o = t; kind = k; }
        });
        if (kind) result.room = 12 * o.spot.scale;   // the whole toy, and its pieces, stay in the picture
        if (kind === 'hit') {
            const q = path[m.i];
            pend = { tok: tok, i: m.i, kind: 'hit', target: o.kind, part: m.piece.def.part, at: m.at, v: new THREE.Vector3(q.vx, q.vz, -q.vy) };
            const falls = Math.sqrt(2 * Math.max(1, m.at.y - ground(m.at.x, m.at.z)) / 9.81);
            result.path = C.glance(path, m.i, { x: m.at.x, y: -m.at.z, z: m.at.y }, function (x, y) { return ground(x, -y); }, falls + 1.8);
            return;
        }
        // past them: where it was when it had come as far out as the one it went by, or the one aimed at, and which way that was wrong
        const s = (o || up[aimed()]).spot;
        let i = pts.findIndex(function (p) { return Math.hypot(p.x - tee.x, p.z - tee.z) >= s.dist; });
        const why = i < 0 ? 'short' : C.wrong(S.frame(tee, pts[i].x, pts[i].z), pts[i].y - tee.y, s);
        if (i < 0) i = pts.length - 1;
        pend = { tok: tok, i: m ? m.i : i, kind: kind || 'miss', target: o ? o.kind : null, why: why };
    };
    // the ball is at that point of its path now
    api.moving = function (tok, tick) {
        if (!pend || pend.shown || pend.tok !== tok || tick < pend.i || !api.active()) return;
        pend.shown = true; pend.t0 = performance.now();
        const t = L(), r = C.applyShot(state, tok, pend).result, col = PCOL[r.player];
        if (r.kind === 'hit') {
            const o = up[r.target];
            away(wreck); wreck = null;   // one broken toy at a time: each is up to 45 pieces to draw
            unmark(o);
            boom(o, pend.at, pend.v);
            o.copy.hit(pend.at, pend.v);
            S.word(fill(t.hit[r.points > C.TOYS[r.target].points ? r.target + 'Best' : r.target], { n: r.points }), col);
            sound('playTreeHit'); sound('playPop');
        } else if (r.kind === 'close') S.word(t.close + ' ' + t.miss[pend.why], '#e2e8f0', 1700);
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
        // the next toys, the aim and the bar are up at once (a launch monitor shot that came in during the flight is played as soon as the ball
        // is back on the tee); only the words wait
        if (!state.done) show();
        else { toys().forEach(unmark); if (state.players.length === 1) best = S.record('air:' + state.players[0].level, state.players[0].points); }
        bar();
        const roundId = state.id, shotNo = state.taken;
        setTimeout(function () {
            if (!state || state.id !== roundId || state.taken !== shotNo) return;
            if (state.done) { resultCard(); if (state.players.some(function (p) { return p.points > 0; })) S.cheer(); return; }
            if (state.players.length > 1) S.word(S.upNext(res.next), PCOL[res.next], 1400);
        }, 1100);
        return res;
    };
    // a tap on one of them aims at it
    api.pick = function (rc) {
        if (!api.active() || !toys().length || (root.isBallFlying && root.isBallFlying())) return false;
        const hit = toys().map(function (t) { return { t: t, h: rc.intersectObjects([t.copy.whole].concat(t.copy.spins.map(function (s) { return s.mesh; }), t.sign ? [t.sign] : []))[0] }; })
            .filter(function (q) { return q.h; }).sort(function (a, b) { return a.h.distance - b.h.distance; })[0];
        if (!hit) return false;
        aim(hit.t.kind);
        return true;
    };

    // ---- the cards and the bar --------------------------------------------------------------------------------
    function setupCard() {
        const t = L();
        document.body.classList.add('mg-air');
        load().catch(function () { /* Start tries again and says so */ });
        S.setupCard({ icon: '🛩️', title: t.title, intro: t.intro, setup: setup, onStart: function () { first = 0; begin(); },
            levels: C.LEVEL_KEYS.map(function (k) { const d = [].concat.apply([], C.KINDS.map(function (q) { return C.LEVELS[k].spots[q].map(function (s) { return s[0]; }); })); return { key: k, label: t.level[k], sub: S.span(Math.min.apply(null, d), Math.max.apply(null, d)) }; }) });
    }
    function quit() { state = null; clear(); bar(); setupCard(); }
    function begin() {
        if (models) { start(); return; }
        S.word(L().loading, '#e2e8f0', 20000);
        load().then(function () { S.word('', '#fff', 1); if (S.cardKind() === 'setup' && !api.active()) start(); }, function () { S.word(L().failed, '#e2e8f0', 3000); });
    }
    function resultCard() {
        const t = L(), st = C.standings(state), one = state.players.length === 1, lv = state.players[0].level;
        S.resultCard({
            title: one ? S.t().over : (st.winner !== null ? fill(S.t().wins, { p: pname(st.winner) }) : S.t().draw),
            sub: one ? '⭐'.repeat(st.stars) + '☆'.repeat(3 - st.stars) + (st.stars < 3 ? ' · ' + fill(t.star, { p: C.STAR_POINTS[lv][st.stars] }) : '') +
                (best ? ' · ' + fill(best.isNew ? S.t().newRecord : S.t().record, { v: best.best }) : '') : null,
            rows: st.order.map(function (i) { const p = state.players[i]; return { color: PCOL[i], name: pname(i), sub: t.level[p.level], value: '🛩️ ' + p.points, valueSub: t.points + ' · 💥 ' + fill(t.shot, { n: p.hits }) }; }),
            onAgain: function () { first = (first + 1) % setup.count; start(); },   // a rematch: the next player begins
            onChange: quit
        });
    }
    function bar() {
        if (!state || state.done) { S.hideBar(); S.aimButton(null); return; }
        S.aimButton(L().next, aimNext);
        const pi = C.turn(state), p = state.players[pi], one = state.players.length === 1;
        const chips = state.players.map(function (q, i) { return { text: fill(L().p, { n: q.points }), color: PCOL[i], up: i === pi && !one }; });
        const won = C.stars(p.points, p.level);
        if (one) chips.push({ text: won < 3 ? '⭐'.repeat(won + 1) + ' ' + fill(L().p, { n: C.STAR_POINTS[p.level][won] }) : '⭐⭐⭐', color: '#facc15' });
        S.bar({ turn: '🛩️ ' + pname(pi), shot: fill(S.t().shot, { i: p.shots.length + 1, n: state.shotsPerPlayer }), color: PCOL[pi], quitText: L().confirmQuit, chips: chips, onQuit: quit });
    }

    // ---- the round ------------------------------------------------------------------------------------------
    function start() {
        tee = S.tee();
        if (!tee || !models) return;
        const list = [];
        for (let i = 0; i < setup.count; i++) list.push({ level: setup.levels[i] });
        clear();
        aims = [];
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
        if (!S.ready() || !models) return false;
        levels.forEach(function (l, i) { if (C.LEVELS[l]) setup.levels[i] = l; });
        setup.count = Math.max(1, Math.min(C.MAX_PLAYERS, levels.length));
        first = 0;
        start();
        return true;
    };
    api.aim = function (kind) { if (api.active() && up[kind]) aim(kind); };
    // for tests: the three that are up, the one aimed at, and what is left of the one that was hit last
    api.info = function () {
        if (!toys().length) return null;
        const out = { aimed: state && !state.done ? aimed() : null, toys: {}, wreck: wreck ? { kind: wreck.kind, state: wreck.copy.state } : null, pend: pend && pend.kind };
        toys().forEach(function (t) { out.toys[t.kind] = { at: t.at.clone(), spot: t.spot, n: t.n, state: t.copy.state, marks: !!t.marks, sign: !!(t.sign && t.sign.visible) }; });
        return out;
    };

    root.PlanePlay = api;
    S.register('plane', { icon: '🛩️', start: setupCard, token: api.token, landed: api.landed, flight: api.flight, moving: api.moving, pick: api.pick, refresh: function () { if (api.active()) { bar(); toys().forEach(signUp); } } });
})(typeof window !== 'undefined' ? window : globalThis);
