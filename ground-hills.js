/**
 * ground-hills.js: gentle or marked hills over the whole plate (window.GroundHills), the blueprint's "Mark" choice.
 *
 *   field(seed)                      the shape of the hills: broad waves, about -1..1 (pure)
 *   weights(row, step, locked)       0 on ground that must stay, rising to 1 some way from it and from the plate's edge (pure)
 *   scale(base, w, f, relief, row)   how much of the field makes the ground `relief` metres from its lowest to its highest point (pure)
 *   set(level, seed, o)              the ground gets the hills (browser). 'NONE' gives back the ground as it was, to the last decimal
 *
 * The hills lie on top of the ground (`base`) and are never mixed into it, so another variant replaces the one before it.
 * What must stay: built holes, water, roads, walls and buildings, and ground the builder has shaped. That ground is known by comparing with
 * what the plate had when it was new (fresh), or what the last hills made it. On a course that was loaded there is nothing to compare
 * with: there every place that is not at the plate's plain level counts as shaped.
 */
(function (root) {
    'use strict';
    const LEVELS = { SOFT: 9, HILLY: 18 };   // m from the lowest to the highest point. Above 18 m the holes start to run out of room
    const EDGE = 45;         // m: the land outside the plate is flat, so the hills run out towards the edge
    const PAD = 6;           // m round what must stay that stays too
    const FEATHER = 34;      // m over which the hills grow outside that: 18 m of relief stays a playable slope
    const SHAPED = 0.02;     // m of difference that counts as shaped
    const MIN_ROOM = 0.15;   // part of the plate that has to be free for hills

    function rngOf(a) {
        a = a | 0;
        return function () { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    }
    function smooth(t) { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); }

    // Seven waves of 110-260 m in different directions; the long ones are the high ones
    function field(seed) {
        const r = rngOf(seed), w = [];
        let sum = 0;
        for (let i = 0; i < 7; i++) {
            const a = r() * Math.PI * 2, L = 110 + 150 * r();
            w.push([Math.cos(a) * Math.PI * 2 / L, Math.sin(a) * Math.PI * 2 / L, r() * Math.PI * 2, L]);
            sum += L;
        }
        return function (x, z) {
            let s = 0;
            for (let i = 0; i < 7; i++) s += w[i][3] * Math.sin(x * w[i][0] + z * w[i][1] + w[i][2]);
            return s / sum * 2;
        };
    }

    // locked: 1 for every grid point that must stay. The distance to the nearest one is found with two sweeps over the grid
    function weights(row, step, locked) {
        const n = row * row, d = new Float32Array(n), a = step, b = step * Math.SQRT2;
        for (let i = 0; i < n; i++) d[i] = locked[i] ? 0 : 1e6;
        for (let r = 0; r < row; r++) for (let c = 0; c < row; c++) {
            const i = r * row + c;
            if (c && d[i - 1] + a < d[i]) d[i] = d[i - 1] + a;
            if (r) {
                if (d[i - row] + a < d[i]) d[i] = d[i - row] + a;
                if (c && d[i - row - 1] + b < d[i]) d[i] = d[i - row - 1] + b;
                if (c < row - 1 && d[i - row + 1] + b < d[i]) d[i] = d[i - row + 1] + b;
            }
        }
        for (let r = row - 1; r >= 0; r--) for (let c = row - 1; c >= 0; c--) {
            const i = r * row + c;
            if (c < row - 1 && d[i + 1] + a < d[i]) d[i] = d[i + 1] + a;
            if (r < row - 1) {
                if (d[i + row] + a < d[i]) d[i] = d[i + row] + a;
                if (c < row - 1 && d[i + row + 1] + b < d[i]) d[i] = d[i + row + 1] + b;
                if (c && d[i + row - 1] + b < d[i]) d[i] = d[i + row - 1] + b;
            }
        }
        for (let r = 0; r < row; r++) for (let c = 0; c < row; c++) {
            const i = r * row + c, edge = Math.min(r, c, row - 1 - r, row - 1 - c) * step;
            d[i] = smooth((d[i] - PAD) / FEATHER) * smooth(edge / EDGE);
        }
        return d;
    }

    // every fourth grid point each way is enough to measure broad hills. Measured where the hills have the ground to themselves: hills that were
    // left round a built hole are not the plate's own height
    function sample(base, w, f, row, step) {
        const half = (row - 1) * step / 2, out = [];
        for (let r = 0; r < row; r += 4) for (let c = 0; c < row; c += 4) {
            const i = r * row + c;
            if (w[i] > 0.5) out.push([base[i], w[i] * f(c * step - half, r * step - half)]);
        }
        return out;
    }
    function reliefOf(pts, k) {
        let lo = Infinity, hi = -Infinity;
        for (let i = 0; i < pts.length; i++) { const h = pts[i][0] + k * pts[i][1]; if (h < lo) lo = h; if (h > hi) hi = h; }
        return pts.length ? hi - lo : 0;
    }
    // 0 when the ground is that hilly already
    function scale(base, w, f, relief, row, step) {
        const pts = sample(base, w, f, row, step);
        if (!pts.length || reliefOf(pts, 0) > relief - 1.5) return 0;
        let lo = 0, hi = relief * 4;
        for (let k = 0; k < 24; k++) { const m = (lo + hi) / 2; if (reliefOf(pts, m) > relief) hi = m; else lo = m; }
        return lo;
    }

    // ---- the plate's ground (browser) ----
    // R: { base, w, out, level, seed, shaped }: the ground without hills, where they may lie, what the two make together. Never changed once
    // made (undo steps point to it); a new choice makes a new one
    let R = null;
    function grid() {
        const geo = root._arcadePlaneGeo, segs = root.TERRAIN_SEGS, size = root.TERRAIN_SIZE || 600;
        return geo && segs ? { pos: geo.attributes.position.array, row: segs + 1, step: size / segs, half: size / 2 } : null;
    }
    function heights(g) { const n = g.row * g.row, h = new Float32Array(n); for (let i = 0; i < n; i++) h[i] = g.pos[i * 3 + 2]; return h; }
    // The plate is new: its ground as it is now is nobody's work yet
    function fresh() {
        const g = grid();
        if (!g) { R = null; return; }
        const h = heights(g);
        R = { base: h, out: h, w: null, level: 'NONE', seed: 0, shaped: new Uint8Array(h.length) };
    }
    // Another course is loaded: what was known about the ground does not hold for it
    function reset() { R = null; }
    function unknown(h) {
        const s = [];
        for (let i = 0; i < h.length; i += 53) s.push(h[i]);
        s.sort(function (a, b) { return a - b; });
        const plain = s[s.length >> 1], shaped = new Uint8Array(h.length);
        for (let i = 0; i < h.length; i++) if (Math.abs(h[i] - plain) > 0.05) shaped[i] = 1;
        return { base: h, out: h, w: null, level: 'NONE', seed: 0, shaped: shaped };
    }

    // Marks what stands on the ground, or is dug into it
    function lockBuilt(g, locked) {
        const HG = root.HoleGenerator, row = g.row, at = function (v) { return Math.max(0, Math.min(row - 1, v)); };
        const disc = function (x, z, r) {
            if (!isFinite(x) || !isFinite(z)) return;
            for (let j = at(Math.floor((z - r + g.half) / g.step)); j <= at(Math.ceil((z + r + g.half) / g.step)); j++)
                for (let i = at(Math.floor((x - r + g.half) / g.step)); i <= at(Math.ceil((x + r + g.half) / g.step)); i++)
                    if (Math.hypot(i * g.step - g.half - x, j * g.step - g.half - z) <= r) locked[j * row + i] = 1;
        };
        const line = function (a, b, r) {
            const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 2));
            for (let k = 0; k <= n; k++) disc(a.x + (b.x - a.x) * k / n, a.z + (b.z - a.z) * k / n, r);
        };
        const area = function (pts) {
            let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
            pts.forEach(function (p) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); });
            for (let j = at(Math.floor((z0 + g.half) / g.step)); j <= at(Math.ceil((z1 + g.half) / g.step)); j++)
                for (let i = at(Math.floor((x0 + g.half) / g.step)); i <= at(Math.ceil((x1 + g.half) / g.step)); i++)
                    if (HG.inPoly(i * g.step - g.half, j * g.step - g.half, pts)) locked[j * row + i] = 1;
            pts.forEach(function (p, k) { line(p, pts[(k + 1) % pts.length], 2); });
        };
        const o = HG.otherHoles(root.courseHoles, -1);
        ((o && o.polygons) || []).forEach(area);
        ((o && o.points) || (Array.isArray(o) ? o : [])).forEach(function (p) { disc(p.x, p.z, 5); });
        (root.courseHoles || []).forEach(function (h) {
            if (!h) return;
            Object.keys(h.tees || {}).forEach(function (k) { if (h.tees[k]) disc(h.tees[k].x, h.tees[k].z, 6); });
            if (h.flag) disc(h.flag.x, h.flag.z, 14);
            (h.envObjects || []).forEach(function (e) {
                const pts = e && [e.splineData, e.points, e.collisionData].filter(function (p) { return p && p.length > 1 && typeof p[0].x === 'number'; })[0];
                if (pts) for (let i = 0; i < pts.length - 1; i++) line(pts[i], pts[i + 1], 5);
                else if (e && e.mesh && e.mesh.position) disc(e.mesh.position.x, e.mesh.position.z, 10);
            });
        });
        // houses and other things with a floor; a tree stands on any slope and just follows the ground
        HG.collectObjects().forEach(function (p) { if (p.r >= 3) disc(p.x, p.z, p.r + 2); });
        // building blocks stand at the height they were put at and do not follow the ground
        (root.buildingBlocks || []).forEach(function (b) { if (b && b.active !== false && b.mesh && b.mesh.parent !== null && b.mesh.position) disc(b.mesh.position.x, b.mesh.position.z, (b.radius || 2.5) + 2); });
        const wd = root.waterData;
        if (wd) for (let i = 0; i < wd.length && i < locked.length; i++) if (wd[i] > -90) locked[i] = 1;
    }

    // The ground as it is now, with where hills may lie on it: { base, w, shaped }. Hills that lie on ground that has to stay from now on (a
    // hole was built there) become part of the base there
    function ready(g) {
        const now = heights(g), cur = R && R.base.length === now.length ? R : unknown(now), n = now.length;
        const shaped = new Uint8Array(cur.shaped), base = new Float32Array(cur.base);
        for (let i = 0; i < n; i++) if (Math.abs(now[i] - cur.out[i]) > SHAPED) shaped[i] = 1;
        const locked = new Uint8Array(shaped);
        lockBuilt(g, locked);
        const w = weights(g.row, g.step, locked);
        for (let i = 0; i < n; i++) {
            if (locked[i] || w[i] === 0) { base[i] = now[i]; continue; }
            const keep = cur.w && cur.w[i] > 0 ? Math.min(1, w[i] / cur.w[i]) : 1;
            if (keep < 1) base[i] = cur.base[i] + (cur.out[i] - cur.base[i]) * (1 - keep);
        }
        return { base: base, w: w, shaped: shaped, now: now };
    }
    function make(q, level, seed, g, k) {
        if (level === 'NONE') return q.base;
        const f = field(seed), out = new Float32Array(q.base);
        for (let r = 0, i = 0; r < g.row; r++) for (let c = 0; c < g.row; c++, i++) if (q.w[i] > 0) out[i] += k * q.w[i] * f(c * g.step - g.half, r * g.step - g.half);
        return out;
    }
    // What the ground would be at a point, before it is made
    function heightOf(q, f, k, g) {
        return function (x, z) {
            const u = Math.max(0, Math.min(g.row - 1.001, (x + g.half) / g.step)), v = Math.max(0, Math.min(g.row - 1.001, (z + g.half) / g.step));
            const c = Math.floor(u), r = Math.floor(v), a = u - c, b = v - r, i = r * g.row + c;
            const mix = function (m) { return (m[i] * (1 - a) + m[i + 1] * a) * (1 - b) + (m[i + g.row] * (1 - a) + m[i + g.row + 1] * a) * b; };
            return mix(q.base) + k * mix(q.w) * f(x, z);
        };
    }

    // level: 'NONE' | 'SOFT' | 'HILLY'. seed: which hills; without one a few are tried and the one that suits o.misfits best is taken
    // (o.misfits(heightAt): how many planned holes would lose their spot). Returns { ok, level, seed } or { ok: false, why: 'hilly' | 'room' }
    function set(level, seed, o) {
        const g = grid();
        if (!g || (level !== 'NONE' && !LEVELS[level])) return { ok: false, why: 'room' };
        const q = ready(g), relief = LEVELS[level];
        let k = 0;
        if (relief) {
            let free = 0;
            for (let i = 0; i < q.w.length; i++) if (q.w[i] > 0.5) free++;
            if (free < q.w.length * MIN_ROOM) return { ok: false, why: 'room' };
            if (seed != null) k = scale(q.base, q.w, field(seed), relief, g.row, g.step);
            else {
                let best = null;
                for (let t = 0; t < 8 && !(best && best.bad === 0); t++) {
                    const s = 1 + Math.floor(Math.random() * 1e9), f = field(s), ks = scale(q.base, q.w, f, relief, g.row, g.step);
                    if (!ks) break;
                    const bad = o && o.misfits ? o.misfits(heightOf(q, f, ks, g)) : 0;
                    if (!best || bad < best.bad) best = { seed: s, k: ks, bad: bad };
                }
                if (best) { seed = best.seed; k = best.k; }
            }
            if (!k) return { ok: false, why: 'hilly' };
        }
        const out = make(q, level, seed, g, k);
        if (typeof root.saveUndoState === 'function') root.saveUndoState();
        const before = new Float32Array(g.pos);
        for (let i = 0; i < out.length; i++) g.pos[i * 3 + 2] = out[i];
        R = { base: q.base, out: out, w: q.w, level: level, seed: level === 'NONE' ? 0 : seed, shaped: q.shaped };
        if (root.HolePond) { root.HolePond.bake(before); root.HolePond.groundChanged(); }
        root._editRev = (root._editRev || 0) + 1;
        clearTimeout(set.timer);
        set.timer = setTimeout(function () { if (typeof root.saveLevel === 'function') root.saveLevel(false, true); }, 400);
        return { ok: true, level: R.level, seed: R.seed };
    }
    function state() { return { level: R ? R.level : 'NONE', seed: R ? R.seed : 0, sig: R ? R.level + R.seed : 'NONE0' }; }

    root.GroundHills = {
        LEVELS: LEVELS, field: field, weights: weights, scale: scale, fresh: fresh, reset: reset, set: set, state: state,
        // for the builder's own undo steps: what they hold is put back with the ground
        keep: function () { return R; }, restore: function (r) { R = r || null; }
    };
    if (typeof module !== 'undefined' && module.exports) module.exports = root.GroundHills;
})(typeof window !== 'undefined' ? window : globalThis);
