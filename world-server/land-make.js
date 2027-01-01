// A piece of land fetched and made ready to plan holes on: the map, the heights and the kinds of ground round a boundary, and from them the
// planner's own grids (tools/course-land/land-core.js). Run by land-worker.js; each source is a file of its own beside this one.
'use strict';
const zlib = require('zlib');
const core = require('../tools/osm-course/osm-course-core.js'), painted = require('../tools/osm-course/landcover.js'), dem = require('../tools/osm-course/dem.js'), horizon = require('../tools/osm-course/horizon.js'), Plates = require('../tools/course-land/plates.js'), Land = require('../tools/course-land/land-core.js');
const mapData = require('./map-data'), natureOf = require('./nature-of').ofRing;
// SPARE: m fetched beyond what is needed on every side, so that a boundary moved a little does not have to be fetched again.
// What the planner reads reaches NEAR m out, what is seen from the finished holes much further (tools/course-land/plates.js)
const SPARE = 300, NEAR = 360, MAP = 1300, MID = 1500, FAR = horizon.FAR_M;
const LOWEST = -450;   // m: the shore of the Dead Sea is at -430. Deeper than that is only sea floor, which is in the heights too: land-core.js reads the sea as 0, and horizon.js everything under -2 as the sea
const round = function (b, m) { const d = m / 111320, k = Math.max(0.02, Math.cos((b.south + b.north) / 2 * Math.PI / 180)); return { south: b.south - d, north: b.north + d, west: b.west - d / k, east: b.east + d / k }; };
const wrap = function (lon) { return ((lon + 180) % 360 + 360) % 360 - 180; };
// the corners with longitudes that go on past 180 instead of jumping, and the box round them
function frame(ring) {
    const lon = ring.map(function (p) { return ring[0][1] + wrap(p[1] - ring[0][1]); }), west = Math.min.apply(null, lon), turn = wrap(west) - west, R = ring.map(function (p, i) { return [p[0], lon[i] + turn]; }), la = R.map(function (p) { return p[0]; }), lo = R.map(function (p) { return p[1]; });
    return { ring: R, box: { south: Math.min.apply(null, la), north: Math.max.apply(null, la), west: Math.min.apply(null, lo), east: Math.max.apply(null, lo) } };
}

function create(o) {
    o = o || {};
    const tiles = o.tiles || require('./tiles').create(), heights = o.heights || require('./heights').create(), ground = o.ground || require('./ground').create();
    // everything round a boundary's box, as it is kept: { box (the boundaries it is enough for), made, map, near, mid, far, kinds }
    async function fetchAll(box, step) {
        const own = round(box, SPARE), did = function (name) { return function (v) { step(name); return v; }; };
        const got = await Promise.all([
            mapData.fetch(tiles, round(own, MAP)).then(did('map')),
            Promise.all([heights.grid(round(own, NEAR), 5, { floor: LOWEST }), heights.grid(round(own, MID), 20, { zoom: 13, floor: LOWEST }), heights.grid(round(own, FAR), horizon.FAR_STEP, { zoom: horizon.FAR_ZOOM, floor: LOWEST })]).then(did('heights')),
            ground.cover(round(own, NEAR)).then(did('kinds'))
        ]);
        return { box: own, made: new Date().toISOString().slice(0, 10), map: got[0], near: got[1][0], mid: got[1][1], far: got[1][2], kinds: got[2] };
    }
    // ring: as frame() gives it. kept: the packed answer of an earlier fetch that is enough for it, or null.
    // -> { land: gzip, what the page and the planner get; kept: gzip to keep, when something was fetched; box }
    const open = async function (ring, kept, step) {
        const all = kept ? JSON.parse(zlib.gunzipSync(kept).toString('utf8')) : await fetchAll(frame(ring).box, step); if (kept) ['map', 'heights', 'kinds'].forEach(step);
        return { all: all, land: Land.build({ core: core, cover: painted, data: core.parseOverpassJson(all.map), ring: ring.map(function (p) { return { lat: p[0], lon: p[1] }; }), height: dem.sampler(all.near), kinds: all.kinds }) };
    };
    async function make(ring, kept, step) {
        const got = await open(ring, kept, step), all = got.all, land = got.land;
        const x1 = land.x0 + land.w * land.step, y1 = land.y0 + land.h * land.step, corners = [[land.x0, y1], [x1, y1], [x1, land.y0], [land.x0, land.y0]].map(function (c) { const q = land.proj.inv(c[0], c[1]); return [q.lat, q.lon]; });   // of the grid, clockwise from the north-west
        const answer = { land: Land.pack(land), at: [land.proj.lat0, land.proj.lon0], corners: corners, size: land.size, heights: all.near.from, made: all.made, nature: natureOf(ring) };
        return { land: zlib.gzipSync(JSON.stringify(answer)), kept: kept ? null : zlib.gzipSync(JSON.stringify(all)), box: all.box };
    }
    // the holes drawn on that land as plates for the builder (plan: world-server/course-plan.js). -> { course: gzip (osm-course/1), entry: its line in a list; kept, box: as above }
    async function plates(ring, kept, plan, step) {
        const got = await open(ring, kept, step), all = got.all, c = Plates.build(plan, { name: plan.name, from: { land: got.land, map: all.map, near: all.near, mid: all.mid, far: all.far } }).course; c.id = plan.id; c.attribution += '; © ESA WorldCover (CC BY 4.0); RESOLVE Ecoregions 2017 (CC BY 4.0)';
        return { course: zlib.gzipSync(JSON.stringify(c)), entry: Plates.entry(plan.id, c), kept: kept ? null : zlib.gzipSync(JSON.stringify(all)), box: all.box };
    }
    return { make: make, plates: plates };
}
module.exports = { create: create, frame: frame };
