// ================================================================
//  WASTE DECOR (2026-12): cacti, desert scrub and stones on the waste areas, put there by the game itself
//  - compute(o): where they go, from the painted ground alone (no randomness that is not the place's own: the same course gives the
//    same plants every time it is opened). A pure function (the node tests).
//      the desert   tall cacti (rare, well away from play), barrel cacti, low scrub in loose groups, stones and boulders here and there
//      other worlds stones, a few boulders and a little scrub (no cacti); the moon: stones and boulders, in its rough and deep rough too
//    Only on WASTE, with clear ground round each piece: nothing within CLEAR[kind] m of fairway, foregreen, green, tee or a bunker, and
//    nothing near a hole's green or tees. Groups come from a coarse noise, so the waste has bare stretches and dressed ones.
//  - Drawn by arcade-shore.js with the shore plants (window.shoreDecor, the waste_* types in arcade.html): never saved, the ball goes
//    through them and the editor does not pick them. Rebuilt when the shore plants are (water, a stroke of paint, a course loaded).
//  Exposes window.WasteDecor (and module.exports for the tests).
// ================================================================
(function (root) {
    'use strict';
    const PLAY = { FAIRWAY: 1, FOREGREEN: 1, GREEN: 1, TEE: 1, SAND: 1 };
    // per kind: the grid it is tried on (m), its share of the tries, the clear ground round it (m), the most there may be
    const KINDS = {
        cactus:  { cell: 14, p: 0.30, clear: 12, max: 70 },
        barrel:  { cell: 9,  p: 0.22, clear: 6,  max: 140 },
        scrub:   { cell: 6,  p: 0.22, clear: 4,  max: 320 },
        stone:   { cell: 7,  p: 0.16, clear: 2.5, max: 220 },
        boulder: { cell: 22, p: 0.28, clear: 8,  max: 50 },
        // the moon's wrecks (a crashed rocket, an old lander): one or two a course, far from play
        wreck:   { cell: 70, p: 0.9, clear: 34, max: 2 }
    };
    const TYPES = { cactus: ['waste_cactus'], barrel: ['waste_cactus_b'], scrub: ['waste_bush'], stone: ['waste_stone', 'waste_stone_b', 'waste_stone_c'],
                    boulder: ['waste_boulder', 'waste_boulder_b'] };
    // the moon: grey regolith rocks, and the wrecks
    const MOON_TYPES = { stone: ['waste_moon_stone'], boulder: ['waste_moon_boulder', 'waste_moon_boulder_b'], wreck: ['waste_moon_rocket', 'waste_moon_lander'] };
    const ALL_TYPES = ['waste_cactus', 'waste_cactus_b', 'waste_bush', 'waste_stone', 'waste_stone_b', 'waste_stone_c', 'waste_boulder', 'waste_boulder_b',
                       'waste_moon_stone', 'waste_moon_boulder', 'waste_moon_boulder_b', 'waste_moon_rocket', 'waste_moon_lander'];

    function hash(ix, iz, salt) {
        let h = (ix * 374761393 + iz * 668265263 + salt * 982451653) | 0;
        h = Math.imul(h ^ (h >>> 13), 1274126177);
        h ^= h >>> 16;
        return (h >>> 0) / 4294967296;
    }
    function noise(x, z, cell, salt) {
        const fx = x / cell, fz = z / cell, ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz;
        const sx = tx * tx * (3 - 2 * tx), sz = tz * tz * (3 - 2 * tz);
        const a = hash(ix, iz, salt), b = hash(ix + 1, iz, salt), c = hash(ix, iz + 1, salt), d = hash(ix + 1, iz + 1, salt);
        return a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz;
    }
    // which kinds grow in a world
    function kindsFor(biome) {
        const b = String(biome || '');
        if (/MOON/.test(b)) return { stone: 1, boulder: 1, wreck: 1 };
        if (/DESERT/.test(b)) return { cactus: 1, barrel: 1, scrub: 1, stone: 1, boulder: 1 };
        return { scrub: 0.6, stone: 2, boulder: 0.6 };   // a waste on a green course is small: the stones a little more often
    }

    /**
     * o: { size, surfaceAt(x, z) -> type, heightAt(x, z), holes: [{ x, z, r }], biome, level (0 off, 1 some, 2 lots) }
     * returns [{ type, x, z, y, scale, rot }] in three.js metres
     */
    function compute(o) {
        const lvl = o.level === undefined ? 1 : o.level;
        if (!lvl || typeof o.surfaceAt !== 'function') return [];
        const half = (o.size || 600) / 2 - 2, kinds = kindsFor(o.biome), out = [], holes = o.holes || [];
        // the moon (MOON REGOLITH): its stones and boulders lie in the rough and the deep rough too, not only on the waste
        const moon = /MOON/.test(String(o.biome || ''));
        const GROUND = { WASTE: 1 }, MOON_STONE = { WASTE: 1, ROUGH: 1, 'DEEP ROUGH': 1, FESCUE: 1 }, MOON_BOULDER = { WASTE: 1, 'DEEP ROUGH': 1 };
        const isWaste = function (x, z, kind) { const t = o.surfaceAt(x, z); return !!(moon ? (kind === 'boulder' ? MOON_BOULDER : MOON_STONE) : GROUND)[t]; };
        const typesOf = moon ? MOON_TYPES : TYPES;
        // clear ground: the spot is waste and nothing in play within r (16 points on two rings)
        const clear = function (x, z, r) {
            for (let i = 0; i < holes.length; i++) { const h = holes[i], dx = x - h.x, dz = z - h.z; if (dx * dx + dz * dz < h.r * h.r) return false; }
            for (let ring = 0; ring < 2; ring++) {
                const rr = ring ? r : r * 0.5;
                for (let k = 0; k < 8; k++) {
                    const a = (k + ring * 0.5) * Math.PI / 4, t = o.surfaceAt(x + Math.cos(a) * rr, z + Math.sin(a) * rr);
                    if (t && PLAY[t]) return false;
                }
            }
            return true;
        };
        Object.keys(KINDS).forEach(function (kind, ki) {
            const share = kinds[kind];
            if (!share) return;
            const K = KINDS[kind], cell = K.cell, n = Math.floor(half * 2 / cell), max = Math.round(K.max * (lvl === 2 ? 1.6 : 1));
            const got = [];
            for (let iz = 0; iz < n; iz++) {
                for (let ix = 0; ix < n; ix++) {
                    // the groups: a coarse noise (about 40 m) lets a kind grow in some stretches of the waste and not in others
                    const gx = -half + (ix + 0.5) * cell, gz = -half + (iz + 0.5) * cell;
                    const grp = noise(gx, gz, 40, 11 + ki);
                    const p = K.p * share * (lvl === 2 ? 1.6 : 1) * Math.max(0, Math.min(1, (grp - 0.35) / 0.3));
                    if (hash(ix, iz, 21 + ki) >= p) continue;
                    const x = gx + (hash(ix, iz, 31 + ki) - 0.5) * cell * 0.8, z = gz + (hash(ix, iz, 41 + ki) - 0.5) * cell * 0.8;
                    if (!isWaste(x, z, kind) || !clear(x, z, K.clear)) continue;
                    const types = typesOf[kind];
                    // the wrecks are never scaled
                    const type = types[Math.floor(hash(ix, iz, 51 + ki) * types.length)];   // (the wrecks: one of each, set below)
                    const s = kind === 'wreck' ? 1 : kind === 'cactus' ? 0.6 + 0.5 * hash(ix, iz, 61) : (kind === 'stone' || kind === 'boulder' ? 0.5 + 1.1 * hash(ix, iz, 62) : 0.7 + 0.6 * hash(ix, iz, 63));
                    got.push({ type: type, x: x, z: z, y: o.heightAt ? o.heightAt(x, z) : 0, scale: s, rot: hash(ix, iz, 71 + ki) * 6.283, k: hash(ix, iz, 81 + ki) });
                }
            }
            // more than the most: keep those with the lowest draw, so the cut thins the whole waste evenly (not the last rows)
            if (got.length > max) got.sort(function (a, b) { return a.k - b.k; }).length = max;
            if (kind === 'wreck') got.forEach(function (g, i) { g.type = typesOf.wreck[i % typesOf.wreck.length]; });
            got.forEach(function (g) { delete g.k; out.push(g); });
        });
        return out;
    }

    root.WasteDecor = { compute: compute, kindsFor: kindsFor, TYPES: ALL_TYPES, KINDS: KINDS };
    if (typeof module !== 'undefined' && module.exports) module.exports = root.WasteDecor;
})(typeof window !== 'undefined' ? window : this);
