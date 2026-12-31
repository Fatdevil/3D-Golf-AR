// What the ground inside a boundary is like: how much of it is woods, open land, water and houses (ESA WorldCover, 10 m), how much it rises
// and falls (Copernicus DEM, 30 m, or 90 m where that is missing), how much of it can hold golf, and how well the heights are known.
// The houses and the large roads come from the map itself (OpenStreetMap, tiles.js): a village under trees is woods to a satellite.
// The first two are read straight from their makers' open stores, only the squares that are needed (cloud-optimized GeoTIFF).
'use strict';
const COVER = 'https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_', SMOOTH = 3, STEP = 10, MAX_KM = 6;
const KIND = { 10: 'woods', 20: 'open', 30: 'open', 40: 'field', 50: 'built', 60: 'bare', 70: 'snow', 80: 'water', 90: 'wet', 95: 'wet', 100: 'open' };
const LETTER = { woods: 'w', open: 'o', field: 'f', built: 'b', bare: 'r', snow: 's', water: 'a', wet: 'm' };
const pad = function (n, w) { return String(Math.abs(n)).padStart(w, '0'); }, name = function (la, lo) { return (la < 0 ? 'S' : 'N') + pad(la, 2) + '%' + (lo < 0 ? 'W' : 'E') + pad(lo, 3); };
const wrap = function (lon) { return ((lon + 180) % 360 + 360) % 360 - 180; };
const coverUrl = function (la, lo) { return COVER + name(Math.floor(la / 3) * 3, Math.floor(lo / 3) * 3).replace('%', '') + '_Map.tif'; };
const heightUrl = function (la, lo, m) { const f = 'Copernicus_DSM_COG_' + (m === 30 ? '10' : '30') + '_' + name(Math.floor(la), Math.floor(lo)).replace('%', '_00_') + '_00_DEM'; return 'https://copernicus-dem-' + m + 'm.s3.amazonaws.com/' + f + '/' + f + '.tif'; };

// the boundary in metres from its middle, its area, and a grid of points inside it
function grid(ring) {
    let lat0 = 0, lon0 = 0; const lon = ring.map(function (p) { return ring[0][1] + wrap(p[1] - ring[0][1]); });   // (a boundary over the date line is kept whole)
    ring.forEach(function (p, i) { lat0 += p[0] / ring.length; lon0 += lon[i] / ring.length; });
    const ky = 111320, kx = 111320 * Math.cos(lat0 * Math.PI / 180), P = ring.map(function (p, i) { return [(lon[i] - lon0) * kx, (p[0] - lat0) * ky]; });
    let a = 0; P.forEach(function (p, i) { const q = P[(i + 1) % P.length]; a += p[0] * q[1] - q[0] * p[1]; });
    const xs = P.map(function (p) { return p[0]; }), ys = P.map(function (p) { return p[1]; }), x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs), y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys);
    // (before anything as large as the area is made room for)
    if (!(Math.max(x1 - x0, y1 - y0) <= MAX_KM * 1000)) throw Object.assign(new Error('the area is too large'), { status: 400 });
    const w = Math.ceil((x1 - x0) / STEP), h = Math.ceil((y1 - y0) / STEP), inside = new Uint8Array(w * h);
    for (let r = 0; r < h; r++) {
        const y = y0 + (r + 0.5) * STEP, cut = [];
        P.forEach(function (p, i) { const q = P[(i + 1) % P.length]; if ((p[1] > y) !== (q[1] > y)) cut.push(p[0] + (y - p[1]) / (q[1] - p[1]) * (q[0] - p[0])); });
        cut.sort(function (m, n) { return m - n; });
        for (let k = 0; k + 1 < cut.length; k += 2) for (let c = Math.max(0, Math.ceil((cut[k] - x0) / STEP - 0.5)); c < w && x0 + (c + 0.5) * STEP < cut[k + 1]; c++) inside[r * w + c] = 1;
    }
    return { w: w, h: h, inside: inside, ha: Math.abs(a) / 2e4, lat: function (r) { return lat0 + (y0 + (r + 0.5) * STEP) / ky; }, lon: function (c) { return wrap(lon0 + (x0 + (c + 0.5) * STEP) / kx); },
        box: [lat0 + y0 / ky, lon0 + x0 / kx, lat0 + y1 / ky, lon0 + x1 / kx], cell: function (p) { return [Math.floor((wrap(p[1] - lon0) * kx - x0) / STEP), Math.floor(((p[0] - lat0) * ky - y0) / STEP)]; } };
}

function create(o) {
    o = o || {};
    const kept = new Map(), files = new Map();
    let lib = null;
    const open = o.open || async function (url) {
        lib = lib || await import('geotiff');
        try { return await (await lib.fromUrl(url, { maxRanges: 0 }, AbortSignal.timeout(20000))).getImage(); } catch (e) {
            const r = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(10000) });   // (the library does not say why)
            if (r.status === 404) return null; throw e;
        }
    };
    const image = function (url) {   // an opened file, or null when there is none for that place
        if (!files.has(url)) { files.set(url, open(url).catch(function (e) { files.delete(url); throw e; })); if (files.size > 40) files.delete(files.keys().next().value); }
        return files.get(url);
    };
    // the grid filled from the files that cover it, by the nearest cell
    async function sample(G, urlOf) {
        const out = new Float32Array(G.w * G.h).fill(NaN), parts = new Map();
        for (let r = 0; r < G.h; r++) for (let c = 0; c < G.w; c++) { const la = G.lat(r), lo = G.lon(c), u = urlOf(la, lo); if (!parts.has(u)) parts.set(u, []); parts.get(u).push([r * G.w + c, la, lo]); }
        await Promise.all(Array.from(parts, async function (e) {
            const img = await image(e[0]); if (!img) return;
            const O = img.getOrigin(), R = img.getResolution(), W = img.getWidth(), H = img.getHeight(), X = function (lo) { return Math.max(0, Math.min(W - 1, Math.floor((lo - O[0]) / R[0]))); }, Y = function (la) { return Math.max(0, Math.min(H - 1, Math.floor((la - O[1]) / R[1]))); };
            let a = W, b = H, c = 0, d = 0; e[1].forEach(function (p) { const x = X(p[2]), y = Y(p[1]); a = Math.min(a, x); c = Math.max(c, x); b = Math.min(b, y); d = Math.max(d, y); });
            const v = (await img.readRasters({ window: [a, b, c + 1, d + 1], signal: AbortSignal.timeout(20000) }))[0], w = c + 1 - a;
            e[1].forEach(function (p) { out[p[0]] = v[(Y(p[1]) - b) * w + X(p[2]) - a]; });
        }));
        return out;
    }
    const near = function (G, on, cells) { const out = new Uint8Array(on.length); for (let r = 0; r < G.h; r++) for (let c = 0; c < G.w; c++) if (on[r * G.w + c]) for (let y = Math.max(0, r - cells); y <= Math.min(G.h - 1, r + cells); y++) for (let x = Math.max(0, c - cells); x <= Math.min(G.w - 1, c + cells); x++) out[y * G.w + x] = 1; return out; };
    function smooth(a, w, h, n) { const out = new Float32Array(a.length); for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) { let s = 0, k = 0; for (let y = Math.max(0, r - n); y <= Math.min(h - 1, r + n); y += 2) for (let x = Math.max(0, c - n); x <= Math.min(w - 1, c + n); x += 2) { const v = a[y * w + x]; if (v === v) { s += v; k++; } } out[r * w + c] = k ? s / k : 0; } return out; }

    // the cells with a house or a large road in them, and how many houses there are; the ground is told without them when the map does not answer
    async function built(G) {
        const on = new Uint8Array(G.w * G.h); let houses = 0;
        const mark = function (x, y) { if (x < 0 || y < 0 || x >= G.w || y >= G.h) return false; on[y * G.w + x] = 1; return G.inside[y * G.w + x]; };
        const got = o.things ? await o.things(G.box, ['buildings', 'roads']).catch(function (e) { console.warn('[world] houses:', e.message); return null; }) : null;
        if (!got) return { on: on, houses: 0, known: false };
        const seen = new Set();   // (a house on the edge of two tiles is in both)
        got.buildings.forEach(function (b) {
            if (b.kind && b.kind !== 'building') return;
            b.lines.forEach(function (l) {
                const C = l.map(G.cell), xs = C.map(function (p) { return p[0]; }), ys = C.map(function (p) { return p[1]; }), a = Math.min.apply(null, xs), c = Math.max.apply(null, xs), d = Math.min.apply(null, ys), e = Math.max.apply(null, ys), k = a + ',' + c + ',' + d + ',' + e; let inside = false;
                for (let y = Math.max(0, d); y <= Math.min(G.h - 1, e); y++) for (let x = Math.max(0, a); x <= Math.min(G.w - 1, c); x++) if (mark(x, y)) inside = true;
                if (inside && !seen.has(k)) { seen.add(k); houses++; }
            });
        });
        got.roads.forEach(function (r) {
            if (r.kind !== 'highway' && r.kind !== 'major_road' && r.kind !== 'rail') return;
            r.lines.forEach(function (l) { for (let i = 1; i < l.length; i++) { const a = G.cell(l[i - 1]), b = G.cell(l[i]), n = Math.max(1, Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])); if (n < 2000) for (let k = 0; k <= n; k++) mark(Math.round(a[0] + (b[0] - a[0]) * k / n), Math.round(a[1] + (b[1] - a[1]) * k / n)); } });
        });
        return { on: on, houses: houses, known: true };
    }

    async function look(ring) {
        const G = grid(ring);
        const all = await Promise.all([sample(G, coverUrl), sample(G, function (la, lo) { return heightUrl(la, lo, 30); }), built(G)]), cover = all[0], homes = all[2]; let H = all[1], metres = 30;
        if (!H.some(function (v) { return v === v; })) { H = await sample(G, function (la, lo) { return heightUrl(la, lo, 90); }); metres = H.some(function (v) { return v === v; }) ? 90 : 0; }
        const n = { woods: 0, open: 0, field: 0, built: 0, bare: 0, snow: 0, water: 0, wet: 0 }, on = homes.on, S = smooth(H, G.w, G.h, SMOOTH), hs = [], falls = []; let cells = 0, usable = 0, steep = 0;
        for (let k = 0; k < cover.length; k++) if (cover[k] === 50) on[k] = 1;
        const close = near(G, on, 2);
        for (let r = 0; r < G.h; r++) for (let c = 0; c < G.w; c++) {
            const k = r * G.w + c; if (!G.inside[k]) continue;
            let kind = cover[k] === cover[k] && KIND[cover[k]] || 'water';   // (no square of the map there: open sea)
            if (on[k]) kind = 'built';
            cells++; n[kind]++;
            const a = Math.max(0, c - 2), b = Math.min(G.w - 1, c + 2), d = Math.max(0, r - 2), e = Math.min(G.h - 1, r + 2), fall = Math.hypot((S[r * G.w + b] - S[r * G.w + a]) / ((b - a) * STEP || 1), (S[e * G.w + c] - S[d * G.w + c]) / ((e - d) * STEP || 1));
            if (kind === 'water') continue;
            hs.push(S[k]); falls.push(fall);
            if (fall > 0.2) steep++; else if (!close[k] && kind !== 'snow') usable++;
        }
        if (!cells) throw Object.assign(new Error('the area is too small'), { status: 400 });
        const share = {}, up = function (x, y) { return x - y; }, at = function (list, q) { return list.length ? list[Math.min(list.length - 1, Math.floor(list.length * q))] : 0; }; hs.sort(up); falls.sort(up);
        Object.keys(n).forEach(function (q) { share[q] = Math.round(1000 * n[q] / cells) / 10; });
        const dry = cells - n.water, tall = dry ? (n.woods + n.built) / dry : 0;
        return {
            ha: Math.round(G.ha * 10) / 10, usable: Math.round(G.ha * usable / cells * 10) / 10, steep: Math.round(G.ha * steep / cells * 10) / 10, share: share,
            houses: homes.known ? homes.houses : null, low: Math.round(at(hs, 0.02)), high: Math.round(at(hs, 0.98)), fall: Math.round(at(falls, 0.5) * 1000) / 10,
            // how well the heights are known: 'good' in open land; 'rough' where trees and roofs count as ground (30 m measured from above), or only 90 m are to be had
            heights: metres, quality: metres === 30 && tall < 0.4 ? 'good' : metres ? 'rough' : 'none'
        };
    }
    return { look: function (ring) {
        const k = ring.map(function (p) { return p[0].toFixed(5) + ',' + p[1].toFixed(5); }).join(';');
        if (!kept.has(k)) { kept.set(k, look(ring).catch(function (e) { kept.delete(k); throw e; })); if (kept.size > 200) kept.delete(kept.keys().next().value); }
        return kept.get(k);
    },
    // the kinds of ground over a box { south, west, north, east }, a letter a cell of STEP m, row by row from the south ('-' where nothing is known): land-core.js reads it with coverSampler
    cover: async function (b) {
        const dLat = STEP / 111320, dLon = STEP / (111320 * Math.cos((b.south + b.north) / 2 * Math.PI / 180)), G = { w: Math.ceil((b.east - b.west) / dLon), h: Math.ceil((b.north - b.south) / dLat), lat: function (r) { return b.south + (r + 0.5) * dLat; }, lon: function (c) { return wrap(b.west + (c + 0.5) * dLon); } };
        const v = await sample(G, coverUrl); let t = ''; for (let k = 0; k < v.length; k++) t += LETTER[KIND[v[k]]] || '-';
        return { format: 'cover/1', source: 'ESA WorldCover 2021', south: b.south, west: b.west, dLat: dLat, dLon: dLon, w: G.w, h: G.h, kinds: t };
    } };
}
module.exports = { create: create, grid: grid, coverUrl: coverUrl, heightUrl: heightUrl };
