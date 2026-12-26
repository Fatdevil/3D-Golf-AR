/*
 * Painted flowers: where the meadow flowers grow is the course designer's choice, painted with the flower brush in the builder
 * (Objekt > Blommor). A course without painted flowers has none.
 *
 * window.flowerMask: { n: 1024, data: Uint8Array(n * n), painted } over the whole plate (a cell is TERRAIN_SIZE / 1024, ~0.6 m),
 * the same grid as the grass class map: 0 none, 1 mixed, 2-5 one kind (poppy, cornflower, oxeye daisy, buttercup). terrain-shells.js
 * places the flowers from it (on grass only, never on fairway, green, sand or tee).
 * window.FlowerPaint:
 *   paint(x, z, r, value, square)  a disc of radius r m at world x, z (square: a square, r m to each side); value 0 erases. Returns true when a cell changed; the flowers are built
 *                          again only in the chunks the disc touches.
 *   encode() / decode(o)   the mask as runs { n, rle: [value, length, ...] } (null: nothing painted), saved on the first hole
 *                          (hole.flowers) and in the builder's undo states
 *   clear(), count()
 *   kind (1 mixed, 2-5) and erase: the brush's settings (the builder's flower panel)
 */
(function (root) {
    const N = 1024;
    const FM = root.flowerMask && root.flowerMask.n === N ? root.flowerMask : { n: N, data: new Uint8Array(N * N), painted: 0 };
    root.flowerMask = FM;

    function world() { return root.TERRAIN_SIZE || 600; }
    function recount() { let c = 0; const d = FM.data; for (let i = 0; i < d.length; i++) if (d[i]) c++; FM.painted = c; return c; }
    function notify(box) {
        const sh = root._terrainShells;
        if (sh && typeof sh.flowersChanged === 'function') { if (box) sh.flowersChanged(box[0], box[1], box[2], box[3]); else sh.flowersChanged(); }
    }

    function encode() {
        if (!FM.painted) return null;
        const d = FM.data, out = [];
        let v = d[0], len = 1;
        for (let i = 1; i < d.length; i++) {
            if (d[i] === v) { len++; continue; }
            out.push(v, len); v = d[i]; len = 1;
        }
        out.push(v, len);
        return { n: N, rle: out };
    }

    // a saved mask (or null: none); a mask of another size or a broken one is dropped (no flowers rather than flowers in the wrong place)
    function decode(o) {
        FM.data.fill(0);
        if (o && o.n === N && Array.isArray(o.rle)) {
            const d = FM.data, r = o.rle;
            let p = 0;
            for (let i = 0; i + 1 < r.length && p < d.length; i += 2) {
                const v = r[i] | 0, len = Math.max(0, r[i + 1] | 0), end = Math.min(d.length, p + len);
                if (v > 0 && v <= 5) d.fill(v, p, end);
                p = end;
            }
        }
        recount();
        notify(null);
    }

    function paint(x, z, r, value, square) {
        const W = world(), half = W / 2, cell = W / N, v = Math.max(0, Math.min(5, value | 0));
        r = Math.max(0.3, +r || 0);
        if (!isFinite(x) || !isFinite(z)) return false;
        const a0 = Math.max(0, Math.floor((x - r + half) / cell)), a1 = Math.min(N - 1, Math.floor((x + r + half) / cell));
        const b0 = Math.max(0, Math.floor((z - r + half) / cell)), b1 = Math.min(N - 1, Math.floor((z + r + half) / cell));
        const d = FM.data, r2 = r * r;
        let changed = 0, delta = 0;
        for (let b = b0; b <= b1; b++) {
            const cz = (b + 0.5) * cell - half - z;
            for (let a = a0; a <= a1; a++) {
                const cx = (a + 0.5) * cell - half - x;
                if (!square && cx * cx + cz * cz > r2) continue;
                if (square && Math.max(Math.abs(cx), Math.abs(cz)) > r) continue;
                const i = b * N + a, old = d[i];
                if (old === v) continue;
                if (!old) delta++; else if (!v) delta--;
                d[i] = v; changed++;
            }
        }
        if (!changed) return false;
        FM.painted += delta;
        notify([x - r, z - r, x + r, z + r]);
        return true;
    }

    root.FlowerPaint = {
        N: N,
        kind: 1,
        erase: false,
        paint: paint,
        encode: encode,
        decode: decode,
        clear: function () { decode(null); },
        count: function () { return FM.painted; }
    };
    if (typeof module !== 'undefined' && module.exports) module.exports = root.FlowerPaint;
})(typeof window !== 'undefined' ? window : globalThis);
