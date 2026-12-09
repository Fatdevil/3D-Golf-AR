// The drawn water's shared rules, without a browser (window.WaterCore; module.exports in node). Used by arcade.html (arcade-water.js) and
// arcade_mobile.html, so the two pages agree on where the water is.
//   - The water layer (terrain_heightmap.water, window.waterData) holds the water surface's height per terrain grid point, -99 where there is none.
//   - A point is water when its nearest grid point has a surface and the ground there is below it + 0.1 m (localGetTerrainAt).
//   - The water picture (the mask) fills the cell around each wet grid point: half a grid step each way, the same cell the nearest-point
//     lookup gives it. Before 2026-12 the picture's cell ran from -0.5 to +1.5 steps, so the water showed about 1 m further out on two sides
//     than the ball found it.
(function (root) {
    'use strict';

    const NONE = -90;      // below this there is no water (the layer stores -99)
    const MARGIN = 0.1;    // the ground counts as under water up to 0.1 m above the surface

    function hasWater(level) { return typeof level === 'number' && level > NONE; }

    // the ground at height `ground` is under water with the surface `level` (null / -99: no water)
    function isUnder(ground, level) { return hasWater(level) && ground < level + MARGIN; }

    // The pixels [start, end) a wet grid point g (0..segs) covers in a picture of lr pixels, along one axis: its cell, centred on it.
    function cellSpan(g, segs, lr) {
        const pps = lr / segs;
        return [Math.max(0, Math.floor((g - 0.5) * pps)), Math.min(lr, Math.ceil((g + 0.5) * pps))];
    }

    // The nearest grid point of a world position (x, z: three.js scene coordinates, the plate centred on 0), as an index into the layer.
    function indexAt(x, z, segs, size) {
        const half = size / 2, step = size / segs;
        const gx = Math.max(0, Math.min(segs, Math.round((x + half) / step)));
        const gz = Math.max(0, Math.min(segs, Math.round((z + half) / step)));
        return gz * (segs + 1) + gx;
    }

    // A lookup over a water layer: levelAt(x, z) is the surface at the nearest grid point, or null. Returns null when the layer has no water.
    function createLookup(water, segs, size) {
        if (!water || !(segs > 0) || !(size > 0) || water.length < (segs + 1) * (segs + 1)) return null;
        let any = false;
        for (let i = 0; i < water.length; i++) if (water[i] > NONE) { any = true; break; }
        if (!any) return null;
        return {
            levelAt: function (x, z) {
                const v = water[indexAt(x, z, segs, size)];
                return v > NONE ? v : null;
            }
        };
    }

    // The water picture as RGBA bytes (lr × lr): white and opaque where there is water, black and opaque elsewhere (the alpha mask reads
    // the colour). wetAt(i) says whether grid point i is wet. Rows follow the grid's z, columns its x, like the painted map.
    function paintMask(lr, segs, wetAt, out) {
        const data = out || new Uint8ClampedArray(lr * lr * 4);
        for (let j = 0; j < data.length; j += 4) { data[j] = 0; data[j + 1] = 0; data[j + 2] = 0; data[j + 3] = 255; }
        const n = (segs + 1) * (segs + 1);
        for (let i = 0; i < n; i++) {
            if (!wetAt(i)) continue;
            const sx = cellSpan(i % (segs + 1), segs, lr), sz = cellSpan(Math.floor(i / (segs + 1)), segs, lr);
            for (let y = sz[0]; y < sz[1]; y++) {
                const row = y * lr * 4;
                for (let x = sx[0]; x < sx[1]; x++) { const k = row + x * 4; data[k] = 255; data[k + 1] = 255; data[k + 2] = 255; }
            }
        }
        return data;
    }

    // The ponds' levels: each distinct surface height with the centre of its wet points (x, z in the scene) and how many there are.
    // The mirror (arcade-water.js) reflects in the level of the pond in view, not in the water-level slider's value.
    function levels(water, segs, size, wetAt) {
        const half = size / 2, step = size / segs, by = new Map();
        for (let i = 0; i < water.length; i++) {
            const v = water[i];
            if (!(v > NONE) || (wetAt && !wetAt(i))) continue;
            const key = Math.round(v * 100);
            let e = by.get(key);
            if (!e) { e = { level: v, x: 0, z: 0, n: 0 }; by.set(key, e); }
            e.x += -half + (i % (segs + 1)) * step;
            e.z += -half + Math.floor(i / (segs + 1)) * step;
            e.n++;
        }
        return Array.from(by.values()).map(function (e) { return { level: e.level, x: e.x / e.n, z: e.z / e.n, n: e.n }; });
    }

    // The level to mirror in when the camera looks at the point (x, z): the pond whose centre is nearest, big ponds a little favoured.
    function levelNear(list, x, z, fallback) {
        let best = null, bestD = Infinity;
        for (const e of list || []) {
            const d = Math.hypot(e.x - x, e.z - z) / (1 + Math.sqrt(e.n) * 0.01);
            if (d < bestD) { bestD = d; best = e; }
        }
        return best ? best.level : fallback;
    }

    const api = { NONE: NONE, MARGIN: MARGIN, hasWater: hasWater, isUnder: isUnder, cellSpan: cellSpan, indexAt: indexAt,
                  createLookup: createLookup, paintMask: paintMask, levels: levels, levelNear: levelNear };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.WaterCore = api;
})(typeof window !== 'undefined' ? window : this);
