// ================================================================
//  MINI GAME SHELL (window.MiniGameShell) — what the kids' mini games on the practice range share: the start card (players, a level each,
//  the swing or the launch monitor), the bar with whose turn it is, the big word after a shot, the result card, waiting for the range,
//  putting the range's own panels away, and the hand-over of each range shot from arcade.html to the game that is on.
//
//  A game is opened with ?game=<id> on the ready practice range (arcade.html?autorun=new_build&mode=range&template=flat&practice=1&play=1).
//  It registers itself (register(id, game)); only the game named in the address is ever on. arcade.html asks the shell for the token of the
//  turn when a shot starts (token()) and hands it the shot when the ball has stopped (landed(token, result, input)); the game's own rules
//  decide what the shot did. The games: Ballongjakt (balloon-play.js), Färgkriget (paint-play.js).
// ================================================================
(function (root) {
    'use strict';
    if (typeof document === 'undefined') return;
    const GAME = (function () { try { return new URLSearchParams(root.location.search).get('game') || null; } catch (e) { return null; } })();
    const TXT = {
        sv: { players: 'Spelare', one: '1 spelare', two: '2 spelare', player: 'Spelare {n}', input: 'Slå med', swing: 'Svingen', lm: 'Launch monitor',
              lmOn: 'ansluten', lmOff: 'inte ansluten', start: 'Starta', again: 'Spela igen', change: 'Ändra', hub: 'Till menyn', quit: 'Avsluta',
              pressStart: 'Tryck Starta först', upNext: '{p}s tur!', turn: '{p} · slag {i}/{n}', wins: '{p} vinner! 🏆', draw: 'Oavgjort!', over: 'Färdigt!' },
        en: { players: 'Players', one: '1 player', two: '2 players', player: 'Player {n}', input: 'Hit with', swing: 'The swing', lm: 'Launch monitor',
              lmOn: 'connected', lmOff: 'not connected', start: 'Start', again: 'Play again', change: 'Change', hub: 'Menu', quit: 'Quit',
              pressStart: 'Press Start first', upNext: '{p}, your turn!', turn: '{p} · shot {i}/{n}', wins: '{p} wins! 🏆', draw: 'It\'s a draw!', over: 'Done!' }
    };
    const YD = 1.09361;
    const PCOL = ['#38bdf8', '#f472b6'];
    const games = {};
    let ready = false, ui = {}, current = null;

    const S = { GAME: GAME, TXT: TXT, PCOL: PCOL, YD: YD };
    S.lang = function () { return (root.getGolfLanguage && root.getGolfLanguage() === 'en') ? 'en' : 'sv'; };
    S.t = function () { return TXT[S.lang()]; };
    S.esc = function (s) { return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
    S.fill = function (s, o) { return String(s).replace(/\{(\w+)\}/g, function (m, k) { return o[k] !== undefined ? o[k] : m; }); };
    S.dist = function (m) { return root.useMeters === false ? Math.round(m * YD) + ' yd' : Math.round(m) + ' m'; };
    S.span = function (a, b) { return root.useMeters === false ? Math.round(a * YD) + '–' + Math.round(b * YD) + ' yd' : Math.round(a) + '–' + Math.round(b) + ' m'; };
    S.pname = function (i) { return S.fill(S.t().player, { n: i + 1 }); };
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

    // ---- the screen ----------------------------------------------------------------------------------
    function style() {
        if (document.getElementById('mg-style')) return;
        const s = document.createElement('style');
        s.id = 'mg-style';
        s.textContent = [
            'body.minigame #range-session, body.minigame #range-practice { display: none !important; }',
            '#mg-bar { position: fixed; top: 12px; left: 50%; transform: translateX(-50%); z-index: 100040; display: flex; align-items: center; gap: 8px; max-width: calc(100vw - 24px);',
            '  font-family: Inter, system-ui, sans-serif; color: #f8fafc; background: rgba(15,23,42,0.86); border: 1px solid #334155; border-radius: 999px; padding: 6px 6px 6px 14px; box-sizing: border-box; }',
            '#mg-bar .mg-turn { font-weight: 800; font-size: 15px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
            '#mg-bar .mg-score { display: flex; gap: 6px; }',
            '#mg-bar .mg-chip { font-weight: 800; font-size: 14px; border-radius: 999px; padding: 4px 10px; background: #1e293b; white-space: nowrap; border: 2px solid transparent; }',
            '#mg-bar .mg-chip.up { border-color: currentColor; }',
            '#mg-bar .mg-quit { min-width: 36px; min-height: 36px; border: none; border-radius: 999px; background: #334155; color: #e2e8f0; font-size: 16px; cursor: pointer; }',
            '@media (max-width: 600px) { #mg-bar { left: 12px; transform: none; max-width: calc(100vw - 80px); padding-left: 10px; gap: 6px; } #mg-bar .mg-turn { font-size: 13px; } #mg-bar .mg-chip { font-size: 13px; padding: 3px 8px; } }',
            '#mg-word { position: fixed; top: 24%; left: 50%; transform: translate(-50%, -50%) scale(0.8); z-index: 100045; pointer-events: none; opacity: 0; transition: opacity .25s, transform .25s;',
            '  font-family: Inter, system-ui, sans-serif; font-weight: 900; font-size: clamp(30px, 7.5vw, 64px); color: #fff; text-shadow: 0 4px 18px rgba(0,0,0,0.55); text-align: center; white-space: nowrap; }',
            '#mg-word.show { opacity: 1; transform: translate(-50%, -50%) scale(1); }',
            '#mg-card { position: fixed; inset: 0; z-index: 100050; display: flex; align-items: center; justify-content: center; background: rgba(2,6,23,0.6); padding: 16px; box-sizing: border-box; }',
            '#mg-card .mg-box { width: min(440px, 100%); max-height: calc(100vh - 32px); overflow-y: auto; background: #0f172a; border: 1px solid #334155; border-radius: 18px; padding: 22px; box-sizing: border-box;',
            '  font-family: Inter, system-ui, sans-serif; color: #f8fafc; text-align: center; }',
            '#mg-card h2 { margin: 0 0 6px; font-size: 30px; font-weight: 900; }',
            '#mg-card p { margin: 0 0 16px; color: #94a3b8; font-size: 15px; line-height: 1.4; }',
            '#mg-card .mg-row { display: flex; gap: 8px; margin-bottom: 10px; }',
            '#mg-card .mg-lbl { text-align: left; font-weight: 800; font-size: 13px; margin: 12px 0 6px; text-transform: uppercase; letter-spacing: .5px; }',
            '#mg-card button { flex: 1; min-height: 52px; border: 2px solid #334155; border-radius: 14px; background: #1e293b; color: #e2e8f0; font-size: 16px; font-weight: 800; cursor: pointer; font-family: inherit; }',
            '#mg-card button.sel { background: #e2e8f0; color: #0f172a; border-color: #e2e8f0; }',
            '#mg-card button small { display: block; font-size: 11px; font-weight: 600; opacity: .75; }',
            '#mg-card button.go { background: #22c55e; border-color: #22c55e; color: #052e16; font-size: 20px; margin-top: 8px; }',
            '#mg-card .mg-res { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding: 12px 14px; border-radius: 12px; background: #1e293b; margin-bottom: 8px; font-weight: 800; font-size: 18px; text-align: left; }',
            '#mg-card .mg-res span { font-weight: 600; font-size: 13px; color: #94a3b8; }',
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
            el.addEventListener('click', function (e) { const b = e.target.closest('button'); if (b && ui.onCard) ui.onCard(b.dataset); });
            document.body.appendChild(el);
        }
        ui.onCard = onClick; ui.card = kind || null;
        el.innerHTML = '<div class="mg-box">' + html + '</div>';
        el.style.display = 'flex';
        const first = el.querySelector('button.go') || el.querySelector('button');
        if (first) try { first.focus({ preventScroll: true }); } catch (err) { /* old browser */ }
    };
    S.hideCard = function () { const el = document.getElementById('mg-card'); if (el) el.style.display = 'none'; ui.onCard = null; ui.card = null; ui.setup = null; };
    S.cardKind = function () { return ui.card; };

    // The start card: the game's title and words, one or two players, a level each (levels: [{ key, label, sub }]) or one for everyone
    // (shared), the swing or the launch monitor (with whether its bridge is connected), and Start. setup ({ count, levels: [key, key] }) is the game's own and is changed here.
    S.setupCard = function (o) {
        const t = S.t(), e = S.esc, setup = o.setup;
        let h = '<h2>' + o.icon + ' ' + e(o.title) + '</h2><p>' + e(typeof o.intro === 'function' ? o.intro(setup) : o.intro) + '</p>';   // intro may follow the number of players
        h += '<div class="mg-lbl">' + e(t.players) + '</div><div class="mg-row">' +
             '<button data-n="1" class="' + (setup.count === 1 ? 'sel' : '') + '">' + e(t.one) + '</button>' +
             '<button data-n="2" class="' + (setup.count === 2 ? 'sel' : '') + '">' + e(t.two) + '</button></div>';
        // a level each, or (o.shared: one field for everyone) one level for the round under o.sharedLabel
        for (let i = 0; i < (o.shared ? 1 : setup.count); i++) {
            h += '<div class="mg-lbl"' + (o.shared ? '' : ' style="color:' + PCOL[i] + '"') + '>' + e(o.shared ? o.sharedLabel : S.pname(i)) + '</div><div class="mg-row">';
            o.levels.forEach(function (l) {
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
        h += '<div class="mg-row"><button class="go" data-act="start">' + e(t.start) + ' ' + o.icon + '</button></div>';
        // the game's own buttons below Start (o.extra: [{ act, label }], handled by o.onAct): Ballongjakt's map editor
        const extra = typeof o.extra === 'function' ? o.extra(setup) : o.extra;
        if (extra && extra.length) h += '<div class="mg-row mg-small">' + extra.map(function (x) { return '<button data-act="' + x.act + '">' + e(x.label) + '</button>'; }).join('') + '</div>';
        S.card(h, function (d) {
            if (d.n) { setup.count = Number(d.n); S.setupCard(o); }
            else if (d.level) { setup.levels[Number(d.p)] = d.level; S.setupCard(o); }
            else if (d.input) { if (root.SwingEngine && root.SwingEngine.setInputMode) root.SwingEngine.setInputMode(d.input); S.setupCard(o); }
            else if (d.act === 'start') o.onStart();
            else if (d.act && o.onAct) o.onAct(d.act);
        }, 'setup');
        ui.setup = o;
    };
    // The result card: a title, a row per player ({ color, name, sub, value, valueSub }), Play again / Change / Menu, and the game's own
    // small buttons below (extra: [{ act, label }]); onAct gets the acts the shell does not handle itself
    S.resultCard = function (o) {
        const t = S.t(), e = S.esc;
        let h = '<h2>' + e(o.title) + '</h2>' + (o.sub ? '<p>' + e(o.sub) + '</p>' : '<p></p>');
        o.rows.forEach(function (r) {
            h += '<div class="mg-res" style="color:' + r.color + '"><div>' + e(r.name) + (r.sub ? ' <span>' + e(r.sub) + '</span>' : '') + '</div><div>' + e(r.value) + (r.valueSub ? ' <span>' + e(r.valueSub) + '</span>' : '') + '</div></div>';
        });
        h += '<div class="mg-row" style="margin-top:12px"><button class="go" data-act="again">' + e(t.again) + '</button></div>' +
             '<div class="mg-row"><button data-act="change">' + e(t.change) + '</button><button data-act="hub">' + e(t.hub) + '</button></div>';
        if (o.extra && o.extra.length) h += '<div class="mg-row mg-small">' + o.extra.map(function (x) { return '<button data-act="' + x.act + '">' + e(x.label) + '</button>'; }).join('') + '</div>';
        S.card(h, function (d) {
            if (d.act === 'again') o.onAgain();
            else if (d.act === 'change') o.onChange();
            else if (d.act === 'hub') root.location.href = 'arcade_hub.html';
            else if (o.onAct) o.onAct(d.act);
        }, 'result');
    };
    // The bar at the top: whose turn it is (turn, color), the game's chips ([{ text, color, up }]), the launch monitor's status when it is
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
        el.querySelector('.mg-quit').setAttribute('aria-label', t.quit);
        el.querySelector('.mg-turn').innerHTML = e(o.turn);
        el.querySelector('.mg-turn').style.color = o.color || '#f8fafc';
        el.querySelector('.mg-score').innerHTML = o.chips.map(function (c) {
            return '<span class="mg-chip' + (c.up ? ' up' : '') + '" style="color:' + c.color + '">' + e(c.text) + '</span>';
        }).join('') + (S.inputMode() === 'LM' ? '<span class="mg-chip mg-lm" title="' + e(t.lm + ': ' + (S.lmUp() ? t.lmOn : t.lmOff)) + '" style="color:' + (S.lmUp() ? '#4ade80' : '#f87171') + '">📡</span>' : '');
        el.style.display = 'flex';
    };
    S.hideBar = function () { const el = document.getElementById('mg-bar'); if (el) el.style.display = 'none'; };
    // the big word after a shot (POP!, Miss, whose turn it is)
    S.word = function (text, color, ms) {
        let el = document.getElementById('mg-word');
        if (!el) { el = document.createElement('div'); el.id = 'mg-word'; el.setAttribute('aria-live', 'assertive'); document.body.appendChild(el); }
        el.textContent = text; el.style.color = color || '#fff';
        el.classList.add('show');
        clearTimeout(ui.wordTimer);
        ui.wordTimer = setTimeout(function () { el.classList.remove('show'); }, ms || 1800);
    };

    // ---- the games -------------------------------------------------------------------------------------
    // register(id, game): game = { start(), token(), landed(token, out, input), pressStartIcon }. Only the game named in the address is on;
    // its start() is called once the practice range is ready to hit from (it shows its start card).
    S.register = function (id, game) {
        games[id] = game;
        if (id === GAME) { current = game; init(); }
    };
    S.on = function () { return !!current; };
    S.ready = function () { return ready; };
    S.game = function () { return current; };
    // arcade.html: the token a shot started now carries (the turn it was hit for), null when no round is being played
    S.token = function () { return current && ready ? current.token() : null; };
    // arcade.html: a finished range shot (the ball has stopped). A shot hit while the start card is up gives no result, only a word on what to do
    S.landed = function (tok, out, input) {
        if (!current || !ready) return null;
        if (!tok && ui.card === 'setup') { S.word(S.t().pressStart + ' ' + (current.icon || ''), '#e2e8f0', 1600); return null; }
        return current.landed(tok, out, input);
    };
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
            document.body.classList.add('minigame');
            if (root.RangePractice && root.RangePractice.stop) root.RangePractice.stop();
            if (root.RangeSession && root.RangeSession.stop) root.RangeSession.stop();
            root._combineAimDist = null;
            current.start();
            // the start card follows the launch monitor's bridge as it connects or drops (it also switches the input to LM by itself)
            setInterval(function () { if (ui.card === 'setup' && ui.setup && S.lmUp() !== ui.lmShown) S.setupCard(ui.setup); }, 1000);
        };
        const wait = setInterval(go, 200);
    }

    root.MiniGameShell = S;
})(typeof window !== 'undefined' ? window : globalThis);
