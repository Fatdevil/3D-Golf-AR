/* BUTTERFLIES (2026-12): painted butterflies over the flowers.
 *
 * A few butterflies (up to MAX) flutter over the painted flowers (window.flowerMask, arcade-flowers.js) near the camera: they fly
 * from flower to flower with a wobble, settle for a few seconds with their wings slowly opening and closing, and after a while
 * rise and go. A course without painted flowers has none. Four kinds, painted flat with a dark ink edge: a white, a yellow
 * brimstone, an orange and a blue.
 *
 * Pure decoration: nothing in the physics, the course or the server knows of them. One draw call for all (an instanced pair of
 * wing quads, the flap in the vertex shader), no shadow. None on the moon, in a winter or snow world, at night, in rain, a storm
 * or dense fog; half at AutoQuality 4, none at 5; none with reduced motion. ?butterflies=0 turns them off (remembered as
 * golf_butterflies), ?butterflies=1 on again.
 */
(function (root) {
    'use strict';

    const MAX = 24;
    const SPAN = 0.2;                  // wingspan, m (a little larger than life, or they vanish)
    const NEAR = 38;                   // they are looked for within this many metres of the camera's target
    const KINDS = 4;
    const NO_WORLDS = ['MOON', 'WINTER', 'SNOW', 'DESERT_COLD'];
    const NO_WEATHER = ['RAIN', 'STORM', 'FOG', 'DRIZZLE'];

    // the pure parts, for the tests
    // is there a flower within the mask at world (x, z)? mask: { n, data }
    function flowerAt(mask, size, x, z) {
        if (!mask || !mask.data) return false;
        const n = mask.n, half = size / 2, a = Math.floor((x + half) / size * n), b = Math.floor((z + half) / size * n);
        if (a < 0 || b < 0 || a >= n || b >= n) return false;
        return mask.data[b * n + a] > 0;
    }
    // how many may fly now (0..MAX) for the world, the hour, the weather and the quality level
    function allowed(o) {
        if (!o.enabled || o.reducedMotion) return 0;
        if (NO_WORLDS.indexOf(o.world || '') >= 0 || NO_WEATHER.indexOf(o.weather || '') >= 0) return 0;
        const h = o.hour === undefined ? 12 : o.hour;
        if (h < 7 || h > 20) return 0;
        if ((o.quality || 0) >= 5) return 0;
        let n = MAX;
        if ((o.quality || 0) >= 4) n = Math.floor(MAX / 2);
        if (o.world === 'AUTUMN') n = Math.floor(n / 2);
        return n;
    }
    // the wings' angle (radians from flat, up positive) at time t for a butterfly flying (beat fast) or sitting (slow, mostly up)
    function flapAngle(t, phase, sitting) {
        if (sitting) return 0.9 + 0.55 * Math.sin(t * 2.2 + phase);
        return 0.25 + 0.95 * Math.sin(t * 22 + phase);
    }

    const api = { flowerAt: flowerAt, allowed: allowed, flapAngle: flapAngle, MAX: MAX };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (typeof window === 'undefined') return;

    let enabled = true;
    try {
        const q = new URLSearchParams(location.search).get('butterflies');
        if (q === '0' || q === '1') { enabled = q === '1'; localStorage.setItem('golf_butterflies', q); }
        else if (localStorage.getItem('golf_butterflies') === '0') enabled = false;
    } catch (e) { /* private mode */ }
    let reducedMotion = false;
    try { reducedMotion = !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { /* old browser */ }

    // ─── the painted wings: one wing per cell (the right one; the left is the same, mirrored), 4 kinds ───
    function makeAtlas() {
        const S = 64, cv = document.createElement('canvas');
        cv.width = S * KINDS; cv.height = S;
        const g = cv.getContext('2d');
        const looks = [
            { base: '#f4f1e6', edge: '#3a3a3a', spot: '#2b2b2b', tip: '#3a3a3a' },    // a white
            { base: '#f2dc5a', edge: '#8a6b1c', spot: '#e08a2a', tip: null },         // a brimstone
            { base: '#e9772f', edge: '#3a2416', spot: '#2a1a10', tip: '#f6e7c8' },    // an orange
            { base: '#6e9fe0', edge: '#1f2e4a', spot: '#f4f1e6', tip: '#2a3e66' }     // a blue
        ];
        for (let k = 0; k < KINDS; k++) {
            const L = looks[k], ox = k * S;
            g.save(); g.translate(ox, 0);
            // the root of the wing is at the cell's left edge, the body's axis runs top to bottom (forewing up, hindwing down)
            const fore = function () { g.beginPath(); g.moveTo(2, 28); g.bezierCurveTo(14, 2, 50, -2, 60, 10); g.bezierCurveTo(56, 24, 40, 32, 2, 34); g.closePath(); };
            const hind = function () { g.beginPath(); g.moveTo(2, 32); g.bezierCurveTo(30, 30, 48, 42, 42, 54); g.bezierCurveTo(32, 64, 10, 58, 2, 40); g.closePath(); };
            g.lineJoin = 'round';
            [hind, fore].forEach(function (f) {
                f(); g.fillStyle = L.base; g.fill();
                g.save(); f(); g.clip();
                g.fillStyle = 'rgba(255,255,255,0.18)'; g.beginPath(); g.ellipse(16, 22, 14, 7, -0.4, 0, Math.PI * 2); g.fill();   // a lighter patch near the root
                g.fillStyle = 'rgba(0,0,0,0.16)'; g.fillRect(0, 0, 6, S);                                                         // darker at the body
                if (L.tip) { g.fillStyle = L.tip; g.beginPath(); g.ellipse(58, 9, 12, 8, 0.5, 0, Math.PI * 2); g.fill(); }
                g.restore();
                g.lineWidth = 3; g.strokeStyle = L.edge; f(); g.stroke();
            });
            g.fillStyle = L.spot; g.beginPath(); g.arc(34, 16, 3.4, 0, Math.PI * 2); g.fill();
            g.beginPath(); g.arc(26, 46, 2.6, 0, Math.PI * 2); g.fill();
            g.restore();
        }
        const t = new THREE.CanvasTexture(cv);
        t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
        return t;
    }

    const VERT = `
        attribute vec3 iPos;       // the body's position (world)
        attribute vec4 iMove;      // yaw, wing angle, kind, scale (0: hidden)
        attribute float side;      // -1 the left wing, 1 the right
        uniform float uSpan;
        varying vec2 vUv;
        varying float vShade;
        void main() {
            float hs = uSpan * 0.5 * iMove.w;
            // the wing in the butterfly's frame: x out from the body, z along it (forward -z), hinged on the body's axis
            vec2 q = position.xy;                         // x 0..1 out, y 0..1 from the front to the back
            float a = iMove.y;
            vec3 p = vec3(side * q.x * hs * cos(a), q.x * hs * sin(a), (q.y - 0.5) * hs * 1.05);
            float c = cos(iMove.x), s = sin(iMove.x);
            p = vec3(c * p.x + s * p.z, p.y, -s * p.x + c * p.z);
            vUv = vec2((iMove.z + q.x) / ${KINDS}.0, 1.0 - q.y);
            vShade = 0.82 + 0.18 * cos(a);               // a wing turned up catches less of the sky
            gl_Position = projectionMatrix * viewMatrix * vec4(iPos + p, 1.0);
        }
    `;
    const FRAG = `
        uniform sampler2D uAtlas;
        uniform vec3 uLight;
        varying vec2 vUv;
        varying float vShade;
        void main() {
            vec4 c = texture2D(uAtlas, vUv);
            if (c.a < 0.5) discard;
            gl_FragColor = vec4(c.rgb * uLight * vShade, 1.0);
        }
    `;

    let mesh = null, mat = null, posAttr = null, moveAttr = null, flies = [], lastSpawn = 0, lastT = 0;

    function build() {
        if (mesh || typeof THREE === 'undefined' || !root.G || !root.G.scene) return !!mesh;
        const base = new THREE.PlaneGeometry(1, 1, 1, 1);   // two wings: the same quad twice, mirrored by 'side'
        const pos = [], uv = [], sideA = [], idx = [];
        [-1, 1].forEach(function (sd, w) {
            const o = w * 4;
            [[0, 0], [1, 0], [0, 1], [1, 1]].forEach(function (v) { pos.push(v[0], v[1], 0); uv.push(v[0], v[1]); sideA.push(sd); });
            idx.push(o, o + 2, o + 1, o + 1, o + 2, o + 3);
        });
        base.dispose();
        const geo = new THREE.InstancedBufferGeometry();
        geo.setIndex(idx);
        geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
        geo.setAttribute('side', new THREE.Float32BufferAttribute(sideA, 1));
        posAttr = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3).setUsage(THREE.DynamicDrawUsage);
        moveAttr = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(THREE.DynamicDrawUsage);
        geo.setAttribute('iPos', posAttr);
        geo.setAttribute('iMove', moveAttr);
        geo.instanceCount = 0;
        mat = new THREE.ShaderMaterial({
            uniforms: { uAtlas: { value: makeAtlas() }, uSpan: { value: SPAN }, uLight: { value: new THREE.Color(1, 1, 1) } },
            vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide
        });
        mesh = new THREE.Mesh(geo, mat);
        mesh.frustumCulled = false;
        mesh.name = 'butterflies';
        root.G.scene.add(mesh);
        return true;
    }

    function quality() { return root.AutoQuality && root.AutoQuality.level ? root.AutoQuality.level() : 0; }
    function centre() {
        const c = root.controls;
        if (c && c.target) return c.target;
        return root.ballMesh ? root.ballMesh.position : null;
    }
    function ground(x, z) { return typeof root.getTerrainHeight === 'function' ? root.getTerrainHeight(x, z) : 0; }
    function size() { return root.TERRAIN_SIZE || 600; }

    // a flower within r m of (x, z), or null (random tries)
    function findFlower(x, z, r, tries) {
        const m = root.flowerMask;
        if (!m || !m.painted) return null;
        for (let i = 0; i < tries; i++) {
            const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * r;
            const px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
            if (flowerAt(m, size(), px, pz)) return { x: px, z: pz };
        }
        return null;
    }

    function spawn(c, r) {
        const f = findFlower(c.x, c.z, r || NEAR, 40);
        if (!f) return null;
        const g = ground(f.x, f.z);
        return {
            x: f.x, y: g + 0.6 + Math.random() * 0.4, z: f.z, home: f, target: findFlower(f.x, f.z, 5, 12) || f,
            yaw: Math.random() * 6.28, kind: Math.floor(Math.random() * KINDS), phase: Math.random() * 6.28,
            sitting: 0, life: 25 + Math.random() * 30, age: 0, scale: 0, leaving: false, speed: 1.2 + Math.random() * 0.8, wob: Math.random() * 100
        };
    }

    function step(b, dt, t) {
        b.age += dt;
        if (b.age > b.life) b.leaving = true;
        // it fades over 3 s from when it starts to leave (its time is up, there are too many, or they are turned off)
        if (b.leaving) { b.leftFor = (b.leftFor || 0) + dt; b.scale = Math.max(0, Math.min(b.scale, 1 - b.leftFor / 3)); }
        else b.scale = Math.min(1, b.scale + dt * 2);
        if (b.sitting > 0 && !b.leaving) {
            b.sitting -= dt;
            if (b.sitting <= 0) b.target = findFlower(b.home.x, b.home.z, 6, 12) || b.home;
            return;
        }
        const g = ground(b.x, b.z);
        let tx, ty, tz;
        if (b.leaving) { tx = b.x + Math.sin(b.yaw) * 3; tz = b.z + Math.cos(b.yaw) * 3; ty = b.y + 1.5; }
        else { tx = b.target.x; tz = b.target.z; ty = ground(tx, tz) + 0.28; }
        const dx = tx - b.x, dz = tz - b.z, dist = Math.hypot(dx, dz);
        // turn toward the target, with a wander
        const want = Math.atan2(dx, dz) + Math.sin(t * 1.7 + b.wob) * 0.9;
        let dy = want - b.yaw; while (dy > Math.PI) dy -= Math.PI * 2; while (dy < -Math.PI) dy += Math.PI * 2;
        b.yaw += dy * Math.min(1, dt * 3);
        const sp = b.speed * (dist < 1 ? 0.5 + dist * 0.5 : 1);
        b.x += Math.sin(b.yaw) * sp * dt; b.z += Math.cos(b.yaw) * sp * dt;
        // up and down in little hops, coming down to the flower near it
        const cruise = dist < 1.2 ? ty : Math.max(g + 0.45, Math.min(g + 1.3, b.y));
        b.y += (cruise - b.y) * Math.min(1, dt * 2) + Math.sin(t * 9 + b.wob) * 0.35 * dt;
        if (b.y < g + 0.12) b.y = g + 0.12;
        if (!b.leaving && dist < 0.12) { b.sitting = 1.5 + Math.random() * 4; b.x = tx; b.z = tz; b.y = ty; }
    }

    function tick(now) {
        requestAnimationFrame(tick);
        const t = now / 1000, dt = Math.min(0.05, lastT ? t - lastT : 0.016);
        lastT = t;
        const n = allowed({
            enabled: enabled, reducedMotion: reducedMotion, world: root.ACTIVE_BIOME, weather: root.ACTIVE_WEATHER,
            hour: root.currentTimeOfDay, quality: quality()
        });
        if (!n && !flies.length) { if (mesh) mesh.geometry.instanceCount = 0; return; }
        if (!build()) return;
        const c = centre();
        // a new one now and then, while there are fewer than allowed
        if (c && flies.length < n && t - lastSpawn > 0.6) {
            lastSpawn = t;
            const b = spawn(c);
            if (b) flies.push(b);
        }
        for (let i = flies.length - 1; i >= 0; i--) {
            const b = flies[i];
            if (flies.length > n) b.leaving = true;
            step(b, dt, t);
            const far = c && Math.hypot(b.x - c.x, b.z - c.z) > NEAR * 1.6;
            if ((b.leaving && b.scale <= 0.01) || far) flies.splice(i, 1);
        }
        for (let i = 0; i < flies.length; i++) {
            const b = flies[i];
            posAttr.array[i * 3] = b.x; posAttr.array[i * 3 + 1] = b.y; posAttr.array[i * 3 + 2] = b.z;
            moveAttr.array[i * 4] = b.yaw; moveAttr.array[i * 4 + 1] = flapAngle(t, b.phase, b.sitting > 0);
            moveAttr.array[i * 4 + 2] = b.kind; moveAttr.array[i * 4 + 3] = b.scale;
        }
        posAttr.needsUpdate = true; moveAttr.needsUpdate = true;
        mesh.geometry.instanceCount = flies.length;
        // the light: the sun's colour and strength, as on the ground (never darker than the shade)
        const dl = root.G && root.G.dirLight, al = root.G && root.G.ambientLight;
        if (dl && al) {
            const k = Math.min(1.25, al.intensity + dl.intensity * 0.75);
            mat.uniforms.uLight.value.setRGB(
                Math.max(0.35, (al.color.r * al.intensity + dl.color.r * dl.intensity * 0.75)) / Math.max(1, k) * 1.05,
                Math.max(0.35, (al.color.g * al.intensity + dl.color.g * dl.intensity * 0.75)) / Math.max(1, k) * 1.05,
                Math.max(0.35, (al.color.b * al.intensity + dl.color.b * dl.intensity * 0.75)) / Math.max(1, k) * 1.05);
        }
    }
    requestAnimationFrame(tick);

    root.Butterflies = Object.assign({}, api, {
        live: function () { return flies.length; },
        isEnabled: function () { return enabled; },
        setEnabled: function (on) {
            enabled = !!on;
            try { localStorage.setItem('golf_butterflies', on ? '1' : '0'); } catch (e) { /* private mode */ }
            if (!enabled) flies.forEach(function (b) { b.leaving = true; });
        },
        // for a check: let n come at once round (x, z)
        test: function (x, z, n, r) {
            if (!build()) return 0;
            for (let i = 0; i < (n || 6) && flies.length < MAX; i++) { const b = spawn({ x: x, z: z }, r); if (b) { b.scale = 1; flies.push(b); } }
            return flies.length;
        }
    });
})(typeof window !== 'undefined' ? window : globalThis);
