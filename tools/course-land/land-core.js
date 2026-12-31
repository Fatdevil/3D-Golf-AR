// A piece of real ground to plan a whole course on (route-core.js): the map inside a boundary drawn by hand, as grids of 5 m. Pure: takes the
// OpenStreetMap data and a height function, reads no files. What the ground was used for as golf is left out (stripGolf), so the plan is made
// from the land alone, and all ground inside the boundary that the map does not know as something else counts as woods.
// Metres: x east, y north, from the middle of the boundary; every point can be turned back to lat/lon (land.proj.inv).
(function (root) {
    'use strict';
    const STEP = 5, ROUND = 350;   // m a cell; m of map kept round the boundary

    // the data without its golf: the holes, greens, bunkers and paths, and the openings cut in the woods for them
    function stripGolf(data, inside) {
        const golf = function (t) { return !!t && (t.golf != null || t.leisure === 'golf_course'); };
        const way = function (w) {
            const t = w.tags || {};
            if (golf(t)) return false;
            if (/^(path|footway|track|cycleway|bridleway|steps)$/.test(t.highway || '') || t.landuse === 'grass') return !inside(w);   // the course's own paths and lawns
            return true;
        };
        return { nodes: data.nodes, ways: data.ways.filter(way), relations: data.relations.filter(function (r) { return !golf(r.tags); }) };
    }

    // metres to the nearest cell where on[k] is set (exact, Felzenszwalb & Huttenlocher); a map with none: a kilometre everywhere
    function distance(on, w, h, step) {
        const INF = 1e9, d = new Float64Array(w * h), n = Math.max(w, h), f = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
        for (let k = 0; k < d.length; k++) d[k] = on[k] ? 0 : INF;
        const line = function (len, get, set) {
            for (let q = 0; q < len; q++) f[q] = get(q);
            let k = 0; v[0] = 0; z[0] = -INF; z[1] = INF;
            for (let q = 1; q < len; q++) {
                let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
                while (s <= z[k]) { k--; s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); }
                k++; v[k] = q; z[k] = s; z[k + 1] = INF;
            }
            k = 0;
            for (let q = 0; q < len; q++) { while (z[k + 1] < q) k++; set(q, (q - v[k]) * (q - v[k]) + f[v[k]]); }
        };
        for (let x = 0; x < w; x++) line(h, function (q) { return d[q * w + x]; }, function (q, a) { d[q * w + x] = a; });
        for (let y = 0; y < h; y++) line(w, function (q) { return d[y * w + q]; }, function (q, a) { d[y * w + q] = a; });
        const out = new Float32Array(w * h);
        for (let k = 0; k < out.length; k++) out[k] = d[k] >= INF / 2 ? 1000 : Math.sqrt(d[k]) * step;
        return out;
    }
    // a grid smoothed by a box of (2r + 1) cells, twice
    function smooth(a, w, h, r) {
        let src = a;
        for (let pass = 0; pass < 4; pass++) {
            const out = new Float32Array(w * h), along = pass % 2 === 0, len = along ? w : h, rows = along ? h : w, at = function (i, q) { return along ? i * w + q : q * w + i; };
            for (let i = 0; i < rows; i++) {
                let s = 0, n = 0;
                for (let q = 0; q < Math.min(len, r); q++) { s += src[at(i, q)]; n++; }
                for (let q = 0; q < len; q++) {
                    if (q + r < len) { s += src[at(i, q + r)]; n++; }
                    if (q - r - 1 >= 0) { s -= src[at(i, q - r - 1)]; n--; }
                    out[at(i, q)] = s / n;
                }
            }
            src = out;
        }
        return src;
    }

    // the kinds of ground kept as letters (world-server/ground.js cover): (lat, lon) -> its letter
    function coverSampler(g) { return function (lat, lon) { const c = Math.floor((lon - g.west) / g.dLon), r = Math.floor((lat - g.south) / g.dLat); return c < 0 || r < 0 || c >= g.w || r >= g.h ? '-' : g.kinds[r * g.w + c]; }; }

    // opts: { core: osm-course-core.js, cover: landcover.js, data (parseOsm), ring: [{ lat, lon }] the boundary, height(lat, lon), course: true when there is a golf course on it now,
    //   kinds: what a satellite says the ground is (world-server/ground.js cover), for the ground the map says nothing of. Without it that ground is woods }
    function build(opts) {
        const core = opts.core, cover = opts.cover, G = core.geom, C = cover.C, ringLL = opts.ring;
        let la0 = 90, la1 = -90, lo0 = 180, lo1 = -180;
        ringLL.forEach(function (p) { la0 = Math.min(la0, p.lat); la1 = Math.max(la1, p.lat); lo0 = Math.min(lo0, p.lon); lo1 = Math.max(lo1, p.lon); });
        const proj = G.projector((la0 + la1) / 2, (lo0 + lo1) / 2), P = function (n) { return proj.fwd(n.lat, n.lon); };
        const ring = ringLL.map(P), bb = G.bbox(ring);
        const sw = proj.inv(bb.x0 - ROUND, bb.y0 - ROUND), ne = proj.inv(bb.x1 + ROUND, bb.y1 + ROUND);
        const within = function (w) { const n = w.nodes.map(function (id) { return opts.data.nodes.get(id); }).filter(Boolean); return n.length > 0 && n.filter(function (q) { return G.inPoly(P(q), ring); }).length * 2 > n.length; };
        const data = stripGolf(opts.data, within);
        const g = cover.paint(data, proj, { south: sw.lat, west: sw.lon, north: ne.lat, east: ne.lon }, core, STEP), w = g.w, h = g.h, n = w * h;
        const X = function (c) { return g.x0 + (c + 0.5) * STEP; }, Y = function (r) { return g.y0 + (r + 0.5) * STEP; };
        // sea that reaches no coastline is a fault of the painting (each cell takes the side of the nearest piece of coast): it is land
        // (sea that the map has as an area, as the world map's tiles do, is what it says)
        const coast = new Uint8Array(n), seen = new Uint8Array(n), drawn = !data.ways.some(function (q) { return q.tags.natural === 'coastline'; }) && data.ways.some(function (q) { return q.tags.water === 'sea'; });
        data.ways.forEach(function (q) { if (q.tags.natural === 'coastline') cover.stampLine(g, q.nodes.map(function (id) { return data.nodes.get(id); }).filter(Boolean).map(P), 3 * STEP, function (k) { coast[k] = 1; }); });
        for (let k0 = 0; k0 < n; k0++) {
            if (drawn || g.cls[k0] !== C.SEA || seen[k0]) continue;
            const list = [k0]; let touches = false; seen[k0] = 1;
            for (let i = 0; i < list.length; i++) {
                const k = list[i], c = k % w; if (coast[k]) touches = true;
                [c > 0 ? k - 1 : -1, c < w - 1 ? k + 1 : -1, k - w, k + w].forEach(function (m) { if (m >= 0 && m < n && !seen[m] && g.cls[m] === C.SEA) { seen[m] = 1; list.push(m); } });
            }
            if (!touches) list.forEach(function (k) { g.cls[k] = C.UNKNOWN; });
        }
        const inside = new Uint8Array(n), raw = new Float32Array(n), soft = new Uint8Array(n), sky = opts.kinds ? coverSampler(opts.kinds) : null, AS = { w: C.FOREST, o: C.GRASS, f: C.FARM, b: C.TOWN, r: C.SAND, s: C.SAND, a: C.WATER, m: C.DUNE };
        for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
            const k = r * w + c, p = { x: X(c), y: Y(r) }, q = proj.inv(p.x, p.y);
            if (G.inPoly(p, ring)) inside[k] = 1;
            raw[k] = opts.height ? opts.height(q.lat, q.lon) : 0;
            if (sky && g.cls[k] === C.UNKNOWN) { const m = sky(q.lat, q.lon); g.cls[k] = AS[m] === undefined ? C.UNKNOWN : AS[m]; if (m === 'm') soft[k] = 1; }
        }
        // the ground the map knows nothing of, inside: woods; where a course lies now (opts.course) also its clearings
        for (let k = 0; k < n; k++) if (inside[k] && (g.cls[k] === C.UNKNOWN || opts.course && (g.cls[k] === C.GRASS || g.cls[k] === C.SAND || g.cls[k] === C.TOWN))) g.cls[k] = C.FOREST;
        // the sea's floor is in the heights: the sea, and the strip by it that the floor bleeds into, is not under 0. Other land may be (a polder, the Dead Sea)
        const dSea = distance(g.cls.map(function (v) { return v === C.SEA ? 1 : 0; }), w, h, STEP);
        for (let k = 0; k < n; k++) if (raw[k] < 0 && dSea[k] <= 60) raw[k] = 0;
        // the wetlands (landcover.js paints them as dunes with the heaths): soft ground
        const wet = { x0: g.x0, y0: g.y0, step: STEP, w: w, h: h, cls: soft };
        data.ways.forEach(function (q) { if (q.tags.natural === 'wetland' && q.nodes[0] === q.nodes[q.nodes.length - 1]) cover.fillPoly(wet, q.nodes.map(function (id) { return data.nodes.get(id); }).filter(Boolean).map(P), 1); });
        data.relations.forEach(function (q) { if (q.tags.natural === 'wetland') core.relationRings(data, q).forEach(function (o) { if (o[0] === o[o.length - 1]) cover.fillPoly(wet, o.map(P), 1); }); });
        // roads cars drive on are kept clear of; tracks and drives can be moved
        const road = new Uint8Array(n), drive = new Uint8Array(n);
        data.ways.forEach(function (q) {
            const t = q.tags || {}, big = /^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street)(_link)?$/.test(t.highway || '');
            if (!big && t.highway !== 'service') return;
            cover.stampLine(g, q.nodes.map(function (id) { return data.nodes.get(id); }).filter(Boolean).map(P), 6, function (k) { (big ? road : drive)[k] = 1; });
        });
        return finish({ w: w, h: h, x0: g.x0, y0: g.y0, proj: proj, ring: ring, cls: g.cls, C: C, inside: inside, wet: wet.cls, road: road, drive: drive, raw: raw });
    }
    // the land from its grids: what is worked out from them (distances, smoothed heights, the size)
    function finish(g) {
        const w = g.w, h = g.h, n = w * h, C = g.C, inside = g.inside, road = g.road, drive = g.drive, raw = g.raw, wet = { cls: g.wet };
        const mask = function (fn) { const o = new Uint8Array(n); for (let k = 0; k < n; k++) if (fn(k)) o[k] = 1; return o; };
        const water = mask(function (k) { return g.cls[k] === C.WATER || g.cls[k] === C.SEA; });
        // lakes and ponds; a stream is a line of single cells: played over anywhere, only no green or landing in it
        const d1 = distance(mask(function (k) { return !water[k]; }), w, h, STEP), core2 = mask(function (k) { return d1[k] > 7.5; }), dc = distance(core2, w, h, STEP), pond = mask(function (k) { return water[k] && dc[k] <= 9; });
        const height = smooth(raw, w, h, 2), broad = smooth(raw, w, h, 12);   // 25 m: what a hole feels (the tiles have some of the treetops in them); 125 m: the lie of the land
        const out = distance(mask(function (k) { return !inside[k]; }), w, h, STEP);
        const land = {
            step: STEP, w: w, h: h, x0: g.x0, y0: g.y0, proj: g.proj, ring: g.ring, cls: g.cls, C: C, inside: inside, pond: pond, water: water, wet: wet.cls, road: road, drive: drive, height: height, raw: raw, broad: broad,
            building: mask(function (k) { return g.cls[k] === C.BUILDING; }),
            dEdge: out, dWater: distance(water, w, h, STEP), dPond: distance(pond, w, h, STEP), dRoad: distance(road, w, h, STEP), dDrive: distance(mask(function (k) { return road[k] || drive[k]; }), w, h, STEP), dWet: distance(wet.cls, w, h, STEP)
        };
        land.dBuilding = distance(land.building, w, h, STEP);
        land.index = function (x, y) { const c = Math.floor((x - g.x0) / STEP), r = Math.floor((y - g.y0) / STEP); return c < 0 || r < 0 || c >= w || r >= h ? -1 : r * w + c; };
        land.at = function (grid, x, y, other) { const k = land.index(x, y); return k < 0 ? (other || 0) : grid[k]; };
        // metres, bilinear between the cells' middles
        land.heightAt = function (x, y) {
            const fx = Math.max(0, Math.min(w - 1.001, (x - g.x0) / STEP - 0.5)), fy = Math.max(0, Math.min(h - 1.001, (y - g.y0) / STEP - 0.5)), c = Math.floor(fx), r = Math.floor(fy), u = fx - c, v = fy - r, k = r * w + c;
            return (height[k] * (1 - u) + height[k + 1] * u) * (1 - v) + (height[k + w] * (1 - u) + height[k + w + 1] * u) * v;
        };
        // how much of the ground can hold golf: hectares, by what stands in the way
        const ha = STEP * STEP / 1e4, S = { total: 0, water: 0, built: 0, steep: 0, wet: 0, usable: 0 };
        for (let r = 1; r < h - 1; r++) for (let c = 1; c < w - 1; c++) {
            const k = r * w + c; if (!inside[k]) continue;
            S.total += ha;
            const s = Math.sqrt((height[k + 1] - height[k - 1]) * (height[k + 1] - height[k - 1]) + (height[k + w] - height[k - w]) * (height[k + w] - height[k - w])) / (2 * STEP);
            if (pond[k]) S.water += ha; else if (land.dBuilding[k] < 25 || land.dRoad[k] < 15) S.built += ha; else if (s > 0.2) S.steep += ha; else { S.usable += ha; if (wet.cls[k]) S.wet += ha; }
        }
        Object.keys(S).forEach(function (k) { S[k] = Math.round(S[k] * 10) / 10; });
        land.size = S;
        return land;
    }

    // a land as text, for the trial page: a byte a cell with what is there, run by run, and the heights in centimetres, each as the step from the one before
    const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    // numbers as text, six bits a letter: 5 of the number and one that says there is more
    const letters = function (v) { let s = ''; do { s += B64[(v & 31) | (v > 31 ? 32 : 0)]; v = Math.floor(v / 32); } while (v); return s; };
    function pack(land) {
        const n = land.w * land.h, kinds = []; let map = '', heights = '', run = 0, was = -1, z = 0;
        const flush = function () { if (run) map += letters(was) + letters(run); };
        for (let k = 0; k < n; k++) {
            const key = [land.cls[k], land.inside[k], land.road[k], land.drive[k], land.wet[k]].join(); let i = kinds.indexOf(key); if (i < 0) i = kinds.push(key) - 1;
            if (i !== was) { flush(); was = i; run = 0; } run++;
            const c = Math.round(land.raw[k] * 100), d = c - z; z = c; heights += letters(d < 0 ? -2 * d - 1 : 2 * d);
        }
        flush();
        return { format: 'course-land/1', w: land.w, h: land.h, x0: land.x0, y0: land.y0, C: land.C, ring: land.ring.map(function (p) { return [Math.round(p.x * 10) / 10, Math.round(p.y * 10) / 10]; }), kinds: kinds, map: map, heights: heights };
    }
    function unpack(o) {
        const n = o.w * o.h, back = {}, g = { w: o.w, h: o.h, x0: o.x0, y0: o.y0, C: o.C, ring: o.ring.map(function (p) { return { x: p[0], y: p[1] }; }), raw: new Float32Array(n) }, names = ['cls', 'inside', 'road', 'drive', 'wet'];
        for (let i = 0; i < 64; i++) back[B64[i]] = i;
        names.forEach(function (q) { g[q] = new Uint8Array(n); });
        const reader = function (s) { let i = 0; return function () { let v = 0, m = 1, c; do { c = back[s[i++]]; v += (c & 31) * m; m *= 32; } while (c & 32); return v; }; };
        const kinds = o.kinds.map(function (s) { return s.split(',').map(Number); }), m = reader(o.map), z = reader(o.heights);
        for (let k = 0; k < n;) { const q = kinds[m()]; for (let r = m(); r > 0; r--, k++) names.forEach(function (name, i) { g[name][k] = q[i]; }); }
        for (let k = 0, c = 0; k < n; k++) { const v = z(); c += v % 2 ? -(v + 1) / 2 : v / 2; g.raw[k] = c / 100; }
        return finish(g);
    }

    const api = { pack: pack, unpack: unpack, STEP: STEP, ROUND: ROUND, build: build, stripGolf: stripGolf, distance: distance, smooth: smooth };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.CourseLand = api;
})(typeof window !== 'undefined' ? window : globalThis);
