// What grows on a course drawn on real land, and what its ground looks like: one of these natures, by the ecoregion and the climate of the
// place (world-server/nature-of.js) or chosen on the planning page. Read by the builder of the plates (plates.js) and by the page (/lib/nature.js).
// A new one: an entry here, its name in course-plan-text.js (cp_n_...), and the ecoregions that get it in world-server/nature-rules.js.
// The first five are as they were when the first courses were built with them: change them and those courses look another way when built again.
//
//   trees      in the woods: [kind, its share, where], six at most (a model and its pictures each; arcade-surround-veg.js grows the forest
//              outside the plate from the four there are most of). where, when it is not the same everywhere: s: its size, of the usual;
//              and how many times its share it has wet: by water and in hollows, high: on the ridges, edge: in the first rows by the play
//   thick      how close they stand, of the northern forest's
//   open       on open ground beside the play: what stands there (s: as above), and how much of it (a share of the cells 6.5 m across)
//   shore      by the water, within 14 m
//   floor      on the woods' floor, where it is seen from the play: what lies or grows by a tree there, and by how many of the trees
//              (ferns, lavender and agaves 2-3 together; a bush or a small tree keeps some metres from the trunk)
//   wild       the kind of ground there is off the play, where the woods have been cleared
//   round      the forest outside the plate (arcade-surround-veg.js grow): density, of the usual; back: the tree of its last, high row
//   look       the game's own settings: biome (arcade-biomes.js), grass (grass-character.js), and the rough away from the play: links, as
//              arcade-osm-import.js paintLinksFescue takes it (fescue, or the desert's sand); south: whitewashed houses with tiled roofs
//   house      the clubhouse's walls and roof
//   golf       how its holes are built (route-core.js drawn), for a plan with a seed: forms: the greens' (green-forms.js) and their shares, two or
//              three; r: a middling green, as the radius of a round one; half: half the fairway's width; sand: how many bunkers by a green and how
//              near it, when not as elsewhere; mow: the mowing the builder has for its greens and fairways
(function (root, factory) { const api = factory(); if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.CourseNature = api; })(typeof window !== 'undefined' ? window : typeof self !== 'undefined' ? self : this, function () {
    'use strict';
    const NATURES = {
        norden: {
            trees: [['toon_pine', 1], ['toon_tall_pine', 0.6], ['toon_spruce_b', 1], ['toon_birch', 0.6]], thick: 1, open: null, shore: null, wild: 'GRASS',
            floor: { share: 0.055, kinds: [['toon_fern', 1], ['toon_stump', 0.25], ['toon_log', 0.2]] },
            look: null, house: { wall: '#9a3b2e', roof: '#4a4642' },
            golf: { forms: [['ROUND', 1.2], ['KIDNEY', 1]], r: 13.4, half: 15.5, mow: { green: 'SOLID', fairway: 'STRIPES' } }
        },
        lovskog: {
            trees: [['toon_beech', 1], ['toon_oak', 0.9], ['toon_lush', 0.6], ['toon_birch', 0.35]], thick: 0.9,
            open: { share: 0.018, kinds: [['toon_hawthorn', 1], ['toon_rowan', 0.5], ['toon_bush_low', 0.7], ['toon_bush', 0.5], ['toon_oak', 0.2], ['toon_beech', 0.12]] }, shore: null, wild: 'GRASS',
            floor: { share: 0.07, kinds: [['toon_fern', 1], ['toon_rowan', 0.35], ['toon_hawthorn', 0.3], ['toon_stump', 0.2], ['toon_log', 0.2]] },
            look: { biome: 'GLOBAL', grass: null }, house: { wall: '#c8bca6', roof: '#565b64' },
            golf: { forms: [['KIDNEY', 1.2], ['ROUND', 1], ['WIDE', 0.8]], r: 13.9, half: 15.5, mow: { green: 'STRIPES', fairway: 'STRIPES' } }
        },
        medelhavet: {
            trees: [['toon_umbrella', 1], ['toon_oak', 0.8], ['toon_olive', 0.8], ['toon_cypress', 0.35]], thick: 0.75,
            open: { share: 0.035, kinds: [['toon_bush_low', 1], ['toon_bush', 0.7], ['toon_olive', 0.5], ['toon_oak', 0.12], ['toon_umbrella', 0.2], ['toon_cypress', 0.12], ['toon_lavender', 1.2], ['toon_oleander', 0.5], ['toon_bougainvillea', 0.25]] }, shore: null, wild: 'GRASS',
            floor: { share: 0.11, kinds: [['toon_lavender', 1], ['toon_oleander', 0.6], ['toon_bougainvillea', 0.3]] },
            look: { biome: 'GLOBAL', grass: 'parched', south: true, links: { fescue: true, band: 9, share: 0.5 } }, house: { wall: '#f0e6d2', roof: '#b7593a' },
            golf: { forms: [['WIDE', 1.6], ['KIDNEY', 0.8], ['ROUND', 0.6]], r: 13.9, half: 15.5, mow: { green: 'DIAMOND', fairway: 'DIAMOND' } }
        },
        oken: {
            trees: [['toon_palm', 1], ['toon_palo_verde', 0.6], ['toon_umbrella', 0.4]], thick: 0.5,
            open: { share: 0.03, kinds: [['toon_bush_low', 0.7], ['toon_agave', 0.8], ['toon_ocotillo', 0.35], ['toon_yucca', 0.25], ['toon_palo_verde', 0.25], ['toon_umbrella', 0.12], ['toon_palm', 0.12]] },   // (its cacti and stones the game puts on the sand itself: arcade-waste-decor.js)
            shore: { share: 0.22, kinds: [['toon_palm', 1]] }, wild: 'SAND',
            floor: { share: 0.2, kinds: [['toon_agave', 1], ['toon_ocotillo', 0.6], ['toon_yucca', 0.35]] },
            look: { biome: 'DESERT', grass: null, south: true, links: { fescue: true, band: 11, share: 1, sand: true } }, house: { wall: '#e6d3ae', roof: '#c9b08a' },
            golf: { forms: [['HOURGLASS', 1.2], ['KIDNEY', 1.2], ['ROUND', 0.5]], r: 14.2, half: 15.5, mow: { green: 'CHECKERBOARD', fairway: 'CHECKERBOARD' } }
        },
        tropikerna: {
            trees: [['toon_palm', 1], ['toon_royal_palm', 0.7], ['toon_moss_oak', 0.45], ['toon_fan_palm', 0.5]], thick: 0.65,
            open: { share: 0.03, kinds: [['toon_hibiscus', 1], ['toon_bush_low', 0.6], ['toon_banana', 0.35], ['toon_fan_palm', 0.25], ['toon_royal_palm', 0.25], ['toon_palm', 0.2]] },
            shore: { share: 0.16, kinds: [['toon_palm', 1], ['toon_banana', 0.3], ['toon_fan_palm', 0.3]] }, wild: 'GRASS',
            floor: { share: 0.14, kinds: [['toon_fern', 1], ['toon_banana', 0.7], ['toon_hibiscus', 0.7]] },
            look: { biome: 'GLOBAL', grass: null, south: true }, house: { wall: '#f6e7c8', roof: '#4f8a86' },
            golf: { forms: [['ROUND', 1], ['WIDE', 1], ['KIDNEY', 0.7]], r: 15, half: 18, mow: { green: 'STRIPES', fairway: 'STRIPES' } }
        },
        // gum trees of two kinds (the smaller is the olive's grey crown on a big tree), wattle in flower, tree ferns in the gullies, grass trees; straw-coloured ground
        australien: {
            trees: [['toon_eucalyptus', 1], ['toon_olive', 0.35, { s: 1.6, high: 1.5 }], ['toon_palo_verde', 0.25, { edge: 2, s: 0.9 }], ['toon_tree_fern', 0.12, { wet: 4, high: 0.2 }], ['toon_snag', 0.04]], thick: 0.55, round: { density: 0.6 },
            open: { share: 0.03, kinds: [['toon_bush_low', 1], ['toon_grass', 1.3], ['toon_eucalyptus', 0.3], ['toon_palo_verde', 0.25, { s: 0.85 }], ['toon_yucca', 0.2, { s: 0.7 }], ['toon_bush', 0.4]] },
            shore: { share: 0.1, kinds: [['toon_grass', 1], ['toon_eucalyptus', 0.35], ['toon_tree_fern', 0.3], ['toon_bush_low', 0.6]] }, wild: 'GRASS',
            floor: { share: 0.12, kinds: [['toon_grass', 1], ['toon_fern', 0.6], ['toon_yucca', 0.25, { s: 0.6 }], ['toon_log', 0.3], ['toon_bush_low', 0.5]] },
            look: { biome: 'GLOBAL', grass: 'parched', links: { fescue: true, band: 9, share: 0.5 } }, house: { wall: '#e6dabd', roof: '#8d4a38' },
            golf: { forms: [['WIDE', 1.4], ['ROUND', 0.8], ['NARROW', 0.6]], r: 14.5, half: 18, sand: { n: [3, 4], gap: 1.3 }, mow: { green: 'SOLID', fairway: 'SOLID' } }
        },
        // flat crowns wide apart in long golden grass
        savann: {
            trees: [['toon_acacia', 1, { high: 1.2 }], ['toon_oak', 0.3, { s: 0.8, wet: 2 }], ['toon_palo_verde', 0.3, { wet: 2.5, s: 1.1 }], ['toon_umbrella', 0.2], ['toon_snag', 0.05]], thick: 0.3, round: { density: 0.35, back: 'toon_acacia' },
            open: { share: 0.055, kinds: [['toon_grass', 1.6], ['toon_bush_low', 1], ['toon_acacia', 0.9], ['toon_bush', 0.35], ['toon_palo_verde', 0.12], ['toon_snag', 0.05], ['toon_agave', 0.15]] },
            shore: { share: 0.12, kinds: [['toon_palo_verde', 1, { s: 1.15 }], ['toon_fan_palm', 0.5], ['toon_grass', 1.2]] }, wild: 'GRASS',
            floor: { share: 0.3, kinds: [['toon_grass', 1], ['toon_bush_low', 0.5], ['toon_log', 0.12]] },
            look: { biome: 'GLOBAL', grass: 'parched', links: { fescue: true, band: 9, share: 0.9 } }, house: { wall: '#d8bd93', roof: '#9c8352' },
            golf: { forms: [['ROUND', 1.6], ['KIDNEY', 0.6]], r: 12.2, half: 17.5, mow: { green: 'SOLID', fairway: 'SOLID' } }
        },
        // cedars on the ridges, maples and cherries along the play, bent pines by the water, azaleas under them
        ostasien: {
            trees: [['toon_lush', 0.8], ['toon_cedar', 0.9, { high: 2, edge: 0.6, wet: 0.5 }], ['toon_pine', 0.6, { high: 1.6 }], ['toon_maple', 0.28, { edge: 1.6 }], ['toon_wind_pine', 0.25, { wet: 2.5 }], ['toon_cherry', 0.14, { edge: 1.6, wet: 1.5 }]], thick: 0.86,
            open: { share: 0.02, kinds: [['toon_bush_low', 1], ['toon_azalea', 0.5], ['toon_azalea_white', 0.3], ['toon_grass', 0.5], ['toon_cherry', 0.18], ['toon_wind_pine', 0.2], ['toon_maple', 0.12]] },
            shore: { share: 0.07, kinds: [['toon_willow', 0.5], ['toon_wind_pine', 0.5], ['toon_azalea', 0.6], ['toon_grass', 0.6]] }, wild: 'GRASS',
            floor: { share: 0.12, kinds: [['toon_fern', 1], ['toon_azalea', 0.5], ['toon_azalea_white', 0.35], ['toon_bush_low', 0.4]] },
            look: { biome: 'GLOBAL', grass: 'natural' }, house: { wall: '#efe8da', roof: '#3d444e' },
            golf: { forms: [['KIDNEY', 1.2], ['ROUND', 1], ['HOURGLASS', 0.6]], r: 12.6, half: 13.5, mow: { green: 'STRIPES', fairway: 'STRIPES' } }
        },
        // tall pines and firs, aspen in the hollows and along the play, larch on the ridges, dry open slopes
        klippiga: {
            trees: [['toon_tall_pine', 1, { high: 1.6 }], ['toon_spruce', 0.9, { wet: 1.4 }], ['toon_aspen', 0.7, { wet: 2.2, edge: 1.6, high: 0.4 }], ['toon_spruce_b', 0.45], ['toon_larch', 0.2, { high: 2.5 }], ['toon_snag', 0.03]], thick: 0.85,
            open: { share: 0.022, kinds: [['toon_bush_low', 1.2], ['toon_grass', 1], ['toon_tall_pine', 0.22], ['toon_aspen', 0.25], ['toon_spruce', 0.12]] },
            shore: { share: 0.08, kinds: [['toon_aspen', 0.7], ['toon_bush', 1], ['toon_grass', 0.7]] }, wild: 'GRASS',
            floor: { share: 0.08, kinds: [['toon_log', 0.5], ['toon_stump', 0.4], ['toon_bush_low', 0.8], ['toon_grass', 0.7], ['toon_fern', 0.3]] },
            look: { biome: 'GLOBAL', grass: 'dry', links: { fescue: true, band: 9, share: 0.45 } }, house: { wall: '#7d5535', roof: '#41493f' },
            golf: { forms: [['KIDNEY', 1], ['NARROW', 1], ['ROUND', 0.7]], r: 14.3, half: 16, mow: { green: 'SOLID', fairway: 'CHECKERBOARD' } }
        },
        // at the trees' last stand: low birches, bent pines and a few larches; dwarf birch and heather
        fjall: {
            trees: [['toon_birch', 1, { s: 0.55, wet: 1.5 }], ['toon_wind_pine', 0.35, { s: 0.7, high: 1.5 }], ['toon_larch', 0.22, { s: 0.6 }], ['toon_rowan', 0.15, { s: 0.6, edge: 1.5 }], ['toon_spruce_b', 0.12, { s: 0.6, high: 0.4 }]], thick: 0.45, round: { density: 0.5, back: 'toon_wind_pine' },
            open: { share: 0.06, kinds: [['toon_heather', 2], ['toon_dwarf_birch', 1.6], ['toon_grass', 0.5, { s: 0.75 }], ['toon_birch', 0.22, { s: 0.5 }], ['toon_wind_pine', 0.06, { s: 0.6 }]] },
            shore: { share: 0.06, kinds: [['toon_dwarf_birch', 1], ['toon_grass', 0.7], ['toon_birch', 0.3, { s: 0.5 }]] }, wild: 'GRASS',
            floor: { share: 0.4, kinds: [['toon_heather', 1.4], ['toon_dwarf_birch', 0.9], ['toon_fern', 0.3]] },
            look: { biome: 'GLOBAL', grass: 'dry', links: { fescue: true, band: 8, share: 0.55 } }, house: { wall: '#8b3a2d', roof: '#3b3f43' },
            golf: { forms: [['ROUND', 1.2], ['NARROW', 1]], r: 12.2, half: 13.5, mow: { green: 'SOLID', fairway: 'SOLID' } }
        },
        // dark beech with tree ferns in its hollows and ferns under it, pines and poplars planted beside it, cabbage trees and tussock in the open
        nyazeeland: {
            trees: [['toon_beech', 1], ['toon_leaf_dense', 0.6, { wet: 1.5 }], ['toon_tree_fern', 0.85, { wet: 1.8, edge: 1.8, high: 0.6 }], ['toon_pine', 0.2, { high: 2 }], ['toon_cabbage_tree', 0.4, { edge: 2.2, wet: 1.6 }], ['toon_poplar', 0.1, { edge: 1.5, high: 0.3 }]], thick: 0.84,
            open: { share: 0.028, kinds: [['toon_grass', 1.8], ['toon_bush_low', 0.7], ['toon_gorse', 0.35], ['toon_cabbage_tree', 0.4], ['toon_tree_fern', 0.15], ['toon_beech', 0.1], ['toon_poplar', 0.06]] },
            shore: { share: 0.12, kinds: [['toon_grass', 1.4], ['toon_cabbage_tree', 0.5], ['toon_tree_fern', 0.3], ['toon_willow', 0.2]] }, wild: 'GRASS',
            floor: { share: 0.2, kinds: [['toon_fern', 1.6], ['toon_tree_fern', 0.3, { s: 0.6 }], ['toon_bush_low', 0.3], ['toon_grass', 0.3], ['toon_log', 0.12]] },
            look: { biome: 'GLOBAL', grass: 'natural', links: { fescue: true, band: 10, share: 0.35 } }, house: { wall: '#e6e1d3', roof: '#62413a' },
            golf: { forms: [['NARROW', 1], ['WIDE', 1], ['KIDNEY', 0.7]], r: 13.5, half: 16.5, mow: { green: 'STRIPES', fairway: 'SOLID' } }
        }
    };
    const NAMES = Object.keys(NATURES);
    // the nature of a climate (Koeppen-Geiger), where the ecoregion says nothing: above and beyond the trees; deserts; dry summers and the steppe beside them; the tropics, and the warm wet coasts next to
    // them (Florida, Hong Kong); mild rain all year and warm summers (the British Isles, the Low Countries, the eastern States): broadleaf
    // woods, up to the latitude where the birch takes over; the rest grows the north's woods
    function of(climate, lat, lon) {
        const c = String(climate || '');
        if (/^BW/.test(c) || c === 'BSh' && lat > 0 && lon > -118 && lon < -98) return 'oken';   // (Arizona and northern Mexico: the cactus desert reaches up into the hot steppe)
        if (/^(Cs|Dsa)/.test(c) || /^BS/.test(c) && Math.abs(lat || 0) < 44) return 'medelhavet';
        if (/^E/.test(c)) return 'fjall';
        const from = Math.abs(lat || 0);
        if (/^A/.test(c) || /^C[fw]a/.test(c) && from < 30.5) return 'tropikerna';
        if (/^C[fw]/.test(c) && from < 59 || /^D[fw]a/.test(c) || /^Dfb/.test(c) && from < 50) return 'lovskog';
        // out at sea, farther from land than the climate is known (small atolls): by how far north or south it is
        if (!c && lat != null) return from < 27 ? 'tropikerna' : from < 40 ? 'medelhavet' : from < 55 ? 'lovskog' : 'norden';
        return 'norden';
    }
    const get = function (name) { return NATURES[name] || NATURES.norden; };
    return { NATURES: NATURES, NAMES: NAMES, of: of, get: get };
});
