// ================================================================
//  SHORE PLANTS (2026-12): reeds, lily pads and stones along every shore, put there by the game itself
//  - compute(o): where they go, worked out from the water and the ground alone (no randomness that is not the place's own: the
//    same water gives the same plants every time the course is opened, saved or edited elsewhere). A pure function (the node tests).
//      reeds   in clumps (a coarse noise decides where a clump is) on a band from about 1.5 m inside the water to 1.5 m onto the land
//              (with 'lots' to about 4 m into the water)
//      lilies  on still water (not on the sea), 3-10 m out from the shore, in small groups
//      stones  on the land's edge, mostly where the land sticks out into the water (a point or a bend), a few anywhere
//    Never on the fairway, foregreen, green, tee or in a bunker, and never near a hole's green or tees (playing areas stay clear).
//  - level: 'off' | 'some' | 'lots' (the water tool's "Kantväxter"; saved with the course in theme_data.shorePlants, 'some' when
//    a course has none). The plants are drawn as props of their own types (shore_reed, shore_lily, shore_stone*: arcade.html) from
//    window.shoreDecor, not placedTrees: they are never saved, the ball goes through them and the editor does not pick them.
//  Exposes window.ShorePlants (and module.exports for the tests).
// ================================================================
(function (root) {
    'use strict';
    const LEVELS = { off: 0, some: 1, lots: 2 };
    const NO_GO = { FAIRWAY: 1, FOREGREEN: 1, GREEN: 1, TEE: 1, SAND: 1 };
    const MAX = { reed: 1600, lily: 500, stone: 400, palm: 60 };

    // a hash of a point and a salt to [0, 1)
    function hash(ix, iz, salt) {
        let h = (ix * 374761393 + iz * 668265263 + salt * 982451653) | 0;
        h = Math.imul(h ^ (h >>> 13), 1274126177);
        h ^= h >>> 16;
        return (h >>> 0) / 4294967296;
    }
    // smooth value noise (cells of `cell` metres)
    function noise(x, z, cell, salt) {
        const fx = x / cell, fz = z / cell, ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz;
        const sx = tx * tx * (3 - 2 * tx), sz = tz * tz * (3 - 2 * tz);
        const a = hash(ix, iz, salt), b = hash(ix + 1, iz, salt), c = hash(ix, iz + 1, salt), d = hash(ix + 1, iz + 1, salt);
        return a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz;
    }

    /**
     * o: { segs, size, ground (heights per vertex, (segs+1)^2), water (water heights, -99 none), surfaceAt(x, z) -> type,
     *      holes: [{ x, z, r }] (playing areas to keep clear), level, ocean, moon (no reeds or lilies, grey stones), desert (palm groves) }
     * returns [{ type, x, z, y, scale, rot }] in three.js metres (x, z; y the height of the plant's foot)
     */
    function compute(o) {
        const lvl = LEVELS[o.level] === undefined ? 1 : LEVELS[o.level];
        if (!lvl || !o.water || !o.ground) return [];
        const segs = o.segs, n1 = segs + 1, step = o.size / segs, half = o.size / 2;
        // samples about every 1.5 m
        const k = Math.max(1, Math.round(1.5 / step)), sstep = k * step, m = Math.floor(segs / k) + 1;
        const wet = new Uint8Array(m * m), wl = new Float32Array(m * m);
        let any = false;
        for (let sz = 0; sz < m; sz++) {
            for (let sx = 0; sx < m; sx++) {
                const i = (sz * k) * n1 + sx * k, w = o.water[i];
                if (w > -90 && o.ground[i] < w) { wet[sz * m + sx] = 1; wl[sz * m + sx] = w; any = true; }
            }
        }
        if (!any) return [];
        // the distance in samples to the other side of the shore (land to water, water to land), up to 8
        const LIM = 8, dist = new Uint8Array(m * m).fill(255), queue = new Int32Array(m * m);
        // Carry the dry bank along the existing distance flood. A water sample alone
        // cannot tell whether the shore beside it is a bunker, fairway or rough.
        const bank = o.autoShore && o.surfaceAt ? new Int32Array(m * m) : null;
        let qh = 0, qt = 0;
        for (let s = 0; s < m * m; s++) {
            const sx = s % m, sz = (s - sx) / m;
            for (let d = 0; d < 4; d++) {
                const nx = sx + (d === 0 ? 1 : d === 1 ? -1 : 0), nz = sz + (d === 2 ? 1 : d === 3 ? -1 : 0);
                if (nx < 0 || nz < 0 || nx >= m || nz >= m) continue;
                if (wet[nz * m + nx] !== wet[s]) {
                    if (bank) bank[s] = wet[s] ? nz * m + nx : s;
                    dist[s] = 1; queue[qt++] = s; break;
                }
            }
        }
        while (qh < qt) {
            const s = queue[qh++], sx = s % m, sz = (s - sx) / m, d0 = dist[s];
            if (d0 >= LIM) continue;
            for (let d = 0; d < 4; d++) {
                const nx = sx + (d === 0 ? 1 : d === 1 ? -1 : 0), nz = sz + (d === 2 ? 1 : d === 3 ? -1 : 0);
                if (nx < 0 || nz < 0 || nx >= m || nz >= m) continue;
                const t = nz * m + nx;
                if (wet[t] === wet[s] && dist[t] > d0 + 1) {
                    if (bank) bank[t] = bank[s];
                    dist[t] = d0 + 1; queue[qt++] = t;
                }
            }
        }
        // the ground's height at a point (bilinear between the vertices): a plant is moved off its sample, its foot goes where it stands
        // Check the final jittered point, not just its coarse placement cell.
        const waterAt = function (x, z) {
            const ix = Math.max(0, Math.min(segs, Math.round((x + half) / step)));
            const iz = Math.max(0, Math.min(segs, Math.round((z + half) / step)));
            return o.water[iz * n1 + ix];
        };
        const groundAt = function (x, z) {
            const fx = Math.max(0, Math.min(segs, (x + half) / step)), fz = Math.max(0, Math.min(segs, (z + half) / step));
            const ix = Math.min(segs - 1, Math.floor(fx)), iz = Math.min(segs - 1, Math.floor(fz)), tx = fx - ix, tz = fz - iz;
            const g = o.ground, i = iz * n1 + ix;
            return (g[i] * (1 - tx) + g[i + 1] * tx) * (1 - tz) + (g[i + n1] * (1 - tx) + g[i + n1 + 1] * tx) * tz;
        };
        const holes = o.holes || [];
        const clear = function (x, z) {
            for (let h = 0; h < holes.length; h++) { const dx = x - holes[h].x, dz = z - holes[h].z; if (dx * dx + dz * dz < holes[h].r * holes[h].r) return false; }
            const t = o.surfaceAt ? o.surfaceAt(x, z) : null;
            return !(t && NO_GO[t]);
        };
        // the whole disc round a point, probed every 2 m (the five points alone missed a narrow or slanted fairway in between)
        const clearAround = function (x, z, r) {
            for (let dz = -r; dz <= r; dz += 2) for (let dx = -r; dx <= r; dx += 2) {
                if (dx * dx + dz * dz <= r * r && !clear(x + dx, z + dz)) return false;
            }
            return true;
        };
        function allowsDecor(s, x, z, stone) {
            if (!bank) return true;
            const i = bank[s];
            const bx = (i % m) * sstep - half, bz = Math.floor(i / m) * sstep - half;
            // A dry root uses its exact surface. Water plants follow the nearest bank.
            const here = o.surfaceAt(x, z);
            const t = here === 'WATER' ? o.surfaceAt(bx, bz) : here;
            return !NO_GO[t] && t !== 'OB' && (stone || t !== 'WASTE');
        }
        const out = [], count = { reed: 0, lily: 0, stone: 0, palm: 0 };
        const reedThr = lvl === 2 ? 0.34 : 0.48, reedP = lvl === 2 ? 0.95 : 0.8;
        const lilyThr = lvl === 2 ? 0.45 : 0.55, lilyP = lvl === 2 ? 0.3 : 0.18;
        const stoneP = lvl === 2 ? 0.3 : 0.18;
        for (let sz = 0; sz < m; sz++) {
            for (let sx = 0; sx < m; sx++) {
                const s = sz * m + sx, d = dist[s];
                if (d === 255) continue;
                // the desert: palms in groves on the land round the water (an oasis), 4.5-10 m back from the edge, kept 8 m clear of play
                if (o.desert && !wet[s] && d >= 3 && d <= 7 && count.palm < MAX.palm && noise(sx * sstep, sz * sstep, 26, 21) > 0.52 && hash(sx, sz, 22) < (lvl === 2 ? 0.07 : 0.045)) {
                    const px = -half + Math.min(segs, sx * k) * step + (hash(sx, sz, 23) - 0.5) * sstep, pz = -half + Math.min(segs, sz * k) * step + (hash(sx, sz, 24) - 0.5) * sstep;
                    if (clearAround(px, pz, 8)) {
                        out.push({ type: 'shore_palm', x: px, z: pz, y: groundAt(px, pz), scale: 0.8 + 0.45 * hash(sx, sz, 25), rot: hash(sx, sz, 26) * 6.283 });
                        count.palm++;
                    }
                    continue;
                }
                const gx = Math.min(segs, sx * k), gz = Math.min(segs, sz * k);
                const jx = (hash(sx, sz, 11) - 0.5) * sstep * 0.8, jz = (hash(sx, sz, 12) - 0.5) * sstep * 0.8;
                const x = -half + gx * step + jx, z = -half + gz * step + jz;
                const g = groundAt(x, z), r = hash(sx, sz, 3);
                // stones first: a point or a bend of the land's edge is theirs before the reeds'
                if (!wet[s] && d === 1 && count.stone < MAX.stone) {
                    // how much water there is round this spot (within 3 samples): a point sticking out into the water has much
                    let w = 0, all = 0;
                    for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) {
                        const nx = sx + dx, nz = sz + dz;
                        if (nx < 0 || nz < 0 || nx >= m || nz >= m) continue;
                        all++; w += wet[nz * m + nx];
                    }
                    const p = w / all > 0.55 ? stoneP : stoneP * (o.moon ? 0.12 : 0.28);
                    if (hash(sx, sz, 13) < p && clear(x, z) && allowsDecor(s, x, z, true)) {
                        const v = hash(sx, sz, 14);
                        // the moon: its grey regolith stones and blocks round the ice (arcade-waste-decor.js's types)
                        const st = o.moon ? (v < 0.75 ? 'waste_moon_stone' : 'waste_moon_boulder') : (v < 0.5 ? 'shore_stone' : v < 0.8 ? 'shore_stone_b' : 'shore_stone_c');
                        out.push({ type: st, x: x, z: z, y: g,
                                   scale: 0.6 + 0.6 * hash(sx, sz, 15), rot: hash(sx, sz, 16) * 6.283 });
                        count.stone++;
                        // Smaller companions along the bank, within the same decoration budget.
                        const companions = o.moon ? 0 : 1 + Math.floor(hash(sx, sz, 27) * 2);
                        for (let j = 0; j < companions && count.stone < MAX.stone; j++) {
                            const angle = hash(sx, sz, 28) * 6.283 + j * 2.8;
                            const px = x + 0.67 * Math.cos(angle), pz = z + 0.67 * Math.sin(angle);
                            if (Math.abs(px) > half || Math.abs(pz) > half || !clear(px, pz) || !allowsDecor(s, px, pz, true)) continue;
                            const py = groundAt(px, pz);
                            if (waterAt(px, pz) - py > 0.12 || Math.abs(py - g) > 0.35) continue;
                            out.push({ type: j ? 'shore_stone' : 'shore_stone_b', x: px, z: pz, y: py,
                                scale: 0.51 + 0.16 * hash(sx, sz, 29 + j), rot: angle % 6.283 });
                            count.stone++;
                        }
                        continue;
                    }
                }
                if ((d === 1 || (lvl === 2 && wet[s] && d === 2)) && !o.ocean && !o.moon && count.reed < MAX.reed && noise(x, z, 14, 5) > reedThr && r < reedP) {
                    if (waterAt(x, z) - g <= 0.45 && clear(x, z) && allowsDecor(s, x, z, false)) {
                        out.push({ type: 'shore_reed', x: x, z: z, y: g, scale: 0.7 + 0.55 * hash(sx, sz, 4), rot: hash(sx, sz, 6) * 6.283 });
                        count.reed++;
                    }
                    continue;
                }
                if (wet[s] && !o.ocean && !o.moon && d >= 2 && d <= 6 && count.lily < MAX.lily && noise(x, z, 9, 7) > lilyThr && r < lilyP) {
                    if (clear(x, z) && allowsDecor(s, x, z, false)) {
                        out.push({ type: 'shore_lily', x: x, z: z, y: wl[s] + 0.01, scale: 1.0 + 0.7 * hash(sx, sz, 8), rot: hash(sx, sz, 9) * 6.283 });
                        count.lily++;
                    }
                    continue;
                }
            }
        }
        return out;
    }

    const TYPES = ['shore_reed', 'shore_lily', 'shore_stone', 'shore_stone_b', 'shore_stone_c', 'shore_palm'];

    // ── the game: the course's water and ground, the setting, the props ──────────────────────────────────────────────────
    let level = 'off', timer = null;
    function holesClear() {
        const out = [];
        (root.courseHoles || []).forEach(function (h) {
            if (h && h.flag) out.push({ x: h.flag.x, z: h.flag.z, r: 22 });
            if (h && h.tees) Object.keys(h.tees).forEach(function (k) { const t = h.tees[k]; if (t && typeof t.x === 'number') out.push({ x: t.x, z: t.z, r: 10 }); });
        });
        return out;
    }
    function rebuild() {
        timer = null;
        const geo = root.planeGeo || (typeof planeGeo !== 'undefined' ? planeGeo : null);   // eslint-disable-line no-undef
        if (!geo || !root.waterData || !root.TERRAIN_SEGS) return;
        const pos = geo.attributes.position.array, n = (root.TERRAIN_SEGS + 1) * (root.TERRAIN_SEGS + 1);
        if (pos.length < n * 3 || root.waterData.length < n) return;
        const ground = new Float32Array(n);
        for (let i = 0; i < n; i++) ground[i] = pos[i * 3 + 2];
        const list = compute({
            segs: root.TERRAIN_SEGS, size: root.TERRAIN_SIZE || 600, ground: ground, water: root.waterData, level: level,
            autoShore: root.currentShoreStyle === 'AUTO',
            ocean: root.currentWaterType === 'OCEAN', holes: holesClear(),
            moon: root.ACTIVE_BIOME === 'MOON',
            desert: /^DESERT/.test(root.ACTIVE_BIOME || ''),   // palms round the water   // the moon's water is ice: no reeds or lily pads, grey stones round it
            surfaceAt: function (x, z) { const t = root.localGetTerrainAt ? root.localGetTerrainAt(x, -z) : null; return t ? t.type : null; }
        });
        // and the waste areas' cacti, scrub and stones (arcade-waste-decor.js), drawn the same way
        if (root.WasteDecor) {
            const holes = holesClear();
            list.push.apply(list, root.WasteDecor.compute({
                size: root.TERRAIN_SIZE || 600, biome: root.ACTIVE_BIOME, holes: holes, level: 1,
                surfaceAt: function (x, z) { const t = root.localGetTerrainAt ? root.localGetTerrainAt(x, -z) : null; return t ? t.type : null; },
                heightAt: function (x, z) { return root.getTerrainHeight ? root.getTerrainHeight(x, z) : 0; }
            }));
        }
        root.shoreDecor = list;
        const reg = root.ASSET_REGISTRY || {};
        // the decor that is hard to the ball (the waste's cacti): the collision callback looks only through these
        // (each with how far its hitbox reaches, scaled: the collision callback's cheap reject; a palm's crown reaches ~3.7 m x scale)
        root._decorColliders = list.filter(function (t) { const d = reg[t.type]; return !!(d && d.physics && d.physics.type); });
        root._decorColliders.forEach(function (t) {
            const ph = reg[t.type].physics, r = Math.max(ph.reach || 0, ph.radius || 0, 3) * (t.scale || 1) + 0.5;
            t._hitR2 = r * r;
        });
        TYPES.concat(root.WasteDecor ? root.WasteDecor.TYPES : []).forEach(function (type) {
            if (!reg[type]) return;
            const used = list.some(function (t) { return t.type === type; });
            if (used && !root.customModels[type] && root.loadAsset) root.loadAsset(type);   // loadAsset rebuilds the type when it is in
            else if (root.PlacedObjects && (used || (root.instancePools && root.instancePools[type]))) root.PlacedObjects.rebuild(type);
        });
    }
    // after the water or the ground changed (a stroke ended, a course was loaded): once, a moment later
    function schedule() {
        if (timer) clearTimeout(timer);
        timer = setTimeout(rebuild, 300);
    }
    function setLevel(l, quiet) {
        level = LEVELS[l] === undefined ? 'some' : l;
        ['off', 'some', 'lots'].forEach(function (k) {
            const b = typeof document !== 'undefined' && document.getElementById('water-plants-btn-' + k);
            if (b && root.segPress) root.segPress(b, k === level);
        });
        if (!quiet) { if (root.debounceSaveCourse) root.debounceSaveCourse(); schedule(); }   // saved with the course (theme_data)
    }

    root.ShorePlants = { compute: compute, rebuild: rebuild, schedule: schedule, setLevel: setLevel, getLevel: function () { return level; }, TYPES: TYPES };
    if (typeof module !== 'undefined' && module.exports) module.exports = root.ShorePlants;
})(typeof window !== 'undefined' ? window : this);
