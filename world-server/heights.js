// The heights of the ground over a box, and how good they are there: from the open Terrain Tiles on AWS, which are put together from the best open
// survey of each country (tools/osm-course/dem.js). Every tile says which survey it is made of, and that is told on: 2 m measured on the ground in
// England is something else than 30 m measured from space, tree tops and all.
// A country's own survey, read from its own server, goes in here as another source tried before this one.
'use strict';
const dem = require('../tools/osm-course/dem.js'), URL_OF = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/';
// [the survey as the tile names it, its name, m between its points, does it follow the ground (true) or the tree tops and roofs (false)]
const SURVEYS = [
    [/^ned19/, 'USGS 3DEP', 3, true], [/^ned/, 'USGS 3DEP', 10, true], [/^uk_lidar/, 'Environment Agency LIDAR', 2, true], [/^kartverket/, 'Kartverket', 10, true], [/^austria/, 'data.gv.at', 10, true],
    [/^(nzlinz|linz)/, 'LINZ', 8, true], [/^(ausgeo|ga_)/, 'Geoscience Australia', 5, true], [/^(mx_inegi|mexico)/, 'INEGI', 5, true], [/^(ca_nrcan|cdem)/, 'NRCan', 20, true],
    [/^(pgdc|arcticdem)/, 'ArcticDEM', 5, false], [/^eudem/, 'EU-DEM', 25, false], [/^srtm/, 'SRTM', 30, false], [/^gmted/, 'GMTED2010', 250, true], [/^etopo/, 'ETOPO1', 1800, true]
];
const survey = function (name) { const s = SURVEYS.find(function (q) { return q[0].test(name); }); return s ? { name: s[1], metres: s[2], ground: s[3] } : { name: name.split('/')[0], metres: 30, ground: false }; };
// what a tile is made of: the finest one named (the coarse ones lie under it, and are the sea floor)
function best(header) { return String(header || '').split(',').map(function (q) { return q.trim(); }).filter(Boolean).map(survey).sort(function (a, b) { return a.metres - b.metres; })[0] || null; }

function create(o) {
    o = o || {};
    const get = o.fetch || fetch;
    async function ask(z, x, y) {
        const n = Math.pow(2, z), url = URL_OF + z + '/' + ((x % n) + n) % n + '/' + y + '.png';
        for (let t = 0; ; t++) {
            try {
                const r = await get(url, { signal: AbortSignal.timeout(15000) });
                if (!r.ok) throw new Error('heights ' + z + '/' + x + '/' + y + ': ' + r.status);
                return { png: Buffer.from(await r.arrayBuffer()), from: best(r.headers.get('x-amz-meta-x-imagery-sources')) };
            } catch (e) { if (t >= 2) throw e; await new Promise(function (ok) { setTimeout(ok, 400 * (t + 1)); }); }
        }
    }
    // box in degrees (east may be past 180); -> { grid (dem/1), from: { name, metres, ground } }: what most of the box is made of
    async function grid(box, step, opts) {
        const z = opts && opts.zoom || dem.ZOOM, a = dem.toPixel(box.north, box.west, z), b = dem.toPixel(box.south, box.east, z), list = [];
        for (let y = Math.floor(a.y / 256); y <= Math.floor(b.y / 256); y++) for (let x = Math.floor(a.x / 256); x <= Math.floor(b.x / 256); x++) list.push([x, y]);
        if (list.length > 120) throw Object.assign(new Error('the area is too large'), { status: 400 });
        const got = {}, count = new Map(); await Promise.all(Array.from({ length: 12 }, async function () { for (let q = list.shift(); q; q = list.shift()) got[q] = await ask(z, q[0], q[1]); }));
        const g = await dem.gridFromTiles(box, step, async function (zz, x, y) { return got[[x, y]].png; }, opts);
        Object.keys(got).forEach(function (k) { const f = got[k].from; if (!f) return; const c = count.get(f.name + f.metres) || { n: 0, f: f }; c.n++; count.set(f.name + f.metres, c); });
        const top = Array.from(count.values()).sort(function (p, q) { return q.n - p.n; })[0], from = top ? top.f : { name: 'Terrain Tiles', metres: 30, ground: false };
        g.source = 'Terrain Tiles on AWS (' + from.name + ', ' + from.metres + ' m)'; g.from = from;
        return g;
    }
    return { grid: grid };
}
module.exports = { create: create, best: best };
