// What grows on a course drawn on real land, and what its ground looks like: one of these natures, by the climate of the place
// (world-server/climate.js) or chosen on the planning page. Read by the builder of the plates (plates.js) and by the page (/lib/nature.js).
//
//   trees      in the woods: [kind, its share], four at most (arcade-surround-veg.js grows the forest outside the plate from the same)
//   thick      how close they stand, of the northern forest's
//   open       on open ground beside the play: what stands there, and how much of it (a share of the cells 6.5 m across)
//   shore      by the water, within 14 m
//   floor      on the woods' floor, where it is seen from the play: what lies or grows by a tree there, and by how many of the trees
//              (ferns, lavender and agaves 2-3 together; a bush or a small tree keeps some metres from the trunk)
//   wild       the kind of ground there is off the play, where the woods have been cleared
//   look       the game's own settings: biome (arcade-biomes.js), grass (grass-character.js), and the rough away from the play: links, as
//              arcade-osm-import.js paintLinksFescue takes it (fescue, or the desert's sand); south: whitewashed houses with tiled roofs
//   house      the clubhouse's walls and roof
(function (root, factory) { const api = factory(); if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.CourseNature = api; })(typeof window !== 'undefined' ? window : typeof self !== 'undefined' ? self : this, function () {
    'use strict';
    const NATURES = {
        norden: {
            trees: [['toon_pine', 1], ['toon_tall_pine', 0.6], ['toon_spruce_b', 1], ['toon_birch', 0.6]], thick: 1, open: null, shore: null, wild: 'GRASS',
            floor: { share: 0.055, kinds: [['toon_fern', 1], ['toon_stump', 0.25], ['toon_log', 0.2]] },
            look: null, house: { wall: '#9a3b2e', roof: '#4a4642' }
        },
        lovskog: {
            trees: [['toon_beech', 1], ['toon_oak', 0.9], ['toon_lush', 0.6], ['toon_birch', 0.35]], thick: 0.9,
            open: { share: 0.018, kinds: [['toon_hawthorn', 1], ['toon_rowan', 0.5], ['toon_bush_low', 0.7], ['toon_bush', 0.5], ['toon_oak', 0.2], ['toon_beech', 0.12]] }, shore: null, wild: 'GRASS',
            floor: { share: 0.07, kinds: [['toon_fern', 1], ['toon_rowan', 0.35], ['toon_hawthorn', 0.3], ['toon_stump', 0.2], ['toon_log', 0.2]] },
            look: { biome: 'GLOBAL', grass: null }, house: { wall: '#c8bca6', roof: '#565b64' }
        },
        medelhavet: {
            trees: [['toon_umbrella', 1], ['toon_oak', 0.8], ['toon_olive', 0.8], ['toon_cypress', 0.35]], thick: 0.75,
            open: { share: 0.035, kinds: [['toon_bush_low', 1], ['toon_bush', 0.7], ['toon_olive', 0.5], ['toon_oak', 0.12], ['toon_umbrella', 0.2], ['toon_cypress', 0.12], ['toon_lavender', 1.2], ['toon_oleander', 0.5], ['toon_bougainvillea', 0.25]] }, shore: null, wild: 'GRASS',
            floor: { share: 0.11, kinds: [['toon_lavender', 1], ['toon_oleander', 0.6], ['toon_bougainvillea', 0.3]] },
            look: { biome: 'GLOBAL', grass: 'parched', south: true, links: { fescue: true, band: 9, share: 0.5 } }, house: { wall: '#f0e6d2', roof: '#b7593a' }
        },
        oken: {
            trees: [['toon_palm', 1], ['toon_palo_verde', 0.6], ['toon_umbrella', 0.4]], thick: 0.5,
            open: { share: 0.03, kinds: [['toon_bush_low', 0.7], ['toon_agave', 0.8], ['toon_ocotillo', 0.35], ['toon_yucca', 0.25], ['toon_palo_verde', 0.25], ['toon_umbrella', 0.12], ['toon_palm', 0.12]] },   // (its cacti and stones the game puts on the sand itself: arcade-waste-decor.js)
            shore: { share: 0.22, kinds: [['toon_palm', 1]] }, wild: 'SAND',
            floor: { share: 0.2, kinds: [['toon_agave', 1], ['toon_ocotillo', 0.6], ['toon_yucca', 0.35]] },
            look: { biome: 'DESERT', grass: null, south: true, links: { fescue: true, band: 11, share: 1, sand: true } }, house: { wall: '#e6d3ae', roof: '#c9b08a' }
        },
        tropikerna: {
            trees: [['toon_palm', 1], ['toon_royal_palm', 0.7], ['toon_moss_oak', 0.45], ['toon_fan_palm', 0.5]], thick: 0.65,
            open: { share: 0.03, kinds: [['toon_hibiscus', 1], ['toon_bush_low', 0.6], ['toon_banana', 0.35], ['toon_fan_palm', 0.25], ['toon_royal_palm', 0.25], ['toon_palm', 0.2]] },
            shore: { share: 0.16, kinds: [['toon_palm', 1], ['toon_banana', 0.3], ['toon_fan_palm', 0.3]] }, wild: 'GRASS',
            floor: { share: 0.14, kinds: [['toon_fern', 1], ['toon_banana', 0.7], ['toon_hibiscus', 0.7]] },
            look: { biome: 'GLOBAL', grass: null, south: true }, house: { wall: '#f6e7c8', roof: '#4f8a86' }
        }
    };
    const NAMES = Object.keys(NATURES);
    // the nature of a climate (Koeppen-Geiger): deserts; dry summers and the steppe beside them; the tropics, and the warm wet coasts next to
    // them (Florida, Hong Kong); mild rain all year and warm summers (the British Isles, the Low Countries, the eastern States): broadleaf
    // woods, up to the latitude where the birch takes over; the rest grows the north's woods
    function of(climate, lat, lon) {
        const c = String(climate || '');
        if (/^BW/.test(c) || c === 'BSh' && lat > 0 && lon > -118 && lon < -98) return 'oken';   // (Arizona and northern Mexico: the cactus desert reaches up into the hot steppe)
        if (/^(Cs|Dsa)/.test(c) || /^BS/.test(c) && Math.abs(lat || 0) < 44) return 'medelhavet';
        const from = Math.abs(lat || 0);
        if (/^A/.test(c) || /^C[fw]a/.test(c) && from < 30.5) return 'tropikerna';
        if (/^C[fw]/.test(c) && from < 59 || /^D[fw]a/.test(c) || /^Dfb/.test(c) && from < 50) return 'lovskog';
        return 'norden';
    }
    const get = function (name) { return NATURES[name] || NATURES.norden; };
    return { NATURES: NATURES, NAMES: NAMES, of: of, get: get };
});
