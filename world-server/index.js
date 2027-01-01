// The world map's part of the server (world_map.html): the map's tiles, the search for a place, and what the ground in an area is like.
//   GET /api/world/tiles/:z/:x/:y      a piece of the map (vector tile)
//   GET /api/world/places?q=&near=lat,lon&cc=SE
//   GET /api/world/ground?ring=lat,lon;lat,lon;...   the first look at an area, a second or two
//   GET /api/world/land?ring=...                     all of it, ready to plan holes on: 202 { done: [...] } while it is fetched, then 200 (land-core.js unpack)
//   POST /api/world/courses { name, ring, plan }     a course drawn on that land, to be built (course-plan.js): 202 { id }, or 200 { id, entry } when it is there already
//   GET /api/world/courses/:id                       202 while it is built, then 200 { id, entry }; the course itself is at /data/osm-courses/<id>.json, as the real ones are
// Where each comes from is known only in the files beside this one, so a source can be changed without the page or the game knowing.
'use strict';
const path = require('path'), RateLimit = require('../rate-limit'), grid = require('./ground').grid, MOST_HA = 210;

function mount(app, o) {
    o = o || {};
    const tiles = o.tiles || require('./tiles').create(), ground = o.ground || require('./ground').create({ things: tiles.things }), places = o.places || require('./places-thread'), lands = o.store || require('./land-store').inMemory(), land = o.land || require('./land').create({ store: lands }), courses = o.courses || require('./courses').create({ lands: lands, store: o.courseStore });
    // looking at the ground reads other people's stores: a pause between an address's questions when they come very fast
    const asks = RateLimit.limiter({ windowMs: 60000, max: 60 }), fetches = RateLimit.limiter({ windowMs: 6e5, max: 20 }), builds = RateLimit.limiter({ windowMs: 6e5, max: 10 });
    const point = function (s) { const p = String(s).split(',').map(Number); return p.length === 2 && Math.abs(p[0]) <= 85 && Math.abs(p[1]) <= 180 ? p : null; };
    const fail = function (res, what, e) {
        if (e.status !== 400) console.warn('[world] ' + what + ':', e.message);
        res.status(e.status || 502).json({ error: e.status ? e.message : 'The ' + what + ' cannot be fetched now' });
    };

    const corners = function (req) { const ring = String(req.query.ring || '').split(';').map(point); return ring.length < 3 || ring.length > 80 || ring.some(function (p) { return !p; }) ? null : ring; };
    const often = function (res, r) { res.set('Retry-After', String(r.retryAfter)); res.status(429).json({ error: 'Too many requests, try again in ' + r.retryAfter + ' s' }); };

    // the planner's own files the page reads the land with
    app.get(/^\/lib\/(land-core|route-core|draw|nature)\.js$/, function (req, res) { res.sendFile(path.join(__dirname, '..', 'tools', 'course-land', path.basename(req.path)), { cacheControl: false, headers: { 'Cache-Control': 'no-cache' } }); });
    // the map library, from its package (no other site is asked for it)
    app.get(/^\/lib\/maplibre-gl\.(js|css)$/, function (req, res) { res.sendFile(path.join(__dirname, '..', 'node_modules', 'maplibre-gl', 'dist', path.basename(req.path)), { maxAge: '365d', immutable: true }); });

    app.get('/api/world/tiles/:z/:x/:y', async function (req, res) {
        const q = [req.params.z, req.params.x, req.params.y], z = +q[0], n = Math.pow(2, z);
        if (!q.every(function (v) { return /^\d{1,5}$/.test(v); }) || z > 15 || +q[1] >= n || +q[2] >= n) return res.status(400).json({ error: 'No such tile' });
        try {
            const t = await tiles.tile(z, +q[1], +q[2]);
            res.set('Cache-Control', 'public, max-age=604800');
            if (!t) return res.status(204).end();
            res.set({ 'Content-Type': 'application/vnd.mapbox-vector-tile', 'Content-Encoding': 'gzip', 'Content-Length': t.length }); res.end(t);
        } catch (e) { fail(res, 'map', e); }
    });

    app.get('/api/world/places', async function (req, res) {
        const q = String(req.query.q || '').slice(0, 60), cc = /^[A-Z]{2}$/.test(req.query.cc) ? req.query.cc : null;
        try { res.json(await places.search(q, req.query.near ? point(req.query.near) : null, cc)); } catch (e) { fail(res, 'places', e); }
    });

    app.get('/api/world/ground', async function (req, res) {
        const ring = corners(req);
        if (!ring) return res.status(400).json({ error: 'Give the corners as ring=lat,lon;lat,lon;...' });
        const r = asks.hit(req.ip || 'unknown');
        if (!r.ok) return often(res, r);
        try { res.json(await ground.look(ring)); } catch (e) { fail(res, 'ground', e); }
    });

    app.get('/api/world/land', function (req, res) {
        const ring = corners(req); if (!ring) return res.status(400).json({ error: 'Give the corners as ring=lat,lon;lat,lon;...' });
        let full = null;
        try {
            const ha = grid(ring).ha; if (ha > MOST_HA || ha < 1) return res.status(400).json({ error: ha < 1 ? 'the area is too small' : 'the area is too large' });
            const a = land.ask(ring, function () { full = fetches.hit(req.ip || 'unknown'); if (!full.ok) throw full; });
            res.set('Cache-Control', 'no-store');
            if (!a.land) return res.status(202).json({ done: a.done, waiting: a.waiting });
            res.set({ 'Content-Type': 'application/json; charset=utf-8', 'Content-Encoding': 'gzip', 'Content-Length': a.land.length }); res.end(a.land);
        } catch (e) { if (full && !full.ok) return often(res, full); fail(res, 'land', e); }
    });

    const tell = function (res, a) {
        if (!a) return res.status(404).json({ error: 'No such course' }); if (a.error) return fail(res, 'course', a.error);
        res.set('Cache-Control', 'no-store').status(a.entry ? 200 : 202).json(a);
    };
    app.post('/api/world/courses', async function (req, res) {
        let full = null;
        try {
            const ring = Array.isArray(req.body && req.body.ring) ? req.body.ring : [], ha = ring.length > 2 && ring.length <= 80 && ring.every(function (p) { return Array.isArray(p) && point(p.join(',')); }) ? grid(ring).ha : 0;
            if (ha < 1 || ha > MOST_HA) return res.status(400).json({ error: 'Give the corners of the land' });
            tell(res, await courses.begin(req.body, function () { full = builds.hit(req.ip || 'unknown'); if (!full.ok) throw full; }));
        } catch (e) { if (full && !full.ok) return often(res, full); fail(res, 'course', e); }
    });
    app.get('/api/world/courses/:id', async function (req, res) { try { tell(res, await courses.look(req.params.id)); } catch (e) { fail(res, 'course', e); } });
    app.get(/^\/data\/osm-courses\/(w-[0-9a-f]{24})\.json$/, async function (req, res) {
        try {
            const c = await courses.file(req.params[0]); if (!c) return res.status(404).json({ error: 'No such course' });
            res.set({ 'Content-Type': 'application/json; charset=utf-8', 'Content-Encoding': 'gzip', 'Content-Length': c.length, 'Cache-Control': 'no-cache', ETag: '"' + req.params[0] + '-' + c.length + '"' });
            if (req.fresh) { res.removeHeader('Content-Length'); return res.status(304).end(); } res.end(c);
        } catch (e) { fail(res, 'course', e); }
    });
}
module.exports = { mount: mount };
