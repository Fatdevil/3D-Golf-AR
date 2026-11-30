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
              hub: 'Till menyn', quit: 'Avsluta', confirmQuit: 'Avsluta Ballongjakt?', upNext: '{p}s tur!',
              input: 'Slå med', swing: 'Svingen', lm: 'Launch monitor', lmOn: 'ansluten', lmOff: 'inte ansluten', pressStart: 'Tryck Starta först 🎈',
              log: '⬇ Mätdata ({n} LM-slag)', clearLog: 'Töm mätdata', confirmClear: 'Tömma mätdatan på den här enheten?' },
        en: { title: 'Balloon Hunt', intro: 'Land the ball inside a balloon\'s ring. Five shots each.', players: 'Players', one: '1 player', two: '2 players',
              player: 'Player {n}', level: { near: 'Near', middle: 'Middle', far: 'Far' }, start: 'Start', turn: '{p} · shot {i}/{n}',
              pop: 'POP! +{s} ⭐', wave: 'All three! New balloons 🎈', close: 'Close! {d} from {c}', miss: 'Miss', colors: ['red', 'yellow', 'blue'],
              over: 'Done!', wins: '{p} wins! 🏆', draw: 'It\'s a draw!', stars: 'stars', pops: 'balloons', again: 'Play again', change: 'Change',
              hub: 'Menu', quit: 'Quit', confirmQuit: 'Quit Balloon Hunt?', upNext: '{p}, your turn!',
              input: 'Hit with', swing: 'The swing', lm: 'Launch monitor', lmOn: 'connected', lmOff: 'not connected', pressStart: 'Press Start first 🎈',
              log: '⬇ Measurements ({n} LM shots)', clearLog: 'Clear measurements', confirmClear: 'Clear the measurements on this device?' }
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

    // ---- the input and the measurement log ---------------------------------------------------------------------------------------
    function inputMode() { return root.SwingEngine && root.SwingEngine.getInputMode ? root.SwingEngine.getInputMode() : null; }
    function lmUp() { return !!root.lmConnected; }
    // Every launch monitor shot of a round, kept on this device (balloon-validate.js reads the file): the launch values as they came, the aim
    // it was hit at, where the game brought it down, the level and which balloons were up, and the launch monitor's own carry when it sent one.
    // Swing shots are not kept: they are the game's own flight, nothing to measure.
    const LOG_KEY = 'golf_balloon_lm_log', LOG_MAX = 1000;
    function readLog() { try { const a = JSON.parse(localStorage.getItem(LOG_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
    function writeLog(a) { try { localStorage.setItem(LOG_KEY, JSON.stringify(a.slice(-LOG_MAX))); } catch (e) { /* storage full or blocked: this shot is not kept */ } }
    function n(v) { return typeof v === 'number' && isFinite(v) ? v : null; }
    function r3(v) { return n(v) === null ? null : Math.round(v * 1000) / 1000; }
    function logShot(before, res, land, out, input) {
        if (!input || input.source !== 'LM') return;
        const p = before.players[res.player], dir = root.shotAimDir;
        // the aim line of this shot (scene x/z) in the range frame: the frame of the point one metre down it, less the tee's
        const aim = dir ? root.RangeSession.rangeFrame(tee, tee.x + dir.x, tee.z + dir.z) : null;
        const ref = input.ref && input.ref.carry && typeof input.ref.carry.value === 'number' ? input.ref.carry : null;
        const row = {
            t: Date.now(), round: before.id, level: p.level, player: res.player, shot: res.shot, popped: p.popped.map(function (x) { return x ? '1' : '0'; }).join(''),
            hit: res.hit === null ? -1 : res.hit, aim_along: aim ? r3(aim.along) : null, aim_across: aim ? r3(aim.across) : null,
            land_along: r3(land.along), land_across: r3(land.across), game_carry_m: r3(out.carry), game_side_m: r3(out.offline),
            ball_speed_mph: n(input.ballSpeed), launch_deg: n(input.launch), spin_rpm: n(input.spin), spin_axis_deg: n(input.spinAxis), hla_deg: n(input.hla),
            club_speed_mph: n(input.clubSpeed), measured: input.raw && Array.isArray(input.raw.measured) ? input.raw.measured.slice() : [],
            estimated: Array.isArray(input.estimated) ? input.estimated.slice() : [], lm_shot_number: input.raw ? n(input.raw.shotNumber) : null,
            device: input.device || '', lm_carry_m: ref ? r3(ref.unit === 'yd' ? ref.value / YD : ref.value) : null,
            physics: root.GolfPhysics && root.GolfPhysics.VERSION ? String(root.GolfPhysics.VERSION) : ''
        };
        const a = readLog(); a.push(row); writeLog(a);
    }
    function downloadLog() {
        const rows = readLog();
        if (!rows.length || !root.BalloonValidate) return;
        const blob = new Blob(['\uFEFF' + root.BalloonValidate.toCSV(rows)], { type: 'text/csv;charset=utf-8' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'ballongjakt-matning-' + new Date().toISOString().slice(0, 10) + '.csv';
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
    }
    api.log = readLog;   // for tests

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
            '#bh-card .bh-log button { min-height: 40px; font-size: 13px; font-weight: 700; color: #94a3b8; }',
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
    function hideCard() { const el = document.getElementById('bh-card'); if (el) el.style.display = 'none'; ui.onCard = null; ui.card = null; }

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
        // the swing on the screen, or the launch monitor (with whether its bridge is connected): the same balloons, the same rule
        const mode = inputMode(), up = lmUp();
        ui.lmShown = up;
        h += '<div class="bh-lbl">' + esc(t.input) + '</div><div class="bh-row">' +
             '<button data-input="SWING" class="' + (mode !== 'LM' ? 'sel' : '') + '">🏌️ ' + esc(t.swing) + '</button>' +
             '<button data-input="LM" class="' + (mode === 'LM' ? 'sel' : '') + '">📡 ' + esc(t.lm) + '<small style="color:' + (up ? '#4ade80' : '#f87171') + '">' + esc(up ? t.lmOn : t.lmOff) + '</small></button></div>';
        h += '<div class="bh-row"><button class="go" data-act="start">' + esc(t.start) + ' 🎈</button></div>';
        card(h, function (d) {
            if (d.n) { setup.count = Number(d.n); setupCard(); }
            else if (d.level) { setup.levels[Number(d.p)] = d.level; setupCard(); }
            else if (d.input) { if (root.SwingEngine && root.SwingEngine.setInputMode) root.SwingEngine.setInputMode(d.input); setupCard(); }
            else if (d.act === 'start') start();
        });
        ui.card = 'setup';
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
        // the measurement log (launch monitor shots), for the grown-up checking the game against the launch monitor's own numbers
        const logged = readLog().length;
        if (logged) h += '<div class="bh-row bh-log"><button data-act="log">' + esc(fill(t.log, { n: logged })) + '</button><button data-act="clearlog">' + esc(t.clearLog) + '</button></div>';
        card(h, function (d) {
            if (d.act === 'again') start();
            else if (d.act === 'change') { state = null; bar(); setupCard(); }
            else if (d.act === 'hub') root.location.href = 'arcade_hub.html';
            else if (d.act === 'log') downloadLog();
            else if (d.act === 'clearlog') { if (!root.confirm || root.confirm(t.confirmClear)) { writeLog([]); resultCard(); } }
        });
        ui.card = 'result';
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
        }).join('') + (inputMode() === 'LM' ? '<span class="bh-chip bh-lm" title="' + esc(t.lm + ': ' + (lmUp() ? t.lmOn : t.lmOff)) + '" style="color:' + (lmUp() ? '#4ade80' : '#f87171') + '">📡</span>' : '');
        el.style.display = 'flex';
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
    api.landed = function (tok, out, input) {
        // a shot hit while the start card is up (a launch monitor does not wait for the button): no result, and a word on what to do
        if (ON && ready && !api.active() && !tok && ui.card === 'setup') { word(L().pressStart, '#e2e8f0', 1600); return null; }
        if (!api.active() || !tok || !out || typeof out.landX !== 'number' || typeof out.landZ !== 'number' || !isFinite(out.landX) || !isFinite(out.landZ)) return null;
        const land = root.RangeSession.rangeFrame(tee, out.landX, out.landZ);
        const before = state, r = C.applyShot(state, tok, land);
        if (!r) return null;
        state = r.state;
        const t = L(), res = r.result, ts = C.targets(before.players[res.player].level);
        logShot(before, res, land, out, input);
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
        // The arena, the aim and the bar follow the turn at once: a shot can come in right away (a launch monitor shot that arrived during
        // the flight is played as soon as the ball is back on the tee), and it carries the next turn's token, so it must fly at and be
        // judged against the same balloons. The pop and the landing ring are effects of their own and play on; only the words wait.
        if (!state.done) {
            if (res.newWave || state.players.length > 1) build();
            aimAtBalloon();
        }
        bar();
        const roundId = state.id, shotNo = state.taken;
        setTimeout(function () {
            if (!state || state.id !== roundId || state.taken !== shotNo) return;   // another shot since: its own words
            if (state.done) { resultCard(); return; }
            if (res.newWave) word(t.wave, '#facc15', 1500);
            else if (state.players.length > 1) word(fill(t.upNext, { p: pname(res.next) }), PCOL[res.next], 1400);
        }, res.hit !== null ? 1300 : 900);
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
            // the start card follows the launch monitor's bridge as it connects or drops (it also switches the input to LM by itself)
            setInterval(function () { if (ui.card === 'setup' && lmUp() !== ui.lmShown) setupCard(); }, 1000);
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
