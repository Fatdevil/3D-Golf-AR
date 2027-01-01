// The ecoregion of a place (data/world/ecoregions.gz, made by tools/world-map/ecoregions.py): what grows wild there. Read once, when first
// asked for.
'use strict';
const fs = require('fs'), path = require('path'), zlib = require('zlib'), DIR = path.join(__dirname, '..', 'data', 'world');
const W = 7200, H = 3600, REACH = 6;   // REACH: cells of 0.05 degrees: a shore the map's line leaves in the sea belongs to the nearest land
let map = null, names = null;
// -> { id, name, kind (realm and biome: nature-rules.js) }, null out at sea
function at(lat, lon) {
    if (!map) { map = zlib.gunzipSync(fs.readFileSync(path.join(DIR, 'ecoregions.gz'))); names = JSON.parse(fs.readFileSync(path.join(DIR, 'ecoregions.json'), 'utf8')); }
    const r = Math.min(H - 1, Math.max(0, Math.floor((90 - lat) * 20))), c = Math.floor((((lon + 180) % 360 + 360) % 360) * 20) % W, squeeze = Math.max(0.1, Math.cos(lat * Math.PI / 180));
    const get = function (y, x) { return map.readUInt16LE((y * W + (x + W) % W) * 2); };
    let id = get(r, c);
    if (!id) { let near = Infinity; for (let b = -REACH; b <= REACH; b++) for (let a = -REACH; a <= REACH; a++) { const y = r + b, d = b * b + a * a * squeeze * squeeze; if (y < 0 || y >= H || d >= near) continue; const v = get(y, c + a); if (v) { near = d; id = v; } } }
    const n = id && names[id - 1]; return n ? { id: id - 1, name: n[0], kind: n[1] } : null;
}
module.exports = { at: at };
