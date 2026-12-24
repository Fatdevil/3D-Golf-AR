/**
 * hole-pond.js: a pond beside a hole (window.HolePond), the blueprint's 💧 choice.
 *
 *   find(wp, kind, o)  where the pond of a planned hole goes: its outline in world metres, or null when there is no room. Pure and seeded
 *                      (the sketch's seed): the map draws the very outline the build digs.
 *                      kind 'GREEN': beside or behind the green. 'SIDE': along the fairway where the drives land (par 3: beside the line of play).
 *   dig(hole, pts, kind)  digs it (browser), after the hole's own parts are built. The hole remembers it: hole.ponds = [{ kind, points }].
 *   fill(hole)            takes the hole's ponds away again: the ground is closed smoothly from the shore inwards.
 *
 * A pond never decides where a hole may stand: it is placed after the holes, clear of all of them, and moves when they move.
 * It has its own water level a little under the lowest point of its shore, so it never stands above the ground, and only cuts ground
 * away, never raises it: that is why it needs a fairly level spot (FLAT).
 */
(function (root) {
    'use strict';
    const HG = root.HoleGenerator || (typeof require === 'function' ? require('./hole-generator.js') : null);

    const KINDS = ['GREEN', 'SIDE'];
    // m of ground between the shore and ... The bank (BANK) is shaped inside these, so nothing the builders level is touched. green: also
    // at least the green's own blend + 2 (o.greenBlend). tee and other: what their builders reach (17)
    const GAP = { green: 10, bunker: 7, fairway: 6, line: 14, tee: 17, other: 17, otherLine: 20, walk: 5, object: 6, wall: 6, edge: 12, pond: 14, water: 8 };
    const BANK = 5;          // m of sloping bank outside the shore
    const FLAT = 1.8;        // m between the highest and the lowest point of the bank: steeper ground gets no pond
    const DROP = 0.3;        // m from the lowest point of the bank down to the water
    const DEEP = 2.5;        // m of water at the most
    const REACH = { GREEN: 46, SIDE: 55 };   // m from the green's edge / the line of play to the pond: further away it is no part of the hole

    function range(rng, lo, hi) { return lo + (hi - lo) * rng(); }
    function smooth(t) { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); }
    function polysOf(wp) { return (wp.fairways || (wp.fairway ? [wp.fairway] : [])); }

    // An organic outline: an ellipse (half length a, half width b) with a few slow waves, as { u, v } along and across
    function outline(rng, a, b) {
        const w = [2, 3, 4].map(function (n) { return { n: n, k: range(rng, 0.03, 0.09) / (n - 1), p: range(rng, 0, Math.PI * 2) }; }), out = [];
        for (let i = 0; i < 28; i++) {
            const t = i / 28 * Math.PI * 2;
            let r = 1;
            w.forEach(function (h) { r += h.k * Math.sin(h.n * t + h.p); });
            out.push({ u: Math.cos(t) * a * r, v: Math.sin(t) * b * r });
        }
        return out;
    }
    // Point and direction s metres along a line (clamped to its ends)
    function along(line, s) {
        let left = Math.max(0, s);
        for (let i = 0; i < line.length - 1; i++) {
            const a = line[i], b = line[i + 1], L = Math.hypot(b.x - a.x, b.z - a.z);
            if (left <= L || i === line.length - 2) { const t = L ? Math.min(1, left / L) : 0; return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }; }
            left -= L;
        }
        return line[0];
    }
    function lengthOf(line) { let L = 0; for (let i = 0; i < line.length - 1; i++) L += Math.hypot(line[i + 1].x - line[i].x, line[i + 1].z - line[i].z); return L; }

    function bounds(pts) {
        const b = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
        pts.forEach(function (p) { b.x0 = Math.min(b.x0, p.x); b.x1 = Math.max(b.x1, p.x); b.z0 = Math.min(b.z0, p.z); b.z1 = Math.max(b.z1, p.z); });
        return b;
    }

    // ---- is there room ----
    // Everything but the ground: cheap, checked first
    function clearOf(pts, wp, o) {
        const lim = (o.half || 300) - GAP.edge, box = bounds(pts);
        const far = function (poly, d) {   // most parts are nowhere near: their boxes tell
            const b = bounds(poly);
            return b.x0 - box.x1 >= d || box.x0 - b.x1 >= d || b.z0 - box.z1 >= d || box.z0 - b.z1 >= d || polyGap(pts, poly) >= d;
        };
        if (!pts.every(function (p) { return Math.abs(p.x) <= lim && Math.abs(p.z) <= lim; })) return false;
        if (wp.green && wp.green.length && !far(wp.green, Math.max(GAP.green, (o.greenBlend || 0) + 2))) return false;
        if (!polysOf(wp).every(function (f) { return far(f, GAP.fairway); })) return false;
        if (!(wp.bunkers || []).every(function (b) { return far(b, GAP.bunker); })) return false;
        if (!(wp.teeBoxes || []).every(function (b) { return far(b, GAP.tee); })) return false;
        if (lineGap(pts, wp.centerline) < GAP.line) return false;
        const others = o.others || {};
        if (!(others.polygons || []).every(function (p) { return far(p, GAP.other); })) return false;
        if (!(others.lines || []).every(function (l) { return lineGap(pts, l) >= GAP.otherLine; })) return false;
        if (!(o.ponds || []).every(function (p) { return far(p, GAP.pond); })) return false;
        // the walks from this green to the next tee and from the last green to this tee stay dry
        const near = function (a, b) { return Math.hypot(a.x - b.x, a.z - b.z) < 200; };
        if ((others.tees || []).some(function (t) { return near(t, wp.greenCenter) && lineGap(pts, [wp.greenCenter, t]) < GAP.walk; })) return false;
        if ((others.greens || []).some(function (g) { return near(g, wp.tee) && lineGap(pts, [g, wp.tee]) < GAP.walk; })) return false;
        if ((o.objects || []).some(function (b) { return HG.distToPoly(b.x, b.z, pts) < b.r + GAP.object; })) return false;
        if ((o.walls || []).some(function (w) { return lineGap(pts, [w.a, w.b]) < GAP.wall; })) return false;
        return true;
    }
    // The ground: level enough all round, and no water, OB or mountain in the way
    function groundOk(pts, o) {
        const c = middle(pts), step = 3, B = bounds(pts);
        let lo = Infinity, hi = -Infinity;
        for (let x = B.x0 - GAP.water; x <= B.x1 + GAP.water; x += step) for (let z = B.z0 - GAP.water; z <= B.z1 + GAP.water; z += step) {
            const d = HG.distToPoly(x, z, pts);
            if (d > GAP.water) continue;
            if (o.isWater && o.isWater(x, z)) return false;
            if (o.isOB && o.isOB(x, z)) return false;
            if (o.isCovered && o.isCovered(x, z)) return false;
        }
        if (o.heightAt) {
            for (let k = 0; k <= 2; k++) {
                const grow = k * BANK / 2;
                for (let i = 0; i < pts.length; i++) {
                    const p = pts[i], L = Math.hypot(p.x - c.x, p.z - c.z) || 1, h = o.heightAt(p.x + (p.x - c.x) / L * grow, p.z + (p.z - c.z) / L * grow);
                    lo = Math.min(lo, h); hi = Math.max(hi, h);
                }
                if (hi - lo > FLAT) return false;
            }
        }
        return true;
    }
    function middle(pts) { let x = 0, z = 0; pts.forEach(function (p) { x += p.x; z += p.z; }); return { x: x / pts.length, z: z / pts.length }; }
    // The gap between two outlines: 0 when they touch or one lies inside the other
    function polyGap(a, b) {
        let d = Infinity;
        for (let i = 0; i < a.length && d > 0; i++) d = Math.min(d, HG.distToPoly(a[i].x, a[i].z, b));
        for (let i = 0; i < b.length && d > 0; i++) d = Math.min(d, HG.distToPoly(b[i].x, b[i].z, a));
        return d;
    }
    function lineGap(pts, line) {
        if (!line || line.length < 2) return Infinity;
        let d = Infinity;
        for (let i = 0; i < line.length && d > 0; i++) d = Math.min(d, HG.distToPoly(line[i].x, line[i].z, pts));
        for (let i = 0; i < pts.length && d > 0; i++) d = Math.min(d, HG.distToLine(pts[i].x, pts[i].z, line));
        // a long straight piece may run through the pond between two of its points
        for (let i = 0; i < line.length - 1 && d > 0; i++) {
            const a = line[i], b = line[i + 1], n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 5);
            for (let k = 1; k < n; k++) if (HG.inPoly(a.x + (b.x - a.x) * k / n, a.z + (b.z - a.z) * k / n, pts)) return 0;
        }
        return d;
    }

    // ---- where it goes ----
    // o: { seed, half, others: HoleGenerator.treeOthers(...), ponds: [outlines of other ponds], objects, walls, isWater, isOB, isCovered, heightAt, greenBlend }
    function find(wp, kind, o) {
        o = o || {};
        if (!wp || KINDS.indexOf(kind) < 0 || !wp.centerline || wp.centerline.length < 2) return null;
        const rng = HG.mulberry32(((o.seed || 1) ^ 0x7f4a7c15) >>> 0), fits = [];
        const flip = rng() < 0.5 ? -1 : 1;   // which side the seed prefers
        // from the best place outwards, the first one there is room for in each direction; `cost`: how far from ideal it is
        const push = function (make, from, to, cost) {
            for (let d = from; d <= to; d += 2) {
                const pts = make(d);
                if (clearOf(pts, wp, o)) { fits.push({ pts: pts, cost: cost + (d - from) }); return; }
            }
        };
        if (kind === 'GREEN') {
            const gc = wp.greenCenter, prev = wp.centerline[wp.centerline.length - 2], dir = Math.atan2(gc.z - prev.z, gc.x - prev.x);
            const shape = outline(rng, range(rng, 17, 22), range(rng, 10, 12.5));
            // 0 = straight behind the green, ±π/2 beside it, more than that towards the tee
            [[1.57, 0], [1.2, 1], [1.95, 1], [0.8, 4], [2.3, 5], [0.4, 7], [2.6, 8], [0, 8]].forEach(function (c) {
                (c[0] ? [flip, -flip] : [1]).forEach(function (side) {
                    const ang = dir + c[0] * side, ca = Math.cos(ang), sa = Math.sin(ang), r = wp.greenReach || 13;
                    push(function (d) {   // its length lies across the way out from the green
                        return shape.map(function (p) { return { x: gc.x + ca * (d + p.v) - sa * p.u, z: gc.z + sa * (d + p.v) + ca * p.u }; });
                    }, r + 18, r + REACH.GREEN, c[1] + (side === flip ? 0 : 3));
                });
            });
        } else {
            const line = wp.centerline, L = lengthOf(line), par3 = !(wp.par > 3);
            const shape = outline(rng, par3 ? range(rng, 18, 23) : range(rng, 27, 35), range(rng, 9, 11.5));
            const want = par3 ? L * 0.55 : Math.min(235, L * 0.6);
            for (let k = 0; k < 13; k++) {
                const s = want + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (par3 ? 8 : 18);
                if (s < (par3 ? 35 : 110) || s > L - (par3 ? 35 : 60)) continue;
                [flip, -flip].forEach(function (side) {
                    push(function (d) {   // it follows the bend of the hole
                        return shape.map(function (p) {
                            const a = along(line, s + p.u - 14), b = along(line, s + p.u + 14), m = along(line, s + p.u), T = Math.hypot(b.x - a.x, b.z - a.z) || 1;
                            const nx = -(b.z - a.z) / T * side, nz = (b.x - a.x) / T * side;
                            return { x: m.x + nx * (d + p.v), z: m.z + nz * (d + p.v) };
                        });
                    }, 24, REACH.SIDE, k * 1.5 + (side === flip ? 0 : 4));
                });
            }
        }
        fits.sort(function (a, b) { return a.cost - b.cost; });
        for (let i = 0; i < fits.length; i++) if (simple(fits[i].pts) && groundOk(fits[i].pts, o)) return fits[i].pts.map(function (p) { return { x: Math.round(p.x * 100) / 100, z: Math.round(p.z * 100) / 100 }; });
        return null;
    }
    // no two sides cross (a pond bent round the inside of a sharp corner)
    function simple(pts) {
        const n = pts.length, o = function (p, q, r) { return (q.x - p.x) * (r.z - p.z) - (q.z - p.z) * (r.x - p.x); };
        for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
            if (i === 0 && j === n - 1) continue;
            const a = pts[i], b = pts[i + 1], c = pts[j], d = pts[(j + 1) % n];
            if ((o(a, b, c) > 0) !== (o(a, b, d) > 0) && (o(c, d, a) > 0) !== (o(c, d, b) > 0)) return false;
        }
        return true;
    }
    // How far out the green's builder will blend on this spot (evaluateSite's result): generate() widens it on a reshaped site
    function greenBlend(ev) {
        const S = HG.SHAPE, cut = ev && ev.shaped && ev.shaped.indexOf('green') >= 0;
        return cut ? Math.min(S.maxBlend, Math.max(S.minBlend, ((ev.work && ev.work.green) || 0) * S.blendPerMeter)) : S.minBlend;
    }

    // ---- the ground (browser) ----
    // every grid point within `reach` m of the outline: fn(index, distance outside (0 inside), distance to the shore, x, z)
    function eachPoint(pts, reach, fn) {
        const geo = root._arcadePlaneGeo, segs = root.TERRAIN_SEGS, size = root.TERRAIN_SIZE || 600;
        if (!geo || !segs) return false;
        const half = size / 2, step = size / segs, row = segs + 1;
        const b = bounds(pts);
        const at = function (v) { return Math.max(0, Math.min(segs, v)); }, ring = pts.concat([pts[0]]);
        const c0 = at(Math.floor((b.x0 - reach + half) / step)), c1 = at(Math.ceil((b.x1 + reach + half) / step));
        for (let r = at(Math.floor((b.z0 - reach + half) / step)); r <= at(Math.ceil((b.z1 + reach + half) / step)); r++) for (let c = c0; c <= c1; c++) {
            const x = c * step - half, z = r * step - half, shore = HG.distToLine(x, z, ring), out = HG.inPoly(x, z, pts) ? 0 : shore;
            if (out <= reach) fn(r * row + c, out, shore, x, z);
        }
        return true;
    }
    function groundChanged() {
        const geo = root._arcadePlaneGeo;
        geo.attributes.position.needsUpdate = true;
        geo.computeVertexNormals(); geo.computeBoundingBox(); geo.computeBoundingSphere();
        if (root._terrainChunks) root._terrainChunks.syncAll();
        if (root._terrainShells && root._terrainShells.syncHeights) root._terrainShells.syncHeights();
        if (typeof root.snapObjectsToGround === 'function') root.snapObjectsToGround();
        if (typeof root.rebuildWaterMask === 'function') root.rebuildWaterMask(true);
        if (root.syncWaterVisual) root.syncWaterVisual();
        root._terrainRevision = (root._terrainRevision || 0) + 1;
    }
    // what was built on the ground keeps the pond when it is built again (studio-reanchor.js): the change goes into the baselines
    function bake(before) {
        if (typeof root.reanchorStudiosAfterSculpt === 'function') root.reanchorStudiosAfterSculpt(before, { bakeFairwaysOnly: true, bakeAll: true });
    }
    // Digs the pond; false when the ground is no longer fit for it (something was built or dug there since the map was drawn)
    function dig(hole, pts, kind) {
        const geo = root._arcadePlaneGeo, wd = root.waterData;
        if (!hole || !pts || pts.length < 3 || !geo || !wd) return false;
        const pos = geo.attributes.position.array;
        let lo = Infinity, hi = -Infinity, wet = false;
        eachPoint(pts, BANK, function (i, out) {
            if (wd[i] > -90 && pos[i * 3 + 2] < wd[i] + 0.1) wet = true;
            if (out > 0) { lo = Math.min(lo, pos[i * 3 + 2]); hi = Math.max(hi, pos[i * 3 + 2]); }
        });
        if (wet || !isFinite(lo) || hi - lo > FLAT + 0.7) return false;
        let any = false;
        for (let i = 0; i < wd.length && !any; i++) any = wd[i] > -90;
        const before = new Float32Array(pos), level = lo - DROP;
        eachPoint(pts, BANK, function (i, out, shore) {
            // the ground slopes evenly through the water's surface: the shore is then drawn where the two meet, a smooth line, and not
            // along the grid points (a step there made it a saw blade)
            const h = pos[i * 3 + 2], edge = level + 0.2 * out;
            const now = Math.min(h, out > 0 ? edge + (h - edge) * smooth(out / BANK) : level - Math.min(DEEP, shore * 0.45));
            pos[i * 3 + 2] = now;
            if (out > 0 && !(out < 1.5 && now < level + 0.1)) return;
            wd[i] = level;
            if (root.waterBaseZ) root.waterBaseZ[i] = level;
        });
        bake(before);
        // the first water of the plate is a lake; on a plate with a sea the choice stays the plate's
        if (!any && root.setWaterType) root.setWaterType('LAKE');
        groundChanged();
        hole.ponds = (hole.ponds || []).concat([{ kind: kind, points: pts.map(function (p) { return { x: p.x, z: p.z }; }) }]);
        return true;
    }
    // Closes the hole's ponds: the water goes, and the bed and the bank are stretched smoothly between the ground round them. One that was
    // drained by hand meanwhile is only forgotten: the ground there is the builder's own now. Returns how many were closed
    function fill(hole) {
        const list = (hole && hole.ponds) || [], geo = root._arcadePlaneGeo, wd = root.waterData;
        if (!list.length || !geo || !wd) return 0;
        const pos = geo.attributes.position.array, row = root.TERRAIN_SEGS + 1, before = new Float32Array(pos);
        let n = 0;
        list.forEach(function (pond) {
            const free = [];
            let all = 0, wet = 0;
            eachPoint(pond.points, BANK, function (i, out) { free.push(i); if (!out) { all++; if (wd[i] > -90) wet++; } });
            if (!all || wet < all * 0.5) return;
            const inside = new Set(free), rim = [];
            const next = function (i) { const c = i % row, r = (i - c) / row, a = []; if (c > 0) a.push(i - 1); if (c < row - 1) a.push(i + 1); if (r > 0) a.push(i - row); if (r < row - 1) a.push(i + row); return a; };
            const nb = free.map(next);
            nb.forEach(function (a) { a.forEach(function (j) { if (!inside.has(j)) rim.push(pos[j * 3 + 2]); }); });
            const mean = rim.length ? rim.reduce(function (a, b) { return a + b; }, 0) / rim.length : 0;
            free.forEach(function (i) { pos[i * 3 + 2] = mean; wd[i] = -99; if (root.waterBaseZ) root.waterBaseZ[i] = -99; });
            for (let k = 0; k < 160; k++) free.forEach(function (i, q) {
                let s = 0;
                nb[q].forEach(function (j) { s += pos[j * 3 + 2]; });
                pos[i * 3 + 2] += 1.85 * (s / nb[q].length - pos[i * 3 + 2]);
            });
            n++;
        });
        hole.ponds = null;
        if (n) { bake(before); groundChanged(); }
        return n;
    }
    // the outlines of every pond the map has dug on this plate (trees keep off their banks)
    function built() {
        let out = [];
        (root.courseHoles || []).forEach(function (h) { ((h && h.ponds) || []).forEach(function (p) { out.push(p.points); }); });
        return out;
    }

    root.HolePond = { KINDS: KINDS, GAP: GAP, BANK: BANK, FLAT: FLAT, find: find, greenBlend: greenBlend, dig: dig, fill: fill, built: built, groundChanged: groundChanged, bake: bake, polyGap: polyGap, lineGap: lineGap };
    if (typeof module !== 'undefined' && module.exports) module.exports = root.HolePond;
})(typeof window !== 'undefined' ? window : globalThis);
