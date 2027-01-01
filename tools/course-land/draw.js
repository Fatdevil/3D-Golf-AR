// The map of a piece of ground seen from above, as an SVG: the land in the game's painted colours with its hills shaded, and a planned course
// on it (route-core.js). Used by plan.js, and by the trial page (page/app.js), which draws the ground on a canvas.
(function (root) {
    'use strict';
// an RGB picture as a PNG data link
function png(w, h, rgb) {
    const crcT = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcT[n] = c >>> 0; }
    const zlib = require('zlib'), chunk = function (type, body) {
        const b = Buffer.concat([Buffer.from(type, 'latin1'), body]), o = Buffer.alloc(b.length + 8); let c = 0xffffffff;
        for (let i = 0; i < b.length; i++) c = crcT[(c ^ b[i]) & 255] ^ (c >>> 8);
        o.writeUInt32BE(body.length, 0); b.copy(o, 4); o.writeUInt32BE((c ^ 0xffffffff) >>> 0, b.length + 4); return o;
    };
    const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
    const raw = Buffer.alloc((w * 3 + 1) * h);
    for (let y = 0; y < h; y++) rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3);
    return 'data:image/png;base64,' + Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]).toString('base64');
}
const COL = { forest: [92, 128, 78], open: [150, 172, 104], farm: [196, 186, 122], sand: [222, 204, 158], water: [92, 150, 178], wet: [134, 150, 110], town: [178, 178, 156], road: [214, 206, 190], track: [122, 140, 98], building: [150, 96, 84] };
// the land (land-core.js) as a picture, north up, two pixels a cell
function pixels(land) {
    const C = land.C, w = land.w, h = land.h, Z = 2, W = w * Z, H = h * Z, out = new Uint8Array(W * H * 3), kind = {};
    kind[C.FOREST] = COL.forest; kind[C.UNKNOWN] = COL.forest; kind[C.FARM] = COL.farm; kind[C.SAND] = COL.sand; kind[C.WATER] = COL.water; kind[C.SEA] = COL.water; kind[C.TOWN] = COL.town; kind[C.ROAD] = COL.road; kind[C.BUILDING] = COL.building;
    const s = land.step / Z;
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
        const x = land.x0 + (i + 0.5) * s, y = land.y0 + (H - j - 0.5) * s, k = land.index(x, y);
        const track = land.cls[k] === C.ROAD && !land.road[k];   // a track in the woods: shown faintly, it can be moved
        let c = track ? COL.track : land.wet[k] && land.cls[k] !== C.WATER ? COL.wet : (kind[land.cls[k]] || COL.open), f = 1;
        if (!land.water[k]) { const gx = land.heightAt(x + 6, y) - land.heightAt(x - 6, y), gy = land.heightAt(x, y + 6) - land.heightAt(x, y - 6); f = Math.max(0.72, Math.min(1.25, 1 + (gx - gy) * 0.13)); }
        if (!land.inside[k]) { const g = (c[0] + c[1] + c[2]) / 3; c = c.map(function (v) { return v * 0.45 + g * 0.2 + 82; }); }
        for (let q = 0; q < 3; q++) out[(j * W + i) * 3 + q] = Math.max(0, Math.min(255, Math.round(c[q] * f)));
    }
    return { W: W, H: H, rgb: out };
}
function ground(land) { const p = pixels(land); return { url: png(p.W, p.H, Buffer.from(p.rgb)), w: land.w * land.step, h: land.h * land.step }; }

// the water alone, to lie on top of the fairways: one path of the cells' rows (a fairway over a pond stops at its edge)
function water(land) {
    const w = land.w, h = land.h, s = land.step; let d = '';
    for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
        if (!land.water[r * w + c]) continue; let e = c; while (e < w && land.water[r * w + e]) e++;
        d += 'M' + c * s + ' ' + (h - 1 - r) * s + 'h' + (e - c) * s + 'v' + (s + 0.3) + 'h' + -(e - c) * s + 'z'; c = e;
    }
    return '<path d="' + d + '" fill="rgb(' + COL.water.join() + ')"/>';
}
const esc = function (s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;'); };

// a course on its land as an SVG picture `width` pixels wide. o: { land, back (ground), detail (route-core.js detail, one a hole), course, bad (route-core.js check) }
function map(o, width) {
    const land = o.land, g = o.back, b = frame(land), x0 = b[0], y0 = b[1], x1 = x0 + b[2], y1 = y0 + b[3], L = layers(o);
    let s = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="' + b.join(' ') + '" width="' + width + '" height="' + Math.round(width * b[3] / b[2]) + '" font-family="sans-serif">';
    s += '<image href="' + g.url + '" width="' + g.w + '" height="' + g.h + '"/>' + L.under + water(land) + L.over + labels(o, 1);
    // 100 metres
    const sx = x1 - 135, sy = y1 - 24; s += '<path d="M' + sx + ' ' + sy + 'h100" stroke="#fff" stroke-width="5"/><text x="' + (sx + 50) + '" y="' + (sy - 9) + '" font-size="15" font-weight="700" fill="#fff" text-anchor="middle">100 m</text>';
    s += '<text x="' + (x0 + 10) + '" y="' + (y1 - 10) + '" font-size="10" fill="#fff">© OpenStreetMap contributors</text>';
    return s + '</svg>';
}
// the part of the land's picture that is shown: the boundary with 40 m round it [x, y, width, height], y down from the picture's top
function frame(land) {
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; land.ring.forEach(function (p) { const x = p.x - land.x0, y = land.y0 + land.h * land.step - p.y; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); });
    return [x0 - 40, y0 - 40, x1 - x0 + 80, y1 - y0 + 80].map(Math.round);
}
// the holes' numbers by their tees and the clubhouse, z times their size (12 m round)
function labels(o, z) {
    const land = o.land, top = land.y0 + land.h * land.step, X = function (x) { return (x - land.x0).toFixed(1); }, Y = function (y) { return (top - y).toFixed(1); }, H = o.course.holes; let s = '';
    H.forEach(function (h, i) {
        const p = h.pts, a = Math.atan2(p[3] - p[1], p[2] - p[0]), x = p[0] - Math.cos(a) * (5 + 12 * z), y = p[1] - Math.sin(a) * (5 + 12 * z);
        s += '<circle cx="' + X(x) + '" cy="' + Y(y) + '" r="' + 12 * z + '" fill="' + ({ 3: '#c8503c', 4: '#24402f', 5: '#2b5d8c' }[h.par] || '#444') + '" stroke="#fff" stroke-width="' + 1.8 * z + '"/><text x="' + X(x) + '" y="' + (+Y(y) + 4.7 * z).toFixed(1) + '" font-size="' + 13.5 * z + '" font-weight="700" fill="#fff" text-anchor="middle">' + (h.name != null ? h.name : i + 1) + '</text>';
    });
    if (o.course.club) s += '<g transform="translate(' + X(o.course.club.x) + ',' + Y(o.course.club.y) + ') scale(' + z + ')"><rect x="-15" y="-10" width="30" height="20" fill="#fff" stroke="#6b3a2c" stroke-width="2"/><path d="M-19-9L0-21L19-9z" fill="#a34f3a"/><text y="6" font-size="10" text-anchor="middle" font-weight="700" fill="#6b3a2c">' + (o.house || 'HUS') + '</text></g>';
    return s;
}
// a course as SVG text in the land's picture (metres from its top left corner): what lies under the water and what lies over it
function layers(o) {
    const land = o.land, top = land.y0 + land.h * land.step, X = function (x) { return (x - land.x0).toFixed(1); }, Y = function (y) { return (top - y).toFixed(1); };
    const pts = function (r) { return r.map(function (p) { return X(p.x) + ',' + Y(p.y); }).join(' '); }, poly = function (r, at) { return '<polygon points="' + pts(r) + '" ' + at + '/>'; };
    let s = '';
    const H = o.course.holes, D = o.detail, line = function (a, b) { return '<line x1="' + X(a[0]) + '" y1="' + Y(a[1]) + '" x2="' + X(b[0]) + '" y2="' + Y(b[1]) + '" '; };
    // the clearing in the woods, then the fairways, then the water over them
    D.forEach(function (d) { const l = []; for (let i = 0; i < d.line.length; i += 2) l.push({ x: d.line[i], y: d.line[i + 1] }); s += '<polyline points="' + pts(l) + '" fill="none" stroke="#7fa35f" stroke-width="44" stroke-linecap="round" stroke-linejoin="round" stroke-opacity=".8"/>'; });
    D.forEach(function (d) { if (d.fairway.length) s += poly(d.fairway, 'fill="#a9d06c" stroke="#8db955" stroke-width="1.5"'); });
    const under = s; s = '';
    (o.ponds || []).forEach(function (p) { s += poly(p.ring, 'fill="rgb(' + COL.water.join() + ')" stroke="#4d8199" stroke-width="1.5"'); });
    D.forEach(function (d) { d.bunkers.forEach(function (b) { if ((o.ponds || []).some(function (q) { return b.some(function (c) { return Math.hypot(c.x - q.x, c.y - q.y) < q.r * 1.4; }); })) return; s += poly(b, 'fill="#f0dfb0" stroke="#c9b27a" stroke-width="1"'); }); s += poly(d.green, 'fill="#d6f08c" stroke="#5f8f3a" stroke-width="1.5"'); });
    s += '<polygon points="' + pts(land.ring) + '" fill="none" stroke="#fff" stroke-width="2.5" stroke-dasharray="11 8"/>';
    // the walks
    const C = o.course.club ? [o.course.club.x, o.course.club.y] : null;
    if (o.walks !== false && C) H.forEach(function (h, i) {
        const q = i % 9 === 0 ? C : H[i - 1].pts.slice(-2), st = 'stroke="#fff" stroke-width="2.4" stroke-dasharray="2 6" stroke-linecap="round"/>';
        s += line(q, h.pts) + st; if (i % 9 === 8) s += line(h.pts.slice(-2), C) + st;
    });
    // the line of play with its arrow, the tees, the landing places, the flag
    H.forEach(function (h, i) {
        const p = h.pts, e = p.length, l = []; for (let k = 0; k < D[i].line.length; k += 2) l.push({ x: D[i].line[k], y: D[i].line[k + 1] });
        s += '<polyline points="' + pts(l) + '" fill="none" stroke="#fff" stroke-width="1.6" stroke-opacity=".85"/>';
        const m = l[l.length - 1], a = Math.atan2(p[e - 1] - p[e - 3], p[e - 2] - p[e - 4]), ax = m.x - Math.cos(a) * 24, ay = m.y - Math.sin(a) * 24, w = 5.5;
        s += poly([{ x: ax + Math.cos(a) * 9, y: ay + Math.sin(a) * 9 }, { x: ax - Math.sin(a) * w, y: ay + Math.cos(a) * w }, { x: ax + Math.sin(a) * w, y: ay - Math.cos(a) * w }], 'fill="#fff"');
        D[i].tees.forEach(function (t) { const c = Math.cos(t.a), n = Math.sin(t.a), k = function (u, v) { return { x: t.x + u * c - v * n, y: t.y + u * n + v * c }; }; s += poly([k(-5, -3.5), k(5, -3.5), k(5, 3.5), k(-5, 3.5)], 'fill="#cfe88f" stroke="#4c7431" stroke-width="1"'); });
        D[i].landings.forEach(function (c) { s += '<circle cx="' + X(c.x) + '" cy="' + Y(c.y) + '" r="7" fill="none" stroke="#fff" stroke-width="1.6"/>'; });
        s += '<circle cx="' + X(m.x) + '" cy="' + Y(m.y) + '" r="2.6" fill="#d5303a"/>';
    });
    (o.bad || []).forEach(function (b) { if (!b.hole) return; const p = H[b.hole - 1].pts; s += '<circle cx="' + X(p[0]) + '" cy="' + Y(p[1]) + '" r="26" fill="none" stroke="#f33" stroke-width="4"><title>' + esc(b.rule) + '</title></circle>'; });
    return { under: under, over: s };
}
const api = { png: png, pixels: pixels, ground: ground, water: water, frame: frame, labels: labels, layers: layers, map: map, COL: COL };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
else root.CourseDraw = api;
})(typeof window !== 'undefined' ? window : globalThis);
