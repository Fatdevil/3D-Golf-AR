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
        fill: fill, ring: ring, line: line, ellipse: ellipse, decorate: decorate, fillAll: fillAll, loaded: loaded, plate: plate,
        capture: capture, put: put, restore: restore, captureAll: captureAll, restoreAll: restoreAll, bytes: bytes,
        putEdited: putEdited, recolour: recolour, toPalette: toPalette, pictureToPalette: pictureToPalette, beginStroke: beginStroke, stroke: stroke
    };
})(window);
