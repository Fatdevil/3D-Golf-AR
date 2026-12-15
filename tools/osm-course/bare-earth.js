// The ground without its buildings (osm-course-core.js convert): the elevation tiles are in places a surface model, where a roof
// reads as ground (St Andrews: the clubhouses and hotels behind the first tee stand as flat 10-14 m tablelands with sheer sides, the
// town's terraces as a ridge). Under every building of the map (landcover.js buildings, in the course's metres) the ground is put back
// at the level round it: read on a ring OUT m outside its walls, the low readings (within SLACK m of the lowest: the street, the
// garden, not the next roof) weighed by how near they are. Only where the tiles stand clearly over that ground (a roof: more than
// ROOF_LO m, fully from ROOF_HI m) is the ground lowered; where they are the ground already (a house on a slope in a terrain model)
// they are left as they are. The heights are never raised; outside the walls the old ground comes back over EDGE m, or more where
// the step is high (no steeper than about 30 %: GRADE), up to EDGE_MAX m.
const OUT = 6;        // m outside the walls where the ground round a building is read
const STEP = 4;       // m between the readings along the walls
const SLACK = 4;      // m over the lowest reading still taken as ground
const EDGE = 10;      // m outside the walls over which the old ground comes back (the tiles smear a roof a little past its walls)
const EDGE_MAX = 30;  // m: the most, for a high step
const GRADE = 5;      // m of the way back for each metre of step (a smoothstep: at most 1.5 / GRADE = 30 % steep)
const CELL = 50;      // m: the buckets the buildings are found by
const ROOF_LO = 1.5, ROOF_HI = 3;   // m over the ground round it: from here the tiles read a roof

function inRing(x, y, ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const a = ring[i], b = ring[j];
        if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) inside = !inside;
    }
    return inside;
}
function distToRing(x, y, ring) {
    let best = Infinity;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const a = ring[j], b = ring[i], dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy;
        const t = L ? Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / L)) : 0;
        const qx = a.x + t * dx - x, qy = a.y + t * dy - y;
        best = Math.min(best, qx * qx + qy * qy);
    }
    return Math.sqrt(best);
}

// height(lat, lon) -> m; buildings: [{ ring: [{x, y}] }] in the course's metres; proj: the course's projector (fwd, inv).
// Returns a height function of the same kind, the buildings taken out.
function bareEarth(height, buildings, proj) {
    const list = [];
    buildings.forEach(function (b) {
        const ring = b.ring;
        if (!ring || ring.length < 3) return;
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, cx = 0, cy = 0, area2 = 0;
        ring.forEach(function (p) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); cx += p.x; cy += p.y; });
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) area2 += ring[j].x * ring[i].y - ring[i].x * ring[j].y;
        const ccw = area2 > 0;
        // the readings round it: along each wall, OUT m out (to the right of a clockwise ring, the left of a counter-clockwise one)
        const pts = [];
        for (let i = 0; i < ring.length; i++) {
            const a = ring[i], c = ring[(i + 1) % ring.length], dx = c.x - a.x, dy = c.y - a.y, L = Math.hypot(dx, dy);
            if (!L) continue;
            const nx = (ccw ? dy : -dy) / L, ny = (ccw ? -dx : dx) / L;
            for (let s = 0; s < L; s += STEP) {
                const x = a.x + dx * s / L + nx * OUT, y = a.y + dy * s / L + ny * OUT, ll = proj.inv(x, y);
                pts.push({ x: x, y: y, h: height(ll.lat, ll.lon) });
            }
        }
        if (!pts.length) return;
        const lo = Math.min.apply(null, pts.map(function (p) { return p.h; }));
        list.push({ ring: ring, x0: x0 - EDGE_MAX, y0: y0 - EDGE_MAX, x1: x1 + EDGE_MAX, y1: y1 + EDGE_MAX, ground: pts.filter(function (p) { return p.h <= lo + SLACK; }) });
    });
    const buckets = new Map(), key = function (i, j) { return i + ',' + j; };
    list.forEach(function (b, k) {
        for (let i = Math.floor(b.x0 / CELL); i <= Math.floor(b.x1 / CELL); i++) for (let j = Math.floor(b.y0 / CELL); j <= Math.floor(b.y1 / CELL); j++) {
            const kk = key(i, j);
            if (!buckets.has(kk)) buckets.set(kk, []);
            buckets.get(kk).push(k);
        }
    });
    const base = function (b, x, y) {
        let sw = 0, sh = 0;
        b.ground.forEach(function (p) { const w = 1 / (1 + (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y)); sw += w; sh += w * p.h; });
        return sh / sw;
    };
    const out = function (lat, lon) {
        const h = height(lat, lon), q = proj.fwd(lat, lon), ks = buckets.get(key(Math.floor(q.x / CELL), Math.floor(q.y / CELL)));
        if (!ks) return h;
        let best = h;
        ks.forEach(function (k) {
            const b = list[k];
            if (q.x < b.x0 || q.x > b.x1 || q.y < b.y0 || q.y > b.y1) return;
            const g0 = base(b, q.x, q.y), ex = h - g0;
            if (ex <= ROOF_LO) return;
            const f = Math.min(1, (ex - ROOF_LO) / (ROOF_HI - ROOF_LO)), g = h - ex * f * f * (3 - 2 * f);
            if (g >= best) return;
            if (inRing(q.x, q.y, b.ring)) { best = g; return; }
            const d = distToRing(q.x, q.y, b.ring);
            const E = Math.min(EDGE_MAX, Math.max(EDGE, (h - g) * GRADE));
            if (d >= E) return;
            const t = d / E, w = t * t * (3 - 2 * t);
            best = Math.min(best, g * (1 - w) + h * w);
        });
        return best;
    };
    out.count = list.length;
    return out;
}

module.exports = { bareEarth: bareEarth, OUT: OUT, EDGE: EDGE, SLACK: SLACK };
