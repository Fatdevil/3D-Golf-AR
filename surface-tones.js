// ================================================================
//  SURFACE TONES — the ready-made shades of one surface (docs/plan-underlag-som-nummer.md, delivery 3b)
//  A rough, a deep rough or a fescue can be dark, lush, dry, golden or brown and still play exactly the same: the shade is the upper three bits
//  of the ground's number (surface-map.js) and nothing in the game rules reads it. THE SHADES ARE SAVED WITH THE COURSES: a number never changes its meaning.
//
//  Their colours are worked out from the season's own colour of the surface (any palette, also one from the admin page), as lightness,
//  strength and hue: a shade differs mostly in hue and only a little in lightness, so the rough still reads as rough beside the semi-rough and the deep rough as
//  the darker of the two. The fescue is straw to begin with: its lush is greener straw, its brown is rust.
//  Two worlds have shades of their own, because no brown can be worked out of white: snow (frosted grass through the snow) and the moon (dust).
//  The colours are reckoned as SHOWN (arcade-colour-plan.js); color() gives them as painted on the map, before the plan's step.
//
//  Plain arithmetic, so the node tests run it. Exposes window.SurfaceTones and module.exports.
// ================================================================
(function (root) {
    const node = typeof module !== 'undefined' && module.exports;
    const plan = function () { return node ? require('./arcade-colour-plan.js') : root.ColourPlan; };
    const NAMES = [null, 'dark', 'lush', 'dry', 'golden', 'brown'];   // 1-5, i18n: tone_dark ...
    const PAL = { 'ROUGH': 'roughColor', 'DEEP ROUGH': 'fescueColor', 'FESCUE': 'linksColor' };      // the surfaces that have shades, and their palette key
    // [lightness beside the season's own, strength, hue (degrees), how far the hue goes there from the season's own]
    const GRASS = {
        'ROUGH': [null, [-6, 27, 146, 0.4], [4, 46, 120, 0.7], [7, 28, 112, 1], [8, 38, 98, 1], [1, 22, 90, 1]],
        'DEEP ROUGH': [null, [-7, 19, 142, 0.7], [1, 38, 128, 0.8], [6, 23, 106, 1], [7, 33, 94, 1], [-1, 20, 82, 1]],
        'FESCUE': [null, [-11, 27, 98, 0.8], [-5, 42, 108, 0.9], [7, 20, 92, 1], [3, 48, 90, 1], [-10, 25, 80, 1]]
    };
    // [lightness, strength, hue]
    const SNOW = [null, [44, 9, 140], [57, 17, 128], [74, 16, 96], [68, 28, 90], [50, 17, 78]];
    const MOON = {
        'ROUGH': [null, [20, 8, 285], [31, 12, 238], [41, 5, 270], [39, 14, 80], [33, 12, 50]],
        'DEEP ROUGH': [null, [21, 6, 275], [27, 12, 235], [38, 4, 270], [37, 12, 80], [30, 10, 50]],
        'FESCUE': [null, [43, 8, 80], [50, 10, 225], [66, 7, 88], [60, 27, 78], [45, 18, 52]]
    };

    function rgb(hex) { const n = parseInt(String(hex).slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; }
    function hexOf(c) { return '#' + c.map(function (v) { return Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0'); }).join(''); }
    function toLch(c) {
        const l = c.map(function (v) { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
        const f = function (t) { return t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116; };
        const x = f((0.4124 * l[0] + 0.3576 * l[1] + 0.1805 * l[2]) / 0.95047), y = f(0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2]), z = f((0.0193 * l[0] + 0.1192 * l[1] + 0.9505 * l[2]) / 1.08883);
        const a = 500 * (x - y), b = 200 * (y - z);
        return [116 * y - 16, Math.hypot(a, b), (Math.atan2(b, a) * 180 / Math.PI + 360) % 360];
    }
    function fromLch(L, C, H) {
        const y = (L + 16) / 116, x = y + C * Math.cos(H * Math.PI / 180) / 500, z = y - C * Math.sin(H * Math.PI / 180) / 200;
        const g = function (t) { return t > 0.206893 ? t * t * t : (t - 16 / 116) / 7.787; };
        const X = g(x) * 0.95047, Y = g(y), Z = g(z) * 1.08883;
        return [3.2406 * X - 1.5372 * Y - 0.4986 * Z, -0.9689 * X + 1.8758 * Y + 0.0415 * Z, 0.0557 * X - 0.2040 * Y + 1.0570 * Z].map(function (v) {
            v = Math.max(0, Math.min(1, v));
            return 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);
        });
    }

    // dust, not grass: the palette's rough is dark and grey or blue (its fescue is beige, which says nothing by itself)
    function isDust(c) { return c[0] < 42 && (c[1] < 12 || c[2] > 230 && c[2] < 300); }
    // the colour a shade is painted in on the map, as '#rrggbb'. type: 'ROUGH', 'DEEP ROUGH' or 'FESCUE'; tone: 1-5 (anything else: the surface's own colour)
    const known = new Map();
    function color(cfg, type, tone) {
        const key = PAL[type], hex = String(cfg && cfg[key] || '').toLowerCase();
        if (!key || !/^#[0-9a-f]{6}$/.test(hex)) return null;
        if (!(tone >= 1 && tone <= 5)) return hex;
        const ground = /^#[0-9a-f]{6}$/i.test(cfg.roughColor || '') ? cfg.roughColor : hex, id = key + hex + tone + ground;
        if (!known.has(id)) {
            const P = plan(), look = P && P.LOOK[key] && P.LOOK[key][hex] || hex, was = rgb(hex), shown = rgb(look), s = toLch(shown);
            let c;
            if (s[0] > 75 && s[1] < 15) c = fromLch.apply(null, SNOW[tone]);
            else if (isDust(toLch(rgb(ground)))) c = fromLch.apply(null, MOON[type][tone]);
            else {
                const t = GRASS[type][tone], turn = ((t[2] - s[2] + 540) % 360) - 180;
                // (the strength follows the season's own: beside the autumn's strong straw a dry fescue read as grey)
                const strong = type === 'FESCUE' ? Math.max(0.85, Math.min(1.35, s[1] / 41)) : Math.max(0.8, Math.min(1, s[1] / 28));
                c = fromLch(s[0] + t[0], t[1] * strong, s[2] + turn * t[3]);
            }
            known.set(id, hexOf(c.map(function (v, i) { return v - (shown[i] - was[i]); })));
        }
        return known.get(id);
    }
    // ... and as it looks on the ground
    function shown(cfg, type, tone) {
        const P = plan(), own = color(cfg, type, 0), c = color(cfg, type, tone);
        if (!c || !P || !P.active()) return c;
        const a = rgb(own), b = rgb(P.look(PAL[type], own));
        return hexOf(rgb(c).map(function (v, i) { return v + b[i] - a[i]; }));
    }
    // how far each shade is from the surface's own colour, 0-1 a channel: [[r, g, b] x 5] for the tufts (terrain-shells.js)
    const stepsOf = new Map();
    function steps(cfg, type) {
        const own = color(cfg, type, 0), a = own && rgb(own), id = type + own + (cfg && cfg.roughColor);   // (the rough decides if it is dust, see color)
        if (!stepsOf.has(id)) stepsOf.set(id, [1, 2, 3, 4, 5].map(function (t) { return a ? rgb(color(cfg, type, t)).map(function (v, i) { return (v - a[i]) / 255; }) : [0, 0, 0]; }));
        return stepsOf.get(id);
    }

    const api = { NAMES: NAMES, has: function (type) { return !!PAL[type]; }, color: color, shown: shown, steps: steps, toLch: function (hex) { return toLch(rgb(hex)); } };
    if (node) module.exports = api;
    root.SurfaceTones = api;
})(typeof window !== 'undefined' ? window : globalThis);
