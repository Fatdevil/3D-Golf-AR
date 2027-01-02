// ================================================================
//  LANDING EFFECTS (2026-12) — window.LandingFx
//  Where the ball comes down, the ground answers in the painted style: a spray of sand out of a bunker (and a dust cloud that
//  hangs a moment), grit and dust from a waste area, grass flecks from the fairway and the green, more and higher flecks from the
//  rough, a splash and spreading rings on water, powder on snow, and on the moon grey dust that flies off in slow arcs (a sixth of
//  the gravity, no air).
//  Pure scenery: it only reads the flight's path (arcade.html calls scan() as the flight plays) and never changes the ball, the
//  physics or the server's. A shot is the same with or without it.
//  When: every touchdown, found in the path as a sudden rise of the ball's falling speed near the ground (the first landing and
//  each bounce; and where the path ends in water, endInWater); soft touches (a chip that rolls out, a putt) give nothing. The spray follows how hard and
//  in which direction the ball came down.
//  The look: flat round dots with a darker rim (the painted ink), in the world's own ground colours (CURRENT_BIOME_CONFIG), the
//  dust clouds flat and fading. One draw call for all the dots and up to four for the rings; nothing is built while playing.
//  They follow the flight's slow motion (scan() gets the playback speed). Half as many at the automatic graphics level 4,
//  none at 5. Off with ?landfx=0 or localStorage golf_landfx = '0' (?landfx=1 turns them on again).
// ================================================================
(function (root) {
    'use strict';
    const MAX = 640;              // dots in the pool
    const RINGS = 4;              // water rings in the pool
    const G = 9.81, G_MOON = 1.62;

    // ---- pure helpers (tests/test_landing_fx.js) ----
    // the touchdowns between ticks from..to of a path (physics order: x east, y north, z up; vx, vy, vz), each
    // { k, x, y, z, vx, vy, vz }: where the falling speed suddenly drops (a bounce off the ground, or the ball stopping on it),
    // near the ground (groundAt(x, y) gives its height; a tree branch in the air is not a landing) and not too soft.
    function findImpacts(path, from, to, groundAt, minVz) {
        const out = [];
        if (!path || !path.length) return out;
        minVz = minVz || 1.5;
        for (let k = Math.max(1, from); k <= Math.min(to, path.length - 1); k++) {
            const q = path[k - 1], p = path[k];
            if (!(q.vz < -minVz)) continue;
            if (!(p.vz > q.vz + 1.0)) continue;                       // gravity only adds 0.05 m/s per tick downward: this is a hit
            const g = groundAt ? groundAt(p.x, p.y) : null;
            if (g !== null && g !== undefined && isFinite(g) && p.z - g > 0.35) continue;   // in the air: a tree, not the ground
            out.push({ k: k, x: p.x, y: p.y, z: (g !== null && g !== undefined && isFinite(g)) ? g : p.z, vx: q.vx, vy: q.vy, vz: q.vz });
        }
        return out;
    }

    // where the path ends in water: the physics stops the ball at the water (a shot coming down into it, or one rolling in) before it
    // writes that tick, so the path ends just above or beside the water with no rebound for findImpacts to find. surfAt(x, y) gives
    // { type, z }; the ball's next step (two ticks on along its velocity) is looked at. Returns { x, y, z, vx, vy, vz } or null.
    function endInWater(path, surfAt) {
        if (!path || !path.length || !surfAt) return null;
        const p = path[path.length - 1];
        if (p.phase === 'holed') return null;
        const nx = p.x + (p.vx || 0) * 0.01, ny = p.y + (p.vy || 0) * 0.01;
        const s = surfAt(nx, ny) || surfAt(p.x, p.y);
        if (!s || s.type !== 'WATER') return null;
        return { x: nx, y: ny, z: isFinite(s.z) ? s.z : p.z, vx: p.vx || 0, vy: p.vy || 0, vz: Math.min(p.vz || 0, -2) };
    }

    // what a surface throws up: 'sand', 'grit' (waste), 'turf' (fairway, tee, foregreen), 'green' (a few small flecks), 'rough' (semi, rough, deep,
    // fescue), 'water', 'snow', 'dust' (the moon), or null (out of bounds: nothing)
    function kindFor(type, world, snow) {
        if (type === 'WATER') return 'water';
        if (type === 'OB' || !type) return null;
        if (world === 'MOON') return 'dust';
        if (snow) return 'snow';
        if (type === 'SAND') return 'sand';
        if (type === 'WASTE') return 'grit';
        if (type === 'GREEN') return 'green';
        if (type === 'FAIRWAY' || type === 'TEE' || type === 'FOREGREEN') return 'turf';
        return 'rough';
    }

    // how much a touchdown throws: 0.15 (a soft one) to 1 (a full iron coming down steep), from the falling speed
    function strengthFor(vz) { return Math.max(0.15, Math.min(1, Math.abs(vz) / 20)); }

    // per kind: dots (at full strength), their size (m), how fast up and out (m/s), how many dust clouds, and the ground colour key
    const KINDS = {
        sand:  { n: 70, size: [0.07, 0.15], up: [2.5, 6.5], out: [1.0, 3.5], fwd: 0.35, puffs: 7, puffSize: 0.8, col: 'bunkerColor', def: '#e0d8a4' },
        grit:  { n: 36, size: [0.06, 0.12], up: [1.8, 4.5], out: [0.8, 2.6], fwd: 0.3, puffs: 5, puffSize: 0.7, col: 'wasteColor', def: '#c2af7c' },
        turf:  { n: 30, size: [0.08, 0.15], up: [1.2, 3.0], out: [0.5, 1.6], fwd: 0.3, puffs: 2, puffSize: 0.5, col: 'fairwayColor', def: '#79b84f' },
        green: { n: 10, size: [0.05, 0.09], up: [0.6, 1.6], out: [0.3, 0.9], fwd: 0.2, puffs: 0, col: 'greenColor', def: '#8acf72' },
        rough: { n: 40, size: [0.07, 0.13], up: [1.6, 3.8], out: [0.5, 1.8], fwd: 0.25, puffs: 0, col: 'roughColor', def: '#4c7d32' },
        water: { n: 60, size: [0.07, 0.14], up: [3.0, 8.0], out: [0.6, 2.2], fwd: 0.15, puffs: 0, col: null, def: '#e8f6ff' },
        snow:  { n: 44, size: [0.07, 0.14], up: [1.6, 4.0], out: [0.8, 2.4], fwd: 0.3, puffs: 7, puffSize: 0.75, col: null, def: '#f4f8ff' },
        dust:  { n: 46, size: [0.06, 0.12], up: [1.2, 3.2], out: [1.2, 3.6], fwd: 0.35, puffs: 6, puffSize: 0.9, col: 'roughColor', def: '#9a9a96', moon: true }
    };

    // ---- the scene part (browser only) ----
    let points = null, geo = null, rings = [], scene = null;
    let pos, col, size, alpha, soft;                       // attribute arrays
    const vel = new Float32Array(MAX * 3), life = new Float32Array(MAX), maxLife = new Float32Array(MAX);
    const grav = new Float32Array(MAX), drag = new Float32Array(MAX), grow = new Float32Array(MAX), floorY = new Float32Array(MAX);
    let next = 0, live = 0, lastT = 0, timeScale = 1, lastScan = 0;
    const seen = typeof WeakMap !== 'undefined' ? new WeakMap() : null;

    function wanted() {
        const q = typeof location !== 'undefined' ? location.search : '';
        try {
            if (/[?&]landfx=0\b/.test(q)) localStorage.setItem('golf_landfx', '0');
            else if (/[?&]landfx=1\b/.test(q)) localStorage.removeItem('golf_landfx');
            return localStorage.getItem('golf_landfx') !== '0';
        } catch (e) { return !/[?&]landfx=0\b/.test(q); }
    }
    let on = null;
    function enabled() { if (on === null) on = wanted(); return on; }
    function quality() { return root.AutoQuality && root.AutoQuality.level ? root.AutoQuality.level() : 1; }

    const VERT = [
        'attribute vec3 color;', 'attribute float size;', 'attribute float alpha;', 'attribute float soft;',
        'uniform float uScale;',
        'varying vec3 vCol;', 'varying float vAlpha;', 'varying float vSoft;',
        'void main() {',
        '  vCol = color; vAlpha = alpha; vSoft = soft;',
        '  vec4 mv = modelViewMatrix * vec4(position, 1.0);',
        '  gl_PointSize = size > 0.0 ? max(1.5, size * uScale / max(0.1, -mv.z)) : 0.0;',
        '  gl_Position = projectionMatrix * mv;',
        '}'
    ].join('\n');
    // a flat painted dot: one tone with a darker rim (the ink), a light fleck toward the sun; a dust cloud is a flat disc, a
    // little lighter in the middle, fading as it ages
    const FRAG = [
        'varying vec3 vCol;', 'varying float vAlpha;', 'varying float vSoft;',
        'void main() {',
        '  vec2 d = gl_PointCoord - 0.5; float r = length(d) * 2.0;',
        '  if (r > 1.0 || vAlpha <= 0.0) discard;',
        '  vec3 c = vCol;',
        '  if (vSoft < 0.5) {',
        '    c *= r > 0.7 ? (vSoft > 0.1 ? 0.9 : 0.74) : (length(d - vec2(-0.12, -0.12)) < 0.12 ? 1.08 : 1.0);',
        '    gl_FragColor = vec4(c, vAlpha);',
        '  } else {',
        '    gl_FragColor = vec4(c, vAlpha * (r > 0.82 ? 0.55 : 1.0));',
        '  }',
        '}'
    ].join('\n');

    function build() {
        scene = root.G && root.G.scene;
        if (!scene || typeof THREE === 'undefined') return false;
        geo = new THREE.BufferGeometry();
        pos = new Float32Array(MAX * 3); col = new Float32Array(MAX * 3);
        size = new Float32Array(MAX); alpha = new Float32Array(MAX); soft = new Float32Array(MAX);
        geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
        geo.setAttribute('size', new THREE.BufferAttribute(size, 1));
        geo.setAttribute('alpha', new THREE.BufferAttribute(alpha, 1));
        geo.setAttribute('soft', new THREE.BufferAttribute(soft, 1));
        ['position', 'color', 'size', 'alpha', 'soft'].forEach(function (n) { geo.attributes[n].setUsage(THREE.DynamicDrawUsage); });
        const mat = new THREE.ShaderMaterial({ uniforms: { uScale: { value: 600 } }, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false });
        points = new THREE.Points(geo, mat);
        points.name = 'LandingFx';
        points.frustumCulled = false;
        points.renderOrder = 5;
        points.onBeforeRender = function (renderer, sc, camera) {
            const h = renderer.getDrawingBufferSize ? renderer.getDrawingBufferSize(new THREE.Vector2()).y : 800;
            mat.uniforms.uScale.value = h / (2 * Math.tan((camera.fov || 60) * Math.PI / 360));
        };
        scene.add(points);
        for (let i = 0; i < RINGS; i++) {
            const m = new THREE.Mesh(new THREE.RingGeometry(0.86, 1.0, 40), new THREE.MeshBasicMaterial({ color: 0xf2fbff, transparent: true, depthWrite: false, opacity: 0 }));
            m.rotation.x = -Math.PI / 2; m.visible = false; m.renderOrder = 4; m.userData.t = 0; m.userData.life = 0; m.name = 'LandingFxRing';
            scene.add(m); rings.push(m);
        }
        return true;
    }

    function colourOf(key, def) {
        const cfg = root.CURRENT_BIOME_CONFIG || {};
        const c = new THREE.Color(key && cfg[key] ? (key === 'wasteColor' && root.ColourPlan ? root.ColourPlan.look(key, cfg[key]) : cfg[key]) : def);   // (the desert's sand flies up in the colour it lies in)
        return c;
    }
    function rnd(a, b) { return a + Math.random() * (b - a); }

    function emit(x, y, z, vx, vy, vz, sz, c, life0, g, dr, isSoft, gr) {
        const i = next; next = (next + 1) % MAX;
        pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
        vel[i * 3] = vx; vel[i * 3 + 1] = vy; vel[i * 3 + 2] = vz;
        col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
        size[i] = sz; alpha[i] = 1; soft[i] = +isSoft || 0;   // 0: a grain with the dark ink rim, 0.25: a light rim (water, snow), 1: a dust cloud
        life[i] = life0; maxLife[i] = life0; grav[i] = g; drag[i] = dr; grow[i] = gr || 0; floorY[i] = y - 0.02;
    }

    // one touchdown, in the picture's coordinates (x, height, z = -north), with the ball's velocity there (physics order)
    function burst(kind, x, y, z, vx, vy, vz) {
        const K = KINDS[kind]; if (!K) return;
        const s = strengthFor(vz), q = quality(), mul = q >= 4 ? 0.5 : 1;
        const n = Math.round(K.n * (0.3 + 0.7 * s) * mul);
        const base = colourOf(K.col, K.def);
        const dark = base.clone().multiplyScalar(0.8);
        // grass flecks against grass: lighter and yellower than the ground they come out of, or they are lost in it
        const fleck = base.clone().lerp(new THREE.Color(0.93, 0.9, 0.55), kind === 'rough' || kind === 'turf' || kind === 'green' ? 0.38 : 0);
        const puffCol = K.moon ? dark : (kind === 'snow' ? base : (kind === 'turf' ? fleck : base.clone().multiplyScalar(0.94)));   // a sand cloud a touch darker than the sand it hangs over
        const rimSoft = kind === 'water' || kind === 'snow';
        const g = K.moon ? G_MOON : G, dr = K.moon ? 0 : (kind === 'water' ? 0.6 : 1.2);
        // the ball's direction along the ground (picture coordinates: x, -north)
        const hs = Math.hypot(vx, vy) || 1, fx = vx / hs, fz = -vy / hs;
        for (let i = 0; i < n; i++) {
            const a = Math.random() * Math.PI * 2, out = rnd(K.out[0], K.out[1]) * (0.5 + 0.5 * s);
            const up = rnd(K.up[0], K.up[1]) * (0.45 + 0.55 * s) * (K.moon ? 0.55 : 1);
            const fw = K.fwd * hs * 0.12 * Math.random();
            let c = i % 3 === 0 ? dark : (i % 3 === 1 ? fleck : (kind === 'rough' || kind === 'turf' || kind === 'green' ? fleck : base));
            if (kind === 'rough' && i % 5 === 0) c = colourOf('linksColor', '#a8984e');   // a few straw bits
            emit(x, y + 0.03, z, Math.cos(a) * out + fx * fw, up, Math.sin(a) * out + fz * fw, rnd(K.size[0], K.size[1]), c,
                 K.moon ? rnd(2.4, 3.6) : rnd(0.9, 1.6), g, dr, rimSoft ? 0.25 : 0, 0);
        }
        // the dust clouds: flat discs that swell and fade where the ball went in
        const np = Math.round((K.puffs || 0) * (0.4 + 0.6 * s) * mul);
        for (let i = 0; i < np; i++) {
            const a = Math.random() * Math.PI * 2, r = rnd(0.1, 0.7);
            emit(x + Math.cos(a) * r, y + rnd(0.1, 0.5), z + Math.sin(a) * r, Math.cos(a) * rnd(0.3, 0.9) + fx * 0.5, rnd(0.25, 0.7) * (K.moon ? 0.4 : 1),
                 Math.sin(a) * rnd(0.3, 0.9) + fz * 0.5, K.puffSize * (0.5 + 0.5 * s) * rnd(0.6, 1.2), i % 3 ? puffCol : base,
                 K.moon ? rnd(2.2, 3.0) : rnd(1.0, 1.6), K.moon ? 0 : -0.15, 2.4, 1, 0.6);
        }
        if (kind === 'water') {
            // a column in the middle and rings spreading on the surface
            const cn = Math.round(16 * (0.4 + 0.6 * s) * mul), white = new THREE.Color(1, 1, 1);
            for (let i = 0; i < cn; i++) {
                const a = Math.random() * Math.PI * 2, o = rnd(0, 0.35);
                emit(x, y + 0.03, z, Math.cos(a) * o, rnd(5, 10) * (0.45 + 0.55 * s), Math.sin(a) * o, rnd(0.06, 0.12), white, rnd(1.0, 1.6), G, 0.4, 0.25, 0);
            }
            let used = 0;
            for (let i = 0; i < rings.length && used < 2; i++) {
                const m = rings[i]; if (m.userData.life > 0) continue;
                m.position.set(x, y + 0.03, z); m.userData.t = -used * 0.25; m.userData.life = 1.6; m.userData.max = (1.6 + 1.6 * s) * (used ? 1.4 : 1);
                m.scale.set(0.2, 0.2, 0.2); m.material.opacity = 0; m.visible = true; used++;
            }
        }
        live = MAX;
    }

    function update(dt) {
        if (!points) return;
        if (lastScan && performance.now() - lastScan > 600) timeScale = 1;   // the flight is over: real time again
        dt *= timeScale;
        if (live > 0) {
            let any = 0;
            for (let i = 0; i < MAX; i++) {
                if (life[i] <= 0) continue;
                life[i] -= dt;
                if (life[i] <= 0) { size[i] = 0; alpha[i] = 0; continue; }
                any++;
                const k = Math.exp(-drag[i] * dt);
                vel[i * 3] *= k; vel[i * 3 + 2] *= k; vel[i * 3 + 1] = vel[i * 3 + 1] * (soft[i] > 0.5 ? k : 1) - grav[i] * dt;
                pos[i * 3] += vel[i * 3] * dt; pos[i * 3 + 1] += vel[i * 3 + 1] * dt; pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
                if (soft[i] < 0.5 && pos[i * 3 + 1] < floorY[i]) {   // a grain back on the ground lies still and fades
                    pos[i * 3 + 1] = floorY[i]; vel[i * 3] = vel[i * 3 + 1] = vel[i * 3 + 2] = 0; life[i] = Math.min(life[i], 0.35);
                }
                const f = life[i] / maxLife[i];
                if (soft[i] > 0.5) { size[i] *= 1 + grow[i] * dt; alpha[i] = 0.5 * Math.min(1, f * 1.6) * Math.min(1, (1 - f) * 20 + 0.35); }
                else alpha[i] = Math.min(1, f * 4);
            }
            live = any;
            ['position', 'size', 'alpha', 'color', 'soft'].forEach(function (n) { geo.attributes[n].needsUpdate = true; });
        }
        for (let i = 0; i < rings.length; i++) {
            const m = rings[i]; if (m.userData.life <= 0) continue;
            m.userData.t += dt;
            const t = m.userData.t; if (t < 0) continue;
            const f = Math.min(1, t / m.userData.life), sc = 0.2 + (m.userData.max - 0.2) * (1 - (1 - f) * (1 - f));
            m.scale.set(sc, sc, sc); m.material.opacity = 0.8 * (1 - f);
            if (f >= 1) { m.userData.life = 0; m.visible = false; }
        }
    }

    // arcade.html, as the flight plays: the touchdowns between the last tick looked at and this one throw their effect
    function scan(path, from, to, speed) {
        if (!enabled() || !path) return;
        if (quality() >= 5) return;
        if (!points && !build()) return;
        timeScale = speed > 0 ? speed : 1; lastScan = performance.now();
        let done = 0;
        if (seen) { done = seen.get(path) || 0; from = Math.max(from, done + 1); seen.set(path, Math.max(done, to)); }
        const gat = function (x, y) { const s = root.localGetTerrainAt ? root.localGetTerrainAt(x, y) : null; return s ? s.z : null; };
        const hits = findImpacts(path, from, to, gat);
        for (let h = 0; h < hits.length; h++) {
            const p = hits[h];
            const surf = root.localGetTerrainAt ? root.localGetTerrainAt(p.x, p.y) : null;
            if (root.MiniGameShell && root.MiniGameShell.surface(p.x, -p.y)) continue;   // on a mini game's road: nothing to throw up
            const kind = kindFor(surf ? surf.type : 'FAIRWAY', root.ACTIVE_BIOME, !!root._snowLayerActive);
            if (kind) burst(kind, p.x, p.z, -p.y, p.vx, p.vy, p.vz);
        }
        // the end of the path, once: into the water (see endInWater)
        if (to >= path.length - 1 && (!seen || done < path.length - 1)) {
            const w = endInWater(path, function (x, y) { return root.localGetTerrainAt ? root.localGetTerrainAt(x, y) : null; });
            if (w) burst('water', w.x, w.z, -w.y, w.vx, w.vy, w.vz);
        }
    }

    // the frame loop: real time (the flight's slow motion comes in through scan)
    function tick() {
        const now = performance.now(), dt = lastT ? Math.min(0.1, (now - lastT) / 1000) : 0; lastT = now;
        if (points) update(dt);
        if (typeof requestAnimationFrame !== 'undefined') requestAnimationFrame(tick);
    }
    if (typeof requestAnimationFrame !== 'undefined') requestAnimationFrame(tick);

    root.LandingFx = {
        findImpacts: findImpacts, endInWater: endInWater, kindFor: kindFor, strengthFor: strengthFor, KINDS: KINDS,
        scan: scan,
        // for tests and the console: throw one effect at a point in the picture (x, height, z) as if the ball came down at speed vz
        test: function (kind, x, y, z, vz) { if (!points && !build()) return false; burst(kind, x, y, z, 0, 10, -(vz || 15)); return true; },
        live: function () { return live; },
        setEnabled: function (v) { on = !!v; try { if (v) localStorage.removeItem('golf_landfx'); else localStorage.setItem('golf_landfx', '0'); } catch (e) { /* private mode */ } },
        isEnabled: enabled
    };
    if (typeof module !== 'undefined' && module.exports) module.exports = root.LandingFx;
})(typeof window !== 'undefined' ? window : globalThis);
