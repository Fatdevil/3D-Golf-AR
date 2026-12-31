// Ground heights for a real course (import.js, osm-course-core.js): the open elevation tiles on AWS (Terrarium PNG, the
// "Terrain Tiles" open dataset: s3.amazonaws.com/elevation-tiles-prod, heights from SRTM, EU-DEM, national surveys and others,
// metres = R * 256 + G + B / 256 - 32768), resampled to a regular lat/lon grid over the course and kept as <name>.dem.gz, so the
// course can be converted again without the network and gives the same plates every time.
const zlib = require('zlib');

const ZOOM = 15;            // ~4.8 m a pixel at the equator (~3.9 m at 36°); the sources underneath are mostly 10–30 m
const TILE_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';

// a PNG (8-bit RGB or RGBA, not interlaced) to its pixels
function decodePng(buf) {
    if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('not a PNG');
    let i = 8, w = 0, h = 0, ct = 0;
    const idat = [];
    while (i < buf.length) {
        const len = buf.readUInt32BE(i), type = buf.toString('ascii', i + 4, i + 8);
        if (type === 'IHDR') {
            w = buf.readUInt32BE(i + 8); h = buf.readUInt32BE(i + 12);
            const depth = buf[i + 16]; ct = buf[i + 17];
            if (depth !== 8 || (ct !== 2 && ct !== 6) || buf[i + 20] !== 0) throw new Error('unsupported PNG (8-bit RGB/RGBA only)');
        } else if (type === 'IDAT') idat.push(buf.slice(i + 8, i + 8 + len));
        else if (type === 'IEND') break;
        i += 12 + len;
    }
    const bpp = ct === 6 ? 4 : 3, stride = w * bpp, raw = zlib.inflateSync(Buffer.concat(idat));
    const out = Buffer.alloc(h * stride);
    let p = 0;
    for (let y = 0; y < h; y++) {
        const f = raw[p++], o = y * stride;
        for (let x = 0; x < stride; x++) {
            const a = x >= bpp ? out[o + x - bpp] : 0, b = y ? out[o - stride + x] : 0, c = (x >= bpp && y) ? out[o - stride + x - bpp] : 0;
            let v = raw[p++];
            if (f === 1) v += a;
            else if (f === 2) v += b;
            else if (f === 3) v += (a + b) >> 1;
            else if (f === 4) { const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c); v += (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c); }
            out[o + x] = v & 255;
        }
    }
    return { w: w, h: h, bpp: bpp, data: out };
}
function terrariumHeights(png) {
    const n = png.w * png.h, hs = new Float32Array(n);
    for (let k = 0; k < n; k++) { const o = k * png.bpp; hs[k] = png.data[o] * 256 + png.data[o + 1] + png.data[o + 2] / 256 - 32768; }
    return hs;
}

// web mercator: lat/lon to the global pixel at a zoom
function toPixel(lat, lon, z) {
    const n = 256 * Math.pow(2, z), s = Math.sin(lat * Math.PI / 180);
    return { x: (lon + 180) / 360 * n, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n };
}

// Heights over a box (west, south, east, north in degrees) on a grid of about `stepM` metres, from the tiles.
// fetchTile(z, x, y) -> Promise<Buffer>. Returns the grid as kept in <name>.dem.gz.
// opts.zoom: the tiles' zoom (default ZOOM); opts.floor: heights below it are read as it (the sea's floor is in the tiles too)
async function gridFromTiles(box, stepM, fetchTile, opts) {
    opts = opts || {};
    const z = opts.zoom || ZOOM, a = toPixel(box.north, box.west, z), b = toPixel(box.south, box.east, z);
    const tx0 = Math.floor(a.x / 256), tx1 = Math.floor(b.x / 256), ty0 = Math.floor(a.y / 256), ty1 = Math.floor(b.y / 256);
    if ((tx1 - tx0 + 1) * (ty1 - ty0 + 1) > 120) throw new Error('the box needs too many elevation tiles: make it smaller');
    const tiles = new Map();
    for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) tiles.set(tx + ',' + ty, terrariumHeights(decodePng(await fetchTile(z, tx, ty))));
    const pixel = function (px, py) {
        const tx = Math.floor(px / 256), ty = Math.floor(py / 256);
        const t = tiles.get(Math.min(tx1, Math.max(tx0, tx)) + ',' + Math.min(ty1, Math.max(ty0, ty)));
        const lx = Math.min(255, Math.max(0, Math.floor(px) - tx * 256)), ly = Math.min(255, Math.max(0, Math.floor(py) - ty * 256));
        return t[ly * 256 + lx];
    };
    // bilinear between pixel centres
    const at = function (lat, lon) {
        const p = toPixel(lat, lon, z), x = p.x - 0.5, y = p.y - 0.5, x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
        return (pixel(x0, y0) * (1 - fx) + pixel(x0 + 1, y0) * fx) * (1 - fy) + (pixel(x0, y0 + 1) * (1 - fx) + pixel(x0 + 1, y0 + 1) * fx) * fy;
    };
    const midLat = (box.north + box.south) / 2, mPerDegLat = 111320, mPerDegLon = 111320 * Math.cos(midLat * Math.PI / 180);
    const dLat = stepM / mPerDegLat, dLon = stepM / mPerDegLon;
    const w = Math.ceil((box.east - box.west) / dLon) + 1, h = Math.ceil((box.north - box.south) / dLat) + 1;
    const vals = new Float64Array(w * h);
    let lo = Infinity;
    for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) { let v = at(box.south + r * dLat, box.west + c * dLon); if (opts.floor != null) v = Math.max(opts.floor, v); vals[r * w + c] = v; lo = Math.min(lo, v); }
    const base = Math.floor(lo), dm = new Int16Array(w * h);
    for (let k = 0; k < vals.length; k++) dm[k] = Math.min(32767, Math.round((vals[k] - base) * 10));   // decimetres above the base (a peak more than 3 277 m above the lowest point is cut there)
    return {
        format: 'dem/1', source: 'Terrain Tiles on AWS (Terrarium, zoom ' + z + ')', west: box.west, south: box.south, dLat: dLat, dLon: dLon,
        w: w, h: h, base: base, dm: Buffer.from(dm.buffer).toString('base64')
    };
}

// Steps in the tiles that are no ground (St Andrews behind the first tee: flat blocks of 14 m and 9 m with sheer sides, 50-150 m
// across, over links at 0-3 m; a surface model patched in, or a seam): every piece of ground bounded mostly by sheer steps (more than
// JUMP m between neighbours, ~5 m apart: no links, dune or bank is that steep over that distance) and smaller than MAX_AREA is taken
// out and filled from the ground round it (smoothly: the mean of its neighbours, again and again). Done twice (a block on a block).
// Only on a fine grid (cells of 10 m or less); the coarse ones smear the steps. Returns heights in metres, row by row from the south.
const JUMP = 3, MAX_AREA = 250000, SHEER = 0.5;
function repairSteps(grid, vals) {
    const W = grid.w, Hh = grid.h, midLat = grid.south + grid.dLat * Hh / 2;
    const cy = grid.dLat * 111320, cx = grid.dLon * 111320 * Math.cos(midLat * Math.PI / 180), cell = cx * cy;
    if (Math.max(cx, cy) > 10) return { vals: vals, cells: 0 };
    let fixed = 0;
    for (let pass = 0; pass < 2; pass++) {
        const comp = new Int32Array(W * Hh).fill(-1), bad = new Uint8Array(W * Hh);
        let id = 0;
        for (let s0 = 0; s0 < W * Hh; s0++) {
            if (comp[s0] >= 0) continue;
            const q = [s0], cells = [];
            comp[s0] = id;
            let up = 0, edges = 0, big = false;
            while (q.length) {
                const k = q.pop(), r = (k / W) | 0, c = k - r * W;
                cells.push(k);
                if (cells.length * cell > MAX_AREA) big = true;
                const nb = [c > 0 ? k - 1 : -1, c < W - 1 ? k + 1 : -1, r > 0 ? k - W : -1, r < Hh - 1 ? k + W : -1];
                for (let t = 0; t < 4; t++) {
                    const n = nb[t];
                    if (n < 0) { edges++; continue; }   // the grid's edge: not sheer
                    const d = vals[k] - vals[n];
                    if (Math.abs(d) < JUMP) { if (comp[n] < 0) { comp[n] = id; q.push(n); } continue; }
                    edges++;
                    if (d >= JUMP) up++;
                }
            }
            if (!big && edges && up / edges >= SHEER) cells.forEach(function (k) { bad[k] = 1; });
            id++;
        }
        // fill: each bad cell the mean of its neighbours, starting from the ground round it
        const list = [];
        for (let k = 0; k < W * Hh; k++) if (bad[k]) list.push(k);
        if (!list.length) break;
        fixed += list.length;
        // a start: the lowest ground next to the piece
        list.forEach(function (k) { vals[k] = NaN; });
        for (let it = 0; it < 400; it++) {
            let change = 0;
            for (let m = 0; m < list.length; m++) {
                const k = list[m], r = (k / W) | 0, c = k - r * W;
                let sum = 0, n = 0;
                if (c > 0 && !isNaN(vals[k - 1])) { sum += vals[k - 1]; n++; }
                if (c < W - 1 && !isNaN(vals[k + 1])) { sum += vals[k + 1]; n++; }
                if (r > 0 && !isNaN(vals[k - W])) { sum += vals[k - W]; n++; }
                if (r < Hh - 1 && !isNaN(vals[k + W])) { sum += vals[k + W]; n++; }
                if (!n) continue;
                const v = sum / n;
                change = Math.max(change, isNaN(vals[k]) ? Infinity : Math.abs(v - vals[k]));
                vals[k] = v;
            }
            if (change < 0.01) break;
        }
        list.forEach(function (k) { if (isNaN(vals[k])) vals[k] = 0; });
    }
    return { vals: vals, cells: fixed };
}

// a kept grid to a height function (lat, lon) -> metres, bilinear, clamped at the grid's edge (a fine grid's false steps repaired:
// repairSteps; opts.raw: as it is)
function sampler(grid, opts) {
    const raw = new Int16Array(new Uint8Array(Buffer.from(grid.dm, 'base64')).buffer);
    let dm = raw;
    if (!(opts && opts.raw)) {
        const vals = new Float64Array(raw.length);
        for (let k = 0; k < raw.length; k++) vals[k] = raw[k] / 10;
        const rep = repairSteps(grid, vals);
        if (rep.cells) { dm = new Float64Array(raw.length); for (let k = 0; k < raw.length; k++) dm[k] = rep.vals[k] * 10; }
        grid.repaired = rep.cells;
    }
    const v = function (c, r) { c = Math.min(grid.w - 1, Math.max(0, c)); r = Math.min(grid.h - 1, Math.max(0, r)); return dm[r * grid.w + c] / 10; };
    return function (lat, lon) {
        const x = (lon - grid.west) / grid.dLon, y = (lat - grid.south) / grid.dLat, c = Math.floor(x), r = Math.floor(y), fx = x - c, fy = y - r;
        return grid.base + (v(c, r) * (1 - fx) + v(c + 1, r) * fx) * (1 - fy) + (v(c, r + 1) * (1 - fx) + v(c + 1, r + 1) * fx) * fy;
    };
}

// two kept grids as one height function: the fine one (near) where it reaches, blended over `fade` m inside its edge into the
// coarse one (far) round it
function blend(near, far, fade) {
    const a = sampler(near), b = sampler(far);
    const midLat = near.south + near.dLat * (near.h - 1) / 2, mLat = 111320, mLon = 111320 * Math.cos(midLat * Math.PI / 180);
    const north = near.south + near.dLat * (near.h - 1), east = near.west + near.dLon * (near.w - 1);
    return function (lat, lon) {
        const d = Math.min((lat - near.south) * mLat, (north - lat) * mLat, (lon - near.west) * mLon, (east - lon) * mLon);
        if (d <= 0) return b(lat, lon);
        const t = Math.min(1, d / fade), w = t * t * (3 - 2 * t);
        return w >= 1 ? a(lat, lon) : a(lat, lon) * w + b(lat, lon) * (1 - w);
    };
}

function writeGrid(file, grid) { require('fs').writeFileSync(file, zlib.gzipSync(JSON.stringify(grid), { level: 9 })); }
function readGrid(file) { return JSON.parse(zlib.gunzipSync(require('fs').readFileSync(file)).toString('utf8')); }

async function fetchTile(z, x, y) {
    const url = TILE_URL.replace('{z}', z).replace('{x}', x).replace('{y}', y);
    const res = await fetch(url);
    if (!res.ok) throw new Error('elevation tile ' + z + '/' + x + '/' + y + ': ' + res.status);
    return Buffer.from(await res.arrayBuffer());
}

module.exports = { ZOOM: ZOOM, decodePng: decodePng, terrariumHeights: terrariumHeights, toPixel: toPixel, gridFromTiles: gridFromTiles, sampler: sampler, repairSteps: repairSteps, blend: blend, writeGrid: writeGrid, readGrid: readGrid, fetchTile: fetchTile };
