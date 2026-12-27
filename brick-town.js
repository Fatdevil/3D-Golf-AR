// ================================================================
//  KLOSSKROSSEN: BUILD YOUR OWN TOWN (window.BrickTown) — the player's town on a map, seen from above and a little from the front, and then smashed.
//
//  The map is the town itself: the bricks brick-core.js town(plan) gives the game are the ones drawn here, so what is built is what stands on the
//  range. The tee is below the map, and left on it is left from the tee. A tap on a lot picks it (a tap on a house picks the house, also where it hides the lot behind it), and the buttons below put a house, a
//  shop, a block, a tower, a filling station, a park or a parking place there. The same button again, or the dice, gives another one of the same sort; it can be
//  turned, and every change can be undone. The streets are there from the start and belong to the lots; the cars on them are one button for all.
//
//  open({ plan, onChange(plan), onPlay(plan), onClose }): each change is handed to the game to keep (brick-play.js), so nothing is lost when the page
//  closes. The lots are real buttons over the picture: they have names and can be reached with the keyboard.
// ================================================================
(function (root) {
    'use strict';
    if (typeof document === 'undefined') return;
    const C = root.BrickCore, S = root.MiniGameShell;
    if (!C || !S) return;
    const TXT = {
        sv: { title: 'Bygg din stad', pick: 'Tryck på en tomt och välj ett hus.', lot: 'Tomt {n}', rows: ['fram', 'i mitten', 'längst bak'], empty: 'tom', back: 'Tillbaka',
              kind: { house: '🏠 Hus', shop: '🏪 Affär', block: '🏢 Höghus', tower: '🗼 Torn', gas: '⛽ Mack', park: '🌳 Park', parking: '🅿️ Parkering', fir: '🌲 Gran', none: '✖️ Ta bort' },
              dice: '🎲 Ny variant', turn: '🔄 Vrid', undo: '↶ Ångra', fill: '✨ Fyll resten', cars: '🚗 Bilar', clear: '🧹 Börja om', play: 'Krossa staden', nothing: 'Bygg något först', full: 'Alla tomter är redan fyllda' },
        en: { title: 'Build your town', pick: 'Tap a lot and choose a house.', lot: 'Lot {n}', rows: ['at the front', 'in the middle', 'at the back'], empty: 'empty', back: 'Back',
              kind: { house: '🏠 House', shop: '🏪 Shop', block: '🏢 Block', tower: '🗼 Tower', gas: '⛽ Gas', park: '🌳 Park', parking: '🅿️ Parking', fir: '🌲 Fir', none: '✖️ Remove' },
              dice: '🎲 Another one', turn: '🔄 Turn', undo: '↶ Undo', fill: '✨ Fill the rest', cars: '🚗 Cars', clear: '🧹 Start over', play: 'Smash the town', nothing: 'Build something first', full: 'Every lot is taken already' }
    };
    function L() { return TXT[S.lang()]; }
    // The picture: a unit across is one, a unit inwards goes up by IN, a unit of height by UP. x0, x1, z0, z1: the ground that is shown, over: room for what is tall at the back
    const IN = 0.62, UP = 0.72, VIEW = { x0: -6, x1: 78, z0: -8, z1: 78, over: 15 }, W = VIEW.x1 - VIEW.x0, H = (VIEW.z1 - VIEW.z0) * IN + VIEW.over;
    const KEEP = 60;   // changes that can be undone
    let E = null;      // the open map: { plan, sel, undo, o, drawn }

    function px(x) { return VIEW.x1 - x; }   // (the player at the tee sees the town from the front: its x goes to the left)
    function py(z, y) { return H - (z - VIEW.z0) * IN - y * UP; }
    function shade(hex, k) { const n = parseInt(hex.slice(1), 16); return 'rgb(' + [16, 8, 0].map(function (s) { return Math.max(0, Math.min(255, Math.round((n >> s & 255) * k))); }).join() + ')'; }

    // ---- drawing -----------------------------------------------------------------------------------------------------------------------
    // The bricks from the back row to the front one, in a row from the ground up and from the back forwards: what is nearer is drawn over what it hides.
    // Kept in E.drawn as it was drawn ({ plot, x0, x1, y0, y1 }), for the taps
    function draw() {
        const cv = document.getElementById('bt-map');
        if (!cv || !E) return;
        const wide = cv.clientWidth || 300, k = wide / W * Math.min(2, root.devicePixelRatio || 1), g = cv.getContext('2d'), m = C.town(E.plan);
        cv.width = Math.round(W * k); cv.height = Math.round(H * k);
        g.setTransform(k, 0, 0, k, 0, 0);
        g.fillStyle = '#7f9a5b'; g.fillRect(0, 0, W, H);
        m.roads.forEach(function (r) {
            const a = py(r.z + r.d, 0), b = py(r.z, 0);
            g.fillStyle = '#c2b59c'; g.fillRect(px(r.x + r.w), a, r.w, b - a);
            g.fillStyle = '#77736d'; g.fillRect(px(r.x + r.w), a + 0.4, r.w, b - a - 0.8);
            g.fillStyle = '#e6dfcc'; for (let x = 1; x < r.w; x += 5) g.fillRect(px(r.x + r.w) + x, (a + b) / 2 - 0.2, 2.5, 0.4);
        });
        C.PLOTS.forEach(function (p, i) {
            const q = lotBox(i);
            g.fillStyle = E.plan.lots[i] ? '#8fa96a' : '#a9bd82'; g.fillRect(q.x, q.y, q.w, q.h);
        });
        E.drawn = [];
        const order = m.bricks.map(function (b) { return { b: b, g: m.groups[b.group] }; }).sort(function (p, q) {
            return q.g.row - p.g.row || (p.g.plot < 0) - (q.g.plot < 0) || p.b.y - q.b.y || q.b.z - p.b.z;
        });
        order.forEach(function (q) {
            const b = q.b, x = px(b.x + b.w), top = py(b.z + b.d, b.y + b.h), mid = py(b.z, b.y + b.h), low = py(b.z, b.y), s = b.shape;
            const lit = { slopeF: 0.96, slopeB: 0.8, slopeL: 0.82, slopeR: 0.98, ridge: 1.06, ridgeZ: 1.06 }[s];
            if (lit) { g.fillStyle = shade(b.color, lit); g.fillRect(x, top, b.w, low - top); }
            else { g.fillStyle = shade(b.color, 1.08); g.fillRect(x, top, b.w, mid - top); g.fillStyle = shade(b.color, 0.84); g.fillRect(x, mid, b.w, low - mid); }
            g.fillStyle = 'rgba(40,25,10,0.16)'; g.fillRect(x, low - 0.12, b.w, 0.12); g.fillRect(x, top, 0.12, low - top);   // the joints
            if (q.g.plot >= 0) E.drawn.push({ plot: q.g.plot, x0: x, x1: x + b.w, y0: top, y1: low });
        });
        // the frame of the picked lot goes round all that stands on it
        const el = document.querySelector('#mg-card .bt-map button.sel'), q = lotBox(E.sel), a = { x0: q.x, x1: q.x + q.w, y0: q.y, y1: q.y + q.h };
        E.drawn.forEach(function (d) { if (d.plot === E.sel) { a.x0 = Math.min(a.x0, d.x0 - 0.6); a.x1 = Math.max(a.x1, d.x1 + 0.6); a.y0 = Math.min(a.y0, d.y0 - 0.6); a.y1 = Math.max(a.y1, d.y1 + 0.6); } });
        if (el) Object.assign(el.style, { left: pc(a.x0, W), top: pc(a.y0, H), width: pc(a.x1 - a.x0, W), height: pc(a.y1 - a.y0, H) });
    }
    function pc(v, of) { return (v / of * 100).toFixed(2) + '%'; }
    // a lot's ground on the picture, in units
    function lotBox(i) { const p = C.PLOTS[i], a = py(p.z + 24.5, 0), b = py(p.z + 7.5, 0); return { x: px(p.x + p.w) + 0.8, y: a, w: p.w - 1.6, h: b - a }; }
    // the lot at a point of the picture: the one whose house is drawn there, or whose ground it is; -1 for none
    function lotAt(x, y) {
        for (let n = E.drawn.length - 1; n >= 0; n--) { const d = E.drawn[n]; if (x >= d.x0 && x <= d.x1 && y >= d.y0 && y <= d.y1) return d.plot; }
        return C.PLOTS.findIndex(function (p, i) { const q = lotBox(i); return x >= q.x - 0.8 && x <= q.x + q.w + 0.8 && y >= q.y - 2 && y <= q.y + q.h + 2; });
    }

    // ---- the card ----------------------------------------------------------------------------------------------------------------------
    function style() {
        if (document.getElementById('bt-style')) return;
        const s = document.createElement('style');
        s.id = 'bt-style';
        s.textContent = [
            '#mg-card .mg-body.bt { padding: 14px 12px 4px; } #mg-card .bt h2 { font-size: 22px; } #mg-card .bt p { margin-bottom: 10px; }',
            '#mg-card .bt-map { position: relative; border-radius: 12px; overflow: hidden; margin-bottom: 10px; aspect-ratio: ' + W + ' / ' + H.toFixed(2) + '; touch-action: manipulation; }',
            '#mg-card .bt-map canvas { display: block; width: 100%; height: 100%; }',
            '#mg-card .bt-map button { position: absolute; min-height: 0; padding: 0; border: 2px dashed rgba(15,23,42,0.45); border-radius: 6px; background: transparent; color: #0f172a; font-size: 20px; line-height: 1; }',
            '#mg-card .bt-map button.full { border-color: transparent; } #mg-card .bt-map button.sel { background: transparent; color: #0f172a; border: 3px solid #fb923c; box-shadow: 0 0 0 1.5px #0f172a; }',
            '#mg-card .bt-kinds { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; min-height: 102px; align-content: start; margin-bottom: 8px; }',
            '#mg-card .bt-kinds button { min-height: 48px; padding: 2px; font-size: 12px; line-height: 1.25; } #mg-card .bt-kinds button span { display: block; font-size: 18px; }',
            '#mg-card .bt-tools { gap: 6px; margin-bottom: 6px; } #mg-card .bt-tools button { min-height: 44px; padding: 2px 4px; font-size: 13px; }',
            '#mg-card .bt-box .mg-foot button { margin-top: 0; } #mg-card .bt-box .mg-foot button.go { flex: 2.2; font-size: 18px; } #mg-card .bt-box .mg-foot { padding: 6px 12px 4px; }',
            '#mg-card .bt button:disabled { opacity: 0.4; cursor: default; }',
            '@media (max-width: 374px) { #mg-card .bt-tools button { font-size: 12px; padding: 2px; } #mg-card .mg-body.bt { padding-top: 8px; } #mg-card .bt p { margin-bottom: 6px; } #mg-card .bt h2 { font-size: 20px; margin-bottom: 2px; } #mg-card .bt-kinds { min-height: 94px; margin-bottom: 6px; } #mg-card .bt-kinds button { min-height: 44px; } }',
            // a phone on its side: the map to the left, the buttons to the right of it
            '@media (max-height: 500px) { #mg-card .mg-box.bt-box { width: min(860px, 100%); } #mg-card .mg-body.bt { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 0 12px; align-items: start; padding-top: 8px; }',
            '  #mg-card .bt-top { display: none; } #mg-card .bt-map { margin: 0 auto 4px; width: min(100%, calc((100vh - 96px) * ' + (W / H).toFixed(3) + ')); } #mg-card .bt-kinds button { min-height: 44px; } #mg-card .bt-kinds { min-height: 94px; } }'
        ].join('\n');
        document.head.appendChild(s);
    }
    // a button's sign and its words apart: '🏠 Hus'
    function two(text) { const i = text.indexOf(' '); return '<span aria-hidden="true">' + S.esc(text.slice(0, i)) + '</span>' + S.esc(text.slice(i + 1)); }
    function lotName(i) {
        const l = E.plan.lots[i], t = L();
        return S.fill(t.lot, { n: i + 1 }) + ' ' + t.rows[C.PLOTS[i].row] + ': ' + (l ? t.kind[l.k].replace(/^\S+ /, '') : t.empty);
    }
    function show() {
        if (!E) return;
        style();
        const t = L(), e = S.esc, l = E.plan.lots[E.sel];
        const tool = function (act, off, on) { return '<button data-act="' + act + '"' + (off ? ' disabled' : '') + (on === undefined ? '' : ' class="' + (on ? 'sel' : '') + '" aria-pressed="' + !!on + '"') + '>' + e(t[act]) + '</button>'; };
        const kinds = C.kindsOf(E.sel);
        S.card('<div class="mg-body bt"><div class="bt-top"><h2>🏗️ ' + e(t.title) + '</h2><p>' + e(t.pick) + '</p></div><div class="bt-map"><canvas id="bt-map" aria-hidden="true"></canvas>' +
            C.PLOTS.map(function (p, i) {
                const q = lotBox(i);
                return '<button data-pick="' + i + '" class="' + (E.plan.lots[i] ? 'full' : '') + (i === E.sel ? ' sel' : '') + '" aria-label="' + e(lotName(i)) + '" style="left:' + pc(q.x, W) + ';top:' + pc(q.y, H) + ';width:' + pc(q.w, W) + ';height:' + pc(q.h, H) + '">' + (E.plan.lots[i] ? '' : '+') + '</button>';
            }).join('') + '</div><div class="bt-side"><div class="bt-kinds">' +
            kinds.concat(l ? ['none'] : []).map(function (k) { return '<button data-act="kind:' + k + '" class="' + (l && l.k === k ? 'sel' : '') + '" aria-pressed="' + !!(l && l.k === k) + '">' + two(t.kind[k]) + '</button>'; }).join('') + '</div>' +
            '<div class="mg-row bt-tools">' + tool('dice', !l || l.k === 'fir') + tool('turn', !l || C.turnsOf(l.k).length < 2) + tool('undo', !E.undo.length) + '</div>' +
            '<div class="mg-row bt-tools">' + tool('fill') + tool('cars', false, !!E.plan.cars) + tool('clear', !E.plan.cars && !E.plan.lots.some(Boolean)) + '</div></div></div>' +
            '<div class="mg-foot"><div class="mg-row"><button data-act="back">' + e(t.back) + '</button><button class="go" data-act="play">' + e(t.play) + ' 🧱</button></div></div>', act, 'town');
        const box = document.querySelector('#mg-card .mg-box'), map = box.querySelector('.bt-map');
        box.classList.add('bt-box');
        // a tap with a finger or the mouse picks what is drawn there; the keyboard (no place, detail 0) picks the button itself
        map.addEventListener('click', function (ev) {
            if (!ev.detail) return;
            ev.stopPropagation();
            const r = map.getBoundingClientRect(), i = lotAt((ev.clientX - r.left) / r.width * W, (ev.clientY - r.top) / r.height * H);
            if (i >= 0) { E.sel = i; show(); }
        });
        draw();
    }

    // ---- changes -----------------------------------------------------------------------------------------------------------------------
    function change(f) {
        const was = JSON.stringify(E.plan), next = C.readTown(JSON.parse(was));
        f(next);
        if (JSON.stringify(next) === was) return;
        E.undo.push(was); if (E.undo.length > KEEP) E.undo.shift();
        E.plan = next;
        E.o.onChange(next);
    }
    function seed() { return 1 + Math.floor(Math.random() * 999998); }
    function act(d) {
        if (!E) return;
        const t = L(), i = E.sel, a = d.act || '';
        if (d.pick !== undefined) E.sel = Number(d.pick);
        else if (a === 'kind:none') change(function (p) { p.lots[i] = null; });
        else if (a.indexOf('kind:') === 0) change(function (p) { const l = p.lots[i], k = a.slice(5); p.lots[i] = { k: k, s: seed(), t: l && l.k === k ? l.t : 0 }; });
        else if (a === 'dice') change(function (p) { p.lots[i].s = seed(); });
        else if (a === 'turn') change(function (p) { const l = p.lots[i], w = C.turnsOf(l.k); l.t = w[(w.indexOf(l.t) + 1) % w.length]; });
        else if (a === 'undo') { if (E.undo.length) { E.plan = C.readTown(JSON.parse(E.undo.pop())); E.o.onChange(E.plan); } }
        else if (a === 'fill') { if (E.plan.lots.every(Boolean)) S.word(t.full, '#e2e8f0', 1600); else change(function (p) { p.lots = C.fillTown(p).lots; }); }
        else if (a === 'cars') change(function (p) { p.cars = p.cars ? 0 : seed(); });
        else if (a === 'clear') change(function (p) { p.lots = p.lots.map(function () { return null; }); p.cars = 0; });
        else if (a === 'back') { const o = E.o; E = null; o.onClose(); return; }
        else if (a === 'play') {
            if (!E.plan.lots.some(Boolean)) { S.word(t.nothing, '#e2e8f0', 1600); return; }
            E.o.onPlay(E.plan); return;   // (the game closes the map when the bricks have been fetched: until then it stays)
        }
        show();
    }

    const api = { TXT: TXT };
    api.open = function (o) {
        const plan = C.readTown(o.plan), free = plan.lots.findIndex(function (l) { return !l; });
        E = { plan: plan, sel: Math.max(0, free), undo: [], o: o, drawn: [] };
        show();
    };
    api.close = function () { E = null; };
    api.isOpen = function () { return !!E && S.cardKind() === 'town'; };
    api.refresh = function () { if (api.isOpen()) show(); };   // the language changed
    api.state = function () { return E ? { plan: C.readTown(E.plan), sel: E.sel, undo: E.undo.length } : null; };
    root.addEventListener('resize', function () { if (api.isOpen()) draw(); });
    root.BrickTown = api;
})(typeof window !== 'undefined' ? window : globalThis);
