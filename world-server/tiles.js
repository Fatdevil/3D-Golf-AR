// The world map's tiles: read from one big map file (PMTiles, the Protomaps basemap made from OpenStreetMap) a few kB at a time, and kept.
// WORLD_MAP_PMTILES: the address of our own copy of that file. Without it the newest daily build is read, which its makers allow for trying
// things out but ask not to be used by a site with visitors: set it before the game is sold.
'use strict';
const zlib = require('zlib');
const { PMTiles, SharedPromiseCache } = require('pmtiles');
const BUILDS = 'https://build.protomaps.com/', DAY = 864e5, KEEP = 64e6;   // bytes of tiles kept

function source(url, get) {
    return {
        getKey: function () { return url; },
        getBytes: async function (offset, length) {
            for (let t = 0; ; t++) {
                try {
                    const r = await get(url, { headers: { Range: 'bytes=' + offset + '-' + (offset + length - 1) }, signal: AbortSignal.timeout(15000) });
                    if (r.status !== 206) throw Object.assign(new Error('the map file answered ' + r.status), { gone: r.status === 404 });
                    return { data: await r.arrayBuffer(), etag: r.headers.get('etag') || undefined };
                } catch (e) { if (t >= 2 || e.gone) throw e; }
            }
        }
    };
}

function create(o) {
    o = o || {};
    const get = o.fetch || fetch, own = o.url || process.env.WORLD_MAP_PMTILES, now = o.now || Date.now, kept = new Map();
    let map = null, finding = null, since = 0, bytes = 0;
    async function newest() {
        for (let d = 0; d < 10; d++) {
            const url = BUILDS + new Date(now() - d * DAY).toISOString().slice(0, 10).replace(/-/g, '') + '.pmtiles';
            const r = await get(url, { headers: { Range: 'bytes=0-0' }, signal: AbortSignal.timeout(10000) });
            if (r.body && r.body.cancel) r.body.cancel().catch(function () { });
            if (r.status === 206) return url;
        }
        throw new Error('no map file found');
    }
    // the open map; a daily build is changed for a newer one after five days (they are taken away after a week)
    function open() {
        if (map && (own || now() - since < 5 * DAY)) return Promise.resolve(map);
        if (!finding) finding = (own ? Promise.resolve(own) : newest()).then(function (url) { map = new PMTiles(source(url, get), new SharedPromiseCache(200)); since = now(); return map; })
            .finally(function () { finding = null; });
        return map ? finding.catch(function () { return map; }) : finding;
    }
    // the tile as gzip, or null where the map has none
    async function tile(z, x, y) {
        const k = z + '/' + x + '/' + y, have = kept.get(k);
        if (have !== undefined) { kept.delete(k); kept.set(k, have); return have; }
        const m = await open();
        let t;
        try { t = await m.getZxy(z, x, y); } catch (e) { if (e.gone && map === m) map = null; throw e; }
        const out = t && t.data && t.data.byteLength ? zlib.gzipSync(Buffer.from(t.data)) : null;
        kept.set(k, out); bytes += out ? out.length : 0;
        for (const [q, v] of kept) { if (bytes <= KEEP) break; kept.delete(q); bytes -= v ? v.length : 0; }
        return out;
    }
    // what the map has of some layers inside a box of [south, west, north, east] (east may be past 180): { layer: [{ kind, detail, type, props, lines: [[[lat, lon], ...], ...] }] }
    // (type: 1 points, 2 lines, 3 the rings of an area; an area over several tiles comes in pieces that lie a little over each other)
    // At the nearest zoom, where every house is.
    async function things(box, layers) {
        const n = 32768, out = {}, jobs = [], X = function (lo) { return (lo + 180) / 360 * n; }, Y = function (la) { const r = la * Math.PI / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n; };
        const lib = await Promise.all([import('@mapbox/vector-tile'), import('pbf')]), Pbf = lib[1].default || lib[1].PbfReader; layers.forEach(function (l) { out[l] = []; });
        if ((X(box[3]) - X(box[1]) + 1) * (Y(box[0]) - Y(box[2]) + 1) > 900) throw Object.assign(new Error('the area is too large'), { status: 400 });
        for (let x = Math.floor(X(box[1])); x <= X(box[3]); x++) for (let y = Math.floor(Y(box[2])); y <= Y(box[0]); y++) jobs.push(tile(15, ((x % n) + n) % n, y).then(function (t) {
            if (!t) return; const v = new lib[0].VectorTile(new Pbf(zlib.gunzipSync(t)));
            layers.forEach(function (l) {
                const L = v.layers[l]; if (!L) return;
                for (let i = 0; i < L.length; i++) {
                    const f = L.feature(i);
                    out[l].push({ tile: x + '/' + y, kind: f.properties.kind, detail: f.properties.kind_detail, type: f.type, props: f.properties, lines: f.loadGeometry().map(function (g) { return g.map(function (p) { const w = Math.PI * (1 - 2 * (y + p.y / L.extent) / n); return [Math.atan(Math.sinh(w)) * 180 / Math.PI, (x + p.x / L.extent) / n * 360 - 180]; }); }) });
                }
            });
        }));
        await Promise.all(jobs); return out;
    }
    return { tile: tile, open: open, things: things };
}
module.exports = { create: create };
