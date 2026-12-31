/*
 * Ready-made surroundings (window.SurroundPresets): what meets the eye round the plate, as one choice: Forest, Sea, Fjord, Alps, Desert,
 * Links, Open. The new-course page (new_course.html) and the backdrop map (backdrop.js, the Omgivning tab) show the same cards from this list.
 * A surrounding is the ground on the four sides, what grows on them and the mountain ranges behind. A plate only suggests one (PLATE):
 * any surrounding goes with any plate of its world, and changing the plate does not change the surrounding that was picked.
 * No DOM and no scene here (tests/test_surround_presets.js runs it in Node); arcade-load.js and backdrop.js put a plan in place.
 */
(function (root) {
    'use strict';
    const SIDES = ['N', 'E', 'S', 'W'];
    // ground: a palette key per side (N, and rest for the three others); GRASS is the grass of the season (snow in winter).
    // veg: what grows there (arcade-surround-veg.js); AUTO follows the ground. ranges: painted ranges per side, in the order N, E, W, S.
    // own: the builder's own backdrop mountains (Admin: Bakgrundsberg) come before the painted ones.
    // N is the view, S lies behind the first tee (startSide below), so what is worth looking at stands in the north.
    const LIST = [
        { id: 'forest', icon: '🌲', worlds: ['grass'], sv: 'Skog', en: 'Forest', subSv: 'Tät skog runt om', subEn: 'Deep woods all round',
            ground: { N: 'fescueColor', rest: 'fescueColor' }, veg: 'AUTO' },
        { id: 'sea', icon: '🌊', worlds: ['grass', 'desert'], sv: 'Hav', en: 'Sea', subSv: 'Öppet hav, land bakom tee', subEn: 'Open sea, land behind the tee',
            ground: { N: 'oceanColor', rest: 'oceanColor', S: 'GRASS' }, veg: 'AUTO' },
        { id: 'fjord', icon: '🛶', worlds: ['grass'], sv: 'Fjord', en: 'Fjord', subSv: 'Hav mellan branta väggar', subEn: 'Sea between steep walls',
            ground: { N: 'horizonColor', rest: 'oceanColor' }, veg: 'NONE', ranges: { E: 'toon_range_fjord', W: 'toon_range_fjord' } },
        { id: 'alps', icon: '🏔️', worlds: ['grass'], sv: 'Alper', en: 'Alps', subSv: 'Skog och berg på alla sidor', subEn: 'Forest and peaks on every side',
            ground: { N: 'roughColor', rest: 'roughColor' }, veg: 'AUTO', own: true,
            ranges: { N: 'toon_range_alps', E: 'toon_range_skiresort', W: 'toon_range_highland', S: 'toon_range_highland' } },
        { id: 'desert', icon: '🏜️', worlds: ['desert'], sv: 'Öken', en: 'Desert', subSv: 'Kaktusar och platåberg', subEn: 'Cacti and mesas',
            ground: { N: 'horizonColor', rest: 'wasteColor' }, veg: 'AUTO', own: true,
            ranges: { N: 'toon_range_mesa', E: 'toon_range_mesa-b', W: 'toon_range_mesa-b' } },
        { id: 'links', icon: '🌾', worlds: ['grass'], sv: 'Links', en: 'Links', subSv: 'Dyner, strand och fyr i norr', subEn: 'Dunes, a beach and a lighthouse to the north',
            ground: { N: 'oceanColor', rest: 'linksColor' }, veg: 'AUTO', land: 'links' },
        { id: 'moon', icon: '🌙', worlds: ['moon'], sv: 'Kraterkant', en: 'Crater rim', subSv: 'Klippor och block runt om', subEn: 'Crags and boulders all round',
            ground: { N: 'roughColor', rest: 'roughColor' }, veg: 'AUTO' },
        { id: 'open', icon: '🟩', worlds: ['grass', 'desert', 'moon'], sv: 'Öppet', en: 'Open', subSv: 'Fri sikt, inga träd eller berg', subEn: 'Clear views, no trees or peaks',
            ground: { N: 'START', rest: 'START' }, veg: 'NONE' }
    ];
    // the surrounding of each mood on the new-course page
    const MOOD = { forest: 'forest', sea: 'fjord', mountain: 'alps', desert: 'desert', links: 'links', winter: 'forest', moon: 'moon' };
    // the surrounding each plate suggests; a plate not listed takes the first of its world
    const PLATE = {
        grass: { flat: 'forest', hills: 'forest', valley: 'alps', highland: 'alps', esker: 'forest', lake: 'forest', lake_chain: 'forest', island: 'forest', creek: 'forest', coastal: 'sea', dunes: 'links' },
        desert: { flat_sand: 'desert', oasis: 'desert' }, moon: {}
    };

    function get(id) { return LIST.filter(function (p) { return p.id === id; })[0] || null; }
    function worldOf(biome) {
        const b = String(biome || '');
        return b.indexOf('DESERT') === 0 ? 'desert' : (b === 'MOON' ? 'moon' : 'grass');
    }
    function forWorld(world) { return LIST.filter(function (p) { return p.worlds.indexOf(world) >= 0; }); }
    function suggestFor(world, plate) { return (PLATE[world] && PLATE[world][plate]) || forWorld(world)[0].id; }
    function nameOf(id, lang) { const p = get(id); return p ? (lang === 'en' ? p.en : p.sv) : ''; }

    // What surrounding `id` puts on each side here: { sides: { N: palette key, ... }, veg: { N: ..., ... }, ranges: { N: type, ... } }.
    // env.biome: the course's; env.wet(side): the plate runs out into water there (it then goes on as that water whatever the surrounding);
    // env.waterKey: which water; env.registry, env.fits(biomes, biome): the mountain types there are and the rule for which fit the biome
    function plan(id, env) {
        const p = get(id);
        if (!p) return null;
        env = env || {};
        const biome = env.biome || root.ACTIVE_BIOME || 'GLOBAL', winter = biome === 'WINTER' || biome === 'SNOW';
        const wet = env.wet || root.plateEdgeWet || function () { return false; };
        const waterKey = env.waterKey || (root.currentWaterType === 'OCEAN' ? 'oceanColor' : 'waterColor');
        const start = typeof root.plateStartKey === 'function' ? root.plateStartKey(biome) : (worldOf(biome) === 'desert' ? 'wasteColor' : (winter ? 'fescueColor' : 'roughColor'));
        const keyOf = function (k) {
            if (k === 'START') return start;
            if (k === 'GRASS') return start;
            return k === 'roughColor' && winter ? 'fescueColor' : k;   // plain rough is a dark cold green in winter: the snow is the deep rough
        };
        const reg = env.registry || root.ASSET_REGISTRY || {}, fitsFn = env.fits || root.assetFitsBiome;
        const fits = function (t) { const d = reg[t]; return !!d && !!d.backdropRange && (!fitsFn || fitsFn(d.biomes, biome)); };
        const out = { sides: {}, veg: {}, ranges: {} };
        SIDES.forEach(function (s) {
            out.sides[s] = wet(s) ? waterKey : keyOf(p.ground[s] || p.ground.rest);
            out.veg[s] = p.veg;
        });
        const order = ['N', 'E', 'W', 'S'].filter(function (s) { return p.ranges && p.ranges[s]; });
        const list = (p.own ? Object.keys(reg).filter(function (t) { return reg[t].isCloud && fits(t); }) : [])
            .concat(order.map(function (s) { return p.ranges[s]; }).filter(fits));
        if (list.length) order.forEach(function (s, i) { out.ranges[s] = list[i % list.length]; });
        // a land of its own round the plate (arcade-surround-land.js): the recipe, a new one each time the surrounding is picked. The sea
        // only takes one where the plate's own coast runs out over its edge: the shore goes on there
        const land = p.land || (id === 'sea' && SIDES.some(function (s) { return (env.partWet || root.plateEdgePartWet || function () { return false; })(s); }) ? 'coast' : null);
        if (land) out.land = { kind: land, seed: env.seed || (1 + Math.floor(Math.random() * 999999)), v: 1 };
        return out;
    }

    // The side hole 1 starts from (its tee there, playing in over the plate): opposite the best view and not under a mountain itself.
    // view: { N: 0-3, ... }, how much there is to see on each side. Ties go to the south, where the ready-made surroundings are open.
    // null when every side is alike and empty: any side will do.
    function startSide(view) {
        const OPP = { N: 'S', E: 'W', S: 'N', W: 'E' };
        if (!SIDES.some(function (s) { return view[s] > 0; })) return null;
        let best = null, bestV = -Infinity;
        ['S', 'E', 'W', 'N'].forEach(function (s) { const v = (view[OPP[s]] || 0) - (view[s] || 0); if (v > bestV) { bestV = v; best = s; } });
        return best;
    }

    const api = { SIDES: SIDES, LIST: LIST, MOOD: MOOD, PLATE: PLATE, get: get, worldOf: worldOf, forWorld: forWorld, suggestFor: suggestFor, nameOf: nameOf, plan: plan, startSide: startSide };
    root.SurroundPresets = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
