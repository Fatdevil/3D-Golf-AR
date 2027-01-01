// A course drawn on the map, built on the server (world-server/course-plan.js, courses.js, land-make.js plates; map-data.js join), without network.
// Run: node tests/test_world_courses.js
'use strict';
const assert = require('assert'), fs = require('fs'), path = require('path'), zlib = require('zlib'), http = require('http');
const Plan = require('../world-server/course-plan.js'), Courses = require('../world-server/courses.js'), M = require('../world-server/map-data.js'), Make = require('../world-server/land-make.js'), dem = require('../tools/osm-course/dem.js'), Route = require('../tools/course-land/route-core.js');
const DIR = path.join(__dirname, '..', 'data', 'lands'), gz = f => zlib.gunzipSync(fs.readFileSync(path.join(DIR, f))).toString('utf8');
let n = 0; const ok = async function (name, fn) { await fn(); n++; console.log('  ok   ' + name); };
const warn = console.warn; console.warn = function () { };
const MINE = JSON.parse(fs.readFileSync(path.join(DIR, 'norrmjole.min.json'), 'utf8')), RING = JSON.parse(fs.readFileSync(path.join(DIR, 'norrmjole.json'), 'utf8')).ring;
const body = function (o) { return Object.assign({ name: 'Min bana', ring: RING, plan: { style: 'natur', club: MINE.club, holes: MINE.holes.map(h => ({ par: h.par, pts: h.pts })), ponds: [] } }, o); };
const refused = function (b) { assert.throws(function () { Plan.read(b); }, function (e) { return e.status === 400; }); };
const wait = ms => new Promise(r => setTimeout(r, ms));

(async function () {
    await ok('the same drawing has the same name, a changed one another', function () {
        const a = Plan.read(body()); assert(Plan.ID.test(a.id)); assert.equal(a.id, Plan.read(JSON.parse(JSON.stringify(body()))).id); assert(/^[a-z0-9_-]{1,60}$/.test(a.id));   // (collection-build.js osmId, arcade-osm-import.js NAME_OK)
        const b = body(); b.plan.holes[3].pts[0] += 5; assert.notEqual(a.id, Plan.read(b).id); assert.notEqual(a.id, Plan.read(body({ name: 'En annan' })).id);
    });
    await ok('what is no course is refused', function () {
        refused(null); refused({}); refused(body({ ring: RING.slice(0, 2) })); refused(body({ ring: [[1, 2], ['x', 3], [4, 5]] })); refused(body({ plan: { club: { x: 0, y: 0 }, holes: [] } }));
        const change = function (fn) { const b = JSON.parse(JSON.stringify(body())); fn(b.plan); refused(b); };
        change(p => { p.holes.pop(); }); change(p => { p.holes[0].par = 6; }); change(p => { p.holes[0].pts[1] = 'a'; }); change(p => { p.holes[0].pts = p.holes[0].pts.slice(0, 4); }); change(p => { p.holes[2].pts[0] = 1e9; }); change(p => { p.holes[2] = null; });
        change(p => { p.holes[3].pts = [0, 0, 1, 1]; }); change(p => { p.club = null; }); change(p => { p.ponds = [{ ring: [{ x: 1, y: 1 }] }]; }); change(p => { p.ponds = new Array(19).fill({ ring: new Array(8).fill({ x: 1, y: 1 }) }); });
    });
    await ok('a lake cut by the edges of the map\'s tiles is one lake again, with its island', function () {
        // a ring [lat, lon] from metres; the second way round is a hole
        const d = 1 / 111320, sq = (x0, y0, x1, y1, turn) => { const r = [[y0 * d, x0 * d], [y1 * d, x0 * d], [y1 * d, x1 * d], [y0 * d, x1 * d], [y0 * d, x0 * d]]; return turn ? r.reverse() : r; };
        const lake = (tile, lines) => ({ tile: tile, kind: 'lake', type: 3, props: {}, lines: lines }), key = f => f.kind;
        const got = M.join([lake('1/1', [sq(0, 0, 105, 100)]), lake('2/1', [sq(95, 0, 200, 100), sq(140, 40, 160, 60, true)]), lake('5/5', [sq(900, 0, 950, 50)])], key);
        assert.equal(got.length, 2); const big = got.find(f => f.lines.length === 2); assert(big, 'the island is left'); const lon = big.lines[0].map(p => p[1] / d); assert(Math.min(...lon) < 1 && Math.max(...lon) > 199);
        const two = M.join([lake('1/1', [sq(0, 0, 50, 50)]), lake('1/1', [sq(40, 0, 90, 50)]), Object.assign(lake('2/1', [sq(45, 0, 99, 50)]), { kind: 'river' })], key); assert.equal(two.length, 3, 'two in the same tile, or of two kinds, are two');
        assert.equal(M.toElements({ water: [lake('1/1', [sq(0, 0, 105, 100)]), lake('2/1', [sq(95, 0, 200, 100)])] }, {}).elements.filter(e => e.type === 'way').length, 1);
    });
    const grid = k => dem.readGrid(path.join(DIR, 'norrmjole' + k + '.dem.gz')), pack = function () {
        const g = ['', '.mid', '.far'].map(grid);
        return zlib.gzipSync(JSON.stringify({ box: {}, made: '2026-12-31', map: JSON.parse(gz('norrmjole.wide.osm.gz')), near: g[0], mid: g[1], far: g[2], kinds: null }));
    };
    const maker = Make.create({ tiles: {}, heights: {}, ground: {} }), ring = Make.frame(RING).ring;
    let made = null;
    await ok('a drawing on a fetched land becomes 18 plates with everything where it was drawn', async function () {
        const c = Plan.read(body()), r = await maker.plates(ring, pack(), Object.assign({ id: c.id, name: c.name }, c.plan), function () { }), o = JSON.parse(zlib.gunzipSync(r.course)); made = { c: c, r: r };
        assert.equal(r.kept, null); assert.equal(o.format, 'osm-course/1'); assert.equal(o.id, c.id); assert.equal(o.name, 'Min bana'); assert(o.planned); assert.match(o.attribution, /OpenStreetMap.*WorldCover/);
        assert.equal(o.plates.length, 18); assert(o.plates.every((p, i) => !p.error && p.holes.length === 1 && p.holes[0].par === MINE.holes[i].par && p.trees.length > 50 && p.relief && p.surround));
        assert.deepEqual([r.entry.id, r.entry.holes, r.entry.par, r.entry.plates.length], [c.id, 18, 69, 18]);
        const old = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'osm-courses', 'norrmjole-min.json'), 'utf8')); const off = o.plates.map((p, i) => Math.abs(p.holes[0].length - old.plates[i].holes[0].length)); assert(off.filter(d => !d).length >= 17 && Math.max(...off) < 8, 'the same holes as the tool makes from files: ' + off);   // (a back tee by a pond is moved on: the two read the water a little differently)
    });
    await ok('land below the sea\'s level is lifted over it, and only such land', function () {
        const Plates = require('../tools/course-land/plates.js'), land = function (h, wet) { return { raw: Float32Array.from(h), inside: h.map(() => 1), water: wet || h.map(() => 0) }; };
        assert.equal(Plates.lift(land([3, 0, 8])), 0); assert.equal(Plates.lift(land([3, -0.6, 8])), 0); assert.equal(Plates.lift(land([-4.2, 1])), 7); assert.equal(Plates.lift(land([-430, -400])), 432); assert.equal(Plates.lift(land([-9, 2], [1, 0])), 0, 'the floor of a lake is not land');
    });
    await ok('a course is built once, kept, and told of; one that fails can be asked for again', async function () {
        const calls = []; let fail = false, kept = null;
        const work = { plates: async function (r, k, p) { calls.push([!!k, p.id, p.name]); await wait(20); if (fail) throw new Error('no heights'); return { entry: { id: p.id, plates: [] }, course: zlib.gzipSync('{"a":1}'), kept: k ? null : Buffer.from('land'), box: {} }; } };
        const C = Courses.create({ work: work, lands: { find: async () => kept, put: async (b, d) => { kept = d; } } }); let asked = 0; const may = () => { asked++; };
        const a = await C.begin(body(), may); assert.equal(a.entry, undefined); await C.begin(body(), may); assert.equal(asked, 1, 'the same one is not begun twice'); await wait(60);
        const b = await C.begin(body(), may); assert.equal(b.entry.id, a.id); assert.equal(asked, 1); assert.equal(zlib.gunzipSync(await C.file(a.id)).toString(), '{"a":1}'); assert.deepEqual(calls, [[false, a.id, 'Min bana']]);
        fail = true; const d = await C.begin(body({ name: 'B' }), may); await wait(90); assert.equal((await C.look(d.id)).error.message, 'no heights'); assert.equal(calls.length, 3, 'a kept land that gives nothing is fetched anew');
        fail = false; assert((await C.begin(body({ name: 'B' }), may)).waiting); await wait(60); assert((await C.look(d.id)).entry); assert.equal(await C.look('w-' + '0'.repeat(24)), null); assert.equal(await C.look('../x'), null); assert.equal(await C.file('x'), null);
    });
    await ok('the server answers with the right codes, and gives the course at the address the builder reads', async function () {
        const app = require('express')(); app.use(require('express').json());
        const work = { plates: async function (r, k, p) { await wait(30); return { entry: made.r.entry, course: made.r.course, kept: null, box: {} }; } };
        require('../world-server').mount(app, { tiles: {}, ground: {}, places: {}, land: {}, courses: Courses.create({ work: work }) });
        const srv = app.listen(0, '127.0.0.1'); await new Promise(r => srv.on('listening', r)); const url = 'http://127.0.0.1:' + srv.address().port, post = b => fetch(url + '/api/world/courses', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
        assert.equal((await post({})).status, 400); assert.equal((await post(body({ ring: [[60, 20], [61, 20], [61, 22]] }))).status, 400, 'too large'); assert.equal((await post(body({ plan: {} }))).status, 400);
        const r = await post(body()), a = await r.json(); assert.equal(r.status, 202); assert.equal((await fetch(url + '/data/osm-courses/' + a.id + '.json')).status, 404); await wait(80);
        const s = await fetch(url + '/api/world/courses/' + a.id); assert.equal(s.status, 200); assert.equal((await s.json()).entry.plates.length, 18); assert.equal((await post(body())).status, 200);
        const f = await fetch(url + '/data/osm-courses/' + a.id + '.json'); assert.equal(f.status, 200); assert.equal((await f.json()).plates.length, 18);
        const same = await new Promise(function (done) { http.get(url + '/data/osm-courses/' + a.id + '.json', { headers: { 'If-None-Match': f.headers.get('etag') } }, done); }); assert.equal(same.statusCode, 304); same.resume();
        assert.equal((await fetch(url + '/api/world/courses/w-' + '0'.repeat(24))).status, 404);
        let last = 0; for (let i = 0; i < 12 && last !== 429; i++) last = (await post(body({ name: 'n' + i }))).status; assert.equal(last, 429, 'not without end');
        for (const p of ['land-core', 'route-core', 'draw']) assert.equal((await fetch(url + '/lib/' + p + '.js')).status, 200); assert.equal((await fetch(url + '/lib/plates.js')).status, 404); srv.close();
    });
    await ok('fewer than 18 holes can be measured and checked while they are drawn', function () {
        const land = require('../tools/course-land/plan.js').load('norrmjole').land;
        [0, 1, 5, 9].forEach(function (k) { const m = Route.measure(land, { club: MINE.club, holes: MINE.holes.slice(0, k) }, 'natur'); assert.equal(m.holes.length, k); assert(m.holes.every(h => h.length > 100)); Route.check(land, { club: MINE.club, holes: m.holes }); });
        // and the rest laid out round them by the planner, the drawn ones untouched
        const first = MINE.holes.slice(0, 2).map(h => ({ par: h.par, pts: h.pts })), r = Route.best(land, 'natur', { starts: 1, steps: 4000, seed: 3, from: { club: MINE.club, holes: first }, locked: [true, true], lockClub: true }), c = r.course || r.near;
        assert.equal(c.holes.length, 18); assert.deepEqual(c.holes.slice(0, 2).map(h => h.pts), first.map(h => h.pts));
    });
    console.warn = warn; console.log('all ' + n + ' passed');
})().catch(function (e) { console.error(e); process.exit(1); });
