/**
 * The performance meter: a small box at the top of the screen for measuring on a real phone what the game costs.
 * On from the graphics panel (Grafik > Miljö och effekter > Prestandamätare), or with ?perf=1 / ?fps=1 in the address (kept on,
 * golf_fps); ?perf=0 / ?fps=0 turns it off. It shows
 *   - the frame time in ms (mean over the last second), the frames per second, and the slowest frame of the last 2 s (a stutter
 *     shows there, not in the mean), and the share of frames over 33 ms (below 30 fps) in the last 2 s
 *   - the main picture's draw calls and triangles (arcade.html hands them over right after the main render: PerfHud.mainPass; with
 *     the light and colour on, all of its passes together), the minimap's (PerfHud.extraPass('map')), the drawing buffer (CSS size x
 *     the pixel ratio) and, where the browser tells it, the memory the page's scripts use
 *   - the automatic graphics level, and the effects that run: the clouds, the eagles, the butterflies, the landing effects' dots, the
 *     contact shadows, the mist, the outlines
 *   - the grass: the 2D tufts' level, amount and height for rough (R) and deep rough (D), semi-rough on / off and the tufts built,
 *     and the flowers
 * The frame time is the time between two animation frames, so it holds everything the page does in a frame (JS, GPU waits).
 * It only reads: nothing in the game changes while it is on.
 */
(function () {
    'use strict';
    function startOn() {
        let q = null;
        try { const u = new URLSearchParams(window.location.search); q = u.get('perf'); if (q === null) q = u.get('fps'); } catch (e) { /* no location */ }
        try {
            if (q === '1') localStorage.setItem('golf_fps', '1');
            else if (q === '0') localStorage.removeItem('golf_fps');
            return localStorage.getItem('golf_fps') === '1';
        } catch (e) { return q === '1'; }   // storage blocked: only while the address says so
    }

    const frames = [];          // { t, dt } of the last 2 s
    let last = 0, main = null, extra = {}, box = null, lastText = 0, on = false, running = false;

    // the numbers of a list of frame intervals (ms): mean, frames per second, slowest, and the share over 33 ms
    function stats(list) {
        if (!list.length) return null;
        let sum = 0, worst = 0, slow = 0;
        for (const d of list) { sum += d; if (d > worst) worst = d; if (d > 33.4) slow++; }
        const mean = sum / list.length;
        return { mean: mean, fps: 1000 / mean, worst: worst, slow: slow / list.length };
    }

    function sv() { return !window.getGolfLanguage || window.getGolfLanguage() !== 'en'; }
    function onOff(v) { return v ? (sv() ? 'på' : 'on') : (sv() ? 'av' : 'off'); }

    function grassText() {
        const sh = window._terrainShells;
        if (!sh) return '';
        let cards = onOff(false);
        if (sh.cardsOn) {
            let n = 0;
            if (sh.cards) for (const c of sh.cards.values()) n += c.count || 0;
            const lvl = typeof sh.cardLevel === 'function' ? sh.cardLevel() : '?';
            const t = sh.cardTune || {}, pc = function (v) { return Math.round((v === undefined ? 1 : v) * 100); };
            const cl = function (k, c) { return k + ' ' + pc(c && c.amount) + '%/h' + pc(c && c.height) + '%'; };
            cards = lvl + ' ' + cl('R', t.rough) + ' ' + cl('D', t.deep) + ' ' + cl('F', t.links) + ' semi ' + onOff(sh.cardSemi !== false) + ' (' + n + (sv() ? ' tuvor)' : ' tufts)');
        }
        const fl = sh.flowersOn ? (typeof sh.flowerCount === 'function' ? sh.flowerCount() : 0) + (sv() ? ' st' : '') : onOff(false);
        return (sv() ? 'gräs ' : 'grass ') + cards + (sv() ? ' · blommor ' : ' · flowers ') + fl;
    }

    function effectsText() {
        const w = window, out = [];
        const n = function (o, f) { try { return o ? f(o) : null; } catch (e) { return null; } };
        const aq = n(w.AutoQuality, function (a) { return a.level ? (a.ultra && a.ultra() ? 'Ultra' : a.level() + '/' + (a.LEVELS ? a.LEVELS.length : 5)) : null; });
        if (aq !== null) out.push(aq === 'Ultra' ? 'Ultra' : (sv() ? 'nivå ' : 'level ') + aq);
        const c = n(w.Clouds, function (o) { return o.count(); });
        if (c !== null) out.push((sv() ? 'moln ' : 'clouds ') + c);
        const e = n(w.Eagles, function (o) { return o.count(); });
        if (e !== null) out.push((sv() ? 'örnar ' : 'eagles ') + e);
        const b = n(w.Butterflies, function (o) { return o.live(); });
        if (b !== null) out.push((sv() ? 'fjärilar ' : 'butterflies ') + b);
        const l = n(w.LandingFx, function (o) { return o.live(); });
        if (l !== null) out.push((sv() ? 'stänk ' : 'splash ') + l);
        const k = n(w.ContactShadows, function (o) { return o.isEnabled(); });
        if (k !== null) out.push((sv() ? 'kontakt ' : 'contact ') + onOff(k));
        if (typeof w._mistAmt === 'number') out.push((sv() ? 'dis ' : 'mist ') + Math.round(w._mistAmt * 100) + '%');
        if (typeof w._inkOutline === 'boolean') out.push((sv() ? 'konturer ' : 'outlines ') + onOff(w._inkOutline));
        return out.join(' · ');
    }

    function passText(p, label) { return p ? label + ' ' + p.calls + (sv() ? ' anrop · ' : ' calls · ') + (p.triangles / 1000).toFixed(0) + 'k tris' : ''; }

    function render(now) {
        const s1 = stats(frames.filter(function (f) { return now - f.t <= 1000; }).map(function (f) { return f.dt; }));
        const s2 = stats(frames.map(function (f) { return f.dt; }));
        const r = window._perfRenderer, cv = r && r.domElement;
        const buf = cv ? cv.width + '×' + cv.height + ' (' + (r.getPixelRatio ? r.getPixelRatio().toFixed(2) : '?') + 'x)' : '';
        const mem = performance && performance.memory ? ' · ' + Math.round(performance.memory.usedJSHeapSize / 1048576) + ' MB' : '';
        const lines = [
            s1 ? s1.mean.toFixed(1) + ' ms · ' + s1.fps.toFixed(0) + ' fps · ' + (sv() ? 'värst ' : 'worst ') + s2.worst.toFixed(0) + ' ms · ' + (sv() ? 'trögt ' : 'slow ') + Math.round(s2.slow * 100) + '%' : '…',
            [passText(main, sv() ? 'bild' : 'view'), passText(extra.map, sv() ? 'karta' : 'map')].filter(Boolean).join(' | '),
            buf + mem,
            effectsText(),
            grassText()
        ];
        box.textContent = lines.filter(Boolean).join('\n');
    }

    function tick(now) {
        if (!on) { running = false; last = 0; return; }
        if (last) {
            frames.push({ t: now, dt: now - last });
            while (frames.length && now - frames[0].t > 2000) frames.shift();
        }
        last = now;
        if (box && now - lastText > 500) { lastText = now; render(now); }
        requestAnimationFrame(tick);
    }

    function mount() {
        if (box) return;
        box = document.createElement('div');
        box.id = 'fps-meter';
        box.style.cssText = 'position:fixed; top:4px; left:50%; transform:translateX(-50%); z-index:100000; pointer-events:none; white-space:pre; ' +
            'font:600 10px/1.35 ui-monospace,Menlo,Consolas,monospace; color:#e2e8f0; background:rgba(2,6,23,0.72); padding:4px 8px; border-radius:6px; text-align:center;';
        document.body.appendChild(box);
    }
    function setVisible(v, remember) {
        on = !!v;
        if (remember !== false) { try { if (on) localStorage.setItem('golf_fps', '1'); else localStorage.removeItem('golf_fps'); } catch (e) { /* storage blocked */ } }
        const go = function () {
            mount();
            box.style.display = on ? '' : 'none';
            frames.length = 0; last = 0;
            if (on && !running) { running = true; requestAnimationFrame(tick); }
        };
        if (document.body) go(); else document.addEventListener('DOMContentLoaded', go);
    }

    window.PerfHud = {
        // arcade.html calls this right after the main render: the renderer's numbers are then the main picture's alone
        mainPass: function (renderer) {
            window._perfRenderer = renderer;
            if (!on) return;
            const i = renderer.info.render;
            main = { calls: i.calls, triangles: i.triangles };
        },
        // another picture drawn in the frame (the minimap): its numbers, right after its render
        extraPass: function (name, renderer) {
            if (!on) return;
            const i = renderer.info.render;
            extra[name] = { calls: i.calls, triangles: i.triangles };
        },
        visible: function () { return on; },
        setVisible: setVisible,
        stats: stats
    };
    if (startOn()) setVisible(true, false);
})();
