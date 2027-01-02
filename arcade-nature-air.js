/* EACH NATURE'S OWN SKY (window.NatureAir): the air, the light and the clouds of a course drawn on real land, by what grows there.
 *
 * A course planned on the map has a nature (tools/course-land/nature.js: the north, the Mediterranean, the savanna ...). Its biome, though, is
 * GLOBAL for all of them but the desert, so Skåne, Florida and Kenya had one and the same sky. Here the nature gives the sky its own:
 *   air      as WORLD_AIR in arcade-scene-engine.js (haze: the horizon's colour and how far toward it; zenith: the sky overhead; sun, amb: the
 *            light's colours; sunLow: the sun's height; fog: the haze's distance), and glow: the colour round the sun, cLit and cShade:
 *            the clouds' tones, sunEve: how much of its height a low sun keeps (the savanna's stands at the horizon in the late afternoon)
 *   tone     the painted light's two tints (THE GOLDEN HOUR, arcade-scene-engine.js), times the hour's own
 *   clouds   of a clear day (arcade-clouds.js; its weathers have their own): how many, flatness, opacity, kinds, size, height range, the nearest
 *            (m), and how much of the ground their shadows cover (0: none)
 * By day only, as the worlds' air: dawn, dusk and night keep their own colours. The seasons and the other worlds go first: a course in
 * winter dress has winter's sky. The desert has its own (WORLD_AIR.DESERT), so the nature oken is not in the table.
 *
 * Saved with the course as theme_data.nature (arcade-save.js) and read back with it (arcade-load.js). A course planned on the map and saved before
 * the nature was: told by its trees (guess). Any other course has none and looks as it did.
 * ?nature=0 in the address shows every course without it (before and after pictures).
 */
(function (root) {
    'use strict';
    const AIR = {
        // cool, clear air and a low sun; long thin veils of cloud
        norden: {
            air: { haze: [204, 223, 240], hazeAmt: 0.85, zenith: [50, 116, 196], zenithAmt: 0.75, sun: [255, 250, 240], sunAmt: 0.4, amb: [222, 234, 255], ambAmt: 0.4, sunLow: 0.55, fog: 1.25, cLit: [255, 254, 252], cShade: [200, 213, 232] },
            tone: { lit: [1, 1, 0.98], shade: [0.97, 1, 1.05] },
            clouds: { n: 20, flat: 0.2, op: 0.6, kinds: [[3, 3], [5, 1]], size: 1.15, y: [420, 1050], near: 2400, cover: 0.18 }
        },
        // colder and higher still
        fjall: {
            air: { haze: [208, 224, 244], hazeAmt: 0.85, zenith: [40, 100, 186], zenithAmt: 0.8, sun: [250, 250, 250], sunAmt: 0.4, amb: [216, 230, 255], ambAmt: 0.45, sunLow: 0.55, fog: 1.3, cLit: [252, 254, 255], cShade: [196, 210, 232] },
            tone: { lit: [0.99, 1, 1], shade: [0.95, 1, 1.06] },
            clouds: { n: 14, flat: 0.16, op: 0.7, kinds: [[3, 4], [6, 1]], size: 1.2, y: [500, 1150], near: 2400, cover: 0.14 }
        },
        // a mild summer's day: a softer blue, fair-weather cumulus
        lovskog: {
            air: { haze: [226, 236, 238], hazeAmt: 0.7, zenith: [88, 154, 218], zenithAmt: 0.6, sun: [255, 249, 232], sunAmt: 0.3, amb: [248, 250, 246], ambAmt: 0.3, sunLow: 0.8, fog: 1.05, cLit: [255, 254, 250], cShade: [188, 201, 219] },
            tone: { lit: [1.01, 1, 0.97], shade: [1, 1, 1] },
            clouds: { n: 18, flat: 0.4, op: 0.95, kinds: [[0, 3], [1, 3], [6, 3]], size: 1, y: [450, 950], near: 1700, cover: 0.28 }
        },
        // warm white light, a deep blue sky, hardly a cloud
        medelhavet: {
            air: { haze: [216, 232, 242], hazeAmt: 0.75, zenith: [22, 94, 188], zenithAmt: 0.9, sun: [255, 246, 226], sunAmt: 0.5, amb: [255, 246, 232], ambAmt: 0.3, sunLow: 1, fog: 1.1, cLit: [255, 255, 252], cShade: [204, 212, 226] },
            tone: { lit: [1.05, 1.01, 0.94], shade: [1, 1, 1] },
            clouds: { n: 3, flat: 0.3, op: 0.9, kinds: [[6, 3], [0, 1]], size: 0.8, y: [600, 900], near: 1100, cover: 0 }
        },
        // damp, milky air and towering cumulus
        tropikerna: {
            air: { haze: [232, 242, 236], hazeAmt: 0.85, zenith: [66, 158, 214], zenithAmt: 0.65, sun: [255, 250, 230], sunAmt: 0.4, amb: [244, 252, 244], ambAmt: 0.35, sunLow: 1, fog: 0.85, cLit: [255, 254, 248], cShade: [176, 196, 212] },
            tone: { lit: [1.02, 1.02, 0.96], shade: [0.98, 1.03, 1] },
            clouds: { n: 20, flat: 0.46, op: 1, kinds: [[2, 4], [0, 2], [6, 2]], size: 1.25, y: [300, 620], near: 2000, cover: 0.3 }
        },
        // hard white light under a strong blue, a few small puffs
        australien: {
            air: { haze: [240, 230, 210], hazeAmt: 0.75, zenith: [28, 104, 200], zenithAmt: 0.85, sun: [255, 248, 228], sunAmt: 0.5, amb: [255, 244, 226], ambAmt: 0.35, sunLow: 1, fog: 1.1, cLit: [255, 254, 248], cShade: [202, 204, 214] },
            tone: { lit: [1.05, 1, 0.93], shade: [1.02, 1, 0.97] },
            clouds: { n: 7, flat: 0.34, op: 0.95, kinds: [[6, 4], [1, 1]], size: 0.9, y: [600, 1000], near: 1500, cover: 0.1 }
        },
        // golden light, dust at the horizon, few and flat clouds; the late sun stands low over the plain
        savann: {
            air: { haze: [242, 218, 170], hazeAmt: 0.9, zenith: [98, 152, 204], zenithAmt: 0.55, glow: [255, 192, 104], sun: [255, 232, 190], sunAmt: 0.6, amb: [255, 238, 210], ambAmt: 0.4, sunLow: 1, sunEve: 0.25, fog: 0.95, cLit: [255, 250, 238], cShade: [206, 194, 186] },
            tone: { lit: [1.03, 1, 0.93], shade: [1.03, 1, 0.94] },
            clouds: { n: 15, flat: 0.28, op: 0.95, kinds: [[6, 3], [3, 1]], size: 0.9, y: [500, 850], near: 1100, cover: 0.14 }
        },
        // soft, pearly light and low veils
        ostasien: {
            air: { haze: [230, 235, 238], hazeAmt: 0.85, zenith: [112, 162, 212], zenithAmt: 0.65, sun: [255, 248, 240], sunAmt: 0.4, amb: [240, 240, 248], ambAmt: 0.4, sunLow: 0.85, fog: 1, cLit: [255, 252, 250], cShade: [212, 216, 228] },
            tone: { lit: [1.02, 1, 0.98], shade: [1.03, 1.02, 1.02] },
            clouds: { n: 20, flat: 0.2, op: 0.7, kinds: [[3, 2], [5, 1]], size: 1.1, y: [200, 480], near: 1900, cover: 0.2 }
        },
        // the dark, clear sky of the high country, the clouds sharp and white
        klippiga: {
            air: { haze: [206, 224, 242], hazeAmt: 0.8, zenith: [24, 84, 176], zenithAmt: 0.85, sun: [255, 250, 238], sunAmt: 0.4, amb: [232, 240, 255], ambAmt: 0.35, sunLow: 0.9, fog: 1.3, cLit: [255, 255, 255], cShade: [184, 200, 226] },
            tone: { lit: [1.02, 1, 0.97], shade: [0.95, 0.99, 1.05] },
            clouds: { n: 12, flat: 0.42, op: 1, kinds: [[1, 3], [0, 2], [6, 2]], size: 1, y: [520, 1000], near: 1800, cover: 0.2 }
        },
        // washed clean by the sea wind; the long white cloud
        nyazeeland: {
            air: { haze: [212, 232, 238], hazeAmt: 0.8, zenith: [48, 130, 204], zenithAmt: 0.75, sun: [255, 251, 240], sunAmt: 0.35, amb: [232, 244, 250], ambAmt: 0.35, sunLow: 0.8, fog: 1.2, cLit: [255, 255, 255], cShade: [188, 206, 222] },
            tone: { lit: [1, 1.01, 0.97], shade: [0.97, 1.01, 1.03] },
            clouds: { n: 16, flat: 0.3, op: 0.95, kinds: [[3, 4], [0, 1]], size: 1.4, y: [320, 620], near: 2200, cover: 0.26 }
        }
    };
    const NAMES = Object.keys(AIR).concat('oken');

    // trees that only one nature has (nature.js), for the courses saved without their nature's name. The broadleaf's beech grows in New Zealand
    // too, whose own trees then stand among them: asked last. None of them: the north, which has only pine, spruce and birch
    const OWN = {
        medelhavet: ['toon_cypress', 'toon_lavender', 'toon_oleander', 'toon_bougainvillea'],
        oken: ['toon_ocotillo'],
        tropikerna: ['toon_royal_palm', 'toon_moss_oak', 'toon_hibiscus', 'toon_banana'],
        australien: ['toon_eucalyptus'],
        savann: ['toon_acacia'],
        ostasien: ['toon_cedar', 'toon_maple', 'toon_cherry', 'toon_azalea', 'toon_azalea_white'],
        klippiga: ['toon_aspen'],
        fjall: ['toon_heather', 'toon_dwarf_birch'],
        nyazeeland: ['toon_cabbage_tree', 'toon_gorse']
    };
    const LAST = { lovskog: ['toon_beech', 'toon_hawthorn'] };
    // trees: [{ type }, ...] of the saved course. The nature most of them say
    function guess(trees) {
        const count = {};
        (Array.isArray(trees) ? trees : []).forEach(function (t) { const k = t && t.type; if (k) count[k] = (count[k] || 0) + 1; });
        const best = function (table) {
            let name = null, most = 0;
            Object.keys(table).forEach(function (n) { const c = table[n].reduce(function (s, k) { return s + (count[k] || 0); }, 0); if (c > most) { most = c; name = n; } });
            return name;
        };
        return best(OWN) || best(LAST) || 'norden';
    }

    let on = true, cur = null;
    try { on = new URLSearchParams(root.location.search).get('nature') !== '0'; } catch (e) { /* no address (tests) */ }
    function clean(n) { return NAMES.indexOf(n) >= 0 ? n : null; }
    // what the sky is drawn with now: the nature's entry, or null (none, a season or a world with a sky of its own, or turned off)
    function active() {
        if (!on || !cur || !/^(GLOBAL|ALL)$/.test(String(root.ACTIVE_BIOME || 'GLOBAL'))) return null;
        return AIR[cur] || null;
    }
    function set(n) {
        const was = cur;
        cur = clean(n);
        if (cur !== was && typeof root.setTimeOfDay === 'function') root.setTimeOfDay(root.currentTimeOfDay === undefined ? 12 : root.currentTimeOfDay);   // the light, the sky and the clouds again
        return cur;
    }
    function parse(v) { if (typeof v !== 'string') return v; try { return JSON.parse(v); } catch (e) { return null; } }
    // a saved course's nature: its name; planned on the map without one: told by its trees; else none
    function of(course) {
        const td = (course && parse(course.theme_data)) || {};
        return clean(td.nature) || (td.mapSource && td.mapSource.planned ? guess(parse(course.trees)) : null);
    }
    function load(course) { return set(of(course)); }   // (none: what the course before it had is gone)

    root.NatureAir = { AIR: AIR, OWN: OWN, NAMES: NAMES, set: set, get: function () { return cur; }, name: function () { return active() ? cur : ''; }, active: active, of: of, load: load, guess: guess };
    if (typeof module !== 'undefined' && module.exports) module.exports = root.NatureAir;
})(typeof window !== 'undefined' ? window : globalThis);
