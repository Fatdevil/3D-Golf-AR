// Real golf courses from OpenStreetMap into the builder's own shapes (tools/osm-course/import.js, arcade-osm-import.js).
//
// OSM data (the XML of api.openstreetmap.org/api/0.6/map, or Overpass JSON) is read, the course chosen by name or id, and its
// golf features (golf=hole, green, tee, fairway, bunker, water_hazard, pin; natural=tree, tree_row, wood, water) are projected to
// metres and given to their holes. The holes are then laid out three to a plate (the builder's 600 m plate holds three holes):
// the three keep their real places relative to each other when they fit, otherwise the plate is split into lanes and a hole or a
// pair gets a lane of its own, turned to fit. Every shape is simplified to the builder's point shapes (a green, fairway, bunker or
// tee box is a closed curve through its points). With a height function (dem.js) every plate also gets its real ground: read
// through the same turn and move as its holes, faded to 0 at the plate's edge (plateRelief). The result is plain JSON: arcade-osm-import.js builds it with the builder's own
// pipelines, so the course is an ordinary plate that can be edited further.
//
// Coordinates in the output are the builder's world metres: x east, z south (the map's north is -z), the plate centred on 0.
(function (root) {
    'use strict';

    const R_EARTH = 6378137;
    const PLATE = 600;            // the builder's plate (arcade.html TERRAIN_SIZE)
    const EDGE = 20;              // kept free along the plate's edge: the snapshots and the rough around a shape need room
    const USABLE = PLATE - 2 * EDGE;
    const LANE_GAP = 12;          // between two lanes
    const LIMITS = { green: 24, fairway: 40, bunker: 16, tee: 8, water: 48 };
    const MAX_TEES = 4;
    const BACK_TEE_GAP = 30;      // a line starting this much farther from the green than the back tee mapped: a back tee is made there           // the builder's tee colours: black, white, yellow, red
    const MAX_TREES = 450;        // per plate
    // walls, fences and hedges (barrier=*): the builder's path objects (arcade-fences.js); at most this many metres a plate
    const BARRIER_KIND = { wall: 'STONE_WALL', retaining_wall: 'STONE_WALL', city_wall: 'STONE_WALL', fence: 'WOOD_FENCE', hedge: 'HEDGE' };
    const MAX_BARRIER_M = 3000;
    // roads and paths (highway=*, golf=cartpath): the builder's roads (arcade-roads.js): { kind, width } by their tags; null: not drawn
    // (a tunnel, steps, a road being built). At most this many metres a plate; within ROAD_NEAR m of the course
    const ROAD_W = { motorway: 14, trunk: 11, primary: 9, secondary: 8, tertiary: 7, unclassified: 5.5, residential: 5.5, living_street: 5, service: 4, pedestrian: 5 };
    const MAX_ROAD_M = 8000, ROAD_NEAR = 350;
    function roadKind(t) {
        if (!t || t.tunnel === 'yes' || t.area === 'yes' || /^(steps|construction|proposed|raceway|bus_guideway|platform|corridor|elevator)$/.test(t.highway || '')) return null;
        const paved = /^(asphalt|paved|concrete|paving_stones|sett|chipseal|concrete:plates)$/.test(t.surface || '');
        const loose = /^(gravel|fine_gravel|compacted|unpaved|dirt|ground|earth|grass|sand|pebblestone|woodchips|mud)$/.test(t.surface || '');
        const w = +t.width > 0 && +t.width < 30 ? +t.width : 0;
        if (t.golf === 'cartpath' || t.golf === 'path' || t.golf_cart === 'designated') return { kind: loose ? 'ROAD_GRAVEL' : 'ROAD_CART', width: w || 2.4 };
        const h = t.highway;
        if (!h) return null;
        if (ROAD_W[h]) return { kind: loose ? 'ROAD_GRAVEL' : 'ROAD_ASPHALT', width: w || ROAD_W[h] };
        if (h === 'track') return { kind: paved ? 'ROAD_CART' : 'ROAD_GRAVEL', width: w || 3 };
        if (h === 'cycleway') return { kind: loose ? 'ROAD_GRAVEL' : 'ROAD_CART', width: w || 2.5 };
        if (h === 'footway' || h === 'path' || h === 'bridleway') {
            if (t.footway === 'sidewalk') return { kind: 'ROAD_CART', width: w || 2, sidewalk: true };   // a pavement: paved, beside its road
            if (paved) return { kind: 'ROAD_CART', width: w || 2 };
            return { kind: t.surface === 'gravel' || t.surface === 'fine_gravel' ? 'ROAD_GRAVEL' : 'ROAD_FOOT', width: w || 1.4 };
        }
        return null;
    }

    // a wall, a fence or a hedge: the builder's kind; a fence painted white (colour=white: the rails round the 18th at St Andrews) is
    // the white fence
    function fenceKind(t) {
        const k = BARRIER_KIND[t.barrier] || (t.natural === 'hedge' ? 'HEDGE' : null);
        if (k === 'WOOD_FENCE' && /^(white|#fff|#ffffff)$/i.test(t.colour || t['fence:colour'] || '')) return 'WHITE_FENCE';
        return k;
    }
    // a small bridge of stone for feet (an arch of stone, a path of cobbles or setts on it): the builder's stone bridge. A road's
    // bridge and a timber one are drawn as their road
    function bridgeKind(t) {
        if (!t.bridge || t.bridge === 'no' || !/^(path|footway|bridleway|track|service)$/.test(t.highway || '') && t.golf !== 'path' && t.golf !== 'cartpath') return null;
        if (t.surface === 'wood' || t['bridge:material'] === 'wood' || t.material === 'wood') return null;
        const stone = /^(unhewn_cobblestone|cobblestone|sett|stone)$/.test(t.surface || '') || t['bridge:structure'] === 'arch' || /stone|masonry/.test(t['bridge:material'] || t.material || '');
        return stone ? 'STONE_BRIDGE' : null;
    }

    // ---------- reading OSM ----------
    function decode(s) {
        return String(s).replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#(\d+);/g, function (m, n) { return String.fromCharCode(+n); }).replace(/&amp;/g, '&');
    }
    function attrs(s) {
        const o = {}, re = /([\w:-]+)="([^"]*)"/g;
        let m;
        while ((m = re.exec(s))) o[m[1]] = decode(m[2]);
        return o;
    }
    // the XML of the OSM API (and of Overpass with out:xml): nodes, ways and relations with their tags
    function parseOsmXml(text) {
        const data = { nodes: new Map(), ways: [], relations: [] };
        const re = /<(node|way|relation)\b([^>]*?)(\/>|>([\s\S]*?)<\/\1>)/g;
        let m;
        while ((m = re.exec(text))) {
            const a = attrs(m[2]), body = m[4] || '', tags = {};
            body.replace(/<tag\b([^>]*)\/>/g, function (x, t) { const ta = attrs(t); tags[ta.k] = ta.v; return ''; });
            if (m[1] === 'node') data.nodes.set(+a.id, { id: +a.id, lat: +a.lat, lon: +a.lon, tags: tags });
            else if (m[1] === 'way') {
                const nds = [];
                body.replace(/<nd\b([^>]*)\/>/g, function (x, t) { nds.push(+attrs(t).ref); return ''; });
                data.ways.push({ id: +a.id, nodes: nds, tags: tags });
            } else {
                const members = [];
                body.replace(/<member\b([^>]*)\/>/g, function (x, t) { const ma = attrs(t); members.push({ type: ma.type, ref: +ma.ref, role: ma.role || '' }); return ''; });
                data.relations.push({ id: +a.id, members: members, tags: tags });
            }
        }
        return data;
    }
    // Overpass JSON (out body / out geom): the same shape as parseOsmXml
    function parseOverpassJson(json) {
        const data = { nodes: new Map(), ways: [], relations: [] };
        const els = (typeof json === 'string' ? JSON.parse(json) : json).elements || [];
        let synth = -1;
        els.forEach(function (e) {
            if (e.type === 'node') data.nodes.set(e.id, { id: e.id, lat: e.lat, lon: e.lon, tags: e.tags || {} });
        });
        els.forEach(function (e) {
            if (e.type === 'way') {
                let nds = e.nodes || [];
                // out geom without the nodes themselves: make nodes from the geometry
                if (e.geometry && (!nds.length || !data.nodes.has(nds[0]))) {
                    nds = e.geometry.map(function (g, i) {
                        const id = (e.nodes && e.nodes[i]) || synth--;
                        if (!data.nodes.has(id)) data.nodes.set(id, { id: id, lat: g.lat, lon: g.lon, tags: {} });
                        return id;
                    });
                }
                data.ways.push({ id: e.id, nodes: nds, tags: e.tags || {} });
            } else if (e.type === 'relation') {
                data.relations.push({ id: e.id, tags: e.tags || {}, members: (e.members || []).map(function (mb) { return { type: mb.type, ref: mb.ref, role: mb.role || '' }; }) });
            }
        });
        return data;
    }
    function parseOsm(text) {
        const s = String(text).trimStart();
        return s[0] === '{' ? parseOverpassJson(s) : parseOsmXml(s);
    }

    // ---------- geometry ----------
    function projector(lat0, lon0) {
        const k = Math.PI / 180 * R_EARTH, c = Math.cos(lat0 * Math.PI / 180);
        return {
            lat0: lat0, lon0: lon0,
            fwd: function (lat, lon) { return { x: (lon - lon0) * k * c, y: (lat - lat0) * k }; },   // y = north
            inv: function (x, y) { return { lat: lat0 + y / k, lon: lon0 + x / (k * c) }; }
        };
    }
    function closedRing(pts) {
        if (pts.length > 1 && pts[0].x === pts[pts.length - 1].x && pts[0].y === pts[pts.length - 1].y) return pts.slice(0, -1);
        return pts;
    }
    function area(poly) {
        let a = 0;
        for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) a += (poly[j].x + poly[i].x) * (poly[j].y - poly[i].y);
        return a / 2;   // > 0: clockwise in x-east / y-north
    }
    function centroid(poly) {
        if (poly.length < 3) {
            let x = 0, y = 0;
            poly.forEach(function (p) { x += p.x; y += p.y; });
            return { x: x / poly.length, y: y / poly.length };
        }
        let a = 0, cx = 0, cy = 0;
        for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
            const f = poly[j].x * poly[i].y - poly[i].x * poly[j].y;
            a += f; cx += (poly[j].x + poly[i].x) * f; cy += (poly[j].y + poly[i].y) * f;
        }
        if (Math.abs(a) < 1e-9) return centroid(poly.slice(0, 2));
        return { x: cx / (3 * a), y: cy / (3 * a) };
    }
    function inPoly(p, poly) {
        let inside = false;
        for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
            const a = poly[i], b = poly[j];
            if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
        }
        return inside;
    }
    function segDist(p, a, b) {
        const dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy;
        let t = L ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / L : 0;
        t = Math.max(0, Math.min(1, t));
        return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
    }
    function lineDist(p, line) {
        if (line.length === 1) return Math.hypot(p.x - line[0].x, p.y - line[0].y);
        let d = Infinity;
        for (let i = 1; i < line.length; i++) d = Math.min(d, segDist(p, line[i - 1], line[i]));
        return d;
    }
    // distance from a point to a polygon (0 inside)
    function polyDist(p, poly) {
        if (poly.length >= 3 && inPoly(p, poly)) return 0;
        return lineDist(p, poly.concat([poly[0]]));
    }
    function lineLength(line) {
        let L = 0;
        for (let i = 1; i < line.length; i++) L += Math.hypot(line[i].x - line[i - 1].x, line[i].y - line[i - 1].y);
        return L;
    }
    function pointAlong(line, d) {
        for (let i = 1; i < line.length; i++) {
            const s = Math.hypot(line[i].x - line[i - 1].x, line[i].y - line[i - 1].y);
            if (d <= s || i === line.length - 1) {
                const t = s ? Math.min(1, d / s) : 0;
                return { x: line[i - 1].x + (line[i].x - line[i - 1].x) * t, y: line[i - 1].y + (line[i].y - line[i - 1].y) * t };
            }
            d -= s;
        }
        return line[0];
    }
    // the first part of a line, up to a share of its length (the tees lie along it)
    function lineHead(line, share) {
        const L = lineLength(line) * share, out = [line[0]];
        let d = 0;
        for (let i = 1; i < line.length; i++) {
            const s = Math.hypot(line[i].x - line[i - 1].x, line[i].y - line[i - 1].y);
            if (d + s >= L) { out.push(pointAlong(line, L)); return out; }
            d += s; out.push(line[i]);
        }
        return out;
    }
    function segsCross(a, b, c, d) {
        const o = function (p, q, r) { return (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x); };
        const d1 = o(c, d, a), d2 = o(c, d, b), d3 = o(a, b, c), d4 = o(a, b, d);
        return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
    }
    function selfCrosses(poly) {
        const n = poly.length;
        for (let i = 0; i < n; i++) {
            const a = poly[i], b = poly[(i + 1) % n];
            for (let j = i + 2; j < n; j++) {
                if (i === 0 && j === n - 1) continue;
                if (segsCross(a, b, poly[j], poly[(j + 1) % n])) return true;
            }
        }
        return false;
    }
    // Douglas-Peucker on a closed ring
    function dp(pts, tol) {
        if (pts.length < 3) return pts.slice();
        const keep = new Uint8Array(pts.length);
        keep[0] = keep[pts.length - 1] = 1;
        const stack = [[0, pts.length - 1]];
        while (stack.length) {
            const s = stack.pop(), a = s[0], b = s[1];
            let md = -1, mi = -1;
            for (let i = a + 1; i < b; i++) {
                const d = segDist(pts[i], pts[a], pts[b]);
                if (d > md) { md = d; mi = i; }
            }
            if (md > tol) { keep[mi] = 1; stack.push([a, mi], [mi, b]); }
        }
        return pts.filter(function (p, i) { return keep[i]; });
    }
    function simplifyRing(ring, maxPts, minTol) {
        ring = closedRing(ring);
        if (ring.length <= 3) return ring.slice();
        // split the ring at its farthest pair so both halves are open lines
        let far = 0, fd = -1;
        for (let i = 1; i < ring.length; i++) { const d = Math.hypot(ring[i].x - ring[0].x, ring[i].y - ring[0].y); if (d > fd) { fd = d; far = i; } }
        let tol = minTol || 0.35, out = ring;
        for (let k = 0; k < 40; k++) {
            const a = dp(ring.slice(0, far + 1), tol), b = dp(ring.slice(far).concat([ring[0]]), tol);
            out = a.concat(b.slice(1, -1));
            if (out.length <= maxPts && out.length >= 3 && !selfCrosses(out)) return out;
            if (out.length < 3) break;
            tol *= 1.35;
        }
        // the simplification kept crossing itself: evenly spaced points of the original
        const step = ring.length / Math.max(3, Math.min(maxPts, ring.length));
        out = [];
        for (let i = 0; i < ring.length; i += step) out.push(ring[Math.floor(i)]);
        return out;
    }
    // the runs of an open line where keep(p) holds: the line made dense first (a point every 2 m), so a run ends within 2 m of where the
    // line leaves (a wall cut at the plate's edge or a green)
    function barrierRuns(line, keep) {
        const dense = [];
        for (let i = 0; i < line.length; i++) {
            if (i > 0) {
                const a = line[i - 1], b = line[i], d = Math.hypot(b.x - a.x, b.y - a.y), n = Math.floor(d / 2);
                for (let k = 1; k < n; k++) dense.push({ x: a.x + (b.x - a.x) * k / n, y: a.y + (b.y - a.y) * k / n });
            }
            dense.push({ x: line[i].x, y: line[i].y });
        }
        const runs = [];
        let cur = [];
        dense.forEach(function (p) {
            if (keep(p)) cur.push(p);
            else { if (cur.length >= 2) runs.push(cur); cur = []; }
        });
        if (cur.length >= 2) runs.push(cur);
        return runs;
    }
    // clip a polygon to an axis-aligned rectangle (Sutherland-Hodgman)
    function clipRect(poly, r) {
        const edges = [
            function (p) { return p.x >= r.x0; }, function (p) { return p.x <= r.x1; },
            function (p) { return p.y >= r.y0; }, function (p) { return p.y <= r.y1; }
        ];
        const cut = [
            function (a, b) { const t = (r.x0 - a.x) / (b.x - a.x); return { x: r.x0, y: a.y + t * (b.y - a.y) }; },
            function (a, b) { const t = (r.x1 - a.x) / (b.x - a.x); return { x: r.x1, y: a.y + t * (b.y - a.y) }; },
            function (a, b) { const t = (r.y0 - a.y) / (b.y - a.y); return { x: a.x + t * (b.x - a.x), y: r.y0 }; },
            function (a, b) { const t = (r.y1 - a.y) / (b.y - a.y); return { x: a.x + t * (b.x - a.x), y: r.y1 }; }
        ];
        let out = poly;
        for (let e = 0; e < 4 && out.length; e++) {
            const inp = out; out = [];
            for (let i = 0; i < inp.length; i++) {
                const cur = inp[i], prev = inp[(i + inp.length - 1) % inp.length];
                const ci = edges[e](cur), pi = edges[e](prev);
                if (ci) { if (!pi) out.push(cut[e](prev, cur)); out.push(cur); }
                else if (pi) out.push(cut[e](prev, cur));
            }
        }
        return out;
    }
    function bbox(pts) {
        const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
        pts.forEach(function (p) { b.x0 = Math.min(b.x0, p.x); b.y0 = Math.min(b.y0, p.y); b.x1 = Math.max(b.x1, p.x); b.y1 = Math.max(b.y1, p.y); });
        return b;
    }
    function rot(p, a) { const c = Math.cos(a), s = Math.sin(a); return { x: p.x * c - p.y * s, y: p.x * s + p.y * c }; }
    function mulberry32(a) {
        return function () {
            a |= 0; a = a + 0x6D2B79F5 | 0;
            let t = Math.imul(a ^ a >>> 15, 1 | a);
            t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
            return ((t ^ t >>> 14) >>> 0) / 4294967296;
        };
    }

    // ---------- the course ----------
    function wayLatLon(data, way) {
        const out = [];
        way.nodes.forEach(function (id) { const n = data.nodes.get(id); if (n) out.push(n); });
        return out;
    }
    // the outer rings of a multipolygon: its outer ways joined end to end (skip(way): a member left out, as one that is a feature itself)
    function relationRings(data, rel, skip) {
        const ways = new Map(data.ways.map(function (w) { return [w.id, w]; }));
        let parts = rel.members.filter(function (m) { return m.type === 'way' && m.role !== 'inner' && ways.has(m.ref) && !(skip && skip(ways.get(m.ref))); })
            .map(function (m) { return ways.get(m.ref).nodes.slice(); });
        const rings = [];
        while (parts.length) {
            let ring = parts.shift();
            let grew = true;
            while (ring[0] !== ring[ring.length - 1] && grew) {
                grew = false;
                for (let i = 0; i < parts.length; i++) {
                    const p = parts[i], end = ring[ring.length - 1];
                    if (p[0] === end) ring = ring.concat(p.slice(1));
                    else if (p[p.length - 1] === end) ring = ring.concat(p.slice(0, -1).reverse());
                    else continue;
                    parts.splice(i, 1); grew = true; break;
                }
            }
            if (ring.length >= 4) rings.push(ring.map(function (id) { return data.nodes.get(id); }).filter(Boolean));
        }
        return rings;
    }
    function listCourses(data) {
        const out = [];
        data.ways.forEach(function (w) { if (w.tags.leisure === 'golf_course') out.push({ type: 'way', id: w.id, name: w.tags.name || '', tags: w.tags }); });
        data.relations.forEach(function (r) { if (r.tags.leisure === 'golf_course') out.push({ type: 'relation', id: r.id, name: r.tags.name || '', tags: r.tags }); });
        return out;
    }
    function findCourse(data, sel) {
        const all = listCourses(data);
        if (sel && sel.id) return all.find(function (c) { return c.id === +sel.id; }) || null;
        const q = String((sel && sel.name) || '').toLowerCase();
        const hits = all.filter(function (c) { return c.name.toLowerCase().indexOf(q) >= 0; });
        return hits.length === 1 ? hits[0] : (hits.find(function (c) { return c.name.toLowerCase() === q; }) || hits[0] || null);
    }
    function courseRingsLatLon(data, course) {
        if (course.type === 'way') return [wayLatLon(data, data.ways.find(function (w) { return w.id === course.id; }))];
        return relationRings(data, data.relations.find(function (r) { return r.id === course.id; }));
    }

    const isWater = function (t) { return t.golf === 'water_hazard' || t.golf === 'lateral_water_hazard' || t.natural === 'water' || t.water === 'pond' || t.water === 'lake'; };
    const isWood = function (t) { return t.natural === 'wood' || t.landuse === 'forest'; };

    // every golf feature of the course in metres (y north), with the course's own boundary
    function extract(data, course) {
        const ringsLL = courseRingsLatLon(data, course);
        let la = 0, lo = 0, n = 0;
        ringsLL.forEach(function (r) { r.forEach(function (p) { la += p.lat; lo += p.lon; n++; }); });
        const proj = projector(la / n, lo / n);
        const P = function (p) { return proj.fwd(p.lat, p.lon); };
        const boundary = ringsLL.map(function (r) { return closedRing(r.map(P)); });
        const inside = function (p) { return boundary.some(function (b) { return inPoly(p, b); }); };
        const near = function (p, d) { return inside(p) || boundary.some(function (b) { return polyDist(p, b) <= d; }); };
        const f = { holes: [], greens: [], tees: [], fairways: [], bunkers: [], water: [], trees: [], woods: [], pins: [], barriers: [], roads: [] };
        // an area (a way or one outer ring of a multipolygon) into its list
        function addArea(t, pts, id) {
            const g = t.golf, ring = closedRing(pts);
            if (ring.length < 3) return;
            const c = centroid(ring);
            const item = { id: id, ring: ring, c: c, area: Math.abs(area(ring)) };
            if (isWater(t)) { if (near(c, 40)) f.water.push(item); return; }
            if (isWood(t)) { if (near(c, 40)) f.woods.push(item); return; }
            if (!inside(c)) return;
            if (g === 'green') f.greens.push(item);
            else if (g === 'tee') f.tees.push(item);
            else if (g === 'fairway') f.fairways.push(item);
            else if (g === 'bunker') f.bunkers.push(item);
        }
        data.ways.forEach(function (w) {
            const t = w.tags, g = t.golf;
            // a wall, fence or hedge on or round the course (the road's wall beside the 18th, the fence along the beach): a line; within
            // 40 m of the course (the town's garden walls further in would stand in open grass: the plate has no houses)
            // a road or a path (the street beside the 18th, the cart paths): a line, within ROAD_NEAR m of the course
            // a stone footbridge (the Swilken Bridge: bridge=yes, a path of cobbles over the burn): the builder's stone bridge
            if (bridgeKind(t)) {
                const bl = wayLatLon(data, w).map(P);
                if (bl.length >= 2 && bl.some(function (p) { return near(p, 60); })) f.barriers.push({ id: w.id, kind: bridgeKind(t), line: bl });
                return;
            }
            const rk = (t.highway || t.golf === 'cartpath' || t.golf === 'path') ? roadKind(t) : null;
            if (rk) {
                const rl = wayLatLon(data, w).map(P);
                if (rl.length >= 2 && rl.some(function (p) { return near(p, ROAD_NEAR); })) {
                    barrierRuns(rl, function (p) { return near(p, ROAD_NEAR + 50); }).forEach(function (run) { f.roads.push({ id: w.id, kind: rk.kind, width: rk.width, sidewalk: !!rk.sidewalk, line: run }); });
                }
                return;
            }
            const bk = fenceKind(t);
            if (bk && !g) {
                const bl = wayLatLon(data, w).map(P);
                if (bl.length >= 2 && bl.some(function (p) { return near(p, 40); })) {
                    // only its parts within 60 m of the course (a long fence goes on into the town)
                    barrierRuns(bl, function (p) { return near(p, 60); }).forEach(function (run) { f.barriers.push({ id: w.id, kind: bk, line: run }); });
                }
                return;
            }
            if (!g && !isWater(t) && !isWood(t) && t.natural !== 'tree_row') return;
            const pts = wayLatLon(data, w).map(P);
            if (pts.length < 2) return;
            const c = centroid(closedRing(pts));
            if (g === 'hole') {
                if (!inside(pointAlong(pts, lineLength(pts) / 2))) return;
                f.holes.push({ id: w.id, ref: t.ref, par: parseInt(t.par, 10) || null, dist: parseFloat(t.dist) || null, handicap: parseInt(t.handicap, 10) || null, name: t.name || '', line: pts });
                return;
            }
            if (t.natural === 'tree_row') {
                if (!near(c, 15)) return;
                const L = lineLength(pts);
                for (let d = 0; d <= L; d += 9) f.trees.push(Object.assign(pointAlong(pts, d), { kind: 'row' }));
                return;
            }
            addArea(t, pts, w.id);
        });
        // multipolygons (a fairway or a lake drawn as a relation): each outer ring is a feature of its own; the inner rings are left out
        // (a bunker or a pond in a fairway is a feature of its own and is built on top)
        const kind = function (t) { return t.golf || (isWater(t) ? 'water' : (isWood(t) ? 'wood' : null)); };
        data.relations.forEach(function (r) {
            const t = r.tags || {};
            if (t.type !== 'multipolygon' || t.golf === 'hole' || !kind(t)) return;
            // an outer way that is the same feature itself is already in
            relationRings(data, r, function (w) { return kind(w.tags || {}) === kind(t); }).forEach(function (ll, k) { addArea(t, ll.map(P), 'r' + r.id + '-' + k); });
        });
        data.nodes.forEach(function (nd) {
            if (!nd.tags) return;
            if (nd.tags.natural === 'tree') { const p = P(nd); if (near(p, 15)) f.trees.push(Object.assign(p, { kind: 'tree' })); }
            else if (nd.tags.golf === 'pin') { const p = P(nd); if (inside(p)) f.pins.push(Object.assign(p, { ref: nd.tags.ref })); }
        });
        return { proj: proj, boundary: boundary, features: f };
    }

    function holeNumber(h) { const n = parseInt(h.ref, 10); return isFinite(n) ? n : null; }

    // Each green, tee, fairway and bunker to its hole. Returns the holes in order with their shapes, and what was left over.
    function assign(f) {
        const notes = [];
        let holes = f.holes.filter(function (h) { return holeNumber(h) !== null; });
        // the same number twice (two loops, an old and a new course): the longer line, or the one with a par
        const byNum = new Map();
        holes.forEach(function (h) {
            const k = holeNumber(h), o = byNum.get(k);
            if (!o) byNum.set(k, h);
            else { notes.push('hole ' + k + ' is mapped twice: way ' + o.id + ' and ' + h.id); if ((h.par && !o.par) || lineLength(h.line) > lineLength(o.line)) byNum.set(k, h); }
        });
        holes = Array.from(byNum.values()).sort(function (a, b) { return holeNumber(a) - holeNumber(b); });
        // the green is at the end of the line: a line drawn from the green turns round
        holes.forEach(function (h) {
            const ds = function (p) { let d = Infinity; f.greens.forEach(function (g) { d = Math.min(d, polyDist(p, g.ring)); }); return d; };
            if (ds(h.line[0]) + 5 < ds(h.line[h.line.length - 1])) { h.line = h.line.slice().reverse(); notes.push('hole ' + holeNumber(h) + ': the line was drawn from the green, turned round'); }
        });
        const out = holes.map(function (h) {
            return { num: holeNumber(h), par: h.par, osmDist: h.dist, handicap: h.handicap, osmId: h.id, line: h.line, green: null, tees: [], fairways: [], bunkers: [], pin: null };
        });
        // greens: the one nearest the end of the line. Two holes can end on the same green (St Andrews' double greens)
        out.forEach(function (h) {
            const end = h.line[h.line.length - 1];
            let bd = 30;
            f.greens.forEach(function (g) { const d = polyDist(end, g.ring); if (d < bd) { bd = d; h.green = g; } });
        });
        const greenHoles = new Map();
        out.forEach(function (h) { if (h.green) greenHoles.set(h.green.id, (greenHoles.get(h.green.id) || []).concat([h.num])); });
        greenHoles.forEach(function (nums) { if (nums.length > 1) notes.push('holes ' + nums.join(' and ') + ' share a green'); });
        // tees: along the first part of the line (forward tees can be well ahead of the back tee)
        f.tees.forEach(function (t) {
            let best = null, bd = 40;
            out.forEach(function (h) { const d = lineDist(t.c, lineHead(h.line, h.par === 3 ? 0.5 : 0.4)); if (d < bd) { bd = d; best = h; } });
            if (best) best.tees.push(t);
        });
        // fairways: the hole whose line runs through them
        f.fairways.forEach(function (fw) {
            let best = null, bd = 60;
            out.forEach(function (h) {
                let s = 0;
                fw.ring.forEach(function (p) { s += lineDist(p, h.line); });
                const d = Math.min(s / fw.ring.length, lineDist(fw.c, h.line));
                if (d < bd) { bd = d; best = h; }
            });
            if (best) best.fairways.push(fw);
        });
        // bunkers: the nearest hole, by its line, green and fairways
        f.bunkers.forEach(function (b) {
            let best = null, bd = 50;
            out.forEach(function (h) {
                let d = lineDist(b.c, h.line);
                if (h.green) d = Math.min(d, polyDist(b.c, h.green.ring));
                // by a fairway only near the hole's own line: a fairway shared with the hole beside can reach far from this one
                if (lineDist(b.c, h.line) <= 80) h.fairways.forEach(function (fw) { d = Math.min(d, polyDist(b.c, fw.ring)); });
                if (d < bd) { bd = d; best = h; }
            });
            if (best) best.bunkers.push(b);
        });
        // the pin: on the green; on a shared green the hole it is numbered for, else the hole whose line ends nearest
        f.pins.forEach(function (p) {
            const on = out.filter(function (h) { return h.green && !h.pin && polyDist(p, h.green.ring) < 2; });
            if (!on.length) return;
            const byRef = on.find(function (h) { return String(h.num) === String(p.ref); });
            const dEnd = function (h) { const e = h.line[h.line.length - 1]; return Math.hypot(p.x - e.x, p.y - e.y); };
            (byRef || on.sort(function (a, b) { return dEnd(a) - dEnd(b); })[0]).pin = p;
        });
        out.forEach(function (h) {
            if (!h.green) notes.push('hole ' + h.num + ': no green mapped, a round green is made at the end of the line');
            if (!h.tees.length) notes.push('hole ' + h.num + ': no tee mapped, a tee box is made at the start of the line');
            if (!h.par) { const L = lineLength(h.line); h.par = L < 230 ? 3 : (L < 440 ? 4 : 5); notes.push('hole ' + h.num + ': no par in OSM, par ' + h.par + ' from the length'); }
        });
        return { holes: out, notes: notes };
    }

    // a small box (the builder's tee box is about 9 x 5 m) round a point, its long side across the line of play
    function boxAt(c, dir, w, d) {
        const ux = Math.cos(dir), uy = Math.sin(dir), vx = -uy, vy = ux;
        const hw = w / 2, hd = d / 2;
        return [
            { x: c.x - vx * hw - ux * hd, y: c.y - vy * hw - uy * hd }, { x: c.x + vx * hw - ux * hd, y: c.y + vy * hw - uy * hd },
            { x: c.x + vx * hw + ux * hd, y: c.y + vy * hw + uy * hd }, { x: c.x - vx * hw + ux * hd, y: c.y - vy * hw + uy * hd }
        ];
    }
    function circle(c, r, n) {
        const out = [];
        for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; out.push({ x: c.x + Math.cos(a) * r, y: c.y + Math.sin(a) * r }); }
        return out;
    }

    // The shapes the builder builds for a hole, still in source metres: tee boxes (back first), green, flag, aim, fairways, bunkers
    function holeShapes(h) {
        const end = h.line[h.line.length - 1];
        const green = h.green ? h.green.ring : circle(end, 13, 14);
        const gc = centroid(green);
        const flag = h.pin ? { x: h.pin.x, y: h.pin.y } : gc;
        const start = h.line[0];
        const dirTo = function (p) { return Math.atan2(gc.y - p.y, gc.x - p.x); };
        // tees: back to front, at most four, two that touch become one
        let tees = h.tees.slice().sort(function (a, b) { return Math.hypot(b.c.x - gc.x, b.c.y - gc.y) - Math.hypot(a.c.x - gc.x, a.c.y - gc.y); });
        const kept = [];
        tees.forEach(function (t) { if (!kept.some(function (k) { return Math.hypot(k.c.x - t.c.x, k.c.y - t.c.y) < 6; })) kept.push(t); });
        tees = kept.slice(0, MAX_TEES).map(function (t) {
            // a tee mapped as a dot-sized or a huge area becomes a normal box at its centre
            if (t.area < 18 || t.area > 900) return boxAt(t.c, dirTo(t.c), 9, 5.5);
            return t.ring;
        });
        if (!tees.length) tees = [boxAt(start, dirTo(start), 9, 5.5)];
        // the hole's line starts at the back tee: a line that starts well behind every mapped tee has a back tee that is not mapped
        // (St Andrews' 9th: the line is 75 m longer than the tee there), so one is made there
        else if (h.tees.length) {
            const dg = function (p) { return Math.hypot(p.x - gc.x, p.y - gc.y); };
            if (dg(start) > dg(centroid(tees[0])) + BACK_TEE_GAP) tees = [boxAt(start, dirTo(start), 9, 5.5)].concat(tees).slice(0, MAX_TEES);
        }
        // the aim: the dogleg's knee (the line's first bend), on a par 3 the green
        let aim;
        if (h.par === 3) aim = gc;
        else if (h.line.length > 2) aim = h.line[1];
        else aim = pointAlong(h.line, Math.min(240, lineLength(h.line) * 0.62));
        return {
            tees: tees, green: green, flag: flag, aim: aim, line: h.line,
            fairways: h.fairways.map(function (fw) { return fw.ring; }),
            bunkers: h.bunkers.map(function (b) { return b.ring; })
        };
    }

    // ---------- the plates ----------
    // a group of holes keeps their places relative to each other; it is turned by `angle` and moved by `offset`
    // the points a group must keep on the plate: tees, green, bunkers, the line, and the fairways near the line (a fairway shared with
    // the hole beside, as St Andrews' 1 and 18, can be far wider than this hole: it is cut at the plate's edge)
    const FAIRWAY_REACH = 60;
    function groupPoints(shapes) {
        const pts = [];
        shapes.forEach(function (s) {
            s.tees.forEach(function (r) { pts.push.apply(pts, r); });
            pts.push.apply(pts, s.green);
            if (s.line) pts.push.apply(pts, s.line);
            s.fairways.forEach(function (r) { r.forEach(function (p) { if (!s.line || lineDist(p, s.line) <= FAIRWAY_REACH) pts.push(p); }); });
            s.bunkers.forEach(function (r) { pts.push.apply(pts, r); });
        });
        return pts;
    }
    const MARGIN = 14;   // around a hole's shapes: the semi-rough and rough round a fairway
    // the turn that makes a group narrowest while it fits the plate's height; null when it never fits
    function bestTurn(pts, maxW, northFirst) {
        // a group that fits as it lies keeps north up (the course as it is on the map)
        if (northFirst) {
            const b = bbox(pts), w = b.x1 - b.x0 + 2 * MARGIN, hgt = b.y1 - b.y0 + 2 * MARGIN;
            if (w <= maxW && hgt <= USABLE) return { angle: 0, deg: 0, w: w, h: hgt, b: b };
        }
        let best = null;
        for (let deg = 0; deg < 360; deg += 2) {
            const a = deg * Math.PI / 180, b = bbox(pts.map(function (p) { return rot(p, a); }));
            const w = b.x1 - b.x0 + 2 * MARGIN, hgt = b.y1 - b.y0 + 2 * MARGIN;
            if (hgt > USABLE || w > maxW) continue;
            // the narrowest (a tie keeps the smaller turn)
            if (!best || w < best.w - 0.5) best = { angle: a, deg: deg, w: w, h: hgt, b: b };
        }
        return best;
    }
    // the ways three holes can share a plate, best first: all three as they lie, a pair and one, or each on its own
    function partitions(n) {
        if (n === 1) return [[[0]]];
        if (n === 2) return [[[0, 1]], [[0], [1]]];
        return [[[0, 1, 2]], [[0, 1], [2]], [[0], [1, 2]], [[0], [1], [2]]];
    }
    function layoutPlate(shapes) {
        for (const part of partitions(shapes.length)) {
            const groups = [];
            let ok = true, total = 0;
            for (const g of part) {
                const t = bestTurn(groupPoints(g.map(function (i) { return shapes[i]; })), USABLE, part.length === 1);
                if (!t) { ok = false; break; }
                groups.push({ holes: g, turn: t }); total += t.w;
            }
            total += LANE_GAP * (groups.length - 1);
            if (!ok || total > USABLE) continue;
            // the lanes side by side across the plate; the room left over is shared out, so the trees and water round a hole
            // have the whole plate (one group) or a fair share of it
            const extra = (USABLE - total) / groups.length;
            let x = -USABLE / 2;
            groups.forEach(function (g) {
                const b = g.turn.b, w = g.turn.w + extra;
                g.lane = { x0: x, x1: x + w, y0: -USABLE / 2, y1: USABLE / 2 };
                // the group's box centred in its lane
                g.offset = { x: x + w / 2 - (b.x0 + b.x1) / 2, y: -(b.y0 + b.y1) / 2 };
                g.angle = g.turn.angle;
                x += w + LANE_GAP;
            });
            return { groups: groups, mode: groups.length === 1 ? 'as-mapped' : 'lanes' };
        }
        return null;
    }

    function place(p, g) { const r = rot(p, g.angle); return { x: r.x + g.offset.x, y: r.y + g.offset.y }; }
    // the builder's world: x east, z south
    function world(p) { return { x: Math.round(p.x * 100) / 100, z: Math.round(-p.y * 100) / 100 }; }
    function worldRing(r) {
        // the builder draws in x/z: a ring that turns clockwise on the map is kept as OSM drew it (the builder accepts either way)
        return r.map(world);
    }

    // trees in a wood: a loose grid with a little jitter, as many as the plate allows
    function woodTrees(ring, rng, spacing) {
        const b = bbox(ring), out = [];
        for (let y = b.y0; y <= b.y1; y += spacing) {
            for (let x = b.x0; x <= b.x1; x += spacing) {
                const p = { x: x + (rng() - 0.5) * spacing * 0.8, y: y + (rng() - 0.5) * spacing * 0.8 };
                if (inPoly(p, ring)) out.push(Object.assign(p, { kind: 'wood' }));
            }
        }
        return out;
    }

    // ---------- the ground ----------
    const RELIEF_N = 121;          // grid points a side over the plate (every 5 m); the builder interpolates between them
    const SURROUND_STEP = 20;      // m between the heights of the ground round the plate (plate.surround.relief)
    const SEA_FLOOR = -2;          // the sea's floor in the elevation tiles is read as just below the sea
    const RELIEF_FADE = 90;        // m from the plate's edge over which the heights go to 0 (the plate's edge is locked at 0)
    const LANE_BLEND = 40;         // m on each side of the join between two lanes over which their grounds are blended
    const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    function int16Base64(arr) {
        const bytes = new Uint8Array(arr.length * 2);
        for (let i = 0; i < arr.length; i++) { const v = arr[i] & 0xffff; bytes[2 * i] = v & 255; bytes[2 * i + 1] = v >> 8; }
        let out = '';
        for (let i = 0; i < bytes.length; i += 3) {
            const a = bytes[i], b = i + 1 < bytes.length ? bytes[i + 1] : 0, c = i + 2 < bytes.length ? bytes[i + 2] : 0;
            out += B64[a >> 2] + B64[((a & 3) << 4) | (b >> 4)] + (i + 1 < bytes.length ? B64[((b & 15) << 2) | (c >> 6)] : '=') + (i + 2 < bytes.length ? B64[c & 63] : '=');
        }
        return out;
    }
    function smoothstep(a, b, x) { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }
    function median(a) { const s = a.slice().sort(function (x, y) { return x - y; }); return s.length ? s[s.length >> 1] : 0; }

    // The plate's ground from the real heights: every point is read where it came from (through its group's turn and move). Lanes
    // from different parts of the course are put on one level where they meet (each lane's strip along the join matched to its
    // neighbour's) and blended over LANE_BLEND m on each side of the join. The whole plate is then measured from the middle of the
    // heights along its edge and faded to 0 at the edge over RELIEF_FADE m.
    // height(lat, lon) -> metres. relief scales the heights (1 = as they are). Returns metres on a RELIEF_N x RELIEF_N grid, rows
    // from z = -300 (north) to +300, columns from x = -300 to +300.
    // free (a plate of one lane whose surroundings have their real heights too, plate.surround.relief): the edge is not brought to 0;
    // the plate is measured from its lane's own level (the middle of the heights round its holes) and runs on into the land round it.
    function plateRelief(lay, proj, height, relief, free) {
        const N = RELIEF_N, half = PLATE / 2, step = PLATE / (N - 1);
        const src = function (g, x, y) {
            const q = rot({ x: x - g.offset.x, y: y - g.offset.y }, -g.angle), ll = proj.inv(q.x, q.y);
            return height(ll.lat, ll.lon);
        };
        const groups = lay.groups.slice().sort(function (a, b) { return a.lane.x0 - b.lane.x0; });
        const strip = function (g, x) { const v = []; for (let y = -half + 10; y <= half - 10; y += 10) v.push(src(g, x, y)); return median(v); };
        // the first lane from its own middle; each next one so that its strip along the join meets the previous lane's
        groups.forEach(function (g, i) {
            if (!i) {
                const smp = [];
                for (let y = g.lane.y0; y <= g.lane.y1; y += 20) for (let x = g.lane.x0; x <= g.lane.x1; x += 20) smp.push(src(g, x, y));
                g.ref = median(smp);
                return;
            }
            const prev = groups[i - 1], join = (prev.lane.x1 + g.lane.x0) / 2;
            g.ref = prev.ref + strip(g, join) - strip(prev, join);
        });
        const joins = groups.slice(1).map(function (g, i) { return (groups[i].lane.x1 + g.lane.x0) / 2; });
        let H = new Float64Array(N * N);
        for (let r = 0; r < N; r++) {
            const y = half - r * step;   // the plate's north (+y) is the builder's -z
            for (let c = 0; c < N; c++) {
                const x = -half + c * step;
                // each lane's share: 1 well inside it, blended to 0 across each join
                let sw = 0, sh = 0;
                groups.forEach(function (g, i) {
                    let w = 1;
                    if (i > 0) w *= smoothstep(-LANE_BLEND, LANE_BLEND, x - joins[i - 1]);
                    if (i < groups.length - 1) w *= smoothstep(-LANE_BLEND, LANE_BLEND, joins[i] - x);
                    if (w < 1e-4) return;
                    sw += w; sh += w * (src(g, x, y) - g.ref);
                });
                H[r * N + c] = sw ? sh / sw : 0;
            }
        }
        // one pass of a 3 x 3 blur: the tiles' steps and a crown or two in the surface model go, the hills stay
        const S = new Float64Array(N * N);
        for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
            let t = 0, n = 0;
            for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
                const rr = r + dr, cc = c + dc;
                if (rr < 0 || cc < 0 || rr >= N || cc >= N) continue;
                const w = (dr === 0 ? 2 : 1) * (dc === 0 ? 2 : 1); t += w * H[rr * N + cc]; n += w;
            }
            S[r * N + c] = t / n;
        }
        H = S;
        // the level of the edge: the middle of its heights (half way between the 5th and the 95th percentile), so the highest and the
        // lowest stretch of the edge are brought down and up by the same amount
        const band = [];
        for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
            const d = half - Math.max(Math.abs(-half + c * step), Math.abs(-half + r * step));
            if (d < 25) band.push(H[r * N + c]);
        }
        band.sort(function (a, b) { return a - b; });
        const edge = band.length ? (band[Math.floor(band.length * 0.05)] + band[Math.floor(band.length * 0.95)]) / 2 : 0;
        // the real height of the plate's level (one lane only: lanes side by side have no one level), for the horizon round it
        if (free && groups.length === 1) {
            for (let k = 0; k < H.length; k++) H[k] *= relief;
            H.zero = groups[0].ref;
            H.free = true;
            return H;
        }
        H.zero = groups.length === 1 ? groups[0].ref + edge : null;
        for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
            const d = half - Math.max(Math.abs(-half + c * step), Math.abs(-half + r * step));
            // half linear, half smoothstep: soft at both ends and never steeper than 1.25 x the straight fall (smoothstep alone is 1.5 x)
            const t = Math.max(0, Math.min(1, d / RELIEF_FADE));
            H[r * N + c] = (H[r * N + c] - edge) * relief * (0.5 * t + 0.5 * smoothstep(0, 1, t));
        }
        return H;
    }
    // the height of a relief grid at a world point (bilinear)
    function reliefAt(H, x, z) {
        const N = RELIEF_N, step = PLATE / (N - 1), fx = (x + PLATE / 2) / step, fz = (z + PLATE / 2) / step;
        const c = Math.max(0, Math.min(N - 2, Math.floor(fx))), r = Math.max(0, Math.min(N - 2, Math.floor(fz))), tx = fx - c, tz = fz - r;
        return (H[r * N + c] * (1 - tx) + H[r * N + c + 1] * tx) * (1 - tz) + (H[(r + 1) * N + c] * (1 - tx) + H[(r + 1) * N + c + 1] * tx) * tz;
    }

    // The whole course: OSM text in, plates out
    function convert(text, sel, opts) {
        opts = opts || {};
        const data = parseOsm(text);
        const course = findCourse(data, sel);
        if (!course) throw new Error('No golf course found for ' + JSON.stringify(sel) + '. Courses in the data: ' + listCourses(data).map(function (c) { return c.name + ' (' + c.type + ' ' + c.id + ')'; }).join(', '));
        const ex = extract(data, course);
        // the ground without the map's buildings (bare-earth.js: where the elevation tiles read roofs as ground)
        if (opts.bareEarth && opts.landCover && opts.landCover.buildings && opts.landCover.buildings.length && (opts.height || opts.ground)) {
            opts = Object.assign({}, opts);
            if (opts.height) opts.height = opts.bareEarth.bareEarth(opts.height, opts.landCover.buildings, ex.proj);
            if (opts.ground) opts.ground = opts.bareEarth.bareEarth(opts.ground, opts.landCover.buildings, ex.proj);
        }
        const asg = assign(ex.features);
        const notes = asg.notes.slice();
        const rng = mulberry32(opts.seed || 1);
        const woods = [];
        ex.features.woods.forEach(function (w) { woods.push.apply(woods, woodTrees(w.ring, rng, 11)); });
        const allTrees = ex.features.trees.concat(woods);
        const plates = [];
        // the holes a plate has: one (each hole centred on its own plate with the course round it, the default for a real course) or three
        const per = opts.perPlate === 3 ? 3 : 1;
        for (let i = 0; i < asg.holes.length; i += per) {
            const holes = asg.holes.slice(i, i + per);
            const shapes = holes.map(holeShapes);
            const lay = layoutPlate(shapes);
            const plateNo = plates.length + 1;
            if (!lay) {
                notes.push('plate ' + plateNo + ' (holes ' + holes.map(function (h) { return h.num; }).join(', ') + '): a hole is longer than the plate (' + USABLE + ' m), the plate is left out');
                plates.push({ plate: plateNo, holes: holes.map(function (h) { return { num: h.num, par: h.par }; }), error: 'too_long' });
                continue;
            }
            const outHoles = [], water = [], trees = [], barriers = [], roads = [];
            const scenery = { fairways: [], bunkers: [], greens: [], tees: [] };   // the rest of the course inside the plate (see below)
            const surfaces = [];   // the built shapes on the plate, to keep trees off them
            const lines = [];      // the holes' lines of play, the same
            lay.groups.forEach(function (g) {
                const gShapes = g.holes.map(function (k) { return shapes[k]; });
                const srcPts = groupPoints(gShapes);
                const srcLines = g.holes.map(function (k) { return holes[k].line; });
                // a point that lands inside the group's lane: the plate is a window onto the real map round these holes
                const inLane = function (p, m) { return p.x >= g.lane.x0 + m && p.x <= g.lane.x1 - m && p.y >= g.lane.y0 + m && p.y <= g.lane.y1 - m; };
                const groupLines = [];
                g.holes.forEach(function (k) {
                    const h = holes[k], s = shapes[k];
                    const simp = function (r, n) { return worldRing(simplifyRing(r.map(function (p) { return place(p, g); }), n)); };
                    const placed = {
                        num: h.num, par: h.par, osmDist: h.osmDist, handicap: h.handicap, osmId: h.osmId,
                        tees: s.tees.map(function (r) { return simp(r, LIMITS.tee); }),
                        green: simp(s.green, LIMITS.green),
                        flag: world(place(s.flag, g)),
                        aim: world(place(s.aim, g)),
                        fairways: s.fairways.map(function (r) { return clipRect(r.map(function (p) { return place(p, g); }), g.lane); })
                            .filter(function (c) { return c.length >= 3 && Math.abs(area(c)) >= 40; }).map(function (c) { return worldRing(simplifyRing(c, LIMITS.fairway)); }),
                        bunkers: s.bunkers.filter(function (r) { return Math.abs(area(r)) >= 6; }).map(function (r) { return simp(r, LIMITS.bunker); }),
                        line: h.line.map(function (p) { return world(place(p, g)); })
                    };
                    // the length as built: the back tee's centre along the line to the flag
                    const bt = centroid(s.tees[0]);
                    const mid = h.line.slice(1, -1);
                    placed.length = Math.round(lineLength([bt].concat(mid, [s.flag])));
                    outHoles.push(placed);
                    s.tees.concat([s.green], s.fairways, s.bunkers).forEach(function (r) { surfaces.push(r.map(function (p) { return place(p, g); })); });
                    lines.push([centroid(s.tees[0])].concat(mid, [s.flag]).map(function (p) { return place(p, g); }));
                    groupLines.push({ num: h.num, line: lines[lines.length - 1] });
                });
                // the rest of the course inside the lane: the other holes' fairways, bunkers, greens and tees where they really are (hole 18's
                // fairway beside hole 1 at St Andrews). Fairways and bunkers are built with the nearest of these holes, greens and tees painted.
                const own = new Set();
                g.holes.forEach(function (k) {
                    const h = holes[k];
                    if (h.green) own.add(h.green.id);
                    h.tees.concat(h.fairways, h.bunkers).forEach(function (x) { own.add(x.id); });
                });
                const cut = function (ring, minArea) {
                    const c = clipRect(ring.map(function (p) { return place(p, g); }), g.lane);
                    return c.length >= 3 && Math.abs(area(c)) >= minArea ? c : null;
                };
                const nearestHole = function (c) {
                    let best = groupLines[0].num, bd = Infinity;
                    groupLines.forEach(function (gl) { const d = lineDist(c, gl.line); if (d < bd) { bd = d; best = gl.num; } });
                    return best;
                };
                [['fairways', 'fairway', 40], ['bunkers', 'bunker', 6], ['greens', 'green', 30], ['tees', 'tee', 12]].forEach(function (k) {
                    ex.features[k[0]].forEach(function (x) {
                        if (own.has(x.id)) return;
                        const c = cut(x.ring, k[2]);
                        if (!c) return;
                        const ring = worldRing(simplifyRing(c, LIMITS[k[1]], 0.3));
                        if (k[0] === 'fairways' || k[0] === 'bunkers') scenery[k[0]].push({ hole: nearestHole(centroid(c)), ring: ring });
                        else scenery[k[0]].push(ring);
                        surfaces.push(c);
                    });
                });
                // water and trees inside the lane
                ex.features.water.forEach(function (w) {
                    const clipped = cut(w.ring, 40);
                    if (clipped) water.push(worldRing(simplifyRing(clipped, LIMITS.water, 0.6)));
                });
                allTrees.forEach(function (t) {
                    const p = place(t, g);
                    if (inLane(p, 2)) trees.push({ p: p, kind: t.kind });
                });
                // walls, fences and hedges inside the lane: each line placed, cut where it leaves the lane, simplified
                (ex.features.barriers || []).forEach(function (b) {
                    barrierRuns(b.line.map(function (p) { return place(p, g); }), function (p) { return inLane(p, 3); }).forEach(function (run) {
                        barriers.push({ kind: b.kind, osmId: b.id, line: run });
                    });
                });
                // roads and paths inside the lane, the same
                (ex.features.roads || []).forEach(function (r) {
                    barrierRuns(r.line.map(function (p) { return place(p, g); }), function (p) { return inLane(p, 2); }).forEach(function (run) {
                        roads.push({ kind: r.kind, width: r.width, sidewalk: r.sidewalk, osmId: r.id, line: run });
                    });
                });
            });
            // no tree on a green, tee, fairway or bunker (2 m clear), nor on the line of play itself (a tree mapped a little off is
            // a tree in the line of the tee shot: 4 m clear)
            let kept = trees.filter(function (t) {
                return !surfaces.some(function (r) { return polyDist(t.p, r) < 2; }) && !lines.some(function (l) { return lineDist(t.p, l) < 4; })
                    && !roads.some(function (r) { return lineDist(t.p, r.line) < r.width / 2 + 1; });   // nor on a road
            });
            // nor two on the same spot
            const grid = new Map();
            kept = kept.filter(function (t) {
                const k = Math.round(t.p.x / 3) + ',' + Math.round(t.p.y / 3);
                if (grid.has(k)) return false;
                grid.set(k, 1); return true;
            });
            // a wall or fence never crosses a green or a tee (a line mapped a little off): it is cut there, 1.5 m clear
            const pads = [];
            outHoles.forEach(function (h) { pads.push(h.green); h.tees.forEach(function (t) { pads.push(t); }); });
            scenery.greens.concat(scenery.tees).forEach(function (r) { pads.push(r); });
            const padsP = pads.map(function (r) { return r.map(function (q) { return { x: q.x, y: -q.z }; }); });
            let barrierOut = [], barrierM = 0;
            barriers.forEach(function (b) {
                barrierRuns(b.line, function (p) { return !padsP.some(function (r) { return inPoly(p, r) || polyDist(p, r) < 1.5; }); }).forEach(function (run) {
                    const L = lineLength(run);
                    if (L < 4) return;
                    barrierOut.push({ kind: b.kind, osmId: b.osmId, len: L, line: dp(run, 0.4).map(world) });
                });
            });
            // the longest first when there is too much (the plate's own walls, not every garden fence)
            barrierOut.sort(function (a, b) { return b.len - a.len; });
            const keptBarriers = barrierOut.filter(function (b) { if (barrierM + b.len > MAX_BARRIER_M) return false; barrierM += b.len; return true; });
            // roads and paths: cut 0.5 m short of a green or a tee (a cart path mapped across one), the longest first
            let roadOut = [], roadM = 0;
            // a pavement mapped beside its road is left out where it runs along one (the road's kerb and verge show it; two ribbons
            // side by side overlapped in a muddle); where it leaves the road it is kept
            const streets = roads.filter(function (r) { return !r.sidewalk && r.width >= 4; });
            const besideStreet = function (p, r) { return r.sidewalk && streets.some(function (q) { return lineDist(p, q.line) < q.width / 2 + r.width + 2.5; }); };
            roads.forEach(function (r) {
                barrierRuns(r.line, function (p) { return !besideStreet(p, r) && !padsP.some(function (q) { return inPoly(p, q) || polyDist(p, q) < 0.5 + r.width / 2; }); }).forEach(function (run) {
                    const L = lineLength(run);
                    if (L < 3) return;
                    roadOut.push({ kind: r.kind, width: r.width, osmId: r.osmId, len: L, line: dp(run, 0.3).map(world) });
                });
            });
            roadOut.sort(function (a, b) { return (b.width >= 4) - (a.width >= 4) || b.len - a.len; });
            const keptRoads = roadOut.filter(function (r) { if (roadM + r.len > MAX_ROAD_M) return false; roadM += r.len; return true; });
            if (keptRoads.length < roadOut.length) notes.push('plate ' + plateNo + ': ' + roadOut.length + ' roads and paths, ' + keptRoads.length + ' kept (' + MAX_ROAD_M + ' m)');
            if (keptBarriers.length < barrierOut.length) notes.push('plate ' + plateNo + ': ' + barrierOut.length + ' walls and fences, ' + keptBarriers.length + ' kept (' + MAX_BARRIER_M + ' m)');
            if (kept.length > MAX_TREES) {
                // mapped trees first, then the wood fill
                kept.sort(function (a, b) { return (a.kind === 'wood') - (b.kind === 'wood'); });
                notes.push('plate ' + plateNo + ': ' + kept.length + ' trees, the first ' + MAX_TREES + ' are kept');
                kept = kept.slice(0, MAX_TREES);
            }
            let relief = null, zero = null;
            if (opts.height) {
                const H = plateRelief(lay, ex.proj, opts.height, opts.relief == null ? 1 : opts.relief, !!(opts.ground && opts.landCover && lay.groups.length === 1));
                const cm = new Int16Array(H.length);
                let lo = Infinity, hi = -Infinity;
                for (let k = 0; k < H.length; k++) { cm[k] = Math.round(H[k] * 100); lo = Math.min(lo, H[k]); hi = Math.max(hi, H[k]); }
                zero = H.zero;
                relief = { edge: H.free ? 'free' : 'locked', n: RELIEF_N, step: PLATE / (RELIEF_N - 1), min: Math.round(lo * 10) / 10, max: Math.round(hi * 10) / 10, scale: opts.relief == null ? 1 : opts.relief, cm: int16Base64(cm) };
                // up or down from the back tee to the flag, as built
                outHoles.forEach(function (h) {
                    let tx = 0, tz = 0;
                    h.tees[0].forEach(function (p) { tx += p.x; tz += p.z; });
                    h.rise = Math.round((reliefAt(H, h.flag.x, h.flag.z) - reliefAt(H, tx / h.tees[0].length, tz / h.tees[0].length)) * 10) / 10;
                });
            }
            // what lies round the plate (landcover.js): the map's land cover read through the plate's turn and move, and its four sides.
            // A plate of one group only (lanes side by side have no one place round them)
            let surround = null;
            if (opts.landCover && lay.groups.length === 1) {
                const g0 = lay.groups[0], LC = opts.landCover.api;
                const pc = LC.plateCover(opts.landCover.grid, function (p) { return rot({ x: p.x - g0.offset.x, y: p.y - g0.offset.y }, -g0.angle); });
                const sd = LC.sides(pc, PLATE);
                surround = { n: pc.n, step: pc.step, extent: pc.extent, classes: LC.NAMES, cover: LC.rle(pc.cls), ground: sd.ground, veg: sd.veg, share: sd.share,
                    // how the course's metres (its buildings, course.buildings) lie on this plate: turned by angle, then moved by offset
                    frame: { angle: Math.round(g0.angle * 1e6) / 1e6, ox: Math.round(g0.offset.x * 100) / 100, oy: Math.round(g0.offset.y * 100) / 100 } };
                // the ground round the plate at its real heights (the plate's edge runs on into it): decimetres above the sea on a grid
                // over the land cover's square, rows from the north (-z), read through the plate's turn and move like the plate
                if (opts.ground && relief && relief.edge === 'free') {
                    const GN = Math.round(pc.extent / SURROUND_STEP) + 1, half = pc.extent / 2, dm = new Int16Array(GN * GN);
                    for (let r = 0; r < GN; r++) for (let c = 0; c < GN; c++) {
                        const x = -half + c * SURROUND_STEP, y = half - r * SURROUND_STEP;
                        const q = rot({ x: x - g0.offset.x, y: y - g0.offset.y }, -g0.angle), ll = ex.proj.inv(q.x, q.y);
                        dm[r * GN + c] = Math.max(-32768, Math.min(32767, Math.round(Math.max(SEA_FLOOR, opts.ground(ll.lat, ll.lon)) * 10)));
                    }
                    surround.relief = { n: GN, step: SURROUND_STEP, zero: Math.round(zero * 100) / 100, scale: opts.relief == null ? 1 : opts.relief, dm: int16Base64(dm) };
                }
            }
            // the horizon (horizon.js): the hills, the coast and the sea beyond the surroundings, read through the plate's turn and move
            let horizon = null;
            if (opts.horizon && lay.groups.length === 1 && zero != null) {
                const g0 = lay.groups[0];
                horizon = opts.horizon.api.plateHorizon(opts.horizon.height, function (x, y) {
                    const q = rot({ x: x - g0.offset.x, y: y - g0.offset.y }, -g0.angle);
                    return ex.proj.inv(q.x, q.y);
                }, zero);
                horizon.scale = opts.relief == null ? 1 : opts.relief;
                if (relief && relief.edge === 'free') horizon.free = true;   // it rises from the real ground round the plate, not from its level
            }
            plates.push({
                plate: plateNo,
                layout: lay.mode,
                surround: surround,
                horizon: horizon,
                relief: relief,
                groups: lay.groups.map(function (g) { return { holes: g.holes.map(function (k) { return holes[k].num; }), turnDeg: g.turn.deg, lane: { x0: Math.round(g.lane.x0), x1: Math.round(g.lane.x1) } }; }),
                holes: outHoles,
                scenery: scenery,
                water: water,
                trees: kept.map(function (t) { const w = world(t.p); return { x: w.x, z: w.z, kind: t.kind }; }),
                barriers: keptBarriers.map(function (b) { return { kind: b.kind, osm: b.osmId, len: Math.round(b.len), line: b.line }; }),
                roads: keptRoads.map(function (r) { return { kind: r.kind, width: r.width, osm: r.osmId, len: Math.round(r.len), line: r.line }; })
            });
        }
        return {
            format: 'osm-course/1',
            name: course.name,
            osm: { type: course.type, id: course.id },
            par: course.tags['golf:par'] ? +course.tags['golf:par'] : asg.holes.reduce(function (s, h) { return s + (h.par || 0); }, 0),
            origin: { lat: +ex.proj.lat0.toFixed(7), lon: +ex.proj.lon0.toFixed(7) },
            attribution: '© OpenStreetMap contributors, ODbL (openstreetmap.org/copyright)' + (opts.height && opts.heightSource ? '; heights: ' + opts.heightSource : ''),
            plateSize: PLATE,
            plateHoles: per,
            // the buildings on and round the course (landcover.js packBuildings, in the course's metres; each plate takes its own by its frame)
            // what the houses' kit has no shape for: an obelisk, a turret (landcover.js landmarks; the course's metres)
            // the water's banks, from the course's corrections (shore: { style: SAND | MUD | STONE | OFF, width, plants: off | some | lots })
            shore: opts.shore || undefined,
            // a links course (its corrections: { fescue: true, band: m }): the plate's rough painted the links fescue (arcade-osm-import.js)
            links: opts.links || undefined,
            landmarks: opts.landCover && opts.landCover.landmarks && opts.landCover.landmarks.length ? opts.landCover.landmarks : undefined,
            buildings: opts.landCover && opts.landCover.buildings ? { unit: opts.landCover.api.BU, count: opts.landCover.buildings.length, data: opts.landCover.api.packBuildings(opts.landCover.buildings) } : undefined,
            holeCount: asg.holes.length,
            notes: notes,
            plates: plates
        };
    }

    const api = {
        PLATE: PLATE, USABLE: USABLE, LIMITS: LIMITS,
        parseOsm: parseOsm, parseOsmXml: parseOsmXml, parseOverpassJson: parseOverpassJson, listCourses: listCourses, findCourse: findCourse,
        roadKind: roadKind, fenceKind: fenceKind, bridgeKind: bridgeKind, extract: extract, assign: assign, relationRings: relationRings, holeShapes: holeShapes, layoutPlate: layoutPlate, convert: convert,
        plateRelief: plateRelief, reliefAt: reliefAt, int16Base64: int16Base64, RELIEF_N: RELIEF_N, RELIEF_FADE: RELIEF_FADE, LANE_BLEND: LANE_BLEND,
        geom: { projector: projector, area: area, centroid: centroid, inPoly: inPoly, polyDist: polyDist, lineDist: lineDist, lineLength: lineLength, simplifyRing: simplifyRing, selfCrosses: selfCrosses, clipRect: clipRect, bbox: bbox, rot: rot }
    };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.OsmCourseCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
