    window.CLOUD_BIOMES = {};
    
    // Built-in biome configs (fallback if not in database)
    window.CLOUD_BIOMES['GLOBAL'] = {
        skyColor: '#87ceeb',
        obColor: '#ef4444',
        bunkerColor: '#e0d8a4',
        wasteColor: '#c2af7c',
        teeColor: '#7cb54c',
        greenColor: '#8acf72',
        foregreenColor: '#9acb67',
        fairwayColor: '#79b84f',
        semiColor: '#659a3f',
        roughColor: '#4c7d32',
        fescueColor: '#315b2b',
        linksColor: '#a8984e',         // Fescue (links): dry, airy straw grass, milder than the deep rough
        waterColor: '#38bdf8',
        oceanColor: '#1e3a5f',
        horizonColor: '#cce7ff'
    };
    window.CLOUD_BIOMES['AUTUMN'] = {
        skyColor: '#c4a882',         // Warm hazy sky
        obColor: '#cc3333',
        bunkerColor: '#d4c090',      // Sandy warm
        wasteColor: '#b89860',       // Earthy
        teeColor: '#8a9a4a',         // Olive-green tee
        greenColor: '#7a9945',       // Warm green (still playable!)
        foregreenColor: '#8a8a3a',   // Yellow-green fringe
        fairwayColor: '#9a9040',     // Golden fairway
        semiColor: '#8b7535',        // Amber semi-rough
        roughColor: '#7a6530',       // Warm brown rough
        fescueColor: '#5a4020',      // Dark burnt sienna
        linksColor: '#d8b040',         // Fescue (links): dry, airy straw grass, milder than the deep rough
        waterColor: '#4a8aaa',       // Cooler, moodier water
        oceanColor: '#2a4a5f',
        horizonColor: '#c4a070'      // Warm amber horizon
    };
    window.CLOUD_BIOMES['WINTER'] = {
        skyColor: '#b0c4d4',         // Cold pale sky
        obColor: '#cc4444',
        bunkerColor: '#d0ccc0',      // Pale sand
        wasteColor: '#b0a890',       // Frost-touched
        teeColor: '#6a8855',         // Cold green
        greenColor: '#6a9060',       // Desaturated green
        foregreenColor: '#708855',   // Muted fringe
        fairwayColor: '#688050',     // Dull green fairway
        semiColor: '#5a6a40',        // Faded semi
        roughColor: '#4a5a35',       // Dark cold rough
        fescueColor: '#fafcff',      // Snow-white deep rough (serves as volumetric snow clumps)
        linksColor: '#c8b060',         // Fescue (links): dry, airy straw grass, milder than the deep rough
        waterColor: '#5a9ab8',       // Cold blue
        oceanColor: '#1a3050',
        horizonColor: '#9ab0c0'      // Cold grey-blue horizon
    };
    window.CLOUD_BIOMES['DESERT'] = {
        skyColor: '#d8b98b',         // Warm sun-bleached desert sky
        obColor: '#dc2626',
        bunkerColor: '#efe0ad',  // Pale desert bunker sand (was a bright #fde047)
        wasteColor: '#c2853a',       // Red-ochre desert waste
        teeColor: '#7cc044',  // Irrigated tee turf
        greenColor: '#4fd27a',  // Irrigated green
        foregreenColor: '#58a83a',  // Fringe
        fairwayColor: '#84c447',  // Irrigated fairway (was a neon lime #a3e635)
        semiColor: '#aea852',  // Dry first cut: sun-bleached grass (was a mustard scrub #ca8a04)
        roughColor: '#7d8a3e',  // Dry olive grass rough (was red clay #b45309: the holes had a glowing red rim on the waste)
        fescueColor: '#5e5a2a',      // Deep rough: dark dry scrub grass (was red-brown #78350f, which read as a field of red grass)
        linksColor: '#d8c080',         // Fescue (links): dry, airy straw grass, milder than the deep rough
        waterColor: '#0ea5e9',       // Sparkling blue oasis water
        oceanColor: '#0369a1',
        horizonColor: '#fef3c7'      // Warm golden horizon
    };
    window.CLOUD_BIOMES['DESERT_SUNSET'] = {
        skyColor: '#b45309',         // Warm sunset twilight sky
        obColor: '#dc2626',
        bunkerColor: '#e8cf92',  // Warm sunset sand
        wasteColor: '#8a5a3c',       // Brown desert rock (it had the rough's colour, so the rough played as waste; the rough keeps its colour, recolorTerrain knows the biome by it)
        teeColor: '#6eac38',  // Tee
        greenColor: '#4ac46e',  // Green
        foregreenColor: '#3f8a2a',  // Fringe
        fairwayColor: '#76b23c',  // Fairway
        semiColor: '#a39a48',  // Dry first cut
        roughColor: '#6e8034',  // Dry grass rough (was #9a3412)
        fescueColor: '#5a4e26',      // Deep rough: dark dry scrub (was #451a03)
        linksColor: '#d0a458',         // Fescue (links): dry, airy straw grass, milder than the deep rough
        waterColor: '#0284c7',
        oceanColor: '#0c4a6e',
        horizonColor: '#ea580c'      // Crimson/orange glow
    };
    window.CLOUD_BIOMES['DESERT_COLD'] = {
        skyColor: '#7dd3fc',         // Cold crisp pale sky
        obColor: '#ef4444',
        bunkerColor: '#e2e8f0',      // Pale cold sand
        wasteColor: '#c4bfb0',       // Frost-dusted pale sand (was slate #64748b, which read near black)
        teeColor: '#62a03e',  // Tee
        greenColor: '#3fb35c',  // Green
        foregreenColor: '#47823a',  // Fringe
        fairwayColor: '#6aa042',  // Fairway
        semiColor: '#a09a70',  // Dormant first cut (was slate #475569)
        roughColor: '#7c7a58',  // Dormant grass rough (was slate #334155)
        fescueColor: '#56543e',      // Deep rough: dormant dark scrub (was navy #1e293b)
        linksColor: '#ccb066',         // Fescue (links): dry, airy straw grass, milder than the deep rough
        waterColor: '#38bdf8',
        oceanColor: '#0369a1',
        horizonColor: '#bae6fd'      // Frosty light horizon
    };
    // Aliases for unified seasonal naming
    window.CLOUD_BIOMES['DESERT_AUTUMN'] = Object.assign({}, window.CLOUD_BIOMES['DESERT_SUNSET']);
    window.CLOUD_BIOMES['DESERT_WINTER'] = Object.assign({}, window.CLOUD_BIOMES['DESERT_COLD']);
    window.CLOUD_BIOMES['SNOW'] = window.CLOUD_BIOMES['WINTER'];
    window.CLOUD_BIOMES['MOON'] = {
        skyColor: '#05070e',         // Dark deep space void
        obColor: '#ef4444',
        bunkerColor: '#cbd5e1',      // Pale lunar crater sand / regolith
        wasteColor: '#64748b',       // Lunar basalt rock
        teeColor: '#94a3b8',         // Synthetic lunar tee mat
        greenColor: '#38bdf8',       // Bioluminescent / neon putting turf
        foregreenColor: '#0284c7',   // Fringe
        fairwayColor: '#7c8798',     // Smooth compacted lunar regolith, lighter than the basalt waste (it had the waste colour and played as waste)
        semiColor: '#475569',        // Rough crater ejecta
        roughColor: '#334155',       // Dark basalt floor
        fescueColor: '#3c414d',      // Deep rough: grey lunar regolith under the black sky (was navy #1e293b, which read as night)
        linksColor: '#90826a',         // Fescue (links): dry, airy straw grass, milder than the deep rough
        waterColor: '#b9c6d4',       // water ice in the craters (arcade-water.js MOON ICE): pale grey-blue, matt
        oceanColor: '#7c8a9c',       // a wide ice sheet: a shade darker
        horizonColor: '#0f172a'      // Dark cosmic horizon
    };

    // Does an asset tagged with `biomes` (the admin page's checkboxes: GLOBAL, DESERT, SNOW, AUTUMN, MOON) belong in the active biome?
    // GLOBAL (the default tag) fits everywhere; 'ALL' (no biome picked yet) shows everything.
    // The seasonal desert worlds take desert figures, and their winter and autumn also the winter and autumn ones.
    // One rule for the builder's library, the surroundings' 2D trees (arcade-surround-veg.js) and the backdrop shelf (backdrop.js).
    window.assetFitsBiome = function (biomes, active) {
        const b = (biomes && biomes.length) ? biomes : ['GLOBAL'];
        const a = String(active || 'GLOBAL');
        if (a === 'ALL' || b.indexOf('GLOBAL') >= 0 || b.indexOf('ALL') >= 0 || b.indexOf(a) >= 0) return true;
        // 'SUMMER': the green world only (its biome is GLOBAL), where 'GLOBAL' in the list means every world; the painted mountain ranges
        // are SUMMER, AUTUMN and WINTER, not the desert or the moon
        if (a === 'GLOBAL' && b.indexOf('SUMMER') >= 0) return true;
        if (a.indexOf('DESERT') === 0 && b.indexOf('DESERT') >= 0) return true;
        if ((a === 'WINTER' || a === 'SNOW' || a === 'DESERT_WINTER') && (b.indexOf('SNOW') >= 0 || b.indexOf('WINTER') >= 0)) return true;
        if ((a === 'AUTUMN' || a === 'DESERT_AUTUMN') && b.indexOf('AUTUMN') >= 0) return true;
        return false;
    };

    // A copy of the built-in palettes. A database row (fetchCloudBiomes) replaces a whole palette, and the admin page has not always saved every
    // colour: what a row lacks is filled in from here (see changeBiome), not from the biome that happened to be active before.
    window.BUILTIN_BIOMES = {};
    Object.keys(window.CLOUD_BIOMES).forEach(function (k) { window.BUILTIN_BIOMES[k] = Object.assign({}, window.CLOUD_BIOMES[k]); });
