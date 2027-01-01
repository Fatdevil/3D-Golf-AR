// What grows on a course drawn on real land, and what its ground looks like: one of these natures, by the climate of the place
// (world-server/climate.js) or chosen on the planning page. Read by the builder of the plates (plates.js) and by the page (/lib/nature.js).
//
//   trees      in the woods: [kind, its share], four at most (arcade-surround-veg.js grows the forest outside the plate from the same)
//   thick      how close they stand, of the northern forest's
//   open       on open ground beside the play: what stands there, and how much of it (a share of the cells 6.5 m across)
//   shore      by the water, within 14 m
//   floor      on the woods' floor, where it is seen from the play: what lies or grows by a tree there, and by how many of the trees
//   wild       the kind of ground there is off the play, where the woods have been cleared
//   look       the game's own settings: biome (arcade-biomes.js), grass (grass-character.js), and the rough away from the play: links, as
//              arcade-osm-import.js paintLinksFescue takes it (fescue, or the desert's sand)
//   house      the clubhouse's walls and roof
(function (root, factory) { const api = factory(); if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.CourseNature = api; })(typeof window !== 'undefined' ? window : typeof self !== 'undefined' ? self : this, function () {
    'use strict';
    const NATURES = {
        norden: {
            trees: [['toon_pine', 1], ['toon_tall_pine', 0.6], ['toon_spruce_b', 1], ['toon_birch', 0.6]], thick: 1, open: null, shore: null, wild: 'GRASS',
            floor: { share: 0.055, kinds: [['toon_fern', 1], ['toon_stump', 0.25], ['toon_log', 0.2]] },
            look: null, house: { wall: '#9a3b2e', roof: '#4a4642' }
        },
        medelhavet: {
            trees: [['toon_umbrella', 1], ['toon_oak', 0.8], ['toon_olive', 0.8], ['toon_cypress', 0.35]], thick: 0.75,
            open: { share: 0.035, kinds: [['toon_bush_low', 1], ['toon_bush', 0.7], ['toon_olive', 0.5], ['toon_oak', 0.12], ['toon_umbrella', 0.2], ['toon_cypress', 0.12]] }, shore: null, wild: 'GRASS',
            look: { biome: 'GLOBAL', grass: 'parched', links: { fescue: true, band: 9, share: 0.5 } }, house: { wall: '#f0e6d2', roof: '#b7593a' }
        },
        oken: {
            trees: [['toon_palm', 1], ['toon_umbrella', 0.5]], thick: 0.5,
            open: { share: 0.03, kinds: [['toon_bush_low', 1], ['toon_umbrella', 0.24], ['toon_palm', 0.16]] },   // (its cacti and stones the game puts on the sand itself: arcade-waste-decor.js)
            shore: { share: 0.22, kinds: [['toon_palm', 1]] }, wild: 'SAND',
            look: { biome: 'DESERT', grass: null, links: { fescue: true, band: 11, share: 1, sand: true } }, house: { wall: '#e6d3ae', roof: '#c9b08a' }
        }
    };
    const NAMES = Object.keys(NATURES);
    // the nature of a climate (Koeppen-Geiger): deserts; dry summers and the steppe beside them; the rest grows the north's woods until
    // it has a nature of its own
    function of(climate, lat, lon) {
        const c = String(climate || '');
        if (/^BW/.test(c) || c === 'BSh' && lat > 0 && lon > -118 && lon < -98) return 'oken';   // (Arizona and northern Mexico: the cactus desert reaches up into the hot steppe)
        if (/^(Cs|Dsa)/.test(c) || /^BS/.test(c) && Math.abs(lat || 0) < 44) return 'medelhavet';
        return 'norden';
    }
    const get = function (name) { return NATURES[name] || NATURES.norden; };
    return { NATURES: NATURES, NAMES: NAMES, of: of, get: get };
});
