// ================================================================
//  SURFACE CLASSIFIER — one place that turns a painted pixel into a surface type
//  Used by localGetTerrainAt (lie, club choice, hazards) and physicsTerrainAt (the ball physics),
//  so the lie the player sees and the ground the ball hits always agree.
//
//  - classify(r, g, b, cfg): nearest palette colour; a pixel that is lighter or darker than every palette colour
//    (distance >= 100) is matched along the light axis instead, so shaded paint still finds its surface.
//  - pixelAt(data, i, base, cfg): the colour to classify. While the snow layer is on, `base` is the canvas from before the snow
//    (terrain-auto-paint.js, window._preSnowSurfaceData): a pixel that is a blend of that pixel and the snow colours is
//    read as the surface under the snow, so snow never changes what the ground is. Fresh paint does not match such a
//    blend and is read as it is.
//  Exposes window.SurfaceClassifier (and module.exports for the node tests).
// ================================================================
(function (root) {

    const DEFAULTS = {
        ob: [239, 68, 68], bunker: [224, 216, 164], waste: [194, 175, 124], tee: [124, 181, 76], green: [138, 207, 114],
        foregreen: [154, 203, 103], fairway: [121, 184, 79], semi: [101, 154, 63], rough: [76, 125, 50],
        fescue: [49, 91, 43], links: [168, 152, 78], water: [56, 189, 248]
    };
    const CFG_KEY = {
        ob: 'obColor', bunker: 'bunkerColor', waste: 'wasteColor', tee: 'teeColor', green: 'greenColor',
        foregreen: 'foregreenColor', fairway: 'fairwayColor', semi: 'semiColor', rough: 'roughColor',
        fescue: 'fescueColor', links: 'linksColor', water: 'waterColor'
    };

    function hexToRgb(hex) {
        if (!hex) return null;
        hex = hex.replace('#', '');
        return [parseInt(hex.substring(0, 2), 16), parseInt(hex.substring(2, 4), 16), parseInt(hex.substring(4, 6), 16)];
    }
    function dist2(r1, g1, b1, c) { return (r1 - c[0]) * (r1 - c[0]) + (g1 - c[1]) * (g1 - c[1]) + (b1 - c[2]) * (b1 - c[2]); }

    // Light axis of the paint (lighter/darker variants of one colour), and how far along it a pixel may be shifted
    const LIGHT = [1.0, 1.1, 0.75], LIGHT_LEN_SQ = 2.7725, LIGHT_MAX = 35;
    function lightDist2(r, g, b, c) {
        const dr = r - c[0], dg = g - c[1], db = b - c[2];
        let t = (dr * LIGHT[0] + dg * LIGHT[1] + db * LIGHT[2]) / LIGHT_LEN_SQ;
        t = Math.max(-LIGHT_MAX, Math.min(LIGHT_MAX, t));
        const er = dr - t * LIGHT[0], eg = dg - t * LIGHT[1], eb = db - t * LIGHT[2];
        return er * er + eg * eg + eb * eb;
    }

    function classify(r, g, b, cfg) {
        cfg = cfg || {};
        const c = {};
        for (const k in DEFAULTS) c[k] = hexToRgb(cfg[CFG_KEY[k]]) || DEFAULTS[k];

        let dOB = dist2(r, g, b, c.ob), dSand = dist2(r, g, b, c.bunker), dWaste = dist2(r, g, b, c.waste), dTee = dist2(r, g, b, c.tee);
        let dGreen = dist2(r, g, b, c.green), dForegreen = dist2(r, g, b, c.foregreen), dFairway = dist2(r, g, b, c.fairway);
        let dSemi = dist2(r, g, b, c.semi), dRough = dist2(r, g, b, c.rough), dDeep = dist2(r, g, b, c.fescue), dWater = dist2(r, g, b, c.water);
        let dLinks = dist2(r, g, b, c.links);
        let minD = Math.min(dOB, dSand, dWaste, dTee, dGreen, dForegreen, dFairway, dSemi, dRough, dDeep, dLinks, dWater);

        if (minD >= 100) {
            dSand = lightDist2(r, g, b, c.bunker); dWaste = lightDist2(r, g, b, c.waste); dTee = lightDist2(r, g, b, c.tee);
            dGreen = lightDist2(r, g, b, c.green); dForegreen = lightDist2(r, g, b, c.foregreen); dFairway = lightDist2(r, g, b, c.fairway);
            dSemi = lightDist2(r, g, b, c.semi); dRough = lightDist2(r, g, b, c.rough); dDeep = lightDist2(r, g, b, c.fescue); dLinks = lightDist2(r, g, b, c.links);
            minD = Math.min(dOB, dSand, dWaste, dTee, dGreen, dForegreen, dFairway, dSemi, dRough, dDeep, dLinks, dWater);
        }

        if (minD === dSand) return 'SAND';
        if (minD === dWaste) return 'WASTE';
        if (minD === dGreen) return 'GREEN';
        if (minD === dTee) return 'TEE';
        if (minD === dForegreen) return 'FOREGREEN';
        if (minD === dOB) return 'OB';
        if (minD === dWater) return 'WATER';
        if (minD === dFairway) return 'FAIRWAY';
        if (minD === dSemi) return 'SEMI-ROUGH';
        if (minD === dDeep) return 'DEEP ROUGH';
        if (minD === dLinks) return 'FESCUE';   // links fescue: its own surface, milder than the deep rough (physics.js)
        return 'ROUGH';
    }

    // ================================================================
    //  MOWING STRIPES — a mown surface (fairway, green, tee) is painted in its palette colour and, in its stripes, in that colour plus
    //  MOW_STEP times a strength (smart-builder.js paintMowingPattern). Not every palette can carry the full step: the winter fairway's
    //  light stripe is the winter foregreen, and played as it. mowRange gives the strengths whose colours, and every blend between them
    //  and the palette colour, still read as the surface itself: { lo, hi, stripe }, stripe the
    //  strength to paint with (1 where it holds with room for the JPEG's drift, else the strongest that does, darker stripes instead
    //  of lighter if need be).
    // ================================================================
    const MOW_STEP = [14, 16, 8];
    const MOW_DRIFT = 3;   // how far the saved JPEG may move a stripe's colour (measured: tests/test_surface_saved.js)
    const MOW_READS = { fairway: ['FAIRWAY', 'TEE'], tee: ['TEE', 'FAIRWAY'], green: ['GREEN'] };   // (tee and fairway: teeOrFairway below)
    const _mowRanges = new Map();
    function mowRange(cfg, key) {
        const reads = MOW_READS[key];
        if (!reads) return { lo: 0, hi: 0, stripe: 0 };
        const sig = key + '|' + paletteSig(cfg);
        let m = _mowRanges.get(sig);
        if (m) return m;
        const base = hexToRgb((cfg || {})[CFG_KEY[key]]) || DEFAULTS[key];
        const holds = function (t) {
            const q = base.map(function (v, k) { return Math.max(0, Math.min(255, Math.round(v + MOW_STEP[k] * t))); });
            return reads.indexOf(classify(q[0], q[1], q[2], cfg)) >= 0;
        };
        const reach = function (sign) { let n = 0; while (n < 10 && holds(sign * (n + 1) / 10)) n++; return sign * n / 10; };
        const hi = reach(1), lo = reach(-1);
        // the stripe to paint with also keeps its surface when every channel drifts: the paint is saved as a JPEG
        const safe = function (t) {
            const q = base.map(function (v, k) { return Math.round(v + MOW_STEP[k] * t); });
            for (let i = 0; i < 27; i++) {
                const a = [i % 3 - 1, Math.floor(i / 3) % 3 - 1, Math.floor(i / 9) - 1], l = Math.hypot(a[0], a[1], a[2]) || 1;
                const p = q.map(function (v, k) { return Math.max(0, Math.min(255, Math.round(v + a[k] / l * MOW_DRIFT))); });
                if (reads.indexOf(classify(p[0], p[1], p[2], cfg)) < 0) return false;
            }
            return true;
        };
        const strongest = function (t) { let n = Math.round(Math.abs(t) * 10); while (n > 0 && !safe(Math.sign(t) * n / 10)) n--; return Math.sign(t) * n / 10; };
        const sHi = strongest(hi), sLo = strongest(lo);
        m = { lo: lo, hi: hi, stripe: sHi >= 0.6 || sHi >= -sLo ? sHi : sLo };
        if (_mowRanges.size > 60) _mowRanges.clear();
        _mowRanges.set(sig, m);
        return m;
    }
    // where a colour lies along a mown surface's stripes: { t, d2 }, the strength (-1..1) and the squared distance that is left
    function mowAt(r, g, b, base) {
        const d0 = r - base[0], d1 = g - base[1], d2 = b - base[2];
        const t = Math.max(-1, Math.min(1, (d0 * MOW_STEP[0] + d1 * MOW_STEP[1] + d2 * MOW_STEP[2]) / 516));
        const e0 = d0 - t * MOW_STEP[0], e1 = d1 - t * MOW_STEP[1], e2 = d2 - t * MOW_STEP[2];
        return { t: t, d2: e0 * e0 + e1 * e1 + e2 * e2 };
    }

    // Snow colours of applySnowLayer in terrain-auto-paint.js: a pixel becomes lerp(pixel, lerp(SNOW_SHADOW, SNOW, t), amount)
    const SNOW_SHADOW = [210, 220, 235], SNOW_DELTA = [40, 32, 20];   // SNOW - SNOW_SHADOW
    const SNOW_TOLERANCE_SQ = 16;                                      // rounding of the blend, in colour units squared

    // Is (r,g,b) = pixel + a * (snow colour - pixel) for some a in [0,1] and some snow colour between shadow and snow?
    // That is: (r,g,b) - pixel = a * (SHADOW - pixel) + u * DELTA with 0 <= u <= a <= 1. Solved by least squares.
    function isSnowBlend(r, g, b, p0, p1, p2) {
        const v0 = r - p0, v1 = g - p1, v2 = b - p2;
        if (v0 === 0 && v1 === 0 && v2 === 0) return false;           // untouched pixel: nothing to undo
        const e0 = SNOW_SHADOW[0] - p0, e1 = SNOW_SHADOW[1] - p1, e2 = SNOW_SHADOW[2] - p2;
        const ee = e0 * e0 + e1 * e1 + e2 * e2;
        const ed = e0 * SNOW_DELTA[0] + e1 * SNOW_DELTA[1] + e2 * SNOW_DELTA[2];
        const dd = SNOW_DELTA[0] * SNOW_DELTA[0] + SNOW_DELTA[1] * SNOW_DELTA[1] + SNOW_DELTA[2] * SNOW_DELTA[2];
        const det = ee * dd - ed * ed;
        if (det < 1e-3 * ee * dd) return false;                        // pixel already snow coloured: cannot tell
        const ev = e0 * v0 + e1 * v1 + e2 * v2;
        const dv = SNOW_DELTA[0] * v0 + SNOW_DELTA[1] * v1 + SNOW_DELTA[2] * v2;
        const a = (ev * dd - dv * ed) / det;
        const u = (dv * ee - ev * ed) / det;
        // slack: rounding of the blend (+-0.5 per channel) moves a and u by a few hundredths because the two directions are not far apart
        if (a < -0.05 || a > 1.05 || u < -0.06 || u > a + 0.06) return false;
        const x0 = v0 - a * e0 - u * SNOW_DELTA[0], x1 = v1 - a * e1 - u * SNOW_DELTA[1], x2 = v2 - a * e2 - u * SNOW_DELTA[2];
        return x0 * x0 + x1 * x1 + x2 * x2 <= SNOW_TOLERANCE_SQ;
    }

    // Paint is the exact palette colour; a snow blend almost never lands on one. A pixel that already is a palette colour
    // (fresh paint, or a pixel the snow left alone) is therefore read as it is, even when it could also be a blend
    // (pale sand over rough looks like rough under snow).
    // A palette colour that is itself a snow colour (the WINTER palette's DEEP ROUGH is the snow white) cannot be told from snow,
    // so it does not count: a fully snowed pixel must still be read as the ground under it.
    const PALETTE_EXACT_SQ = 12, SNOW_COLOUR_SQ = 9;
    function isSnowColour(c) {
        const d0 = c[0] - SNOW_SHADOW[0], d1 = c[1] - SNOW_SHADOW[1], d2 = c[2] - SNOW_SHADOW[2];
        const t = Math.max(0, Math.min(1, (d0 * SNOW_DELTA[0] + d1 * SNOW_DELTA[1] + d2 * SNOW_DELTA[2]) / (SNOW_DELTA[0] * SNOW_DELTA[0] + SNOW_DELTA[1] * SNOW_DELTA[1] + SNOW_DELTA[2] * SNOW_DELTA[2])));
        const x0 = d0 - t * SNOW_DELTA[0], x1 = d1 - t * SNOW_DELTA[1], x2 = d2 - t * SNOW_DELTA[2];
        return x0 * x0 + x1 * x1 + x2 * x2 <= SNOW_COLOUR_SQ;
    }
    function isPaletteColor(r, g, b, cfg) {
        cfg = cfg || {};
        for (const k in DEFAULTS) {
            const c = hexToRgb(cfg[CFG_KEY[k]]) || DEFAULTS[k];
            if (dist2(r, g, b, c) <= PALETTE_EXACT_SQ && !isSnowColour(c)) return true;
        }
        return false;
    }

    function pixelAt(data, i, base, cfg) {
        const r = data[i], g = data[i + 1], b = data[i + 2];
        if (base && isSnowBlend(r, g, b, base[i], base[i + 1], base[i + 2]) && !isPaletteColor(r, g, b, cfg)) return [base[i], base[i + 1], base[i + 2]];
        return [r, g, b];
    }

    // ================================================================
    //  CLASS MAP — the painted ground as surface types, one byte per pixel, with a 3 × 3 majority filter
    //  A pixel's type is the most common type among it and its eight neighbours. The saved paint is a JPEG (arcade-save.js), whose
    //  colours drift at every edge between two surfaces, and the canvas's soft edges hold blends of two colours: read one pixel at
    //  a time, a fairway edge flickered between FAIRWAY, TEE and SEMI-ROUGH, a rough edge between ROUGH and DEEP ROUGH. A stray
    //  pixel, or a one-pixel ring between two surfaces, is outvoted by the area around it.
    //  Ties (three or more types in the window): a neighbour's type wins over the centre's, so a one-pixel ring of a third type
    //  between two areas (the blend fairway/foregreen reads as semi-rough) goes to one of the two areas. Neighbours are taken in
    //  reading order (top row left to right, the middle row, the bottom row).
    //  At the map's border the missing neighbours are the nearest border pixel.
    //
    //  forData(data, base, cfg) gives the map for that paint (data), the paint under the snow (base, or null) and that palette.
    //  It is rebuilt when any of them changes: data and base by identity (and window._biomeDataVersion, bumped by arcade.html
    //  whenever the paint is assigned or re-read), the palette by its colours. Types are read lazily: typeAt memoizes each pixel
    //  in tiles of 64 × 64 (only the tiles the ball and the lie touch are held); computeAt reads without keeping anything
    //  (the grass class map reads a million pixels once each).
    // ================================================================
    const TYPES = ['ROUGH', 'SAND', 'WASTE', 'GREEN', 'TEE', 'FOREGREEN', 'OB', 'WATER', 'FAIRWAY', 'SEMI-ROUGH', 'DEEP ROUGH', 'FESCUE'];
    const CODE = {};
    TYPES.forEach(function (t, i) { CODE[t] = i + 1; });   // 0: not read yet
    const TILE = 64;
    const TEE_REACH = 4;   // pixels: the tee/fairway decision counts a 9 × 9 square (1.3 m)

    function paletteSig(cfg) {
        cfg = cfg || {};
        let s = '';
        for (const k in CFG_KEY) s += (cfg[CFG_KEY[k]] || '') + '|';
        return s;
    }

    function createClassMap(data, base, cfg) {
        const size = Math.round(Math.sqrt(data.length / 4)), n = size * size;
        const aligned = data.byteOffset % 4 === 0;
        const u32 = aligned ? new Uint32Array(data.buffer, data.byteOffset, n) : null;
        const useBase = !!(base && base.length === data.length);
        const b32 = useBase && base.byteOffset % 4 === 0 ? new Uint32Array(base.buffer, base.byteOffset, n) : null;
        const byColour = new Map();   // packed RGBA -> type code
        const tiles = new Map();      // tile index -> Uint8Array(TILE * TILE) of filtered codes
        const tilesPerRow = Math.ceil(size / TILE);

        function codeOfColour(r, g, b) {
            const key = (r << 16) | (g << 8) | b;
            let c = byColour.get(key);
            if (c === undefined) { c = CODE[classify(r, g, b, cfg)]; byColour.set(key, c); }
            return c;
        }
        // the type of one pixel, unfiltered (the snow undone as SurfaceClassifier.pixelAt does)
        function rawCode(p) {
            const i = p * 4;
            if (useBase && (b32 ? b32[p] !== u32[p] : (data[i] !== base[i] || data[i + 1] !== base[i + 1] || data[i + 2] !== base[i + 2]))) {
                const px = pixelAt(data, i, base, cfg);
                return codeOfColour(px[0], px[1], px[2]);
            }
            return codeOfColour(data[i], data[i + 1], data[i + 2]);
        }
        const counts = new Uint8Array(TYPES.length + 1), win = new Uint8Array(9);
        function computeCode(cx, cz, anyTee) {
            const x0 = cx > 0 ? cx - 1 : 0, x2 = cx < size - 1 ? cx + 1 : size - 1;
            const z0 = cz > 0 ? cz - 1 : 0, z2 = cz < size - 1 ? cz + 1 : size - 1;
            const p = cz * size + cx;
            // one colour everywhere in the window (most of a course, and nothing under snow): the centre's type
            if (u32 && !useBase) {
                const c = u32[p], r0 = z0 * size, r1 = cz * size, r2 = z2 * size;
                if (u32[r0 + x0] === c && u32[r0 + cx] === c && u32[r0 + x2] === c && u32[r1 + x0] === c && u32[r1 + x2] === c &&
                    u32[r2 + x0] === c && u32[r2 + cx] === c && u32[r2 + x2] === c) {
                    const one = rawCode(p);
                    // a JPEG block can shift a patch of fairway evenly to a colour nearer the tee: the larger window decides that too
                    return one === CODE.TEE && !anyTee ? teeOrFairway(cx, cz) : one;
                }
            }
            const xs = [x0, cx, x2], zs = [z0, cz, z2];
            let k = 0;
            for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) win[k++] = rawCode(zs[a] * size + xs[b]);
            counts.fill(0);
            let max = 0;
            for (k = 0; k < 9; k++) { const v = ++counts[win[k]]; if (v > max) max = v; }
            const centre = win[4];
            let best = centre;
            for (k = 0; k < 9; k++) { if (k !== 4 && counts[win[k]] === max && win[k] !== centre) { best = win[k]; break; } }
            if (!anyTee && (best === CODE.TEE || (best === CODE.FAIRWAY && counts[CODE.TEE] > 0))) return teeOrFairway(cx, cz);
            return best;
        }
        // Tee and fairway are 5 colour units apart in the palettes: the JPEG's drift, and the blend with semi-rough at the fairway's
        // edge, make bands and specks of fairway read as tee (and of a tee box as fairway) a few pixels wide, more than the 3 × 3 can
        // outvote. A tee box is metres across, so a larger window decides between the two wherever the 3 × 3 says tee, or says fairway
        // with tee in it: tee when it has more pixels than fairway in the TEE_REACH square around, else fairway (a tie too: the tee box
        // is the small special area). A band of tee where the fairway blends into semi-rough has the fairway beside it and loses.
        // With no fairway near (a tee box in the rough) a pixel the 3 × 3 calls tee stays tee.
        function teeOrFairway(cx, cz) {
            const xa = Math.max(0, cx - TEE_REACH), xb = Math.min(size - 1, cx + TEE_REACH);
            const za = Math.max(0, cz - TEE_REACH), zb = Math.min(size - 1, cz + TEE_REACH);
            let tee = 0, fw = 0;
            for (let z = za; z <= zb; z++) {
                const row = z * size;
                for (let x = xa; x <= xb; x++) { const c = rawCode(row + x); if (c === CODE.TEE) tee++; else if (c === CODE.FAIRWAY) fw++; }
            }
            return tee > fw ? CODE.TEE : CODE.FAIRWAY;
        }
        function clampX(v) { v = Math.floor(v); return v < 0 ? 0 : v >= size ? size - 1 : v; }
        return {
            size: size,
            // the filtered type at pixel (cx, cz), memoized
            codeAt: function (cx, cz) {
                cx = clampX(cx); cz = clampX(cz);
                const ti = Math.floor(cz / TILE) * tilesPerRow + Math.floor(cx / TILE);
                let t = tiles.get(ti);
                if (!t) { t = new Uint8Array(TILE * TILE); tiles.set(ti, t); }
                const j = (cz % TILE) * TILE + (cx % TILE);
                return t[j] || (t[j] = computeCode(cx, cz));
            },
            typeAt: function (cx, cz) { return TYPES[this.codeAt(cx, cz) - 1]; },
            // the same type, not kept. anyTee: tee or fairway as the 3 × 3 says, without the larger window that tells them apart
            // (the grass grows on neither; on a noisy fairway the window is most of the work: 1024² cells 2.2 s, without it 0.1 s)
            computeAt: function (cx, cz, anyTee) { return TYPES[computeCode(clampX(cx), clampX(cz), !!anyTee) - 1]; },
            rawTypeAt: function (cx, cz) { return TYPES[rawCode(clampX(cz) * size + clampX(cx)) - 1]; },
            tileCount: function () { return tiles.size; }
        };
    }

    // the map for this paint, snow and palette; the last two are kept (the lie and the ball read it with the snow undone, the grass
    // the paint as it is drawn)
    const _maps = [];
    function forData(data, base, cfg) {
        if (!data) return null;
        base = base || null;
        const version = root ? (root._biomeDataVersion || 0) : 0, sig = paletteSig(cfg);
        for (let i = 0; i < _maps.length; i++) {
            const m = _maps[i];
            if (m.data === data && m.base === base && m.version === version && m.sig === sig) return m.map;
        }
        const entry = { data: data, base: base, version: version, sig: sig, map: createClassMap(data, base, cfg) };
        _maps.unshift(entry);
        if (_maps.length > 2) _maps.length = 2;
        return entry.map;
    }

    const api = { classify: classify, pixelAt: pixelAt, isSnowBlend: isSnowBlend, isPaletteColor: isPaletteColor, isSnowColour: isSnowColour,
        MOW_STEP: MOW_STEP, mowRange: mowRange, mowAt: mowAt, createClassMap: createClassMap, forData: forData, TYPES: TYPES };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SurfaceClassifier = api;

})(typeof window !== 'undefined' ? window : null);
