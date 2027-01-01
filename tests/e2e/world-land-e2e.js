// The land kept in the database (world-server/land-store.js): put, found by a boundary inside it, the newest first, old ones and the ones not asked for
// longest taken away. Needs a Postgres on localhost: E2E_DATABASE_URL.   node tests/e2e/world-land-e2e.js
const URL_DB = process.env.E2E_DATABASE_URL, { Pool } = require('pg'), Store = require('../../world-server/land-store.js');
if (!URL_DB) { console.log('SKIP  world land e2e: set E2E_DATABASE_URL to a Postgres on localhost'); process.exit(0); }
if (!/^postgres(ql)?:\/\/[^/]*@?(localhost|127\.0\.0\.1)(:\d+)?\//.test(URL_DB)) { console.error('Refusing to run: E2E_DATABASE_URL must point at localhost'); process.exit(2); }
let bad = 0; const check = function (n, ok, d) { console.log((ok ? 'PASS  ' : 'FAIL  ') + n + (ok ? '' : '  ' + JSON.stringify(d))); if (!ok) bad++; };
(async function () {
    // a schema of its own, so the table of a server on the same database is not touched
    const own = 'world_land_e2e', first = new Pool({ connectionString: URL_DB }); await first.query('DROP SCHEMA IF EXISTS ' + own + ' CASCADE'); await first.query('CREATE SCHEMA ' + own);
    const pool = new Pool({ connectionString: URL_DB, options: '-c search_path=' + own }), s = Store.inDatabase(pool), box = function (a, b) { return { south: a, north: b, west: a, east: b }; }, text = function (b) { return b && b.toString(); }, count = async function () { return +(await pool.query('SELECT count(*) FROM world_lands')).rows[0].count; };
    try {
        await pool.query(Store.TABLE); await pool.query(Store.TABLE); check('nothing there: nothing found', await s.find(box(1, 2)) === null);
        const data = Buffer.from([0, 1, 255, 128, 10]); await s.put(box(0, 10), data); const back = await s.find(box(1, 9)); check('comes back byte for byte', Buffer.isBuffer(back) && back.equals(data), back);
        check('not for a boundary that reaches outside', await s.find(box(1, 10.01)) === null && await s.find(box(-0.01, 5)) === null);
        await pool.query("UPDATE world_lands SET made_at = now() - interval '2 days'"); await s.put(box(0, 11), Buffer.from('newer')); check('the newest of two', text(await s.find(box(1, 9))) === 'newer');
        await pool.query("UPDATE world_lands SET made_at = now() - interval '366 days'"); check('a year old: fetched again', await s.find(box(1, 9)) === null); await s.put(box(50, 60), Buffer.from('x')); check('and the old ones are gone', await count() === 1, await count());
        await s.put(box(20, 30), Buffer.from('B')); await pool.query("UPDATE world_lands SET bytes = 250000000, used_at = now() - interval '1 hour'"); check('found: used now', text(await s.find(box(51, 52))) === 'x');
        await s.put(box(40, 45), Buffer.from('C')); check('full: the one not asked for longest goes', await s.find(box(21, 22)) === null && text(await s.find(box(51, 52))) === 'x' && text(await s.find(box(41, 42))) === 'C', await count());
        await pool.query('UPDATE world_lands SET format = 0'); check('kept in an older form: not read', await s.find(box(41, 42)) === null);
        // the courses drawn on the map and built (courses.js)
        const Courses = require('../../world-server/courses.js'), cs = Courses.inDatabase(pool), id = function (n) { return 'w-' + String(n).repeat(24); }, entry = { id: id(1), plates: [{ plate: 1, holes: [1] }] };
        await pool.query(Courses.TABLE); await pool.query(Courses.TABLE); check('a course nobody built: nothing', await cs.find(id(1)) === null);
        await cs.put(id(1), { entry: entry, course: data }); const c = await cs.find(id(1)), light = await cs.find(id(1), true); check('a course comes back byte for byte, with its entry', c && c.course.equals(data) && require('util').isDeepStrictEqual(c.entry, entry), c); check('and only the entry when that is all that is asked', light && !light.course && light.entry.id === id(1), light);
        await cs.put(id(1), { entry: entry, course: Buffer.from('again') }); check('built again: in its place', text((await cs.find(id(1))).course) === 'again');
        await pool.query("UPDATE world_courses SET bytes = 600000000, used_at = now() - interval '2 hours'"); await cs.put(id(2), { entry: entry, course: Buffer.from('2') }); await pool.query("UPDATE world_courses SET bytes = 600000000, used_at = now() - interval '1 hour' WHERE id = $1", [id(2)]); await cs.put(id(3), { entry: entry, course: Buffer.from('3') });
        check('full: the one not read for longest goes', await cs.find(id(1)) === null && !!await cs.find(id(2)) && !!await cs.find(id(3)));
    } finally { await pool.end(); await first.query('DROP SCHEMA ' + own + ' CASCADE'); await first.end(); }
    console.log(bad ? bad + ' failed' : 'All checks passed'); process.exit(bad ? 1 : 0);
})().catch(function (e) { console.error(e.message); process.exit(1); });
