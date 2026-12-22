// ================================================================
//  BALLONGJAKT MAP EDITOR (window.BalloonEditor) — a kid moves the three balloons on a map of the range, seen from above, and plays them.
//
//  The map: the range from the tee (bottom) to 150 m (top), the near, middle and far bands shaded and named, a line every 10 m with its
//  distance, the tee, and the three balloons with their hit zones (a zone's size follows its distance, balloon-core.js radiusAt).
//  Drag a balloon to move it; tap the map to move the picked balloon there. While a balloon is dragged its zone shows red where it cannot
//  stand (off the range, over the tee, too close to another balloon: BalloonCore.checkPlacement), with why; let go there and it goes back
//  to where it was, so the map never holds a balloon where it cannot stand and it is always clear what was kept. Undo steps back through
//  the changes, Start over puts the ready near balloons back, Play saves and plays (balloon-play.js), and coming back after the round the
//  balloons are where they were left. Each change is handed to the game to keep (onChange), so nothing is lost when the page closes.
//  The map stands upright on a tall screen and lies down (tee on the left) on a wide one, whichever is bigger. The projection (metres to
//  map pixels and back) is plain maths: toMap / fromMap, tested in the smoke test with real pointer events.
// ================================================================
(function (root) {
    'use strict';
    if (typeof document === 'undefined') return;
    const C = root.BalloonCore;
    const TXT = {
        sv: { title: 'Bygg din Ballongjakt', help: 'Dra ballongerna dit du vill, eller välj en och tryck på kartan.', undo: '↶ Ångra', reset: 'Börja om', play: 'Spela', close: 'Stäng',
              why: { outside: 'Utanför rangen', tee: 'För nära utslaget', close: 'För nära en annan ballong' }, back: 'Där får den inte stå. Den flyttades tillbaka.',
              bands: ['Nära', 'Mellan', 'Långt'], picked: '{c} ballong vald', colors: ['Röd', 'Gul', 'Blå'] },
        en: { title: 'Build your Balloon Hunt', help: 'Drag the balloons where you like, or pick one and tap the map.', undo: '↶ Undo', reset: 'Start over', play: 'Play', close: 'Close',
              why: { outside: 'Off the range', tee: 'Too close to the tee', close: 'Too close to another balloon' }, back: 'It cannot stand there. It went back.',
              bands: ['Near', 'Middle', 'Far'], picked: '{c} balloon picked', colors: ['Red', 'Yellow', 'Blue'] }
    };
    const SPAN = { along: [0, 150], across: [-35, 35] };
    const BANDS = [[0, 40], [40, 80], [80, 150]];
    const YD = 1.09361;
    function L() { return (root.getGolfLanguage && root.getGolfLanguage() === 'en') ? TXT.en : TXT.sv; }
    function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

    let E = null;   // the open editor

    // ---- the projection -----------------------------------------------------------------------------------
    // P = { m: px per metre, w, h, horiz }. Upright (a tall screen): along runs up from the bottom edge, across to the right from the middle.
    // Lying (a wide screen, where the map gets about twice the size): the tee on the left, along runs to the right, and the player's right
    // (looking down the range) is down the map.
    const LEN = SPAN.along[1] - SPAN.along[0], WID = SPAN.across[1] - SPAN.across[0];
    function proj(w, h, horiz) { const m = horiz ? Math.min(w / LEN, h / WID) : Math.min(w / WID, h / LEN); return { m: m, w: w, h: h, horiz: !!horiz }; }
    function toMap(P, along, across) {
        return P.horiz ? { x: (along - SPAN.along[0]) * P.m, y: P.h / 2 + across * P.m } : { x: P.w / 2 + across * P.m, y: P.h - (along - SPAN.along[0]) * P.m };
    }
    function fromMap(P, x, y) {
        return P.horiz ? { along: SPAN.along[0] + x / P.m, across: (y - P.h / 2) / P.m } : { along: SPAN.along[0] + (P.h - y) / P.m, across: (x - P.w / 2) / P.m };
    }
    // the rectangle of the map between two distances, across the whole range
    function band(P, a0, a1) {
        const p = toMap(P, a0, SPAN.across[0]), q = toMap(P, a1, SPAN.across[1]);
        return { x: Math.min(p.x, q.x), y: Math.min(p.y, q.y), w: Math.abs(q.x - p.x), h: Math.abs(q.y - p.y) };
    }

    function pts() { return E.arena.targets; }
    // which balloon each point is (red, yellow, blue go by distance, as in the game)
    function order() {
        const idx = [0, 1, 2].sort(function (a, b) { return pts()[a].along - pts()[b].along; });
        const rank = []; idx.forEach(function (k, n) { rank[k] = n; });
        return rank;
    }

    // ---- drawing ------------------------------------------------------------------------------------------
    function draw() {
        if (!E) return;
        const cv = E.canvas, ctx = cv.getContext('2d'), dpr = E.dpr, P = E.P;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, P.w, P.h);
        // the range: grass with the three bands, each named at its start
        ctx.fillStyle = '#14532d'; ctx.fillRect(0, 0, P.w, P.h);
        const tints = ['#4d9e3f', '#448f38', '#3b8031'];
        ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
        BANDS.forEach(function (b, i) {
            const r = band(P, b[0], b[1]);
            ctx.fillStyle = tints[i]; ctx.fillRect(r.x, r.y, r.w, r.h);
            ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.font = '800 ' + Math.max(11, P.m * 3.2) + 'px Inter, system-ui, sans-serif';
            if (P.horiz) ctx.fillText(L().bands[i], r.x + 6, r.y + Math.max(14, P.m * 4));
            else ctx.fillText(L().bands[i], r.x + 6, r.y + Math.max(14, P.m * 4));
        });
        // the arena where balloons may stand
        const ar = (function () { const p = toMap(P, C.ARENA.along[0], C.ARENA.across[0]), q = toMap(P, C.ARENA.along[1], C.ARENA.across[1]); return { x: Math.min(p.x, q.x), y: Math.min(p.y, q.y), w: Math.abs(q.x - p.x), h: Math.abs(q.y - p.y) }; })();
        ctx.setLineDash([4, 4]); ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1; ctx.strokeRect(ar.x, ar.y, ar.w, ar.h); ctx.setLineDash([]);
        // a line every 10 of the player's unit (metres or yards), the distance at every second one
        const unitM = root.useMeters === false ? 1 / YD : 1, unit = root.useMeters === false ? ' yd' : ' m';
        ctx.font = '600 ' + Math.max(9, P.m * 2.4) + 'px Inter, system-ui, sans-serif';
        for (let k = 1; k * 10 * unitM < SPAN.along[1]; k++) {
            const d = k * 10 * unitM, a = toMap(P, d, SPAN.across[0]), b = toMap(P, d, SPAN.across[1]);
            ctx.strokeStyle = k % 5 === 0 ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.16)'; ctx.lineWidth = k % 5 === 0 ? 1.5 : 1;
            ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
            if (k % 2 === 0) {
                ctx.fillStyle = 'rgba(255,255,255,0.8)';
                if (P.horiz) { ctx.textAlign = 'center'; ctx.fillText(k * 10 + unit, a.x, P.h - 4); }
                else { ctx.textAlign = 'right'; ctx.fillText(k * 10 + unit, b.x - 4, b.y - 3); }
            }
        }
        // the tee
        const tee = toMap(P, 0, 0), ts = P.m * 5;
        ctx.fillStyle = '#e2e8f0';
        if (P.horiz) ctx.fillRect(tee.x, tee.y - ts / 2, ts / 2, ts); else ctx.fillRect(tee.x - ts / 2, tee.y - ts / 2, ts, ts / 2);
        // the balloons: zone, ring, balloon with its stars; the picked one outlined; a dragged one red where it cannot stand
        const rank = order();
        pts().forEach(function (p, i) {
            const drag = E.drag && E.drag.i === i ? E.drag : null, at = drag ? drag.pos : p;
            const c = toMap(P, at.along, at.across), r = C.radiusAt(at.along) * P.m, col = C.COLORS[rank[i]];
            const bad = drag && drag.why;
            ctx.beginPath(); ctx.arc(c.x, c.y, r, 0, Math.PI * 2);
            ctx.fillStyle = bad ? 'rgba(239,68,68,0.35)' : hexA(col, 0.3); ctx.fill();
            ctx.lineWidth = E.sel === i ? 3 : 2; ctx.strokeStyle = bad ? '#ef4444' : (E.sel === i ? '#ffffff' : col);
            if (bad) ctx.setLineDash([5, 4]);
            ctx.stroke(); ctx.setLineDash([]);
            const br = Math.max(9, P.m * 2.6);
            ctx.beginPath(); ctx.ellipse(c.x, c.y - br * 0.2, br * 0.85, br, 0, 0, Math.PI * 2); ctx.fillStyle = col; ctx.fill();
            ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.stroke();
            ctx.fillStyle = rank[i] === 1 ? '#422006' : '#ffffff'; ctx.textAlign = 'center'; ctx.font = '900 ' + Math.round(br * 0.95) + 'px Inter, system-ui, sans-serif';
            ctx.fillText(String(rank[i] + 1), c.x, c.y + br * 0.15);
        });
    }
    function hexA(hex, a) { const n = parseInt(hex.slice(1), 16); return 'rgba(' + (n >> 16) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')'; }
    function status(text, bad) { if (E && E.dom.status) { E.dom.status.textContent = text || ''; E.dom.status.style.color = bad ? '#fca5a5' : '#cbd5e1'; } }
    function refresh() {
        if (!E) return;
        E.dom.undo.disabled = !E.history.length;
        draw();
    }

    // ---- changes --------------------------------------------------------------------------------------------
    function commit(next) {
        E.history.push(JSON.parse(JSON.stringify(E.arena)));
        E.arena = next;
        if (E.opts.onChange) E.opts.onChange(JSON.parse(JSON.stringify(E.arena)));
        refresh();
    }
    function moveTo(i, pos) {
        const p = { along: Math.round(pos.along * 10) / 10, across: Math.round(pos.across * 10) / 10 };
        const why = C.checkPlacement(pts(), i, p);
        if (why) return why;
        const next = JSON.parse(JSON.stringify(E.arena));
        next.targets[i] = p;
        commit(next);
        return null;
    }

    // ---- pointer ---------------------------------------------------------------------------------------------
    function local(e) { const b = E.canvas.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top }; }
    // the balloon under a point (its zone, at least a finger's width), nearest first
    function hit(q) {
        let best = null, bd = Infinity;
        pts().forEach(function (p, i) {
            const c = toMap(E.P, p.along, p.across), d = Math.hypot(q.x - c.x, q.y - c.y), r = Math.max(22, C.radiusAt(p.along) * E.P.m);
            if (d <= r && d < bd) { best = i; bd = d; }
        });
        return best;
    }
    function onDown(e) {
        if (!E) return;
        e.preventDefault();
        const q = local(e), i = hit(q);
        try { E.canvas.setPointerCapture(e.pointerId); } catch (err) { /* older browsers */ }
        if (i !== null) {
            const c = toMap(E.P, pts()[i].along, pts()[i].across);
            E.sel = i;
            E.drag = { i: i, id: e.pointerId, dx: q.x - c.x, dy: q.y - c.y, pos: Object.assign({}, pts()[i]), why: null, moved: false, x0: q.x, y0: q.y };
            status(fill(L().picked, { c: L().colors[order()[i]] }));
        } else {
            E.tap = { x: q.x, y: q.y, id: e.pointerId };
        }
        draw();
    }
    function onMove(e) {
        if (!E || !E.drag || e.pointerId !== E.drag.id) return;
        e.preventDefault();
        const q = local(e), d = E.drag;
        if (Math.hypot(q.x - d.x0, q.y - d.y0) > 4) d.moved = true;
        d.pos = fromMap(E.P, q.x - d.dx, q.y - d.dy);
        d.why = C.checkPlacement(pts(), d.i, d.pos);
        status(d.why ? L().why[d.why] : (root.useMeters === false ? Math.round(d.pos.along * YD) + ' yd' : Math.round(d.pos.along) + ' m'), !!d.why);
        draw();
    }
    function onUp(e) {
        if (!E) return;
        const q = local(e);
        if (E.drag && e.pointerId === E.drag.id) {
            const d = E.drag;
            E.drag = null;
            if (d.moved) {
                const why = moveTo(d.i, fromMap(E.P, q.x - d.dx, q.y - d.dy));
                status(why ? L().back : '', !!why);
            }
            draw();
            return;
        }
        // a tap on the map (not a drag): the picked balloon goes there, if it can stand there
        if (E.tap && e.pointerId === E.tap.id && Math.hypot(q.x - E.tap.x, q.y - E.tap.y) < 8 && E.sel !== null) {
            const why = moveTo(E.sel, fromMap(E.P, q.x, q.y));
            status(why ? L().why[why] : '', !!why);
        }
        E.tap = null;
        draw();
    }

    // ---- the overlay ---------------------------------------------------------------------------------------
    function fill(s, o) { return String(s).replace(/\{(\w+)\}/g, function (m, k) { return o[k] !== undefined ? o[k] : m; }); }
    function style() {
        if (document.getElementById('be-style')) return;
        const s = document.createElement('style');
        s.id = 'be-style';
        s.textContent = [
            '#be-overlay { position: fixed; inset: 0; z-index: 100060; background: #020617; display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 10px 16px 14px;',
            '  box-sizing: border-box; font-family: Inter, system-ui, sans-serif; color: #f8fafc; touch-action: none; user-select: none; -webkit-user-select: none; }',
            '#be-overlay h2 { margin: 0; padding: 0 48px; font-size: 22px; font-weight: 900; text-align: center; }',   // (clear of the ✕)
            '#be-overlay .be-help { margin: 0; padding: 0 48px; color: #94a3b8; font-size: 14px; text-align: center; }',
            '#be-overlay .be-map { flex: 1 1 auto; min-height: 0; width: 100%; display: flex; justify-content: center; align-items: center; }',
            '#be-overlay canvas { border-radius: 12px; border: 2px solid #334155; touch-action: none; cursor: grab; display: block; }',
            '#be-overlay .be-status { min-height: 20px; font-size: 14px; font-weight: 700; text-align: center; }',
            '#be-overlay .be-row { display: flex; gap: 8px; width: min(440px, 100%); }',
            '#be-overlay button { flex: 1; min-height: 50px; border: 2px solid #334155; border-radius: 14px; background: #1e293b; color: #e2e8f0; font-size: 16px; font-weight: 800; cursor: pointer; font-family: inherit; }',
            '#be-overlay button:disabled { opacity: .4; cursor: default; }',
            '#be-overlay button.go { background: #22c55e; border-color: #22c55e; color: #052e16; font-size: 19px; }',
            '#be-overlay .be-close { position: absolute; top: 10px; right: 12px; flex: none; width: 44px; min-height: 44px; border-radius: 999px; font-size: 18px; }'
        ].join('\n');
        document.head.appendChild(s);
    }
    function layout() {
        if (!E) return;
        const box = E.dom.map.getBoundingClientRect();
        const w0 = Math.max(120, box.width), h0 = Math.max(120, box.height);
        // upright or lying, whichever gives the bigger map
        const horiz = proj(w0, h0, true).m > proj(w0, h0, false).m;
        const P = proj(w0, h0, horiz), w = Math.floor((horiz ? LEN : WID) * P.m), h = Math.floor((horiz ? WID : LEN) * P.m);
        E.P = proj(w, h, horiz);
        E.dpr = Math.min(2, root.devicePixelRatio || 1);
        E.canvas.width = Math.round(w * E.dpr); E.canvas.height = Math.round(h * E.dpr);
        E.canvas.style.width = w + 'px'; E.canvas.style.height = h + 'px';
        draw();
    }

    // open(arena, { onChange(arena), onPlay(arena), onClose() }): the editor over the page with these balloons
    function open(arena, opts) {
        close();
        const a = C.normalizeArena(arena) || C.presetArena('near');
        style();
        const t = L();
        const ov = document.createElement('div');
        ov.id = 'be-overlay'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true'); ov.setAttribute('aria-label', t.title);
        ov.innerHTML = '<h2>🛠️ ' + esc(t.title) + '</h2><p class="be-help">' + esc(t.help) + '</p><div class="be-map"><canvas aria-label="' + esc(t.title) + '"></canvas></div>' +
            '<div class="be-status" aria-live="polite"></div>' +
            '<div class="be-row"><button data-be="undo">' + esc(t.undo) + '</button><button data-be="reset">' + esc(t.reset) + '</button></div>' +
            '<div class="be-row"><button class="go" data-be="play">' + esc(t.play) + ' 🎈</button></div>' +
            '<button class="be-close" data-be="close" aria-label="' + esc(t.close) + '">✕</button>';
        ['pointerdown', 'pointerup', 'mousedown', 'touchstart', 'wheel', 'keydown', 'click'].forEach(function (ev) { ov.addEventListener(ev, function (e) { e.stopPropagation(); }, { passive: ev !== 'click' && ev !== 'pointerdown' }); });
        document.body.appendChild(ov);
        E = { arena: a, history: [], sel: 0, drag: null, tap: null, opts: opts || {}, canvas: ov.querySelector('canvas'),
              dom: { ov: ov, map: ov.querySelector('.be-map'), status: ov.querySelector('.be-status'), undo: ov.querySelector('[data-be="undo"]') } };
        E.canvas.addEventListener('pointerdown', onDown);
        E.canvas.addEventListener('pointermove', onMove);
        E.canvas.addEventListener('pointerup', onUp);
        E.canvas.addEventListener('pointercancel', function () { if (E) { E.drag = null; E.tap = null; draw(); } });
        ov.addEventListener('click', function (e) {
            const b = e.target.closest('button');
            if (!b || !E) return;
            const act = b.dataset.be;
            if (act === 'undo' && E.history.length) {
                E.arena = E.history.pop();
                if (E.opts.onChange) E.opts.onChange(JSON.parse(JSON.stringify(E.arena)));
                status(''); refresh();
            } else if (act === 'reset') { commit(C.presetArena('near')); status(''); }
            else if (act === 'play') { const cb = E.opts.onPlay, ar = JSON.parse(JSON.stringify(E.arena)); close(); if (cb) cb(ar); }
            else if (act === 'close') { const cb = E.opts.onClose; close(); if (cb) cb(); }
        });
        E.onResize = function () { layout(); };
        root.addEventListener('resize', E.onResize);
        layout();
        refresh();
        status(fill(t.picked, { c: t.colors[order()[0]] }));
    }
    function close() {
        if (!E) return;
        root.removeEventListener('resize', E.onResize);
        if (E.dom.ov.parentNode) E.dom.ov.parentNode.removeChild(E.dom.ov);
        E = null;
    }

    root.BalloonEditor = {
        open: open, close: close, isOpen: function () { return !!E; }, SPAN: SPAN, toMap: toMap, fromMap: fromMap, proj: proj, horiz: function () { return !!(E && E.P.horiz); },
        // for tests: the arena on the map now, and where a point of the range is on the screen (page pixels)
        arena: function () { return E ? JSON.parse(JSON.stringify(E.arena)) : null; },
        screenAt: function (along, across) { if (!E) return null; const b = E.canvas.getBoundingClientRect(), c = toMap(E.P, along, across); return { x: b.left + c.x, y: b.top + c.y }; }
    };
})(typeof window !== 'undefined' ? window : globalThis);
