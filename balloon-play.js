// ================================================================
//  BALLONGJAKT ON THE PRACTICE RANGE (window.BalloonPlay) — the kids' game as it is played, on top of the ready practice range.
//
//  Opened from the hub's Games card: arcade.html?autorun=new_build&mode=range&template=flat&practice=1&play=1&game=balloons. The
//  range's own panels (session, approach practice) are put away while the game is up; the game's shots are not booked in the range
//  session, the shot bank or the bag (a kid's shots would move the account holder's club averages).
//  A start card (one or two players, a level each: near, middle, far), the balloons in 3D with their hit zones on the ground, a bar with
//  whose turn it is and the stars, a word after each shot (POP!, or how close it was), and a result card (play again, change, hub).
//  arcade.html hands the game each shot: token() when the shot starts (stored with the range shot's input), landed() when the ball has
//  stopped, with where it first came down (scene x/z). The rules are in balloon-core.js; the range frame is RangeSession.rangeFrame.
// ================================================================
(function (root) {
    'use strict';
    if (typeof document === 'undefined') return;
    const C = root.BalloonCore;
    const ON = (function () { try { return new URLSearchParams(root.location.search).get('game') === 'balloons'; } catch (e) { return false; } })();
    const TXT = {
        sv: { title: 'Ballongjakt', intro: 'Slå bollen så att den landar i ballongens ring. Fem slag var.', players: 'Spelare', one: '1 spelare', two: '2 spelare',
              player: 'Spelare {n}', level: { near: 'Nära', middle: 'Mellan', far: 'Långt' }, start: 'Starta', turn: '{p} · slag {i}/{n}',
              pop: 'POP! +{s} ⭐', wave: 'Alla tre! Nya ballonger 🎈', close: 'Nära! {d} från {c}', miss: 'Miss', colors: ['röda', 'gula', 'blå'],
              over: 'Färdigt!', wins: '{p} vinner! 🏆', draw: 'Oavgjort!', stars: 'stjärnor', pops: 'ballonger', again: 'Spela igen', change: 'Ändra',
              hub: 'Till menyn', quit: 'Avsluta', confirmQuit: 'Avsluta Ballongjakt?', upNext: '{p}s tur!' },
        en: { title: 'Balloon Hunt', intro: 'Land the ball inside a balloon\'s ring. Five shots each.', players: 'Players', one: '1 player', two: '2 players',
              player: 'Player {n}', level: { near: 'Near', middle: 'Middle', far: 'Far' }, start: 'Start', turn: '{p} · shot {i}/{n}',
              pop: 'POP! +{s} ⭐', wave: 'All three! New balloons 🎈', close: 'Close! {d} from {c}', miss: 'Miss', colors: ['red', 'yellow', 'blue'],
              over: 'Done!', wins: '{p} wins! 🏆', draw: 'It\'s a draw!', stars: 'stars', pops: 'balloons', again: 'Play again', change: 'Change',
              hub: 'Menu', quit: 'Quit', confirmQuit: 'Quit Balloon Hunt?', upNext: '{p}, your turn!' }
    };
    const YD = 1.09361;
    function L() { return (root.getGolfLanguage && root.getGolfLanguage() === 'en') ? TXT.en : TXT.sv; }
    function esc(s) { return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
    function fill(s, o) { return String(s).replace(/\{(\w+)\}/g, function (m, k) { return o[k] !== undefined ? o[k] : m; }); }
    function dist(m) { return root.useMeters === false ? Math.round(m * YD) + ' yd' : Math.round(m) + ' m'; }
    function span(a, b) { return root.useMeters === false ? Math.round(a * YD) + '–' + Math.round(b * YD) + ' yd' : Math.round(a) + '–' + Math.round(b) + ' m'; }
    function pname(i) { return fill(L().player, { n: i + 1 }); }
    const PCOL = ['#38bdf8', '#f472b6'];

    let state = null, setup = { count: 1, levels: ['near', 'near'] }, tee = null, group = null, meshes = [], fx = [], raf = 0, ready = false, ui = {};

    const api = { TXT: TXT };
    api.on = function () { return ON; };
    api.active = function () { return !!(ON && state && !state.done); };
    api.state = function () { return state ? JSON.parse(JSON.stringify(state)) : null; };
    // the token a shot started now carries (arcade.html stores it with the range shot's input), null when no round is being played
    api.token = function () { return api.active() ? C.token(state) : null; };

    function sceneRef() { try { return typeof scene !== 'undefined' ? scene : null; } catch (e) { return null; } }   // arcade.html's scene (a top-level let)
    function groundY(x, z, fb) { const s = root.localGetTerrainAt ? root.localGetTerrainAt(x, -z) : null; return s && typeof s.z === 'number' ? s.z : fb; }
    function world(t) { return root.RangeSession.fromRangeFrame(tee, t.along, t.across); }

    // ---- the balloons in 3D ----------------------------------------------------------------------------
    function clearMeshes() {
        meshes.forEach(function (m) { if (m.group && group) group.remove(m.group); });
        meshes = [];
    }
    function build() {
        const sc = sceneRef(), THREE = root.THREE;
        if (!sc || !THREE || !tee) return;
        if (!group) { group = new THREE.Group(); group.name = 'balloon-hunt'; sc.add(group); }
        clearMeshes();
        const pi = C.turn(state);
        const p = state.players[pi === null ? 0 : pi];
        C.targets(p.level).forEach(function (t, i) {
            const w = world(t), y = groundY(w.x, w.z, tee.y), col = new THREE.Color(t.color);
            const g = new THREE.Group();
            g.position.set(w.x, y, w.z);
            // the hit zone on the ground: a soft disc and a bright ring at its edge (what the ball has to come down inside)
            const disc = new THREE.Mesh(new THREE.CircleGeometry(t.r, 48), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.18, depthWrite: false }));
            disc.rotation.x = -Math.PI / 2; disc.position.y = 0.06; disc.renderOrder = 2;
            const ring = new THREE.Mesh(new THREE.RingGeometry(Math.max(0.1, t.r - 0.45), t.r, 64), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide }));
            ring.rotation.x = -Math.PI / 2; ring.position.y = 0.08; ring.renderOrder = 3;
            // the balloon: big enough to read from the tee (it grows with the distance), on a string over the middle of its zone
            const size = 0.9 + t.along * 0.035, lift = 2.5 + size * 2.2;
            const ball = new THREE.Mesh(new THREE.SphereGeometry(size, 24, 18), new THREE.MeshStandardMaterial({ color: col, roughness: 0.35, metalness: 0.05, emissive: col, emissiveIntensity: 0.25 }));
            ball.scale.set(1, 1.18, 1); ball.position.y = lift;
            const knot = new THREE.Mesh(new THREE.ConeGeometry(size * 0.18, size * 0.25, 10), ball.material);
            knot.position.y = lift - size * 1.22; knot.rotation.x = Math.PI;
            const str = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0.1, 0), new THREE.Vector3(0, lift - size * 1.3, 0)]), new THREE.LineBasicMaterial({ color: 0xf8fafc }));
            g.add(disc); g.add(ring); g.add(ball); g.add(knot); g.add(str);
            g.visible = !p.popped[i];
            group.add(g);
            meshes.push({ group: g, ball: ball, knot: knot, lift: lift, size: size, phase: i * 1.7, index: i });
        });
        loop();
    }
    // a soft bob of the balloons, and the pop and landing effects, only while the game is on the screen
    function loop() {
        if (raf) return;
        const tick = function (now) {
            raf = 0;
            if (!group) return;
            const t = now / 1000;
            meshes.forEach(function (m) { const dy = Math.sin(t * 1.6 + m.phase) * 0.25; m.ball.position.y = m.lift + dy; m.knot.position.y = m.lift - m.size * 1.22 + dy; });
            fx = fx.filter(function (f) {
                const k = (now - f.t0) / f.ms;
                if (k >= 1) { group.remove(f.obj); return false; }
                f.step(k);
                return true;
            });
            if (meshes.length || fx.length) raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
    }
    function popEffect(i) {
        const m = meshes[i], THREE = root.THREE;
        if (!m || !THREE) return;
        m.group.visible = false;
        const col = m.ball.material.color.clone(), parts = new THREE.Group();
        parts.position.set(m.group.position.x, m.group.position.y + m.lift, m.group.position.z);
        const geo = new THREE.SphereGeometry(m.size * 0.16, 6, 4), mat = new THREE.MeshBasicMaterial({ color: col, transparent: true });
        const dirs = [];
        for (let k = 0; k < 18; k++) {
            const d = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.3, Math.random() - 0.5).normalize().multiplyScalar(m.size * (3 + Math.random() * 3));
            const bit = new THREE.Mesh(geo, mat); parts.add(bit); dirs.push(d);
        }
        group.add(parts);
        fx.push({ obj: parts, t0: performance.now(), ms: 900, step: function (k) {
            parts.children.forEach(function (b, n) { b.position.copy(dirs[n]).multiplyScalar(k); b.position.y -= 4 * k * k; });
            mat.opacity = 1 - k;
        } });
        loop();
    }
    // where the ball came down: a white ring that shrinks and fades (also on a miss, so the kid sees how close it was)
    function landMark(x, z) {
        const THREE = root.THREE;
        if (!group || !THREE) return;
        const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false, side: THREE.DoubleSide });
        const ring = new THREE.Mesh(new THREE.RingGeometry(0.6, 1.0, 40), mat);
        ring.rotation.x = -Math.PI / 2; ring.position.set(x, groundY(x, z, tee.y) + 0.1, z); ring.renderOrder = 4;
        group.add(ring);
        fx.push({ obj: ring, t0: performance.now(), ms: 2600, step: function (k) { const s = 2.2 - 1.2 * k; ring.scale.set(s, s, s); mat.opacity = 1 - k * k; } });
        loop();
    }

    // ---- the screen ----------------------------------------------------------------------------------
    function style() {
        if (document.getElementById('bh-style')) return;
        const s = document.createElement('style');
        s.id = 'bh-style';
        s.textContent = [
            'body.balloon-game #range-session, body.balloon-game #range-practice { display: none !important; }',
            '#bh-bar { position: fixed; top: 12px; left: 50%; transform: translateX(-50%); z-index: 100040; display: flex; align-items: center; gap: 8px; max-width: calc(100vw - 24px);',
            '  font-family: Inter, system-ui, sans-serif; color: #f8fafc; background: rgba(15,23,42,0.86); border: 1px solid #334155; border-radius: 999px; padding: 6px 6px 6px 14px; box-sizing: border-box; }',
            '#bh-bar .bh-turn { font-weight: 800; font-size: 15px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
            '#bh-bar .bh-score { display: flex; gap: 6px; }',
            '#bh-bar .bh-chip { font-weight: 800; font-size: 14px; border-radius: 999px; padding: 4px 10px; background: #1e293b; white-space: nowrap; border: 2px solid transparent; }',
            '#bh-bar .bh-chip.up { border-color: currentColor; }',
            '#bh-bar .bh-quit { min-width: 36px; min-height: 36px; border: none; border-radius: 999px; background: #334155; color: #e2e8f0; font-size: 16px; cursor: pointer; }',
            '@media (max-width: 600px) { #bh-bar { left: 12px; transform: none; max-width: calc(100vw - 80px); padding-left: 10px; gap: 6px; } #bh-bar .bh-turn { font-size: 13px; } #bh-bar .bh-chip { font-size: 13px; padding: 3px 8px; } }',
            '#bh-word { position: fixed; top: 24%; left: 50%; transform: translate(-50%, -50%) scale(0.8); z-index: 100045; pointer-events: none; opacity: 0; transition: opacity .25s, transform .25s;',
            '  font-family: Inter, system-ui, sans-serif; font-weight: 900; font-size: clamp(32px, 8vw, 64px); color: #fff; text-shadow: 0 4px 18px rgba(0,0,0,0.55); text-align: center; white-space: nowrap; }',
            '#bh-word.show { opacity: 1; transform: translate(-50%, -50%) scale(1); }',
            '#bh-card { position: fixed; inset: 0; z-index: 100050; display: flex; align-items: center; justify-content: center; background: rgba(2,6,23,0.6); padding: 16px; box-sizing: border-box; }',
            '#bh-card .bh-box { width: min(440px, 100%); max-height: calc(100vh - 32px); overflow-y: auto; background: #0f172a; border: 1px solid #334155; border-radius: 18px; padding: 22px; box-sizing: border-box;',
            '  font-family: Inter, system-ui, sans-serif; color: #f8fafc; text-align: center; }',
            '#bh-card h2 { margin: 0 0 6px; font-size: 30px; font-weight: 900; }',
            '#bh-card p { margin: 0 0 16px; color: #94a3b8; font-size: 15px; line-height: 1.4; }',
            '#bh-card .bh-row { display: flex; gap: 8px; margin-bottom: 10px; }',
            '#bh-card .bh-lbl { text-align: left; font-weight: 800; font-size: 13px; margin: 12px 0 6px; text-transform: uppercase; letter-spacing: .5px; }',
            '#bh-card button { flex: 1; min-height: 52px; border: 2px solid #334155; border-radius: 14px; background: #1e293b; color: #e2e8f0; font-size: 16px; font-weight: 800; cursor: pointer; font-family: inherit; }',
            '#bh-card button.sel { background: #e2e8f0; color: #0f172a; border-color: #e2e8f0; }',
            '#bh-card button small { display: block; font-size: 11px; font-weight: 600; opacity: .75; }',
            '#bh-card button.go { background: #22c55e; border-color: #22c55e; color: #052e16; font-size: 20px; margin-top: 8px; }',
            '#bh-card .bh-res { display: flex; justify-content: space-between; align-items: center; padding: 12px 14px; border-radius: 12px; background: #1e293b; margin-bottom: 8px; font-weight: 800; font-size: 18px; }',
            '#bh-card .bh-res span { font-weight: 600; font-size: 13px; color: #94a3b8; }'
        ].join('\n');
        document.head.appendChild(s);
    }
    function stop(e) { e.stopPropagation(); }
    function guard(el) { ['pointerdown', 'pointerup', 'mousedown', 'touchstart', 'wheel', 'keydown', 'click'].forEach(function (ev) { el.addEventListener(ev, stop, { passive: ev !== 'click' }); }); }
    function card(html, onClick) {
        let el = document.getElementById('bh-card');
        if (!el) {
            el = document.createElement('div');
            el.id = 'bh-card'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true');
            guard(el);
            el.addEventListener('click', function (e) { const b = e.target.closest('button'); if (b && ui.onCard) ui.onCard(b.dataset); });
            document.body.appendChild(el);
        }
        ui.onCard = onClick;
        el.innerHTML = '<div class="bh-box">' + html + '</div>';
        el.style.display = 'flex';
        const first = el.querySelector('button.go') || el.querySelector('button');
        if (first) try { first.focus({ preventScroll: true }); } catch (err) { /* old browser */ }
    }
    function hideCard() { const el = document.getElementById('bh-card'); if (el) el.style.display = 'none'; ui.onCard = null; }

    function setupCard() {
        const t = L();
        let h = '<h2>🎈 ' + esc(t.title) + '</h2><p>' + esc(t.intro) + '</p>';
        h += '<div class="bh-lbl">' + esc(t.players) + '</div><div class="bh-row">' +
             '<button data-n="1" class="' + (setup.count === 1 ? 'sel' : '') + '">' + esc(t.one) + '</button>' +
             '<button data-n="2" class="' + (setup.count === 2 ? 'sel' : '') + '">' + esc(t.two) + '</button></div>';
        for (let i = 0; i < setup.count; i++) {
            h += '<div class="bh-lbl" style="color:' + PCOL[i] + '">' + esc(pname(i)) + '</div><div class="bh-row">';
            C.LEVEL_KEYS.forEach(function (k) {
                const ts = C.targets(k);
                h += '<button data-p="' + i + '" data-level="' + k + '" class="' + (setup.levels[i] === k ? 'sel' : '') + '">' + esc(t.level[k]) +
                     '<small>' + span(ts[0].along, ts[2].along) + '</small></button>';
            });
            h += '</div>';
        }
        h += '<div class="bh-row"><button class="go" data-act="start">' + esc(t.start) + ' 🎈</button></div>';
        card(h, function (d) {
            if (d.n) { setup.count = Number(d.n); setupCard(); }
            else if (d.level) { setup.levels[Number(d.p)] = d.level; setupCard(); }
            else if (d.act === 'start') start();
        });
    }
    function resultCard() {
        const t = L(), st = C.standings(state);
        let h = '<h2>' + esc(state.players.length > 1 ? (st.winner !== null ? fill(t.wins, { p: pname(st.winner) }) : t.draw) : t.over) + '</h2><p></p>';
        st.order.forEach(function (i) {
            const p = state.players[i];
            h += '<div class="bh-res" style="color:' + PCOL[i] + '">' + esc(pname(i)) + ' <span>' + esc(t.level[p.level]) + '</span><div>⭐ ' + p.stars + ' <span>' + esc(t.stars) + ' · 🎈 ' + p.pops + ' ' + esc(t.pops) + '</span></div></div>';
        });
        h += '<div class="bh-row" style="margin-top:12px"><button class="go" data-act="again">' + esc(t.again) + '</button></div>' +
             '<div class="bh-row"><button data-act="change">' + esc(t.change) + '</button><button data-act="hub">' + esc(t.hub) + '</button></div>';
        card(h, function (d) {
            if (d.act === 'again') start();
            else if (d.act === 'change') { state = null; bar(); setupCard(); }
            else if (d.act === 'hub') root.location.href = 'arcade_hub.html';
        });
    }
    function bar() {
        let el = document.getElementById('bh-bar');
        if (!state || state.done) { if (el) el.style.display = 'none'; return; }
        if (!el) {
            el = document.createElement('div');
            el.id = 'bh-bar';
            el.innerHTML = '<div class="bh-turn" aria-live="polite"></div><div class="bh-score"></div><button class="bh-quit" type="button">✕</button>';
            guard(el);
            el.querySelector('.bh-quit').addEventListener('click', function () {
                if (root.confirm && !root.confirm(L().confirmQuit)) return;
                state = null; clearMeshes(); bar(); setupCard();
            });
            document.body.appendChild(el);
        }
        const t = L(), pi = C.turn(state), p = state.players[pi];
        el.querySelector('.bh-quit').setAttribute('aria-label', t.quit);
        el.querySelector('.bh-turn').innerHTML = '🎈 ' + esc(fill(t.turn, { p: pname(pi), i: p.shots.length + 1, n: state.shotsPerPlayer }));
        el.querySelector('.bh-turn').style.color = PCOL[pi];
        el.querySelector('.bh-score').innerHTML = state.players.map(function (q, i) {
            return '<span class="bh-chip' + (i === pi && state.players.length > 1 ? ' up' : '') + '" style="color:' + PCOL[i] + '">⭐ ' + q.stars + '</span>';
        }).join('');
        el.style.display = 'flex';
    }
    // only the stars on the bar (after a shot, before the turn moves on)
    function stars() {
        const el = document.getElementById('bh-bar');
        if (!el || !state) return;
        const chips = el.querySelectorAll('.bh-chip');
        state.players.forEach(function (q, i) { if (chips[i]) chips[i].textContent = '⭐ ' + q.stars; });
    }
    function word(text, color, ms) {
        let el = document.getElementById('bh-word');
        if (!el) { el = document.createElement('div'); el.id = 'bh-word'; el.setAttribute('aria-live', 'assertive'); document.body.appendChild(el); }
        el.textContent = text; el.style.color = color || '#fff';
        el.classList.add('show');
        clearTimeout(ui.wordTimer);
        ui.wordTimer = setTimeout(function () { el.classList.remove('show'); }, ms || 1800);
    }
    // the aim of the player up: their nearest balloon still up (the swing meter's shot plan then picks a club for that distance)
    function aimAtBalloon() {
        if (!api.active() || typeof root.setAimPoint !== 'function') return;
        const pi = C.turn(state), p = state.players[pi], ts = C.targets(p.level);
        const t = ts.filter(function (x, i) { return !p.popped[i]; })[0] || ts[0];
        const w = world(t);
        root.setAimPoint(w.x, groundY(w.x, w.z, tee.y), w.z);
    }

    // ---- the round --------------------------------------------------------------------------------------
    function start() {
        const home = root.rangeHome && root.rangeHome();
        if (!home) return;
        tee = { x: home.x, y: home.y, z: home.z, rot: home.dir };
        const id = 'bh' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
        state = C.newRound(setup.levels.slice(0, setup.count).map(function (l) { return { level: l }; }), id);
        hideCard();
        build();
        bar();
        if (typeof root.placeRangeBall === 'function') try { root.placeRangeBall(true); } catch (e) { /* not ready */ }
        aimAtBalloon();
        if (state.players.length > 1) word(fill(L().upNext, { p: pname(0) }), PCOL[0], 1400);
    }
    // A finished shot (arcade.html, when the ball has stopped on the range): tok the token it was started with, out the flight's result
    // (landX/landZ: where it first came down, scene coordinates). Exactly one result per shot: a shot with no token, another turn's token
    // or no landing gives none, and the turn stays. Returns the result, or null.
    api.landed = function (tok, out) {
        if (!api.active() || !tok || !out || typeof out.landX !== 'number' || typeof out.landZ !== 'number' || !isFinite(out.landX) || !isFinite(out.landZ)) return null;
        const land = root.RangeSession.rangeFrame(tee, out.landX, out.landZ);
        const before = state, r = C.applyShot(state, tok, land);
        if (!r) return null;
        state = r.state;
        const t = L(), res = r.result, ts = C.targets(before.players[res.player].level);
        landMark(out.landX, out.landZ);
        if (res.hit !== null) {
            popEffect(res.hit);
            word(fill(t.pop, { s: res.stars }), ts[res.hit].color);
            if (root.AudioEngine && root.AudioEngine.playPop) try { root.AudioEngine.playPop(); } catch (e) { /* no sound */ }
        } else if (res.nearest !== null && res.miss <= 6) {
            word(fill(t.close, { d: dist(Math.max(1, res.miss)), c: t.colors[res.nearest] }), '#e2e8f0');
        } else {
            word(t.miss, '#94a3b8', 1200);
        }
        // what comes next, once the pop has been seen: a new wave, the other player's balloons, or the result card
        const roundId = state.id;
        setTimeout(function () {
            if (!state || state.id !== roundId) return;
            if (state.done) { bar(); resultCard(); return; }
            if (res.newWave) word(t.wave, '#facc15', 1500);
            else if (state.players.length > 1) word(fill(t.upNext, { p: pname(res.next) }), PCOL[res.next], 1400);
            if (res.newWave || state.players.length > 1) build();
            bar();
            aimAtBalloon();
        }, res.hit !== null ? 1300 : 900);
        stars();   // the stars at once; whose turn it is once the pop has been seen (above)
        return res;
    };
    // the range's own panels away while the game is up, the start card once the practice range is ready to hit from
    function init() {
        if (!ON || ready) return;
        const t0 = Date.now();
        const wait = setInterval(function () {
            const okay = root._courseLoading === false && root.rangeHome && root.rangeHome() && sceneRef() && root.THREE && root.RangeSession && root.RangeSession.rangeFrame;
            if (!okay) { if (Date.now() - t0 > 120000) clearInterval(wait); return; }
            clearInterval(wait);
            ready = true;
            style();
            document.body.classList.add('balloon-game');
            if (root.RangePractice && root.RangePractice.stop) root.RangePractice.stop();
            if (root.RangeSession && root.RangeSession.stop) root.RangeSession.stop();
            root._combineAimDist = null;
            setupCard();
        }, 200);
    }
    api.start = function (players) {   // for tests: [{ level }, ...]
        if (!ready) return false;
        setup.count = Math.max(1, Math.min(C.MAX_PLAYERS, (players || []).length || 1));
        (players || []).forEach(function (p, i) { if (p && C.LEVELS[p.level]) setup.levels[i] = p.level; });
        start();
        return true;
    };
    api.ready = function () { return ready; };
    api.balloonsAt = function () { return meshes.map(function (m) { return { x: m.group.position.x, z: m.group.position.z, visible: m.group.visible }; }); };

    root.BalloonPlay = api;
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(typeof window !== 'undefined' ? window : globalThis);
