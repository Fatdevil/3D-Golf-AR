// ================================================================
//  SURFACE LOOK — the surfaces' numbers (surface-map.js) as the ground is drawn (docs/plan-underlag-som-nummer.md, delivery 3a)
//  1. recolour(): another season's colours. Each pixel goes from its own surface's old colour to that surface's new one; what the pixel was
//     beside its surface's colour (a mowing stripe, the picture's grain, a colour of the builder's own) goes with it.
//  2. The surface texture and its GLSL: the ground shader (arcade.html) asks the numbers what to draw where, never the colours.
//
//  THE TEXTURE: 2048² (a pixel per 2 × 2 of the map, 0.29 m), four bits a channel, filtered by the card as the ground's picture is (between
//  pixels, smaller far away). A number can not be filtered (between 4 and 6 lies 5, another surface), so each surface has a code that can:
//      red 1, the others a half: sand       red 1, the others 0: OB       red 0, the others a half: nothing (painted water)
//      red 0 and a corner of the green-blue-alpha cube: the eight others, neighbours on the course on neighbouring corners
//  On the way between two codes a pixel is nearest the one or the other. Only two that lie on opposite corners can have
//  another between them, 4 cm wide at most (beside painted OB 14 cm; tests/test_surface_look.js). A plate of one surface is one single pixel.
// ================================================================
(function (root) {
    const node = typeof module !== 'undefined' && module.exports;
    const M = node ? require('./surface-map.js') : root.SurfaceMap, C = M.CODE;
    const Tones = node ? require('./surface-tones.js') : root.SurfaceTones;
    const PAL = { 'ROUGH': 'rough', 'SAND': 'bunker', 'WASTE': 'waste', 'GREEN': 'green', 'TEE': 'tee', 'FOREGREEN': 'foregreen', 'OB': 'ob', 'WATER': 'water',
        'FAIRWAY': 'fairway', 'SEMI-ROUGH': 'semi', 'DEEP ROUGH': 'fescue', 'FESCUE': 'links' };
    function rgb(hex) { const m = /^#?([0-9a-f]{6})$/i.exec(hex || ''), v = m ? parseInt(m[1], 16) : 0; return m && [v >> 16, v >> 8 & 255, v & 255]; }

    // ---- 1. another season ----
    // px: RGBA bytes, changed in place. codes: the number of each pixel, or one number for all. from, to: palettes ({roughColor: '#...'}).
    // A pixel far from its surface's colour is mostly an edge, a blend of two surfaces: it becomes the same blend of their new colours. The
    // other one is the surface that explains the colour best; it only matters for the look of the edge, the pixel's surface stays its own.
    // Two shades of one surface lie nearer each other than that, so a soft edge between them is looked for from NEAR_SHADE on (kin): kept as
    // an offset it came out orange and teal in the autumn.
    const NEAR_SHADE = 3, NEAR = 1500, FREE = M.TONE_FREE;   // squared, 0-255 a channel: about 39 steps off; a mowing stripe is well inside it
    function recolour(px, codes, from, to) {
        const was = [], now = [];
        for (const name in C) { was[C[name]] = rgb(from[PAL[name] + 'Color']); now[C[name]] = rgb(to[PAL[name] + 'Color']); }
        was[0] = was[1]; now[0] = now[1];
        for (let i = 0; i < 32; i++) if (!was[i] || !now[i]) was[i] = now[i] = null;
        if (was.every(function (c, i) { return !c || c.join() === now[i].join(); })) return false;
        const one = typeof codes === 'number' ? codes : -1;
        // the ready-made shades (surface-tones.js) that lie here are colours of their own, by the whole byte (surface and shade)
        const seen = new Uint8Array(256);
        if (one >= 0) seen[one] = 1; else for (let i = 0; i < codes.length; i++) seen[codes[i]] = 1;
        for (let v = 32; v < 256; v++) {
            const type = M.typeOfCode(v), tone = v >> 5;
            if (!seen[v] || tone > 5 || !Tones.has(type)) continue;
            was[v] = rgb(Tones.color(from, type, tone)); now[v] = rgb(Tones.color(to, type, tone));
            if (!was[v] || !now[v]) was[v] = now[v] = null;
        }
        const others = Array.from(was, function (a, k) {   // from surface k's colour to each other one's: old and new difference
            return !a ? [] : Array.from(was, function (b, j) {
                if (!b || j < 1 || j === k) return null;
                const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
                const kin = (j & 31) === (k & 31);
                return l > (kin ? 30 : 100) ? { kin: kin, d: d, l: l, n: [now[j][0] - now[k][0], now[j][1] - now[k][1], now[j][2] - now[k][2]] } : null;
            }).filter(Boolean);
        });
        const shaded = others.map(function (o) { return o.some(function (q) { return q.kin; }); });
        let lastC = -1, lastK = -1, r = 0, g = 0, b = 0;
        for (let i = 0, o = 0; o < px.length; i++, o += 4) {
            const v = one >= 0 ? one : codes[i], k = was[v] ? v : v & 31, c = px[o] << 16 | px[o + 1] << 8 | px[o + 2];
            if (c !== lastC || v !== lastK) {
                lastC = c; lastK = v; r = px[o]; g = px[o + 1]; b = px[o + 2];
                const a = was[k], n = now[k];
                if (a) {
                    let x = r - a[0], y = g - a[1], z = b - a[2];
                    const off = x * x + y * y + z * z;
                    const edge = off > NEAR;
                    if ((edge || off > NEAR_SHADE && shaded[k]) && v >> 5 !== FREE) {
                        let best = null, bw = 0, rest = off * 0.35;
                        for (let j = 0; j < others[k].length; j++) {
                            const q = others[k][j], w = Math.min(1, (x * q.d[0] + y * q.d[1] + z * q.d[2]) / q.l);
                            if (w <= 0 || !edge && !q.kin) continue;
                            const ex = x - w * q.d[0], ey = y - w * q.d[1], ez = z - w * q.d[2], e = ex * ex + ey * ey + ez * ez;
                            if (e < rest) { rest = e; best = q; bw = w; }
                        }
                        if (best) { x += bw * (best.n[0] - best.d[0]); y += bw * (best.n[1] - best.d[1]); z += bw * (best.n[2] - best.d[2]); }
                    }
                    r = Math.max(0, Math.min(255, Math.round(n[0] + x))); g = Math.max(0, Math.min(255, Math.round(n[1] + y))); b = Math.max(0, Math.min(255, Math.round(n[2] + z)));
                }
            }
            px[o] = r; px[o + 1] = g; px[o + 2] = b;
        }
        return true;
    }

    // ---- 2. the texture ----
    const N = M.SIZE / 2, H = 8;   // (H: a half in four bits, 8 of 15)
    // each surface's four values (0-15). The cube's corners, green blue alpha: 000 rough, 001 semi, 010 deep rough, 011 fairway (and tee),
    // 100 waste, 101 green, 110 fescue, 111 foregreen
    const CODES = { 'ROUGH': [0, 0, 0, 0], 'SEMI-ROUGH': [0, 0, 0, 15], 'DEEP ROUGH': [0, 0, 15, 0], 'FAIRWAY': [0, 0, 15, 15], 'TEE': [0, 0, 15, 15], 'WASTE': [0, 15, 0, 0],
        'GREEN': [0, 15, 0, 15], 'FESCUE': [0, 15, 15, 0], 'FOREGREEN': [0, 15, 15, 15], 'SAND': [15, H, H, H], 'OB': [15, 0, 0, 0], 'WATER': [0, H, H, H] };
    const pack = function (c) { return c[0] << 12 | c[1] << 8 | c[2] << 4 | c[3]; };
    const BY = []; for (let i = 0; i < 256; i++) BY[i] = CODES[M.typeOfCode(i)] || CODES.ROUGH;
    const WORD = new Uint16Array(BY.map(pack));
    // the texture's pixels x0..x1, y0..y1 (y from the north, as the map) out of the map's bytes, rows from the south as a texture's are
    function build(map, x0, y0, x1, y1) {
        const w = x1 - x0, h = y1 - y0, W = M.SIZE, out = new Uint16Array(w * h);
        for (let y = y0; y < y1; y++) {
            let o = (h - 1 - (y - y0)) * w, i = y * 2 * W + x0 * 2;
            for (let x = x0; x < x1; x++, o++, i += 2) {
                const a = map[i], b = map[i + 1], c = map[i + W], d = map[i + W + 1];
                if (a === b && a === c && a === d) { out[o] = WORD[a]; continue; }
                const p = BY[a], q = BY[b], r = BY[c], s = BY[d];
                // (a half goes down: rounded up, half semi-rough and half waste would read as green; now it is a hair of rough)
                out[o] = pack([p[0] + q[0] + r[0] + s[0] + 1 >> 2, p[1] + q[1] + r[1] + s[1] + 1 >> 2, p[2] + q[2] + r[2] + s[2] + 1 >> 2, p[3] + q[3] + r[3] + s[3] + 1 >> 2]);
            }
        }
        return out;
    }

    // What the painted style does to the short grass (its softer stripes, the clean green, the long grass's shade against it) follows how near the
    // surfaces' colours are to the fairway's and the green's in this palette: worked out here once per palette, not guessed at each pixel
    const LO = ['ROUGH', 'SEMI-ROUGH', 'DEEP ROUGH', 'FAIRWAY'], HI = ['WASTE', 'GREEN', 'FESCUE', 'FOREGREEN'];
    function looks(cfg) {
        const col = {}; LO.concat(HI).forEach(function (n) { col[n] = (rgb(cfg[PAL[n] + 'Color']) || rgb(cfg.roughColor) || [76, 125, 50]).map(function (v) { return v / 255; }); });
        const d2 = function (a, b) { const p = col[a], q = col[b]; return (p[0] - q[0]) * (p[0] - q[0]) + (p[1] - q[1]) * (p[1] - q[1]) + (p[2] - q[2]) * (p[2] - q[2]); };
        const step = function (a, b, x) { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
        const four = function (names, f) { return names.map(f); };
        const fair = function (n) { return 1 - step(0.012, 0.05, d2(n, 'FAIRWAY')); };
        const green = function (n) { const g = d2(n, 'GREEN'); return n === 'GREEN' || n !== 'FAIRWAY' && g < 0.0384 && g <= d2(n, 'FAIRWAY') ? 1 : 0; };
        const cut = function (n) { return 1 - step(0.006, 0.03, Math.min(d2(n, 'FAIRWAY'), d2(n, 'GREEN'), d2(n, 'SEMI-ROUGH'), d2(n, 'FOREGREEN'))); };
        return { fair: [four(LO, fair), four(HI, fair)], green: [four(LO, green), four(HI, green)], cut: [four(LO, cut), four(HI, cut)] };
    }

    const GLSL = `
        uniform sampler2D uSurfMap;
        uniform vec4 uSurfFair[2];    // how much of the fairway's look each surface has, of the green's, and is it cut grass beside the rough
        uniform vec4 uSurfGreen[2];   // ([0]: rough, semi, deep, fairway; [1]: waste, green, fescue, foregreen)
        uniform vec4 uSurfCut[2];
        const float SURF_H = 0.5333;
        float surfMin(vec4 k) { return min(k.g, min(k.b, k.a)); }
        bool surfIsOb(vec4 k) { return k.r > 0.5 && surfMin(k) < 0.3 * k.r; }
        // what the ground is at uv: x the share of sand, yzw where in the cube the rest is. OB is the rough in play and nothing in the builder
        vec4 surfOf(vec4 k) {
            if (surfMin(k) < 0.3 * k.r) return vec4(0.0, k.r > 0.5 ? vec3(uPlayMode > 0.5 ? 0.0 : SURF_H) : min(k.gba / (1.0 - k.r), 1.0));
            return vec4(k.r, k.r > 0.9 ? vec3(SURF_H) : clamp((k.gba - SURF_H * k.r) / (1.0 - k.r), 0.0, 1.0));
        }
        vec4 surfAt(vec2 uv) { return surfOf(texture2D(uSurfMap, uv)); }
        float surfNone(vec3 c) { vec3 d = abs(c - SURF_H); return max(d.x, max(d.y, d.z)) < 0.16 ? 1.0 : 0.0; }
        float fescueShare(vec4 k) { return (1.0 - k.x) * k.y * k.z * (1.0 - k.w); }
        // 0 rough, 1 deep rough, 2 semi, 3 foregreen, 4 sand, 5 waste, 6 fescue, 7 fairway and tee, 8 green, -1 nothing
        float surfType(vec4 k) {
            if (k.x > 0.5) return 4.0;
            if (surfNone(k.yzw) > 0.5) return -1.0;
            vec3 s = step(0.5, k.yzw);
            if (s.x < 0.5) return s.y < 0.5 ? (s.z < 0.5 ? 0.0 : 2.0) : (s.z < 0.5 ? 1.0 : 7.0);
            return s.y < 0.5 ? (s.z < 0.5 ? 5.0 : 8.0) : (s.z < 0.5 ? 6.0 : 3.0);
        }
        // a value per surface, mixed as the surfaces are at k (soft over an edge); sand and nothing: 0
        float surfMix(vec4 k, vec4 lo, vec4 hi) {
            vec2 a = vec2(1.0 - k.w, k.w), b = vec2(1.0 - k.z, k.z);
            vec4 w = vec4(a * b.x, a * b.y);
            return mix(dot(w, lo), dot(w, hi), k.y) * (1.0 - k.x) * (1.0 - surfNone(k.yzw));
        }
    `;

    // ---- the texture on the card ----
    const THREE = root.THREE;
    let map = null, dot = null, aniso = 1, key = '';
    const uniforms = !THREE ? null : { uSurfMap: { value: null },
        uSurfFair: { value: [new THREE.Vector4(), new THREE.Vector4()] }, uSurfGreen: { value: [new THREE.Vector4(), new THREE.Vector4()] }, uSurfCut: { value: [new THREE.Vector4(), new THREE.Vector4()] } };
    function texture(words, w, h) {
        const t = new THREE.DataTexture(words, w, h, THREE.RGBAFormat, THREE.UnsignedShort4444Type);
        t.magFilter = THREE.LinearFilter;
        t.needsUpdate = true;
        return t;
    }
    // before a frame is drawn: what was painted since the last one goes to the card (a brush's spot as that spot only)
    function sync(renderer) {
        const cfg = root.CURRENT_BIOME_CONFIG || {}, k = JSON.stringify(cfg);
        if (k !== key) {
            key = k;
            const l = looks(cfg);
            [['uSurfFair', l.fair], ['uSurfGreen', l.green], ['uSurfCut', l.cut]].forEach(function (u) { u[1].forEach(function (v, i) { uniforms[u[0]].value[i].fromArray(v); }); });
        }
        const c = M.takeChanges();
        if (!c) return;
        if (!M.isMade() && !M.isWaiting()) {   // one surface all over
            if (map) { map.dispose(); map = null; }
            if (dot) dot.dispose();
            uniforms.uSurfMap.value = dot = texture(new Uint16Array([WORD[M.at(0, 0)]]), 1, 1);
            return;
        }
        const d = M.ensure(), x0 = c.x0 >> 1, y0 = c.y0 >> 1, x1 = c.x1 + 1 >> 1, y1 = c.y1 + 1 >> 1;
        if (!map || (x1 - x0) * (y1 - y0) > N * N / 4) {
            const words = build(d, 0, 0, N, N);
            if (map) map.image.data = words;
            else {
                map = texture(words, N, N);
                map.minFilter = THREE.LinearMipmapLinearFilter; map.generateMipmaps = true; map.anisotropy = aniso;
            }
            map.needsUpdate = true;
        } else {
            const w = x1 - x0, h = y1 - y0, words = build(d, x0, y0, x1, y1), low = N - y1;
            for (let r = 0; r < h; r++) map.image.data.set(words.subarray(r * w, (r + 1) * w), (low + r) * N + x0);   // (kept for a lost context)
            const part = texture(words, w, h);
            renderer.copyTextureToTexture(new THREE.Vector2(x0, low), part, map);
            part.dispose();
        }
        uniforms.uSurfMap.value = map;
    }
    function setAniso(a) { aniso = a; if (map && map.anisotropy !== a) { map.anisotropy = a; map.needsUpdate = true; } }

    const api = { recolour: recolour, GLSL: GLSL, CODES: CODES, build: build, looks: looks, uniforms: uniforms, sync: sync, setAniso: setAniso, SIZE: N };
    if (node) module.exports = api;
    root.SurfaceLook = api;
})(typeof window !== 'undefined' ? window : globalThis);
