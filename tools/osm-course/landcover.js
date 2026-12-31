// What lies round a real course: the land cover of the map (OpenStreetMap) painted to a grid, and for every plate the part of it round
// the plate, turned and moved as the plate's holes are (osm-course-core.js convert). The builder paints the surroundings from it
// (arcade-landcover.js): the sea, the beach, the dunes, the town, the roads, the other fairways and the woods where they really are,
// instead of one colour per side and a belt of trees all round. Its four sides (the class that covers most of a band outside each
// edge) set the side colours beyond the grid, and whether the side grows a forest.
//
// The data: the OSM API's map call in tiles (a town is more than the 50 000 nodes one call may hold) over the course and SURROUND_M
// round it, cut down to what is painted (reduce) and kept next to the course as <name>.surround.json.gz.
(function (root) {
    'use strict';

    const SURROUND_M = 1300;      // fetched round the course's box
    const EXTENT = 2400;          // the plate's grid: this many metres a side, centred on the plate (900 m beyond each edge)
    const STEP = 5;               // m a cell
    const SIDE_BAND = [20, 300];  // m outside an edge: the band whose woods give that side its trees (the belt of trees is 250 m deep)
    const MIN_KNOWN = 0.4;        // of a band on the map, for it to set its side
    const OUTER_BAND = [600, 880]; // m outside an edge: the band whose cover sets that side's colour (shown beyond the grid, which ends 900 m out)

    // the classes (arcade-landcover.js gives each its colour from the biome)
    const C = { UNKNOWN: 0, SEA: 1, SAND: 2, DUNE: 3, GRASS: 4, FAIRWAY: 5, GREEN: 6, FOREST: 7, FARM: 8, TOWN: 9, ROAD: 10, BUILDING: 11, WATER: 12 };
    const NAMES = ['unknown', 'sea', 'sand', 'dune', 'grass', 'fairway', 'green', 'forest', 'farm', 'town', 'road', 'building', 'water'];
    const UNSET = 255;

    // an area's class from its tags (null: not painted)
    function areaClass(t) {
        if (t.building) return C.BUILDING;
        if (t.natural === 'water' || t.waterway === 'riverbank' || t.landuse === 'reservoir' || t.landuse === 'basin' || t.golf === 'water_hazard' || t.golf === 'lateral_water_hazard') {
            return (t.water === 'tidal' || t.water === 'sea' || t.water === 'lagoon') ? C.SEA : C.WATER;
        }
        if (t.natural === 'bay' || t.natural === 'strait') return C.SEA;
        if (t.golf === 'green' || t.golf === 'putting') return C.GREEN;
        if (t.golf === 'fairway' || t.golf === 'tee' || t.golf === 'driving_range') return C.FAIRWAY;
        if (t.golf === 'bunker' || t.natural === 'beach' || t.natural === 'sand' || t.natural === 'shoal' || t.natural === 'mud') return C.SAND;
        if (t.natural === 'wood' || t.landuse === 'forest') return C.FOREST;
        if (t.natural === 'scrub' || t.natural === 'heath' || t.natural === 'grassland' || t.natural === 'dune' || t.natural === 'wetland' || t.natural === 'bare_rock' || t.leisure === 'nature_reserve') return C.DUNE;
        if (t.landuse === 'farmland' || t.landuse === 'farmyard' || t.landuse === 'orchard' || t.landuse === 'vineyard' || t.landuse === 'allotments') return C.FARM;
        if (/^(residential|commercial|retail|industrial|garages|construction|brownfield|railway|education|religious)$/.test(t.landuse || '') || t.amenity === 'school' || t.amenity === 'university') return C.TOWN;
        if (t.amenity === 'parking' || t.highway === 'pedestrian' || t.area === 'yes' && t.highway) return C.ROAD;
        if (t.golf === 'rough' || t.leisure === 'golf_course' || t.leisure === 'park' || t.leisure === 'garden' || t.leisure === 'pitch' || t.leisure === 'playground' ||
            t.leisure === 'recreation_ground' || t.leisure === 'common' || /^(grass|meadow|recreation_ground|village_green|cemetery|flowerbed)$/.test(t.landuse || '')) return C.GRASS;
        return null;
    }
    // a road's width in metres (null: not painted; footpaths are thinner than a cell)
    const ROAD_W = { motorway: 14, trunk: 11, primary: 9, secondary: 8, tertiary: 7, unclassified: 6, residential: 6, living_street: 5, service: 4, pedestrian: 5, track: 3 };
    function roadWidth(t) { return t.area === 'yes' ? null : (ROAD_W[t.highway] || null); }
    const LINE_WATER_W = { river: 18, canal: 10, stream: 3, ditch: 2, drain: 2 };

    function relevant(t) { return !!(t && (areaClass(t) != null || roadWidth(t) || LINE_WATER_W[t.waterway] || t.natural === 'coastline')); }

    // the data cut down to what is painted: the ways and multipolygons with a class, their nodes (6 decimals: 0.1 m) and the box fetched
    function reduce(data, bounds) {
        const ways = new Map();
        data.ways.forEach(function (w) { ways.set(w.id, w); });
        const keepW = new Set(), rels = [];
        data.ways.forEach(function (w) { if (relevant(w.tags)) keepW.add(w.id); });
        data.relations.forEach(function (r) {
            const t = r.tags || {};
            if (t.type !== 'multipolygon' || areaClass(t) == null) return;
            rels.push(r);
            r.members.forEach(function (m) { if (m.type === 'way' && ways.has(m.ref)) keepW.add(m.ref); });
        });
        const pick = function (t) {
            const o = {};
            ['building', 'natural', 'water', 'waterway', 'landuse', 'leisure', 'golf', 'amenity', 'highway', 'area', 'type', 'tourism'].forEach(function (k) { if (t[k] != null) o[k] = t[k]; });
            // a building's shape (arcade-map-buildings.js builds it): how high, its roof, its colours
            if (o.building) ['building:levels', 'height', 'min_height', 'building:min_level', 'roof:shape', 'roof:levels', 'roof:height', 'roof:colour', 'building:colour', 'building:material', 'roof:material'].forEach(function (k) { if (t[k] != null) o[k] = t[k]; });
            return o;
        };
        const nodesUsed = new Set(), els = [];
        keepW.forEach(function (id) { ways.get(id).nodes.forEach(function (n) { nodesUsed.add(n); }); });
        nodesUsed.forEach(function (id) {
            const n = data.nodes.get(id);
            if (n) els.push({ type: 'node', id: id, lat: +n.lat.toFixed(6), lon: +n.lon.toFixed(6) });
        });
        keepW.forEach(function (id) { const w = ways.get(id); els.push({ type: 'way', id: id, nodes: w.nodes, tags: pick(w.tags) }); });
        rels.forEach(function (r) { els.push({ type: 'relation', id: r.id, tags: pick(r.tags), members: r.members.filter(function (m) { return m.type === 'way' && keepW.has(m.ref); }) }); });
        return { format: 'osm-surround/1', bounds: bounds, elements: els };
    }

    // ---------- painting a grid ----------
    // grid: { x0, y0 (the south-west corner, metres), step, w, h, cls (Uint8Array, row 0 the south) }
    function makeGrid(x0, y0, x1, y1, step) {
        const w = Math.ceil((x1 - x0) / step), h = Math.ceil((y1 - y0) / step);
        const cls = new Uint8Array(w * h).fill(UNSET);
        return { x0: x0, y0: y0, step: step, w: w, h: h, cls: cls };
    }
    // a polygon (metres) filled with v: every cell whose centre is inside (scanline, even-odd)
    function fillPoly(g, ring, v) {
        if (ring.length < 3) return;
        let y0 = Infinity, y1 = -Infinity;
        ring.forEach(function (p) { y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); });
        const r0 = Math.max(0, Math.ceil((y0 - g.y0) / g.step - 0.5)), r1 = Math.min(g.h - 1, Math.floor((y1 - g.y0) / g.step - 0.5));
        const xs = [];
        for (let r = r0; r <= r1; r++) {
            const y = g.y0 + (r + 0.5) * g.step;
            xs.length = 0;
            for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
                const a = ring[i], b = ring[j];
                if ((a.y > y) !== (b.y > y)) xs.push(a.x + (y - a.y) * (b.x - a.x) / (b.y - a.y));
            }
            xs.sort(function (p, q) { return p - q; });
            for (let k = 0; k + 1 < xs.length; k += 2) {
                const c0 = Math.max(0, Math.ceil((xs[k] - g.x0) / g.step - 0.5)), c1 = Math.min(g.w - 1, Math.floor((xs[k + 1] - g.x0) / g.step - 0.5));
                for (let c = c0; c <= c1; c++) g.cls[r * g.w + c] = v;
            }
        }
    }
    // the cells within half of width of a line (each cell at least once: a thin road still shows as a line of cells)
    function stampLine(g, line, width, fn) {
        const rad = Math.max(width / 2, g.step * 0.55);
        for (let i = 1; i < line.length; i++) {
            const a = line[i - 1], b = line[i];
            const cx0 = Math.max(0, Math.floor((Math.min(a.x, b.x) - rad - g.x0) / g.step)), cx1 = Math.min(g.w - 1, Math.floor((Math.max(a.x, b.x) + rad - g.x0) / g.step));
            const cy0 = Math.max(0, Math.floor((Math.min(a.y, b.y) - rad - g.y0) / g.step)), cy1 = Math.min(g.h - 1, Math.floor((Math.max(a.y, b.y) + rad - g.y0) / g.step));
            const dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy;
            for (let r = cy0; r <= cy1; r++) {
                const y = g.y0 + (r + 0.5) * g.step;
                for (let c = cx0; c <= cx1; c++) {
                    const x = g.x0 + (c + 0.5) * g.step;
                    let t = L ? ((x - a.x) * dx + (y - a.y) * dy) / L : 0;
                    t = Math.max(0, Math.min(1, t));
                    const ex = x - a.x - t * dx, ey = y - a.y - t * dy;
                    if (ex * ex + ey * ey <= rad * rad) fn(r * g.w + c, dx * (y - a.y) - dy * (x - a.x));
                }
            }
        }
    }

    // the sea from the coastline (OSM draws it with the land on its left). The coastline's ways are joined into lines; the cells along a
    // line take its segments, and the cells near it the segment of the nearest of those (a breadth-first fill from all at once). Each of
    // these is on the land or the sea side of its nearest point on that segment or the ones beside it: at a corner, on the land
    // side of both segments when the line turns left there (a point of land), of either when it turns right (a bay). From NEAR cells out
    // the fill hands the side itself on: the fill's nearest segment is not quite the nearest far away, and the side of a wrong one drew
    // thin streaks of sea a kilometre inland (a 19 m deep hole in the forest beside hole 3 in Norrmjöle). Without a coastline in the
    // data there is no sea.
    function joinLines(ways) {
        const parts = ways.map(function (w) { return w.slice(); });
        const out = [];
        while (parts.length) {
            let line = parts.shift(), grew = true;
            while (grew) {
                grew = false;
                for (let i = 0; i < parts.length; i++) {
                    if (parts[i][0] === line[line.length - 1]) { line = line.concat(parts[i].slice(1)); parts.splice(i, 1); grew = true; break; }
                    if (parts[i][parts[i].length - 1] === line[0]) { line = parts[i].concat(line.slice(1)); parts.splice(i, 1); grew = true; break; }
                }
            }
            out.push(line);
        }
        return out;
    }
    function landSide(line, si, p) {
        let best = Infinity, bs = si, bt = 0;
        for (let s = Math.max(0, si - 6); s <= Math.min(line.length - 2, si + 6); s++) {
            const a = line[s], b = line[s + 1], dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy;
            let t = L ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / L : 0;
            t = Math.max(0, Math.min(1, t));
            const ex = p.x - a.x - t * dx, ey = p.y - a.y - t * dy, d = ex * ex + ey * ey;
            if (d < best - 1e-9) { best = d; bs = s; bt = t; }
        }
        const cross = function (a, b, q) { return (b.x - a.x) * (q.y - a.y) - (b.y - a.y) * (q.x - a.x); };
        let v = -1;
        if (bt <= 0 && bs > 0) v = bs;
        else if (bt >= 1 && bs + 2 < line.length) v = bs + 1;
        if (v < 0) return cross(line[bs], line[bs + 1], p) > 0;
        const A = line[v - 1], V = line[v], B = line[v + 1];
        const la = cross(A, V, p) > 0, lb = cross(V, B, p) > 0;
        return cross(A, V, B) > 0 ? (la && lb) : (la || lb);
    }
    function paintSea(g, coastLines) {
        if (!coastLines.length) return;
        const lines = coastLines.filter(function (l) { return l.length >= 2; });
        const NEAR = 4, N = g.w * g.h, lineOf = new Int32Array(N).fill(-1), segOf = new Int32Array(N), far = new Uint8Array(N), wet = new Uint8Array(N);
        const queue = new Int32Array(N);
        let qn = 0;
        lines.forEach(function (line, li) {
            for (let s = 0; s + 1 < line.length; s++) {
                stampLine(g, [line[s], line[s + 1]], g.step, function (k) {
                    if (lineOf[k] >= 0) return;
                    lineOf[k] = li; segOf[k] = s; queue[qn++] = k;
                });
            }
        });
        for (let qi = 0; qi < qn; qi++) {
            const k = queue[qi], r = (k / g.w) | 0, c = k - r * g.w;
            if (far[k] < NEAR) wet[k] = landSide(lines[lineOf[k]], segOf[k], { x: g.x0 + (c + 0.5) * g.step, y: g.y0 + (r + 0.5) * g.step }) ? 0 : 1;
            if (wet[k]) g.cls[k] = C.SEA;
            const nb = [c > 0 ? k - 1 : -1, c < g.w - 1 ? k + 1 : -1, r > 0 ? k - g.w : -1, r < g.h - 1 ? k + g.w : -1];
            for (let i = 0; i < 4; i++) {
                const m = nb[i];
                if (m < 0 || lineOf[m] >= 0) continue;
                lineOf[m] = lineOf[k]; segOf[m] = segOf[k]; far[m] = Math.min(NEAR, far[k] + 1); wet[m] = wet[k]; queue[qn++] = m;
            }
        }
    }

    // the whole map painted: the sea, the areas (largest first, so the smaller ones inside lie on top), the golf features, water, roads
    // and buildings; the cells left are town where buildings stand close (gardens, yards), grass elsewhere; outside the box fetched, unknown
    function paint(data, proj, bounds, core, step) {
        const G = core.geom;
        const sw = proj.fwd(bounds.south, bounds.west), ne = proj.fwd(bounds.north, bounds.east);
        const g = makeGrid(sw.x, sw.y, ne.x, ne.y, step || STEP);
        const P = function (n) { return proj.fwd(n.lat, n.lon); };
        const ll = function (w) { const out = []; w.nodes.forEach(function (id) { const n = data.nodes.get(id); if (n) out.push(P(n)); }); return out; };
        const coast = [], areas = [], lines = [];
        data.ways.forEach(function (w) {
            const t = w.tags || {};
            if (t.natural === 'coastline') { coast.push(w.nodes); return; }
            const rw = roadWidth(t);
            if (rw && t.highway) { lines.push({ line: ll(w), w: rw, v: C.ROAD, order: 1 }); return; }
            if (LINE_WATER_W[t.waterway]) { lines.push({ line: ll(w), w: LINE_WATER_W[t.waterway], v: C.WATER, order: 0 }); return; }
            const v = areaClass(t);
            if (v == null || w.nodes.length < 4 || w.nodes[0] !== w.nodes[w.nodes.length - 1]) return;
            const ring = ll(w);
            areas.push({ ring: ring, v: v, a: Math.abs(G.area(ring)) });
        });
        data.relations.forEach(function (r) {
            const t = r.tags || {}, v = areaClass(t);
            if (t.type !== 'multipolygon' || v == null) return;
            // whole outer rings only (a relation cut by the box fetched would close across the map)
            core.relationRings(data, r).forEach(function (ring) {
                if (ring.length < 4 || ring[0] !== ring[ring.length - 1]) return;
                const pr = ring.map(P);
                areas.push({ ring: pr, v: v, a: Math.abs(G.area(pr)) });
            });
        });
        // joined by their nodes, then to metres
        paintSea(g, joinLines(coast).map(function (ids) { return ids.map(function (id) { return data.nodes.get(id); }).filter(Boolean).map(P); }));
        // the order: land cover by size, then the golf, water and buildings on top of it
        const layer = function (v) { return v === C.BUILDING ? 3 : (v === C.WATER || v === C.SEA ? 2 : (v === C.GREEN || v === C.FAIRWAY || v === C.SAND ? 1 : 0)); };
        areas.sort(function (a, b) { return layer(a.v) - layer(b.v) || b.a - a.a; });
        areas.filter(function (a) { return layer(a.v) < 3; }).forEach(function (a) { fillPoly(g, a.ring, a.v); });
        lines.sort(function (a, b) { return a.order - b.order; }).forEach(function (l) { stampLine(g, l.line, l.w, function (k) { if (g.cls[k] !== C.BUILDING) g.cls[k] = l.v; }); });
        areas.filter(function (a) { return layer(a.v) === 3; }).forEach(function (a) { fillPoly(g, a.ring, a.v); });
        // what is left: town within 25 m of a building (gardens, yards); elsewhere the map has nothing there (unknown: the side's own
        // colour and trees, as round a course built by hand; land left unmapped is often woods, as the hills round Valderrama)
        const near = new Uint8Array(g.w * g.h), R = Math.ceil(25 / g.step);
        for (let r = 0; r < g.h; r++) for (let c = 0; c < g.w; c++) {
            if (g.cls[r * g.w + c] !== C.BUILDING) continue;
            for (let dr = -R; dr <= R; dr++) {
                const rr = r + dr; if (rr < 0 || rr >= g.h) continue;
                for (let dc = -R; dc <= R; dc++) { const cc = c + dc; if (cc >= 0 && cc < g.w && dr * dr + dc * dc <= R * R) near[rr * g.w + cc] = 1; }
            }
        }
        for (let k = 0; k < g.cls.length; k++) if (g.cls[k] === UNSET) g.cls[k] = near[k] ? C.TOWN : C.UNKNOWN;
        return g;
    }
    function at(g, x, y) {
        const c = Math.floor((x - g.x0) / g.step), r = Math.floor((y - g.y0) / g.step);
        return (c < 0 || r < 0 || c >= g.w || r >= g.h) ? C.UNKNOWN : g.cls[r * g.w + c];
    }

    // ---------- a plate's part ----------
    // the plate's grid (EXTENT a side at STEP, centred on the plate; world x east, z south: row 0 is the north, -z) read through the
    // plate's turn and move (toSource: plate metres, y north, to the map's metres)
    function plateCover(g, toSource, extent, step) {
        extent = extent || EXTENT; step = step || STEP;
        const n = Math.round(extent / step), cls = new Uint8Array(n * n), half = extent / 2;
        for (let r = 0; r < n; r++) {
            const z = -half + (r + 0.5) * step;
            for (let c = 0; c < n; c++) {
                const x = -half + (c + 0.5) * step, s = toSource({ x: x, y: -z });
                cls[r * n + c] = at(g, s.x, s.y);
            }
        }
        return { n: n, step: step, extent: extent, cls: cls };
    }
    // the side colours (the builder's keys: arcade.html surroundConfig) and whether the side grows a forest, from the band outside each edge
    const SIDE_KEY = {};
    SIDE_KEY[C.SEA] = 'oceanColor'; SIDE_KEY[C.SAND] = 'wasteColor'; SIDE_KEY[C.DUNE] = 'linksColor'; SIDE_KEY[C.FARM] = 'linksColor';
    SIDE_KEY[C.FOREST] = 'fescueColor'; SIDE_KEY[C.WATER] = 'waterColor';
    // the share of each kind of cover in a band outside each edge (the diagonals split the corners)
    function bandShares(pc, plate, band) {
        const half = plate / 2, out = {};
        ['N', 'E', 'S', 'W'].forEach(function (s) {
            const count = new Array(NAMES.length).fill(0);
            let all = 0, cells = 0;
            for (let r = 0; r < pc.n; r++) {
                const z = -pc.extent / 2 + (r + 0.5) * pc.step;
                for (let c = 0; c < pc.n; c++) {
                    const x = -pc.extent / 2 + (c + 0.5) * pc.step;
                    const d = s === 'N' ? -z - half : (s === 'S' ? z - half : (s === 'E' ? x - half : -x - half));
                    if (d < band[0] || d > band[1]) continue;
                    if (((s === 'N' || s === 'S') ? Math.abs(x) : Math.abs(z)) > half + d) continue;
                    cells++;
                    const v = pc.cls[r * pc.n + c];
                    if (v === C.UNKNOWN) continue;
                    count[v]++; all++;
                }
            }
            // too little of the band on the map to say what the side is (a lake in unmapped hills is not a side of water)
            if (!all || all < cells * MIN_KNOWN) { out[s] = null; return; }
            // the town's ground, roads and roofs count as the town; the golf as grass (shares of what the map has there)
            out[s] = { sea: count[C.SEA] / all, sand: count[C.SAND] / all, dune: count[C.DUNE] / all, grass: (count[C.GRASS] + count[C.FAIRWAY] + count[C.GREEN]) / all,
                forest: count[C.FOREST] / all, farm: count[C.FARM] / all, town: (count[C.TOWN] + count[C.ROAD] + count[C.BUILDING]) / all, water: count[C.WATER] / all };
        });
        return out;
    }
    const SHARE_KEY = { sea: 'oceanColor', sand: 'wasteColor', dune: 'linksColor', grass: 'roughColor', forest: 'fescueColor', farm: 'linksColor', town: 'roughColor', water: 'waterColor' };
    // the side colours (the builder's keys: arcade.html surroundConfig), from the cover farthest out (what goes on beyond the grid), and
    // whether the side grows a forest, from the cover near the plate
    function sides(pc, plate) {
        const far = bandShares(pc, plate, OUTER_BAND), near = bandShares(pc, plate, SIDE_BAND), out = { ground: {}, veg: {}, share: {} };
        ['N', 'E', 'S', 'W'].forEach(function (s) {
            const f = far[s] || near[s];
            if (!f) { out.ground[s] = null; out.veg[s] = null; return; }
            let best = 'grass';
            Object.keys(f).forEach(function (k) { if (f[k] > f[best]) best = k; });
            out.ground[s] = SHARE_KEY[best];
            // the side's trees (where the map has nothing: arcade-landcover.js grows the map's own): a forest where the map has woods
            // near the plate, none where it has the sea or a beach, else the builder's own choice (AUTO)
            const nb = near[s];
            out.veg[s] = nb && nb.forest >= 0.25 ? 'FOREST' : (nb && nb.sea + nb.sand >= 0.5 ? 'NONE' : 'AUTO');
            out.share[s] = Object.keys(f).reduce(function (o, k) { if (f[k] >= 0.01) o[k] = Math.round(f[k] * 100) / 100; return o; }, {});
        });
        return out;
    }

    // ---------- compact: runs of (class, length 1..255) as bytes, base64 ----------
    function rle(cls) {
        const out = [];
        for (let i = 0; i < cls.length;) {
            const v = cls[i];
            let n = 1;
            while (i + n < cls.length && cls[i + n] === v && n < 255) n++;
            out.push(v, n);
            i += n;
        }
        return Buffer.from(out).toString('base64');
    }
    function unrle(b64, size) {
        const bytes = Buffer.from(b64, 'base64'), out = new Uint8Array(size);
        let o = 0;
        for (let i = 0; i + 1 < bytes.length; i += 2) { out.fill(bytes[i], o, o + bytes[i + 1]); o += bytes[i + 1]; }
        return out;
    }

    // ---------- buildings: footprints with their heights, roofs and colours (arcade-map-buildings.js builds them) ----------
    // what OSM says, else what the kind of building usually is: levels (3 m each), roof (0 flat, 1 gabled, 2 hipped)
    const HOUSE = /^(yes|house|detached|semidetached_house|semi|terrace|residential|bungalow|cabin|farm|static_caravan)$/;
    const LOW = /^(garage|garages|shed|hut|kiosk|toilets|greenhouse|roof|carport|bandstand|pavilion|farm_auxiliary|service|shelter|stable|barn)$/;
    const TALL = { hotel: 4, apartments: 3, dormitory: 3, university: 3, college: 3, school: 2, office: 3, commercial: 2, retail: 2, hospital: 3, civic: 2, public: 2, theatre: 3 };
    const SKIP = /^(bridge|construction|ruins|no|entrance|tent)$/;
    // the kind of building (arcade-map-buildings.js gives each its windows, doors and roof): 0 not known, 1 house, 2 a row of houses,
    // 3 hotel or flats, 4 clubhouse, 5 shop or office, 6 church, 7 shed, garage or barn, 8 works or warehouse, 9 school, hall or civic
    const KINDS = [[/^(house|detached|semidetached_house|semi|bungalow|cabin|farm|static_caravan)$/, 1], [/^(terrace|residential)$/, 2],
        [/^(hotel|apartments|dormitory)$/, 3], [/^(clubhouse|club_house|sports_centre|pavilion)$/, 4], [/^(commercial|retail|office|supermarket|kiosk)$/, 5],
        [/church|chapel|cathedral/, 6], [/^(garage|garages|shed|hut|toilets|greenhouse|carport|farm_auxiliary|service|shelter|stable|barn)$/, 7],
        [/^(industrial|warehouse|hangar)$/, 8], [/^(school|university|college|hospital|civic|public|theatre|government|train_station)$/, 9]];
    function kindOf(kind) { for (const k of KINDS) if (k[0].test(kind)) return k[1]; return 0; }
    const NAMED = { white: '#ece8de', grey: '#8d8f92', gray: '#8d8f92', red: '#9a4a3a', brown: '#7a5a44', black: '#3a3a3a', beige: '#d6c7a4', cream: '#e8dfc4', yellow: '#d9c27a', blue: '#5b6f8a', green: '#5f7a52', orange: '#c4733f', pink: '#d8a7a0' };
    const MATERIAL = { slate: '#5b6470', roof_tiles: '#9a5240', tile: '#9a5240', tiles: '#9a5240', metal: '#7c8288', concrete: '#a8a6a0', glass: '#8fa7b3', thatch: '#a08a5a', brick: '#9c5a44', stone: '#bfae8c', sandstone: '#c9b48c', plaster: '#e3ddd0', wood: '#8a6a4a', granite: '#9a958c' };
    function num(v) { const m = String(v == null ? '' : v).match(/-?\d+(\.\d+)?/); return m ? parseFloat(m[0]) : NaN; }
    function rgb565(c) {
        if (!c) return 0;
        let h = String(c).trim().toLowerCase();
        if (NAMED[h]) h = NAMED[h];
        const m = h.match(/^#?([0-9a-f]{6}|[0-9a-f]{3})$/);
        if (!m) return 0;
        let x = m[1]; if (x.length === 3) x = x[0] + x[0] + x[1] + x[1] + x[2] + x[2];
        const r = parseInt(x.slice(0, 2), 16), g = parseInt(x.slice(2, 4), 16), b = parseInt(x.slice(4, 6), 16);
        return (((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3)) || 1;   // 0 means "the builder chooses"
    }
    // the shortest side of the footprint's smallest box (the roof's span)
    function span(ring) {
        let best = Infinity;
        for (let i = 0; i < ring.length; i++) {
            const a = ring[i], b = ring[(i + 1) % ring.length], ang = Math.atan2(b.y - a.y, b.x - a.x), c = Math.cos(-ang), s = Math.sin(-ang);
            let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
            ring.forEach(function (p) { const x = p.x * c - p.y * s, y = p.x * s + p.y * c; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); });
            if ((x1 - x0) * (y1 - y0) < best * best * 1e9) best = Math.min(best, Math.min(x1 - x0, y1 - y0));
        }
        return best;
    }
    function buildingShape(t, ring, G) {
        const kind = String(t.building || 'yes').toLowerCase();
        if (SKIP.test(kind)) return null;
        const ar = Math.abs(G.area(ring));
        if (ar < 12) return null;
        let levels = num(t['building:levels']);
        if (!(levels > 0)) levels = LOW.test(kind) ? 1 : (TALL[kind] || (/church|chapel|cathedral/.test(kind) ? 3 : 2));
        const sp = span(ring);
        const rs = String(t['roof:shape'] || '').toLowerCase();
        let roof = /^(gabled|half-hipped|gambrel|saltbox|mansard)$/.test(rs) ? 1 : (/^(hipped|side_hipped|pyramidal)$/.test(rs) ? 2 : (/^(flat|skillion|round|dome|onion)$/.test(rs) ? 0 : -1));
        // not given: houses (a long narrow row of them too: a span up to 13 m) and churches gabled, clubhouses and halls hipped
        const kc = kindOf(kind);
        if (roof < 0) roof = (HOUSE.test(kind) || kc === 6) && (ar < (kc === 6 ? 2500 : 400) || sp <= 13) && sp >= 4 ? 1
            : ((kc === 4 || kc === 9) && sp >= 6 && sp <= 18 && ar < 2000 ? 2 : (kc === 7 && sp >= 3 && sp <= 14 ? 1 : 0));
        let roofH = roof ? num(t['roof:height']) : 0;
        if (roof && !(roofH > 0)) roofH = num(t['roof:levels']) > 0 ? num(t['roof:levels']) * 2.4 : Math.min(7, sp * (/church|chapel|cathedral/.test(kind) ? 0.6 : 0.42));
        let h = num(t.height);
        let eaves = h > 0 ? Math.max(2.2, h - roofH) : levels * 3 + 0.4;
        if (/church|chapel|cathedral/.test(kind) && !(h > 0)) eaves = Math.max(eaves, 8);
        const wallC = t['building:colour'] || MATERIAL[String(t['building:material'] || '').toLowerCase()];
        const roofC = t['roof:colour'] || MATERIAL[String(t['roof:material'] || '').toLowerCase()];
        return { ring: ring, eaves: Math.min(eaves, 120), roofH: Math.min(roofH || 0, 20), roof: roof, kind: kc, wall: rgb565(wallC), roofCol: rgb565(roofC) };
    }
    // every building in the data, in the course's metres (y north): footprints simplified a little, the largest first
    function buildings(data, proj, core) {
        const G = core.geom, P = function (n) { return proj.fwd(n.lat, n.lon); }, out = [];
        const add = function (t, nodes) {
            if (nodes.length < 4 || nodes[0] !== nodes[nodes.length - 1]) return;
            let ring = nodes.slice(0, -1).map(P);
            if (ring.length > 16) ring = G.simplifyRing(ring, 24, 0.3);
            const b = buildingShape(t, ring, G);
            if (b) out.push(b);
        };
        data.ways.forEach(function (w) {
            const t = w.tags || {};
            if (!t.building) return;
            add(t, w.nodes.map(function (id) { return data.nodes.get(id); }).filter(Boolean));
        });
        data.relations.forEach(function (r) {
            const t = r.tags || {};
            if (t.type !== 'multipolygon' || !t.building) return;
            core.relationRings(data, r).forEach(function (ring) { add(t, ring); });
        });
        return out;
    }
    // packed: Int16 in 0.2 m: per building [points, eaves, roof height, roof shape + 16 × the building's kind, wall colour, roof colour, x, y, x, y, ...], base64
    const BU = 5;
    function packBuildings(list) {
        const a = [];
        list.forEach(function (b) {
            const n = b.ring.length;
            if (n < 3 || n > 64) return;
            const pts = [];
            for (let i = 0; i < n; i++) {
                const x = Math.round(b.ring[i].x * BU), y = Math.round(b.ring[i].y * BU);
                if (Math.abs(x) > 32767 || Math.abs(y) > 32767) return;
                pts.push(x, y);
            }
            a.push(n, Math.round(b.eaves * BU), Math.round(b.roofH * BU), (b.roof & 15) | ((b.kind || 0) << 4), b.wall - 32768, b.roofCol - 32768);
            a.push.apply(a, pts);
        });
        return Buffer.from(new Int16Array(a).buffer).toString('base64');
    }
    function unpackBuildings(b64) {
        const buf = Buffer.from(b64, 'base64'), a = new Int16Array(buf.buffer, buf.byteOffset, buf.length >> 1), out = [];
        for (let i = 0; i < a.length;) {
            const n = a[i], b = { eaves: a[i + 1] / BU, roofH: a[i + 2] / BU, roof: a[i + 3] & 15, kind: a[i + 3] >> 4, wall: a[i + 4] + 32768, roofCol: a[i + 5] + 32768, ring: [] };
            for (let k = 0; k < n; k++) b.ring.push({ x: a[i + 6 + 2 * k] / BU, y: a[i + 7 + 2 * k] / BU });
            out.push(b); i += 6 + 2 * n;
        }
        return out;
    }

    // the land cover for convert (opts.landCover) from the kept surroundings (sur: reduce's result) and the course's OSM text: the map
    // painted in the course's own metres (the projector its holes are placed with)
    // a course's own corrections (data/osm-courses/<course>.fix.json, kept with the course and put on at every conversion): tags put
    // on the map's elements, by "node/123", "way/123" or "relation/123", as one would correct OpenStreetMap itself (a hotel's real
    // storeys and stone, a monument's form). Our own tags begin fix: (fix:turret: a round corner tower with a cone)
    function applyFix(data, fix) {
        const tags = fix && fix.tags;
        if (!tags) return 0;
        let n = 0;
        const put = function (type, el) { const t = tags[type + '/' + el.id]; if (t) { el.tags = Object.assign({}, el.tags || {}, t); n++; } };
        data.nodes.forEach(function (nd) { put('node', nd); });
        data.ways.forEach(function (w) { put('way', w); });
        data.relations.forEach(function (r) { put('relation', r); });
        return n;
    }
    // landmarks the houses' kit has no shape for (arcade-map-buildings.js builds them), in the course's metres (y north):
    //  - an obelisk: a monument or memorial mapped as one (memorial=obelisk, man_made=obelisk), its height from the map (else 12 m);
    //  - a turret: a round tower with a cone at the corner of a building tagged fix:turret, the corner nearest the course
    function landmarks(datas, proj, core) {
        const out = [], seen = new Set();
        datas.forEach(function (data) {
            data.nodes.forEach(function (nd) {
                const t = nd.tags || {};
                if (seen.has('n' + nd.id) || !(t.memorial === 'obelisk' || t.man_made === 'obelisk' || t['fix:obelisk'])) return;
                seen.add('n' + nd.id);
                const p = proj.fwd(nd.lat, nd.lon), h = num(t.height) > 0 ? num(t.height) : 12;
                out.push({ kind: 'obelisk', x: +p.x.toFixed(2), y: +p.y.toFixed(2), h: h, osm: 'node/' + nd.id });
            });
            const turret = function (t, ring, id) {
                if (!t['fix:turret'] || seen.has(id)) return;
                seen.add(id);
                const b = buildingShape(t, ring, core.geom);
                if (!b) return;
                let best = null;
                ring.forEach(function (q) { const d = Math.hypot(q.x, q.y); if (!best || d < best.d) best = { q: q, d: d }; });
                let cx = 0, cy = 0;
                ring.forEach(function (q) { cx += q.x; cy += q.y; });
                cx /= ring.length; cy /= ring.length;
                const r = num(t['fix:turret:radius']) > 0 ? num(t['fix:turret:radius']) : 3.2;
                const dx = cx - best.q.x, dy = cy - best.q.y, dl = Math.hypot(dx, dy) || 1;
                const top = b.eaves + b.roofH * 0.6;
                out.push({ kind: 'turret', x: +(best.q.x + dx / dl * r * 0.55).toFixed(2), y: +(best.q.y + dy / dl * r * 0.55).toFixed(2), r: r,
                    h: +(top + 1.5).toFixed(1), cone: num(t['fix:turret:cone']) > 0 ? num(t['fix:turret:cone']) : r * 2.2, wall: b.wall, roofCol: b.roofCol, osm: id });
            };
            data.ways.forEach(function (w) {
                const t = w.tags || {};
                if (!t['fix:turret'] || !t.building) return;
                const nodes = w.nodes.map(function (i) { return data.nodes.get(i); }).filter(Boolean);
                if (nodes.length < 4) return;
                turret(t, nodes.slice(0, -1).map(function (n) { return proj.fwd(n.lat, n.lon); }), 'way/' + w.id);
            });
            data.relations.forEach(function (r) {
                const t = r.tags || {};
                if (!t['fix:turret'] || !t.building) return;
                const rings = core.relationRings(data, r);
                if (rings.length) turret(t, rings[0].slice(0, -1).map(function (n) { return proj.fwd(n.lat, n.lon); }), 'relation/' + r.id);
            });
        });
        return out;
    }
    function forCourse(core, text, sel, sur, fix) {
        const data = core.parseOsm(text), course = core.findCourse(data, sel);
        if (!course) throw new Error('No golf course found for ' + JSON.stringify(sel));
        const sd = core.parseOverpassJson(sur), proj = core.extract(data, course).proj;
        applyFix(data, fix); applyFix(sd, fix);
        return { api: api, grid: paint(sd, proj, sur.bounds, core), buildings: buildings(sd, proj, core), landmarks: landmarks([sd, data], proj, core) };
    }

    const api = { forCourse: forCourse, applyFix: applyFix, landmarks: landmarks, buildings: buildings, buildingShape: buildingShape, packBuildings: packBuildings, unpackBuildings: unpackBuildings, rgb565: rgb565, BU: BU, C: C, NAMES: NAMES, SURROUND_M: SURROUND_M, EXTENT: EXTENT, STEP: STEP, areaClass: areaClass, reduce: reduce, paint: paint, at: at, plateCover: plateCover, sides: sides, rle: rle, unrle: unrle, fillPoly: fillPoly, stampLine: stampLine, makeGrid: makeGrid };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.OsmLandCover = api;
})(typeof window !== 'undefined' ? window : globalThis);
