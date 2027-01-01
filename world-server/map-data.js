// The map over a box as the course planner reads it (OpenStreetMap elements, tools/osm-course/osm-course-core.js parseOverpassJson), made from the
// world map's own tiles: what the player sees is what the holes are planned on, no other server is asked, and there is no limit to how much a town
// may hold. Every area is a closed way of its own. One with holes in it (a wood with a clearing) is cut open to each hole along a line back and
// forth, so that whatever fills the ring leaves the hole. An area over several tiles comes in pieces that lie a little over each other: water and
// houses are put together again (a lake must be dug as one), the rest is only painted and is left as it came.
'use strict';
const Clip = require('polygon-clipping');
const same = function (key, list) { const o = {}; list.split(' ').forEach(function (k) { o[k] = {}; o[k][key] = k; }); return o; };
const LAND = Object.assign({ forest: { natural: 'wood' }, farm: { landuse: 'farmland' }, golf_course: { leisure: 'golf_course' }, parking: { amenity: 'parking' }, pedestrian: { highway: 'pedestrian', area: 'yes' } },
    same('natural', 'wood scrub heath grassland wetland beach sand shoal mud bare_rock'),
    same('landuse', 'grass meadow village_green cemetery recreation_ground farmland farmyard orchard vineyard allotments residential commercial retail industrial railway'),
    same('leisure', 'park garden pitch playground'));
['school', 'university', 'college', 'kindergarten', 'hospital'].forEach(function (k) { LAND[k] = { landuse: 'education' }; });
const LINES = { river: 1, stream: 1, canal: 1, ditch: 1, drain: 1 }, AREAS = { water: 1, lake: 1, river: 1, canal: 1, basin: 1, reservoir: 1, dock: 1, ditch: 1, stream: 1, playa: 0 };

const area = function (r) { let a = 0; r.forEach(function (p, i) { const q = r[(i + 1) % r.length]; a += p[1] * q[0] - q[1] * p[0]; }); return a / 2; };
const within = function (p, r) { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][0] > p[0]) !== (r[j][0] > p[0]) && p[1] < (r[j][1] - r[i][1]) * (p[0] - r[i][0]) / (r[j][0] - r[i][0]) + r[i][1]) c = !c; return c; };
// the rings of an area ([lat, lon], the first the way round of an outer one) as outer rings with their holes
function polys(rings) {
    const out = [], open = rings.map(function (r) { const e = r[r.length - 1]; return r[0][0] === e[0] && r[0][1] === e[1] ? r.slice(0, -1) : r; }).filter(function (r) { return r.length > 2 && area(r) !== 0; });
    if (!open.length) return out; const way = Math.sign(area(open[0]));
    open.forEach(function (r) { if (Math.sign(area(r)) === way) out.push({ ring: r, holes: [] }); else { const o = out.slice().reverse().find(function (q) { return within(r[0], q.ring); }) || out[out.length - 1]; o.holes.push(r); } });
    return out;
}
// the same as rings without holes
function whole(rings) {
    return polys(rings).map(function (o) {
        let R = o.ring;
        // each hole joined at its easternmost corner to the nearest corner of the ring so far: the way there and back is no ground at all
        o.holes.sort(function (a, b) { const e = function (r) { return r.reduce(function (m, p) { return Math.max(m, p[1]); }, -999); }; return e(b) - e(a); }).forEach(function (h) {
            let i = 0, k = 0, best = Infinity; h.forEach(function (p, n) { if (p[1] > h[i][1]) i = n; }); R.forEach(function (p, n) { const d = Math.hypot(p[0] - h[i][0], p[1] - h[i][1]); if (d < best) { best = d; k = n; } });
            R = R.slice(0, k + 1).concat(h.slice(i), h.slice(0, i + 1), R.slice(k));
        });
        return R;
    });
}

// the pieces of areas that were cut by the tiles' edges as whole areas again. key(f): what two pieces must have in common
function join(list, key) {
    const out = [], items = []; list.forEach(function (f) {
        if (f.type !== 3 || f.tile === undefined) return out.push(f);
        const b = [Infinity, Infinity, -Infinity, -Infinity]; f.lines.forEach(function (r) { r.forEach(function (p) { b[0] = Math.min(b[0], p[0]); b[1] = Math.min(b[1], p[1]); b[2] = Math.max(b[2], p[0]); b[3] = Math.max(b[3], p[1]); }); });
        items.push({ f: f, b: b, k: key(f), up: items.length });
    });
    const top = function (i) { while (items[i].up !== i) i = items[i].up = items[items[i].up].up; return i; };
    const by = items.map(function (v, i) { return i; }).sort(function (a, b) { return items[a].b[0] - items[b].b[0]; }); let open = [];
    by.forEach(function (i) {
        const a = items[i]; open = open.filter(function (j) { return items[j].b[2] >= a.b[0]; });
        open.forEach(function (j) { const c = items[j]; if (c.f.tile !== a.f.tile && c.k === a.k && c.b[1] <= a.b[3] && c.b[3] >= a.b[1]) items[top(j)].up = top(i); }); open.push(i);
    });
    const sets = new Map(); items.forEach(function (v, i) { const t = top(i); if (!sets.has(t)) sets.set(t, []); sets.get(t).push(v.f); });
    const near = function (p) { return [Math.round(p[0] * 1e6) / 1e6, Math.round(p[1] * 1e6) / 1e6]; };   // (a tenth of a metre: a piece's corners are not quite the same in both tiles)
    sets.forEach(function (fs) {
        if (fs.length < 2) return out.push(fs[0]);
        try {
            const got = Clip.union.apply(null, fs.map(function (f) { return polys(f.lines).map(function (o) { return [o.ring].concat(o.holes).map(function (r) { return r.map(near); }); }); }));
            // (slivers of a metre or so between two pieces are no holes)
            got.forEach(function (p) { const l = p.filter(function (r, i) { return !i || Math.abs(area(r)) > 2e-10; }); out.push(Object.assign({}, fs[0], { lines: l })); });
        } catch (e) { fs.forEach(function (f) { out.push(f); }); }
    });
    return out;
}

// things: tiles.js things(); -> { elements, bounds }
function toElements(got, box) {
    const els = []; let id = 0;
    const way = function (pts, tags, closed) { const nodes = pts.map(function (p) { els.push({ type: 'node', id: ++id, lat: +p[0].toFixed(6), lon: +p[1].toFixed(6) }); return id; }); if (closed) nodes.push(nodes[0]); els.push({ type: 'way', id: ++id, nodes: nodes, tags: tags }); };
    const areas = function (f, tags) { if (f.type === 3) whole(f.lines).forEach(function (r) { way(r, tags, true); }); }, lines = function (f, tags) { if (f.type === 2) f.lines.forEach(function (l) { if (l.length > 1) way(l, tags); }); };
    (got.landuse || []).forEach(function (f) { if (LAND[f.kind]) areas(f, LAND[f.kind]); });
    join(got.water || [], function (f) { return f.kind; }).forEach(function (f) {
        if (f.kind === 'ocean') areas(f, { natural: 'water', water: 'sea' }); else if (AREAS[f.kind]) areas(f, { natural: 'water', water: f.kind === 'water' ? 'lake' : f.kind });
        if (LINES[f.kind]) lines(f, { waterway: f.kind });
    });
    (got.roads || []).forEach(function (f) {
        const d = String(f.detail || '');
        // (no hole is laid over a railway either: it is kept clear of like a road)
        if (f.kind === 'rail') { if (/^(rail|light_rail|narrow_gauge|tram|preserved)$/.test(d) && !f.props.is_tunnel) lines(f, { highway: 'tertiary', railway: d }); } else if (f.kind !== 'ferry' && d && !/^(sidewalk|crossing|corridor|pier)$/.test(d)) lines(f, { highway: d === 'alley' ? 'service' : d });
    });
    join((got.buildings || []).filter(function (f) { return f.kind === 'building'; }), function (f) { return String(f.props.height); }).forEach(function (f) { if (f.kind === 'building') areas(f, f.props.height ? { building: 'yes', height: String(Math.round(f.props.height * 10) / 10) } : { building: 'yes' }); });
    return { elements: els, bounds: box };
}
module.exports = { toElements: toElements, whole: whole, join: join, fetch: async function (tiles, box) { return toElements(await tiles.things([box.south, box.west, box.north, box.east], ['landuse', 'water', 'roads', 'buildings']), box); } };
