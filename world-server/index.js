// The world map's part of the server (world_map.html): the map's tiles, the search for a place, and what the ground in an area is like.
//   GET /api/world/tiles/:z/:x/:y      a piece of the map (vector tile)
//   GET /api/world/places?q=&near=lat,lon&cc=SE
//   GET /api/world/ground?ring=lat,lon;lat,lon;...
// Where each comes from is known only in the files beside this one, so a source can be changed without the page or the game knowing.
'use strict';
const path = require('path'), RateLimit = require('../rate-limit');

function mount(app, o) {
    o = o || {};
    const tiles = o.tiles || require('./tiles').create(), ground = o.ground || require('./ground').create({ things: tiles.things }), places = o.places || require('./places-thread');
    // looking at the ground reads other people's stores: a pause between an address's questions when they come very fast
    const asks = RateLimit.limiter({ windowMs: 60000, max: 60 });
    const point = function (s) { const p = String(s).split(',').map(Number); return p.length === 2 && Math.abs(p[0]) <= 85 && Math.abs(p[1]) <= 180 ? p : null; };
    const fail = function (res, what, e) {
        if (e.status !== 400) console.warn('[world] ' + what + ':', e.message);
        res.status(e.status || 502).json({ error: e.status ? e.message : 'The ' + what + ' cannot be fetched now' });
    };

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
        const ring = String(req.query.ring || '').split(';').map(point);
        if (ring.length < 3 || ring.length > 80 || ring.some(function (p) { return !p; })) return res.status(400).json({ error: 'Give the corners as ring=lat,lon;lat,lon;...' });
        const r = asks.hit(req.ip || 'unknown');
        if (!r.ok) { res.set('Retry-After', String(r.retryAfter)); return res.status(429).json({ error: 'Too many requests, try again in ' + r.retryAfter + ' s' }); }
        try { res.json(await ground.look(ring)); } catch (e) { fail(res, 'ground', e); }
    });
}
module.exports = { mount: mount };
