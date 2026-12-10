/*
 * The render scale: how many pixels the 3D picture is drawn in, compared with the screen (the browser scales the picture up to the window).
 * A frame's cost is mostly its pixels, so this is the lever that matters on a big screen: a 4K projector at a pixel ratio of 1 is 8.3 million
 * pixels a frame, four times 1080p, and the automatic graphics used to stop at a ratio of 1.
 *   - Auto (the default, nothing stored): the automatic graphics level's pixel cap (arcade-auto-quality.js LEVELS[].pixel) and, from level 4,
 *     a budget of pixels a frame (LEVELS[].maxPx: 3.7 M at 4, the 1440p count, and 2.1 M at 5, the 1080p count). A window bigger than the
 *     budget is drawn at sqrt(budget / its pixels), never below half the screen's pixels in each direction (MIN). A phone or an ordinary
 *     screen is under the budget and is not touched by it.
 *   - The player's choice (localStorage golf_render_scale: 1, 0.75 or 0.5): that share of the screen's own ratio, whatever the automatic level.
 * The screen's own ratio is the device pixel ratio capped at 2 on a computer and 1.5 on a phone (as before); the browser tests can cap it
 * further (golf_test_pixel_cap, arcade.html).
 */
(function (root) {
    'use strict';
    const CHOICES = [1, 0.75, 0.5], MIN = 0.5, KEY = 'golf_render_scale';

    // The pixel ratio to draw at. o: { dpr, maxRatio, testCap, autoCap, maxPx, w, h, choice } (w, h: the canvas in CSS pixels; choice: a
    // number from CHOICES, else Auto)
    function ratio(o) {
        const screen = Math.min(o.dpr > 0 ? o.dpr : 1, o.maxRatio > 0 ? o.maxRatio : Infinity, o.testCap > 0 ? o.testCap : Infinity);
        if (CHOICES.indexOf(o.choice) >= 0) return screen * o.choice;
        let r = Math.min(screen, o.autoCap > 0 ? o.autoCap : Infinity);
        if (o.maxPx > 0 && isFinite(o.maxPx) && o.w > 0 && o.h > 0) {
            const fit = Math.sqrt(o.maxPx / (o.w * o.h));
            if (fit < r) r = Math.max(Math.min(screen, MIN), fit);
        }
        return r;
    }

    function stored() {
        let v = null;
        try { v = parseFloat(root.localStorage.getItem(KEY)); } catch (e) { /* storage blocked */ }
        return CHOICES.indexOf(v) >= 0 ? v : null;
    }

    root.RenderScale = { CHOICES: CHOICES, MIN: MIN, ratio: ratio, choice: stored };

    if (typeof document === 'undefined') return;

    function tr(key, fb) { return (root.t && root.t(key) !== key) ? root.t(key) : fb; }
    function rendererOrNull() { try { return renderer; } catch (e) { return root.renderer || null; } }   // eslint-disable-line no-undef

    // draw at the ratio getCapPixelRatio gives now (after a choice, a level, or a resize)
    function applyNow() {
        const r = rendererOrNull();
        if (r && typeof root.getCapPixelRatio === 'function') {
            const el = r.domElement, w = el.clientWidth || root.innerWidth, h = el.clientHeight || root.innerHeight;
            r.setPixelRatio(root.getCapPixelRatio());
            if (w > 0 && h > 0) r.setSize(w, h, false);
        }
        syncUI();
    }

    // the player's choice: 1, 0.75 or 0.5, or null / 'AUTO' for the automatic level's
    function set(v) {
        const n = typeof v === 'number' ? v : parseFloat(v);
        try {
            if (CHOICES.indexOf(n) >= 0) root.localStorage.setItem(KEY, String(n)); else root.localStorage.removeItem(KEY);
        } catch (e) { /* storage blocked */ }
        applyNow();
        if (root.AutoQuality && root.AutoQuality.syncUI) root.AutoQuality.syncUI();
        return stored();
    }

    // the buttons show the choice; the badge what is drawn (its pixels and their share of the screen's)
    function syncUI() {
        const chosen = stored();
        [['auto', null], ['100', 1], ['75', 0.75], ['50', 0.5]].forEach(function (b) {
            const btn = document.getElementById('render-scale-' + b[0]);
            if (!btn) return;
            const on = chosen === b[1];
            btn.style.background = on ? '#4ade80' : '#334155';
            btn.style.color = on ? '#0f172a' : '#94a3b8';
        });
        const badge = document.getElementById('render-scale-badge'), r = rendererOrNull();
        if (!badge || !r) return;
        const el = r.domElement, w = el.width, h = el.height;
        const screen = typeof root.getScreenPixelRatio === 'function' ? root.getScreenPixelRatio() : (root.devicePixelRatio || 1);
        const share = screen > 0 ? Math.round(100 * r.getPixelRatio() / screen) : 100;
        badge.textContent = w + ' × ' + h + (share < 100 ? ' · ' + share + ' %' : '') + (chosen === null && share < 100 ? ' · ' + tr('render_scale_auto_badge', 'auto') : '');
    }

    root.RenderScale.set = set;
    root.RenderScale.apply = applyNow;
    root.RenderScale.syncUI = syncUI;
    root.setRenderScale = set;
})(typeof window !== 'undefined' ? window : globalThis);
