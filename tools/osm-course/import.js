#!/usr/bin/env node
// A real course from OpenStreetMap to plates the builder can build (osm-course-core.js, arcade-osm-import.js).
//
//   node tools/osm-course/import.js --name "Valderrama" --bbox -5.3452,36.2667,-5.3248,36.2910 --out data/osm-courses/valderrama.json
//   node tools/osm-course/import.js --file saved.osm --name "Valderrama" --out data/osm-courses/valderrama.json
//   node tools/osm-course/import.js --file saved.osm --list        (the golf courses in the data)
//
// --bbox  west,south,east,north: fetched from the OSM API (api.openstreetmap.org/api/0.6/map, at most 0.25 square degrees and
//         50 000 nodes; behind a proxy run with NODE_USE_ENV_PROXY=1).
//         The fetched data is kept next to the output as <name>.osm.gz, so the course can be converted again without the network.
// --file  OSM XML (the API's map call, JOSM) or Overpass JSON already on disk, gzipped or not.
// --name / --id   which course in the data (leisure=golf_course): part of its name, or its OSM way/relation id.
// The ground: the real heights (dem.js, the open elevation tiles on AWS) over the course and 450 m round it are fetched once and
//         kept next to the output as <name>.dem.gz; a later run reads that file. --relief <factor> scales the heights (default 1),
//         --flat leaves the ground flat.
// The surroundings: the map round the course (land cover: sea, beach, town, roads, woods; landcover.js) over the course and 1300 m
//         round it, fetched once from the OSM API in tiles and kept next to the output as <name>.surround.json.gz; every plate of one
//         group gets its part (plate.surround). --no-surround leaves it out.
// The horizon: the far heights (horizon.js: hills, coast and sea out to ~9.5 km) over the course and 12 km round it, fetched once at
//         a low zoom and kept as <name>.far.dem.gz; every plate of one group gets its ring (plate.horizon). --no-horizon leaves it out.
// The edge: a plate of one group gets the real heights of the ground round it too (plate.surround.relief, from the heights over the
//         course and 1.5 km round it at ~20 m, kept as <name>.mid.dem.gz), and its own edge is left at its real height, running on into
//         it. --locked-edge brings the edge to 0 instead (the flat surroundings of a plate built by hand).
// --per-plate 1 or 3: the holes a plate has. 1 (the default): each hole on its own plate, centred, with the rest of the course round it
//         as it really is; the course is a collection of one hole a plate (an 18 hole course is 18 plates). 3: three holes a plate.
//
// Open a plate in the builder from osm_courses.html, or arcade.html?autorun=new_build&template=flat&osm=<file without .json>&osm_plate=1
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const core = require('./osm-course-core.js');
const dem = require('./dem.js');
const horizon = require('./horizon.js');
const MID_M = 1500;   // m round the course: the heights of the ground round each plate (its land cover reaches 1.2 km from its middle)
const landcover = require('./landcover.js');

function args() {
    const a = {}, v = process.argv.slice(2);
    for (let i = 0; i < v.length; i++) {
        if (!v[i].startsWith('--')) continue;
        const k = v[i].slice(2), n = v[i + 1];
        if (n === undefined || n.startsWith('--')) a[k] = true; else { a[k] = n; i++; }
    }
    return a;
}

// fetch (Node 18+); behind an HTTPS proxy run with NODE_USE_ENV_PROXY=1 (Node 22.21+), which makes fetch use HTTPS_PROXY
async function fetchBbox(bbox) {
    const url = 'https://api.openstreetmap.org/api/0.6/map?bbox=' + bbox;
    // a generic client name: OSM asks automated clients to say what they are
    const res = await fetch(url, { headers: { 'User-Agent': 'golf-course-importer/1.0' } });
    if (!res.ok) throw new Error('OSM API answered ' + res.status + ' for ' + url + (res.status === 400 ? ' (the box is too large or has too many nodes: make it smaller)' : ''));
    return res.text();
}

// a box from the OSM API in tiles: a tile with too many nodes (a town) is split in four
async function fetchTiles(b, depth) {
    const bbox = [b.west, b.south, b.east, b.north].map(function (v) { return v.toFixed(5); }).join(',');
    const res = await fetch('https://api.openstreetmap.org/api/0.6/map?bbox=' + bbox, { headers: { 'User-Agent': 'golf-course-importer/1.0' } });
    if (res.ok) return [await res.text()];
    if (res.status !== 400 || depth > 4) throw new Error('OSM API answered ' + res.status + ' for the surroundings ' + bbox);
    const mx = (b.west + b.east) / 2, my = (b.south + b.north) / 2, out = [];
    for (const q of [{ west: b.west, south: b.south, east: mx, north: my }, { west: mx, south: b.south, east: b.east, north: my }, { west: b.west, south: my, east: mx, north: b.north }, { west: mx, south: my, east: b.east, north: b.north }]) {
        out.push.apply(out, await fetchTiles(q, depth + 1));
    }
    return out;
}
async function fetchSurround(bounds) {
    const texts = await fetchTiles(bounds, 0);
    const all = { nodes: new Map(), ways: [], relations: [] }, seenW = new Set(), seenR = new Set();
    texts.forEach(function (t) {
        const d = core.parseOsmXml(t);
        d.nodes.forEach(function (n, id) { all.nodes.set(id, n); });
        d.ways.forEach(function (w) { if (!seenW.has(w.id)) { seenW.add(w.id); all.ways.push(w); } });
        d.relations.forEach(function (r) { if (!seenR.has(r.id)) { seenR.add(r.id); all.relations.push(r); } });
    });
    console.log('Surroundings: ' + texts.length + ' tiles, ' + all.ways.length + ' ways');
    return landcover.reduce(all, bounds);
}

async function main() {
    const a = args();
    let text;
    if (a.file) text = /\.gz$/.test(a.file) ? zlib.gunzipSync(fs.readFileSync(a.file)).toString('utf8') : fs.readFileSync(a.file, 'utf8');
    else if (a.bbox) {
        text = await fetchBbox(a.bbox);
        if (a.out) {
            const raw = a.out.replace(/\.json$/, '') + '.osm.gz';
            fs.mkdirSync(path.dirname(raw), { recursive: true });
            fs.writeFileSync(raw, zlib.gzipSync(text, { level: 9 }));
            console.log('OSM data kept in ' + raw);
        }
    } else {
        console.error('Give --file <osm data> or --bbox west,south,east,north');
        process.exit(2);
    }
    if (a.list) {
        core.listCourses(core.parseOsm(text)).forEach(function (c) { console.log(c.type + ' ' + c.id + '  ' + (c.name || '(no name)')); });
        return;
    }
    let height = null, heightSource = null, nearGrid = null;
    if (!a.flat) {
        const demFile = a.out ? a.out.replace(/\.json$/, '') + '.dem.gz' : null;
        let grid = null;
        if (demFile && fs.existsSync(demFile)) grid = dem.readGrid(demFile);
        else {
            // the course's boundary, widened by 450 m (a lane turned on the plate reads ground round its holes)
            const data = core.parseOsm(text), course = core.findCourse(data, { name: a.name, id: a.id });
            if (!course) throw new Error('No golf course found for ' + (a.name || a.id));
            const ex = core.extract(data, course), b = core.geom.bbox([].concat.apply([], ex.boundary));
            const sw = ex.proj.inv(b.x0 - 450, b.y0 - 450), ne = ex.proj.inv(b.x1 + 450, b.y1 + 450);
            console.log('Fetching elevation tiles…');
            grid = await dem.gridFromTiles({ west: sw.lon, south: sw.lat, east: ne.lon, north: ne.lat }, 5, dem.fetchTile);
            if (demFile) { dem.writeGrid(demFile, grid); console.log('Heights kept in ' + demFile + ' (' + grid.w + ' x ' + grid.h + ', ' + grid.source + ')'); }
        }
        height = dem.sampler(grid);
        nearGrid = grid;
        heightSource = grid.source + ', registry.opendata.aws/terrain-tiles';
    }
    // the horizon: the far heights (horizon.js) over the course and 12 km round it, at a low zoom
    let horizonOpt = null;
    if (height && !a['no-horizon']) {
        const farFile = a.out ? a.out.replace(/\.json$/, '') + '.far.dem.gz' : null;
        let far = null;
        if (farFile && fs.existsSync(farFile)) far = dem.readGrid(farFile);
        else {
            const data = core.parseOsm(text), course = core.findCourse(data, { name: a.name, id: a.id });
            if (!course) throw new Error('No golf course found for ' + (a.name || a.id));
            const ex = core.extract(data, course), b = core.geom.bbox([].concat.apply([], ex.boundary)), M = horizon.FAR_M;
            const sw = ex.proj.inv(b.x0 - M, b.y0 - M), ne = ex.proj.inv(b.x1 + M, b.y1 + M);
            console.log('Fetching the far heights for the horizon…');
            far = await dem.gridFromTiles({ west: sw.lon, south: sw.lat, east: ne.lon, north: ne.lat }, horizon.FAR_STEP, dem.fetchTile, { zoom: horizon.FAR_ZOOM, floor: horizon.SEA_FLOOR });
            if (farFile) { dem.writeGrid(farFile, far); console.log('Far heights kept in ' + farFile + ' (' + far.w + ' x ' + far.h + ')'); }
        }
        horizonOpt = { api: horizon, height: dem.sampler(far) };
    }
    // the ground round each plate at its real heights (the plate's edge then runs on into it): the heights over the course and
    // MID_M round it at a middle zoom (~20 m), the fine heights blended in where they reach
    let ground = null;
    if (height && !a['no-surround'] && !a['locked-edge']) {
        const midFile = a.out ? a.out.replace(/\.json$/, '') + '.mid.dem.gz' : null;
        let mid = null;
        if (midFile && fs.existsSync(midFile)) mid = dem.readGrid(midFile);
        else {
            const data = core.parseOsm(text), course = core.findCourse(data, { name: a.name, id: a.id });
            if (!course) throw new Error('No golf course found for ' + (a.name || a.id));
            const ex = core.extract(data, course), b = core.geom.bbox([].concat.apply([], ex.boundary)), M = MID_M;
            const sw = ex.proj.inv(b.x0 - M, b.y0 - M), ne = ex.proj.inv(b.x1 + M, b.y1 + M);
            console.log('Fetching the heights round the course…');
            mid = await dem.gridFromTiles({ west: sw.lon, south: sw.lat, east: ne.lon, north: ne.lat }, 20, dem.fetchTile, { zoom: 13, floor: horizon.SEA_FLOOR });
            if (midFile) { dem.writeGrid(midFile, mid); console.log('Heights round it kept in ' + midFile + ' (' + mid.w + ' x ' + mid.h + ')'); }
        }
        ground = dem.blend(nearGrid, mid, 150);
    }
    let landCover = null, fixShore = null, fixLinks = null;
    if (!a['no-surround']) {
        const surFile = a.out ? a.out.replace(/\.json$/, '') + '.surround.json.gz' : null;
        let sur = null;
        if (surFile && fs.existsSync(surFile)) sur = JSON.parse(zlib.gunzipSync(fs.readFileSync(surFile)).toString('utf8'));
        else {
            const data = core.parseOsm(text), course = core.findCourse(data, { name: a.name, id: a.id });
            if (!course) throw new Error('No golf course found for ' + (a.name || a.id));
            const ex = core.extract(data, course), b = core.geom.bbox([].concat.apply([], ex.boundary)), M = landcover.SURROUND_M;
            const sw = ex.proj.inv(b.x0 - M, b.y0 - M), ne = ex.proj.inv(b.x1 + M, b.y1 + M);
            console.log('Fetching the surroundings…');
            sur = await fetchSurround({ west: sw.lon, south: sw.lat, east: ne.lon, north: ne.lat });
            if (surFile) { fs.writeFileSync(surFile, zlib.gzipSync(JSON.stringify(sur), { level: 9 })); console.log('Surroundings kept in ' + surFile); }
        }
        // the course's own corrections (<course>.fix.json beside it: tags put on the map's elements, landcover.js applyFix)
        const fixFile = a.out ? a.out.replace(/\.json$/, '') + '.fix.json' : null;
        const fix = fixFile && fs.existsSync(fixFile) ? JSON.parse(fs.readFileSync(fixFile, 'utf8')) : null;
        if (fix) console.log('Corrections from ' + fixFile + ': ' + Object.keys(fix.tags || {}).length + ' elements');
        if (fix && fix.shore) fixShore = fix.shore;
        if (fix && fix.links) fixLinks = fix.links;
        landCover = landcover.forCourse(core, text, { name: a.name, id: a.id }, sur, fix);
        if (landCover.landmarks.length) console.log('Landmarks: ' + landCover.landmarks.map(function (l) { return l.kind + ' ' + l.osm; }).join(', '));
    }
    const out = core.convert(text, { name: a.name, id: a.id }, { landCover: landCover, shore: fixShore, links: fixLinks, horizon: horizonOpt, ground: ground, bareEarth: require('./bare-earth.js'), perPlate: a['per-plate'] != null ? parseInt(a['per-plate'], 10) : 1, height: height, heightSource: heightSource, relief: a.relief != null ? parseFloat(a.relief) : 1 });
    console.log(out.name + ' (OSM ' + out.osm.type + ' ' + out.osm.id + '): ' + out.holeCount + ' holes, par ' + out.par + ', ' + out.plates.length + ' plates');
    out.plates.forEach(function (p) {
        if (p.error) { console.log('  plate ' + p.plate + ': not built (' + p.error + ')'); return; }
        console.log('  plate ' + p.plate + ' [' + p.layout + ']: ' + p.holes.map(function (h) {
            return h.num + ' (par ' + h.par + ', ' + h.length + ' m' + (h.rise != null ? (h.rise >= 0 ? ' +' : ' ') + h.rise + ' m' : '') + (h.osmDist ? ', OSM ' + h.osmDist + ' m' : '') + ', ' + h.tees.length + ' tees, ' + h.fairways.length + ' fw, ' + h.bunkers.length + ' bunkers)';
        }).join('; ') + ', ' + p.water.length + ' water, ' + p.trees.length + ' trees' + (p.relief ? ', ground ' + p.relief.min + ' to ' + p.relief.max + ' m' : '') +
            (p.surround ? ', sides ' + ['N', 'E', 'S', 'W'].map(function (s) { return s + ':' + (p.surround.ground[s] || '-').replace('Color', '') + (p.surround.veg[s] === 'FOREST' ? '+trees' : ''); }).join(' ') : ''));
    });
    out.notes.forEach(function (n) { console.log('  note: ' + n); });
    if (a.out) {
        fs.mkdirSync(path.dirname(a.out), { recursive: true });
        fs.writeFileSync(a.out, JSON.stringify(out));
        console.log('Wrote ' + a.out + ' (' + Math.round(fs.statSync(a.out).size / 1024) + ' kB)');
        // the list osm_courses.html shows: one entry per course file in the folder
        const idxFile = path.join(path.dirname(a.out), 'index.json');
        let idx = [];
        try { idx = JSON.parse(fs.readFileSync(idxFile, 'utf8')); } catch (e) { /* a new list */ }
        const id = path.basename(a.out, '.json');
        idx = idx.filter(function (c) { return c.id !== id; });
        idx.push({ id: id, name: out.name, holes: out.holeCount, par: out.par, plateHoles: out.plateHoles, plates: out.plates.map(function (p) { return { plate: p.plate, holes: p.holes.map(function (h) { return h.num; }), error: p.error || null }; }) });
        idx.sort(function (x, y) { return x.name.localeCompare(y.name); });
        fs.writeFileSync(idxFile, JSON.stringify(idx, null, 1) + '\n');
    }
}

main().catch(function (e) { console.error(e.message || e); process.exit(1); });
