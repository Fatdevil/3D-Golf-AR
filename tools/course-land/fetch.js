#!/usr/bin/env node
// A piece of ground fetched and kept for plan.js: the map (OpenStreetMap) and the heights (Terrain Tiles) round a boundary drawn by hand.
//   node tools/course-land/fetch.js --name aker --title "Åkermark" --ring "63.80,20.18 63.81,20.19 ..." [--about "..."]     (lat,lon, at least three)
//   node tools/course-land/fetch.js --wide aker     what lies further out round a land that is kept, for plates.js: <name>.wide.osm.gz (the map 1.3 km
// round), .mid.dem.gz (heights 1.5 km round) and .far.dem.gz (the horizon)
// Writes data/lands/<name>.json, .osm.gz and .dem.gz. Whole areas are fetched, also where they reach far outside: a lake or a field cut at the
// edge of the box would be missing (landcover.js paints whole rings only).
const fs = require('fs'), path = require('path'), zlib = require('zlib'), dem = require('../osm-course/dem.js'), core = require('../osm-course/osm-course-core.js');
const DIR = path.join(__dirname, '..', '..', 'data', 'lands'), MARGIN = 0.0045, API = 'https://api.openstreetmap.org/api/0.6/';   // about 500 m north and south

async function get(url) {
    for (let t = 0; ; t++) {
        let r = null; try { r = await fetch(url, { headers: { 'User-Agent': 'course-land-tool' } }); } catch (e) { if (t >= 3) throw e; }
        if (r && r.ok) return r.text();
        if (r && (t >= 3 || (r.status !== 429 && r.status < 500))) throw new Error('OpenStreetMap answered ' + r.status + (r.status === 400 ? ' (the area has too much on the map: make it smaller)' : ''));
        await new Promise(function (ok) { setTimeout(ok, 3000 * (t + 1)); });
    }
}
// the box as it is, and every area that reaches out of it whole
async function map(b) {
    const els = new Map(), add = function (text) {
        const d = core.parseOsmXml(text); d.nodes.forEach(function (n) { els.set('n' + n.id, { type: 'node', id: n.id, lat: n.lat, lon: n.lon }); });
        d.ways.forEach(function (w) { els.set('w' + w.id, { type: 'way', id: w.id, nodes: w.nodes, tags: w.tags }); }); d.relations.forEach(function (r) { els.set('r' + r.id, { type: 'relation', id: r.id, members: r.members, tags: r.tags }); });
    };
    add(await get(API + 'map?bbox=' + [b.west, b.south, b.east, b.north].map(function (v) { return v.toFixed(5); }).join(',')));
    const cut = []; els.forEach(function (e) { if (e.type === 'relation' && e.tags.type === 'multipolygon' && (e.tags.natural || e.tags.landuse || e.tags.water || e.tags.golf || e.tags.building) && e.members.some(function (m) { return m.type === 'way' && !els.has('w' + m.ref); })) cut.push(e.id); });
    for (const id of cut) add(await get(API + 'relation/' + id + '/full'));
    const used = new Set(), out = []; els.forEach(function (e) { if (e.type === 'relation' && e.tags.type !== 'multipolygon') return; if (e.type === 'way') e.nodes.forEach(function (n) { used.add(n); }); if (e.type !== 'node') out.push(e); });
    els.forEach(function (e) { if (e.type === 'node' && used.has(e.id)) out.push(e); });
    return { elements: out };
}
// only what the ground is made from (the names, sources and the rest are left out)
const KEEP = ['natural', 'landuse', 'water', 'waterway', 'wetland', 'highway', 'building', 'golf', 'leisure', 'amenity', 'type', 'area'];
function slim(json) {
    return { elements: json.elements.map(function (e) {
        if (e.type === 'node') return { type: 'node', id: e.id, lat: e.lat, lon: e.lon };
        const t = {}; KEEP.forEach(function (k) { if (e.tags && e.tags[k] != null) t[k] = e.tags[k]; });
        return e.type === 'way' ? { type: 'way', id: e.id, nodes: e.nodes, tags: t } : { type: 'relation', id: e.id, members: e.members.map(function (m) { return { type: m.type, ref: m.ref, role: m.role }; }), tags: t };
    }) };
}
function box(ring, m) { const la = ring.map(function (p) { return p[0]; }), lo = ring.map(function (p) { return p[1]; }), k = Math.cos(la[0] * Math.PI / 180); return { south: Math.min.apply(null, la) - m, north: Math.max.apply(null, la) + m, west: Math.min.apply(null, lo) - m / k, east: Math.max.apply(null, lo) + m / k }; }

async function keep(o) {
    const b = box(o.ring, MARGIN), json = slim(await map(b)), grid = await dem.gridFromTiles(b, 5, dem.fetchTile, { floor: 0 });
    fs.mkdirSync(o.dir || DIR, { recursive: true });
    const f = path.join(o.dir || DIR, o.name);
    fs.writeFileSync(f + '.osm.gz', zlib.gzipSync(JSON.stringify(json), { level: 9 })); dem.writeGrid(f + '.dem.gz', grid);
    fs.writeFileSync(f + '.json', JSON.stringify({ name: o.title || o.name, about: (o.about ? o.about + ' ' : '') + 'Map: OpenStreetMap (ODbL). Heights: Terrain Tiles on AWS.', ring: o.ring }) + '\n');
    return { elements: json.elements.length, grid: [grid.w, grid.h] };
}
async function wide(name) {
    const hz = require('../osm-course/horizon.js'), f = path.join(DIR, name), ring = JSON.parse(fs.readFileSync(f + '.json', 'utf8')).ring, m = function (d) { return box(ring, d / 111320); }, b = m(1300);
    const got = await Promise.all([map(b), dem.gridFromTiles(m(1500), 20, dem.fetchTile, { zoom: 13, floor: hz.SEA_FLOOR }), dem.gridFromTiles(m(hz.FAR_M), hz.FAR_STEP, dem.fetchTile, { zoom: hz.FAR_ZOOM, floor: hz.SEA_FLOOR })]);
    const json = slim(got[0]); json.bounds = b; fs.writeFileSync(f + '.wide.osm.gz', zlib.gzipSync(JSON.stringify(json), { level: 9 })); dem.writeGrid(f + '.mid.dem.gz', got[1]); dem.writeGrid(f + '.far.dem.gz', got[2]);
    return { elements: json.elements.length, mid: [got[1].w, got[1].h], far: [got[2].w, got[2].h] };
}
module.exports = { map: map, wide: wide, keep: keep, slim: slim, box: box };
if (require.main === module) (async function () {
    const a = {}; for (let i = 2; i < process.argv.length; i += 2) a[process.argv[i].replace(/^--/, '')] = process.argv[i + 1];
    if (a.wide) { console.log(await wide(a.wide)); return; }
    if (!a.name || !a.ring) { console.error('Give --name and --ring "lat,lon lat,lon ..."'); process.exit(2); }
    a.ring = a.ring.trim().split(/\s+/).map(function (p) { return p.split(',').map(Number); }); console.log(await keep(a));
})();
