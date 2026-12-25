// ================================================================
//  GROUND DRYNESS (prototype) - where the grass dries out and where it stays lush, from the ground itself:
//    crests and rises dry (the water runs off), hollows and the banks of water stay lush, slopes toward the noon sun (south, +z) dry and
//    those away from it stay green. Noise only makes the edges uneven. Ground painted in a shade of its own is left alone.
//  One map over the plate (512 x 512, 0.5 = as the surface is), read by the ground's shader and by the tufts when they are placed.
//  Only looks: nothing in the rules reads it. Off until GroundDryness.rebuild() is called.
// ================================================================
(function (root) {
    const N = 512, G = 256;
    const uniforms = { uDryMap: { value: null }, uDryOn: { value: 0 } };
    let map = null;
    const cl = function (v, a, b) { return v < a ? a : v > b ? b : v; };
    function hash(x, z) { let h = Math.imul(x | 0, 374761393) ^ Math.imul(z | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
    function noise(x, z) { const i = Math.floor(x), j = Math.floor(z); let u = x - i, v = z - j; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
        return (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v) + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v; }
    function blur(src, r) {   // two box passes each way
        let a = Float32Array.from(src);
        for (let pass = 0; pass < 2; pass++) for (let dir = 0; dir < 2; dir++) {
            const b = new Float32Array(G * G), s = dir ? G : 1, t = dir ? 1 : G;
            for (let l = 0; l < G; l++) { let sum = 0; const at = function (i) { return a[l * t + cl(i, 0, G - 1) * s]; };
                for (let i = -r; i <= r; i++) sum += at(i);
                for (let i = 0; i < G; i++) { b[l * t + i * s] = sum / (2 * r + 1); sum += at(i + r + 1) - at(i - r); } }
            a = b;
        }
        return a;
    }
    function rebuild(opts) {
        const o = Object.assign({ height: 0.55, sun: 0.55, water: 1, noise: 0.3 }, opts || {}), size = root.TERRAIN_SIZE || 600, c = size / G, h = new Float32Array(G * G);
        for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) h[j * G + i] = root.getTerrainHeight((i + 0.5) * c - size / 2, (j + 0.5) * c - size / 2);
        const s = blur(h, 1), near = blur(h, Math.round(9 / c)), far = blur(h, Math.round(24 / c)), wet = new Float32Array(G * G);
        for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) { const w = root.waterSampleAt && root.waterSampleAt((i + 0.5) * c - size / 2, (j + 0.5) * c - size / 2); wet[j * G + i] = w && w.wet ? 1 : 0; }
        const bank = blur(wet, Math.round(7 / c)), d = new Float32Array(G * G);
        for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
            const k = j * G + i, up = Math.max(0, j - 1), dn = Math.min(G - 1, j + 1), south = (s[up * G + i] - s[dn * G + i]) / ((dn - up) * c);   // falls toward +z
            d[k] = o.height * (0.6 * cl((s[k] - far[k]) / 2.2, -1, 1) + 0.4 * cl((s[k] - near[k]) / 0.8, -1, 1)) + o.sun * cl(south / 0.28, -1, 1) - o.water * Math.min(1, bank[k] * 3);
        }
        map = map || new Uint8Array(N * N);
        const SM = root.SurfaceMap, m = size / N, px = SM ? SM.SIZE / N : 0;
        for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
            const x = (i + 0.5) * m, z = (j + 0.5) * m, gx = cl(x / c - 0.5, 0, G - 1.001), gz = cl(z / c - 0.5, 0, G - 1.001), a = Math.floor(gx), b = Math.floor(gz), u = gx - a, v = gz - b, k = b * G + a;
            let f = (d[k] * (1 - u) + d[k + 1] * u) * (1 - v) + (d[k + G] * (1 - u) + d[k + G + 1] * u) * v;
            f += o.noise * ((noise(x * 0.045, z * 0.045) - 0.5) * 1.1 + (noise(x * 0.17 + 9, z * 0.17) - 0.5) * 0.7 + (noise(x * 0.5, z * 0.5 + 5) - 0.5) * 0.35);
            if (SM && SM.toneAt(Math.floor((i + 0.5) * px), Math.floor((j + 0.5) * px))) f = 0;
            const e = cl(Math.min(x, z, size - x, size - z) / 15, 0, 1);
            map[j * N + i] = Math.round(cl(0.5 + 0.5 * f * e, 0, 1) * 255);
        }
        const T = root.THREE;
        if (!uniforms.uDryMap.value) { uniforms.uDryMap.value = new T.DataTexture(map, N, N, T.LuminanceFormat); uniforms.uDryMap.value.magFilter = uniforms.uDryMap.value.minFilter = T.LinearFilter; }
        uniforms.uDryMap.value.needsUpdate = true;
        uniforms.uDryOn.value = 1;
    }
    const st = function (a, b, x) { const t = cl((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
    // the step a colour (0-1) takes at a spot, the same as in the ground's shader: toward straw where it is dry, darker and cooler where it is lush
    function step(r, g, b, x, z) {
        if (!map || !uniforms.uDryOn.value) return null;
        const m = (root.TERRAIN_SIZE || 600) / N, i = cl(Math.floor(x / m + N / 2), 0, N - 1), j = cl(Math.floor(z / m + N / 2), 0, N - 1), f = map[j * N + i] / 255;
        const snow = st(0.75, 0.88, Math.min(r, g, b)), l = 0.299 * r + 0.587 * g + 0.114 * b;
        const dry = (st(0.62, 0.66, f) + st(0.74, 0.78, f)) * 0.35 * (1 - snow), lush = (st(0.38, 0.34, f) + st(0.26, 0.22, f)) * 0.5;
        if (!dry && !lush) return null;
        const go = function (c, straw, cool) { return (c + (l * straw - c) * dry) * (1 + (cool - 1) * lush) - c; };
        return [go(r, 1.36, 0.72), go(g, 1.27, 0.9), go(b, 0.58, 0.84)];
    }
    root.GroundDryness = { uniforms: uniforms, rebuild: rebuild, step: step, off: function () { uniforms.uDryOn.value = 0; }, map: function () { return map; } };
})(window);
