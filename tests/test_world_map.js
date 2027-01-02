// The sums of the world map (world-map-core.js) and the server's part of it (world-server/), without network: what comes from outside is made here.
const assert = require('assert'), zlib = require('zlib'), http = require('http'), C = require('../world-map-core.js');
const near = function (a, b, d, m) { assert(Math.abs(a - b) <= d, (m || '') + ' ' + a + ' is not near ' + b); };
const jobs = []; const test = function (name, f) { jobs.push([name, f]); };

test('hectares are right at the equator, in Norrmjole and over the date line', function () {
    [[0, 10], [63.66, 20.13], [-16.8, 179.999], [70, -180]].forEach(function (at) { const r = C.readyMade(at, 70); near(C.hectares(r), 70, 0.1, at); near(C.middle(r)[0], at[0], 1e-4); near(C.wrap(C.middle(r)[1] - at[1]), 0, 1e-4); assert(!C.crosses(r)); r.forEach(function (p) { assert(Math.abs(p[1]) <= 180); }); });
    near(C.hectares([[63, 20], [63, 20.02], [63.01, 20.02], [63.01, 20]]), 111320 * 0.01 * 111320 * 0.02 * Math.cos(63.005 * Math.PI / 180) / 1e4, 0.5);
});
test('a line drawn by hand becomes a boundary of a few corners of the same size', function () {
    const line = []; for (let i = 0; i < 200; i++) { const a = i / 200 * 2 * Math.PI, r = 450 * (1 + 0.04 * Math.sin(9 * a)); line.push([63.66 + r * Math.sin(a) / 111320, 20.13 + r * Math.cos(a) / (111320 * Math.cos(63.66 * Math.PI / 180))]); }
    const r = C.tidy(line); assert(r.length >= 5 && r.length <= C.MAX_CORNERS, r.length + ' corners'); near(C.hectares(r) / C.hectares(line), 1, 0.08); assert(!C.crosses(r));
});
test('a boundary that crosses itself is told', function () { assert(C.crosses([[0, 0], [0.01, 0.01], [0.01, 0], [0, 0.01]])); assert(!C.crosses([[0, 0], [0, 0.01], [0.01, 0.01], [0.01, 0]])); });
test('the verdict helps: too small, tight, room, large, too large, narrow, poor land', function () {
    const at = [63.66, 20.13], g = function (ha, share) { return { usable: ha * share }; }, level = function (ha, share) { const r = C.readyMade(at, ha); return C.verdict(r, share ? g(ha, share) : null); };
    assert.equal(level(30, 0.95).level, 'no'); assert.equal(level(30, 0.95).to, 70); assert.equal(level(42, 0.95).level, 'short'); assert.equal(level(70, 0.95).level, 'yes'); assert.equal(level(70).level, 'yes');
    assert.equal(level(60, 0.5).level, 'no'); assert.equal(level(60, 0.5).to, 110, 'half of the land is water: more of it is needed'); assert.equal(level(100, 0.2).level, 'poor');
    assert.equal(level(150, 0.95).level, 'big'); assert.equal(level(150, 0.5).level, 'yes', 'large, but half of it is no good'); assert.equal(level(260, 0.95).level, 'most');
    const strip = [[63.66, 20.1], [63.66, 20.2], [63.6612, 20.2], [63.6612, 20.1]]; assert.equal(C.verdict(strip, g(C.hectares(strip), 1)).level, 'thin');
    // what the page offers is enough: after it the verdict is yes
    [[30, 0.95], [60, 0.5], [42, 0.95], [150, 0.95], [260, 0.95]].forEach(function (q) { const v = level(q[0], q[1]), r = C.resize(C.readyMade(at, q[0]), Math.sqrt(v.to / q[0])); assert.equal(C.verdict(r, g(C.hectares(r), q[1])).level, 'yes', q + ' -> ' + v.to); });
});
test('the area is written as the planner reads it', function () { const a = JSON.parse(C.asText({ name: 'Here', ring: C.readyMade([63.66, 20.13], 70) })); assert.equal(a.name, 'Here'); assert(a.ring.length === 8 && a.ring[0].length === 2 && a.ring[0][0] > 63); });

// ---- the search ----
const P = require('../world-server/places.js');
function zipOf(name, text) {   // a zip with one file
    const body = zlib.deflateRawSync(Buffer.from(text)), n = Buffer.from(name), head = Buffer.alloc(30), dir = Buffer.alloc(46), end = Buffer.alloc(22);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(n.length, 26); dir.writeUInt32LE(0x02014b50, 0); dir.writeUInt32LE(body.length, 20); dir.writeUInt16LE(n.length, 28);
    end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 10); end.writeUInt32LE(30 + n.length + body.length, 16);
    return Buffer.concat([head, n, body, dir, n, end]);
}
const answer = function (status, body, headers) { return { ok: status < 300, status: status, headers: new Headers(headers || {}), body: null, arrayBuffer: async function () { return body.buffer.slice(body.byteOffset, body.byteOffset + body.length); } }; };
test('names are found without accents, by other names and in any script', async function () {
    const s = P.create({ fetch: async function () { return answer(404); } }), first = function (q, near, cc) { return s.search(q, near, cc).places[0] || {}; };
    [['umea', 'Umeå'], ['UMEÅ', 'Umeå'], ['Mallorca', 'Mallorca'], ['Tokyo', 'Tokyo'], ['Sverige', 'Sweden'], ['Köpenhamn', 'Copenhagen'], ['Lofoten', 'Lofoten'], ['St Andrews', 'Saint Andrews', [56.3, -2.8]], ['sankt andrews', 'Saint Andrews', [56.3, -2.8]]].forEach(function (q) { assert.equal(first(q[0], q[2]).name, q[1], q[0]); });
    assert(/Tokyo/.test(first('東京').name)); assert.equal(first('Köpenhamn').also, 'Köpenhamn'); assert.equal(s.search('', null).places.length, 0); assert.equal(s.search('zzqqx', null).places.length, 0);
    assert.equal(s.countryAt([63.8, 20.2]), 'SE'); assert(s.search('san', null).places.length === 8);
});
test('the small places of a country come when it is looked at', async function () {
    let asked = 0; const row = ['1', 'Norrmjöle', 'Norrmjole', '', '63.66', '20.13', 'P', 'PPL', 'SE', '', '23', '', '', '', '0', '', '', '', ''].join('\t');
    const s = P.create({ fetch: async function (u) { asked++; assert(/SE\.zip$/.test(u)); return answer(200, zipOf('SE.txt', row + '\n' + row.replace('Norrmjöle', 'Sörmjöle')), { 'content-length': '900' }); } });
    const a = s.search('norrmjöle', [63.8, 20.2], 'SE'); assert(a.more && !a.places.length); await s.country('SE').ready;
    const b = s.search('norrmjole', [63.8, 20.2], 'SE'); assert(!b.more); assert.equal(b.places[0].name, 'Norrmjöle'); assert(/sterbotten/.test(b.places[0].region)); assert.equal(asked, 1);
});
test('a country written after the name', async function () {
    const row = ['1', 'Henningsvær', 'Henningsvaer', '', '68.15', '14.2', 'P', 'PPL', 'NO', '', '18', '', '', '', '444', '', '', '', ''].join('\t'), s = P.create({ fetch: async function (u) { return /NO\.zip$/.test(u) ? answer(200, zipOf('NO.txt', row), { 'content-length': '900' }) : answer(404); } }), w = console.warn; console.warn = function () { };
    assert(s.search('Henningsvær, Norge', null, 'SE').more); await s.country('NO').ready;
    ['Henningsvær, Norge', 'henningsvaer norway', 'Henningsvær, No'].forEach(function (q) { const r = s.search(q, null, 'SE').places[0]; assert(q === 'Henningsvær, No' || (r && r.lat === 68.15), q); });
    assert.equal(s.search('Paris, USA', null, 'SE').places[0].cc, 'US'); assert.equal(s.search('Paris, Frankrike', null, 'SE').places[0].cc, 'FR'); assert.equal(s.search('New York', null, 'SE').places[0].cc, 'US'); assert.equal(s.search('Umeå, Västerbotten', null, 'SE').places[0].name, 'Umeå'); assert(/New Zealand/.test(s.search('New Zealand', null, 'SE').places[0].name)); console.warn = w;
});
test('a region written after the name, and coordinates', async function () {
    const s = P.create({ fetch: async function () { return answer(404); } }), w = console.warn, one = function (q) { const r = s.search(q, null, 'SE').places[0]; return r ? r.name + '/' + r.region + '/' + r.cc : ''; }; console.warn = function () { };
    one('Augusta, Georgia'); one('Umeå'); await Promise.all(['GE', 'US', 'SE'].map(function (c) { return s.country(c).ready; }));
    ['Augusta, Georgia', 'Augusta, GA', 'Augusta GA', 'Augusta Georgia', 'Augusta, Georgia, USA'].forEach(function (q) { assert.equal(one(q), 'Augusta/Georgia/US', q); }); assert(/^New York/.test(one('New York'))); assert(/^Umeå/.test(one('Umeå Västerbotten')));
    [['56.28, -3.74', 56.28, -3.74], ['56.28 -3.74', 56.28, -3.74], ['56.28 N, 3.74 W', 56.28, -3.74], ['56°16\'48"N 3°44\'24"W', 56.28, -3.74], ['33.5S 18.4E', -33.5, 18.4]].forEach(function (t) { const r = s.search(t[0], null, 'SE').places; assert.equal(r.length, 1, t[0]); assert.deepEqual([r[0].lat, r[0].lon, r[0].kind], [t[1], t[2], 'spot']); });
    ['91, 2', '12', 'Route 66', 'Hole 18 7 x'].forEach(function (q) { assert.equal(P.spot(q), null, q); }); console.warn = w;
});
test('five who search in five countries do not throw out each other\'s lists', async function () {
    let asked = 0; const s = P.create({ fetch: async function (u) { asked++; const cc = u.slice(-6, -4); return answer(200, zipOf(cc + '.txt', ['1', 'Lillby', '', '', '1', '1', 'P', 'PPL', cc, '', '', '', '', '', '0', '', '', '', ''].join('\t')), { 'content-length': '900' }); } }), five = ['SE', 'NO', 'JP', 'GR', 'GB'];
    five.forEach(function (c) { s.search('Lillby', null, c); }); await Promise.all(five.map(function (c) { return s.country(c).ready; })); five.forEach(function (c) { const r = s.search('Lillby', null, c); assert(!r.more && r.places.some(function (p) { return p.cc === c; }), c); }); assert.equal(asked, 5);
});
test('a country that cannot be fetched does not leave the search waiting', async function () { const s = P.create({ fetch: async function () { return answer(503); } }), w = console.warn; console.warn = function () { }; s.search('norrmjöle', null, 'SE'); await s.country('SE').ready; console.warn = w; assert.equal(s.search('norrmjöle', null, 'SE').more, false); });

// ---- the ground ----
const Ground = require('../world-server/ground.js');
// an image over the whole earth whose value is given by a function of latitude and longitude
const picture = function (cell, value) { return { getOrigin: function () { return [-180, 90]; }, getResolution: function () { return [cell, -cell]; }, getWidth: function () { return 360 / cell; }, getHeight: function () { return 180 / cell; }, readRasters: async function (o) { const w = o.window, out = []; for (let y = w[1]; y < w[3]; y++) for (let x = w[0]; x < w[2]; x++) out.push(value(90 - (y + 0.5) * cell, (x + 0.5) * cell - 180)); return [out]; } }; };
const ringAt = function (la, lo) { return C.readyMade([la, lo], 70); };
test('the ground: shares, water, slopes, houses, and heights that are missing', async function () {
    const land = function (kind, height, things) { return Ground.create({ things: things, open: async function (u) { return /worldcover/.test(u) ? picture(0.0001, kind) : height(u); } }); }, flat = function () { return picture(0.0003, function () { return 12; }); };
    const half = await land(function (la) { return la > 45 ? 80 : 30; }, flat).look(ringAt(45, 7)); near(half.share.water, 50, 1); near(half.usable, 35, 1); assert.equal(half.low, 12); assert.equal(half.quality, 'good'); assert.equal(half.houses, null);
    const steep = await land(function () { return 10; }, function () { return picture(0.0003, function (la) { return (la - 45) * 111320 * 0.3; }); }).look(ringAt(45, 7)); assert(steep.usable < 8, 'a slope of 30 %: ' + steep.usable); assert.equal(steep.quality, 'rough');
    const coarse = await land(function () { return 30; }, function (u) { return /30m/.test(u) ? null : picture(0.0008, function () { return 1700; }); }).look(ringAt(40.5, 44.6)); assert.equal(coarse.heights, 90); assert.equal(coarse.high, 1700); assert.equal(coarse.quality, 'rough');
    const sea = await Ground.create({ open: async function () { return null; } }).look(ringAt(30, -40)); assert.equal(sea.usable, 0); assert.equal(sea.share.water, 100); assert.equal(sea.quality, 'none');
    const line = await land(function () { return 30; }, flat).look(ringAt(-16.8, 179.9999)); near(line.ha, 70, 0.2); near(line.usable, 70, 1);
    const house = { kind: 'building', lines: [[[45, 7], [45, 7.0002], [45.0001, 7.0002], [45, 7]]] }, out = { kind: 'building', lines: [[[45.1, 7], [45.1, 7.0002], [45.1001, 7]]] };
    const homes = await land(function () { return 10; }, flat, async function () { return { buildings: [house, house, out], roads: [{ kind: 'major_road', lines: [[[45, 6.9], [45, 7.1]]] }, { kind: 'path', lines: [[[45.002, 6.9], [45.002, 7.1]]] }] }; }).look(ringAt(45, 7)); assert.equal(homes.houses, 1); assert(homes.usable > 63 && homes.usable < 67, homes.usable);
    await assert.rejects(land(function () { return 30; }, flat).look([[10, 10], [10, 12], [12, 12]]), /too large/);
});
test('the files asked for are those of the place', function () {
    assert(/N63E018_Map\.tif$/.test(Ground.coverUrl(63.66, 20.13))); assert(/S18W180_Map\.tif$/.test(Ground.coverUrl(-16.8, -179.99))); assert(/COG_10_N63_00_E020_00_DEM\.tif$/.test(Ground.heightUrl(63.66, 20.13, 30))); assert(/dem-90m.*COG_30_S01_00_W001_00/.test(Ground.heightUrl(-0.5, -0.5, 90)));
});

// ---- the answers of the server ----
test('the server answers with the right codes', async function () {
    const app = require('express')(), w = console.warn; let fail = false;
    require('../world-server').mount(app, { tiles: { tile: async function (z) { if (fail) throw new Error('away'); return z === 3 ? null : zlib.gzipSync('x'); } }, ground: { look: async function (r) { return { corners: r.length }; } }, places: { search: async function (q, near, cc) { return { q: q, near: near, cc: cc }; } } });
    const s = http.createServer(app); await new Promise(function (ok) { s.listen(0, '127.0.0.1', ok); }); const at = 'http://127.0.0.1:' + s.address().port, get = function (u) { return fetch(at + u); };
    try {
        let r = await get('/api/world/tiles/4/8/4'); assert.equal(r.status, 200); assert.equal(await r.text(), 'x'); assert(/max-age=\d{5}/.test(r.headers.get('cache-control')));
        assert.equal((await get('/api/world/tiles/3/1/1')).status, 204);
        for (const u of ['16/1/1', '2/4/0', '2/0/4', 'a/1/1', '2/-1/0']) assert.equal((await get('/api/world/tiles/' + u)).status, 400, u);
        fail = true; console.warn = function () { }; r = await get('/api/world/tiles/5/1/1'); console.warn = w; assert.equal(r.status, 502); assert(!r.headers.get('cache-control'), 'a failure is not kept');
        assert.deepEqual(await (await get('/api/world/places?q=a&near=63.8,20.2&cc=SE')).json(), { q: 'a', near: [63.8, 20.2], cc: 'SE' }); assert.deepEqual(await (await get('/api/world/places?q=a&near=x&cc=../x')).json(), { q: 'a', near: null, cc: null });
        assert.equal((await (await get('/api/world/ground?ring=1,1;1,2;2,2')).json()).corners, 3); for (const q of ['', '1,1;2,2', '1,1;x,2;3,3', '95,0;1,1;2,2']) assert.equal((await get('/api/world/ground?ring=' + q)).status, 400, q);
        assert.equal((await get('/lib/maplibre-gl.js')).status, 200); assert.equal((await get('/lib/maplibre-gl.css')).status, 200); assert.equal((await get('/lib/package.json')).status, 404);
        let last = 0; for (let i = 0; i < 70; i++) last = (await get('/api/world/ground?ring=1,1;1,2;2,2')).status; assert.equal(last, 429);
    } finally { console.warn = w; s.close(); }
});
test('the newest map file is found, and changed for a newer one', async function () {
    let day = Date.UTC(2026, 11, 31), asked = []; const T = require('../world-server/tiles.js').create({ now: function () { return day; }, fetch: async function (u) { asked.push(u); return { status: /20261229|20270105/.test(u) ? 206 : 404, headers: new Headers() }; } });
    await T.open(); assert(/20261229/.test(asked.pop())); assert.equal(asked.length, 2); await T.open(); assert.equal(asked.length, 2, 'kept'); day += 6 * 864e5; await T.open(); assert(/20270105/.test(asked.pop()));
});
(async function () { let bad = 0; for (const j of jobs) { try { await j[1](); console.log('  ok   ' + j[0]); } catch (e) { bad++; console.log('  FAIL ' + j[0] + ': ' + (e.stack || e).toString().split('\n').slice(0, 3).join(' ')); } } console.log(bad ? bad + ' failed' : 'all ' + jobs.length + ' passed'); process.exit(bad ? 1 : 0); })();
