/*
 * THE LIE'S GRASS (2026-12): the grass right round a ball at rest in the rough.
 *
 * The rough's tufts (terrain-shells.js) are cards a metre or so apart: from the shot camera a ball in the rough sat on a bare painted
 * floor, as on a lawn, with the tufts further off. Here, while the ball lies still in semi-rough, rough, deep rough or links fescue, a
 * small patch of single blades grows round it (about a metre across), denser close to the ball, a few crossing its lower part, so it
 * reads as lying in the grass. How tall and how thick follows the lie: semi-rough a short fringe, rough up to the ball's middle, deep
 * rough over much of it (the lie's penalty is seen), fescue wispy and straw-coloured. The top of the ball always stays in sight: the
 * blades nearest it are held lower. Only the look: the lie and the physics are as before (localGetTerrainAt, the visual sink in
 * arcade.html). Deterministic per spot. Painted light (TOON_LIGHT_GLSL), as the fences.
 */
(function (root) {
    'use strict';
    if (typeof root === 'undefined') return;

    const BALL_R = 0.0427;   // the ball mesh's radius (metres)
    // per lie: blades, reach (m), height range (m), the height cap at the ball's edge (m), straw share, colour key, light (root, + to the tip:
    // as light as the tufts beside them under the painted light; the fescue's own colour is already a light straw)
    const KINDS = {
        'SEMI-ROUGH': { n: 110, reach: 0.38, h: [0.022, 0.045], cap: 0.03, straw: 0.0, key: 'semiColor', fb: '#659a3f', light: [1.15, 0.45] },
        'ROUGH':      { n: 240, reach: 0.48, h: [0.05, 0.11], cap: 0.05, straw: 0.06, key: 'roughColor', fb: '#4c7d32', light: [1.2, 0.5] },
        'DEEP ROUGH': { n: 300, reach: 0.55, h: [0.09, 0.19], cap: 0.075, straw: 0.22, key: 'fescueColor', fb: '#315b2b', light: [1.25, 0.55] },
        'FESCUE':     { n: 170, reach: 0.5, h: [0.08, 0.17], cap: 0.065, straw: 0.45, key: 'linksColor', fb: '#a8984e', light: [0.92, 0.35] }
    };
    const STRAW = [0.74, 0.66, 0.42];

    function hash(a, b, c) {
        let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 1274126177);
        h = Math.imul(h ^ (h >>> 13), 1274126177);
        return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
    }
    function rgb(hex, fb) {
        const m = /^#?([0-9a-f]{6})$/i.exec(hex || '') || /^#?([0-9a-f]{6})$/i.exec(fb);
        const v = parseInt(m[1], 16);
        return [(v >> 16 & 255) / 255, (v >> 8 & 255) / 255, (v & 255) / 255];
    }

    // the blades of one spot: positions and colours of a flat list of triangles (a blade is two segments, three triangles, bent)
    function blades(kind, bx, bz, groundAt, cfg) {
        const k = KINDS[kind];
        if (!k) return null;
        const base = rgb(cfg && cfg[k.key], k.fb);
        const pos = [], col = [];
        const sx = Math.round(bx * 50), sz = Math.round(bz * 50);   // the spot (2 cm): the same patch for the same lie
        for (let i = 0; i < k.n; i++) {
            const r1 = hash(sx, sz, i * 9 + 1), r2 = hash(sx, sz, i * 9 + 2), r3 = hash(sx, sz, i * 9 + 3), r4 = hash(sx, sz, i * 9 + 4);
            const r5 = hash(sx, sz, i * 9 + 5), r6 = hash(sx, sz, i * 9 + 6), r7 = hash(sx, sz, i * 9 + 7);
            // denser near the ball: the distance from its edge drawn toward it
            const d = BALL_R * 1.02 + Math.pow(r1, 1.6) * (k.reach - BALL_R);
            const a = r2 * Math.PI * 2;
            const x = bx + Math.cos(a) * d, z = bz + Math.sin(a) * d;
            let h = k.h[0] + (k.h[1] - k.h[0]) * r3;
            // the blades by the ball: held low enough that its top is seen (a little over the cap right at its edge, full height by 0.2 m)
            const t = Math.min(1, Math.max(0, (d - BALL_R) / 0.16));
            h = Math.min(h, k.cap * (0.75 + 0.5 * r4) + t * (k.h[1] - k.cap));
            const w = (kind === 'FESCUE' ? 0.005 : 0.009) + r5 * 0.007;   // fescue: hair-fine
            const yaw = r6 * Math.PI * 2, lean = (0.15 + r7 * 0.45) * h;  // a blade leans one way, more at its tip
            const lx = Math.cos(yaw), lz = Math.sin(yaw), px = -lz, pz = lx;   // lean direction and across the blade
            const y0 = groundAt(x, z) - 0.004;
            // colour: dark at the root, lighter to the tip, some straw
            const straw = Math.min(1, k.straw * (0.4 + 1.2 * hash(sx, sz, i * 9 + 8)));
            const tone = 0.88 + 0.24 * hash(sx, sz, i * 9 + 9);
            const shade = function (f) {   // f: 0 root .. 1 tip
                const c = [], g = (k.light[0] + k.light[1] * f) * tone;
                for (let q = 0; q < 3; q++) c.push((base[q] * (1 - straw) + STRAW[q] * straw) * g);
                return c;
            };
            const p0 = [x + px * w, y0, z + pz * w], p1 = [x - px * w, y0, z - pz * w];
            const mid = 0.55, mw = w * 0.65;
            const mx = x + lx * lean * mid * mid, mz = z + lz * lean * mid * mid, my = y0 + h * mid;
            const p2 = [mx + px * mw, my, mz + pz * mw], p3 = [mx - px * mw, my, mz - pz * mw];
            const p4 = [x + lx * lean, y0 + h * (0.97 - 0.12 * r7), z + lz * lean];
            const c0 = shade(0), c1 = shade(mid), c2 = shade(1);
            const tri = function (a1, b1, c1x, ca, cb, cc) { pos.push(a1[0], a1[1], a1[2], b1[0], b1[1], b1[2], c1x[0], c1x[1], c1x[2]); col.push(ca[0], ca[1], ca[2], cb[0], cb[1], cb[2], cc[0], cc[1], cc[2]); };
            tri(p0, p1, p2, c0, c0, c1); tri(p1, p3, p2, c0, c1, c1); tri(p2, p3, p4, c1, c1, c2);
        }
        return { pos: pos, col: col, count: k.n };
    }

    let mesh = null, mat = null, shownKey = '', still = 0;
    const last = { x: NaN, y: NaN, z: NaN };

    function material() {
        if (mat) return mat;
        const THREE = root.THREE;
        mat = new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true, side: THREE.DoubleSide });
        mat.name = 'lie_grass';
        mat.onBeforeCompile = function (shader) {
            if (typeof root.toonUniforms !== 'function' || !root.TOON_PARS_GLSL || !root.TOON_LIGHT_GLSL) return;
            root.toonUniforms(shader, null);
            shader.uniforms.uKeepColors = { value: 1.0 };
            shader.fragmentShader = root.TOON_PARS_GLSL + shader.fragmentShader.replace('#include <tonemapping_fragment>', root.TOON_LIGHT_GLSL);
        };
        mat.customProgramCacheKey = function () { return 'painted-lie-grass'; };
        return mat;
    }

    function hide() { if (mesh) mesh.visible = false; shownKey = ''; }

    function show(kind, b) {
        const THREE = root.THREE, scene = root._arcadeScene || root.scene;
        if (!THREE || !scene) return;
        const key = kind + ':' + b.x.toFixed(2) + ':' + b.z.toFixed(2);
        if (key === shownKey && mesh && mesh.visible) return;
        const gh = typeof root.getTerrainHeight === 'function' ? root.getTerrainHeight : function () { return b.y - BALL_R; };
        const out = blades(kind, b.x, b.z, gh, root.CURRENT_BIOME_CONFIG || {});
        if (!out) { hide(); return; }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(out.pos, 3));
        geo.setAttribute('color', new THREE.Float32BufferAttribute(out.col, 3));
        geo.computeVertexNormals();
        if (!mesh) {
            mesh = new THREE.Mesh(geo, material());
            mesh.name = 'lie_grass';
            mesh.frustumCulled = false;
            mesh.renderOrder = 122;
            scene.add(mesh);
        } else {
            mesh.geometry.dispose();
            mesh.geometry = geo;
            if (mesh.parent !== scene) scene.add(mesh);
        }
        mesh.visible = true;
        shownKey = key;
    }

    // every frame: the ball still for a few frames, on a lie that has grass -> the patch; moving, hidden or elsewhere -> none
    function update() {
        const b = root.ballMesh;
        if (!b || !b.visible || typeof root.localGetTerrainAt !== 'function') { still = 0; hide(); return; }
        const p = b.position;
        const moved = Math.abs(p.x - last.x) + Math.abs(p.y - last.y) + Math.abs(p.z - last.z);
        last.x = p.x; last.y = p.y; last.z = p.z;
        if (!(moved < 0.002)) { still = 0; if (moved > 0.01) hide(); return; }
        if (++still < 4) return;
        if (shownKey && mesh && mesh.visible) return;
        let kind = null;
        try { const s = root.localGetTerrainAt(p.x, -p.z); kind = s && s.type; } catch (e) { kind = null; }
        if (!KINDS[kind]) { hide(); return; }
        show(kind, p);
    }

    function loop() { try { update(); } catch (e) { /* never break the frame */ } root.requestAnimationFrame(loop); }
    if (root.requestAnimationFrame) root.requestAnimationFrame(loop);

    root.LieGrass = {
        KINDS: KINDS,
        blades: blades,
        update: update,
        refresh: function () { shownKey = ''; still = 0; },   // a new world's colours, or the ball put down again on the same spot
        mesh: function () { return mesh; },
        shown: function () { return shownKey; }
    };
})(typeof window !== 'undefined' ? window : undefined);
