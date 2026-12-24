// ================================================================
//  MINI GAME SHELL (window.MiniGameShell) — what the kids' mini games on the practice range share: the start card (one to four players and
//  their names, a level each,
//  the swing or the launch monitor), the bar with whose turn it is, the big word after a shot, the result card, waiting for the range,
//  putting the range's own panels away, and the hand-over of each range shot from arcade.html to the game that is on.
//
//  A game is opened with ?game=<id> on the ready practice range (arcade.html?autorun=new_build&mode=range&template=flat&practice=1&play=1).
//  It registers itself (register(id, game)); only the game named in the address is ever on. arcade.html asks the shell for the token of the
//  turn when a shot starts (token()) and hands it the shot when the ball has stopped (landed(token, result, input)); the game's own rules
//  decide what the shot did. The moment the ball first comes down it calls touched(token, result), so that the pop or the splash is seen
//  there and then, while the camera is at the landing (the turn itself moves on when the ball has stopped). A tap on the picture is offered
//  to the game first (pick(raycaster)): a tap on a balloon aims at it. The games: Ballongjakt (balloon-play.js), Färgkriget (paint-play.js), Närmast
//  flaggan (pin-play.js), Flygjakten (plane-play.js), Klosskrossen (brick-play.js), which also stands in the ball's way (wall) and has its own camera (picture).
// ================================================================
(function (root) {
    'use strict';
    if (typeof document === 'undefined') return;
    const GAME = (function () { try { return new URLSearchParams(root.location.search).get('game') || null; } catch (e) { return null; } })();
    const TXT = {
        sv: { players: 'Antal spelare', name: 'Namn på spelare {n}', names: 'Namn (om ni vill)', level: 'Nivå', player: 'Spelare {n}', input: 'Slå med', swing: 'Svingen', lm: 'Launch monitor',
              lmOn: 'ansluten', lmOff: 'inte ansluten', start: 'Starta', again: 'Spela igen', change: 'Ändra', hub: 'Till menyn', quit: 'Avsluta',
              pressStart: 'Tryck Starta först', pressAgain: 'Tryck Spela igen först', upNext: '{p}:s tur!', shot: 'slag {i}/{n}', record: 'Rekord: {v}', newRecord: 'Nytt rekord: {v}! 🎉', wins: '{p} vinner! 🏆', draw: 'Oavgjort!', over: 'Färdigt!' },
        en: { players: 'Number of players', name: 'Name of player {n}', names: 'Names (if you like)', level: 'Level', player: 'Player {n}', input: 'Hit with', swing: 'The swing', lm: 'Launch monitor',
              lmOn: 'connected', lmOff: 'not connected', start: 'Start', again: 'Play again', change: 'Change', hub: 'Menu', quit: 'Quit',
              pressStart: 'Press Start first', pressAgain: 'Press Play again first', upNext: '{p}, your turn!', shot: 'shot {i}/{n}', record: 'Best: {v}', newRecord: 'New best: {v}! 🎉', wins: '{p} wins! 🏆', draw: 'It\'s a draw!', over: 'Done!' }
    };
    const YD = 1.09361;
    // the players' colours: told apart from each other and from the grass, also by the colour blind
    const PCOL = ['#38bdf8', '#f472b6', '#fde047', '#8b5cf6'], MAX = PCOL.length, NAME_MAX = 12;
    const games = {};
    let ready = false, ui = {}, current = null;

    const S = { GAME: GAME, TXT: TXT, PCOL: PCOL, YD: YD };
    // a player's colour as text: the violet is too dark to read on the dark cards, a lighter one there
    S.ink = function (c) { return c === '#8b5cf6' ? '#b79dfb' : c; };
    S.lang = function () { return (root.getGolfLanguage && root.getGolfLanguage() === 'en') ? 'en' : 'sv'; };
    S.t = function () { return TXT[S.lang()]; };
    S.esc = function (s) { return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
    S.fill = function (s, o) { return String(s).replace(/\{(\w+)\}/g, function (m, k) { return o[k] !== undefined ? o[k] : m; }); };
    S.dist = function (m) { return root.useMeters === false ? Math.round(m * YD) + ' yd' : Math.round(m) + ' m'; };
    S.span = function (a, b) { return root.useMeters === false ? Math.round(a * YD) + '–' + Math.round(b * YD) + ' yd' : Math.round(a) + '–' + Math.round(b) + ' m'; };
    // the players' names, kept on this device; a player without one is Player 1, 2 ...
    const NAMES_KEY = 'golf_minigame_names_v1';
    let names = null;
    function name(i) {
        if (!names) names = Object.assign({}, readStore(NAMES_KEY));
        return typeof names[i] === 'string' ? names[i].trim().slice(0, NAME_MAX) : '';
    }
    S.setName = function (i, v) { name(i); names[i] = String(v || '').slice(0, NAME_MAX); writeStore(NAMES_KEY, names); };
    S.pname = function (i) { return name(i) || S.fill(S.t().player, { n: i + 1 }); };
    // whose turn it is, in words: Annas tur!, Lukas tur! (a Swedish name in s, x or z takes no s), Spelare 1:s tur!
    S.upNext = function (i) {
        const n = name(i);
        if (S.lang() === 'sv' && n) return n + (/[sxz]$/i.test(n) ? '' : 's') + ' tur!';
        return S.fill(S.t().upNext, { p: S.pname(i) });
    };
    S.sceneRef = function () { try { return typeof scene !== 'undefined' ? scene : null; } catch (e) { return null; } };   // arcade.html's scene (a top-level let)
    S.groundY = function (x, z, fb) { const s = root.localGetTerrainAt ? root.localGetTerrainAt(x, -z) : null; return s && typeof s.z === 'number' ? s.z : fb; };
    S.inputMode = function () { return root.SwingEngine && root.SwingEngine.getInputMode ? root.SwingEngine.getInputMode() : null; };
    S.lmUp = function () { return !!root.lmConnected; };
    // where the ball is hit from on the range now, as the range frame of arcade-range-session.js takes it ({ x, y, z, rot })
    S.tee = function () { const h = root.rangeHome && root.rangeHome(); return h ? { x: h.x, y: h.y, z: h.z, rot: h.dir } : null; };
    S.world = function (tee, along, across) { return root.RangeSession.fromRangeFrame(tee, along, across); };
    S.frame = function (tee, x, z) { return root.RangeSession.rangeFrame(tee, x, z); };
    S.aimAt = function (tee, along, across) {
        if (typeof root.setAimPoint !== 'function') return;
        const w = S.world(tee, along, across);
        root.setAimPoint(w.x, S.groundY(w.x, w.z, tee.y), w.z);
    };
    S.newId = function (prefix) { return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); };

    // ---- kept on this device: the last start card, and the best result alone -----------------------------
    function readStore(k) { try { const o = JSON.parse(localStorage.getItem(k) || 'null'); return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; } }
    function writeStore(k, o) { try { localStorage.setItem(k, JSON.stringify(o)); } catch (e) { /* storage full or blocked: not kept */ } }
    const SETUP_KEY = 'golf_minigame_setup_v1', BEST_KEY = 'golf_minigame_best_v1';
    // the start card as it was last played ({ count, levels }), or the first-time one; keys: the levels the game has
    S.loadSetup = function (id, keys) {
        const o = readStore(SETUP_KEY)[id] || {}, l = Array.isArray(o.levels) ? o.levels : [];
        return { count: Math.max(1, Math.min(MAX, Math.floor(o.count) || 1)), levels: PCOL.map(function (c, i) { return keys.indexOf(l[i]) >= 0 ? l[i] : keys[0]; }) };
    };
    S.saveSetup = function (id, setup) { const o = readStore(SETUP_KEY); o[id] = { count: setup.count, levels: setup.levels.slice(0, MAX) }; writeStore(SETUP_KEY, o); };
    // a finished round alone: { best, isNew } (isNew only when an earlier result was beaten), and the best kept
    S.record = function (key, value) {
        const o = readStore(BEST_KEY), prev = typeof o[key] === 'number' ? o[key] : null;
        if (prev === null || value > prev) { o[key] = value; writeStore(BEST_KEY, o); }
        return { best: prev === null ? value : Math.max(prev, value), isNew: prev !== null && value > prev };
    };

    // ---- shapes that lie on the ground ---------------------------------------------------------------------
    // The range is not flat (its greens rise about half a metre): a flat ring there is partly under the ground. These follow it: a grid of
    // points, each at the ground's height plus lift. In scene coordinates; mat: the material.
    function drape(pts, idx, uv, lift, fb, mat) {
        const THREE = root.THREE, pos = [];
        pts.forEach(function (p) { pos.push(p.x, S.groundY(p.x, p.z, fb) + lift, p.z); });
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        if (uv) geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
        geo.setIndex(idx);
        return new THREE.Mesh(geo, mat);
    }
    S.groundMat = function (o) { return new root.THREE.MeshBasicMaterial(Object.assign({ transparent: true, depthWrite: false, side: root.THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }, o)); };
    // a ring (r0 > 0) or a disc (r0 = 0) round a point of the scene
    S.drapeRing = function (c, r0, r1, lift, mat) {
        const seg = 64, n = Math.max(1, Math.ceil((r1 - r0) / 1.5)), pts = [], idx = [];
        for (let i = 0; i <= n; i++) for (let k = 0; k <= seg; k++) {
            const r = r0 + (r1 - r0) * i / n, a = k / seg * Math.PI * 2;
            pts.push({ x: c.x + Math.cos(a) * r, z: c.z + Math.sin(a) * r });
        }
        for (let i = 0; i < n; i++) for (let k = 0; k < seg; k++) { const q = i * (seg + 1) + k; idx.push(q, q + 1, q + seg + 1, q + 1, q + seg + 2, q + seg + 1); }
        return drape(pts, idx, null, lift, c.y, mat);
    };
    // a rectangle of the range frame (metres down the range a0..a1, across c0..c1); uv: across is u, down the range is v
    S.drapeRect = function (tee, a0, a1, c0, c1, lift, mat) {
        const nA = Math.max(1, Math.ceil((a1 - a0) / 1.5)), nC = Math.max(1, Math.ceil((c1 - c0) / 1.5)), pts = [], uv = [], idx = [];
        for (let a = 0; a <= nA; a++) for (let c = 0; c <= nC; c++) { pts.push(S.world(tee, a0 + (a1 - a0) * a / nA, c0 + (c1 - c0) * c / nC)); uv.push(c / nC, a / nA); }
        for (let a = 0; a < nA; a++) for (let c = 0; c < nC; c++) { const k = a * (nC + 1) + c; idx.push(k, k + nC + 1, k + 1, k + 1, k + nC + 1, k + nC + 2); }
        return drape(pts, idx, uv, lift, tee.y, mat);
    };
    // out of the scene and out of the graphics card's memory
    S.discard = function (obj) {
        if (!obj) return;
        if (obj.parent) obj.parent.remove(obj);
        obj.traverse(function (o) {
            if (o.geometry && !o.isSprite) o.geometry.dispose();   // (sprites share three.js' one geometry)
            if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); }
        });
    };
    // where a ball came down: a ring that grows to r metres and fades
    S.splashRing = function (group, x, z, fb, color, r) {
        const THREE = root.THREE;
        if (!group || !THREE) return;
        const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(color), transparent: true, depthWrite: false, side: THREE.DoubleSide });
        const ring = new THREE.Mesh(new THREE.RingGeometry(0.82, 1.0, 48), mat), t0 = performance.now();
        ring.rotation.x = -Math.PI / 2; ring.position.set(x, S.groundY(x, z, fb) + 0.15, z); ring.renderOrder = 4;
        group.add(ring);
        const tick = function (now) {
            const k = Math.max(0, now - t0) / 1100, s = r * (0.3 + 0.7 * Math.sqrt(k));
            if (k >= 1 || !ring.parent) { S.discard(ring); return; }
            ring.scale.set(s, s, s); mat.opacity = 1 - k;
            requestAnimationFrame(tick);
        };
        tick(t0);
    };
    S.cheer = function () { if (root.AudioEngine && root.AudioEngine.playHoled) try { root.AudioEngine.playHoled(); } catch (e) { /* no sound */ } };

    // ---- the screen ----------------------------------------------------------------------------------
    function style() {
        if (document.getElementById('mg-style')) return;
        const s = document.createElement('style');
        s.id = 'mg-style';
        s.textContent = [
            // the range's own panels, and what belongs to a golf hole (the flag's distance, the map, the lie): a mini game has no flag to play to
            'body.minigame :is(#range-session, #range-practice, #swing-info, #minimap-container, #elevation-profile-container, #lie-conditions-hud, #aim-btn-flag, #aim-offset) { display: none !important; }',
            // the aim's sign stands below the aim point (above it, it covered the very balloon aimed at): the distance, and the club and power
            'body.minigame #aim-billboard { transform: translate(-50%, 48px) !important; padding: 4px 12px !important; border-radius: 12px !important; }',
            'body.minigame #aim-billboard > div:nth-child(2), body.minigame #aim-billboard > div:nth-child(3), body.minigame #aim-bb-reach, body.minigame #aim-bb-fx { display: none !important; }',
            'body.minigame #aim-billboard > div:last-child { bottom: auto !important; top: -6px !important; border-top: none !important; border-bottom: 6px solid rgba(40,40,40,0.9) !important; }',   // its arrow points up
            'body.minigame #aim-bb-dist::after { content: " yd"; font-size: 14px; } body.minigame.mg-metres #aim-bb-dist::after { content: " m"; }',
            'body.minigame #aim-bb-plan { margin-top: 0 !important; padding-top: 0 !important; border-top: none !important; }',
            'body.minigame.mg-air #aim-bb-dist { display: none !important; } body.minigame.mg-air.input-lm #aim-billboard { display: none !important; }',   // the target hangs in the air: the aim point's distance is only where the ball would come down
            'body.minigame.game-bricks.phase-flight #aim-billboard { display: none !important; }',
            'body.minigame.input-lm #aim-bb-plan { display: none !important; }',   // a launch monitor player picks their own club
            '#mg-bar { position: fixed; top: max(12px, env(safe-area-inset-top)); left: 50%; transform: translateX(-50%); z-index: 100040; display: flex; align-items: center; gap: 8px; max-width: calc(100vw - 24px);',
            '  font-family: Inter, system-ui, sans-serif; color: #f8fafc; background: rgba(15,23,42,0.86); border: 1px solid #334155; border-radius: 999px; padding: 6px 6px 6px 14px; box-sizing: border-box; }',
            '#mg-bar .mg-turn { font-weight: 800; font-size: 15px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
            '#mg-bar .mg-shot { color: #cbd5e1; font-weight: 700; margin-left: 8px; }',
            '#mg-bar .mg-score { display: flex; gap: 6px; }',
            '#mg-bar .mg-chip { font-weight: 800; font-size: 14px; border-radius: 999px; padding: 4px 10px; background: #1e293b; white-space: nowrap; border: 2px solid transparent; }',
            '#mg-bar .mg-chip.up { border-color: currentColor; }',
            '#mg-bar .mg-quit { flex: none; min-width: 44px; min-height: 44px; border: none; border-radius: 999px; background: #334155; color: #e2e8f0; font-size: 16px; cursor: pointer; }',
            '@media (max-width: 600px) { #mg-bar { left: 12px; transform: none; max-width: calc(100vw - 80px); padding-left: 10px; gap: 6px; } #mg-bar .mg-turn { font-size: 14px; line-height: 1.2; } #mg-bar .mg-shot { display: block; margin-left: 0; font-size: 12px; } #mg-bar .mg-chip { font-size: 13px; padding: 3px 8px; }',
            '  #mg-bar.many { flex-wrap: wrap; border-radius: 22px; row-gap: 4px; } #mg-bar.many .mg-turn { flex: 1; } #mg-bar.many .mg-score { order: 3; flex: 1 0 100%; padding-bottom: 4px; } }',
            '#mg-word { position: fixed; top: 24%; left: 50%; transform: translate(-50%, -50%) scale(0.8); z-index: 100055; width: max-content; max-width: 92vw; line-height: 1.15; pointer-events: none; opacity: 0; transition: opacity .25s, transform .25s;',
            '  font-family: Inter, system-ui, sans-serif; font-weight: 900; font-size: clamp(30px, 7.5vw, 64px); color: #fff; text-shadow: 0 2px 3px rgba(0,0,0,0.6), 0 4px 18px rgba(0,0,0,0.55); text-align: center; }',
            '#mg-word.show { opacity: 1; transform: translate(-50%, -50%) scale(1); }',
            '@media (max-height: 500px) { #mg-word { top: 38%; font-size: clamp(26px, 5vw, 44px); } }',   // under the bar on a phone on its side
            '#mg-word.on-card { background: #020617; border: 1px solid #475569; border-radius: 14px; padding: 12px 18px; font-size: 20px; box-sizing: border-box; }',   // over a card: the word on a plate of its own
            '@media (prefers-reduced-motion: reduce) { #mg-word { transition: none; } }',
            '#mg-card { position: fixed; inset: 0; z-index: 100050; display: flex; align-items: center; justify-content: center; background: rgba(2,6,23,0.6); padding: 16px; box-sizing: border-box; }',
            '#mg-card .mg-box { width: min(440px, 100%); max-height: calc(100vh - 32px); max-height: calc(100dvh - 32px); display: flex; flex-direction: column; background: #0f172a; border: 1px solid #334155; border-radius: 18px; overflow: hidden; box-sizing: border-box;',
            '  font-family: Inter, system-ui, sans-serif; color: #f8fafc; text-align: center; }',
            // the choices scroll when the screen is low (a phone on its side); what starts the game stays in sight below them
            '#mg-card .mg-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 22px 22px 4px; }',
            '#mg-card .mg-foot { flex: none; padding: 4px 22px 12px; }',
            '@media (max-height: 500px) { #mg-card { padding: 8px; } #mg-card .mg-box { width: min(640px, 100%); max-height: calc(100vh - 16px); max-height: calc(100dvh - 16px); } #mg-card .mg-body { padding-top: 12px; } #mg-card h2 { font-size: 22px; } #mg-card p { margin-bottom: 8px; }',
            '  #mg-card .mg-foot { display: flex; gap: 8px; padding-top: 8px; border-top: 1px solid #1e293b; } #mg-card .mg-foot .mg-row { flex: 1; margin: 0; } #mg-card .mg-foot button { min-height: 44px; margin: 0; } }',
            '#mg-card button:focus-visible { outline: 3px solid #38bdf8; outline-offset: 2px; }',
            '#mg-card h2 { margin: 0 0 6px; font-size: 30px; font-weight: 900; }',
            '#mg-card p { margin: 0 0 16px; color: #94a3b8; font-size: 15px; line-height: 1.4; }',
            '#mg-card .mg-lines { margin-top: -8px; font-size: 14px; color: #e2e8f0; font-weight: 600; }',
            '#mg-card .mg-row { display: flex; gap: 8px; margin-bottom: 10px; }',
            '#mg-card .mg-lbl { text-align: left; font-weight: 800; font-size: 13px; margin: 12px 0 6px; text-transform: uppercase; letter-spacing: .5px; }',
            '#mg-card button { flex: 1; min-height: 52px; border: 2px solid #334155; border-radius: 14px; background: #1e293b; color: #e2e8f0; font-size: 16px; font-weight: 800; cursor: pointer; font-family: inherit; }',
            '#mg-card input { width: 100%; min-width: 0; min-height: 44px; box-sizing: border-box; border: 2px solid #334155; border-radius: 12px; background: #020617; color: #f8fafc; font: 700 16px Inter, system-ui, sans-serif; padding: 0 12px; }',
            '#mg-card input::placeholder { color: #94a3b8; opacity: 1; }',
            '#mg-card input:focus-visible { outline: 3px solid #38bdf8; outline-offset: 2px; }',
            '#mg-card .mg-names { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-bottom: 10px; }',
            '#mg-card .mg-who { margin: 14px 0 6px; }',
            '#mg-card button.sel { background: #e2e8f0; color: #0f172a; border-color: #e2e8f0; }',
            '#mg-card button small { display: block; font-size: 11px; font-weight: 600; opacity: .75; }',
            '#mg-card button.go { background: #22c55e; border-color: #22c55e; color: #052e16; font-size: 20px; margin-top: 8px; }',
            '#mg-card .mg-res { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding: 12px 14px; border-radius: 12px; background: #1e293b; margin-bottom: 8px; font-weight: 800; font-size: 18px; text-align: left; }',
            '#mg-card .mg-res span { display: block; font-weight: 600; font-size: 13px; color: #94a3b8; }',
            '#mg-card .mg-res > div:last-child { text-align: right; }',
            '#mg-next { min-height: 44px; padding: 0 12px; background: rgba(40,40,40,0.9); color: #fff; border: 1px solid #777; border-radius: 8px; font: 700 13px Inter, system-ui, sans-serif; cursor: pointer; }',
            '#mg-card .mg-small button { min-height: 40px; font-size: 13px; font-weight: 700; color: #94a3b8; }'
        ].join('\n');
        document.head.appendChild(s);
    }
    function stop(e) { e.stopPropagation(); }
    function guard(el) { ['pointerdown', 'pointerup', 'mousedown', 'touchstart', 'wheel', 'keydown', 'click'].forEach(function (ev) { el.addEventListener(ev, stop, { passive: ev !== 'click' }); }); }
    // a card over the range (kind: 'setup' or 'result'); onClick gets the clicked button's data
    S.card = function (html, onClick, kind) {
        let el = document.getElementById('mg-card');
        if (!el) {
            el = document.createElement('div');
            el.id = 'mg-card'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true');
            guard(el);
            el.addEventListener('input', function (e) { if (e.target.dataset.name !== undefined) S.setName(Number(e.target.dataset.name), e.target.value); });
            el.addEventListener('keydown', function (e) { if (e.key === 'Enter' && e.target.dataset.name !== undefined) e.target.blur(); });   // the phone's keyboard goes away
            el.addEventListener('click', function (e) { const b = e.target.closest('button'); if (b && ui.onCard) ui.onCard(b.dataset); });
            document.body.appendChild(el);
        }
        ui.onCard = onClick; ui.card = kind || null;
        // a choice draws the card again: the keyboard stays on the button that was pressed (and the choices where they were scrolled)
        const at = el.contains(document.activeElement) && el.style.display !== 'none' ? document.activeElement.dataset : null;
        const body0 = el.querySelector('.mg-body'), top = at && body0 ? body0.scrollTop : 0;
        el.innerHTML = '<div class="mg-box">' + html + '</div>';
        el.style.display = 'flex';
        const h = el.querySelector('h2'); if (h) el.setAttribute('aria-label', h.textContent);
        el.querySelectorAll('[data-n], [data-level], [data-input], [data-pick]').forEach(function (b) { b.setAttribute('aria-pressed', b.classList.contains('sel') ? 'true' : 'false'); });
        const body = el.querySelector('.mg-body'); if (body) body.scrollTop = top;
        const same = at && Array.prototype.filter.call(el.querySelectorAll('button, input'), function (b) {
            return ['n', 'p', 'level', 'input', 'act', 'name', 'pick'].every(function (k) { return b.dataset[k] === at[k]; });
        })[0];
        const first = same || el.querySelector('button.go') || el.querySelector('button');
        if (first) try { first.focus({ preventScroll: true }); } catch (err) { /* old browser */ }
    };
    S.hideCard = function () { const el = document.getElementById('mg-card'); if (el) el.style.display = 'none'; ui.onCard = null; ui.card = null; ui.setup = null; };
    S.cardKind = function () { return ui.card; };

    function toHub() { root.location.href = 'arcade_hub.html'; }

    // The start card: the game's title and words, one to four players with their names, a level each (levels: [{ key, label, sub }]) or one for everyone
    // (shared), the swing or the launch monitor (with whether its bridge is connected), and Start. setup ({ count, levels: [a key per player] }) is the game's own and is changed here.
    S.setupCard = function (o) {
        const t = S.t(), e = S.esc, setup = o.setup;
        let h = '<div class="mg-body"><h2>' + o.icon + ' ' + e(o.title) + '</h2><p>' + e(typeof o.intro === 'function' ? o.intro(setup) : o.intro) + '</p>';   // intro may follow the number of players
        // o.lines(): short lines under it, one each (what a level's stars are for)
        const lines = o.lines ? o.lines() : [];
        if (lines.length) h += '<p class="mg-lines">' + lines.map(e).join('<br>') + '</p>';
        if (o.solo) setup.count = 1;   // a game for one: no players to choose
        else h += '<div class="mg-lbl">' + e(t.players) + '</div><div class="mg-row">' +
             PCOL.map(function (c, i) { return '<button data-n="' + (i + 1) + '" class="' + (setup.count === i + 1 ? 'sel' : '') + '">' + (i + 1) + '</button>'; }).join('') + '</div>';
        // something of the game's own to choose (o.pick: { label, items: [{ key, label, sub, say }], on: key, set(key) }, or several such rows; say: the whole name, for a
        // screen reader): what stands on the range in Klosskrossen
        const picks = typeof o.pick === 'function' ? [].concat(o.pick()) : [];
        picks.forEach(function (pick) {
            h += '<div class="mg-lbl">' + e(pick.label) + '</div><div class="mg-row">' + pick.items.map(function (x) {
                return '<button data-pick="' + x.key + '" class="' + (pick.on === x.key ? 'sel' : '') + '"' + (x.say ? ' aria-label="' + e(x.say) + '"' : '') + '>' + e(x.label) + (x.sub ? '<small>' + e(x.sub) + '</small>' : '') + '</button>';
            }).join('') + '</div>';
        });
        const field = function (i) {
            return '<input type="text" data-name="' + i + '" maxlength="' + NAME_MAX + '" autocomplete="off" autocapitalize="words" spellcheck="false" enterkeyhint="done" style="border-color:' + PCOL[i] + '" aria-label="' + e(S.fill(t.name, { n: i + 1 })) +
                '" placeholder="' + e(S.fill(t.player, { n: i + 1 })) + '" value="' + e(name(i)) + '">';
        };
        const many = setup.count > 1;
        if (many) h += '<div class="mg-lbl">' + e(t.names) + '</div>';
        if (many && o.shared) { h += '<div class="mg-names">'; for (let i = 0; i < setup.count; i++) h += field(i); h += '</div>'; }
        // a level each, or (o.shared: one field for everyone) one level for the round under o.sharedLabel
        for (let i = 0; i < (o.shared ? 1 : setup.count); i++) {
            h += (many && !o.shared ? '<div class="mg-who">' + field(i) + '</div>' : '<div class="mg-lbl">' + e(o.shared ? o.sharedLabel : t.level) + '</div>') + '<div class="mg-row">';
            (typeof o.levels === 'function' ? o.levels() : o.levels).forEach(function (l) {   // (a function: they follow the game's own choice)
                h += '<button data-p="' + i + '" data-level="' + l.key + '" class="' + (setup.levels[i] === l.key ? 'sel' : '') + '">' + e(l.label) + '<small>' + e(l.sub) + '</small></button>';
            });
            h += '</div>';
        }
        // the swing on the screen, or the launch monitor: the same game, the same rule
        const mode = S.inputMode(), up = S.lmUp();
        ui.lmShown = up;
        h += '<div class="mg-lbl">' + e(t.input) + '</div><div class="mg-row">' +
             '<button data-input="SWING" class="' + (mode !== 'LM' ? 'sel' : '') + '">🏌️ ' + e(t.swing) + '</button>' +
             '<button data-input="LM" class="' + (mode === 'LM' ? 'sel' : '') + '">📡 ' + e(t.lm) + '<small style="color:' + (up ? '#4ade80' : '#f87171') + '">' + e(up ? t.lmOn : t.lmOff) + '</small></button></div>';
        h += '</div><div class="mg-foot"><div class="mg-row"><button class="go" data-act="start">' + e(t.start) + ' ' + o.icon + '</button></div>';
        // the game's own buttons below Start (o.extra: [{ act, label }], handled by o.onAct): Ballongjakt's map editor
        const extra = ((typeof o.extra === 'function' ? o.extra(setup) : o.extra) || []).concat([{ act: 'hub', label: t.hub }]);
        h += '<div class="mg-row mg-small">' + extra.map(function (x) { return '<button data-act="' + x.act + '">' + e(x.label) + '</button>'; }).join('') + '</div></div>';
        S.card(h, function (d) {
            if (d.n) { setup.count = Number(d.n); S.setupCard(o); }
            else if (d.level) { setup.levels[Number(d.p)] = d.level; S.setupCard(o); }
            else if (d.pick) { picks.filter(function (p) { return p.items.some(function (x) { return x.key === d.pick; }); })[0].set(d.pick); S.setupCard(o); }
            else if (d.input) { if (root.SwingEngine && root.SwingEngine.setInputMode) root.SwingEngine.setInputMode(d.input); S.setupCard(o); }
            else if (d.act === 'start') o.onStart();
            else if (d.act === 'hub') toHub();
            else if (d.act && o.onAct) o.onAct(d.act);
        }, 'setup');
        ui.setup = o;
    };
    // The result card: a title, a row per player ({ color, name, sub, value, valueSub }), Play again / Change / Menu, and the game's own
    // small buttons below (extra: [{ act, label }]); onAct gets the acts the shell does not handle itself. next: { label, on }: a way on (the next level), which
    // then is the big button, with Play again beside the others
    S.resultCard = function (o) {
        const t = S.t(), e = S.esc;
        let h = '<div class="mg-body"><h2>' + e(o.title) + '</h2>' + (o.sub ? '<p>' + e(o.sub) + '</p>' : '<p></p>');
        o.rows.forEach(function (r) {
            h += '<div class="mg-res" style="color:' + S.ink(r.color) + '"><div>' + e(r.name) + (r.sub ? ' <span>' + e(r.sub) + '</span>' : '') + '</div><div>' + e(r.value) + (r.valueSub ? ' <span>' + e(r.valueSub) + '</span>' : '') + '</div></div>';
        });
        h += '</div><div class="mg-foot"><div class="mg-row"><button class="go" data-act="' + (o.next ? 'next">' + e(o.next.label) : 'again">' + e(t.again)) + '</button></div>' +
             '<div class="mg-row">' + (o.next ? '<button data-act="again">' + e(t.again) + '</button>' : '') + '<button data-act="change">' + e(t.change) + '</button><button data-act="hub">' + e(t.hub) + '</button></div>';
        if (o.extra && o.extra.length) h += '<div class="mg-row mg-small">' + o.extra.map(function (x) { return '<button data-act="' + x.act + '">' + e(x.label) + '</button>'; }).join('') + '</div>';
        S.card(h, function (d) {
            if (d.act === 'next') o.next.on();
            else if (d.act === 'again') o.onAgain();
            else if (d.act === 'change') o.onChange();
            else if (d.act === 'hub') toHub();
            else if (o.onAct) o.onAct(d.act);
        }, 'result');
    };
    // The bar at the top: whose turn it is (turn, color) and which shot (shot), the game's chips ([{ text, color, up }]), the launch monitor's status when it is
    // the input, and ✕ to quit (onQuit). hideBar when no round is being played.
    S.bar = function (o) {
        let el = document.getElementById('mg-bar');
        if (!el) {
            el = document.createElement('div');
            el.id = 'mg-bar';
            el.innerHTML = '<div class="mg-turn" aria-live="polite"></div><div class="mg-score"></div><button class="mg-quit" type="button">✕</button>';
            guard(el);
            el.querySelector('.mg-quit').addEventListener('click', function () {
                if (root.confirm && !root.confirm(ui.quitText || S.t().quit)) return;
                if (ui.onQuit) ui.onQuit();
            });
            document.body.appendChild(el);
        }
        const t = S.t(), e = S.esc;
        ui.onQuit = o.onQuit; ui.quitText = o.quitText;
        el.classList.toggle('many', o.chips.length > 2);
        el.querySelector('.mg-quit').setAttribute('aria-label', t.quit);
        el.querySelector('.mg-turn').innerHTML = '<span>' + e(o.turn) + '</span> <span class="mg-shot">' + e(o.shot) + '</span>';
        el.querySelector('.mg-turn').style.color = S.ink(o.color || '#f8fafc');
        el.querySelector('.mg-score').innerHTML = o.chips.map(function (c) {
            return '<span class="mg-chip' + (c.up ? ' up' : '') + '" style="color:' + S.ink(c.color) + '">' + e(c.text) + '</span>';
        }).join('') + (S.inputMode() === 'LM' ? '<span class="mg-chip mg-lm" title="' + e(t.lm + ': ' + (S.lmUp() ? t.lmOn : t.lmOff)) + '" style="color:' + (S.lmUp() ? '#4ade80' : '#f87171') + '">📡</span>' : '');
        el.style.display = 'flex';
    };
    // a button of the game's own under the aim arrows (Ballongjakt: aim at the next balloon); text null takes it away
    S.aimButton = function (text, onClick) {
        const box = document.getElementById('aim-controls');
        let b = document.getElementById('mg-next');
        if (!text) { if (b) b.remove(); return; }
        if (!b && box) {
            b = document.createElement('button');
            b.id = 'mg-next'; b.type = 'button';
            b.addEventListener('click', function () { if (ui.onAim) ui.onAim(); });
            box.appendChild(b);
        }
        ui.onAim = onClick;
        if (b) b.textContent = text;
    };
    S.hideBar = function () { const el = document.getElementById('mg-bar'); if (el) el.style.display = 'none'; };
    // the big word after a shot (POP!, Miss, whose turn it is)
    S.word = function (text, color, ms) {
        let el = document.getElementById('mg-word');
        if (!el) { el = document.createElement('div'); el.id = 'mg-word'; el.setAttribute('aria-live', 'assertive'); document.body.appendChild(el); }
        el.textContent = text; el.style.color = S.ink(color || '#fff');
        el.classList.toggle('on-card', !!ui.card);
        el.classList.add('show');
        clearTimeout(ui.wordTimer);
        ui.wordTimer = setTimeout(function () { el.classList.remove('show'); }, ms || 1800);
    };

    // ---- the games -------------------------------------------------------------------------------------
    // register(id, game): game = { icon, start(), token(), landed(token, out, input), and if it wants them touched(token, out),
    // flight(token, result), moving(token, tick), pick(raycaster) and refresh() (the unit or the language changed) }. Only the game named in the address is on;
    // its start() is called once the practice range is ready to hit from (it shows its start card).
    S.register = function (id, game) {
        games[id] = game;
        if (id === GAME) { current = game; init(); }
    };
    S.on = function () { return !!current; };
    S.ready = function () { return ready; };
    // the game has no use for the range's greens, flags and targets: they are not built (arcade-range-template.js, arcade-range-markers.js)
    S.bare = function () { return !!(current && current.bare); };
    S.game = function () { return current; };
    // arcade.html: the token a shot started now carries (the turn it was hit for), null when no round is being played
    S.token = function () { return current && ready ? current.token() : null; };
    // arcade.html: a finished range shot (the ball has stopped). A shot hit while the start card is up gives no result, only a word on what to do
    S.landed = function (tok, out, input) {
        if (!current || !ready) return null;
        if (!tok && ui.card) { S.word((ui.card === 'setup' ? S.t().pressStart : S.t().pressAgain) + ' ' + (current.icon || ''), '#e2e8f0', 1600); return null; }
        return current.landed(tok, out, input);
    };
    // arcade.html: the ball of a shot has just come down for the first time (out: { landX, landZ }, the point landed() gets later)
    S.touched = function (tok, out) { if (current && ready && tok && current.touched) current.touched(tok, out); };
    // arcade.html: a shot has been worked out and is about to fly (result: the physics' { path, metrics }); a game with things in the air sees
    // here what the ball will meet, and may give the path another end (and room: how many metres across the camera
    // keeps in the picture round it). moving: the ball is now at that point of the path (every picture)
    S.flight = function (tok, result) { if (current && ready && tok && current.flight) current.flight(tok, result); };
    S.moving = function (tok, tick) { if (current && ready && tok && current.moving) current.moving(tok, tick); };
    // arcade.html: what the ball of the game's shot comes down on at a point of the scene, when the game has laid something there ('ROAD'), or null.
    // Only the shot itself asks: the swing meter's plan (how hard for the distance) is worked out for the range as it is
    S.surface = function (x, z) { return current && ready && current.surface ? current.surface(x, z) : null; };
    // arcade.html: a tap on the picture while a shot waits; true when the game took it (it has set the aim itself)
    S.pick = function (raycaster) { return !!(current && ready && current.pick && current.pick(raycaster)); };
    // A game with something for the ball to hit (Klosskrossen's house):
    // wall(data): a shot is about to be worked out; the game gives physics.js its checkWallCollision for this one flight (or null)
    S.wall = function (data) { return current && ready && current.wall ? current.wall(data) : null; };
    // how fast the flight is shown (1: as it is; slow motion at a hit)
    S.flightSpeed = function () { return current && ready && current.flightSpeed ? current.flightSpeed() : 1; };
    // picture(camera, renderer, dt): just before each picture, after the range's own cameras; the game may move the camera
    S.picture = function (camera, renderer, dt) { if (current && ready && current.picture) current.picture(camera, renderer, dt); };
    // what the shadows are drawn round while the game shows something away from the ball ({ x, y, z }), or null
    S.shadowAt = function () { return current && ready && current.shadowAt ? current.shadowAt() : null; };
    // is the game showing what the last shot did, with its own camera, although the ball is back on the tee? (the shot's controls wait)
    S.showing = function () { return !!(current && ready && current.showing && current.showing()); };
    // the range's own panels away while a game is up, the game's start card once the practice range is ready to hit from
    function init() {
        if (!current || ready || ui.waiting) return;
        ui.waiting = true;
        const t0 = Date.now();
        const go = function () {
            const okay = root._courseLoading === false && root.rangeHome && root.rangeHome() && S.sceneRef() && root.THREE && root.RangeSession && root.RangeSession.rangeFrame;
            if (!okay) { if (Date.now() - t0 > 120000) clearInterval(wait); return; }
            clearInterval(wait);
            ready = true;
            style();
            document.body.classList.add('minigame', 'game-' + GAME);
            if (root.RangePractice && root.RangePractice.stop) root.RangePractice.stop();
            if (root.RangeSession && root.RangeSession.stop) root.RangeSession.stop();
            root._combineAimDist = null;
            current.start();
            // the start card follows the launch monitor's bridge as it connects or drops (it also switches the input to LM by itself)
            const words = function () { return S.lang() + (root.useMeters === false ? 'yd' : 'm'); };
            let shown = words();
            document.body.classList.toggle('mg-metres', root.useMeters !== false);
            setInterval(function () {
                if (ui.card === 'setup' && ui.setup && S.lmUp() !== ui.lmShown) S.setupCard(ui.setup);
                // the menu's unit or language changed: the sign, the bar and the game's own signs follow
                if (words() !== shown) { shown = words(); document.body.classList.toggle('mg-metres', root.useMeters !== false); if (current.refresh) current.refresh(); }
            }, 1000);
        };
        const wait = setInterval(go, 200);
    }

    root.MiniGameShell = S;
})(typeof window !== 'undefined' ? window : globalThis);
