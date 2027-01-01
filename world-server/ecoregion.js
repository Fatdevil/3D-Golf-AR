// The ecoregion of a place (data/world/ecoregions.gz, made by tools/world-map/ecoregions.py): what grows wild there. Read once, when first
// asked for.
'use strict';
const fs = require('fs'), path = require('path'), zlib = require('zlib'), DIR = path.join(__dirname, '..', 'data', 'world');
const W = 7200, H = 3600, REACH = 6;   // REACH: cells of 0.05 degrees: a shore the map's line leaves in the sea belongs to the nearest land
let map = null, rows = null, names = null;
// -> { id, name, kind (realm and biome: nature-rules.js) }, null out at sea
function at(lat, lon) {
    if (!map) {
        const b = zlib.gunzipSync(fs.readFileSync(path.join(DIR, 'ecoregions.gz'))); map = new Uint16Array(b.length / 2); for (let i = 0; i < map.length; i++) map[i] = b.readUInt16LE(i * 2);
        rows = []; for (let r = 0, i = 0; r < H; r++, i += 1 + 2 * map[i]) rows.push(i);
        names = JSON.parse(fs.readFileSync(path.join(DIR, 'ecoregions.json'), 'utf8'));
    }
    const r = Math.min(H - 1, Math.max(0, Math.floor((90 - lat) * 20))), c = Math.floor((((lon + 180) % 360 + 360) % 360) * 20) % W, squeeze = Math.max(0.1, Math.cos(lat * Math.PI / 180));
    // the last stretch of the row that begins at x or before it
    const get = function (y, x) { const i = rows[y], n = map[i]; x = (x + W) % W; let a = 0, b = n - 1; while (a < b) { const m = (a + b + 1) >> 1; if (map[i + 1 + m] <= x) a = m; else b = m - 1; } return map[i + 1 + n + a]; };
    let id = get(r, c);
    if (!id) { let near = Infinity; for (let b = -REACH; b <= REACH; b++) for (let a = -REACH; a <= REACH; a++) { const y = r + b, d = b * b + a * a * squeeze * squeeze; if (y < 0 || y >= H || d >= near) continue; const v = get(y, c + a); if (v) { near = d; id = v; } } }
    const n = id && names[id - 1]; return n ? { id: id - 1, name: n[0], kind: n[1] } : null;
}
module.exports = { at: at };
