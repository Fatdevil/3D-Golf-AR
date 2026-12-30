/**
 * arcade-landcover.js: the surroundings painted from the map round a real course.
 *
 * A plate built from OpenStreetMap (arcade-osm-import.js) carries what really lies round it: plate.surround from the converter
 * (tools/osm-course/landcover.js), a grid of 2.4 km a side at 5 m a cell, centred on the plate, of land cover classes (sea, sand, dunes,
 * grass, fairway, green, forest, farmland, town, road, building, water), packed as runs of bytes in base64. Here it becomes two textures
 * the surroundings' shader (arcade.html surroundMat) reads: the colour of each cell (from the biome's palette, so it follows the plate's
 * colours) and its kind (sea: drawn as the sea; grass: the plate's painted grass on it). Beyond the grid and where the map has nothing,
 * the four side colours are shown as before; the grid fades into them over its last 150 m. The belt of trees round the plate
 * (arcade-surround-veg.js) grows only where the map has woods (and a few trees in the scrub and the town's gardens): LandCover.at.
 *
 * With plate.surround.relief the ground round the plate has its real heights too (arcade-surround-ground.js).
 *
 * Saved with the course (arcade-save.js theme_data.landCover) and read back when it is opened (arcade-load.js), like its map credit.
 */
(function (root) {
    'use strict';
    const NAMES = ['unknown', 'sea', 'sand', 'dune', 'grass', 'fairway', 'green', 'forest', 'farm', 'town', 'road', 'building', 'water', 'deep', 'hollow', 'rock'];   // deep, hollow, rock: only in a land made here (arcade-surround-land.js)
    const K = {}; NAMES.forEach(function (n, i) { K[n] = i; });
    const MAX_N = 1024;
    // the colour of a class: a key of the biome's palette, or a colour of its own (the town and its roads have no key there)
    const COLOR = {
        sea: 'oceanColor', sand: 'wasteColor', dune: 'linksColor', grass: 'roughColor', fairway: 'fairwayColor', green: 'greenColor',
        forest: ['fescueColor', 0.82], farm: ['linksColor', 1.08], town: '#7c9452', road: '#75726b', building: '#85706a', water: 'waterColor', deep: 'fescueColor', hollow: 'roughColor', rock: '#7d766b', bunker: 'bunkerColor'
    };
    // how much of the plate's painted grass a class gets (the shader's sGrass: 1 rough, 0.6 deep rough)
    const GRASS = { dune: 0.6, grass: 1, fairway: 1, green: 1, forest: 0.6, farm: 0.4, town: 0.75, deep: 0.6, hollow: 0.5 };
    // the town's ground is gardens: lawns, flower beds and bare earth (the shader's garden flag, flag.b)
    const GARDEN = { town: 1 };
    // the trees of the belt: a share of the forest's, by class (none elsewhere)
    const TREES = { forest: 1, dune: 0.12, town: 0.07, grass: 0.015 };   // the gardens' own trees: arcade-gardens.js

    let cur = null;          // { n, step, extent, cover (base64), ground, veg } as saved
    let cls = null;          // Uint8Array n*n, row 0 the north (-z)
    let colorTex = null, flagTex = null;

    function decode(b64, size) {
        const bin = root.atob(b64), out = new Uint8Array(size);
        let o = 0;
        for (let i = 0; i + 1 < bin.length && o < size; i += 2) {
            const v = bin.charCodeAt(i), n = bin.charCodeAt(i + 1);
            out.fill(v, o, Math.min(size, o + n)); o += n;
        }
        return out;
    }
    // a land made round a new course (arcade-surround-land.js, { made: true, n, step, extent, cells, relief }): shown the same way, but not
    // saved (its recipe is), and not a plate from the map (real)
    function real() { return !!cur && !cur.made; }
    // what is kept with the course: the grid and its sides only, checked (it is read back on every device that plays it)
    function clean(s) {
        if (!s || typeof s !== 'object') return null;
        const n = Math.round(+s.n), step = +s.step, extent = +s.extent;
        if (!(n > 1 && n <= MAX_N) || !(step > 0) || !(extent > 0) || Math.abs(n * step - extent) > step || typeof s.cover !== 'string' || s.cover.length > 4 * n * n) return null;
        const keys = /^(oceanColor|wasteColor|linksColor|roughColor|fescueColor|waterColor)$/, vegs = /^(FOREST|NONE|AUTO)$/;
        const side = function (o, re) { const r = {}; ['N', 'E', 'S', 'W'].forEach(function (k) { r[k] = o && typeof o[k] === 'string' && re.test(o[k]) ? o[k] : null; }); return r; };
        const out = { n: n, step: step, extent: extent, cover: s.cover.replace(/[^A-Za-z0-9+/=]/g, ''), ground: side(s.ground, keys), veg: side(s.veg, vegs) };
        // the ground's real heights round the plate (arcade-surround-ground.js checks them)
        const rel = root.SurroundGround ? root.SurroundGround.clean(s.relief, extent) : null;
        if (rel) out.relief = rel;
        return out;
    }
    function hex(c) { return new root.THREE.Color(parseInt(String(c).replace('#', '0x'))); }
    function colorOf(name) {
        const cfg = (root.ColourPlan ? root.ColourPlan.shown(root.CURRENT_BIOME_CONFIG) : root.CURRENT_BIOME_CONFIG) || {}, spec = COLOR[name];
        let key = spec, mul = 1;
        if (Array.isArray(spec)) { key = spec[0]; mul = spec[1]; }
        let c;
        if (/^#/.test(key)) c = hex(key);
        else if (cfg[key]) c = hex(cfg[key]);
        else if (key === 'oceanColor') c = hex(cfg.waterColor || '#38bdf8').lerp(hex('#0f172a'), 0.5);
        else c = hex('#4c7d32');
        return c.multiplyScalar(mul);
    }
    // a new winter plate starts as snow (its deep rough, arcade-load.js plateStartKey); one that was given its winter later keeps its green
    // rough. Which of the two the plate has most of says how the land round it looks (its edge alone may be sea and links from end to end)
    let snowNow = false;
    function snowy() {
        if (!/^(WINTER|SNOW)$/.test(String(root.ACTIVE_BIOME || ''))) return false;
        const M = root.SurfaceMap;
        let rough = 0, deep = 0;
        if (M && M.typeAt) for (let y = 32; y < M.SIZE; y += 64) for (let x = 32; x < M.SIZE; x += 64) {
            const t = M.typeAt(x, y);
            if (t === 'ROUGH') rough++; else if (t === 'DEEP ROUGH') deep++;
        }
        return deep >= rough;
    }
    function air(made) { if (root.FogAir) root.FogAir.x = made ? 1 : 0; }   // a made land is seen through thinner air (arcade-painted-depth.js)
    // the textures from the grid: colour (alpha: the map has something there) and kind (r: sea, g: grass, b: gardens)
    function paint(skipGround) {
        const THREE = root.THREE, mat = root.surroundMat;
        if (!THREE || !mat || !mat.userData.landRect) return false;
        if (!cur || !cls) { mat.userData.landRect.value.w = 0; air(false); return true; }
        const n = cur.n, col = new Uint8Array(n * n * 4), flag = new Uint8Array(n * n * 4);
        const snow = snowNow = !!cur.made && snowy();   // the grass of a made land is snow when the plate is
        const pal = NAMES.map(function (nm, i) {
            if (!i) return [0, 0, 0, 0];
            const c = colorOf(snow && (nm === 'grass' || nm === 'hollow') ? 'deep' : nm);
            if (cur.made && nm === 'sand') c.lerp(colorOf('bunker'), 0.55);     // a dry white beach against the straw
            if (cur.made && nm === 'hollow' && !snow) c.lerp(colorOf('dune'), 0.62);     // greener grass down between the dunes
            return [Math.round(Math.min(1, c.r) * 255), Math.round(Math.min(1, c.g) * 255), Math.round(Math.min(1, c.b) * 255), 255];
        });
        const fl = NAMES.map(function (nm) { return [nm === 'sea' ? 255 : 0, Math.round((cur.made && nm === 'dune' ? 0 : GRASS[nm] || 0) * 255), Math.round((GARDEN[nm] || 0) * 255), cur.made && nm === 'dune' ? 0 : 255]; });
        for (let k = 0; k < n * n; k++) {
            const v = cls[k] < NAMES.length ? cls[k] : 0, p = pal[v], f = fl[v];
            col[k * 4] = p[0]; col[k * 4 + 1] = p[1]; col[k * 4 + 2] = p[2]; col[k * 4 + 3] = p[3];
            flag[k * 4] = f[0]; flag[k * 4 + 1] = f[1]; flag[k * 4 + 2] = f[2]; flag[k * 4 + 3] = f[3];
        }
        const tex = function (old, data) {
            if (old && old.image && old.image.width === n) { old.image.data = data; old.needsUpdate = true; return old; }
            if (old) old.dispose();
            const t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
            t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter; t.generateMipmaps = false;
            t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
            t.needsUpdate = true;
            return t;
        };
        colorTex = tex(colorTex, col); flagTex = tex(flagTex, flag);
        mat.userData.landTex.value = colorTex;
        mat.userData.landFlag.value = flagTex;
        mat.userData.landRect.value.set(-cur.extent / 2, -cur.extent / 2, cur.extent, cur.made ? 2 : 1);
        air(cur.made);
        // the ground beyond lies under the plate's water where the map has sea round it (as a sea side does: arcade.html applySurroundColors)
        if (root.surroundPlane && hasSea() && !cur.made) root.surroundPlane.position.y = -0.6;
        if (root.SurroundGround && !skipGround) root.SurroundGround.refresh();   // its sea and land follow the kinds
        return true;
    }
    function hasSea() { if (!cls) return false; for (let k = 0; k < cls.length; k += 7) if (cls[k] === K.sea) return true; return false; }

    // the class at world x, z (null outside the grid or where the map has nothing)
    function at(x, z) {
        if (!cur || !cls) return null;
        const c = Math.floor((x + cur.extent / 2) / cur.step), r = Math.floor((z + cur.extent / 2) / cur.step);
        if (c < 0 || r < 0 || c >= cur.n || r >= cur.n) return null;
        const v = cls[r * cur.n + c];
        return v ? NAMES[v] || null : null;
    }
    // the share of the forest's trees the belt keeps at x, z: undefined where the map has nothing (the side's own setting applies there)
    function trees(x, z) { const nm = at(x, z); return nm == null ? undefined : (TREES[nm] || 0); }

    // set (from the converter's plate.surround, or as saved), or clear with null. apply: also set the four sides and their trees from it
    // (a new plate from the map; a saved plate keeps the sides it was saved with)
    function set(s, apply) {
        const made = !!(s && s.made);
        if (s && !made) [root.surroundConfig].concat((root.courseHoles || []).map(function (h) { return h && h.surroundConfig; })).forEach(function (c) { if (c) delete c.land; });   // the map's land lies there now
        cur = made ? s : clean(s);
        cls = made ? s.cells : (cur ? decode(cur.cover, cur.n * cur.n) : null);
        root._landCover = cur && !made ? cur : undefined;   // saved with the course (arcade-save.js theme_data.landCover)
        // the ground round the plate at its real heights, before the trees are set on it (arcade-surround-ground.js)
        if (root.SurroundGround) root.SurroundGround.set(cur && cur.relief ? cur.relief : null, cur ? cur.extent : 0);
        if (cur && apply) {
            const sc = root.surroundConfig || (root.surroundConfig = {});
            ['N', 'E', 'S', 'W'].forEach(function (k) { if (cur.ground[k]) sc[k] = cur.ground[k]; });
            (root.courseHoles || []).forEach(function (h) { if (h) h.surroundConfig = Object.assign({}, sc); });
            // the trees of each side (beyond the map) on the holes, read back by the belt (one setting for the plate; saved with it)
            if (root.SurroundVeg && typeof root.SurroundVeg.config === 'function') {
                const vc = root.SurroundVeg.config();
                ['N', 'E', 'S', 'W'].forEach(function (k) { if (cur.veg[k]) vc.sides[k] = cur.veg[k]; });
                (root.courseHoles || []).forEach(function (h) { if (h) h.surroundVeg = JSON.parse(JSON.stringify(vc)); });
                if (typeof root.SurroundVeg.restore === 'function') root.SurroundVeg.restore();
            }
            if (typeof root.applySurroundColors === 'function') root.applySurroundColors();
        }
        if (!paint(made)) {
            // the surroundings are not set up yet: paint when they are
            let tries = 0;
            const again = function () { if (paint() || ++tries > 40) return; setTimeout(again, 250); };
            setTimeout(again, 250);
        }
        if (root.SurroundVeg && typeof root.SurroundVeg.schedule === 'function') root.SurroundVeg.schedule();
        return cur;
    }

    root.LandCover = {
        snowy: snowy, snowStale: function () { return !!cur && !!cur.made && snowy() !== snowNow; },
        set: set, get: function () { return cur; }, active: function () { return !!cur; }, at: at, trees: trees,
        real: real, made: function () { return !!cur && !!cur.made; },
        refresh: function () { return paint(); }, clean: clean, hasSea: hasSea, NAMES: NAMES
    };
})(typeof window !== 'undefined' ? window : globalThis);
