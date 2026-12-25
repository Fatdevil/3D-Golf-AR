// ================================================================
//  GRASS CHARACTER (Gräskaraktär) - how the course's grass is kept: the builder's choice, saved with the course (theme_data.grass.character)
//    lush     an even, deep green everywhere: no dry patches (an American parkland course)
//    natural  crests and slopes toward the sun a little dry, hollows and the banks of water lush
//    dry      straw-coloured hills, green mostly in the hollows and by the water (links, late summer)
//    none     a course saved before the choice existed: drawn as it was
//
//  WHERE it is dry comes from the ground itself, not from chance: height beside what lies round it (the water runs off a crest), the slope
//  toward the noon sun (south, +z) and the distance to water. Noise only makes the edges uneven. One map over the plate (512 x 512:
//  luminance 0.5 = as the surface is, up = dry, down = lush; alpha 0 = painted in a shade or a colour of its own, which always wins), read by
//  the ground's shader (arcade.html) and by the tufts when they are placed (terrain-shells.js).
//  Its green channel is the ground's form alone (0.5 flat, up = a crest, down = a hollow): the fescue is paler on its crests (terrain-shells.js
//  fescueField), so the map is made for a course with fescue on it also when no character is chosen.
//  Only looks: the ball's lie is the surface's number (surface-map.js). No shade on snow, on the moon or on the minimap.
//
//  Exposes window.GrassCharacter and module.exports (the arithmetic, for the node tests).
// ================================================================
(function (root) {
    'use strict';
    const N = 512, G = 256;      // the map, and the grid the ground is read on (2.3 m)
    const WAIT = 200;            // ms after the last change before the map is made again
    // dry, lush: how far the colour goes toward straw and toward the cool deep green; bias: how dry flat ground is; patches: how much is
    // left of the painted rough's own random dry and lush patches; even: the deep green laid over all of it
    const KINDS = {
        lush: { dry: 0, lush: 0, bias: 0, patches: 0, even: 1 },
        natural: { dry: 0.42, lush: 0.6, bias: 0, patches: 0.4, even: 0 },
        dry: { dry: 0.8, lush: 0.55, bias: 0.3, patches: 0.4, even: 0 }
    };
    const NAMES = Object.keys(KINDS);
    const STRAW = [1.36, 1.27, 0.58], COOL = [0.72, 0.9, 0.84], EVEN = [0.84, 1.0, 0.8];
    const HEIGHT = 0.55, SUN = 0.55, WATER = 1, NOISE = 0.3, EDGE = 15;
    const SPREAD = 0.8, REACH = 30;      // the dry thins out down the slope and over its foot: how much of it, and how far (metres)
    const DRY = [0.53, 0.88], LUSH = [0.47, 0.14];      // map values: where the colour begins, and where it is full. One long glide: two flat steps read as painted islands
    const MIXED = 0.12;      // the tufts lie this much on either side of the ground's own value: straw and green stand among each other

    const cl = function (v, a, b) { return v < a ? a : v > b ? b : v; };
    const st = function (a, b, x) { const t = cl((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
    const dryAt = function (f) { return st(DRY[0], DRY[1], f); };
    const lushAt = function (f) { return st(LUSH[0], LUSH[1], f); };
    const glsl = function (c) { return 'vec3(' + c.map(function (v) { return v.toFixed(3); }).join(', ') + ')'; };

    function clean(c) {
        if (!c || NAMES.indexOf(c.kind) < 0) return null;
        const s = parseFloat(c.strength);
        return { kind: c.kind, strength: isFinite(s) ? cl(s, 0.5, 1.5) : 1 };
    }
    // what the shaders and the tufts work with. out: how dry the ground just outside the plate is (the bias alone, as at the map's edge)
    function amounts(c) {
        const k = c && KINDS[c.kind];
        if (!k) return { on: 0, dry: 0, lush: 0, patches: 1, even: 0, out: 0 };
        const dry = Math.min(0.95, k.dry * c.strength);
        return { on: 1, dry: dry, lush: Math.min(1, k.lush * c.strength), patches: k.patches, even: k.even * c.strength, out: dryAt(0.5 + 0.5 * k.bias) * dry };
    }
    // a colour (0-1) as it is shown at map value f, less the colour itself; own: painted in a shade of its own
    function stepFor(a, r, g, b, f, own) {
        if (!a.on || own) return null;
        const free = 1 - st(0.75, 0.88, Math.min(r, g, b)), l = 0.299 * r + 0.587 * g + 0.114 * b;
        const dry = dryAt(f) * a.dry * free, lush = lushAt(f) * a.lush * free, even = a.even * free;
        if (!dry && !lush && !even) return null;
        return [r, g, b].map(function (c, k) { return (c + (l * STRAW[k] - c) * dry) * (1 + (COOL[k] - 1) * lush) * (1 + (EVEN[k] - 1) * even) - c; });
    }

    // ---- the ground, as dry (+) and lush (-) ----
    function hash(x, z) { let h = Math.imul(x | 0, 374761393) ^ Math.imul(z | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
    function noise(x, z) {
        const i = Math.floor(x), j = Math.floor(z);
        let u = x - i, v = z - j;
        u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
        return (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v) + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v;
    }
    function blur(src, r) {   // two box passes each way
        let a = src;
        for (let pass = 0; pass < 2; pass++) for (let dir = 0; dir < 2; dir++) {
            const b = new Float32Array(G * G), s = dir ? G : 1, t = dir ? 1 : G;
            for (let l = 0; l < G; l++) {
                const at = function (i) { return a[l * t + cl(i, 0, G - 1) * s]; };
                let sum = 0;
                for (let i = -r; i <= r; i++) sum += at(i);
                for (let i = 0; i < G; i++) { b[l * t + i * s] = sum / (2 * r + 1); sum += at(i + r + 1) - at(i - r); }
            }
            a = b;
        }
        return a;
    }
    // height(x, z) and wet(x, z) over a plate of `size` metres -> G x G values, about -1..1
    // form (G x G, if given) is filled with the crests (+) and hollows (-) alone
    function dryness(height, wet, size, form) {
        const c = size / G, h = new Float32Array(G * G), w = new Float32Array(G * G), d = new Float32Array(G * G);
        let water = false;
        for (let j = 0, k = 0; j < G; j++) for (let i = 0; i < G; i++, k++) {
            const x = (i + 0.5) * c - size / 2, z = (j + 0.5) * c - size / 2;
            h[k] = height(x, z) || 0;
            if (wet && wet(x, z)) { w[k] = 1; water = true; }
        }
        const s = blur(h, 1), near = blur(h, Math.max(1, Math.round(9 / c))), far = blur(h, Math.max(1, Math.round(24 / c)));
        const only = new Float32Array(G * G);
        const bank = water ? blur(w, Math.max(1, Math.round(7 / c))) : w;
        for (let j = 0, k = 0; j < G; j++) for (let i = 0; i < G; i++, k++) {
            const up = Math.max(0, j - 1), dn = Math.min(G - 1, j + 1), south = (s[up * G + i] - s[dn * G + i]) / ((dn - up) * c);   // it falls toward +z
            const f = 0.6 * cl((s[k] - far[k]) / 2.2, -1, 1) + 0.4 * cl((s[k] - near[k]) / 0.8, -1, 1);
            if (form) form[k] = f;
            d[k] = HEIGHT * f + SUN * cl(south / 0.28, -1, 1);
            only[k] = Math.max(0, d[k]);
        }
        const foot = blur(only, Math.max(1, Math.round(REACH / 2 / c)));
        for (let k = 0; k < G * G; k++) d[k] += SPREAD * foot[k] * (1 - 0.5 * only[k]) - WATER * Math.min(1, bank[k] * 3);
        return d;
    }
    let grain = null, grainSize = 0;     // the uneven edges: the same for every course, made once
    function grainFor(size) {
        if (grain && grainSize === size) return grain;
        grain = new Float32Array(N * N); grainSize = size;
        const m = size / N;
        for (let j = 0, k = 0; j < N; j++) for (let i = 0; i < N; i++, k++) {
            const x = (i + 0.5) * m, z = (j + 0.5) * m;
            grain[k] = NOISE * ((noise(x * 0.045, z * 0.045) - 0.5) * 1.1 + (noise(x * 0.17 + 9, z * 0.17) - 0.5) * 0.7 + (noise(x * 0.5, z * 0.5 + 5) - 0.5) * 0.35);
        }
        return grain;
    }
    // the map's bytes (RGBA: how dry, the form, nothing, alpha). form: dryness()'s, or null (flat). d: dryness() or null (lush: the same everywhere); own(i, j): that pixel is painted in its own shade
    function compose(out, d, bias, own, size, form) {
        const m = size / N, r = N / G, g = d ? grainFor(size) : null;
        for (let j = 0, k = 0; j < N; j++) {
            const gz = cl((j + 0.5) / r - 0.5, 0, G - 1.001), b = Math.floor(gz), v = gz - b, ez = Math.min(j + 0.5, N - j - 0.5) * m;
            for (let i = 0; i < N; i++, k++) {
                let f = 0, h = 0;
                if (d || form) {
                    const gx = cl((i + 0.5) / r - 0.5, 0, G - 1.001), a = Math.floor(gx), u = gx - a, q = b * G + a;
                    const e = Math.min(1, Math.min(ez, Math.min(i + 0.5, N - i - 0.5) * m) / EDGE);      // at the plate's edge: as the ground outside it
                    const at = function (m) { return (m[q] * (1 - u) + m[q + 1] * u) * (1 - v) + (m[q + G] * (1 - u) + m[q + G + 1] * u) * v; };
                    if (d) f = bias + (at(d) + g[k]) * e;
                    if (form) h = at(form) * e;
                }
                out[k * 4] = Math.round(cl(0.5 + 0.5 * f, 0, 1) * 255);
                out[k * 4 + 1] = Math.round(cl(0.5 + 0.5 * h, 0, 1) * 255);
                out[k * 4 + 3] = own && own(i, j) ? 0 : 255;
            }
        }
        return out;
    }

    const core = { KINDS: KINDS, NAMES: NAMES, N: N, G: G, clean: clean, amounts: amounts, stepFor: stepFor, dryness: dryness, compose: compose, dryAt: dryAt, lushAt: lushAt };
    if (typeof module !== 'undefined' && module.exports) { module.exports = core; return; }

    // ---- the course's ----
    // uGrassCh: x a character is chosen, y dry, z lush, w what is left of the random patches; uGrassEven: x the even green, y the dryness outside the plate
    const uniforms = { uGrassMap: { value: null }, uGrassCh: { value: { x: 0, y: 0, z: 0, w: 1 } }, uGrassEven: { value: { x: 0, y: 0 } },
        uGrassForm: { value: 0 } };      // 1 when the map is there to read the form from
    let now = null, amt = amounts(null), map = null, ground = null, form = null, stale = '', staleAt = 0;
    const size = function () { return root.TERRAIN_SIZE || 600; };

    function get() { return now ? { kind: now.kind, strength: now.strength } : null; }
    // a course's choice, or nothing (as it was before there was one). Gives true when it is another than before
    function set(c) {
        c = clean(c);
        if ((c && c.kind) === (now && now.kind) && (c && c.strength) === (now && now.strength)) return false;
        now = c; amt = amounts(c);
        Object.assign(uniforms.uGrassCh.value, { x: amt.on, y: amt.dry, z: amt.lush, w: amt.patches });
        Object.assign(uniforms.uGrassEven.value, { x: amt.even, y: amt.out });
        touch('ground'); staleAt = 0;
        if (root._terrainShells) root._terrainShells.refresh();
        return true;
    }
    // something changed: 'ground' (heights, water) or 'paint' (only which spots have a shade of their own)
    function touch(what) { stale = what === 'paint' && stale !== 'ground' ? 'paint' : 'ground'; staleAt = performance.now(); }
    function hasFescue(SM) {
        for (let y = 8; y < SM.SIZE; y += 16) for (let x = 8; x < SM.SIZE; x += 16) if (SM.typeAt(x, y) === 'FESCUE') return true;
        return false;
    }
    // called each frame, and with force before tufts are placed: makes the map again when it is out of date
    function ready(force) {
        if (!stale || (!force && performance.now() - staleAt < WAIT) || typeof root.getTerrainHeight !== 'function' || !root._arcadePlaneGeo) return;
        const k = now ? KINDS[now.kind] : { bias: 0 }, SM = root.SurfaceMap, W = SM ? SM.SIZE : 0, px = W / N, s = size();
        const fescue = !!SM && hasFescue(SM);
        if (!now && !fescue) { uniforms.uGrassForm.value = 0; ground = null; stale = ''; return; }
        if (k.dry || k.lush || fescue) {
            if (stale === 'ground' || !ground) ground = dryness(root.getTerrainHeight, root.waterSampleAt ? function (x, z) { const w = root.waterSampleAt(x, z); return !!w && w.wet >= 0.5; } : null, s, form = form || new Float32Array(G * G));
        } else ground = null;
        stale = '';
        map = compose(map || new Uint8Array(N * N * 4), k.dry || k.lush ? ground : null, k.bias, SM ? function (i, j) { return SM.toneAt(Math.floor((i + 0.5) * px), Math.floor((j + 0.5) * px)); } : null, s, ground && form);
        uniforms.uGrassForm.value = ground ? 1 : 0;
        let t = uniforms.uGrassMap.value;
        if (!t) {
            t = uniforms.uGrassMap.value = new root.THREE.DataTexture(map, N, N, root.THREE.RGBAFormat, root.THREE.UnsignedByteType);
            t.magFilter = t.minFilter = root.THREE.LinearFilter;
            t.generateMipmaps = false;
        }
        t.needsUpdate = true;
    }
    // how far a tuft's colour goes at a spot of the ground, or null
    function step(r, g, b, x, z) {
        if (!now || !map || root.ACTIVE_BIOME === 'MOON') return null;
        const m = size() / N, k = cl(Math.floor(z / m + N / 2), 0, N - 1) * N + cl(Math.floor(x / m + N / 2), 0, N - 1);
        return stepFor(amt, r, g, b, map[k * 4] / 255 + MIXED * (hash(Math.floor(x * 37), Math.floor(z * 37)) - 0.5) * 2, false);
    }

    // ---- the ground's shader (arcade.html). tc: the painted colour, gp: metres on the plate, amount: 0-1 for the surface, gSnow ----
    const PARS = '\nuniform sampler2D uGrassMap; uniform vec4 uGrassCh; uniform vec2 uGrassEven; uniform float uGrassForm;\n';
    const GROUND = function (amount) {
        return `
                    float cAmt = ${amount};
                    if (uGrassCh.x > 0.5 && cAmt > 0.0) {
                        vec2 cm = texture2D(uGrassMap, gp / ${size().toFixed(1)} + 0.5).ra;
                        cAmt *= cm.y * (1.0 - gSnow);
                        float cDry = smoothstep(${DRY[0].toFixed(3)}, ${DRY[1].toFixed(3)}, cm.x) * uGrassCh.y;
                        float cLush = (1.0 - smoothstep(${LUSH[1].toFixed(3)}, ${LUSH[0].toFixed(3)}, cm.x)) * uGrassCh.z;
                        tc = mix(tc, dot(tc, vec3(0.299, 0.587, 0.114)) * ${glsl(STRAW)}, cDry * cAmt);
                        tc *= mix(vec3(1.0), ${glsl(COOL)}, cLush * cAmt) * mix(vec3(1.0), ${glsl(EVEN)}, uGrassEven.x * cAmt);
                    }`;
    };
    // outside the plate: the even green, and the dryness flat ground has
    const OUTSIDE = `
                 tc = mix(tc, dot(tc, vec3(0.299, 0.587, 0.114)) * ${glsl(STRAW)}, uGrassEven.y * (1.0 - gSnow));
                 tc *= mix(vec3(1.0), ${glsl(EVEN)}, uGrassEven.x * (1.0 - gSnow));`;

    root.GrassCharacter = Object.assign({ uniforms: uniforms, get: get, set: set, touch: touch, ready: ready, step: step, PARS: PARS, GROUND: GROUND, OUTSIDE: OUTSIDE }, core);
})(typeof window !== 'undefined' ? window : globalThis);
