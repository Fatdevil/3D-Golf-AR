// The sums behind the world map (world_map.html): a boundary drawn by hand, its hectares, and whether 18 holes fit in it. Pure: no map, no page.
// A boundary is a list of corners [lat, lon], as the course planner takes it (tools/course-land, data/lands/<name>.json).
(function (root) {
    'use strict';
    const M = 111320, RAD = Math.PI / 180, MAX_CORNERS = 10;
    const wrap = function (lon) { return ((lon + 180) % 360 + 360) % 360 - 180; };
    const middle = function (ring) { let a = 0, b = 0; ring.forEach(function (p) { a += p[0]; b += ring[0][1] + wrap(p[1] - ring[0][1]); }); return [a / ring.length, wrap(b / ring.length)]; };
    // metres east and north of a point (a boundary across the date line stays whole), and back
    const flat = function (ring, c) { const k = Math.cos(c[0] * RAD); return ring.map(function (p) { return [wrap(p[1] - c[1]) * M * k, (p[0] - c[0]) * M]; }); };
    const round = function (P, c) { const k = Math.cos(c[0] * RAD); return P.map(function (p) { return [c[0] + p[1] / M, wrap(c[1] + p[0] / (M * k))]; }); };

    function hectares(ring) {
        if (ring.length < 3) return 0;
        const P = flat(ring, middle(ring)); let a = 0;
        P.forEach(function (p, i) { const q = P[(i + 1) % P.length]; a += p[0] * q[1] - q[0] * p[1]; });
        return Math.abs(a) / 2e4;
    }
    // does the boundary cross itself?
    function crosses(ring) {
        const P = flat(ring, middle(ring)), n = P.length, side = function (a, b, c) { return Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])); };
        for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
            if (i === 0 && j === n - 1) continue;
            const a = P[i], b = P[i + 1], c = P[j], d = P[(j + 1) % n];
            if (side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b)) return true;
        }
        return false;
    }
    // a line drawn with a finger as a boundary of a few corners, of the size that was drawn: the corner that says least goes first, until the shape
    // would change (few enough that every side of it has room for a fingertip on a phone)
    function tidy(line) {
        const c = middle(line), P = flat(line, c).filter(function (p, i, all) { return !i || Math.hypot(p[0] - all[i - 1][0], p[1] - all[i - 1][1]) > 1; });
        const says = function (i) { const n = P.length, a = P[(i + n - 1) % n], b = P[i], d = P[(i + 1) % n]; return Math.abs((b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0])) / 2; };
        const size = hectares(line) * 1e4, small = size * 0.012;
        while (P.length > 4) { let k = 0, least = Infinity; for (let i = 0; i < P.length; i++) { const s = says(i); if (s < least) { least = s; k = i; } } if (P.length <= MAX_CORNERS && least > small) break; P.splice(k, 1); }
        const r = round(P, c), now = hectares(r) * 1e4;
        return now > 0 ? resize(r, Math.sqrt(size / now)) : r;
    }
    // a ready-made boundary of so many hectares round a point: a little longer than wide, with its corners taken off
    function readyMade(at, ha) {
        const a = Math.sqrt(ha * 1e4 / 0.92), w = a * 1.12, h = a / 1.12, u = w / 2, v = h / 2, c = 0.2;
        const P = [[-u, -v + c * h], [-u + c * w, -v], [u - c * w, -v], [u, -v + c * h], [u, v - c * h], [u - c * w, v], [-u + c * w, v], [-u, v - c * h]];
        const r = round(P, at), k = Math.sqrt(ha / hectares(r));
        return resize(r, k);
    }
    function resize(ring, k) { const c = middle(ring); return round(flat(ring, c).map(function (p) { return [p[0] * k, p[1] * k]; }), c); }
    function moved(ring, dLat, dLon) { return ring.map(function (p) { return [p[0] + dLat, wrap(p[1] + dLon)]; }); }
    // 1 for a circle, less the thinner and more ragged it is
    function roundness(ring) { const P = flat(ring, middle(ring)); let l = 0; P.forEach(function (p, i) { const q = P[(i + 1) % P.length]; l += Math.hypot(q[0] - p[0], q[1] - p[1]); }); return l ? 4 * Math.PI * hectares(ring) * 1e4 / (l * l) : 0; }

    // Does a course of 18 holes fit? By trial with the planner on four real lands made smaller and smaller: with under 35 ha that can hold golf it
    // found no course at all; from 35 to 45 a few, short ones (4 900 m); from 45 on it finds them easily. A strip 215 m wide still held one of
    // 65 ha (THIN: roundness 0.2), one of 180 m did not.
    const NONE = 35, SHORT = 45, WANT = 70, ROOMY = 110, MOST = 200, THIN = 0.18;
    // ground: what the server says about the land (world-server/ground.js), or null before it has answered
    // -> { level: 'no' | 'short' | 'yes' | 'big' | 'most' | 'thin' | 'crossed', to: hectares that would be better, or 0 }
    function verdict(ring, ground) {
        const ha = hectares(ring), out = function (level, to) { return { level: level, to: Math.round(Math.min(MOST, to || 0)), ha: ha }; };
        if (crosses(ring)) return out('crossed');
        if (ha > MOST) return out('most', 80);
        const golf = ground ? ground.usable : ha * 0.92, share = ha ? golf / ha : 0;
        // so much of the land is no good that making it larger is no help: another place is
        if (ground && share < 0.35) return out('poor');
        const need = Math.max(WANT, 55 / share);
        if (golf < NONE) return out('no', need);
        if (roundness(ring) < THIN) return out('thin');
        if (golf < SHORT) return out('short', need);
        return ha > ROOMY && golf > 75 ? out('big', 80 / share) : out('yes');
    }

    // an area as text, as the planner's lands are written
    function asText(area) { return JSON.stringify({ format: 'golf-area/1', name: area.name, ring: area.ring.map(function (p) { return [+p[0].toFixed(6), +p[1].toFixed(6)]; }) }); }

    const api = { hectares: hectares, crosses: crosses, tidy: tidy, readyMade: readyMade, resize: resize, moved: moved, middle: middle, roundness: roundness, verdict: verdict, asText: asText, wrap: wrap, NONE: NONE, WANT: WANT, MOST: MOST, MAX_CORNERS: MAX_CORNERS };
    if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.WorldMapCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
