// The land fetched for a boundary (world-server/land*.js, map-data.js, heights.js), without network: what comes from outside is made here.
const assert = require('assert'), http = require('http'), zlib = require('zlib'), C = require('../world-map-core.js');
const M = require('../world-server/map-data.js'), Heights = require('../world-server/heights.js'), Make = require('../world-server/land-make.js'), Lands = require('../world-server/land.js'), Store = require('../world-server/land-store.js'), Ground = require('../world-server/ground.js');
const core = require('../tools/osm-course/osm-course-core.js'), painted = require('../tools/osm-course/landcover.js'), Land = require('../tools/course-land/land-core.js');
const near = function (a, b, d, m) { assert(Math.abs(a - b) <= d, (m || '') + ' ' + a + ' is not near ' + b); };
const jobs = []; const test = function (name, f) { jobs.push([name, f]); };

// ---- the map, from the tiles ----
const M1 = 1 / 111320, sq = function (la, lo, m, back) { const d = m * M1 / 2, r = [[la - d, lo - d], [la - d, lo + d], [la + d, lo + d], [la + d, lo - d]]; if (back) r.reverse(); return r.concat([r[0]]); };   // at the equator, m wide
const f = function (kind, type, lines, detail, props) { return { kind: kind, detail: detail, type: type, props: props || {}, lines: lines }; };
const paintOf = function (got) { const b = { south: -0.01, west: -0.01, north: 0.01, east: 0.01 }, proj = core.geom.projector(0, 0), g = painted.paint(core.parseOverpassJson(M.toElements(got, b)), proj, b, core, 5); return { g: g, at: function (x, y) { return painted.NAMES ? painted.NAMES[painted.at(g, x, y)] : painted.at(g, x, y); } }; };
const K = painted.C;
const is = function (p, x, y, kind, m) { assert.equal(painted.at(p.g, x, y), kind, m); };

test('an area with holes in it leaves the holes: clearings, islands, two outer rings in one', function () {
    const p = paintOf({ landuse: [f('wood', 3, [sq(0, 0, 800), sq(0, 0, 200, true), sq(0, 0.0025, 100, true), sq(0.007, 0, 200)])], water: [f('lake', 3, [sq(-0.007, 0, 300), sq(-0.007, 0, 100, true)])] });
    is(p, 200, 200, K.FOREST); is(p, 0, 0, K.UNKNOWN, 'the clearing in the middle'); is(p, 278, 0, K.UNKNOWN, 'the one beside it'); is(p, 150, 0, K.FOREST, 'between them'); is(p, 0, 779, K.FOREST, 'the second wood');
    is(p, 0, -900, K.WATER); is(p, 0, -779, K.UNKNOWN, 'the island'); is(p, 500, 0, K.UNKNOWN);
    M.whole([sq(0, 0, 800), sq(0, 0, 200, true)]).forEach(function (r) { assert.equal(r.length, 4 + 5 + 1); });
});
test('each kind of the tiles is what the planner knows it as', function () {
    const strip = function (y) { return [[[y * M1, -0.009], [y * M1, 0.009]]]; };
    const p = paintOf({ landuse: [f('residential', 3, [sq(0.004, 0, 200)]), f('farmland', 3, [sq(0.004, 0.004, 200)]), f('beach', 3, [sq(0.004, -0.004, 200)]), f('nature_reserve', 3, [sq(-0.004, 0, 200)])],
        water: [f('ocean', 3, [sq(-0.004, 0.004, 200)]), f('stream', 2, strip(-700)), f('sea', 1, [[[0, 0]]])], buildings: [f('building', 3, [sq(0.004, 0, 30)], undefined, { height: 7.04 }), f('address', 1, [[[0, 0]]])],
        roads: [f('minor_road', 2, strip(100), 'residential'), f('rail', 2, strip(150), 'rail'), f('rail', 2, strip(-100), 'subway'), f('path', 2, strip(-150), 'sidewalk'), f('ferry', 2, strip(-200))] });
    is(p, 80, 445, K.TOWN); is(p, 445, 445, K.FARM); is(p, -445, 445, K.SAND); is(p, 0, -445, K.UNKNOWN, 'a reserve says nothing of its ground'); is(p, 445, -445, K.SEA); is(p, 300, -700, K.WATER); is(p, 0, 445, K.BUILDING);
    is(p, 300, 100, K.ROAD); is(p, 300, 150, K.ROAD, 'a railway is kept clear of'); is(p, 300, -100, K.UNKNOWN, 'not one underground'); is(p, 300, -150, K.UNKNOWN); is(p, 300, -200, K.UNKNOWN, 'a ferry is no road');
    assert(M.toElements({ buildings: [f('building', 3, [sq(0, 0, 30)], undefined, { height: 7.04 })] }, {}).elements.some(function (e) { return e.tags && e.tags.height === '7'; }));
});

// ---- the heights ----
test('how good the heights are is read from the tile', function () {
    const b = Heights.best; assert.deepEqual(b('kartverket/Terrengdata_7504_4_UTM33_10m_DEM.tif'), { name: 'Kartverket', metres: 10, ground: true });
    assert.deepEqual(b('eudem/eudem_dem_5deg_n50w010.tif, srtm/N53W007.tif, gmted/x.tif, etopo1/ETOPO1_Bed_g.tif'), { name: 'EU-DEM', metres: 25, ground: false }, 'the finest one'); assert.equal(b('pgdc_5m/28_67.tif').ground, false);
    assert.equal(b('ned19/ned19_n40.tif').metres, 3); assert.equal(b(null), null); assert.equal(b('somewhere/x.tif').name, 'somewhere');
});
// a tile of one colour: the height as the tiles write it
function tile(h) {
    const crc = function (b) { return zlib.crc32(b); }, chunk = function (t, d) { const o = Buffer.alloc(d.length + 12); o.writeUInt32BE(d.length, 0); o.write(t, 4, 'latin1'); d.copy(o, 8); o.writeUInt32BE(crc(o.subarray(4, 8 + d.length)) >>> 0, 8 + d.length); return o; };
    const v = h + 32768, px = [Math.floor(v / 256), Math.floor(v) % 256, Math.round((v % 1) * 256)], row = Buffer.alloc(1 + 256 * 3), head = Buffer.alloc(13); for (let i = 0; i < 256; i++) px.forEach(function (c, k) { row[1 + i * 3 + k] = c; });
    head.writeUInt32BE(256, 0); head.writeUInt32BE(256, 4); head[8] = 8; head[9] = 2; return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(Buffer.concat(Array(256).fill(row)))), chunk('IEND', Buffer.alloc(0))]);
}
const answer = function (png, from) { return { ok: true, status: 200, headers: new Headers({ 'x-amz-meta-x-imagery-sources': from }), arrayBuffer: async function () { return png.buffer.slice(png.byteOffset, png.byteOffset + png.length); } }; };
test('the heights over a box: right, over the date line, asked again after a failure, and too large a box refused', async function () {
    let asked = [], bad = 1; const H = Heights.create({ fetch: async function (u) { if (bad-- > 0) throw new Error('away'); asked.push(u); return answer(tile(12.5), 'kartverket/a.tif'); } });
    const g = await H.grid({ south: 0, north: 0.005, west: 179.995, east: 180.005 }, 20), v = require('../tools/osm-course/dem.js').sampler(g); near(v(0.002, 180.001), 12.5, 0.1); assert.deepEqual(g.from, { name: 'Kartverket', metres: 10, ground: true });
    assert(asked.some(function (u) { return /\/15\/0\//.test(u); }) && asked.some(function (u) { return /\/15\/32767\//.test(u); }), asked.join());
    await assert.rejects(H.grid({ south: 0, north: 1, west: 0, east: 1 }, 20), /too large/);
});

// ---- the land made ----
const tilesOf = function (got) { return { things: async function () { return got; } }; }, flat = { grid: async function (b, step) { const dLat = step * M1, w = Math.ceil((b.east - b.west) / dLat) + 1, h = Math.ceil((b.north - b.south) / dLat) + 1; return { format: 'dem/1', source: 't', from: { name: 'T', metres: 5, ground: true }, west: b.west, south: b.south, dLat: dLat, dLon: dLat, w: w, h: h, base: 10, dm: Buffer.from(new Int16Array(w * h).buffer).toString('base64') }; } };
const kinds = function (letterAt) { return { cover: async function (b) { const d = 10 * M1, w = Math.ceil((b.east - b.west) / d), h = Math.ceil((b.north - b.south) / d); let t = ''; for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) t += letterAt(b.south + (r + 0.5) * d, b.west + (c + 0.5) * d); return { format: 'cover/1', south: b.south, west: b.west, dLat: d, dLon: d, w: w, h: h, kinds: t }; } }; };
const read = function (gz) { const a = JSON.parse(zlib.gunzipSync(gz)); a.grid = Land.unpack(a.land); return a; };
test('the ground the map says nothing of is what the satellite saw; what the map says stands', async function () {
    const at = [0, 20], ring = C.readyMade(at, 70), wood = { kind: 'wood', type: 3, props: {}, lines: [sq(0, 20.002, 200)] };
    const mk = Make.create({ tiles: tilesOf({ landuse: [wood] }), heights: flat, ground: kinds(function (la, lo) { return la > 0.002 ? 'f' : lo < 19.999 ? 'm' : lo < 20 ? 'a' : 'o'; }) }), steps = [];
    const r = await mk.make(ring, null, function (s) { steps.push(s); }), a = read(r.land), g = a.grid, K = g.C, k = function (x, y) { return g.index(x, y); };
    assert.deepEqual(steps.sort(), ['heights', 'kinds', 'map']); assert.equal(g.cls[k(0, 300)], K.FARM); assert.equal(g.cls[k(222, 0)], K.FOREST, 'the map has woods there'); assert.equal(g.cls[k(400, 0)], K.GRASS); assert.equal(g.wet[k(-300, 0)], 1); assert.equal(g.water[k(-50, 0)], 1);
    near(a.size.total, 70, 0.6); assert.deepEqual(a.heights, { name: 'T', metres: 5, ground: true }); near(a.at[0], 0, 1e-3); near(a.at[1], 20, 1e-3); assert(a.corners[0][0] > a.corners[2][0] && a.corners[0][1] < a.corners[2][1], 'from the north-west'); near((a.corners[1][1] - a.corners[0][1]) / M1, g.w * 5, 3);
    // from what was kept: the same, nothing asked for; a little beside it too
    const deaf = Make.create({ tiles: { things: function () { throw new Error('asked'); } }, heights: { grid: function () { throw new Error('asked'); } }, ground: { cover: function () { throw new Error('asked'); } } });
    const b = await deaf.make(ring, r.kept, function () { }); assert.equal(b.kept, null); assert.deepEqual(read(b.land).land, a.land); assert.equal(read((await deaf.make(C.moved(ring, 250 * M1, 0), r.kept, function () { })).land).grid.cls[k(0, 300)], K.FARM);
});
test('sea drawn as an area is sea; a boundary over the date line is whole', async function () {
    const ring = C.readyMade([0, 179.9995], 70), F = Make.frame(ring); assert(F.box.east - F.box.west < 0.02 && F.box.west > 179 && F.box.east > 180, JSON.stringify(F.box)); assert(Make.frame(C.moved(ring, 0, 0.01)).box.west < -179);
    const r = await Make.create({ tiles: tilesOf({ water: [{ kind: 'ocean', type: 3, props: {}, lines: [sq(0, 180.0045, 800)] }] }), heights: flat, ground: kinds(function () { return 'o'; }) }).make(F.ring, null, function () { }), a = read(r.land);
    near(a.size.total, 70, 0.6); assert(a.size.water > 10, 'the sea: ' + a.size.water); assert(a.size.usable > 30, String(a.size.usable));
});

test('dry land below the sea keeps its shape; the floor of the sea is no slope at the shore', async function () {
    // heights as the tiles give them: a polder at -5 m with a hollow in it to the west, the sea with its floor at -40 m to the east, bled 30 m in over the shore
    const low = { grid: async function (b, step, o) {
        const g = await flat.grid(b, step), dm = new Int16Array(g.w * g.h); g.base = -500;
        for (let r = 0; r < g.h; r++) for (let c = 0; c < g.w; c++) { const x = (g.west + c * g.dLon - 20) / M1, v = x > 170 ? -40 : x < -200 && x > -300 ? -7 : x < -80 ? -5 : x < 80 ? -5 + 7 * (x + 80) / 160 : 2; dm[r * g.w + c] = Math.round((Math.max(o.floor, v) + 500) * 10); } g.dm = Buffer.from(dm.buffer).toString('base64'); return g; } };
    const r = await Make.create({ tiles: tilesOf({ water: [{ kind: 'ocean', type: 3, props: {}, lines: [sq(0, 20.0074, 1250)] }] }), heights: low, ground: kinds(function () { return 'o'; }) }).make(C.readyMade([0, 20], 70), null, function () { }), a = read(r.land), g = a.grid, at = function (x) { return g.raw[g.index(x, 2)]; };
    near(at(-100), -5, 0.11, 'the polder'); near(at(-250), -7, 0.11, 'the hollow'); near(at(100), 2, 0.11); assert.equal(at(185), 0, 'the shore'); assert.equal(at(300), 0, 'the sea'); assert.equal(a.size.steep, 0);
});
test('a peak far above the lowest point is cut, not turned into a hole', async function () {
    const D = require('../tools/osm-course/dem.js'), box = { south: 0, north: 0.01, west: 0, east: 0.03 }, png = [tile(100), tile(4000)], g = await D.gridFromTiles(box, 100, async function (z, x) { return png[x % 2]; }), v = D.sampler(g); let lo = 1e9; for (let i = 0; i < 100; i++) lo = Math.min(lo, v(0.005, i * 3 / 1e4)); assert(lo > 99, String(lo));
});

// ---- the keeping and the asking ----
const wait = function (ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); };
const until = async function (L, ring) { for (let i = 0; i < 400; i++) { const a = L.ask(ring); if (a.land) return a.land; await wait(5); } throw new Error('never'); };
test('asked, told how far it is, handed out, and never fetched twice', async function () {
    let fetched = 0, going = 0, most = 0, gate = null; const work = { make: async function (ring, kept, step) { going++; most = Math.max(most, going); try { if (kept) return { land: Buffer.from('from ' + kept), kept: null }; fetched++; step('map'); await (gate || wait(20)); return { land: Buffer.from('new'), kept: Buffer.from('kept'), box: { south: -1, north: 1, west: 19, east: 21 } }; } finally { going--; } } };
    const L = Lands.create({ work: work }), ring = C.readyMade([0, 20], 70); let open; gate = new Promise(function (ok) { open = ok; });
    assert.deepEqual(L.ask(ring), { done: [], waiting: false }); await wait(10); assert.deepEqual(L.ask(ring).done, ['map']); open(); assert.equal(String(await until(L, ring)), 'new'); assert.equal(fetched, 1); gate = null;
    assert.equal(String(await until(L, C.moved(ring, 0.001, 0))), 'from kept', 'near by: from what is kept'); assert.equal(fetched, 1);
    const far = [1, 2, 3, 4].map(function (i) { return C.readyMade([10 * i, 0], 70); }); assert(L.ask(far[0]) && L.ask(far[1]) && L.ask(far[2]).waiting, 'the third waits'); await Promise.all(far.map(function (r) { return until(L, r); })); assert.equal(most, 2, 'two at a time');
});
test('a failure is told, and tried again when it is asked again; a store that is away stops nothing', async function () {
    const warn = console.warn; console.warn = function () { }; let fail = true;
    try {
        const L = Lands.create({ store: { find: async function () { throw new Error('no database'); }, put: async function () { throw new Error('no database'); } }, work: { make: async function () { if (fail) throw new Error('away'); return { land: Buffer.from('x'), kept: Buffer.from('y'), box: {} }; } } }), ring = C.readyMade([0, 20], 70);
        L.ask(ring); await wait(20); assert.throws(function () { L.ask(ring); }, /away/); fail = false; assert.equal(String(await until(L, ring)), 'x');
        // a kept piece that cannot be read is fetched again
        const M2 = Lands.create({ store: { find: async function () { return Buffer.from('spoiled'); }, put: async function () { } }, work: { make: async function (r, kept) { if (kept) throw new Error('not gzip'); return { land: Buffer.from('z'), kept: null }; } } }); assert.equal(String(await until(M2, ring)), 'z');
    } finally { console.warn = warn; }
});
test('the store in memory finds what is large enough, and keeps the last ones', async function () {
    const s = Store.inMemory(2), box = function (a, b) { return { south: a, north: b, west: a, east: b }; }; await s.put(box(0, 10), 'A'); await s.put(box(20, 30), 'B');
    assert.equal(await s.find(box(1, 9)), 'A'); assert.equal(await s.find(box(1, 11)), null); await s.put(box(40, 50), 'C'); assert.equal(await s.find(box(1, 9)), 'A', 'asked for last'); assert.equal(await s.find(box(21, 22)), null);
});
test('the server answers with the right codes', async function () {
    let state = { done: ['map'], waiting: false }; const warn = console.warn; console.warn = function () { };
    const app = require('express')(); require('../world-server').mount(app, { tiles: {}, ground: Ground.create({ open: async function () { return null; } }), places: {}, land: { ask: function (ring, may) { may(); if (state instanceof Error) throw state; return state; } } });
    const s = http.createServer(app); await new Promise(function (ok) { s.listen(0, '127.0.0.1', ok); }); const at = 'http://127.0.0.1:' + s.address().port, get = function (ring) { return fetch(at + '/api/world/land?ring=' + ring.map(function (p) { return p.join(','); }).join(';')); }, ring = C.readyMade([0, 20], 70);
    try {
        let r = await get(ring); assert.equal(r.status, 202); assert.deepEqual((await r.json()).done, ['map']); state = { land: zlib.gzipSync('{"a":1}') }; r = await get(ring); assert.equal(r.status, 200); assert.deepEqual(await r.json(), { a: 1 });
        assert.equal((await get(C.readyMade([0, 20], 400))).status, 400); assert.equal((await get([[0, 0], [1, 1]])).status, 400); assert.equal((await get([[0, 0], [0, 1e-5], [1e-5, 0]])).status, 400); assert.equal((await get([[0, 0], [0, 0.1], [0.0005, 0]])).status, 400, 'a strip of eleven kilometres');
        // far too large: said before any room is made for it (a square of 40 degrees would be 200 000 million cells)
        for (const what of ['land', 'ground']) assert.equal((await fetch(at + '/api/world/' + what + '?ring=0,0;0,40;40,40;40,0')).status, 400, what);
        state = new Error('away'); assert.equal((await get(ring)).status, 502); let last = 0; for (let i = 0; i < 22; i++) last = (await get(ring)).status; assert.equal(last, 429);
        for (const n of ['land-core', 'draw']) assert.equal((await fetch(at + '/lib/' + n + '.js')).status, 200); assert.equal((await fetch(at + '/lib/plan.js')).status, 404);
    } finally { console.warn = warn; s.close(); }
});
test('the process of its own starts, and says what is wrong', async function () {
    await assert.rejects(require('../world-server/land-worker.js').make([[0, 0], [0, 0.01], [0.01, 0.01]], Buffer.from('no gzip'), function () { }), /header|gzip|Error/i);
});
(async function () { let bad = 0; for (const j of jobs) { try { await j[1](); console.log('  ok   ' + j[0]); } catch (e) { bad++; console.log('  FAIL ' + j[0] + ': ' + (e.stack || e).toString().split('\n').slice(0, 4).join(' ')); } } console.log(bad ? bad + ' failed' : 'all ' + jobs.length + ' passed'); process.exit(bad ? 1 : 0); })();
