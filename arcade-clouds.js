// ================================================================
//  PAINTED CLOUDS (2026-12) — window.Clouds
//  A ring of soft painted cumulus far round the course (1.3-4.6 km out, 380-900 m up), in the toon style of the trees: lumpy
//  tops lit toward the sky, flat shaded bases, three soft tones. One InstancedMesh of camera-facing (upright) cards from a 2 x 2
//  atlas painted on a canvas at start (no files). The atlas holds a shading value (red) and the shape (alpha); the shader colours
//  them with the time of day's lit and shaded tones (arcade-scene-engine.js setTimeOfDay -> Clouds.setSky), so dawn and dusk
//  give gold and pink clouds without repainting. They drift with the wind (wrapping round a 9.2 km square, faded at its edge),
//  melt into the horizon's colour low in the sky, and are hidden behind the mountains (depth test, no depth write).
//  How many and how flat: by the world (MOON none, the deserts a few, autumn more, winter flatter and greyer).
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
    let forced = null;   // Clouds.setEnabled (the graphics panel): on or off for this device, over the address
    function off() {
        if (forced !== null) return !forced;
        if (/[?&]clouds=0\b/.test(location.search)) return true;
        try { return localStorage.getItem('golf_clouds') === '0'; } catch (e) { return false; }
    }

    // a seeded random (the same sky every time for a world)
    function rng(seed) { let a = seed >>> 0; return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

    // ---- the atlas: four cloud shapes, 512 x 256 each ----
    function paintAtlas() {
        const W = 1024, H = 512, TW = 512, TH = 256;
        const shape = document.createElement('canvas'); shape.width = W; shape.height = H;
        const shade = document.createElement('canvas'); shade.width = W; shade.height = H;
        const sc = shape.getContext('2d'), hc = shade.getContext('2d');
        hc.fillStyle = '#000'; hc.fillRect(0, 0, W, H);
        const r = rng(91);
        for (let k = 0; k < 4; k++) {
            const ox = (k % 2) * TW, oy = Math.floor(k / 2) * TH;
            const base = oy + TH * 0.8;                         // the flat bottom
            const lumps = [];
            const flat = k === 3;                                // one long low bank
            const n = 9 + Math.floor(r() * 6);
            for (let i = 0; i < n; i++) {
                const u = (i + 0.5) / n + (r() - 0.5) * 0.06;   // along the cloud
                const mid = 1 - Math.abs(u - 0.5) * 2;           // 1 in the middle
                const rad = TH * (0.12 + 0.26 * Math.pow(mid, 0.8) * (0.55 + 0.45 * r())) * (flat ? 0.7 : 1);
                lumps.push({ x: ox + TW * (0.08 + 0.84 * u), y: base - rad * (0.5 + 0.45 * r()) - mid * TH * (flat ? 0.02 : 0.1), r: rad });
            }
            // the cauliflower top: small lumps along the upper outline of the bigger ones
            lumps.slice().forEach(function (L) {
                if (L.r < TH * 0.14) return;
                const m = 2 + Math.floor(r() * 3);
                for (let j = 0; j < m; j++) {
                    const a = -Math.PI * (0.15 + 0.7 * r());
                    const rr = L.r * (0.32 + 0.22 * r());
                    lumps.push({ x: L.x + Math.cos(a) * L.r * 0.82, y: L.y + Math.sin(a) * L.r * 0.82, r: rr });
                }
            });
            sc.save(); sc.beginPath(); sc.rect(ox, oy, TW, base - oy); sc.clip();
            hc.save(); hc.beginPath(); hc.rect(ox, oy, TW, base - oy); hc.clip();
            // the whole cloud first: lit toward its top, shaded toward its flat base
            let top = base;
            lumps.forEach(function (L) { top = Math.min(top, L.y - L.r); });
            lumps.forEach(function (L) { sc.fillStyle = '#fff'; sc.beginPath(); sc.arc(L.x, L.y, L.r, 0, Math.PI * 2); sc.fill(); });
            const gv = hc.createLinearGradient(0, top, 0, base);
            gv.addColorStop(0, 'rgb(240,240,240)'); gv.addColorStop(0.55, 'rgb(175,175,175)'); gv.addColorStop(1, 'rgb(70,70,70)');
            hc.fillStyle = gv;
            lumps.forEach(function (L) { hc.beginPath(); hc.arc(L.x, L.y, L.r, 0, Math.PI * 2); hc.fill(); });
            // each lump's sunlit cap (lighter, no dark rim), the low front ones last
            lumps.sort(function (a, b) { return a.y - b.y; });
            hc.globalCompositeOperation = 'lighten';
            lumps.forEach(function (L) {
                if (L.r < TH * 0.11) return;                     // the small cauliflower lumps take the cloud's shading, not a cap (they read as dots)
                const g = hc.createRadialGradient(L.x - L.r * 0.2, L.y - L.r * 0.5, L.r * 0.05, L.x - L.r * 0.1, L.y - L.r * 0.2, L.r * 0.95);
                const hi = Math.round(255 - Math.max(0, (L.y - top) / (base - top)) * 70);
                g.addColorStop(0, 'rgb(' + hi + ',' + hi + ',' + hi + ')');
                g.addColorStop(0.6, 'rgba(' + (hi - 40) + ',' + (hi - 40) + ',' + (hi - 40) + ',0.6)');
                g.addColorStop(1, 'rgba(0,0,0,0)');
                hc.fillStyle = g;
                hc.beginPath(); hc.arc(L.x, L.y, L.r, 0, Math.PI * 2); hc.fill();
            });
            hc.globalCompositeOperation = 'source-over';
            sc.restore(); hc.restore();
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
        uOpacity: { value: 1 }, uDark: { value: 0 }
    };
    let mesh = null, world = null, t0 = 0;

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
                '  vec2 off = vec2(mod(aTile, 2.0), floor(aTile / 2.0)) * 0.5;',
                '  vUv = off + vec2(uv.x, uv.y) * 0.5;',
                '  vec3 v = c - cameraPosition;',
                '  float elev = v.y / length(v);',
                '  vHaze = 1.0 - smoothstep(0.015, 0.2, elev);',
                '  vFade = 1.0 - smoothstep(uWrap * 0.78, uWrap * 0.98, max(abs(c.x), abs(c.z)));',
                '  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);',
                '}'
            ].join('\n'),
            fragmentShader: [
                'uniform sampler2D uMap; uniform vec3 uLit; uniform vec3 uShade; uniform vec3 uHor; uniform float uOpacity; uniform float uDark;',
                'varying vec2 vUv; varying float vHaze; varying float vFade;',
                'void main() {',
                '  vec4 t = texture2D(uMap, vUv);',
                '  float s = t.r;',
                // three painted tones with soft steps, a little of the smooth shading left in
                '  float band = 0.15 + 0.45 * smoothstep(0.42, 0.5, s) + 0.4 * smoothstep(0.74, 0.82, s);',
                '  float k = mix(s, band, 0.75);',
                '  vec3 c = mix(uShade * (1.0 - uDark), uLit, k);',
                '  c = mix(c, uHor, vHaze * 0.7);',
                '  float a = t.a * uOpacity * vFade * (1.0 - vHaze * 0.35);',
                '  if (a < 0.01) discard;',
                '  gl_FragColor = vec4(c, a);',
                '}'
            ].join('\n'),
            transparent: true, depthWrite: false, depthTest: true, fog: false,
            side: THREE.DoubleSide   // the mirrored cards (negative width) turn their back to the camera
        });
    }

    function build(scene, w) {
        if (mesh) { scene.remove(mesh); mesh.geometry.dispose(); mesh = null; }
        world = w;
        const conf = PER_WORLD[w] || PER_WORLD.GLOBAL;
        const n = conf[0];
        U.uDark.value = conf[2];
        U.uOpacity.userBase = conf[3];
        if (!n || off()) return;
        if (!U.uMap.value) U.uMap.value = paintAtlas();
        const r = rng(1234 + w.length * 97 + w.charCodeAt(0));
        const items = [];
        for (let i = 0; i < n; i++) {
            const ang = r() * Math.PI * 2, dist = 1300 + Math.sqrt(r()) * 3300;   // more of them far off, low over the horizon
            const width = (420 + r() * 760) * (dist / 3000 * 0.5 + 0.75);
            // (half of them mirrored: a negative width flips the card, so four shapes read as eight)
            items.push({ x: Math.cos(ang) * dist, z: Math.sin(ang) * dist, y: 380 + r() * 520, w: width * (r() < 0.5 ? -1 : 1), h: width * conf[1] * (0.8 + 0.4 * r()), tile: Math.floor(r() * 4) });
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
        const w = String(root.ACTIVE_BIOME || 'GLOBAL');
        if (w !== world) build(scene, w);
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
        // the graphics panel's switch: remembered as golf_clouds; the sky is built again (none when off)
        setEnabled: function (on) {
            forced = !!on;
            try { localStorage.setItem('golf_clouds', on ? '1' : '0'); } catch (e) { /* storage blocked */ }
            world = null; ensure();
            if (typeof root.setTimeOfDay === 'function') root.setTimeOfDay(root.currentTimeOfDay);   // the sky's tones on the new clouds
        },
        isEnabled: function () { return !off(); },
        mesh: function () { return mesh; },
        PER_WORLD: PER_WORLD
    };
    // a world change (changeBiome) does not always set the time again: look once a second
    setInterval(ensure, 1000);
})(window);
