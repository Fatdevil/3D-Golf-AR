// ================================================================
//  PAINTED CLOUDS (2026-12) — window.Clouds
//  A ring of soft painted cumulus far round the course (1.3-4.6 km out, 380-900 m up), in the toon style of the trees: lumpy
//  tops lit toward the sky, flat shaded bases, three soft tones. One InstancedMesh of camera-facing (upright) cards from a 2 x 2
//  atlas painted on a canvas at start (no files). The atlas holds a shading value (red) and the shape (alpha); the shader colours
//  them with the time of day's lit and shaded tones (arcade-scene-engine.js setTimeOfDay -> Clouds.setSky), so dawn and dusk
//  give gold and pink clouds without repainting. They drift with the wind (wrapping round a 9.2 km square, faded at its edge),
//  melt into the horizon's colour low in the sky, and are hidden behind the mountains (depth test, no depth write).
//  How many and how flat: by the world (MOON none, the deserts a few, autumn more, winter flatter and greyer).
//  WEATHER (2026-12): the weather (ParticleEngine.setWeather -> window.ACTIVE_WEATHER) picks the kinds, how many, how big, how
//  high and how grey: a clear day a few big towering cumulus, overcast a grey lumpy cover, rain low heavy cloud with rain shafts,
//  a storm a thunderhead or two with an anvil, fog only a faint few. Still one draw, painted at start, the same toon tones.
//  EACH NATURE'S OWN SKY (arcade-nature-air.js): a clear day over a course with a nature has that nature's clouds (its veils, towers or none).
//  Off with ?clouds=0 or localStorage golf_clouds = '0'.
// ================================================================
(function (root) {
    'use strict';
    const WRAP = 4600;        // m: the half side of the square the clouds drift round in
    const PER_WORLD = {       // count, flatness (height / width), base shade darkening, opacity
        GLOBAL: [22, 0.46, 0, 1], ALL: [22, 0.46, 0, 1], AUTUMN: [30, 0.42, 0.08, 1], WINTER: [25, 0.32, 0.06, 0.95], SNOW: [25, 0.32, 0.06, 0.95],
        DESERT: [5, 0.4, 0, 0.95], DESERT_SUNSET: [7, 0.4, 0, 0.95], DESERT_AUTUMN: [7, 0.4, 0, 0.95],
        DESERT_COLD: [10, 0.34, 0.04, 0.95], DESERT_WINTER: [10, 0.34, 0.04, 0.95], MOON: [0, 0.4, 0, 0]
    };
    // per weather: count (x the world's), the kinds as [kind, weight], size (x), height range (m), grey (0..1: the lit tone toward the
    // shade), extra base darkening, opacity (x), the cloud shadows' cover on the ground (null: from the world), the sky's grey and
    // brightness (arcade-scene-engine.js setTimeOfDay greys the dome and the fog), thunderheads to add (spread round the sky)
    const WEATHER = {
        CLEAR:    { n: 1.0, kinds: [[0, 3], [1, 3], [2, 2], [6, 2], [3, 1]], size: 1.3, y: [420, 1000], grey: 0, dark: 0, op: 1, cover: null, sky: [0, 1], anvils: 0 },
        OVERCAST: { n: 2.0, kinds: [[5, 4], [3, 3], [0, 1], [1, 1]], size: 1.5, y: [300, 750], grey: 0.5, dark: 0.1, op: 1, cover: 0.6, sky: [0.55, 0.92], anvils: 0 },
        DRIZZLE:  { n: 2.2, kinds: [[5, 4], [3, 2], [7, 2]], size: 1.5, y: [260, 600], grey: 0.65, dark: 0.18, op: 1, cover: 0.65, sky: [0.65, 0.86], anvils: 0 },
        RAIN:     { n: 2.4, kinds: [[5, 3], [7, 4], [3, 2]], size: 1.6, y: [240, 550], grey: 0.75, dark: 0.26, op: 1, cover: 0.7, sky: [0.75, 0.78], anvils: 0 },
        STORM:    { n: 2.0, kinds: [[5, 3], [7, 3], [3, 2]], size: 1.6, y: [240, 550], grey: 0.85, dark: 0.36, op: 1, cover: 0.7, sky: [0.85, 0.62], anvils: 3 },
        FOG:      { n: 0.35, kinds: [[3, 2], [5, 1]], size: 1.2, y: [300, 600], grey: 0.25, dark: 0.05, op: 0.55, cover: 0, sky: [0.3, 1], anvils: 0 }
    };
    function weatherKey() { const w = String(root.ACTIVE_WEATHER || 'CLEAR').toUpperCase(); return WEATHER[w] ? w : 'CLEAR'; }
    let forced = null;   // Clouds.setEnabled (the graphics panel): on or off for this device, over the address
    function off() {
        if (forced !== null) return !forced;
        if (/[?&]clouds=0\b/.test(location.search)) return true;
        try { return localStorage.getItem('golf_clouds') === '0'; } catch (e) { return false; }
    }

    // a seeded random (the same sky every time for a world)
    function rng(seed) { let a = seed >>> 0; return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

    // ---- the atlas: eight cloud shapes, 512 x 384 each (4 x 2), painted at start ----
    // 0, 1 fair cumulus; 2 a towering cumulus; 3 a long low bank (stratocumulus); 4 a thunderhead with its flat anvil;
    // 5 a lumpy grey sheet (overcast); 6 a small puff; 7 a rain cloud with painted rain shafts under it
    const TILE_W = 512, TILE_H = 384, COLS = 4, ROWS = 2;
    function cloudLumps(kind, r, ox, oy) {
        const TW = TILE_W, TH = TILE_H, base = oy + TH * 0.9, lumps = [];
        function row(u0, u1, n, rMin, rMax, lift, pow) {
            for (let i = 0; i < n; i++) {
                const u = u0 + (u1 - u0) * ((i + 0.5) / n + (r() - 0.5) * 0.05);
                const mid = 1 - Math.abs((u - u0) / (u1 - u0) - 0.5) * 2;
                const rad = TW * (rMin + (rMax - rMin) * Math.pow(Math.max(0, mid), pow || 0.8) * (0.55 + 0.45 * r()));
                lumps.push({ x: ox + TW * u, y: base - rad * (0.5 + 0.4 * r()) - mid * TW * lift, r: rad });
            }
        }
        function column(cx, y0, levels, r0, r1, dy) {   // a tower: lumps stacked up from y0, narrowing
            for (let j = 0; j < levels; j++) {
                const f = j / Math.max(1, levels - 1), rad = TW * (r0 + (r1 - r0) * f) * (0.85 + 0.3 * r());
                lumps.push({ x: ox + TW * (cx + (r() - 0.5) * 0.08), y: y0 - j * TH * dy, r: rad });
                lumps.push({ x: ox + TW * (cx + (r() < 0.5 ? -1 : 1) * (0.06 + 0.06 * r())), y: y0 - j * TH * dy + TH * 0.03, r: rad * 0.75 });
            }
        }
        if (kind === 0 || kind === 1) row(0.14, 0.86, 9 + Math.floor(r() * 5), 0.05, 0.15, 0.06);
        else if (kind === 6) row(0.3, 0.7, 6, 0.04, 0.09, 0.03);
        else if (kind === 2) { row(0.12, 0.88, 9, 0.05, 0.13, 0.04); column(0.5, base - TH * 0.2, 6, 0.15, 0.09, 0.115); }
        else if (kind === 3 || kind === 7) row(0.1, 0.9, 15, 0.035, 0.075, 0.015, 0.5);
        else if (kind === 5) { row(0.1, 0.9, 16, 0.04, 0.08, 0.02, 0.4); row(0.14, 0.86, 12, 0.04, 0.07, 0.1, 0.3); }
        else if (kind === 4) {
            row(0.18, 0.82, 8, 0.05, 0.11, 0.03);
            column(0.47, base - TH * 0.18, 5, 0.12, 0.09, 0.11);
            // the anvil: a flat spreading top, sheared downwind (to the right)
            for (let i = 0; i < 16; i++) {
                const u = 0.1 + 0.78 * (i + 0.5) / 16, mid = 1 - Math.abs(u - 0.5) * 2;
                lumps.push({ x: ox + TW * (u + 0.04), y: oy + TH * (0.17 + 0.03 * r()) + (1 - mid) * TH * 0.035, r: TW * (0.035 + 0.035 * mid + 0.015 * r()) });
            }
        }
        // the cauliflower top: small lumps along the upper outline of the bigger ones (not on the flat sheets)
        if (kind !== 3 && kind !== 5 && kind !== 7) {
            lumps.slice().forEach(function (L) {
                if (L.r < TW * 0.07) return;
                const m = 2 + Math.floor(r() * 3);
                for (let j = 0; j < m; j++) {
                    const a = -Math.PI * (0.15 + 0.7 * r()), rr = L.r * (0.3 + 0.22 * r());
                    lumps.push({ x: L.x + Math.cos(a) * L.r * 0.82, y: L.y + Math.sin(a) * L.r * 0.82, r: rr });
                }
            });
        }
        return { lumps: lumps, base: base };
    }
    function paintAtlas() {
        const TW = TILE_W, TH = TILE_H, W = TW * COLS, H = TH * ROWS;
        const shape = document.createElement('canvas'); shape.width = W; shape.height = H;
        const shade = document.createElement('canvas'); shade.width = W; shade.height = H;
        const sc = shape.getContext('2d'), hc = shade.getContext('2d');
        hc.fillStyle = '#000'; hc.fillRect(0, 0, W, H);
        const r = rng(91);
        for (let k = 0; k < COLS * ROWS; k++) {
            const ox = (k % COLS) * TW, oy = Math.floor(k / COLS) * TH;
            const L0 = cloudLumps(k, r, ox, oy), lumps = L0.lumps, base = L0.base;
            const heavy = k === 5 || k === 7 || k === 4;   // the grey ones: a darker, flatter shade
            sc.save(); sc.beginPath(); sc.rect(ox + 2, oy + 2, TW - 4, base - oy - 2); sc.clip();
            hc.save(); hc.beginPath(); hc.rect(ox + 2, oy + 2, TW - 4, base - oy - 2); hc.clip();
            // the whole cloud first: lit toward its top, shaded toward its flat base
            let top = base;
            lumps.forEach(function (L) { top = Math.min(top, L.y - L.r); });
            lumps.forEach(function (L) { sc.fillStyle = '#fff'; sc.beginPath(); sc.arc(L.x, L.y, L.r, 0, Math.PI * 2); sc.fill(); });
            const gv = hc.createLinearGradient(0, top, 0, base);
            gv.addColorStop(0, heavy ? 'rgb(205,205,205)' : 'rgb(240,240,240)'); gv.addColorStop(0.55, heavy ? 'rgb(140,140,140)' : 'rgb(175,175,175)'); gv.addColorStop(1, heavy ? 'rgb(45,45,45)' : 'rgb(70,70,70)');
            hc.fillStyle = gv;
            lumps.forEach(function (L) { hc.beginPath(); hc.arc(L.x, L.y, L.r, 0, Math.PI * 2); hc.fill(); });
            // each lump's sunlit cap (lighter, no dark rim), the low front ones last
            lumps.sort(function (a, b) { return a.y - b.y; });
            hc.globalCompositeOperation = 'lighten';
            lumps.forEach(function (L) {
                if (L.r < TW * 0.055) return;                    // the small cauliflower lumps take the cloud's shading, not a cap (they read as dots)
                const g = hc.createRadialGradient(L.x - L.r * 0.2, L.y - L.r * 0.5, L.r * 0.05, L.x - L.r * 0.1, L.y - L.r * 0.2, L.r * 0.95);
                const hi = Math.round((heavy ? 225 : 255) - Math.max(0, (L.y - top) / (base - top)) * 70);
                g.addColorStop(0, 'rgb(' + hi + ',' + hi + ',' + hi + ')');
                g.addColorStop(0.6, 'rgba(' + (hi - 40) + ',' + (hi - 40) + ',' + (hi - 40) + ',0.6)');
                g.addColorStop(1, 'rgba(0,0,0,0)');
                hc.fillStyle = g;
                hc.beginPath(); hc.arc(L.x, L.y, L.r, 0, Math.PI * 2); hc.fill();
            });
            hc.globalCompositeOperation = 'source-over';
            if (k === 4) {   // the anvil's underside in shade
                const ga = hc.createLinearGradient(0, oy + TH * 0.17, 0, oy + TH * 0.3);
                ga.addColorStop(0, 'rgba(0,0,0,0)'); ga.addColorStop(1, 'rgba(60,60,60,0.85)');
                hc.globalCompositeOperation = 'darken'; hc.fillStyle = ga; hc.fillRect(ox, oy + TH * 0.17, TW, TH * 0.13); hc.globalCompositeOperation = 'source-over';
            }
            sc.restore(); hc.restore();
            if (k === 7) {   // painted rain shafts hanging under the base: soft slanted streaks fading downward
                for (let i = 0; i < 7; i++) {
                    const x0 = ox + TW * (0.15 + 0.7 * r()), wdt = TW * (0.03 + 0.05 * r()), len = TH * (0.06 + 0.04 * r());
                    const g = sc.createLinearGradient(0, base - 4, 0, base + len);
                    g.addColorStop(0, 'rgba(255,255,255,0.5)'); g.addColorStop(1, 'rgba(255,255,255,0)');
                    sc.fillStyle = g;
                    sc.beginPath(); sc.moveTo(x0, base - 4); sc.lineTo(x0 + wdt, base - 4); sc.lineTo(x0 + wdt - TW * 0.02, base + len); sc.lineTo(x0 - TW * 0.02, base + len); sc.closePath(); sc.fill();
                    hc.fillStyle = 'rgb(90,90,90)'; hc.fillRect(x0 - TW * 0.03, base - 4, wdt + TW * 0.04, len + 6);
                }
            }
        }
        // soften the shape's edge a touch and combine: red = shade, alpha = shape
        const soft = document.createElement('canvas'); soft.width = W; soft.height = H;
        const fc = soft.getContext('2d');
        fc.filter = 'blur(2.5px)'; fc.drawImage(shape, 0, 0); fc.filter = 'none';
        const a = fc.getImageData(0, 0, W, H), s = hc.getImageData(0, 0, W, H);
        for (let i = 0; i < a.data.length; i += 4) {
            const v = s.data[i];
            a.data[i] = v; a.data[i + 1] = v; a.data[i + 2] = v;   // the alpha stays the blurred shape's
        }
        fc.putImageData(a, 0, 0);
        const tex = new THREE.CanvasTexture(soft);
        tex.generateMipmaps = true;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        return tex;
    }

    const U = {
        uMap: { value: null }, uTime: { value: 0 }, uWind: { value: new THREE.Vector2(3, 1) }, uWrap: { value: WRAP },
        uLit: { value: new THREE.Color(1, 1, 1) }, uShade: { value: new THREE.Color(0.7, 0.75, 0.84) }, uHor: { value: new THREE.Color(0.8, 0.88, 0.94) },
        uOpacity: { value: 1 }, uDark: { value: 0 }, uGrey: { value: 0 }
    };
    let mesh = null, world = null, t0 = 0, cover = null;

    function material() {
        return new THREE.ShaderMaterial({
            uniforms: U,
            vertexShader: [
                'attribute vec3 aCenter; attribute vec2 aSize; attribute float aTile;',
                'uniform float uTime; uniform vec2 uWind; uniform float uWrap;',
                'varying vec2 vUv; varying float vHaze; varying float vFade;',
                'void main() {',
                '  vec3 c = aCenter;',
                '  c.xz += uWind * uTime;',
                '  c.xz = mod(c.xz + uWrap, 2.0 * uWrap) - uWrap;',
                '  vec3 toCam = cameraPosition - c;',
                '  vec3 right = normalize(vec3(toCam.z, 0.0, -toCam.x));',
                '  vec3 p = c + right * position.x * aSize.x + vec3(0.0, 1.0, 0.0) * (position.y + 0.5) * aSize.y;',
                '  vec2 off = vec2(mod(aTile, 4.0) * 0.25, (1.0 - floor(aTile / 4.0)) * 0.5);',
                '  vUv = off + vec2(uv.x * 0.25, uv.y * 0.5);',
                '  vec3 v = p - cameraPosition;',
                '  float elev = v.y / length(v);',
                // low in the sky they melt into the horizon (per corner: a tower's foot hazier than its top), and the far ones a little more (depth)
                '  vHaze = min(1.0, 1.0 - smoothstep(0.015, 0.2, elev) + smoothstep(2600.0, 5000.0, length(v.xz)) * 0.3);',
                '  vFade = 1.0 - smoothstep(uWrap * 0.78, uWrap * 0.98, max(abs(c.x), abs(c.z)));',
                '  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);',
                '}'
            ].join('\n'),
            fragmentShader: [
                'uniform sampler2D uMap; uniform vec3 uLit; uniform vec3 uShade; uniform vec3 uHor; uniform float uOpacity; uniform float uDark; uniform float uGrey;',
                'varying vec2 vUv; varying float vHaze; varying float vFade;',
                'void main() {',
                '  vec4 t = texture2D(uMap, vUv);',
                '  float s = t.r;',
                // three painted tones with soft steps, a little of the smooth shading left in
                '  float band = 0.15 + 0.45 * smoothstep(0.42, 0.5, s) + 0.4 * smoothstep(0.74, 0.82, s);',
                '  float k = mix(s, band, 0.75);',
                // the weather greys the lit tone toward the shade and darkens the base (still the same three painted tones)
                '  float litL = dot(uLit, vec3(0.299, 0.587, 0.114));',
                '  vec3 lit = mix(uLit, mix(vec3(litL * 0.86, litL * 0.88, litL * 0.93), uShade, 0.35), uGrey);',   // a grey day: the cream goes to a cool grey
                '  vec3 c = mix(uShade * (1.0 - uDark), lit, k) * (1.0 - uGrey * 0.12);',
                '  c = mix(c, uHor, vHaze * 0.7);',
                '  float a = t.a * uOpacity * vFade * (1.0 - vHaze * 0.2);',
                '  if (a < 0.01) discard;',
                '  gl_FragColor = vec4(c, a);',
                '}'
            ].join('\n'),
            transparent: true, depthWrite: false, depthTest: true, fog: false,
            side: THREE.DoubleSide   // the mirrored cards (negative width) turn their back to the camera
        });
    }

    // the clouds of the course's nature, on a clear day (the other weathers cover every sky alike); null: the world's
    function natureClouds(wx) { const a = wx === 'CLEAR' && root.NatureAir && root.NatureAir.active(); return a ? a.clouds : null; }
    function keyOf(w, wx) { return w + '|' + wx + '|' + (natureClouds(wx) ? root.NatureAir.name() : ''); }

    function build(scene, w, wx) {
        if (mesh) { scene.remove(mesh); mesh.geometry.dispose(); mesh = null; }
        world = keyOf(w, wx);
        const N = natureClouds(wx), conf = N ? [N.n, N.flat, 0, N.op] : PER_WORLD[w] || PER_WORLD.GLOBAL, W = N ? Object.assign({}, WEATHER[wx], { kinds: N.kinds, size: N.size, y: N.y, cover: N.cover }) : WEATHER[wx];
        const near = N ? N.near : 1100, name = N ? root.NatureAir.name() : '';
        const n = conf[0] ? Math.max(1, Math.round(conf[0] * W.n)) + W.anvils : 0;
        U.uDark.value = Math.min(0.6, conf[2] + W.dark);
        U.uGrey.value = W.grey;
        U.uOpacity.userBase = conf[3] * W.op;
        cover = n ? W.cover : 0;
        if (!n || off()) { if (off()) cover = 0; return; }
        if (!U.uMap.value) U.uMap.value = paintAtlas();
        const r = rng(1234 + w.length * 97 + w.charCodeAt(0) + wx.charCodeAt(0) * 13 + (N ? name.charCodeAt(0) * 7919 + name.length * 131 : 0));
        const squash = conf[1] / 0.46;   // the world's flatness (winter flatter)
        const wsum = W.kinds.reduce(function (s, k) { return s + k[1]; }, 0);
        function pick() { let x = r() * wsum; for (let i = 0; i < W.kinds.length; i++) { x -= W.kinds[i][1]; if (x <= 0) return W.kinds[i][0]; } return W.kinds[0][0]; }
        const items = [];
        for (let i = 0; i < n; i++) {
            const anvil = i < W.anvils;
            const tile = anvil ? 4 : pick();
            const ang = anvil ? (i / W.anvils + r() * 0.15) * Math.PI * 2 : r() * Math.PI * 2;
            const dist = anvil ? 1700 + r() * 1200 : near + Math.sqrt(r()) * (4600 - near);   // more of them far off, low over the horizon
            // the card spans the whole tile: a sheet or a bank is drawn wide, a tower and a thunderhead big, a puff small
            const kindW = tile === 4 ? 3000 : (tile === 2 ? 1500 : (tile === 5 || tile === 3 || tile === 7 ? 1500 : (tile === 6 ? 900 : 1100)));
            const width = kindW * (0.7 + 0.6 * r()) * W.size * (dist / 3000 * 0.5 + 0.75);
            const y = anvil ? W.y[0] * 0.8 : W.y[0] + r() * (W.y[1] - W.y[0]);
            // (half of them mirrored: a negative width flips the card, so eight shapes read as sixteen; not the sheared anvil)
            items.push({ x: Math.cos(ang) * dist, z: Math.sin(ang) * dist, y: y, w: width * (!anvil && r() < 0.5 ? -1 : 1), h: width * 0.75 * squash * (0.85 + 0.3 * r()), tile: tile });
        }
        // far first, so the nearer ones are drawn over them
        items.sort(function (a, b) { return Math.hypot(b.x, b.z) - Math.hypot(a.x, a.z); });   // (the width's sign does not matter here)
        const g = new THREE.InstancedBufferGeometry();
        const q = new THREE.PlaneGeometry(1, 1);
        g.index = q.index; g.setAttribute('position', q.attributes.position); g.setAttribute('uv', q.attributes.uv);
        const C = new Float32Array(n * 3), S = new Float32Array(n * 2), T = new Float32Array(n);
        items.forEach(function (it, i) { C[i * 3] = it.x; C[i * 3 + 1] = it.y; C[i * 3 + 2] = it.z; S[i * 2] = it.w; S[i * 2 + 1] = it.h; T[i] = it.tile; });
        g.setAttribute('aCenter', new THREE.InstancedBufferAttribute(C, 3));
        g.setAttribute('aSize', new THREE.InstancedBufferAttribute(S, 2));
        g.setAttribute('aTile', new THREE.InstancedBufferAttribute(T, 1));
        g.instanceCount = n;
        mesh = new THREE.Mesh(g, material());
        mesh.name = 'paintedClouds';
        mesh.frustumCulled = false;
        mesh.renderOrder = -900;
        mesh.onBeforeRender = function () {
            if (!t0) t0 = performance.now();
            U.uTime.value = (performance.now() - t0) / 1000;
            // the wind (as the falling leaves read it), a gentle drift aloft even in a calm
            const mph = root.currentWindMph || 0, rad = (root.currentWindDir || 0) * Math.PI / 180, sp = 3 + mph * 0.9;
            U.uWind.value.set(Math.sin(rad) * sp, Math.cos(rad) * sp);
        };
        scene.add(mesh);
    }

    function ensure() {
        const scene = root.G && root.G.scene;
        if (!scene || typeof THREE === 'undefined') return false;
        const w = String(root.ACTIVE_BIOME || 'GLOBAL'), wx = weatherKey();
        if (keyOf(w, wx) !== world) build(scene, w, wx);
        return true;
    }

    root.Clouds = {
        // from setTimeOfDay: the lit and shaded tones (0-255), the opacity, and the horizon's colour the low ones melt into
        setSky: function (o) {
            if (!ensure()) return;
            U.uLit.value.setRGB(o.lit[0] / 255, o.lit[1] / 255, o.lit[2] / 255);
            U.uShade.value.setRGB(o.shade[0] / 255, o.shade[1] / 255, o.shade[2] / 255);
            U.uHor.value.setRGB(o.horizon[0] / 255, o.horizon[1] / 255, o.horizon[2] / 255);
            U.uOpacity.value = o.opacity * (U.uOpacity.userBase === undefined ? 1 : U.uOpacity.userBase);
        },
        rebuild: function () { world = null; ensure(); },
        count: function () { return mesh ? mesh.geometry.instanceCount : 0; },
        // the cloud shadows' cover for the weather (arcade.html syncCloudShadows): null = from the world's cloudiness
        shadowCover: function () { return cover; },
        // the sky's grey for the weather (setTimeOfDay): none with the clouds off or on the moon
        skyGrey: function () { const W = WEATHER[weatherKey()], conf = PER_WORLD[String(root.ACTIVE_BIOME || 'GLOBAL')] || PER_WORLD.GLOBAL; return (off() || !conf[0]) ? null : { grey: W.sky[0], dim: W.sky[1] }; },
        weather: function () { return weatherKey(); },
        // the graphics panel's switch: remembered as golf_clouds; the sky is built again (none when off)
        setEnabled: function (on) {
            forced = !!on;
            try { localStorage.setItem('golf_clouds', on ? '1' : '0'); } catch (e) { /* storage blocked */ }
            world = null; ensure();
            if (typeof root.setTimeOfDay === 'function') root.setTimeOfDay(root.currentTimeOfDay);   // the sky's tones on the new clouds
        },
        isEnabled: function () { return !off(); },
        mesh: function () { return mesh; },
        PER_WORLD: PER_WORLD,
        WEATHER: WEATHER
    };
    // a world or weather change does not always set the time again: look once a second
    setInterval(ensure, 1000);
})(window);
