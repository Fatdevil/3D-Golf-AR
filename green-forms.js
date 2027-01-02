// The shapes a green can have (window.GreenForms): the same five for the hole generator (hole-generator.js) and for a course drawn on real land
// (tools/course-land/route-core.js). Each is the edge as a distance from the green's middle, by the angle from the line in (0 = the back, pi = the
// front). Star shaped, so an outline never crosses itself and the middle is always on the green. k: two numbers of the green's own, -1 to 1
(function (root) {
    'use strict';
    function ellipse(a, along, across) { return 1 / Math.hypot(Math.cos(a) / along, Math.sin(a) / across); }
    function dent(a, at, w) { const d = Math.atan2(Math.sin(a - at), Math.cos(a - at)) / w; return Math.exp(-d * d); }
    const FORMS = {
        ROUND: function (a, k) { return ellipse(a - k[0] * 0.5, 1 + 0.25 * Math.abs(k[1]), 1); },
        NARROW: function (a, k) { return ellipse(a - k[0] * 0.25, 1.62, 0.92); },
        WIDE: function (a, k) { return ellipse(a - k[0] * 0.3, 0.9, 1.6); },
        KIDNEY: function (a, k) { return ellipse(a - k[0] * 0.4, 1.0, 1.5) * (1 - 0.3 * dent(a, (k[1] < 0 ? Math.PI : 0) + k[0] * 0.4, 0.62)); },
        HOURGLASS: function (a, k) { const t = k[0] * 0.5; return ellipse(a - t, 1.6, 1.12) * (1 - 0.3 * (dent(a, t + Math.PI / 2, 0.5) + dent(a, t - Math.PI / 2, 0.5))); }
    };
    // the form as big as a round green of radius r, its edge a little uneven (wob: two sizes and a turn): the distance to the edge by the angle
    function edge(form, k, wob, r) {
        const F = FORMS[form], raw = function (a) { return F(a, k) * (1 + wob[0] * Math.sin(2 * a + wob[2]) + wob[1] * Math.sin(3 * a - wob[2])); };
        let sum = 0; for (let i = 0; i < 72; i++) sum += Math.pow(raw(i * Math.PI / 36), 2) / 72;
        const scale = r / Math.sqrt(sum); return function (a) { return scale * raw(a); };
    }
    const api = { NAMES: Object.keys(FORMS), edge: edge };
    if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.GreenForms = api;
})(typeof window !== 'undefined' ? window : typeof self !== 'undefined' ? self : this);
