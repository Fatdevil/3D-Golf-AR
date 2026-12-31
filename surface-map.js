// ================================================================
//  SURFACE MAP — what the painted ground IS, as a number per pixel (docs/plan-underlag-som-nummer.md)
//  The painted canvas (4096², pCtx) is only how the ground looks. This map has the same grid and says which surface each pixel is, so the
//  colours can change without the ball lying differently. One byte per pixel: the surface in the low five bits, its shade (tone) in the
//  high three. The shade is only looks: nothing in the game rules may read it.
//
//  The lie, the ball physics, the grass, the tree brush and the builder's repairs all read it (typeAt), here and on arcade_mobile.html.
//  All painting goes through ground-paint.js (window.Ground), which writes the colour and the number together. It is saved with the course
//  (pack, terrain_heightmap.surface), exactly, while the picture is a JPEG.
//
//  The bytes are not made until something needs them: until then the map is either one surface all over (a new plate) or, for a course
//  saved without numbers, a guess from the picture (`later`), made once when it is first drawn (arcade.html) or a pixel at a time
//  (arcade_mobile.html, which only needs the spots the ball touches).
//
//  This file is plain arithmetic on the bytes (no canvas), so the node tests run it. Exposes window.SurfaceMap and module.exports.
// ================================================================
(function (root) {
    const W = 4096, TONE_SHIFT = 5, TYPE_MASK = 31;
    const Classifier = typeof module !== 'undefined' && module.exports ? require('./arcade-surface.js') : root.SurfaceClassifier;

    // THE NUMBERS ARE SAVED WITH THE COURSES: one never changes its meaning, a new surface takes the next free one (at
    // most 31). 0 is "not set" and reads as rough. The same numbers as SurfaceClassifier.TYPES (tests/test_surface_map.js holds both).
    const CODE = { 'ROUGH': 1, 'SAND': 2, 'WASTE': 3, 'GREEN': 4, 'TEE': 5, 'FOREGREEN': 6, 'OB': 7, 'WATER': 8, 'FAIRWAY': 9, 'SEMI-ROUGH': 10, 'DEEP ROUGH': 11, 'FESCUE': 12 };
    const NAME = ['ROUGH'];
    for (const k in CODE) NAME[CODE[k]] = k;
    // the palette's keys (arcade-biomes.js) and the paint tool's names: 'fescue' is the DEEP ROUGH, 'links' the links FESCUE
    const KEY = { ob: 'OB', bunker: 'SAND', waste: 'WASTE', tee: 'TEE', green: 'GREEN', foregreen: 'FOREGREEN', fairway: 'FAIRWAY', semi: 'SEMI-ROUGH',
        rough: 'ROUGH', fescue: 'DEEP ROUGH', links: 'FESCUE', water: 'WATER', ocean: 'WATER' };
    const TONE_FREE = 7;   // a colour of the builder's own (1-5: the ready-made shades of delivery 3b)

    // The surface meant by a name ('FAIRWAY'), a palette key ('fairwayColor', 'fairway') or, when nothing better is known, a colour ('#79b84f')
    function typeOf(what, cfg) {
        if (CODE[what]) return what;
        const k = String(what || '').replace(/Color$/, '');
        if (KEY[k]) return KEY[k];
        const m = /^#?([0-9a-f]{6})$/i.exec(k);
        if (!m) return 'ROUGH';
        const v = parseInt(m[1], 16);
        return Classifier.classify(v >> 16 & 255, v >> 8 & 255, v & 255, cfg);
    }
    function encode(what, tone, cfg) { return CODE[typeOf(what, cfg)] | ((tone || 0) & 7) << TONE_SHIFT; }

    // ---- the bytes ----
    let data = null, uniform = CODE.ROUGH, reader = null, one = null;
    // the box of pixels changed since it was last asked for (surface-look.js keeps the shader's texture up to date with it)
    let cx0 = 0, cy0 = 0, cx1 = W, cy1 = W;
    function touch(x0, y0, x1, y1) { if (x0 < cx0) cx0 = Math.max(0, x0); if (y0 < cy0) cy0 = Math.max(0, y0); if (x1 > cx1) cx1 = Math.min(W, x1); if (y1 > cy1) cy1 = Math.min(W, y1); }
    function touchAll() { cx0 = cy0 = 0; cx1 = cy1 = W; }
    function takeChanges() {
        if (cx1 <= cx0 || cy1 <= cy0) return null;
        const c = { x0: cx0, y0: cy0, x1: cx1, y1: cy1 };
        cx0 = cy0 = W; cx1 = cy1 = 0;
        return c;
    }
    // cfg: the palette the picture is in, when that is not the course's present one (a season change under way)
    function ensure(cfg) {
        if (data) return data;
        data = reader ? reader(cfg) : new Uint8Array(W * W).fill(uniform);
        reader = one = null; touchAll();
        return data;
    }
    function fill(code) { data = reader = one = null; uniform = code; touchAll(); }
    // the whole map for an undo step, and back: one number when the plate is one surface, else a copy of the bytes
    function keep() { return data || reader ? ensure().slice() : uniform; }
    function bring(kept) { if (typeof kept === 'number') fill(kept); else { data = kept.slice(); reader = one = null; touchAll(); } }
    // the whole picture was replaced (a course saved without numbers): read(palette or nothing) gives all of them, the first time something
    // needs them all. pixel(x, y) gives the surface of one pixel, for a page that needs no more than the spots the ball touches
    // (arcade_mobile.html). It may answer nothing: then all are read.
    function later(read, pixel) { data = null; reader = read; one = pixel || null; touchAll(); }

    function at(px, py) {
        const x = px < 0 ? 0 : px >= W ? W - 1 : Math.floor(px), y = py < 0 ? 0 : py >= W ? W - 1 : Math.floor(py);
        if (data) return data[y * W + x];
        const guessed = one && one(x, y);
        if (guessed) return CODE[guessed];
        return reader ? ensure()[y * W + x] : uniform;
    }

    // is this surface anywhere on the plate? Every pixel is asked (about 20 ms when the answer is no): a strip can be a metre wide
    function contains(type) {
        const c = CODE[type];
        if (!data && !reader) return (uniform & TYPE_MASK) === c;
        const d = ensure();
        for (let i = 0; i < d.length; i++) if ((d[i] & TYPE_MASK) === c) return true;
        return false;
    }

    // ---- saved with the course: exact, and small ----
    // Each byte against the one above it (the same almost everywhere: 0), equal ones in a row counted. 's1:<base64>' holds the runs, each a
    // number (7 bits a byte, low first) = length * 2, + 1 when the difference is not 0, and then the difference. A plate that is one surface
    // is 's1c:<code>'. One hole 18 kB, a links plate with patchy fescue ~280 kB (docs/plan-underlag-som-nummer.md).
    const PACKED = 's1:', PACKED_ONE = 's1c:', N = W * W;
    function base64() { return typeof module !== 'undefined' && module.exports ? require('./heightmap-codec.js') : root.HeightmapCodec; }
    function pack() {
        if (!data && !reader) return PACKED_ONE + uniform;
        return packed(ensure());
    }
    // any map's numbers (W * W of them) in the same form (plate-neighbours.js)
    function packed(d) {
        let out = new Uint8Array(1 << 16), o = 0;
        for (let i = 0; i < N;) {
            const v = i < W ? d[i] : d[i] ^ d[i - W];
            let j = i + 1;
            while (j < N && (j < W ? d[j] : d[j] ^ d[j - W]) === v) j++;
            if (o + 8 > out.length) { const more = new Uint8Array(out.length * 2); more.set(out); out = more; }
            let n = (j - i) * 2 + (v ? 1 : 0);
            while (n > 127) { out[o++] = n & 127 | 128; n >>>= 7; }
            out[o++] = n;
            if (v) out[o++] = v;
            i = j;
        }
        return PACKED + base64().toBase64(out.subarray(0, o));
    }
    // back again: true, or false (and nothing changed) when s is not a whole map
    function unpack(s) {
        const d = decode(s);
        if (d === null) return false;
        if (typeof d === 'number') fill(d); else { data = d; reader = one = null; touchAll(); }
        return true;
    }
    // Which of `types` there is most of in a saved map (another course's): its name, or null when s is not a map or has none of them
    function mostOf(s, types) {
        const d = decode(s), n = new Float64Array(32);
        if (d === null) return null;
        if (typeof d === 'number') n[d & TYPE_MASK] = 1; else for (let i = 0; i < N; i += 7) n[d[i] & TYPE_MASK]++;   // every 7th is plenty
        return types.reduce(function (best, t) { return n[CODE[t]] > (best ? n[CODE[best]] : 0) ? t : best; }, null);
    }
    // a saved map's numbers: one number (a plate that is one surface), all of them, or null
    function decode(s) {
        if (typeof s !== 'string') return null;
        if (s.indexOf(PACKED_ONE) === 0) {
            const c = parseInt(s.slice(PACKED_ONE.length), 10);
            return c > 0 && c < 256 ? c : null;
        }
        if (s.indexOf(PACKED) !== 0) return null;
        let b;
        try { b = base64().fromBase64(s.slice(PACKED.length)); } catch (e) { return null; }
        const d = new Uint8Array(N);
        let i = 0, o = 0;
        while (o < b.length) {
            let n = 0, shift = 0, c;
            do { c = b[o++]; n += (c & 127) * Math.pow(2, shift); shift += 7; } while (c & 128 && o < b.length && shift < 35);
            const v = n & 1 ? b[o++] : 0, end = i + Math.floor(n / 2);
            if (end === i || end > N || v === undefined) return null;
            if (v) for (; i < end; i++) d[i] = i < W ? v : d[i - W] ^ v;
            else {
                if (i < W) i = Math.min(end, W);   // the first row stands against nothing
                while (i < end) { const k = Math.min(W, end - i); d.copyWithin(i, i - W, i - W + k); i += k; }
            }
        }
        return i === N ? d : null;
    }

    // ---- shapes: the pixels whose middle lies inside, a row at a time (the same half-covered rule the eye reads an edge by) ----
    // pts: [{x, y}] in pixels, closed by itself. emit(y, from, to) gets each run of pixels, `to` not included. Winding as canvas fill().
    function spans(pts, emit) {
        let lo = Infinity, hi = -Infinity;
        for (let i = 0; i < pts.length; i++) { const y = pts[i].y; if (y < lo) lo = y; if (y > hi) hi = y; }
        const y0 = Math.max(0, Math.ceil(lo - 0.5)), y1 = Math.min(W, Math.ceil(hi - 0.5));
        if (!(y1 > y0)) return;
        const rows = [];
        for (let i = 0; i < pts.length; i++) {
            const a = pts[i], b = pts[(i + 1) % pts.length];
            if (a.y === b.y) continue;
            const down = a.y < b.y, t = down ? a : b, u = down ? b : a, k = (u.x - t.x) / (u.y - t.y);
            const e = Math.min(y1, Math.ceil(u.y - 0.5));
            for (let y = Math.max(y0, Math.ceil(t.y - 0.5)); y < e; y++) (rows[y - y0] || (rows[y - y0] = [])).push([t.x + (y + 0.5 - t.y) * k, down ? 1 : -1]);
        }
        for (let r = 0; r < rows.length; r++) {
            const row = rows[r];
            if (!row) continue;
            row.sort(function (p, q) { return p[0] - q[0]; });
            let wind = 0, from = 0;
            for (let i = 0; i < row.length; i++) {
                const was = wind;
                wind += row[i][1];
                if (!was && wind) from = row[i][0];
                else if (was && !wind) {
                    const x0 = Math.max(0, Math.ceil(from - 0.5)), x1 = Math.min(W, Math.ceil(row[i][0] - 0.5));
                    if (x1 > x0) emit(y0 + r, x0, x1);
                }
            }
        }
    }
    // a thick line with round ends (canvas stroke, lineCap round), r: half its width
    function capsule(ax, ay, bx, by, r) {
        const n = Math.max(16, Math.min(256, Math.ceil(r * 2))), dir = Math.atan2(by - ay, bx - ax), pts = [];
        for (let i = 0; i <= n; i++) { const t = dir + Math.PI / 2 + i / n * Math.PI; pts.push({ x: ax + Math.cos(t) * r, y: ay + Math.sin(t) * r }); }
        for (let i = 0; i <= n; i++) { const t = dir - Math.PI / 2 + i / n * Math.PI; pts.push({ x: bx + Math.cos(t) * r, y: by + Math.sin(t) * r }); }
        return pts;
    }
    function fillPolygon(pts, code) { const d = ensure(); spans(pts, function (y, a, b) { d.fill(code, y * W + a, y * W + b); touch(a, y, b, y + 1); }); }
    // a thick line through the points with round joins; closed: back to the first one
    function strokePath(pts, r, code, closed) {
        const n = pts.length;
        for (let i = 0; i < (closed ? n : n - 1); i++) { const a = pts[i], b = pts[(i + 1) % n]; fillPolygon(capsule(a.x, a.y, b.x, b.y, r), code); }
    }

    // ---- rectangles of numbers (kept with the pictures of the ground: undo, the ground under a shape) ----
    function rect(x, y, w, h) {
        const d = ensure(), out = new Uint8Array(w * h);
        const x0 = Math.max(0, x), x1 = Math.min(W, x + w);
        if (x1 > x0) for (let r = Math.max(0, -y); r < h && y + r < W; r++) out.set(d.subarray((y + r) * W + x0, (y + r) * W + x1), r * w + x0 - x);
        return out;
    }
    // put a rectangle back: whole, only where src is set (0 = leave it: `sparse`), or only inside a shape (pts, in map pixels)
    function putRect(src, x, y, w, h, opts) {
        const d = ensure(), pts = opts && opts.inside, sparse = opts && opts.sparse;
        const run = function (py, a, b) {
            if (py < y || py >= y + h) return;
            a = Math.max(a, x, 0); b = Math.min(b, x + w, W);
            if (b <= a) return;
            touch(a, py, b, py + 1);
            const o = (py - y) * w - x;
            if (sparse) { for (let i = a; i < b; i++) if (src[o + i]) d[py * W + i] = src[o + i]; }
            else d.set(src.subarray(o + a, o + b), py * W + a);
        };
        if (pts) spans(pts, run); else for (let py = Math.max(0, y); py < Math.min(W, y + h); py++) run(py, 0, W);
    }

    // ---- the guess from the colours: once, for a course saved without numbers ----
    // Exactly what a pixel at a time gives (SurfaceClassifier.createClassMap codeAt: the nearest palette colour, the most common type in the
    // 3 × 3 pixels around, and a 9 × 9 square that tells tee from fairway), for every pixel at once and much faster.
    // rows(y, n) gives the RGBA bytes of n rows from y.
    function guess(rows, size, cfg) {
        const raw = new Uint8Array(size * size), known = new Map(), STEP = Math.min(256, size);
        for (let y = 0; y < size; y += STEP) {
            const n = Math.min(STEP, size - y), px = rows(y, n);
            let lastKey = -1, last = 0;
            for (let i = 0, o = y * size, e = o + n * size; o < e; i += 4, o++) {
                const key = px[i] << 16 | px[i + 1] << 8 | px[i + 2];
                if (key !== lastKey) {
                    lastKey = key; last = known.get(key);
                    if (last === undefined) { last = CODE[Classifier.classify(px[i], px[i + 1], px[i + 2], cfg)]; known.set(key, last); }
                }
                raw[o] = last;
            }
        }
        return smooth(raw, size);
    }
    function smooth(raw, size) {
        const TEE = CODE.TEE, FAIRWAY = CODE.FAIRWAY, REACH = 4;
        const out = new Uint8Array(raw), counts = new Uint8Array(32), win = new Uint8Array(9);
        const teeOrFairway = function (cx, cy) {
            const xa = Math.max(0, cx - REACH), xb = Math.min(size - 1, cx + REACH), ya = Math.max(0, cy - REACH), yb = Math.min(size - 1, cy + REACH);
            let tee = 0, fw = 0;
            for (let y = ya; y <= yb; y++) for (let o = y * size + xa, e = y * size + xb; o <= e; o++) { if (raw[o] === TEE) tee++; else if (raw[o] === FAIRWAY) fw++; }
            return tee > fw ? TEE : FAIRWAY;
        };
        for (let y = 0; y < size; y++) {
            const r1 = y * size, r0 = y > 0 ? r1 - size : r1, r2 = y < size - 1 ? r1 + size : r1;
            for (let x = 0; x < size; x++) {
                const a = x > 0 ? x - 1 : 0, b = x < size - 1 ? x + 1 : x, c = raw[r1 + x];
                if (raw[r0 + a] === c && raw[r0 + x] === c && raw[r0 + b] === c && raw[r1 + a] === c && raw[r1 + b] === c && raw[r2 + a] === c && raw[r2 + x] === c && raw[r2 + b] === c) {
                    if (c === TEE) out[r1 + x] = teeOrFairway(x, y);
                    continue;
                }
                win[0] = raw[r0 + a]; win[1] = raw[r0 + x]; win[2] = raw[r0 + b]; win[3] = raw[r1 + a]; win[4] = c; win[5] = raw[r1 + b]; win[6] = raw[r2 + a]; win[7] = raw[r2 + x]; win[8] = raw[r2 + b];
                counts.fill(0);
                let max = 0, best = c;
                for (let k = 0; k < 9; k++) { const v = ++counts[win[k]]; if (v > max) max = v; }
                for (let k = 0; k < 9; k++) if (k !== 4 && win[k] !== c && counts[win[k]] === max) { best = win[k]; break; }   // a tie goes to a neighbour
                out[r1 + x] = best === TEE || (best === FAIRWAY && counts[TEE] > 0) ? teeOrFairway(x, y) : best;
            }
        }
        return out;
    }

    const api = {
        SIZE: W, CODE: CODE, TONE_FREE: TONE_FREE, typeOf: typeOf, encode: encode,
        typeOfCode: function (c) { return NAME[c & TYPE_MASK] || 'ROUGH'; }, toneOfCode: function (c) { return c >> TONE_SHIFT; },
        // by pixel of the painted map
        at: at, typeAt: function (px, py) { return api.typeOfCode(at(px, py)); },
        toneAt: function (px, py) { return api.toneOfCode(at(px, py)); },
        contains: contains, ensure: ensure, isMade: function () { return !!data; }, isWaiting: function () { return !data && !!(reader || one); }, fill: fill, later: later, keep: keep, bring: bring, pack: pack, packed: packed, decode: decode, unpack: unpack, mostOf: mostOf, touch: touch, takeChanges: takeChanges,
        spans: spans, capsule: capsule, fillPolygon: fillPolygon, strokePath: strokePath, rect: rect, putRect: putRect, guess: guess
    };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SurfaceMap = api;
})(typeof window !== 'undefined' ? window : null);
