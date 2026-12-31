// ================================================================
//  THE MAP IN FLIGHT: one picture of the ground, moved
//
//  While the ball flies the minimap's frame follows it (it slides, turns and closes in on the flag) and the map is drawn anew about 20
//  times a second. The world on it stands still and is seen from straight above, so it does not have to be drawn 20 times: it is drawn
//  once, a little larger and finer than the box, and each new frame is cut out of that picture. What moves (the tracer, the ball's dot)
//  is drawn over it. The picture is taken again when the frame leaves it, when the frame has closed in so far that it would look soft,
//  or when the player changed something: two to five times in a flight instead of about a hundred.
//
//  MapStill.draw(renderer, target, camera, key, movers, drawWorld): draws the camera's frame into target.
//  MapStill.fits(still, frame), MapStill.frame(camera): the decision, without a browser (tests/test_map_still.js).
// ================================================================
(function (root) {
    'use strict';
    const GROW = 1.15;   // how much wider than the frame the picture is taken
    const FINE = 1.5;    // its pixels per pixel of the map's own picture (at most MAX_PX a side)
    const SOFT = 0.6;    // taken again below this many of its pixels per pixel of the map's own picture (which is itself 1.5 a screen pixel)
    const MAX_PX = 2048;
    const LAYER = 7;     // the movers' and the lights' layer: the same lights, so the same shader programs as in the main picture

    // a straight-down camera's frame on the ground: its middle, its right and up on the ground, its edges
    function frame(cam) {
        const m = cam.matrixWorld.elements;
        return { x: cam.position.x, z: cam.position.z, rx: m[0], rz: m[2], ux: m[4], uz: m[6], l: cam.left, r: cam.right, t: cam.top, b: cam.bottom };
    }
    // a corner of frame f (0..1, 0..1) in the still's own picture (0..1, 0..1)
    function at(s, f, u, v) {
        const a = f.l + (f.r - f.l) * u, b = f.b + (f.t - f.b) * v;
        const dx = f.x + f.rx * a + f.ux * b - s.x, dz = f.z + f.rz * a + f.uz * b - s.z;
        return [(dx * s.rx + dz * s.rz - s.l) / (s.r - s.l), (dx * s.ux + dz * s.uz - s.b) / (s.t - s.b)];
    }
    // can the frame f (w pixels wide) be cut out of the still s?
    function fits(s, f, w, key) {
        if (!s || s.key !== key) return false;
        if ((s.px / (s.r - s.l)) / (w / (f.r - f.l)) < SOFT) return false;
        for (let i = 0; i < 4; i++) {
            const p = at(s, f, i & 1, i >> 1);
            if (p[0] < 0 || p[0] > 1 || p[1] < 0 || p[1] > 1) return false;
        }
        return true;
    }
    // the larger frame to take the picture of
    function grown(f) {
        const cx = (f.l + f.r) / 2, cy = (f.b + f.t) / 2, w = (f.r - f.l) / 2 * GROW, h = (f.t - f.b) / 2 * GROW;
        return Object.assign({}, f, { l: cx - w, r: cx + w, b: cy - h, t: cy + h });
    }

    let still = null, rt = null, cam = null, quad = null, quadScene = null, quadCam = null, taken = 0;

    function take(renderer, target, camera, key, movers, drawWorld) {
        const THREE = root.THREE, g = grown(frame(camera));
        const k = Math.min(FINE, MAX_PX / Math.max(target.width, target.height)), W = Math.round(target.width * k), H = Math.round(target.height * k);
        if (!rt || rt.width !== W || rt.height !== H) {
            if (rt) rt.dispose();
            rt = new THREE.WebGLRenderTarget(W, H, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
        }
        cam = cam || new THREE.OrthographicCamera();
        cam.copy(camera, false);
        cam.left = g.l; cam.right = g.r; cam.top = g.t; cam.bottom = g.b;
        cam.updateProjectionMatrix(); cam.updateMatrixWorld();
        const seen = movers.map(function (m) { return m.visible; });
        movers.forEach(function (m) { m.visible = false; });
        renderer.setRenderTarget(rt);
        renderer.clear(true, true, false);
        try { drawWorld(cam); } finally { movers.forEach(function (m, i) { m.visible = seen[i]; }); renderer.setRenderTarget(target); }
        still = Object.assign(g, { px: W, key: key });
        taken++;
    }

    function draw(renderer, target, camera, key, movers, drawWorld) {
        const THREE = root.THREE;
        camera.updateMatrixWorld();
        movers = movers.filter(Boolean);
        const f = frame(camera);
        if (!fits(still, f, target.width, key)) take(renderer, target, camera, key, movers, drawWorld);
        if (!quad) {
            quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
            quadScene = new THREE.Scene();
            quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
                uniforms: { map: { value: null }, o: { value: new THREE.Vector2() }, x: { value: new THREE.Vector2() }, y: { value: new THREE.Vector2() } },
                vertexShader: 'uniform vec2 o, x, y; varying vec2 vAt; void main() { vAt = o + uv.x * x + uv.y * y; gl_Position = vec4(position.xy, 0.0, 1.0); }',
                fragmentShader: 'uniform sampler2D map; varying vec2 vAt; void main() { gl_FragColor = vec4(texture2D(map, vAt).rgb, 1.0); }',
                depthTest: false, depthWrite: false
            }));
            quad.frustumCulled = false;
            quadScene.add(quad);
        }
        const o = at(still, f, 0, 0), x = at(still, f, 1, 0), y = at(still, f, 0, 1), U = quad.material.uniforms;
        U.map.value = rt.texture; U.o.value.set(o[0], o[1]); U.x.value.set(x[0] - o[0], x[1] - o[1]); U.y.value.set(y[0] - o[0], y[1] - o[1]);
        renderer.render(quadScene, quadCam);
        const show = movers.filter(function (m) { return m.visible; });
        if (!show.length) return;
        const scene = root.G.scene, bg = scene.background, mask = camera.layers.mask;
        scene.children.forEach(function (c) { if (c.isLight) c.layers.enable(LAYER); });
        show.forEach(function (m) { m.layers.enable(LAYER); });
        scene.background = null;   // a colour there would clear the picture just laid
        camera.layers.set(LAYER);
        try { renderer.render(scene, camera); } finally { scene.background = bg; camera.layers.mask = mask; show.forEach(function (m) { m.layers.disable(LAYER); }); }
    }

    // the flight is over: the next one takes its own picture (another hour, another hole, trees that have come since)
    function end() { still = null; }

    root.MapStill = { frame: frame, at: at, fits: fits, grown: grown, draw: draw, end: end, taken: function () { return taken; } };
    if (typeof module !== 'undefined' && module.exports) module.exports = root.MapStill;
})(typeof window !== 'undefined' ? window : globalThis);
