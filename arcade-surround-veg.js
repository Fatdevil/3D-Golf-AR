/**
 * Vegetation in the surroundings (window.SurroundVeg): 2D trees in a belt outside the 600 x 600 m plate, per side (N, E, S, W).
 * Each side has a ground colour already (the horizon panel: deep rough, rough, waste / sand, ocean, lake, mountain horizon, sky, none).
 * Each side now also has a vegetation:
 *   AUTO    after the ground: deep rough / rough a forest (a desert biome: sparse desert plants), waste / sand palms, the mountain horizon a
 *           sparse forest, water and sky nothing; in a desert biome every land side grows desert plants
 *   NONE, FOREST, PALMS, DESERT (cacti and shrubs, a few palms), CUSTOM (the types picked in the panel)
 * Each tree has a soft shadow on the ground (cast away from the sun, and a faint patch under the crown; the cards cast nothing into
 * the shadow map).
 * The trees are cards that turn to the camera (the far-away cards of arcade.html, makePropImpostor: the same picture of the 3D model,
 * tinted by the biome like the models). No shadow, no collision: nothing outside the plate is played. A tree belongs to the side whose
 * weight is largest where it stands, the same weights the surround plane blends its colours with, so the vegetation follows the ground.
 * Saved as settings on the holes (hole.surroundVeg: sides, density, depth, custom types, seed, ob), not as thousands of objects: the same
 * belt is grown from them on every load.
 * The OB areas on the plate (painted OB, drawn as rough in play) can be filled the same way (ob: a vegetation, NONE by default; AUTO a
 * forest, desert plants in a desert biome): 2D trees on OB ground, at least OB_INSET m in from its edge (the ball's side of the line stays
 * open), only in play and test mode (in building the OB paint is what is worked on). The cards dissolve close to the camera
 * (PROP_CARD_NEAR in arcade.html). No collision: a ball in there is out of bounds already.
 */
(function (root) {
    'use strict';
    const SIDES = ['N', 'E', 'S', 'W'];
    const VEG = ['AUTO', 'NONE', 'FOREST', 'PALMS', 'DESERT', 'CUSTOM'];
    const DEFAULT = { sides: { N: 'AUTO', E: 'AUTO', S: 'AUTO', W: 'AUTO' }, density: 1, depth: 250, custom: [], seed: 1, ob: 'NONE' };
    const PER_M2 = 1 / 550;              // candidate trees per m² at density 1 (a forest keeps all of them)
    const KEEP = { FOREST: 1, SPARSE: 0.25, PALMS: 0.3, DESERT: 0.22, CUSTOM: 0.8, HEATH: 1, SCRUB: 1 };
    const GAP = 20;                      // m of open ground between the plate edge and the belt
    const MAX_TREES = 6000;
    const MAX_TYPES = 4;                 // per vegetation: each type is a model to load and a picture to take
    const OB_PER_M2 = 1 / 300;           // candidate trees per m² of the plate for the OB areas at density 1 (denser: they are seen closer)
    const OB_INSET = 10;                 // m between the OB line and the first tree
    const OB_MAX = 4000;

    let cfg = clone(DEFAULT);
    let autoScale = 1;                   // the automatic graphics level's share of the density (arcade-auto-quality.js; not saved)
    let meshes = [];
    let impostors = {};                  // type -> card (texture, plane, material) of our own, when no prop pool has one
    let timer = null, tries = 0;
    let lateTimer = null, lateWait = 0;  // the look after models that came too late for the belt (watchLate)
    let lastStatus = '';
    let spots = [], spotsVer = 0;        // where the belt's trees stand ([x, z, type]), for the backdrop map

    function clone(o) { return JSON.parse(JSON.stringify(o)); }
    function reg(t) { return (root.ASSET_REGISTRY && root.ASSET_REGISTRY[t]) || null; }
    function nameOf(t) { const r = reg(t); return String((r && (r.name || (r.polyAttribution && r.polyAttribution.title))) || t); }
    function isPalm(t) { return /palm/i.test(nameOf(t)); }
    function isDesertPlant(t) { return /cact|kaktus|succul|agave|yucca|shrub|bush|buske|sage|joshua/i.test(nameOf(t)); }
    function moonBiome() { return /MOON/.test(String(root.ACTIVE_BIOME || '')); }
    function desertBiome() { return /DESERT/.test(String(root.ACTIVE_BIOME || '')); }
    function types(sub) { return Object.keys(root.ASSET_REGISTRY || {}).filter(function (k) { const r = reg(k); return r && r.subcat === sub; }); }
    function fitsBiome(t) {
        const r = reg(t), b = r && r.biomes;
        if (!b || !b.length) return true;
        if (root.assetFitsBiome) return root.assetFitsBiome(b, root.ACTIVE_BIOME);   // the shared rule (arcade-biomes.js): DESERT_SUNSET takes desert plants too
        const a = String(root.ACTIVE_BIOME || 'GLOBAL'); return b.indexOf('GLOBAL') >= 0 || b.indexOf('ALL') >= 0 || b.indexOf(a) >= 0;
    }
    function tr(key, fb) { return (root.t && root.t(key) !== key) ? root.t(key) : fb; }

    // what a side grows when it is left on AUTO, from its ground colour
    function autoVeg(groundKey) {
        if (groundKey === 'fescueColor' || groundKey === 'roughColor') return desertBiome() ? 'DESERT' : 'FOREST';
        if (groundKey === 'wasteColor') return desertBiome() ? 'DESERT' : 'PALMS';   // a desert grows cacti, as along its holes; a sandy shore palms
        if (groundKey === 'horizonColor' || groundKey === 'linksColor') return desertBiome() ? 'DESERT' : 'SPARSE';   // open land: a few trees
        return 'NONE';
    }
    function vegOf(side) {
        if (side === 'OB') { const o = cfg.ob || 'NONE'; return o === 'AUTO' ? (desertBiome() ? 'DESERT' : 'FOREST') : o; }
        const v = cfg.sides[side] || 'AUTO';
        return v === 'AUTO' ? autoVeg(root.surroundConfig && root.surroundConfig[side]) : v;
    }
    // OB ground at x, z, and all round it OB_INSET m out (8 directions): a tree there stands well inside the OB area
    function obAt(x, z) { const g = root.localGetTerrainAt && root.localGetTerrainAt(x, -z); return !!g && g.type === 'OB'; }
    function obClear(x, z, half) {
        if (Math.abs(x) > half - OB_INSET || Math.abs(z) > half - OB_INSET || !obAt(x, z)) return false;
        for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; if (!obAt(x + Math.cos(a) * OB_INSET, z + Math.sin(a) * OB_INSET)) return false; }
        return true;
    }
    function playing() { const m = typeof root.getAppMode === 'function' ? root.getAppMode() : 'PLAY'; return m === 'PLAY' || m === 'TEST'; }

    // the painted style (arcade.html setToonStyle, on by default): the vegetation is grown from the painted models, the realistic light from
    // the others, so the belt matches the trees placed on the course
    function toonWorld() { return !root.toonWorldUniform || root.toonWorldUniform.value > 0.5; }
    function isToon(t) { const r = reg(t); return !!r && r.style === 'toon'; }
    // the types of the style in use, when there are any; else all of them (a palm or a cactus of the other style beats none)
    function styled(list) { const want = toonWorld(), own = list.filter(function (t) { return isToon(t) === want; }); return own.length ? own : list; }
    // the painted forest: a mix of the painted trees, with weights (MAX_TYPES at most: each is a model to load and a picture to take).
    // Snow and winter grow spruces with a birch; everything else the lush leaf trees (A and B, so the wood does not look copied), the dense
    // one and a spruce for a pointed outline here and there. The biome's palette tints them as the placed trees (autumn turns them red).
    const TOON_FOREST = [{ type: 'toon_lush', w: 3 }, { type: 'toon_lush_b', w: 2 }, { type: 'toon_leaf_dense', w: 2 }, { type: 'toon_spruce', w: 1 }];
    const TOON_FOREST_WINTER = [{ type: 'toon_spruce', w: 3 }, { type: 'toon_spruce_b', w: 2 }, { type: 'toon_spruce_c', w: 2 }, { type: 'toon_birch', w: 1 }];
    function toonForest() {
        const winter = /SNOW|WINTER/.test(String(root.ACTIVE_BIOME || ''));
        return (winter ? TOON_FOREST_WINTER : TOON_FOREST).filter(function (p) { return reg(p.type) && fitsBiome(p.type); })
            .slice(0, MAX_TYPES).map(function (p) { return { type: p.type, w: p.w }; });
    }

    // A course with only one or two kinds of tree grows its forest mostly of them (70 %), the rest of their nearest kin, so a birch course
    // has a birch wood with spruce and pine in it, not a thousand copies of one birch. The kin of a type (or of the type it is a variant
    // of), in order; a type not listed takes the leaf trees of its style.
    const KIN_SHARE = 0.3;
    const KIN = {
        toon_birch: ['toon_spruce', 'toon_pine', 'toon_spruce_b'],
        toon_pine: ['toon_spruce', 'toon_birch', 'toon_spruce_c'],
        toon_spruce: ['toon_spruce_b', 'toon_spruce_c', 'toon_pine', 'toon_birch'],
        toon_lush: ['toon_lush_b', 'toon_lush_c', 'toon_leaf_dense'],
        toon_leaf_dense: ['toon_lush', 'toon_lush_b', 'toon_oak'],
        toon_oak: ['toon_lush', 'toon_leaf_dense', 'toon_lush_b'],
        toon_olive: ['toon_umbrella', 'toon_oak', 'toon_cypress'],
        toon_wind_pine: ['toon_pine', 'toon_spruce_b', 'toon_birch'],
        toon_beech: ['toon_oak', 'toon_lush', 'toon_birch'],
        toon_rowan: ['toon_birch', 'toon_spruce', 'toon_pine'],
        toon_hawthorn: ['toon_oak', 'toon_beech', 'toon_lush'],
        toon_moss_oak: ['toon_oak', 'toon_lush', 'toon_umbrella'],
        toon_palo_verde: ['toon_umbrella'],
        toon_yucca: ['toon_palo_verde', 'toon_umbrella'],
        toon_eucalyptus: ['toon_olive', 'toon_umbrella'],
        toon_acacia: ['toon_umbrella', 'toon_palo_verde'],
        toon_tree_fern: ['toon_lush', 'toon_beech'],
        toon_cabbage_tree: ['toon_beech', 'toon_leaf_dense'],
        toon_aspen: ['toon_spruce', 'toon_birch', 'toon_tall_pine'],
        toon_cedar: ['toon_pine', 'toon_lush', 'toon_spruce_c'],
        toon_larch: ['toon_spruce', 'toon_pine', 'toon_birch'],
        hybrid_birch: ['hybrid_pine', 'hybrid_oak'], hybrid_pine: ['hybrid_birch', 'hybrid_oak'], hybrid_oak: ['hybrid_birch', 'hybrid_pine']
    };
    const KIN_LEAF = { toon: ['toon_lush', 'toon_lush_b', 'toon_leaf_dense'], real: ['hybrid_oak', 'hybrid_birch'] };
    function kinOf(t) {
        const r = reg(t), root_ = (r && r.variantOf) || t;
        const list = KIN[root_] || KIN[t] || KIN_LEAF[isToon(t) ? 'toon' : 'real'];
        return root_ !== t ? [root_].concat(list) : list;   // a variant's first kin is the type it is a variant of
    }
    function withKin(onCourse, count) {
        const total = onCourse.reduce(function (a, t) { return a + count[t]; }, 0);
        const kin = [];
        const own = cfg.grow && cfg.grow.kinds.length ? cfg.grow.kinds : null;   // (a course drawn on the map: what its nature grows, and nothing else)
        (own ? [null] : onCourse).forEach(function (t) {
            (own || kinOf(t)).forEach(function (k) {
                if (kin.length + onCourse.length < MAX_TYPES && onCourse.indexOf(k) < 0 && kin.indexOf(k) < 0 && reg(k) && !isPalm(k) && fitsBiome(k)) kin.push(k);
            });
        });
        const out = onCourse.map(function (t) { return { type: t, w: count[t] }; });
        if (!kin.length) return out;
        // weights falling off along the list (3, 2, 1, ...), together KIN_SHARE of the forest
        const ws = kin.map(function (k, i) { return kin.length - i; }), sw = ws.reduce(function (a, b) { return a + b; }, 0);
        const kinTotal = total * KIN_SHARE / (1 - KIN_SHARE);
        return out.concat(kin.map(function (k, i) { return { type: k, w: kinTotal * ws[i] / sw }; }));
    }

    // the types a vegetation is made of, with weights: a forest is the trees already on the course (as many as they are), else the library's
    function pick(list, n) { return list.slice(0, n).map(function (t) { return { type: t, w: 1 }; }); }
    // the moon (2026-12): no trees grow there. Every side that would grow something grows grey crags and blocks instead (the trees
    // placed on the course stay where they are, a choice of the course's own; only the belt changes)
    const MOON_POOL = [{ type: 'moon_crag', w: 2 }, { type: 'moon_crag_b', w: 3 }, { type: 'moon_block', w: 3 }, { type: 'moon_block_b', w: 2 }];
    const DESERT_POOL = [{ type: 'toon_cactus', w: 3 }, { type: 'toon_palo_verde', w: 2 }, { type: 'toon_ocotillo', w: 2 }, { type: 'toon_agave', w: 2 }, { type: 'toon_yucca', w: 1 }, { type: 'toon_palm', w: 0.25 }];
    function poolFor(veg) {
        if (moonBiome() && veg !== 'CUSTOM' && veg !== 'NONE') { const m = MOON_POOL.filter(function (p) { return reg(p.type); }); if (m.length) return m.map(function (p) { return { type: p.type, w: p.w }; }); }
        if (veg === 'CUSTOM') return (cfg.custom || []).filter(reg).slice(0, 8).map(function (t) { return { type: t, w: 1 }; });
        if (veg === 'FOREST' || veg === 'SPARSE') {
            const count = {};
            (root.placedTrees || []).forEach(function (o) { const r = o && reg(o.type); if (r && r.subcat === 'TREES' && !isPalm(o.type)) count[o.type] = (count[o.type] || 0) + 1; });
            const onCourse = Object.keys(count).sort(function (a, b) { return count[b] - count[a]; }).slice(0, MAX_TYPES);
            if (onCourse.length >= 3) return onCourse.map(function (t) { return { type: t, w: count[t] }; });
            if (onCourse.length) return withKin(onCourse, count);
            // the painted style: the painted forest mix. The realistic light: the library's trees, less those marked autoVeg: false (the
            // painted ones, a style of their own: there they are only used when picked, CUSTOM, or placed)
            if (toonWorld() && cfg.grow && cfg.grow.kinds.length) { const g = cfg.grow.kinds.filter(reg).slice(0, MAX_TYPES); if (g.length) return g.map(function (t, i) { return { type: t, w: g.length - i }; }); }
            if (toonWorld()) { const f = toonForest(); if (f.length) return f; }
            return pick(types('TREES').filter(function (t) { return !isPalm(t) && fitsBiome(t) && reg(t).autoVeg !== false; }), MAX_TYPES);
        }
        // the dunes round a links course (arcade-surround-land.js): gorse in flower, low bushes, and a pine bent by the wind here and there.
        // In winter green bushes, which take the frost (the gorse keeps its flowers in every season)
        if (veg === 'HEATH') {
            const gorse = !/SNOW|WINTER/.test(String(root.ACTIVE_BIOME || '')) && reg('toon_gorse');
            return (gorse ? [{ type: 'toon_gorse', w: 3 }, { type: 'toon_bush_low', w: 2 }, { type: 'toon_wind_pine', w: 0.35 }]
                : [{ type: 'toon_bush_low', w: 2 }, { type: 'toon_bush', w: 3 }, { type: 'toon_wind_pine', w: 0.35 }]).filter(function (p) { return reg(p.type); });
        }
        if (veg === 'PALMS') return pick(styled(types('TREES').filter(isPalm)), 3);
        if (veg === 'DESERT') {
            // the painted desert, tallest and commonest first (its barrel cacti and low scrub the game puts on the sand itself: arcade-waste-decor.js)
            if (toonWorld() && reg('toon_cactus') && reg('toon_agave')) return DESERT_POOL.filter(function (p) { return reg(p.type); }).map(function (p) { return { type: p.type, w: p.w }; });
            // cacti first (the library lists the bushes before them, and the first three were all bushes, the flowering one included)
            const cand = styled(types('PLANTS').filter(isDesertPlant).concat(types('TREES').filter(function (t) { return !isPalm(t) && isDesertPlant(t); })));
            const cact = function (t) { return /cact|kaktus/i.test(nameOf(t)) ? 0 : 1; };
            const plants = pick(cand.filter(function (t) { return !/flower|blom/i.test(nameOf(t)); }).sort(function (a, b) { return cact(a) - cact(b); }), 3);
            const palms = pick(styled(types('TREES').filter(isPalm)), 1).map(function (p) { p.w = 0.25; return p; });
            return plants.concat(palms);
        }
        return [];
    }

    // ---- the belt -----------------------------------------------------------------------------------------------------------------------
    // The forest's shape (2026-12): a forest is not trees spread evenly (that read as an orchard, a savanna from above). A smooth noise
    // over the ground makes groves and clearings: a tree is kept with KEEP times the grove's strength there (0 in a clearing, 1 in a
    // grove). Next to the plate the forest closes into a wall (EDGE m deep), and trees are bigger inside a grove. The kinds of tree stand
    // in clumps: each type has a noise of its own that raises its weight where it is high (CLUMP), so the spruces stand together among
    // the birches instead of one by one. More candidates (CAND_K) make up for the clearings, so a belt keeps about as many trees.
    const GROVE_M = 150, GROVE_FINE_M = 45, EDGE = 45, CLUMP = 2.4, CLUMP_M = 60, CAND_K = 3.6;
    // (2026-12) denser where it shows: EDGE_K more candidates in the first EDGE_BAND m; behind them FAR_THIN fewer trees, FAR_GROW bigger
    const EDGE_BAND = 60, EDGE_K = 7, FAR_THIN = 0.45, FAR_GROW = 0.5;
    function hash2(s, i, j) { let h = (Math.imul(i | 0, 374761393) + Math.imul(j | 0, 668265263) + Math.imul(s | 0, 2147483587)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
    function noise2(s, x, y) {
        const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
        const a = hash2(s, i, j), b = hash2(s, i + 1, j), c = hash2(s, i, j + 1), d = hash2(s, i + 1, j + 1);
        return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
    }
    function smooth(e0, e1, x) { const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); }
    // the grove's strength at x, z (0-1), d m out from the plate's edge; the forest's edge wall only where a forest grows
    function grove(seed, x, z, d, veg) {
        const nz = noise2(seed * 31 + 7, x / GROVE_M, z / GROVE_M) * 0.65 + noise2(seed * 31 + 8, x / GROVE_FINE_M, z / GROVE_FINE_M) * 0.35;
        let g = smooth(0.42, 0.62, nz);
        if (veg === 'FOREST' || veg === 'CUSTOM') g = Math.max(g, Math.exp(-Math.max(0, d) / EDGE));
        return g;
    }
    // the back row's tree: a broad crown of the forest's style (a mostly evergreen forest: the broad, old spruce); none without one
    const BACK_ROWS = [8, 22], BACK_STEP = 13, BACK_SCALE = [2.4, 3.2], BACK_MAX = 2000;
    const FAR_EDGE = 1170, FAR_STEP = 16, FAR_MAX = 6000, FAR = { N: 'far-N', E: 'far-E', S: 'far-S', W: 'far-W' }, FAR_SIDES = SIDES.map(function (s) { return FAR[s]; });
    function backRowType(pool) {
        let ew = 0, tw = 0; pool.forEach(function (p) { const r = reg(p.type); tw += p.w; if (r && r.evergreen && !r.keepColors && !isPalm(p.type)) ew += p.w; });   // (conifers: a palm, an oak with moss or a palo verde is evergreen and brings no spruce)
        if (moonBiome() && reg('moon_rim')) return 'moon_rim';   // the moon: a ring of crater rims
        if (cfg.grow && cfg.grow.back && reg(cfg.grow.back) && toonWorld()) return cfg.grow.back;
        const list = toonWorld() ? (tw && ew / tw > 0.5 ? ['toon_spruce_c', 'toon_oak'] : desertBiome() ? ['toon_umbrella', 'toon_oak'] : ['toon_oak', 'toon_umbrella']) : ['hybrid_oak'];
        for (let k = 0; k < list.length; k++) if (reg(list[k]) && fitsBiome(list[k])) return list[k];
        return null;
    }
    // THE UNDERGROWTH: rows of bushes at the foot of the forest (the painted style's forest sides): between the trunks the pale haze over the
    // ground far behind showed as a white strip under the crowns, all along the wood. Rows at UNDER_ROWS m in from the belt's edge, a bush
    // every UNDER_STEP m or so, two or three metres high; cards as the trees are (two triangles each). Not in a desert or on the moon.
    const UNDER_ROWS = [3, 16, 40], UNDER_STEP = 4.2, UNDER_SCALE = [1.5, 2.6], UNDER_TYPE = 'toon_bush';
    function undergrowthType() { return toonWorld() && !moonBiome() && !desertBiome() && reg(UNDER_TYPE) && fitsBiome(UNDER_TYPE) ? UNDER_TYPE : null; }
    // one type of the pool at x, z: its weight raised where its own noise is high, so each kind stands in clumps
    function clumpPick(seed, pool, x, z, which) {
        const ws = pool.map(function (p, k) { return p.w * Math.exp(CLUMP * (noise2(seed * 53 + 101 + k, x / CLUMP_M, z / CLUMP_M) - 0.5) * 2); });
        let tot = 0; ws.forEach(function (w) { tot += w; });
        let acc = which * tot;
        for (let k = 0; k < pool.length; k++) { acc -= ws[k]; if (acc <= 0) return pool[k].type; }
        return pool[pool.length - 1].type;
    }
    function rng(seed) { let a = seed >>> 0; return function () { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
    // Mountains and other big figures standing in the belt (backdrop.js obstacles: their outlines on the ground): no tree grows inside one.
    // [[x, z], ...] outlines with their bounding boxes, and a signature that tells when they changed (figuresChanged)
    let figures = [], figureSig = '';
    function readFigures() {
        const list = root.Backdrop && root.Backdrop.obstacles ? root.Backdrop.obstacles() : [];
        const half = ((root.G && root.G.TERRAIN_SIZE) || root.TERRAIN_SIZE || 600) / 2 + GAP, outer = half + Math.max(40, cfg.depth || 250);
        const out = [];
        list.forEach(function (poly) {
            const b = { poly: poly, x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
            poly.forEach(function (p) { b.x0 = Math.min(b.x0, p[0]); b.x1 = Math.max(b.x1, p[0]); b.z0 = Math.min(b.z0, p[1]); b.z1 = Math.max(b.z1, p[1]); });
            if (b.x0 < outer && b.x1 > -outer && b.z0 < outer && b.z1 > -outer) out.push(b);   // the ones the belt reaches
        });
        return { list: out, sig: out.map(function (b) { return [b.x0, b.x1, b.z0, b.z1].map(Math.round).join(); }).join('|') };
    }
    function inFigure(x, z) {
        for (let k = 0; k < figures.length; k++) {
            const b = figures[k], p = b.poly;
            if (x < b.x0 || x > b.x1 || z < b.z0 || z > b.z1) continue;
            let c = false;
            for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > z) !== (p[j][1] > z) && x < (p[j][0] - p[i][0]) * (z - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) c = !c;
            if (c) return true;
        }
        return false;
    }

    // the side whose weight is largest at x, z (as the surround plane's shader: E is +x, S is +z, W is -x, N is -z)
    function sideAt(x, z) {
        const a = Math.atan2(z, x), c = Math.cos(a), s = Math.sin(a);
        const w = { E: Math.max(0, c), S: Math.max(0, s), W: Math.max(0, -c), N: Math.max(0, -s) };
        let best = 'E'; SIDES.forEach(function (k) { if (w[k] > w[best]) best = k; }); return best;
    }

    function clear() {
        meshes.forEach(function (m) {
            if (m.parent) m.parent.remove(m);
            const g = m.geometry, own = g.attributes.instanceTrunkColor;
            g.attributes = {}; g.index = null; if (own) g.setAttribute('instanceTrunkColor', own);
            g.dispose(); if (typeof m.dispose === 'function') m.dispose();
        });
        meshes = [];
    }

    function cardFor(type) {
        const pool = root.instancePools && root.instancePools[type];
        if (pool && pool.impostor) return pool.impostor;
        if (impostors[type]) return impostors[type];
        if (typeof root.makePropImpostor !== 'function') return null;
        const c = root.makePropImpostor(type);
        if (c) impostors[type] = c;
        return c || null;
    }

    function setStatus(msg) {
        lastStatus = msg;
        const el = typeof document !== 'undefined' && document.getElementById('veg-status');
        if (el) el.textContent = msg;
    }

    const WAIT_TRIES = 6;                // 1.5 s each: how long the belt waits for all of its models before it grows from those it has
    const LATE_WAITS = [3, 4, 6, 8, 12, 15, 20, 30, 45, 60, 60, 60, 60, 60];   // s between the looks after the ones that did not come
    function modelReady(t) { const m = root.customModels && root.customModels[t]; return !!m && m !== 'LOADING'; }
    // asks for the models not loaded yet (one that failed is asked for again); returns their types
    function askModels(pools) {
        const miss = {};
        Object.keys(pools).forEach(function (v) { pools[v].forEach(function (p) { if (!modelReady(p.type)) miss[p.type] = true; }); });
        return ask(Object.keys(miss));
    }
    function ask(list) {
        list.forEach(function (t) { if (!(root.customModels && root.customModels[t]) && typeof root.loadAsset === 'function') root.loadAsset(t, function () {}); });
        return list;
    }
    function watchLate(list) {
        if (lateWait >= LATE_WAITS.length) return;
        lateTimer = setTimeout(function () {
            lateTimer = null;
            if (timer) return;   // it is grown again already
            if (list.some(modelReady)) { lateWait = 0; tries = WAIT_TRIES; build(); }
            else watchLate(ask(list));
        }, LATE_WAITS[lateWait++] * 1000);
    }
    // the ground the belt stands on: round a course with ground of its own out there (arcade-surround-ground.js) that ground, else the flat
    // plane, which lies lower when a side is the sea (arcade.html applySurroundColors): the trees used to stay at 0 and hover over it
    function groundY(x, z) {
        if (root.SurroundGround && root.SurroundGround.active && root.SurroundGround.active()) return root.SurroundGround.heightAt(x, z) - 0.05;
        return root.surroundPlane && root.surroundPlane.position ? root.surroundPlane.position.y : 0;
    }

    const ARID = { sand: 0.1, dune: 0.16, grass: 0.16, farm: 0.05, town: 0.05 };   // the desert's scrub, of a forest's trees, by the map's class
    // grows the belt from the settings; waits for the models it needs (they load on demand)
    function build() {
        timer = null;
        const scene = root.scene || (root.G && root.G.scene);
        if (!scene || !root.THREE || !root.surroundConfig) return;
        if (lateTimer) { clearTimeout(lateTimer); lateTimer = null; }
        const sideVeg = {}, pools = {}, missing = [];
        SIDES.concat(['OB']).forEach(function (s) {
            const v = vegOf(s);
            sideVeg[s] = v;
            if (v !== 'NONE' && !pools[v]) { pools[v] = poolFor(v); if (!pools[v].length) missing.push(v); }
        });
        // a plate from the map (arcade-landcover.js): the trees grow where the map has woods (and a few in the scrub, the gardens and the
        // grass), whatever the side; the side's own setting applies only where the map has nothing. The forest's trees are loaded for it.
        const LC = root.LandCover && typeof root.LandCover.active === 'function' && root.LandCover.active() ? root.LandCover : null;
        // a land made round a new course (arcade-surround-land.js): a side left on AUTO grows bushes in the dunes and no trees; a side the
        // builder picked something for grows that, on its dry ground
        const made = !!(LC && LC.made && LC.made()), SL = made ? root.SurroundLand : null;
        if (made && SIDES.some(function (k) { return cfg.sides[k] === 'AUTO' || !cfg.sides[k]; })) pools.HEATH = poolFor('HEATH');
        const woods = made && SL && SL.kind() === 'world';
        if (LC && (!made || woods) && !pools.FOREST) { pools.FOREST = poolFor('FOREST'); if (!pools.FOREST.length) missing.push('FOREST'); }
        // a desert on the map (tools/course-land/nature.js): its groves and its scrub grow on round the plate as they stand on it (never the
        // north's leaf trees), with the cacti the game puts on its sand (arcade-waste-decor.js)
        const arid = !!(LC && !made && desertBiome());
        const near = {}; let palms = 0, all = 0;
        if (LC && !made) (root.placedTrees || []).forEach(function (o) { const r = o && reg(o.type); if (r && r.subcat === 'TREES') { near[o.type] = (near[o.type] || 0) + 1; all++; if (isPalm(o.type)) palms++; } });
        // the tropics on the map: where palms are a good part of its woods they are so round the plate too (poolFor leaves palms out of a forest)
        if (!arid && palms > all * 0.3) pools.FOREST = Object.keys(near).sort(function (a, b) { return near[b] - near[a]; }).slice(0, MAX_TYPES).map(function (k) { return { type: k, w: near[k] }; });
        if (arid) {
            const t = Object.keys(near).sort(function (a, b) { return near[b] - near[a]; }).slice(0, MAX_TYPES).map(function (k) { return { type: k, w: near[k] }; });
            pools.FOREST = t.length ? t : poolFor('PALMS');
            pools.SCRUB = [{ type: 'toon_bush_low', w: 2 }, { type: 'toon_agave', w: 2 }, { type: 'toon_ocotillo', w: 1 }, { type: 'toon_cactus', w: 1 }, { type: 'toon_cactus_b', w: 1 }].concat(t.slice(0, 1).map(function (p) { return { type: p.type, w: 0.4 }; })).filter(function (p) { return reg(p.type); });
        }
        // the map's share at x, z: { v, k } (the vegetation and its share of the forest's trees), null for none, undefined off the map
        const mapVeg = function (x, z) {
            if (!LC) return undefined;
            if (made) {
                const nm = LC.at(x, z);
                if (nm === 'sea' || nm === 'water' || nm === 'sand') return null;
                if (SL && SL.kind() === 'world') {   // the world says what grows where: its woods, and bushes in the dunes
                    const f = SL.forest(x, z), b = SL.shrub(x, z);
                    return f > 0.05 ? { v: 'FOREST', k: f } : (b > 0 ? { v: 'HEATH', k: b } : null);
                }
                if (!SL || SL.kind() !== 'links' || (cfg.sides[sideAt(x, z)] || 'AUTO') !== 'AUTO') return undefined;
                const k = SL.shrub(x, z);
                return k > 0 ? { v: 'HEATH', k: k } : null;
            }
            if (arid) { const nm = LC.at(x, z); return nm == null ? undefined : nm === 'forest' ? { v: 'FOREST', k: 0.5 } : ARID[nm] ? { v: 'SCRUB', k: ARID[nm] } : null; }
            const t = LC.trees(x, z);
            return t === undefined ? undefined : (t > 0 ? { v: 'FOREST', k: t } : null);
        };
        // the back row (backRow): broad trees of the forest's style, loaded with the rest
        // not round a course from the map (2027-01): the row stood there as a wall of oaks in a straight line, in Australia too; the map's own
        // woods grow on instead, out to the map's edge (the far woods below)
        const real = !!(LC && !made), woody = real || !!(LC && woods) || SIDES.some(function (k) { return sideVeg[k] === 'FOREST'; });
        const back = woody && !real ? backRowType(pools.FOREST || []) : null;
        if (back) pools.BACK = [{ type: back, w: 1 }];
        const under = real || back ? undergrowthType() : null;
        if (under) pools.UNDER = [{ type: under, w: 1 }];
        // the models: ask for those not loaded. The belt that stands is kept until they are here; after WAIT_TRIES it grows from the models
        // there are, and again when the others arrive (watchLate): a slow line used to leave the course without its forest for good, and one
        // broken model held all the others back
        const late = askModels(pools);
        if (late.length && tries < WAIT_TRIES) { tries++; timer = setTimeout(build, 1500); setStatus(tr('veg_status_loading', 'Laddar trädmodeller…')); return; }
        tries = 0;
        clear();
        if (late.length) {
            Object.keys(pools).forEach(function (v) { pools[v] = pools[v].filter(function (p) { return modelReady(p.type); }); });
            watchLate(late);
        } else lateWait = 0;
        const fg = readFigures();
        figures = fg.list; figureSig = fg.sig;
        spots = [];

        const half = ((root.G && root.G.TERRAIN_SIZE) || root.TERRAIN_SIZE || 600) / 2 + GAP, outer = half + Math.max(40, cfg.depth || 250);
        const area = 4 * outer * outer - 4 * half * half;
        const r = rng(cfg.seed || 1);
        const per = {};   // type -> side -> [x, z, s, rnd]
        let n = 0;
        const seed = cfg.seed || 1;
        // the edge band: the first rows seen from the course hide everything behind them, so that is where density shows. Extra trees in
        // the first EDGE_BAND m (EDGE_K times the belt's candidates, thinning out over EDGE m), their own random stream. Grown first:
        // the cap on the trees (MAX_TREES) then thins the forest behind, not the rows that hide it (a deep or dense forest left them bare)
        const re = rng(((cfg.seed || 1) * 4093 + 29) >>> 0), bandOuter = half + EDGE_BAND;
        const bandCand = Math.round(4 * (bandOuter * bandOuter - half * half) * PER_M2 * EDGE_K * Math.max(0, cfg.density) * autoScale);
        for (let i = 0; i < bandCand && n < MAX_TREES; i++) {
            const x = (re() * 2 - 1) * bandOuter, z = (re() * 2 - 1) * bandOuter, keep = re(), which = re(), sc = re(), tint = re();
            const d = Math.max(Math.abs(x), Math.abs(z)) - half;
            if (d < 0 || d > EDGE_BAND) continue;
            const side = sideAt(x, z), mv = mapVeg(x, z);
            if (mv === null) continue;
            const v = mv ? mv.v : sideVeg[side], kf = mv ? mv.k : 1;
            if ((v !== 'FOREST' && v !== 'CUSTOM') || !pools[v] || !pools[v].length) continue;
            const g = grove(seed, x, z, 1e9, v);   // the grove alone (no wall): a little variation along the edge
            if (keep > (KEEP[v] || 0.5) * kf * Math.max(0.55, g) * Math.exp(-d / EDGE)) continue;
            if (inFigure(x, z)) continue;
            const pool = pools[v];
            const t = pool.length > 1 ? clumpPick(seed, pool, x, z, which) : pool[0].type;
            const byType = per[t] || (per[t] = {});
            (byType[side] || (byType[side] = [])).push([x, z, (0.66 + sc * 0.66) * (0.82 + 0.3 * g), tint, groundY(x, z)]);
            n++;
        }
        const candidates = Math.min(MAX_TREES * 4, Math.round(area * PER_M2 * CAND_K * Math.max(0, cfg.density) * autoScale));
        for (let i = 0; i < candidates && n < MAX_TREES; i++) {
            const x = (r() * 2 - 1) * outer, z = (r() * 2 - 1) * outer, keep = r(), which = r(), sc = r(), tint = r();
            if (Math.abs(x) < half && Math.abs(z) < half) continue;
            const side = sideAt(x, z), mv = mapVeg(x, z);
            if (mv === null) continue;
            const v = mv ? mv.v : sideVeg[side], kf = mv ? mv.k : 1;
            if (v === 'NONE' || !pools[v] || !pools[v].length) continue;
            const d = Math.max(Math.abs(x), Math.abs(z)) - half, g = v === 'HEATH' || v === 'SCRUB' ? 1 : grove(seed, x, z, d, v);
            // far back only the crowns show over the trees in front: fewer trees there, and bigger (FAR_THIN, FAR_GROW)
            if (keep > (KEEP[v] || 0.5) * kf * g * (1 - FAR_THIN * smooth(90, 260, d))) continue;
            if (inFigure(x, z)) continue;
            const pool = pools[v];
            const t = pool.length > 1 ? clumpPick(seed, pool, x, z, which) : pool[0].type;
            const byType = per[t] || (per[t] = {});
            // bigger in the middle of a grove (older trees), smaller at its fringe and out in a clearing
            (byType[side] || (byType[side] = [])).push([x, z, (0.66 + sc * 0.66) * (0.82 + 0.3 * g) * (1 + FAR_GROW * smooth(60, 240, d)), tint, groundY(x, z)]);
            n++;
        }
        // the back row: two staggered rows of big broad trees along the belt's outer edge, where the forest's sides grow a forest. From the
        // course only their crowns show over the trees in front: a closed skyline instead of flat ground up to the haze (2026-12; a
        // painted wall there read as a stage flat)
        if (back && pools.BACK.length && cfg.density > 0) {
            const rb = rng(((cfg.seed || 1) * 6151 + 41) >>> 0);
            for (let row = 0; row < BACK_ROWS.length; row++) {
                const R = outer - BACK_ROWS[row];
                for (let a = -R + rb() * BACK_STEP; a < R && n < MAX_TREES + BACK_MAX; a += BACK_STEP * (0.75 + rb() * 0.5) / Math.max(0.3, autoScale)) {
                    for (let e = 0; e < 4; e++) {
                        const j = (rb() - 0.5) * BACK_STEP * 0.8;
                        const x = e === 0 ? a : (e === 1 ? R + j : (e === 2 ? -a : -R - j)), z = e === 0 ? -R - j : (e === 1 ? a : (e === 2 ? R + j : -a));
                        const side = sideAt(x, z), sc = rb(), tint = rb(), mv = mapVeg(x, z);
                        if (mv === undefined ? sideVeg[side] !== 'FOREST' : !(mv && mv.k >= 0.5)) continue;
                        if (inFigure(x, z)) continue;
                        const byType = per[back] || (per[back] = {});
                        (byType[side] || (byType[side] = [])).push([x, z, BACK_SCALE[0] + sc * (BACK_SCALE[1] - BACK_SCALE[0]), tint, groundY(x, z)]);
                        n++;
                    }
                }
            }
        }
        // THE FAR WOODS: round a course from the map its woods grow on past the belt, out to the edge of the map (FAR_EDGE), the nature's own trees
        // in a jittered grid, FAR_STEP m apart (wider when the land is all forest: at most FAR_MAX trees). Standing cards only, two
        // triangles each (no shadow, no lying card): nobody sees them from above or near
        if (real && cfg.density > 0 && pools.FOREST && pools.FOREST.length) {
            const rf = rng(((cfg.seed || 1) * 7919 + 53) >>> 0), list = [], pool = pools.FOREST, dens = Math.min(1.5, cfg.density) * autoScale;
            for (let gz = -FAR_EDGE; gz < FAR_EDGE; gz += FAR_STEP) for (let gx = -FAR_EDGE; gx < FAR_EDGE; gx += FAR_STEP) {
                const x = gx + rf() * FAR_STEP, z = gz + rf() * FAR_STEP, keep = rf(), which = rf(), sc = rf(), tint = rf();
                if (Math.max(Math.abs(x), Math.abs(z)) < outer) continue;
                const mv = mapVeg(x, z);
                if (!mv || mv.v !== 'FOREST' || mv.k < 0.5) continue;
                const g = Math.max(0.55, grove(seed, x, z, 1e9, 'FOREST'));
                if (keep > g * mv.k * dens || inFigure(x, z)) continue;
                list.push([x, z, which, sc, tint, g]);
            }
            const share = Math.min(1, FAR_MAX / Math.max(1, list.length));
            list.forEach(function (p) {
                if (share < 1 && rf() > share) return;
                const t = pool.length > 1 ? clumpPick(seed, pool, p[0], p[1], p[2]) : pool[0].type, byType = per[t] || (per[t] = {}), side = FAR[sideAt(p[0], p[1])];
                (byType[side] || (byType[side] = [])).push([p[0], p[1], (0.66 + p[3] * 0.66) * (0.82 + 0.3 * p[5]) * (1 + FAR_GROW), p[4], groundY(p[0], p[1])]);
            });
        }
        // the undergrowth (UNDER_ROWS), its own random stream: the trees stand where they did
        if (under && pools.UNDER.length && cfg.density > 0) {
            const ru = rng(((cfg.seed || 1) * 3571 + 17) >>> 0), step = UNDER_STEP / Math.max(0.35, autoScale) / Math.max(0.5, Math.min(1.5, cfg.density || 0));
            for (let row = 0; row < UNDER_ROWS.length; row++) {
                const R = half + UNDER_ROWS[row];
                for (let a = -R + ru() * step; a < R; a += step * (0.6 + ru() * 0.8)) {
                    for (let e = 0; e < 4; e++) {
                        const j = (ru() - 0.3) * 9, sc = ru(), tint = ru();
                        const x = e === 0 ? a : (e === 1 ? R + j : (e === 2 ? -a : -R - j)), z = e === 0 ? -R - j : (e === 1 ? a : (e === 2 ? R + j : -a));
                        const side = sideAt(x, z), mv = mapVeg(x, z);
                        if (mv === undefined ? sideVeg[side] !== 'FOREST' : !(mv && mv.k >= 0.5)) continue;
                        if (inFigure(x, z)) continue;
                        const byType = per[under] || (per[under] = {});
                        (byType[side] || (byType[side] = [])).push([x, z, UNDER_SCALE[0] + sc * (UNDER_SCALE[1] - UNDER_SCALE[0]), tint, groundY(x, z)]);
                    }
                }
            }
        }
        // the OB areas on the plate (their own random stream: changing the belt does not move them)
        const obVeg = sideVeg.OB, obPool = pools[obVeg];
        if (obVeg !== 'NONE' && obPool && obPool.length && typeof root.localGetTerrainAt === 'function') {
            const plate = half - GAP, ro = rng(((cfg.seed || 1) * 7919 + 13) >>> 0);
            const cand = Math.min(OB_MAX * 6, Math.round(4 * plate * plate * OB_PER_M2 * Math.max(0, cfg.density) * autoScale));
            let tot = 0; obPool.forEach(function (p) { tot += p.w; });
            let m = 0;
            for (let i = 0; i < cand && m < OB_MAX; i++) {
                const x = (ro() * 2 - 1) * plate, z = (ro() * 2 - 1) * plate, keep = ro(), which = ro(), sc = ro(), tint = ro();
                if (keep > Math.min(1, (KEEP[obVeg] || 0.5) * 1.5) || !obClear(x, z, plate)) continue;
                let acc = which * tot, t = obPool[obPool.length - 1].type;
                for (let k = 0; k < obPool.length; k++) { acc -= obPool[k].w; if (acc <= 0) { t = obPool[k].type; break; } }
                const byType = per[t] || (per[t] = {});
                const y = typeof root.getTerrainHeight === 'function' ? (root.getTerrainHeight(x, z) || 0) : 0;
                (byType.OB || (byType.OB = [])).push([x, z, 0.75 + sc * 0.55, tint, y]);
                m++;
            }
        }

        const THREE = root.THREE, mtx = new THREE.Matrix4(), pos = new THREE.Vector3(), q = new THREE.Quaternion(), scl = new THREE.Vector3();
        let drawn = 0;
        Object.keys(per).forEach(function (t) {
            const size = t !== under && cfg.grow && cfg.grow.sizes[t]; if (size) SIDES.concat(FAR_SIDES).forEach(function (side) { (per[t][side] || []).forEach(function (p) { p[2] *= size; }); });
            const bent = reg(t) && reg(t).leans && reg(t).physics && reg(t).physics.trunk;   // bent by the wind: all its way, standing on the ground under the trunk
            if (bent) SIDES.concat(FAR_SIDES).forEach(function (side) { (per[t][side] || []).forEach(function (p) {
                p[3] = 0.875 + (p[3] - 0.5) * 0.11;   // (a share of a turn: hole-generator.js WIND_ROT)
                const a = p[3] * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
                p[4] = groundY(p[0] + (bent.cx * c + bent.cz * s) * p[2], p[1] + (-bent.cx * s + bent.cz * c) * p[2]);
            }); });
            if (t !== under) SIDES.forEach(function (side) { (per[t][side] || []).forEach(function (p) { spots.push([p[0], p[1], t]); }); });
            const card = cardFor(t);
            if (!card) return;
            SIDES.concat(['OB'], FAR_SIDES).forEach(function (side) {
                const far = FAR_SIDES.indexOf(side) >= 0, list = per[t][side];
                if (!list || !list.length) return;
                const g = new THREE.BufferGeometry();
                g.setIndex(card.geometry.index);
                for (const k in card.geometry.attributes) g.setAttribute(k, card.geometry.attributes[k]);
                g.setAttribute('instanceTrunkColor', new THREE.InstancedBufferAttribute(new Float32Array(list.length * 3), 3));
                const m = new THREE.InstancedMesh(g, card.material, list.length);
                m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(list.length * 3), 3);
                let cx = 0, cz = 0, maxS = 0, cy = 0;
                const yAxis = new THREE.Vector3(0, 1, 0), tq = new THREE.Quaternion();
                list.forEach(function (p, i) {
                    // each tree turned its own way: the card shows the side of the model the camera sees on that tree (8 photographs)
                    pos.set(p[0], p[4], p[1]); scl.set(p[2], p[2], p[2]); tq.setFromAxisAngle(yAxis, p[3] * Math.PI * 2);
                    mtx.compose(pos, tq, scl);
                    m.setMatrixAt(i, mtx);
                    // (the colour as a placed tree of the type gets it: the biome's palette by position; a brightness off 1 would turn the
                    // tint shader on with a white colour and grey the crown)
                    const col = typeof root.propColors === 'function' ? root.propColors({ x: p[0], z: p[1], type: t }, true) : null;
                    if (col) { m.setColorAt(i, col.canopy); g.attributes.instanceTrunkColor.setXYZ(i, col.trunk.r, col.trunk.g, col.trunk.b); }
                    else { m.setColorAt(i, new THREE.Color(1, 1, 1)); g.attributes.instanceTrunkColor.setXYZ(i, 1, 1, 1); }
                    cx += p[0]; cz += p[1]; cy += p[4]; maxS = Math.max(maxS, p[2]);
                });
                cx /= list.length; cz /= list.length; cy /= list.length;
                let rad = 0; list.forEach(function (p) { rad = Math.max(rad, Math.hypot(p[0] - cx, p[1] - cz, p[4] - cy)); });
                g.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, cy, cz), rad + card.radius * maxS + 20);
                m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; g.attributes.instanceTrunkColor.needsUpdate = true;
                m.castShadow = false; m.receiveShadow = false; m.frustumCulled = true;
                m.raycast = function () {};
                m.userData.surroundVeg = { type: t, side: side, far: far || undefined };
                if (side === 'OB') m.visible = playing();
                scene.add(m);
                meshes.push(m);
                drawn += list.length;
                // the lying card seen from above (arcade.html makePropImpostor): fades in as the camera looks down; each tree turned its own way
                if (card.topGeometry && !far) {
                    const tg = new THREE.BufferGeometry();
                    tg.setIndex(card.topGeometry.index);
                    for (const k in card.topGeometry.attributes) tg.setAttribute(k, card.topGeometry.attributes[k]);
                    tg.setAttribute('instanceTrunkColor', g.attributes.instanceTrunkColor.clone());
                    const tm = new THREE.InstancedMesh(tg, card.topMaterial, list.length);
                    tm.instanceColor = m.instanceColor.clone();
                    list.forEach(function (p, i) {
                        pos.set(p[0], p[4], p[1]); scl.set(p[2], p[2], p[2]); tq.setFromAxisAngle(yAxis, p[3] * Math.PI * 2);
                        mtx.compose(pos, tq, scl);
                        tm.setMatrixAt(i, mtx);
                    });
                    tg.boundingSphere = g.boundingSphere.clone();
                    // where these lying cards can show from (updateLying: hidden when the camera is too low for any of them)
                    const box = typeof root.lyingCardsBox === 'function' ? root.lyingCardsBox(list.map(function (p) { return { x: p[0], z: p[1], y: p[4], s: p[2] }; }), card.radius) : null;
                    tm.instanceMatrix.needsUpdate = true; tm.instanceColor.needsUpdate = true; tg.attributes.instanceTrunkColor.needsUpdate = true;
                    tm.castShadow = false; tm.receiveShadow = false; tm.frustumCulled = true;
                    tm.raycast = function () {};
                    tm.userData.surroundVeg = { type: t, side: side, top: true, box: box };
                    if (side === 'OB') tm.visible = playing();
                    scene.add(tm);
                    meshes.push(tm);
                }
                // the soft shadow on the ground under each tree (arcade.html makePropImpostor: the cards cast none into the shadow map)
                // (not the undergrowth's: low bushes, and a draw call per side)
                if (card.shadowGeometry && t !== under && !far) {
                    const sg = new THREE.BufferGeometry();
                    sg.setIndex(card.shadowGeometry.index);
                    for (const k in card.shadowGeometry.attributes) sg.setAttribute(k, card.shadowGeometry.attributes[k]);
                    const sm = new THREE.InstancedMesh(sg, card.shadowMaterial, list.length);
                    // The shadow material is shared with the shadows of the far-away trees on the plate (arcade.html makeImpostorMesh),
                    // and those carry a colour per tree. three.js r128 keeps one program per material and does not notice that the
                    // next mesh has no instanceColor: when a plate shadow was drawn first, drawing this one threw in every frame
                    // (it read the missing attribute) and the rest of the picture was not drawn. So this one carries a colour too
                    // (white: the shadow shader does not use it).
                    sm.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(list.length * 3).fill(1), 3);
                    list.forEach(function (p, i) {
                        pos.set(p[0], p[4], p[1]); scl.set(p[2], p[2], p[2]); tq.setFromAxisAngle(yAxis, p[3] * Math.PI * 2);
                        mtx.compose(pos, tq, scl);
                        sm.setMatrixAt(i, mtx);
                    });
                    sg.boundingSphere = g.boundingSphere.clone();
                    sg.boundingSphere.radius += (card.shadowReach || 0) * maxS;   // the cast shadow lies away from the sun
                    sm.instanceMatrix.needsUpdate = true;
                    sm.castShadow = false; sm.receiveShadow = false; sm.frustumCulled = true;
                    sm.raycast = function () {};
                    sm.userData.surroundVeg = { type: t, side: side, shadow: true };
                    if (side === 'OB') sm.visible = playing();
                    scene.add(sm);
                    meshes.push(sm);
                }
            });
        });
        spotsVer++;
        const names = { FOREST: tr('veg_forest', 'Skog'), SPARSE: tr('veg_forest', 'Skog'), PALMS: tr('veg_palms', 'Palmer'), DESERT: tr('veg_desert', 'Öken'), CUSTOM: tr('veg_custom', 'Egen') };
        if (missing.length) setStatus(tr('veg_status_missing', 'Inget i biblioteket för') + ': ' + missing.map(function (v) { return names[v] || v; }).join(', ') + ' · ' + drawn + ' ' + tr('veg_status_trees', 'träd'));
        else if (late.length && !drawn) setStatus(tr('veg_status_loading', 'Laddar trädmodeller…'));
        else setStatus(drawn + ' ' + tr('veg_status_trees', 'träd'));
    }

    function schedule(ms) {
        if (timer) clearTimeout(timer);
        tries = 0;
        timer = setTimeout(build, ms === undefined ? 300 : ms);
    }

    // ---- settings ----------------------------------------------------------------------------------------------------------------------
    function holes() { return (typeof root.courseHolesRef === 'function' ? root.courseHolesRef() : root.courseHoles) || []; }
    // undo: false when the caller has made the undo step itself (a ready-made surrounding is one step for sides, trees and mountains)
    function save(undo, ob) {
        const hs = holes();
        // the holes still hold the setting from before this change (a slider only shows it while it is dragged), so the step is taken now
        if (undo !== false && typeof root.saveUndoState === 'function') root.saveUndoState();
        const own = undo !== false && !ob;   // a change to the belt itself (not the plate's OB trees): no longer the ready-made surrounding it was
        if (own && root.surroundConfig) root.surroundConfig.set = 'custom';
        hs.forEach(function (h) {
            if (!h) return;
            h.surroundVeg = clone(cfg);   // one setting for the whole plate, like the ground colours
            if (own && h.surroundConfig) h.surroundConfig.set = 'custom';
        });
        root._editRev = (root._editRev || 0) + 1;
        if (typeof root.saveLevel === 'function') root.saveLevel(false, true);
    }
    function sanitize(c) {
        const out = clone(DEFAULT);
        if (!c || typeof c !== 'object') return out;
        SIDES.forEach(function (s) { if (c.sides && VEG.indexOf(c.sides[s]) >= 0) out.sides[s] = c.sides[s]; });
        if (isFinite(c.density)) out.density = Math.max(0, Math.min(3, +c.density));
        if (isFinite(c.depth)) out.depth = Math.max(40, Math.min(700, +c.depth));
        if (Array.isArray(c.custom)) out.custom = c.custom.filter(function (t) { return typeof t === 'string'; }).slice(0, 8);
        if (isFinite(c.seed)) out.seed = c.seed | 0;
        if (VEG.indexOf(c.ob) >= 0) out.ob = c.ob;
        // a course drawn on the map (tools/course-land/nature.js round): its kinds of tree, most of them first, how big they are of the size they come in, and the tree of the back row
        if (c.grow && typeof c.grow === 'object') {
            const sizes = {}; Object.keys(c.grow.sizes || {}).slice(0, 12).forEach(function (t) { const s = +c.grow.sizes[t]; if (/^[a-z0-9_]{1,40}$/.test(t) && s > 0) sizes[t] = Math.max(0.3, Math.min(3, s)); });
            out.grow = { kinds: (Array.isArray(c.grow.kinds) ? c.grow.kinds : []).filter(function (t) { return typeof t === 'string' && /^[a-z0-9_]{1,40}$/.test(t); }).slice(0, 8), sizes: sizes, back: typeof c.grow.back === 'string' ? c.grow.back.slice(0, 40) : undefined };
        }
        return out;
    }
    // the plate's setting from the holes (the first hole that has one), else the default (all sides AUTO)
    function restore() {
        let found = null;
        holes().forEach(function (h) { if (!found && h && h.surroundVeg) found = h.surroundVeg; });
        cfg = sanitize(found);
        syncUI();
        schedule(0);
    }

    function syncUI() {
        if (typeof document === 'undefined') return;
        SIDES.forEach(function (s) { const el = document.getElementById('veg-' + s); if (el) el.value = cfg.sides[s]; });
        const ob = document.getElementById('veg-OB'); if (ob) ob.value = cfg.ob;
        const d = document.getElementById('veg-density'), dv = document.getElementById('veg-density-val');
        if (d) d.value = cfg.density; if (dv) dv.textContent = Math.round(cfg.density * 100) + '%';
        const p = document.getElementById('veg-depth'), pv = document.getElementById('veg-depth-val');
        if (p) p.value = cfg.depth; if (pv) pv.textContent = Math.round(cfg.depth) + ' m';
        renderCustomList();
        if (lastStatus) setStatus(lastStatus);
    }
    function renderCustomList() {
        const box = typeof document !== 'undefined' && document.getElementById('veg-custom-list');
        if (!box) return;
        const any = SIDES.some(function (s) { return cfg.sides[s] === 'CUSTOM'; }) || cfg.ob === 'CUSTOM';
        box.style.display = any ? 'grid' : 'none';
        if (!any) return;
        const list = types('TREES').concat(types('PLANTS'));
        box.innerHTML = '';
        list.forEach(function (t) {
            const on = cfg.custom.indexOf(t) >= 0;
            const b = document.createElement('button');
            b.type = 'button'; b.textContent = (reg(t).icon || '🌳') + ' ' + nameOf(t).slice(0, 18);
            b.setAttribute('data-type', t);
            b.style.cssText = 'border:none; border-radius:6px; padding:5px 4px; font-size:9px; font-weight:bold; cursor:pointer; text-align:left; overflow:hidden; white-space:nowrap; ' +
                (on ? 'background:#4ade80; color:#0f172a;' : 'background:#334155; color:#94a3b8;');
            b.onclick = function () { api.toggleCustom(t); };
            box.appendChild(b);
        });
        if (!list.length) box.textContent = tr('veg_custom_empty', 'Inga träd eller växter i biblioteket.');
    }

    const api = {
        SIDES: SIDES, VEG: VEG,
        config: function () { return clone(cfg); },
        vegOf: vegOf, poolFor: poolFor, sideAt: sideAt, toonWorld: toonWorld, grove: grove, clumpPick: clumpPick, backRowType: backRowType,
        meshes: function () { return meshes.slice(); },
        count: function () { let c = 0; meshes.forEach(function (m) { const u = m.userData.surroundVeg; if (!u.top && !u.shadow) c += m.count; }); return c; },
        status: function () { return lastStatus; },
        setSide: function (side, veg) {
            if ((SIDES.indexOf(side) < 0 && side !== 'OB') || VEG.indexOf(veg) < 0) return;
            if (side === 'OB') cfg.ob = veg; else cfg.sides[side] = veg;
            save(true, side === 'OB'); renderCustomList(); schedule();
        },
        // the four sides at once ({ N: 'AUTO', ... }), without an undo step of their own: a ready-made surrounding
        setSides: function (sides) {
            SIDES.forEach(function (s) { if (VEG.indexOf(sides[s]) >= 0) cfg.sides[s] = sides[s]; });
            save(false); syncUI(); schedule();
        },
        // a mountain was placed, moved, taken away or has its outline now: the belt is grown again when that touches it (backdrop.js asks)
        figuresChanged: function () { if (!timer && readFigures().sig !== figureSig) schedule(); },
        spots: function () { return spots; }, spotsVersion: function () { return spotsVer; },
        // the OB trees show in play and test mode only; entering play also grows them again (the OB paint and the ground may have changed)
        modeChanged: function () {
            const on = playing();
            meshes.forEach(function (m) { if (m.userData.surroundVeg.side === 'OB') m.visible = on; });
            if (on && cfg.ob !== 'NONE') schedule(0);
        },
        // each frame (arcade.html updatePropLod): the lying cards show only where the camera at cp looks down at one steeply enough
        // (canShow: lyingCardsCanShow); the OB trees' only in play and test, as the rest of them
        updateLying: function (cp, canShow) {
            const on = playing();
            meshes.forEach(function (m) {
                const u = m.userData.surroundVeg;
                if (!u.top) return;
                const base = u.side !== 'OB' || on, v = base && (!u.box || canShow(u.box, cp));
                u.camHidden = base && !v;
                if (m.visible !== v) m.visible = v;
            });
        },
        // the lying cards hidden only because the main camera is low (the minimap, from above, shows them: arcade.html withFullProps)
        lyingHidden: function () { return meshes.filter(function (m) { return m.userData.surroundVeg.top && m.userData.surroundVeg.camHidden; }); },
        obClear: function (x, z) { return obClear(x, z, ((root.G && root.G.TERRAIN_SIZE) || root.TERRAIN_SIZE || 600) / 2); },
        // round a course drawn on the map, as its nature says (sanitize): { density, kinds, sizes, back }; null: as any other course. Put on the
        // holes without an undo step and without a save: the one who builds the plate does both (arcade-osm-import.js)
        setGrow: function (g) {
            if (!g && !cfg.grow) return;
            cfg = sanitize(Object.assign(clone(cfg), { density: g && g.density != null ? g.density : 1, grow: g || undefined }));
            holes().forEach(function (h) { if (h) h.surroundVeg = clone(cfg); }); syncUI(); schedule();
        },
        setDensity: function (v, done) { cfg.density = Math.max(0, Math.min(3, +v)); syncUI(); if (done !== false) { save(); schedule(); } },
        setDepth: function (v, done) { cfg.depth = Math.max(40, Math.min(700, +v)); syncUI(); if (done !== false) { save(); schedule(); } },
        toggleCustom: function (t) { const i = cfg.custom.indexOf(t); if (i >= 0) cfg.custom.splice(i, 1); else if (cfg.custom.length < 8) cfg.custom.push(t); save(); renderCustomList(); schedule(); },
        reseed: function () { cfg.seed = ((cfg.seed || 1) * 16807 + 11) % 2147483647; save(); schedule(); },
        // the automatic graphics level thins the trees (0.3-1) without touching the saved density; grows them again when it changes
        setAutoScale: function (f) { f = Math.max(0.3, Math.min(1, +f || 1)); if (f === autoScale) return; autoScale = f; schedule(); },
        autoScale: function () { return autoScale; },
        // what the blueprint plants along a hole (hole-generator.js plantTrees): the forest the plate grows around it, in the desert
        // its cacti and palms, on the moon its crags; in the dunes of a links land bushes (a links has no trees)
        holeTreePool: function () {
            const SL = root.SurroundLand, W = root.CourseWorlds && root.CourseWorlds.here();   // (a world's plate says if it is open: its dunes, its cliff)
            const heath = SL && (SL.kind() === 'links' || (W && W.plate.bare)) && !moonBiome() && !desertBiome() ? poolFor('HEATH') : [];
            return heath.length ? heath : poolFor(desertBiome() ? 'DESERT' : 'FOREST');
        },
        restore: restore, schedule: schedule, build: build, clear: clear
    };
    root.SurroundVeg = api;
})(typeof window !== 'undefined' ? window : globalThis);
