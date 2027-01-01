// The climate of a place (Koeppen-Geiger, data/world/climate.gz, made by tools/world-map/climate.py): what grows on a course drawn there
// (tools/course-land/nature.js). Read once, when first asked for.
'use strict';
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const W = 3600, H = 1800, SEA = 32, NAMES = ['', 'Af', 'Am', 'As', 'Aw', 'BSh', 'BSk', 'BWh', 'BWk', 'Cfa', 'Cfb', 'Cfc', 'Csa', 'Csb', 'Csc', 'Cwa', 'Cwb', 'Cwc', 'Dfa', 'Dfb', 'Dfc', 'Dfd', 'Dsa', 'Dsb', 'Dsc', 'Dsd', 'Dwa', 'Dwb', 'Dwc', 'Dwd', 'EF', 'ET'];
const REACH = 8;   // cells: an island too small for the map has the climate of the nearest land
let map = null;
function at(lat, lon) {
    if (!map) map = zlib.gunzipSync(fs.readFileSync(path.join(__dirname, '..', 'data', 'world', 'climate.gz')));
    const r = Math.min(H - 1, Math.max(0, Math.floor((90 - lat) * 10))), c = Math.floor((((lon + 180) % 360 + 360) % 360) * 10) % W, squeeze = Math.max(0.1, Math.cos(lat * Math.PI / 180));
    let best = null, near = Infinity;
    for (let b = -REACH; b <= REACH; b++) for (let a = -REACH; a <= REACH; a++) {
        const y = r + b, d = b * b + a * a * squeeze * squeeze; if (y < 0 || y >= H || d >= near) continue;
        const v = map[y * W + (c + a + W) % W] - 64; if (v > 0 && v < SEA) { near = d; best = NAMES[v]; }
    }
    return best;
}
module.exports = { at: at };
