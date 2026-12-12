/*
 * arcade-fps-cap.js: the frame-rate cap. On a fast screen (120, 144, 240 Hz) the game drew every refresh, 150-240 pictures a
 * second that nobody sees but that heat the computer or the phone and spin its fans. With the cap on, only every k-th refresh
 * is drawn: k = floor(screen rate / cap), at least 1, so the pictures stay evenly spaced (no judder): 144 Hz with the cap at
 * 60 draws every 2nd refresh (72 a second), 120 Hz every 2nd (60), 240 Hz every 4th (60). A screen under 1.5 x the cap
 * (60, 75, 90 Hz) is drawn as before. The time saved is room for Ultra.
 *
 * The screen's rate is measured, not asked: the skipped refreshes cost almost nothing, so the shorter intervals between the
 * calls are the screen's own (the quarter mark of the last 60). A device that cannot keep up gets k = 1 by itself.
 * The automatic quality (arcade-auto-quality.js) weighs the intervals between the drawn pictures while k > 1 (_renderAt), as
 * the lateness over the expected interval plus one refresh: a picture on time weighs like an uncapped refresh, so a 30 cap
 * on a 60 Hz screen is not taken for slowness, and every missed refresh still counts in full.
 *
 * Choice: golf_fps in localStorage: '60' (the default), '30', '0' (off: every refresh). ?fps=0 / 30 / 60 / 120 for the visit
 * (not remembered). The graphics panel's buttons (fps-cap-0 / -30 / -60) call FpsCap.set.
 */
(function (root) {
    'use strict';
    var CHOICES = [0, 30, 60, 120];
    var DEFAULT = 60;
    var cap = DEFAULT, urlCap = null;
    var ints = [], last = 0, n = 0, k = 1, hz = 0;

    function stored() {
        try { return root.localStorage ? root.localStorage.getItem('golf_fps') : null; } catch (e) { return null; }
    }
    function valid(v) { v = parseInt(v, 10); return CHOICES.indexOf(v) >= 0 ? v : null; }

    var s = valid(stored());
    if (s !== null) cap = s;
    try {
        var q = valid(new URLSearchParams(root.location ? root.location.search : '').get('fps'));
        if (q !== null) urlCap = q;
    } catch (e) { /* no address */ }

    function current() { return urlCap !== null ? urlCap : cap; }

    // k from the screen's rate and the cap (pure: the unit test drives it)
    function stepFor(rate, c) {
        if (!(c > 0) || !(rate > 0)) return 1;
        return Math.max(1, Math.floor(rate / c + 0.1));
    }

    // the screen's rate from a list of call intervals (ms): the quarter mark, the cheap skipped calls
    function rateOf(list) {
        var d = list.filter(function (v) { return v > 2 && v < 100; }).sort(function (a, b) { return a - b; });
        if (d.length < 20) return 0;
        return 1000 / d[Math.floor(d.length * 0.25)];
    }

    function syncUI() {
        if (!root.document) return;
        var c = current();
        [0, 30, 60].forEach(function (v) {
            var b = root.document.getElementById('fps-cap-' + v);
            if (!b) return;
            if (root.segPress) root.segPress(b, c === v);   // the panel's selected look (is-active, aria-pressed)
            else { b.classList.toggle('is-active', c === v); b.setAttribute('aria-pressed', c === v ? 'true' : 'false'); }
        });
    }

    root.FpsCap = {
        // called at the start of every animation frame: true to draw this one
        draw: function (now) {
            if (last) {
                ints.push(now - last);
                if (ints.length > 60) ints.shift();
            }
            last = now;
            if (ints.length >= 60 && (n % 60) === 0) {
                var r = rateOf(ints);
                if (r > 0) { hz = r; k = stepFor(hz, current()); }
            }
            n++;
            if (k > 1 && (n % k) !== 0) return false;
            root._renderAt = now;
            return true;
        },
        set: function (v) {
            v = valid(v);
            if (v === null) return current();
            cap = v; urlCap = null;
            try { if (root.localStorage) root.localStorage.setItem('golf_fps', String(v)); } catch (e) { /* private mode */ }
            k = stepFor(hz, current());
            syncUI();
            return current();
        },
        cap: current,
        k: function () { return k; },
        // the interval between drawn pictures when every one is on time (k refreshes), and one refresh (ms)
        expected: function () { return hz > 0 ? k * 1000 / hz : 0; },
        refresh: function () { return hz > 0 ? 1000 / hz : 0; },
        hz: function () { return hz; },
        syncUI: syncUI,
        stepFor: stepFor,
        rateOf: rateOf
    };
    if (root.document) {
        if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', syncUI);
        else syncUI();
    }
})(typeof window !== 'undefined' ? window : this);
