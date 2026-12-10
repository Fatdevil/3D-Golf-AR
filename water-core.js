// The drawn water's shared rules, without a browser (window.WaterCore; module.exports in node). Used by arcade.html (arcade-water.js) and
// arcade_mobile.html, so the two pages agree on where the water is.
//   - The water layer (terrain_heightmap.water, window.waterData) holds the water surface's height per terrain grid point, -99 where there is none.
//   - A grid point is wet when it has a surface and the ground at the point is below it + 0.1 m.
//   - A position is water when the wetness there, the four surrounding grid points' wet flags interpolated (bilinear), is at least one half,
//     and the ground at the position is below the surface + 0.1 m (sample + isWaterAt: localGetTerrainAt, physicsTerrainAt, the phone page).
//   - The water picture (the mask) is that same interpolation: one pixel per grid point, its centre on the point (maskPlacement), scaled up
//     smoothly (bilinear). The water mesh is cut at one half (alphaTest 0.5), so the water shows exactly where the ball finds it.
//     Before 2026-12 the mesh was cut at 0.05 of a blurred picture whose cells ran from -0.5 to +1.5 grid steps: the water showed up to
//     1.8 m further out than the ball found it.
(function (root) {
    'use strict';

    const NONE = -90;      // below this there is no water (the layer stores -99)
    const MARGIN = 0.1;    // the ground counts as under water up to 0.1 m above the surface

    function hasWater(level) { return typeof level === 'number' && level > NONE; }

    // the ground at height `ground` is under water with the surface `level` (null / -99: no water)
    function isUnder(ground, level) { return hasWater(level) && ground < level + MARGIN; }

    // The wetness at a world position (x, z: scene coordinates, the plate centred on 0): the wet flags of the four surrounding grid points
    // interpolated, and the surface there (the wet corners' levels, weighted the same way; null when no corner is wet).
    // wetAt(i): grid point i is wet; levelOf(i): its surface.
    function sample(x, z, segs, size, wetAt, levelOf) {
        const half = size / 2, step = size / segs, row = segs + 1;
        const fx = Math.max(0, Math.min(segs, (x + half) / step)), fz = Math.max(0, Math.min(segs, (z + half) / step));
        const ix = Math.min(segs - 1, Math.floor(fx)), iz = Math.min(segs - 1, Math.floor(fz));
        const tx = fx - ix, tz = fz - iz, i0 = iz * row + ix;
        const idx = [i0, i0 + 1, i0 + row, i0 + row + 1], wt = [(1 - tx) * (1 - tz), tx * (1 - tz), (1 - tx) * tz, tx * tz];
        let wet = 0, lv = 0;
        for (let k = 0; k < 4; k++) {
            if (wt[k] > 0 && wetAt(idx[k])) { wet += wt[k]; lv += levelOf(idx[k]) * wt[k]; }
        }
        return { wet: wet, level: wet > 0 ? lv / wet : null };
    }

    // a sampled position is water: at least half wet, and the ground at the position (groundY) is under the surface + 0.1 m
    function isWaterAt(s, groundY) { return !!s && s.wet >= 0.5 && s.level !== null && groundY < s.level + MARGIN; }

    // Where a picture of (segs + 1)² pixels, one per grid point, goes on a canvas of px × px covering the plate, so that each pixel's centre
    // lands on its grid point: drawn with bilinear smoothing, the canvas then holds the interpolated wetness (sample) everywhere.
    function maskPlacement(segs, px) {
        const s = px / segs;
        return { dx: -0.5 * s, dy: -0.5 * s, dw: (segs + 1) * s, dh: (segs + 1) * s };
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

    // The distance (in grid steps) from each grid point to the nearest wet one, up to maxSteps (beyond: Infinity); 0 on a wet point.
    // Two passes of a chamfer transform over the 8 neighbours (steps of 1 and √2): within a few per cent of the straight distance.
    // box (optional, {x0, x1, z0, z1} in grid points, inclusive): only that part is worked out (the water's bounds widened by maxSteps,
    // see wetBounds); every point outside it is Infinity. The water is usually a few ponds on the plate: the whole grid cost 4 times more.
    function distanceToWet(segs, wetAt, maxSteps, box) {
        const row = segs + 1, n = row * row, d = new Float32Array(n), D = Math.SQRT2;
        const X0 = box ? Math.max(0, box.x0) : 0, X1 = box ? Math.min(segs, box.x1) : segs, Z0 = box ? Math.max(0, box.z0) : 0, Z1 = box ? Math.min(segs, box.z1) : segs;
        d.fill(Infinity);
        if (X0 > X1 || Z0 > Z1) return d;
        for (let z = Z0; z <= Z1; z++) for (let x = X0; x <= X1; x++) { const i = z * row + x; if (wetAt(i)) d[i] = 0; }
        for (let z = Z0; z <= Z1; z++) {
            for (let x = X0; x <= X1; x++) {
                const i = z * row + x;
                let v = d[i];
                if (v === 0) continue;
                if (x > X0) v = Math.min(v, d[i - 1] + 1);
                if (z > Z0) {
                    v = Math.min(v, d[i - row] + 1);
                    if (x > X0) v = Math.min(v, d[i - row - 1] + D);
                    if (x < X1) v = Math.min(v, d[i - row + 1] + D);
                }
                d[i] = v;
            }
        }
        for (let z = Z1; z >= Z0; z--) {
            for (let x = X1; x >= X0; x--) {
                const i = z * row + x;
                let v = d[i];
                if (v === 0) continue;
                if (x < X1) v = Math.min(v, d[i + 1] + 1);
                if (z < Z1) {
                    v = Math.min(v, d[i + row] + 1);
                    if (x < X1) v = Math.min(v, d[i + row + 1] + D);
                    if (x > X0) v = Math.min(v, d[i + row - 1] + D);
                }
                d[i] = v > maxSteps ? Infinity : v;
            }
        }
        return d;
    }

    // The grid points' bounds of the wet points, widened by `pad` points ({x0, x1, z0, z1}), or null when nothing is wet.
    function wetBounds(segs, wetAt, pad) {
        const row = segs + 1;
        let x0 = row, x1 = -1, z0 = row, z1 = -1;
        for (let z = 0; z <= segs; z++) {
            const base = z * row;
            for (let x = 0; x <= segs; x++) {
                if (!wetAt(base + x)) continue;
                if (x < x0) x0 = x; if (x > x1) x1 = x;
                if (z < z0) z0 = z; if (z > z1) z1 = z;
            }
        }
        if (x1 < 0) return null;
        pad = pad || 0;
        return { x0: Math.max(0, x0 - pad), x1: Math.min(segs, x1 + pad), z0: Math.max(0, z0 - pad), z1: Math.min(segs, z1 + pad) };
    }

    // The shore band's widths (m) in the water tool, and the reach the band is encoded with (the picture's red, shoreField): 1.5 m past the
    // widest band, so the field is not cut off at 0 inside the last grid cell a band ends in (that made the band's edge 0.2 m short). The
    // same for every width, so a new width only moves the shader's limits; the picture stays.
    const SHORE_WIDTHS = { NARROW: 0.5, MEDIUM: 1.0, WIDE: 2.0 };
    const SHORE_REACH = 3.5;
    function shoreReach() { return SHORE_REACH; }
    // the red value at `width` m from the water's edge: the grass keeps out of the band where red is above it (terrain-shells.js uShoreCut)
    function shoreCut(width) { return 0.5 * (1 - Math.max(0, Math.min(SHORE_REACH, width)) / SHORE_REACH); }

    // The shore field in the picture's red, per grid point: 1 on a wet point; on a dry one 0.5 at the water's edge (half a step from the
    // nearest wet point), falling linearly to 0 at `reach` m from the edge. Scaled up bilinearly, it gives the ground shader the distance
    // to the water's edge (shoreDistance), and the grass keeps out where red is above shoreCut(width).
    function shoreField(distSteps, step, reach) {
        const out = new Float32Array(distSteps.length);
        for (let i = 0; i < out.length; i++) {
            const g = distSteps[i];
            if (g === 0) { out[i] = 1; continue; }
            if (g === Infinity) continue;
            out[i] = 0.5 * Math.max(0, 1 - (g * step - 0.5 * step) / reach);
        }
        return out;
    }

    // The inverse, as the ground shader reads it: the distance (m) from the water's edge at a position, from the picture's green (wetness)
    // and red (shore field) there. Null under the water (wetness from one half).
    function shoreDistance(green, red, reach, step) {
        if (green >= 0.5) return null;
        if (green > 0) return (0.5 - green) * step;
        return (1 - red * 2) * reach;
    }

    // Damping of the wind's waves at each vertex of the water mesh (wsegs × wsegs over the plate): 0 at the shore, 1 from `reach` m out.
    // The waves move the surface up and down; at the shore that moved the line where water meets the ground (the edge "pumped").
    function waveDamp(wsegs, segs, size, wetAt, reach) {
        const step = size / segs, wstep = size / wsegs, row = segs + 1, r = Math.ceil(reach / step);
        const out = new Float32Array((wsegs + 1) * (wsegs + 1));
        for (let wz = 0; wz <= wsegs; wz++) {
            for (let wx = 0; wx <= wsegs; wx++) {
                const gx = Math.round(wx * wstep / step), gz = Math.round(wz * wstep / step);
                if (!wetAt(gz * row + gx)) continue;
                let best = reach;
                for (let dz = -r; dz <= r; dz++) {
                    const z = gz + dz;
                    if (z < 0 || z > segs) continue;
                    for (let dx = -r; dx <= r; dx++) {
                        const x = gx + dx;
                        if (x < 0 || x > segs) continue;
                        const d = Math.hypot(dx, dz) * step;
                        if (d < best && !wetAt(z * row + x)) best = d;
                    }
                }
                out[wz * (wsegs + 1) + wx] = best / reach;
            }
        }
        return out;
    }

    // THE POND'S SHAPE (2026-12): the height the water tool digs a ground point toward, so a pond gets a soft bowl and gentle banks instead
    // of a flat bottom 2.5 m down behind a sheer wall at the brush's edge (the old dig moved every point 30 % a frame toward that bottom,
    // the brush's softness only set how fast, so holding it dug a pit). d: the point's distance from the stroke (m), radius: the brush's,
    // level: the water's surface, ground: the point's height now, reach: how far the bank runs out past the water's edge (pondReach).
    //   inside the water's edge (POND_EDGE of the radius): a bowl, POND_DEPTH deep in the middle, shallow toward the edge (smoothstep)
    //   outside it: a bank rising POND_SLOPE (1 in 5) from the water's level; over the last 30 % of the reach it eases into the ground,
    //   so it never ends in a step
    // The tool only lowers the ground toward this (never raises it), so holding the brush or going over a pond again does not dig deeper.
    const POND_EDGE = 0.85, POND_DEPTH = 1.5, POND_SLOPE = 0.2, POND_REACH_MIN = 3, POND_REACH_MAX = 30;
    function smooth01(t) { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); }
    function pondTarget(d, radius, level, ground, reach) {
        const re = radius * POND_EDGE;
        if (d <= re) return Math.min(ground, level - POND_DEPTH * (1 - smooth01(d / re)));
        const out = d - re;
        if (out >= reach) return ground;
        const bank = level + out * POND_SLOPE;
        const ease = smooth01((out / reach - 0.7) / 0.3);
        return Math.min(ground, bank + (ground - bank) * ease);
    }
    // how far the bank must run to climb from the water to the ground round the pond (hRef, the highest of it), at 1 in 5, plus a little
    // for the easing; at least 3 m, at most 30 m (higher ground than that gets a steeper bank in its outer part)
    function pondReach(hRef, level) {
        return Math.max(POND_REACH_MIN, Math.min(POND_REACH_MAX, (hRef - level) / POND_SLOPE * 1.3));
    }

    const api = { NONE: NONE, MARGIN: MARGIN, hasWater: hasWater, isUnder: isUnder, sample: sample, isWaterAt: isWaterAt, maskPlacement: maskPlacement,
                  indexAt: indexAt, createLookup: createLookup, levels: levels, levelNear: levelNear,
                  waveDamp: waveDamp, distanceToWet: distanceToWet, wetBounds: wetBounds, SHORE_WIDTHS: SHORE_WIDTHS, SHORE_REACH: SHORE_REACH, shoreReach: shoreReach, shoreCut: shoreCut, shoreField: shoreField,
                  shoreDistance: shoreDistance, pondTarget: pondTarget, pondReach: pondReach, POND_EDGE: POND_EDGE, POND_DEPTH: POND_DEPTH, POND_SLOPE: POND_SLOPE };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.WaterCore = api;
})(typeof window !== 'undefined' ? window : this);
