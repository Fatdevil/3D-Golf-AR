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
// --per-plate 1 or 3: the holes a plate has. 1 (the default): each hole on its own plate, centred, with the rest of the course round it
//         as it really is; the course is a collection of one hole a plate (an 18 hole course is 18 plates). 3: three holes a plate.
//
// Open a plate in the builder from osm_courses.html, or arcade.html?autorun=new_build&template=flat&osm=<file without .json>&osm_plate=1
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const core = require('./osm-course-core.js');
const dem = require('./dem.js');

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
    let height = null, heightSource = null;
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
        heightSource = grid.source + ', registry.opendata.aws/terrain-tiles';
    }
    const out = core.convert(text, { name: a.name, id: a.id }, { perPlate: a['per-plate'] != null ? parseInt(a['per-plate'], 10) : 1, height: height, heightSource: heightSource, relief: a.relief != null ? parseFloat(a.relief) : 1 });
    console.log(out.name + ' (OSM ' + out.osm.type + ' ' + out.osm.id + '): ' + out.holeCount + ' holes, par ' + out.par + ', ' + out.plates.length + ' plates');
    out.plates.forEach(function (p) {
        if (p.error) { console.log('  plate ' + p.plate + ': not built (' + p.error + ')'); return; }
        console.log('  plate ' + p.plate + ' [' + p.layout + ']: ' + p.holes.map(function (h) {
            return h.num + ' (par ' + h.par + ', ' + h.length + ' m' + (h.rise != null ? (h.rise >= 0 ? ' +' : ' ') + h.rise + ' m' : '') + (h.osmDist ? ', OSM ' + h.osmDist + ' m' : '') + ', ' + h.tees.length + ' tees, ' + h.fairways.length + ' fw, ' + h.bunkers.length + ' bunkers)';
        }).join('; ') + ', ' + p.water.length + ' water, ' + p.trees.length + ' trees' + (p.relief ? ', ground ' + p.relief.min + ' to ' + p.relief.max + ' m' : ''));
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
