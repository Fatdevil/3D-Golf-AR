// ================================================================
// terrain-auto-paint.js — the old mountain paint's colours (PRESETS) and
// their way back to rough when a course painted with them is loaded (convertOldMountains). The ground shader paints the rock itself now.
// The painting tools, the noisy brush and the snow layer that lived here were never called and were taken out 2026-12.
// Exposes: window.terrainAutoPaint
// ================================================================
(function () {
    'use strict';

    // ── Presets — biome-adaptive terrain palettes ─────────────────────────────
    const PRESETS = {
        NORDIC:  { dirt: '#A09060', rock: '#7A7A6E', cliff: '#656059', peak: '#95908A', name: '🌲 Nordisk' },
        ALPINE:  { dirt: '#9B8B70', rock: '#8A8478', cliff: '#706860', peak: '#C0B8A8', name: '🏔️ Alpin' },
        DESERT:  { dirt: '#C4A870', rock: '#B89E78', cliff: '#8B7355', peak: '#D4C4A0', name: '🏜️ Öken' },
        VOLCANO: { dirt: '#6B5E50', rock: '#4A4540', cliff: '#2D2825', peak: '#5A5550', name: '🌋 Vulkan' },
        
        FOREST:  { 
            name: '🌲 Grönskande kulle',
            isBiomeAdaptive: true,
            GLOBAL: { dirt: '#708A4D', rock: '#3E5D2A', cliff: '#1E3618', peak: '#90A872' },
            AUTUMN: { dirt: '#9A7D46', rock: '#7A5C28', cliff: '#3D2508', peak: '#D47E2A' },
            WINTER: { dirt: '#6A6D56', rock: '#4A4C3D', cliff: '#22231A', peak: '#82856E' }
        },
        HEATHER: { 
            name: '🪻 Ljung & Hed',
            isBiomeAdaptive: true,
            GLOBAL: { dirt: '#8C866B', rock: '#596643', cliff: '#323D25', peak: '#9E8394' },
            AUTUMN: { dirt: '#927D60', rock: '#6B5D43', cliff: '#3E3422', peak: '#A36E8D' },
            WINTER: { dirt: '#757263', rock: '#525445', cliff: '#2D2E24', peak: '#857580' }
        },
        JUNGLE:  { 
            name: '🌴 Djungel',
            isBiomeAdaptive: true,
            GLOBAL: { dirt: '#608038', rock: '#2A521E', cliff: '#0E250A', peak: '#85AD42' },
            AUTUMN: { dirt: '#80682B', rock: '#544A1E', cliff: '#26200A', peak: '#A3A635' },
            WINTER: { dirt: '#5C5E48', rock: '#3E422C', cliff: '#1B1E10', peak: '#737856' }
        }
    };

    // ── Helpers ───────────────────────────────────────────────────────────────
    function hexToRGB(hex) {
        return [
            parseInt(hex.slice(1, 3), 16),
            parseInt(hex.slice(3, 5), 16),
            parseInt(hex.slice(5, 7), 16)
        ];
    }

    function colorDistSq(r1, g1, b1, r2, g2, b2) {
        return (r1 - r2) ** 2 + (g1 - g2) ** 2 + (b1 - b2) ** 2;
    }

    // ── The old mountain paint, back to rough (2026-12) ────────────────────────
    // The ground shader paints its own rock now (arcade.html, THE MOUNTAINS: steep high rough), so the builder's "Färga" is gone.
    // A course painted with it carries the presets' colours in its map, and those read as other surfaces (the lie, the shader's
    // sand and waste looks: a NORDIC mountain lay as waste, an ALPINE peak as a bunker, a FOREST peak as foregreen). On load,
    // a pixel that is nearer one of the old tones than any of the biome's surfaces (and near it: the paint's own noise was about
    // ±18), on ground above 1.5 m (the paint never went lower), becomes grass: the grass the painted area borders on most (rough,
    // deep rough, semi-rough or links fescue, counted on the pixels just outside it), else the biome's rough. Only the 8 x 8 px
    // blocks over high ground are read. Returns the number of pixels changed.
    const MARK_R = 3, MARK_SHARE = 30, MARK_REACH = 5;   // of the 49 pixels in 7 x 7
    function keepAreas(mark, iw, ih) {
        // running sums (integral picture) of a mask, and the sum over a square of radius r round x, y
        const sums = function (m) {
            const s = new Uint32Array((iw + 1) * (ih + 1));
            for (let y = 0; y < ih; y++) { let row = 0; for (let x = 0; x < iw; x++) { row += m[y * iw + x]; s[(y + 1) * (iw + 1) + x + 1] = s[y * (iw + 1) + x + 1] + row; } }
            return function (x, y, r) {
                const xa = Math.max(0, x - r), xb = Math.min(iw, x + r + 1), ya = Math.max(0, y - r), yb = Math.min(ih, y + r + 1), w = iw + 1;
                return s[yb * w + xb] - s[ya * w + xb] - s[yb * w + xa] + s[ya * w + xa];
            };
        };
        const heart = new Uint8Array(mark.length), nMark = sums(mark);
        for (let i = 0; i < mark.length; i++) if (mark[i]) { const x = i % iw; if (nMark(x, (i - x) / iw, MARK_R) >= MARK_SHARE) heart[i] = 1; }
        const nHeart = sums(heart);
        let kept = 0;
        for (let i = 0; i < mark.length; i++) if (mark[i]) { const x = i % iw; if (nHeart(x, (i - x) / iw, MARK_REACH) > 0) kept++; else mark[i] = 0; }
        return kept;
    }
    function convertOldMountains() {
        const getHeight = window.getTerrainHeight;
        if (!window.pCtx || !getHeight) return 0;
        const W = window.pCtx.canvas.width, H = window.pCtx.canvas.height, size = window.TERRAIN_SIZE || 600, B = 8;
        const tones = [];
        for (const k in PRESETS) {
            const p = PRESETS[k];
            const sets = p.isBiomeAdaptive ? Object.keys(p).filter(function (b) { return p[b] && p[b].dirt; }).map(function (b) { return p[b]; }) : [p];
            sets.forEach(function (t) { ['dirt', 'rock', 'cliff', 'peak'].forEach(function (z) { tones.push(hexToRGB(t[z])); }); });
        }
        const cfg = window.CURRENT_BIOME_CONFIG || {};
        const surf = ['bunkerColor', 'wasteColor', 'teeColor', 'greenColor', 'foregreenColor', 'fairwayColor', 'semiColor', 'roughColor',
                      'fescueColor', 'linksColor', 'waterColor', 'obColor'].map(function (k) { return cfg[k]; }).filter(Boolean).map(hexToRGB);
        const rough = hexToRGB(cfg.roughColor || '#4c7d32');
        const grass = ['roughColor', 'fescueColor', 'semiColor', 'linksColor'].map(function (k) { return cfg[k]; }).filter(Boolean).map(hexToRGB);
        const bw = Math.floor(W / B), bh = Math.floor(H / B), high = new Uint8Array(bw * bh);
        let x0 = bw, y0 = bh, x1 = -1, y1 = -1;
        for (let by = 0; by < bh; by++) {
            for (let bx = 0; bx < bw; bx++) {
                const wx = ((bx + 0.5) * B / W - 0.5) * size, wz = ((by + 0.5) * B / H - 0.5) * size;
                if (getHeight(wx, wz) > 1.5) {
                    high[by * bw + bx] = 1;
                    if (bx < x0) x0 = bx; if (bx > x1) x1 = bx; if (by < y0) y0 = by; if (by > y1) y1 = by;
                }
            }
        }
        if (x1 < 0) return 0;
        // one block of margin, so the grass just outside the painted area is read too (the vote below)
        x0 = Math.max(0, x0 - 1); y0 = Math.max(0, y0 - 1); x1 = Math.min(bw - 1, x1 + 1); y1 = Math.min(bh - 1, y1 + 1);
        const ox = x0 * B, oy = y0 * B, iw = (x1 - x0 + 1) * B, ih = (y1 - y0 + 1) * B;
        const img = window.pCtx.getImageData(ox, oy, iw, ih), px = img.data;
        const mark = new Uint8Array(iw * ih);
        let changed = 0;
        for (let by = y0; by <= y1; by++) {
            for (let bx = x0; bx <= x1; bx++) {
                if (!high[by * bw + bx]) continue;
                for (let yy = 0; yy < B; yy++) {
                    for (let xx = 0; xx < B; xx++) {
                        const o = ((by * B + yy - oy) * iw + (bx * B + xx - ox)) * 4, r = px[o], g = px[o + 1], b = px[o + 2];
                        let dT = 1e9, dS = 1e9;
                        for (let i = 0; i < tones.length; i++) { const d = colorDistSq(r, g, b, tones[i][0], tones[i][1], tones[i][2]); if (d < dT) dT = d; }
                        if (dT > 1100) continue;
                        for (let i = 0; i < surf.length; i++) { const d = colorDistSq(r, g, b, surf[i][0], surf[i][1], surf[i][2]); if (d < dS) dS = d; }
                        if (dT >= dS) continue;
                        mark[o >> 2] = 1;
                        changed++;
                    }
                }
            }
        }
        // The old paint lay in areas metres across. The soft edge of any shape (a bunker's rim, a fairway's or a green's) blends through
        // the same tones in a line a pixel or two wide, and was taken for paint: every load set grass-coloured holes in the rim of the
        // sand, and the ball's lie with them. Only a marked pixel within MARK_REACH of the heart of an area (a 7 x 7 square mostly marked) is paint.
        changed = keepAreas(mark, iw, ih);
        if (!changed) return 0;
        // the grass round the painted area: its border pixels' nearest grass colour, the most common one wins
        const votes = new Array(grass.length).fill(0);
        for (let i = 0; i < mark.length; i++) {
            if (!mark[i]) continue;
            const x = i % iw, y = (i - x) / iw;
            const nb = [x > 0 ? i - 1 : -1, x < iw - 1 ? i + 1 : -1, y > 0 ? i - iw : -1, y < ih - 1 ? i + iw : -1];
            for (let n = 0; n < 4; n++) {
                const j = nb[n]; if (j < 0 || mark[j]) continue;
                const r = px[j * 4], g = px[j * 4 + 1], b = px[j * 4 + 2];
                let best = -1, bd = 900;
                for (let k = 0; k < grass.length; k++) { const d = colorDistSq(r, g, b, grass[k][0], grass[k][1], grass[k][2]); if (d < bd) { bd = d; best = k; } }
                if (best >= 0) votes[best]++;
            }
        }
        let win = -1; for (let k = 0; k < votes.length; k++) if (votes[k] > 0 && (win < 0 || votes[k] > votes[win])) win = k;
        const fill = win >= 0 ? grass[win] : rough;
        for (let i = 0; i < mark.length; i++) if (mark[i]) { px[i * 4] = fill[0]; px[i * 4 + 1] = fill[1]; px[i * 4 + 2] = fill[2]; }
        window.Ground.recolour(img, ox, oy);   // the surfaces of a loaded course are guessed from the colours after this
        const mapTex = window.mapTex || window._arcadeMapTex;
        if (mapTex) mapTex.needsUpdate = true;
        console.log('🏔️ Old mountain paint back to rough: ' + changed + ' pixels (the ground paints its own rock now)');
        return changed;
    }

    // ── Expose ────────────────────────────────────────────────────────────────
    window.terrainAutoPaint = { PRESETS: PRESETS, convertOldMountains: convertOldMountains };

})();
