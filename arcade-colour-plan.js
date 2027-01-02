/* THE COLOUR PLAN of the painted world (2026-12).
 *
 * One plan for how light, how strong and what hue each surface and each crown is, so that the course reads as one painting:
 *   - the grass in even steps of lightness: green, fairway, semi-rough, rough, deep rough
 *   - every crown within one common range, and the bark a grey brown
 *   - each season a whole: the crowns in the same register as the ground
 *   - the shade warm on sand and blue on snow
 *
 * ONLY THE LOOK. The palette in arcade-biomes.js is the key that says which surface the ball lies on (arcade-surface.js), and the painted
 * map holds those very colours. So the palette and the map stay as they are, and the shaders show `look` in place of the palette's colour.
 * A course with a colour of its own (not in the table) keeps it.
 * ?plan=0 in the address shows the world without the plan (before and after pictures). The realistic style
 * takes only the crowns' colours by season (CANOPY) from it.
 */
(function (root) {
    'use strict';
    // palette colour -> the colour shown, per surface
    const LOOK = {
        bunkerColor: { '#e2e8f0': '#d8d8d0' },
        greenColor: { '#7a9945': '#869f4e', '#4fd27a': '#79bd68', '#4ac46e': '#76b466', '#3fb35c': '#76a96a' },
        foregreenColor: { '#58a83a': '#7fae57', '#3f8a2a': '#789e52', '#47823a': '#728f59' },
        fairwayColor: { '#9a9040': '#9c9848', '#688050': '#728a60', '#84c447': '#86b257', '#76b23c': '#80a452', '#6aa042': '#76965e' },
        semiColor: { '#659a3f': '#639844', '#8b7535': '#8f853f', '#5a6a40': '#75836a', '#aea852': '#929f58', '#a39a48': '#8c9350', '#a09a70': '#7e8960' },
        roughColor: { '#4c7d32': '#44713a', '#7a6530': '#7a723a', '#4a5a35': '#66765c', '#7d8a3e': '#7c8246', '#6e8034': '#777a44', '#7c7a58': '#747a5a' },
        fescueColor: { '#315b2b': '#33582d', '#5a4020': '#5d5228', '#fafcff': '#eff5ff', '#5e5a2a': '#6c6d3c', '#5a4e26': '#696439', '#56543e': '#62664c' },
        wasteColor: { '#c2853a': '#c39c78' },   // the desert's open sand: pale, as the haze it runs out into (it was the strongest orange on the course)
        linksColor: { '#c8b060': '#b7ad96' }   // winter: bleached straw, not gold beside the snow
    };
    // the straw of the fescue (terrain-shells.js FESCUE_LINKS): paler and greyer than it was, which was the strongest colour on the course
    const STRAW = {
        GLOBAL: '#d2c17a', AUTUMN: '#c2a468', DESERT: '#d2c296', DESERT_SUNSET: '#cbb07c', DESERT_AUTUMN: '#cbb07c'
    };
    // the crowns' tints per world, in place of arcade-biome-tints.js's (same number of colours or not: each tree picks by its place)
    const CANOPY = {
        AUTUMN: ['#b5553a', '#bf7238', '#c98f42', '#c9a94e', '#9c8a44', '#a9583f'],
        WINTER: ['#a9b8b4', '#9cada8', '#b9c5c2'],
        SNOW: ['#bccac9', '#aebebc', '#c9d4d4'],
        DESERT: ['#879357', '#95985c', '#7a8750'],
        DESERT_AUTUMN: ['#b06c40', '#a87a44', '#985c3e'],
        DESERT_SUNSET: ['#8f8c4e', '#9a8a4c', '#838248'],
        DESERT_WINTER: ['#8a9382', '#989f8e', '#7d8778'],
        DESERT_COLD: ['#8a9382', '#989f8e', '#7d8778']
    };
    // the painted trees' own colours brought into one range: the green each model's middle tone goes to, as (r, g, b)
    // over the lightness it had (so its own lights and darks stay). The middle tones land on lightness 38-45 and hue 128-138, the conifers
    // a little darker and cooler. Measured on the models side by side at noon. A model that is not here keeps its own green.
    const CROWN = {
        toon_oak: [0.75, 1.17, 0.51],
        toon_leaf: [1.00, 1.62, 0.86],
        toon_leaf_dense: [0.78, 1.25, 0.61],
        toon_lush: [0.92, 1.47, 0.67],
        toon_poplar: [1.04, 1.73, 0.90],
        toon_birch: [1.27, 1.76, 0.83],
        toon_willow: [1.34, 1.89, 0.86],
        toon_young: [0.96, 1.47, 0.69],
        toon_umbrella: [0.80, 1.23, 0.58],
        toon_pine: [0.89, 1.50, 0.90],
        toon_wind_pine: [0.89, 1.50, 0.90],
        toon_tall_pine: [1.08, 1.83, 1.12],
        toon_spruce: [0.72, 1.22, 0.73],
        toon_cypress: [1.45, 2.45, 1.38],
        toon_bush: [1.02, 1.66, 0.86],
        toon_bush_low: [0.83, 1.36, 0.70],
        toon_lush_b: [0.92, 1.47, 0.67],
        toon_lush_c: [0.92, 1.47, 0.67],
        toon_spruce_b: [0.72, 1.22, 0.73],
        toon_spruce_c: [0.72, 1.22, 0.73],
        toon_larch: [0.64, 0.97, 0.42],   // (painted light: brought down, a softer and yellower green than the spruce)
        toon_aspen: [0.80, 1.24, 0.50]
    };
    const CROWN_FLAT = 0.82;   // the spread of light and dark in a crown, 1 as painted

    let on = true;
    try { on = new URLSearchParams(root.location.search).get('plan') !== '0'; } catch (e) { /* no address (tests) */ }
    function active() { return on && !(root.toonWorldUniform && root.toonWorldUniform.value < 0.5); }
    function look(key, hex) {
        const t = LOOK[key];
        return (active() && t && hex && t[String(hex).toLowerCase()]) || hex;
    }
    function rgb(hex) { const n = parseInt(String(hex).slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
    // the factor that takes the palette's colour to the look, for a shader that has the map's colour in hand (stripes and drift stay)
    function factor(key, hex) {
        const a = rgb(hex), b = rgb(look(key, hex));
        return a.map(function (v, i) { return b[i] / Math.max(1, v); });
    }
    // the palette as it is shown: the same config with the looks in it (for what is only drawn: the surroundings, the horizon)
    function shown(cfg) {
        if (!cfg || !active()) return cfg;
        const o = Object.assign({}, cfg);
        Object.keys(LOOK).forEach(function (k) { if (o[k]) o[k] = look(k, o[k]); });
        return o;
    }
    function straw(biome, hex) { return (active() && STRAW[biome]) || hex; }
    function tint(biome, t) { return on && CANOPY[biome] ? Object.assign({}, t, { canopy: CANOPY[biome] }) : t; }
    function crown(type) { return on ? CROWN[type] ? CROWN[type].concat(CROWN_FLAT) : [0, 0, 0, CROWN_FLAT] : [0, 0, 0, 0]; }

    // in the props' shaders (after `texC`, isGreenish and isBrown are known): the crown's own greens into the common range, the bark grey brown
    const CROWN_GLSL = `
    if (uPropToon > 0.5 && uToonWorld > 0.5 && uPlanCrown.w > 0.0) {
        if (isGreenish) {
            float pg = dot(uPlanCrown.rgb, vec3(0.299, 0.587, 0.114));
            if (pg > 0.0) {   // three parts the plan's green, one part the card's own, so neighbouring cards still differ
                texC = mix(texC * pg, dot(texC, vec3(0.299, 0.587, 0.114)) * uPlanCrown.rgb, 0.75);
                texC *= pow(max(dot(texC, vec3(0.299, 0.587, 0.114)), 0.02) / 0.36, uPlanCrown.w - 1.0);   // dark cards up, light ones down
            }
        } else if (isBrown && texC.g > texC.r * 0.42) {   // (a red leaf is not bark)
            float pb = dot(texC, vec3(0.299, 0.587, 0.114));
            texC = mix(pb * vec3(1.13, 0.98, 0.80), texC, 0.25);
        }
        diffuseColor.rgb = texC;
    }
`;
    root.ColourPlan = { LOOK: LOOK, CANOPY: CANOPY, CROWN: CROWN, STRAW: STRAW, on: function () { return on; }, active: active, look: look, factor: factor, shown: shown, straw: straw, tint: tint, crown: crown, CROWN_GLSL: CROWN_GLSL };
    if (typeof module !== 'undefined' && module.exports) module.exports = root.ColourPlan;
})(typeof window !== 'undefined' ? window : globalThis);
