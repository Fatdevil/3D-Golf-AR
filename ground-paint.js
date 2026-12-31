// ================================================================
//  GROUND — the only way to paint the ground (docs/plan-underlag-som-nummer.md)
//  Every call paints the colour on the 4096² canvas (window.pCtx, the texture mapTex) AND writes the surface's number in the map
//  (surface-map.js), which is what the game reads. A shape drawn on the canvas alone would look right and play wrong:
//  tests/test_surface_map.js fails when a file paints past this one. Reading the canvas (getImageData) is free for all.
//
//  Shapes are given in world metres ({x, z}), pictures in canvas pixels. `what` is a surface ('FAIRWAY') or a palette key ('fairwayColor').
//  The number follows the shape's own outline: a blurred edge is only looks. The caller marks mapTex.needsUpdate, as before.
// ================================================================
(function (root) {
    const M = root.SurfaceMap, W = M.SIZE;
    let ctx = null;
    const numbers = new WeakMap();   // a kept picture (ImageData or canvas) -> its numbers: the pair can not come apart

    const size = function () { return root.TERRAIN_SIZE || 600; };
    function px(v) { const S = size(); return ((v + (S / 2)) / S) * W; }
    function toMap(pts) { return pts.map(function (p) { return { x: px(p.x), y: px(p.z) }; }); }
    function trace(c, pts) {
        c.beginPath();
        pts.forEach(function (p, i) { if (i === 0) c.moveTo(p.x, p.y); else c.lineTo(p.x, p.y); });
        c.closePath();
    }
    function code(what, tone) { return M.encode(what, tone, root.CURRENT_BIOME_CONFIG); }
    // colour only, in a clean state. blur: a soft edge in pixels
    function draw(blur, fn) {
        ctx.save();
        ctx.filter = blur > 0 ? 'blur(' + blur + 'px)' : 'none';
        fn(ctx);
        ctx.restore();
    }

    // a filled shape. opts: { blur, tone }
    function fill(poly, what, color, opts) {
        if (!ctx || !poly || poly.length < 3) return;
        const pts = toMap(poly);
        M.fillPolygon(pts, code(what, opts && opts.tone));
        draw(opts && opts.blur, function (c) { trace(c, pts); c.fillStyle = color; c.fill(); });
    }
    // a shape and a band of `reach` metres round it (the rough and the semi-rough round a fairway)
    function ring(poly, reach, what, color) {
        if (!ctx || !poly || poly.length < 3) return;
        const pts = toMap(poly), n = code(what);
        M.strokePath(pts, reach * (W / size()), n, true);
        M.fillPolygon(pts, n);
        draw(0, function (c) {
            trace(c, pts);
            c.lineWidth = reach * 2 * (W / size()); c.lineJoin = 'round';
            c.strokeStyle = color; c.stroke();
            c.fillStyle = color; c.fill();
        });
    }
    // an open line `width` metres wide with round ends (a plate's river)
    function line(points, width, what, color) {
        if (!ctx) return;
        const pts = toMap(points), w = width * (W / size());
        M.strokePath(pts, w / 2, code(what), false);
        draw(0, function (c) {
            c.lineCap = 'round'; c.lineWidth = w; c.strokeStyle = color;
            c.beginPath(); pts.forEach(function (p, i) { if (i) c.lineTo(p.x, p.y); else c.moveTo(p.x, p.y); }); c.stroke();
        });
    }
    function ellipse(x, z, rx, rz, what, color) {
        if (!ctx) return;
        const cx = px(x), cy = px(z), a = Math.max(1, rx * (W / size())), b = Math.max(1, rz * (W / size())), pts = [];
        for (let i = 0; i < 360; i++) { const t = i / 180 * Math.PI; pts.push({ x: cx + Math.cos(t) * a, y: cy + Math.sin(t) * b }); }
        M.fillPolygon(pts, code(what));
        draw(0, function (c) { c.translate(cx, cy); c.beginPath(); c.ellipse(0, 0, a, b, 0, 0, Math.PI * 2); c.fillStyle = color; c.fill(); });
    }
    // looks only (mowing stripes, guide lines): fn draws on the canvas, the surface stays what it was
    function decorate(fn, opts) { if (ctx) draw(opts && opts.blur, fn); }

    // the whole plate as one surface
    function fillAll(what, color) {
        if (!ctx) return;
        M.fill(code(what));
        draw(0, function (c) { c.fillStyle = color; c.fillRect(0, 0, W, W); });
    }
    // All the ground that is one surface becomes another (both palette keys: 'roughColor' to 'linksColor'), soft edges to its neighbours
    // too: the land a new plate starts on takes after the plate before it (collection-build.js)
    function become(from, to) {
        const cfg = root.CURRENT_BIOME_CONFIG || {}, a = code(from), b = code(to), other = {};
        if (!ctx || a === b || !cfg[from] || !cfg[to]) return false;
        other[from] = cfg[to];
        toPalette(cfg, Object.assign({}, cfg, other));
        if (!M.isMade() && !M.isWaiting()) { if (M.at(0, 0) === a) M.fill(b); return true; }
        const d = M.ensure();
        for (let i = 0; i < d.length; i++) if (d[i] === a) d[i] = b;
        M.touch(0, 0, W, W);
        return true;
    }
    // a saved picture of the whole ground, and its numbers as they were saved with it (SurfaceMap.pack). A course from before the numbers
    // (or with numbers that can not be read): its surfaces are guessed from its colours, when something needs them
    function loaded(img, surface) {
        if (!ctx) return;
        ctx.drawImage(img, 0, 0);
        if (!M.unpack(surface)) readColours();
    }
    function readColours() {
        M.later(function (cfg) { return M.guess(function (y, n) { return ctx.getImageData(0, y, W, n).data; }, W, cfg || root.CURRENT_BIOME_CONFIG); });
    }
    // a plate drawn small (n × n, a canvas and the number of each of its pixels, 0: leave the ground) and scaled up without smoothing
    function plate(canvas, codes, n) {
        if (!ctx) return;
        const k = W / n, d = M.ensure();
        M.touch(0, 0, W, W);
        draw(0, function (c) { c.imageSmoothingEnabled = false; c.drawImage(canvas, 0, 0, W, W); });
        for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
            const v = codes[y * n + x];
            if (v) for (let r = 0; r < k; r++) d.fill(v, (y * k + r) * W + x * k, (y * k + r) * W + (x + 1) * k);
        }
    }

    // Water painted on dry ground becomes the land beside it, colour and number, a pixel at a time out from the shore (arcade-water.js
    // dryPaintedWater). cells: per grid cell 0 dry, 1 under water, 2 the water's edge (wetAt(x, z) tells, metres). Only the natural ground
    // spreads (never a green or a fairway), sand no more than a beach's width; what nothing reaches becomes `what`. Returns the pixels changed
    const SPREADS = ['ROUGH', 'SEMI-ROUGH', 'DEEP ROUGH', 'FESCUE', 'SAND', 'WASTE'], BEACH = 2.5, TILE = 256;
    function dryWater(cells, segs, wetAt, what, color) {
        if (!ctx || (!M.isMade() && !M.isWaiting() && M.typeAt(0, 0) !== 'WATER')) return 0;   // one surface all over, and not water
        const d = M.ensure(), WET = M.CODE.WATER, m = size() / W, half = size() / 2, dry = [], cellOf = new Int32Array(W), spreads = new Uint8Array(32);
        SPREADS.forEach(function (s) { spreads[M.CODE[s]] = 1; });
        for (let i = 0; i < W; i++) cellOf[i] = Math.min(segs - 1, Math.floor((i + 0.5) / W * segs));
        let x0 = W, x1 = 0;
        for (let y = 0, i = 0; y < W; y++) for (let x = 0, row = cellOf[y] * segs; x < W; x++, i++) {
            if ((d[i] & 31) !== WET) continue;   // (the low five bits: the surface, without its shade)
            const c = cells[row + cellOf[x]];
            if (c === 1 || (c === 2 && wetAt((x + 0.5) * m - half, (y + 0.5) * m - half))) continue;
            dry.push(i);
            if (x < x0) x0 = x; if (x >= x1) x1 = x + 1;
        }
        if (!dry.length) return 0;
        for (let k = 0; k < dry.length; k++) d[dry[k]] = 0;
        // to: the pixel, from: whose colour and number it takes, far: how many pixels away that is
        const to = [], from = [], far = [], limit = BEACH / m;
        const around = function (p, fn) { const x = p % W; if (x > 0) fn(p - 1); if (x < W - 1) fn(p + 1); if (p >= W) fn(p - W); if (p < W * W - W) fn(p + W); };
        const take = function (p, s, f) { d[p] = d[s]; to.push(p); from.push(s); far.push(f); };
        const shore = [];
        for (let k = 0; k < dry.length; k++) around(dry[k], function (q) { if (d[q] && spreads[d[q] & 31]) shore.push(dry[k], q); });
        // the outermost pixel of the shore is half water in its colour (a soft edge): the colour comes from further in, and that pixel gets it too
        const rim = [], inside = function (p, q) {
            for (let n = 3; n > 0; n--) { const s = q + n * (q - p); if (s >= 0 && s < W * W && Math.abs(s % W - q % W) <= n && d[s] === d[q]) return s; }
            return q;
        };
        for (let k = 0; k < shore.length; k += 2) {
            const s = inside(shore[k], shore[k + 1]);
            if (s !== shore[k + 1]) rim.push(shore[k + 1], s);
            if (!d[shore[k]]) take(shore[k], s, 1);
        }
        for (let k = 0; k < to.length; k++) {
            if ((d[to[k]] & 31) === M.CODE.SAND && far[k] >= limit) continue;
            around(to[k], function (q) { if (!d[q]) take(q, from[k], far[k] + 1); });
        }
        const rest = code(what);
        for (let k = 0; k < dry.length; k++) if (!d[dry[k]]) { d[dry[k]] = rest; to.push(dry[k]); from.push(-1); }
        M.touch(x0, Math.floor(dry[0] / W), x1, Math.floor(dry[dry.length - 1] / W) + 1);
        // the colours, a tile at a time
        const tiles = new Map(), v = parseInt(String(color).replace('#', ''), 16) || 0;
        const tile = function (p) {
            const tx = Math.floor(p % W / TILE), ty = Math.floor(p / W / TILE), key = ty * 64 + tx;
            let t = tiles.get(key);
            if (!t) { t = { x: tx * TILE, y: ty * TILE, img: ctx.getImageData(tx * TILE, ty * TILE, TILE, TILE), changed: false }; tiles.set(key, t); }
            return t;
        };
        const at = function (t, p) { return ((Math.floor(p / W) - t.y) * TILE + p % W - t.x) * 4; };
        for (let k = 0; k < rim.length; k += 2) {
            const t = tile(rim[k]), o = at(t, rim[k]), s = tile(rim[k + 1]), q = at(s, rim[k + 1]);
            for (let c = 0; c < 3; c++) t.img.data[o + c] = s.img.data[q + c];
            t.changed = true;
        }
        for (let k = 0; k < to.length; k++) {
            const t = tile(to[k]), o = at(t, to[k]), a = t.img.data;
            if (from[k] >= 0) { const s = tile(from[k]), q = at(s, from[k]), b = s.img.data; a[o] = b[q]; a[o + 1] = b[q + 1]; a[o + 2] = b[q + 2]; }
            else { a[o] = v >> 16 & 255; a[o + 1] = v >> 8 & 255; a[o + 2] = v & 255; }
            a[o + 3] = 255; t.changed = true;
        }
        tiles.forEach(function (t) { if (t.changed) ctx.putImageData(t.img, t.x, t.y); });
        return dry.length;
    }

    // ---- pictures of the ground, kept with their numbers (the ground under a shape, undo) ----
    function capture(x, y, w, h) {
        const img = ctx.getImageData(x, y, w, h);
        numbers.set(img, M.rect(x, y, w, h));
        return img;
    }
    function numbersOf(img) {
        let n = numbers.get(img);
        if (!n) {   // a picture that was not taken by capture(): its colours say what they can
            const d = img.data;
            n = new Uint8Array(img.width * img.height);
            for (let i = 0; i < n.length; i++) n[i] = M.CODE[root.SurfaceClassifier.classify(d[i * 4], d[i * 4 + 1], d[i * 4 + 2], root.CURRENT_BIOME_CONFIG)];
            numbers.set(img, n);
        }
        return n;
    }
    function put(img, x, y) {
        M.putRect(numbersOf(img), x, y, img.width, img.height);
        ctx.putImageData(img, x, y);
    }
    // ... only inside a shape
    let snap = null;
    function restore(img, x, y, poly) {
        if (!ctx || !poly || poly.length < 3) return;
        const pts = toMap(poly);
        M.putRect(numbersOf(img), x, y, img.width, img.height, { inside: pts });
        if (!snap) snap = root.document.createElement('canvas');
        snap.width = img.width; snap.height = img.height;
        snap.getContext('2d').putImageData(img, 0, 0);
        draw(0, function (c) { trace(c, pts); c.clip(); c.drawImage(snap, x, y); });
    }
    function captureAll() {
        const c = root.document.createElement('canvas');
        c.width = W; c.height = W;
        c.getContext('2d', { willReadFrequently: true }).drawImage(ctx.canvas, 0, 0);
        numbers.set(c, M.keep());
        return c;
    }
    function restoreAll(c) {
        ctx.clearRect(0, 0, W, W);
        ctx.drawImage(c, 0, 0);
        if (numbers.has(c)) M.bring(numbers.get(c)); else readColours();
    }
    // the bytes a kept picture's numbers take (the undo history's budget)
    function bytes(img) { const n = img && numbers.get(img); return n && n.length || 0; }

    // ---- pixels changed by hand ----
    // codes: the new number of each pixel, 0 where the pixel is not changed
    function putEdited(img, x, y, codes) {
        M.putRect(codes, x, y, img.width, img.height, { sparse: true });
        ctx.putImageData(img, x, y);
    }
    // other colours on the same ground
    function recolour(img, x, y) { ctx.putImageData(img, x || 0, y || 0); }
    // the whole ground from one palette to another (a season change), by its numbers (surface-look.js). False when no colour differs
    function toPalette(from, to) {
        if (!ctx) return false;
        const whole = M.isMade() || M.isWaiting(), codes = whole ? M.ensure(from) : M.at(0, 0);   // (a course without numbers: guessed from the colours it is in)
        const STEP = 512;
        for (let y = 0; y < W; y += STEP) {
            const img = ctx.getImageData(0, y, W, STEP);
            if (!root.SurfaceLook.recolour(img.data, whole ? codes.subarray(y * W, (y + STEP) * W) : codes, from, to)) return false;
            ctx.putImageData(img, 0, y);
        }
        return true;
    }
    // ... and a kept picture, in place
    function pictureToPalette(img, from, to) { root.SurfaceLook.recolour(img.data, numbersOf(img), from, to); return img; }

    // ---- the brush ----
    // A soft brush lays its edge on again with every step, so the edge the eye sees grows during a stroke. Its number follows the same sum:
    // how much of the brush's colour each spot has got so far (in cells of `k` pixels), and the spot changes surface when that is half.
    let soft = null, mask = null;
    function beginStroke() { soft = null; }
    // from, to: canvas pixels ({x, y}); opts: { r, hardness 0-1, square, color, what, tone }
    function stroke(from, to, opts) {
        if (!ctx) return;
        const r = opts.r, blur = opts.hardness < 1 ? r * (1 - opts.hardness) * 2 : 0, n = code(opts.what, opts.tone), dot = !!opts.dot;
        const shape = function (c) {
            c.lineJoin = 'round'; c.lineWidth = r * 2;
            c.beginPath();
            if (dot) {
                if (opts.square) c.roundRect(to.x - r, to.y - r, r * 2, r * 2, r * 0.15); else c.arc(to.x, to.y, r, 0, Math.PI * 2);
                c.fill();
            } else {
                c.lineCap = opts.square ? 'butt' : 'round';
                c.moveTo(from.x, from.y); c.lineTo(to.x, to.y); c.stroke();
            }
        };
        if (blur) softNumbers(from, to, r, blur, n, shape);   // its soft edge; the brush itself is filled to the pixel below, soft or not
        if (dot && opts.square) M.fillPolygon(roundedSquare(to, r), n);
        else if (dot) M.fillPolygon(M.capsule(to.x, to.y, to.x, to.y, r), n);
        else if (opts.square) {
            const l = Math.hypot(to.x - from.x, to.y - from.y) || 1, ox = -(to.y - from.y) / l * r, oy = (to.x - from.x) / l * r;
            M.fillPolygon([{ x: from.x + ox, y: from.y + oy }, { x: to.x + ox, y: to.y + oy }, { x: to.x - ox, y: to.y - oy }, { x: from.x - ox, y: from.y - oy }], n);
        } else M.fillPolygon(M.capsule(from.x, from.y, to.x, to.y, r), n);
        draw(0, function (c) {
            c.fillStyle = c.strokeStyle = opts.color;
            if (blur) { c.shadowBlur = blur; c.shadowColor = opts.color; }
            shape(c);
        });
    }
    function roundedSquare(p, r) {
        const q = r * 0.15, pts = [];
        [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]].forEach(function (s) {
            for (let i = 0; i <= 8; i++) { const t = (s[2] + i / 8) * Math.PI / 2; pts.push({ x: p.x + s[0] * (r - q) + Math.cos(t) * q, y: p.y + s[1] * (r - q) + Math.sin(t) * q }); }
        });
        return pts;
    }
    function softNumbers(from, to, r, blur, n, shape) {
        const reach = r + blur * 1.5 + 2;
        if (!soft) {   // cells of 2-32 pixels: a wide soft brush has a wide soft edge
            let k = 2; while (k < 32 && reach * 2 / k > 400) k *= 2;
            soft = { k: k, w: W / k, got: new Uint8Array((W / k) * (W / k)) };
        }
        const k = soft.k, w = soft.w;
        const x0 = Math.max(0, Math.floor((Math.min(from.x, to.x) - reach) / k)), y0 = Math.max(0, Math.floor((Math.min(from.y, to.y) - reach) / k));
        const x1 = Math.min(w, Math.ceil((Math.max(from.x, to.x) + reach) / k)), y1 = Math.min(w, Math.ceil((Math.max(from.y, to.y) + reach) / k));
        const mw = x1 - x0, mh = y1 - y0;
        if (mw < 1 || mh < 1) return;
        if (!mask) mask = root.document.createElement('canvas').getContext('2d', { willReadFrequently: true });
        mask.canvas.width = mw; mask.canvas.height = mh;   // also clears it
        mask.setTransform(1 / k, 0, 0, 1 / k, -x0, -y0);
        mask.shadowBlur = blur / k; mask.shadowColor = '#000';   // (a shadow's blur does not follow the transform)
        shape(mask);
        const a = mask.getImageData(0, 0, mw, mh).data, d = M.ensure();
        M.touch(x0 * k, y0 * k, x1 * k, y1 * k);
        for (let y = 0; y < mh; y++) for (let x = 0; x < mw; x++) {
            const add = a[(y * mw + x) * 4 + 3];
            if (!add) continue;
            const o = (y0 + y) * w + x0 + x, was = soft.got[o], now = Math.min(255, Math.round(255 - (255 - was) * (255 - add) / 255));
            soft.got[o] = now;
            if (now >= 128 && was < 128) for (let j = 0; j < k; j++) { const s = ((y0 + y) * k + j) * W + (x0 + x) * k; d.fill(n, s, s + k); }
        }
    }

    // the surface at a point of the course in metres (without the water, the roads and the edge of the plate: window.localGetTerrainAt has those)
    function typeAt(x, z) { return M.typeAt(px(x), px(z)); }

    root.Ground = {
        typeAt: typeAt,
        open: function (canvasCtx) { ctx = canvasCtx; }, isOpen: function () { return !!ctx; },
        fill: fill, ring: ring, line: line, ellipse: ellipse, decorate: decorate, fillAll: fillAll, become: become, loaded: loaded, plate: plate, dryWater: dryWater,
        capture: capture, put: put, restore: restore, captureAll: captureAll, restoreAll: restoreAll, bytes: bytes,
        putEdited: putEdited, recolour: recolour, toPalette: toPalette, pictureToPalette: pictureToPalette, beginStroke: beginStroke, stroke: stroke
    };
})(window);
