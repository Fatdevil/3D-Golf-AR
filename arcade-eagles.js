// ================================================================
//  EAGLES (2026-12) — window.Eagles
//  One or two painted eagles (animals/toon-eagle.glb, tools/animals/build_toon_eagle.py) circling high over the play: pure scenery.
//  They are never in placedTrees, the shot physics or the server's, so a ball cannot touch them and a shot is the same with or
//  without them.
//  Where: each circles (radius 45-85 m, 75-140 m over the ground) round a centre that drifts slowly after the ball (window.ballPos,
//  about a minute to catch up), so they stay over the hole being played without following the flight camera. They bank into the turn,
//  rise and sink a little, and now and then give two to four wingbeats (the model's morph targets wingsUp / wingsDown, set here from
//  the same curve as its "flap" animation), else they glide.
//  Which worlds: not on the moon; one eagle, two in some worlds (PER_WORLD). Hidden at the automatic graphics level 5.
//  The model is loaded only when a world wants eagles. Off with ?eagles=0 or localStorage golf_eagles = '0' (?eagles=1 turns them on
//  again); prefers-reduced-motion keeps them gliding (no wingbeats).
//  No shadow (at that height the shadow map does not reach them anyway). The update runs in the bird's onBeforeRender, as the clouds',
//  so animate() needs no call; frustumCulled is off on the bird so it keeps flying when out of view.
// ================================================================
(function (root) {
    'use strict';
    const FILE = 'animals/toon-eagle.glb?v=1';
    const SCALE = 1.5;          // a little larger than life (2.5 m span -> 3.7 m), so it reads from the ground at 100 m
    const EMISSIVE = 0.55;      // the share of its own painted colour the bird gives off (see load)
    const PER_WORLD = { MOON: 0, AUTUMN: 2, WINTER: 2, SNOW: 2, DESERT_COLD: 2 };   // the rest: 1

    // the "flap" curve of the model (24 frames: up 0 - 5 glide - 10 down - 16 - 24 up), as weights { up, down } at phase p (0-1)
    const KEYS = [[0, 1, 0], [5 / 24, 0, 0], [10 / 24, 0, 1], [16 / 24, 0, 0.3], [1, 1, 0]];
    function flapWeights(p) {
        p = p - Math.floor(p);
        for (let i = 0; i < KEYS.length - 1; i++) {
            const a = KEYS[i], b = KEYS[i + 1];
            if (p <= b[0]) {
                let t = (p - a[0]) / (b[0] - a[0]);
                t = t * t * (3 - 2 * t);
                return { up: a[1] + (b[1] - a[1]) * t, down: a[2] + (b[2] - a[2]) * t };
            }
        }
        return { up: 1, down: 0 };
    }
    // a burst of n beats starts and ends where both weights are 0 (phase 5/24), so a glide runs into it and out of it without a jump
    const GLIDE_P = 5 / 24;
    function burstWeights(t, n, period) {
        const p = GLIDE_P + t / period;
        if (t < 0 || p >= GLIDE_P + n) return { up: 0, down: 0 };
        return flapWeights(p);
    }

    function countFor(world) {
        const w = String(world || 'GLOBAL');
        return Object.prototype.hasOwnProperty.call(PER_WORLD, w) ? PER_WORLD[w] : 1;
    }

    function wanted() {
        const q = typeof location !== 'undefined' ? location.search : '';
        try {
            if (/[?&]eagles=0\b/.test(q)) localStorage.setItem('golf_eagles', '0');
            else if (/[?&]eagles=1\b/.test(q)) localStorage.removeItem('golf_eagles');
            return localStorage.getItem('golf_eagles') !== '0';
        } catch (e) { return !/[?&]eagles=0\b/.test(q); }
    }

    function reducedMotion() {
        try { return !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { return false; }
    }

    // a seeded random, so a world's eagles fly the same way each time
    function rng(seed) { let a = seed >>> 0; return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
    function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

    let template = null, loading = false, world = null, enabled = wanted();
    const birds = [];
    const centre = { x: 0, z: 0, set: false };
    let lastT = 0;

    function ground(x, z) {
        try { const h = root.getTerrainHeight ? root.getTerrainHeight(x, z) : 0; return isFinite(h) ? h : 0; } catch (e) { return 0; }
    }

    function load() {
        if (template || loading || typeof THREE === 'undefined' || !THREE.GLTFLoader) return;
        loading = true;
        new THREE.GLTFLoader().load(FILE, function (g) {
            g.scene.traverse(function (o) {
                if (!o.isMesh) return;
                o.castShadow = false; o.receiveShadow = false; o.frustumCulled = false;
                // the painted light is in the picture (light tops, dark undersides), as in the painted trees: the bird gives off part of its
                // own colour, so from below (where the game has only its ambient light) it is a painted dark brown with a white tail, not black
                const m = o.material;
                if (m && m.map && m.emissive) { m.emissive.setRGB(1, 1, 1); m.emissiveMap = m.map; m.emissiveIntensity = EMISSIVE; m.needsUpdate = true; }
            });
            template = g.scene;
            loading = false;
            world = null;   // build now
            ensure();
        }, undefined, function (e) { loading = false; console.warn('Eagles: the model did not load', e); });
    }

    function clear() {
        birds.forEach(function (b) { if (b.obj.parent) b.obj.parent.remove(b.obj); });
        birds.length = 0;
    }

    function build(scene, w) {
        clear();
        world = w;
        const n = enabled ? countFor(w) : 0;
        if (!n) return;
        if (!template) { load(); world = null; return; }
        const r = rng(hash(w) ^ 0x9e3779b9);
        for (let i = 0; i < n; i++) {
            const obj = template.clone(true);
            obj.scale.setScalar(SCALE);
            let mesh = null;
            obj.traverse(function (o) { if (o.isMesh && o.morphTargetDictionary) mesh = o; });
            const b = {
                obj: obj, mesh: mesh,
                radius: 45 + r() * 40, height: 75 + r() * 65,
                dir: r() < 0.5 ? 1 : -1, angle: r() * Math.PI * 2,
                speed: 10 + r() * 3,                  // m/s along the circle
                off: { x: (r() - 0.5) * 70, z: (r() - 0.5) * 70 },   // the circle's own offset from the shared centre
                bobPhase: r() * 6.28, nextBurst: 2 + r() * 10, burstT: -1, beats: 3, period: 0.9 + r() * 0.2,
                up: mesh ? mesh.morphTargetDictionary.wingsUp : -1, down: mesh ? mesh.morphTargetDictionary.wingsDown : -1
            };
            if (mesh) {
                mesh.onBeforeRender = function () { tick(); };
            }
            scene.add(obj);
            birds.push(b);
        }
        lastT = 0;
        tick();
    }

    const _fwd = typeof THREE !== 'undefined' ? new THREE.Vector3() : null;
    const _ex = typeof THREE !== 'undefined' ? new THREE.Vector3() : null;
    let tickedAt = -1;
    function tick() {
        const now = performance.now();
        if (now === tickedAt) return;    // once a frame, whichever bird draws first
        tickedAt = now;
        const t = now / 1000;
        const dt = lastT ? Math.min(0.1, t - lastT) : 0;
        lastT = t;
        const lowest = lowestQuality();
        // the shared centre drifts after the ball (about a minute's lag)
        const bp = root.ballPos;
        if (bp && isFinite(bp.x)) {
            if (!centre.set) { centre.x = bp.x; centre.z = bp.z; centre.set = true; }
            const k = 1 - Math.exp(-dt / 25);
            centre.x += (bp.x - centre.x) * k;
            centre.z += (bp.z - centre.z) * k;
        }
        const still = reducedMotion();
        birds.forEach(function (b) {
            b.obj.visible = !lowest;
            if (lowest) return;
            b.angle += b.dir * (b.speed / b.radius) * dt;
            const cx = centre.x + b.off.x, cz = centre.z + b.off.z;
            const x = cx + Math.cos(b.angle) * b.radius, z = cz + Math.sin(b.angle) * b.radius;
            const bob = Math.sin(t * 0.21 + b.bobPhase) * 6;
            const y = Math.max(ground(cx, cz), ground(x, z)) + b.height + bob;
            b.obj.position.set(x, y, z);
            // face along the circle (the beak is +z, as lookAt turns it), then bank into the turn: the inner wing down
            const tx = -Math.sin(b.angle) * b.dir, tz = Math.cos(b.angle) * b.dir;
            const climb = Math.cos(t * 0.21 + b.bobPhase) * 0.05;
            _fwd.set(x + tx, y + climb, z + tz);
            b.obj.rotation.set(0, 0, 0);
            b.obj.lookAt(_fwd);
            b.obj.updateMatrix();
            _ex.setFromMatrixColumn(b.obj.matrix, 0);
            const inward = (cx - x) * _ex.x + (cz - z) * _ex.z;      // > 0: the +x wing is the inner one
            const bank = 0.32 + 0.1 * Math.sin(t * 0.37 + b.bobPhase);
            b.obj.rotateZ(inward > 0 ? -bank : bank);   // +z roll lifts the +x wing
            // wingbeats now and then
            let w = { up: 0, down: 0 };
            if (!still) {
                if (b.burstT >= 0) {
                    b.burstT += dt;
                    w = burstWeights(b.burstT, b.beats, b.period);
                    if (b.burstT > b.beats * b.period + 0.2) { b.burstT = -1; b.nextBurst = 7 + Math.random() * 14; }
                } else if ((b.nextBurst -= dt) <= 0) {
                    b.burstT = 0; b.beats = 2 + Math.floor(Math.random() * 3);
                }
            }
            if (b.mesh && b.mesh.morphTargetInfluences) {
                if (b.up >= 0) b.mesh.morphTargetInfluences[b.up] = w.up;
                if (b.down >= 0) b.mesh.morphTargetInfluences[b.down] = w.down;
            }
        });
    }

    // hidden at the lowest graphics level
    function lowestQuality() { return !!(root.AutoQuality && root.AutoQuality.level && root.AutoQuality.level() >= 5); }

    function ensure() {
        const scene = root.G && root.G.scene;
        if (!scene || typeof THREE === 'undefined') return false;
        const w = String(root.ACTIVE_BIOME || 'GLOBAL');
        if (w !== world) build(scene, w);
        // a hidden bird gets no onBeforeRender, so tick() cannot show it again: do it here once the quality is back up
        else if (!lowestQuality()) birds.forEach(function (b) { b.obj.visible = true; });
        return true;
    }

    root.Eagles = {
        setEnabled: function (on) {
            enabled = !!on;
            try { if (on) localStorage.removeItem('golf_eagles'); else localStorage.setItem('golf_eagles', '0'); } catch (e) {}
            world = null; ensure();
        },
        isEnabled: function () { return enabled; },
        count: function () { return birds.length; },
        birds: function () { return birds.map(function (b) { return b.obj; }); },
        rebuild: function () { world = null; ensure(); },
        _circle: function (i) { const b = birds[i]; return b ? { x: centre.x + b.off.x, z: centre.z + b.off.z, r: b.radius } : null; },   // the smoke test
        _forceBeat: function () { birds.forEach(function (b) { b.nextBurst = 0; }); },   // the smoke test: a wingbeat now
        // pure, for the unit test
        flapWeights: flapWeights, burstWeights: burstWeights, countFor: countFor, PER_WORLD: PER_WORLD
    };
    // a world change does not call anything here: look once a second (as the clouds do)
    if (typeof setInterval !== 'undefined' && typeof document !== 'undefined') setInterval(ensure, 1000);
})(typeof window !== 'undefined' ? window : globalThis);
