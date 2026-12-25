// The drawn water's shared rules, without a browser (window.WaterCore; module.exports in node). Used by arcade.html (arcade-water.js) and
// arcade_mobile.html, so the two pages agree on where the water is.
//   - The water layer (terrain_heightmap.water, window.waterData) holds the water surface's height per terrain grid point, -99 where there is none.
//   - A grid point is wet when it has a surface and the ground at the point is below it + 0.1 m.
//   - A position is water when the wetness there, the four surrounding grid points' wet flags interpolated (bilinear), is at least one half,
//     and the ground at the position is below the surface (sample + isWaterAt: localGetTerrainAt, physicsTerrainAt, the phone page).
//     The 0.1 m belongs to the grid points only: the drawn water then runs on under a gentle bank instead of ending in the air. Where the
//     ground is above the surface the bank hides it, so it is not water for the ball either (2026-12: up to 0.1 m of dry grass was).
//   - The water picture (the mask) is that same interpolation: one pixel per grid point, its centre on the point (maskPlacement), scaled up
//     smoothly (bilinear). The water mesh is cut at one half (alphaTest 0.5), so the water shows exactly where the ball finds it.
//     Before 2026-12 the mesh was cut at 0.05 of a blurred picture whose cells ran from -0.5 to +1.5 grid steps: the water showed up to
//     1.8 m further out than the ball found it.
(function (root) {
    'use strict';

    const NONE = -90;      // below this there is no water (the layer stores -99)
    const MARGIN = 0.1;    // a grid point is wet with its ground up to 0.1 m above the surface

    function hasWater(level) { return typeof level === 'number' && level > NONE; }

    // the ground at height `ground` is under water with the surface `level` (null / -99: no water)
    function isUnder(ground, level) { return hasWater(level) && ground < level + MARGIN; }

    // The surface of a pond that is begun at (x, z) on dry ground with a brush of `radius` m (`square`: to each side): `table`, the height set in the panel. Begun on
    // ground higher than the slider can reach (SLIDER_TOP), it lies half a metre under the lowest dry ground in the brush instead: dug down to
    // a table far below, a hill became a pit with water on its bottom. Water up there that the brush touches is joined at its own height.
    // Returns { level, own } (own: not the table)
    const SLIDER_TOP = 2, UNDER_GROUND = 0.5;
    function newLevel(water, pos, segs, size, x, z, radius, table, square) {
        const half = size / 2, step = size / segs, row = segs + 1;
        const g = function (v) { return Math.max(0, Math.min(segs, v)); };
        const here = pos[(g(Math.round((z + half) / step)) * row + g(Math.round((x + half) / step))) * 3 + 2];
        if (table > SLIDER_TOP || !(here - UNDER_GROUND > SLIDER_TOP)) return { level: table, own: false };
        let low = here, near = Infinity, joined = null;
        for (let iz = g(Math.ceil((z - radius + half) / step)); iz <= g(Math.floor((z + radius + half) / step)); iz++) {
            for (let ix = g(Math.ceil((x - radius + half) / step)); ix <= g(Math.floor((x + radius + half) / step)); ix++) {
                const d = Math.hypot(ix * step - half - x, iz * step - half - z), i = iz * row + ix, h = pos[i * 3 + 2];
                if (!square && d > radius) continue;   // the loops cover the square brush's own area
                if (water && isUnder(h, water[i])) { if (d < near) { near = d; joined = water[i]; } }
                else if (h < low) low = h;
            }
        }
        if (joined !== null && joined > table && joined <= low) return { level: joined, own: true };
        return { level: Math.max(table, low - UNDER_GROUND), own: true };
    }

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

    // a sampled position is water: at least half wet, and the ground at the position (groundY) is under the surface, where the water is seen
    function isWaterAt(s, groundY) { return !!s && s.wet >= 0.5 && s.level !== null && groundY < s.level; }

    // Where a picture of (segs + 1)² pixels, one per grid point, goes on a canvas of px × px covering the plate, so that each pixel's centre
    // lands on its grid point: drawn with bilinear smoothing, the canvas then holds the interpolated wetness (sample) everywhere.
    function maskPlacement(segs, px) {
        const s = px / segs;
        return { dx: -0.5 * s, dy: -0.5 * s, dw: (segs + 1) * s, dh: (segs + 1) * s };
    }

    // A saved water layer on another grid (from, to: segments): the nearest grid point. A blend between -99 (no water) and a level is no level.
    function resample(water, from, to) {
        if (from === to || !(from > 0) || water.length < (from + 1) * (from + 1)) return water;
        const row = to + 1, out = new Float32Array(row * row);
        for (let z = 0; z < row; z++) {
            const base = Math.round(z * from / to) * (from + 1);
            for (let x = 0; x < row; x++) out[z * row + x] = water[base + Math.round(x * from / to)];
        }
        return out;
    }

    // The heights of the drawn water's mesh (wsegs × wsegs over the plate, coarser than the grid). The mask cuts the picture, so all that
    // counts is that every corner of a mesh cell with water in it lies at that water's level: each wet grid point gives its level to the
    // corners of the cells it touches, and a corner takes the nearest one. A burn narrower than a mesh cell has no corner in it: read at
    // the corners alone it was drawn at another pond's level. `fallback`: the corners with no water near (never seen).
    function meshLevels(water, segs, size, wsegs, wetAt, fallback) {
        const row = segs + 1, wrow = wsegs + 1, k = segs / wsegs, out = new Float32Array(wrow * wrow).fill(fallback), best = new Float32Array(wrow * wrow).fill(Infinity);
        for (let z = 0; z <= segs; z++) {
            const cz0 = Math.max(0, Math.floor((z - 1) / k)), cz1 = Math.min(wsegs, Math.floor((z + 1) / k) + 1);
            for (let x = 0; x <= segs; x++) {
                const i = z * row + x;
                if (!(water[i] > NONE) || !wetAt(i)) continue;
                const cx0 = Math.max(0, Math.floor((x - 1) / k)), cx1 = Math.min(wsegs, Math.floor((x + 1) / k) + 1);
                for (let cz = cz0; cz <= cz1; cz++) for (let cx = cx0; cx <= cx1; cx++) {
                    const dx = cx * k - x, dz = cz * k - z, d = dx * dx + dz * dz, j = cz * wrow + cx;
                    if (d < best[j]) { best[j] = d; out[j] = water[i]; }
                }
            }
        }
        return out;
    }

    // Draining: the height each grid point goes back to, NaN where the ground stays as it is. The ground round a pond is carried on over it:
    // the pond's bed, and the bank that slopes down into it (within DRAIN_BANK m of the water, only uphill from it: a bunker behind its lip
    // is not the pond's), take the heights of the land outside, evened out between them. Always up, and a wet point to above the surface.
    // ground(i): the height of grid point i.
    const DRAIN_BANK = 5;
    function drainTargets(water, segs, size, ground) {
        const row = segs + 1, n = row * row, step = size / segs, out = new Float32Array(n).fill(NaN);
        const steps = new Int16Array(n).fill(-1), wet = new Uint8Array(n), zone = [], reach = Math.round(DRAIN_BANK / step);
        const around = function (i, fn) { const x = i % row; if (x > 0) fn(i - 1); if (x < segs) fn(i + 1); if (i >= row) fn(i - row); if (i < n - row) fn(i + row); };
        for (let i = 0; i < n; i++) if (isUnder(ground(i), water[i])) { steps[i] = 0; wet[i] = 1; zone.push(i); }
        if (!zone.length) return out;
        for (let q = 0; q < zone.length; q++) {   // up the bank
            const i = zone[q], h = ground(i), d = steps[i];
            if (d < reach) around(i, function (j) { if (steps[j] < 0 && ground(j) >= h - 0.01) { steps[j] = d + 1; zone.push(j); } });
        }
        // the land outside, carried inwards ...
        const v = new Float32Array(n).fill(NaN), queue = [];
        zone.forEach(function (i) { around(i, function (j) { if (steps[j] < 0 && v[j] !== v[j]) { v[j] = ground(j); queue.push(j); } }); });
        for (let q = 0; q < queue.length; q++) { const i = queue[q]; around(i, function (j) { if (steps[j] >= 0 && v[j] !== v[j]) { v[j] = v[i]; queue.push(j); } }); }
        zone.forEach(function (i) { if (v[i] !== v[i]) v[i] = wet[i] ? water[i] + 0.5 : ground(i); });   // no land at all round it
        // ... and evened out (over-relaxed Gauss-Seidel)
        for (let pass = 0; pass < 80; pass++) for (let q = 0; q < zone.length; q++) {
            const i = zone[q], x = i % row;
            let s = 0, m = 0;
            if (x > 0) { s += v[i - 1]; m++; } if (x < segs) { s += v[i + 1]; m++; } if (i >= row) { s += v[i - row]; m++; } if (i < n - row) { s += v[i + row]; m++; }
            v[i] += (s / m - v[i]) * (pass < 70 ? 1.8 : 1);
        }
        zone.forEach(function (i) {
            const h = ground(i), t = wet[i] ? Math.max(v[i], water[i] + 0.2) : v[i];
            if (t > h) out[i] = t;
        });
        return out;
    }

    // What each grid cell is, for painted water left on dry ground (arcade-water.js dryPaintedWater): 0 no water, 1 under water all over,
    // 2 the water's edge runs through it (ask isWaterAt there). ground(i): the height of grid point i
    function cellsOf(water, segs, ground) {
        const row = segs + 1, out = new Uint8Array(segs * segs), at = new Uint8Array((segs + 1) * (segs + 1));
        for (let i = 0; i < at.length; i++) if (water[i] > NONE) { const h = ground(i); at[i] = h < water[i] ? 2 : h < water[i] + MARGIN ? 1 : 0; }
        for (let z = 0; z < segs; z++) for (let x = 0; x < segs; x++) {
            const i = z * row + x, a = at[i], b = at[i + 1], c = at[i + row], d = at[i + row + 1];
            out[z * segs + x] = a + b + c + d === 8 ? 1 : a + b + c + d ? 2 : 0;
        }
        return out;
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

    // The shore field in the picture's red, per grid point: 1 on a wet point; on a dry one 0.5 at the water's edge (half a step from the
    // nearest wet point), falling linearly to 0 at `reach` m from the edge. Scaled up bilinearly, it gives the ground shader the distance
    // to the water's edge (shoreDistance), and the grass and flowers keep out of the water by it (terrain-shells.js rootMargin).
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

    // Is what is painted as water all the water a saved course has (from before the water had heights)? map: its terrain_heightmap. A newer
    // save says so itself (paintedWater). An older one saved such a course with a height layer without any water, so that is read as yes
    function paintedOnly(map) {
        if (map && typeof map.paintedWater === 'boolean') return map.paintedWater;
        const water = map && !Array.isArray(map) && map.water;
        if (!water || typeof water === 'string') return true;
        for (let i = 0; i < water.length; i++) if (water[i] > -90) return false;
        return true;
    }

    const api = { newLevel: newLevel, SLIDER_TOP: SLIDER_TOP, NONE: NONE, MARGIN: MARGIN, hasWater: hasWater, isUnder: isUnder, sample: sample, isWaterAt: isWaterAt, maskPlacement: maskPlacement,
                  resample: resample, meshLevels: meshLevels, drainTargets: drainTargets, cellsOf: cellsOf, paintedOnly: paintedOnly,
                  indexAt: indexAt, createLookup: createLookup, levels: levels, levelNear: levelNear,
                  waveDamp: waveDamp, distanceToWet: distanceToWet, wetBounds: wetBounds, SHORE_WIDTHS: SHORE_WIDTHS, SHORE_REACH: SHORE_REACH, shoreReach: shoreReach, shoreField: shoreField,
                  shoreDistance: shoreDistance };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.WaterCore = api;
})(typeof window !== 'undefined' ? window : this);
