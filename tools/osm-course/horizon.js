// The horizon round a real course (import.js, osm-course-core.js): what lies beyond the plate and its 2.4 km of land cover, out to
// about 9.5 km: the hills, the coast and the sea, from the open elevation tiles (dem.js, read at a low zoom over the course and 12 km
// round it, kept as <name>.far.dem.gz). Each plate gets its own ring (plate.horizon): heights on a polar grid round the plate's middle,
// read through the plate's turn and move, so north is where it is on that plate. arcade-horizon.js builds it as a ring of hills.
const R0 = 1100, R1 = 9500, NR = 36, NA = 192;   // radii (m, spaced geometrically) and angles
const UNIT = 4;                                   // heights kept in quarter metres above the sea
const FAR_M = 12000;                              // the far heights round the course
const FAR_STEP = 100, FAR_ZOOM = 11;              // the far grid: ~100 m a cell from tiles of ~60–75 m a pixel
const SEA_FLOOR = -2;                             // the sea's floor in the tiles is read as just below the sea

function radius(j) { return R0 * Math.pow(R1 / R0, j / (NR - 1)); }

// height(lat, lon) -> metres above the sea; toLatLon(x, y) -> {lat, lon} for a point of the plate (x east, y north);
// zero: the real height of the plate's level (its 0). Returns what is kept with the plate.
function plateHorizon(height, toLatLon, zero) {
    const v = new Int16Array(NA * NR);
    let lo = Infinity, hi = -Infinity, sea = 0;
    for (let j = 0; j < NR; j++) {
        const r = radius(j), dr = (radius(Math.min(NR - 1, j + 1)) - radius(Math.max(0, j - 1))) / 4;
        for (let i = 0; i < NA; i++) {
            const t = i * 2 * Math.PI / NA, dt = Math.PI / NA / 2;
            // a few points round the cell's middle (the far grid is finer than the ring's outer cells)
            let s = 0;
            [[0, 0], [dr, 0], [-dr, 0], [0, dt], [0, -dt]].forEach(function (o) {
                const rr = r + o[0], tt = t + o[1];
                // the ring's angle t is the builder's: x = r cos t, z = r sin t (z south), so the plate's y (north) is -z
                const ll = toLatLon(rr * Math.cos(tt), -rr * Math.sin(tt));
                s += Math.max(SEA_FLOOR, height(ll.lat, ll.lon));
            });
            const h = s / 5;
            v[j * NA + i] = Math.max(-32768, Math.min(32767, Math.round(h * UNIT)));
            lo = Math.min(lo, h); hi = Math.max(hi, h);
            if (h <= 0.5) sea++;
        }
    }
    return {
        na: NA, nr: NR, r0: R0, r1: R1, unit: UNIT, zero: Math.round(zero * 10) / 10,
        min: Math.round(lo), max: Math.round(hi), sea: Math.round(sea / (NA * NR) * 100) / 100,
        h: Buffer.from(v.buffer).toString('base64')
    };
}

module.exports = { R0: R0, R1: R1, NR: NR, NA: NA, UNIT: UNIT, FAR_M: FAR_M, FAR_STEP: FAR_STEP, FAR_ZOOM: FAR_ZOOM, SEA_FLOOR: SEA_FLOOR, radius: radius, plateHorizon: plateHorizon };
