/* CONTACT SHADOWS (2026-12): a soft dark patch where things meet the ground.
 *
 * The sun's shadow map covers only 80 m round the ball (arcade.html SHADOW_HALF), and even inside it a tree or a rock in the painted
 * light can look as if it floats. This adds the shade that is always there where something stands on the ground, whatever the sun:
 *   - under every placed object (window.placedTrees): a darker patch round its foot (a tree's trunk, a whole rock), and under a tree
 *     a faint wide one under its crown;
 *   - at the foot of a slope (a mountain, a mound, a bank): the ground there is darker where it bends upwards (the cavity: the
 *     blurred height above the ground's own height);
 *   - under the ball: a small dark spot that fades as the ball lifts off (a uniform, uBallC: no picture).
 *
 * The first two are painted once into one picture over the whole plate (CONTACT_N x CONTACT_N, luminance: the objects, alpha: the
 * cavity) and drawn again only when the objects or the ground change (checked about once a second, never while the ball is in the
 * air). The ground's shader and the grass tufts read it (terrain-shells.js CONTACT_GLSL): no extra triangle, no extra draw call.
 * The map's bunkers and greens take no cavity shade (the shader leaves them out), and it is off in the minimap.
 *
 * ?contact=0 turns it off (remembered as golf_contact), ?contact=1 on again. Off at AutoQuality's lowest level.
 * Pure parts (footprint, stamp, cavity) are exported for the tests.
 */
(function (root) {
    'use strict';

    const CONTACT_N = 1536;            // texels across the 600 m plate: 0.39 m each
    const BASE_DARK = 0.7;             // the darkest under an object's foot
    const CROWN_DARK = 0.2;            // the darkest under a tree's crown
    const CAVITY_BLUR = 8;             // the cavity's blur, in grid cells (1 m each), run twice
    const CAVITY_LO = 0.3, CAVITY_HI = 2.2, CAVITY_DARK = 0.6;

    function smooth(a, b, x) { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }

    // An object's footprint: rb, the radius of its foot (the patch reaches a little past it), rc, a tree crown's radius (0: none).
    // null for what does not stand on the ground (clouds, the backdrop's mountains).
    function footprint(def, scale) {
        if (!def || def.isCloud) return null;
        const sub = def.subcat || '';
        if (sub === 'MOUNTAINS' || sub === 'CLOUDS') return null;
        const s = scale || 1, ph = def.physics || {}, th = def.targetHeight || 0;
        const treeLike = sub === 'TREES' || sub === 'PLANTS';
        let rb, rc = 0;
        if (ph.type === 'profile') {
            const sl = ph.slices && ph.slices[0];
            rb = Math.max((ph.trunk && ph.trunk.r) || 0, sl && sl.r ? sl.r * 0.8 : 0, 0.15);
            rc = ph.reach || th * 0.3;
        } else if (ph.type === 'tree') {
            rb = Math.max(ph.trunkRadius || 0, 0.15);
            rc = ph.crownRadius || th * 0.3;
        } else if (ph.radius) {
            rb = ph.radius;
        } else if (treeLike) {
            rb = 0.35; rc = th * 0.25;
        } else {
            rb = Math.max(0.3, Math.min(3, th * 0.25));
        }
        if (!treeLike) rc = 0;
        rb *= s; rc *= s;
        return { rb: Math.min(rb, 20), rc: Math.min(rc, 25) };
    }

    // world (x, z) -> texel (column i, row j): the terrain's uv (u = x / size + 0.5, v = 0.5 - z / size), row j at v = (j + 0.5) / n
    function toTexel(x, z, size, n) { return { i: (x / size + 0.5) * n - 0.5, j: (0.5 - z / size) * n - 0.5 }; }

    // Paints the objects' darkness (0..1) into dark (Float32Array n * n). objs: [{x, z, rb, rc}].
    function stamp(dark, n, size, objs) {
        const tx = size / n;
        for (let k = 0; k < objs.length; k++) {
            const o = objs[k];
            const reachB = o.rb * 2.1 + 0.6, reach = Math.max(reachB, o.rc);
            const c = toTexel(o.x, o.z, size, n), rt = reach / tx;
            const i0 = Math.max(0, Math.floor(c.i - rt)), i1 = Math.min(n - 1, Math.ceil(c.i + rt));
            const j0 = Math.max(0, Math.floor(c.j - rt)), j1 = Math.min(n - 1, Math.ceil(c.j + rt));
            for (let j = j0; j <= j1; j++) {
                for (let i = i0; i <= i1; i++) {
                    const d = Math.hypot(i - c.i, j - c.j) * tx;
                    if (d > reach) continue;
                    let a = BASE_DARK * (1 - smooth(o.rb * 0.6, reachB, d));
                    if (o.rc > 0) { const b = CROWN_DARK * (1 - smooth(o.rc * 0.3, o.rc, d)); a = 1 - (1 - a) * (1 - b); }
                    if (a <= 0) continue;
                    const p = j * n + i;
                    dark[p] = 1 - (1 - dark[p]) * (1 - a);
                }
            }
        }
        return dark;
    }

    // a box blur of radius r along rows then columns of a (w x h), into a new array
    function boxBlur(a, w, h, r) {
        const t = new Float32Array(a.length), o = new Float32Array(a.length), k = 1 / (2 * r + 1);
        for (let y = 0; y < h; y++) {
            let s = 0; const row = y * w;
            for (let x = -r; x <= r; x++) s += a[row + Math.min(w - 1, Math.max(0, x))];
            for (let x = 0; x < w; x++) {
                t[row + x] = s * k;
                s += a[row + Math.min(w - 1, x + r + 1)] - a[row + Math.max(0, x - r)];
            }
        }
        for (let x = 0; x < w; x++) {
            let s = 0;
            for (let y = -r; y <= r; y++) s += t[Math.min(h - 1, Math.max(0, y)) * w + x];
            for (let y = 0; y < h; y++) {
                o[y * w + x] = s * k;
                s += t[Math.min(h - 1, y + r + 1) * w + x] - t[Math.max(0, y - r) * w + x];
            }
        }
        return o;
    }

    // The cavity's darkness (0..1) on the height grid (heights: (segs + 1)^2, row iz at world z = -size / 2 + iz * step):
    // how far the blurred ground lies above the ground itself, where the ground bends upwards (a slope's foot).
    function cavity(heights, w) {
        const b = boxBlur(boxBlur(heights, w, w, CAVITY_BLUR), w, w, CAVITY_BLUR);
        const out = new Float32Array(heights.length);
        for (let p = 0; p < out.length; p++) out[p] = CAVITY_DARK * smooth(CAVITY_LO, CAVITY_HI, b[p] - heights[p]);
        return out;
    }

    const api = { footprint: footprint, stamp: stamp, cavity: cavity, boxBlur: boxBlur, toTexel: toTexel, CONTACT_N: CONTACT_N };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (typeof window === 'undefined') return;

    // ─── in the game ───
    let enabled = true;
    try {
        const q = new URLSearchParams(location.search).get('contact');
        if (q === '0' || q === '1') { enabled = q === '1'; localStorage.setItem('golf_contact', q); }
        else if (localStorage.getItem('golf_contact') === '0') enabled = false;
    } catch (e) { /* private mode */ }

    let tex = null, data = null, sigObj = '', sigGround = NaN, lastCheck = 0, objDark = null, cavDark = null;

    function uniforms() { return root.contactShadowUniforms; }
    function lowQuality() { return !!(root.AutoQuality && root.AutoQuality.level && root.AutoQuality.level() >= 5); }

    function collect() {
        const list = root.placedTrees || [], reg = root.ASSET_REGISTRY || {}, out = [];
        const gh = typeof root.getTerrainHeight === 'function' ? root.getTerrainHeight : null;
        for (let k = 0; k < list.length; k++) {
            const o = list[k];
            if (!o || typeof o.x !== 'number' || typeof o.z !== 'number') continue;
            const f = footprint(reg[o.type], o.scale);
            if (!f) continue;
            // floating (a lily pad on the water, an object lifted by its offset): no contact
            if (gh && typeof o.y === 'number' && o.y + (o.yOffset || 0) > gh(o.x, o.z) + 0.4) continue;
            out.push({ x: o.x, z: o.z, rb: f.rb, rc: f.rc });
        }
        return out;
    }
    function objSignature(objs) {
        let s = 0;
        for (let k = 0; k < objs.length; k++) { const o = objs[k]; s += (o.x * 1.3 + o.z * 0.7 + o.rb * 11 + o.rc * 5) * ((k % 13) + 1); }
        return objs.length + ':' + s.toFixed(3);
    }
    function groundSignature() {
        const g = root._arcadePlaneGeo;
        if (!g) return NaN;
        const a = g.attributes.position.array;
        let s = 0;
        for (let p = 2, k = 0; p < a.length; p += 3, k++) s += a[p] * ((k % 7) + 1);
        return s;
    }

    function rebuildCavity() {
        const g = root._arcadePlaneGeo, segs = root.TERRAIN_SEGS, size = root.TERRAIN_SIZE || 600;
        const n = CONTACT_N;
        cavDark = new Float32Array(n * n);
        if (!g || !segs) return;
        const a = g.attributes.position.array, w = segs + 1, hts = new Float32Array(w * w);
        for (let p = 0; p < hts.length; p++) hts[p] = a[p * 3 + 2] || 0;
        const cv = cavity(hts, w), step = size / segs;
        // up to the picture: texel (i, j) -> world (x, z) -> grid (gx, gz), bilinear
        for (let j = 0; j < n; j++) {
            const z = (0.5 - (j + 0.5) / n) * size, gz = Math.max(0, Math.min(segs - 1e-4, (z + size / 2) / step));
            const iz = Math.floor(gz), fz = gz - iz;
            for (let i = 0; i < n; i++) {
                const x = ((i + 0.5) / n - 0.5) * size, gx = Math.max(0, Math.min(segs - 1e-4, (x + size / 2) / step));
                const ix = Math.floor(gx), fx = gx - ix, p = iz * w + ix;
                cavDark[j * n + i] = (cv[p] * (1 - fx) + cv[p + 1] * fx) * (1 - fz) + (cv[p + w] * (1 - fx) + cv[p + w + 1] * fx) * fz;
            }
        }
    }
    function upload() {
        const n = CONTACT_N, u = uniforms();
        if (!u || typeof THREE === 'undefined') return;
        if (!data) data = new Uint8Array(n * n * 2);
        for (let p = 0; p < n * n; p++) {
            data[p * 2] = Math.round((objDark ? objDark[p] : 0) * 255);
            data[p * 2 + 1] = Math.round((cavDark ? cavDark[p] : 0) * 255);
        }
        if (!tex) {
            tex = new THREE.DataTexture(data, n, n, THREE.LuminanceAlphaFormat, THREE.UnsignedByteType);
            tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter;
            tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
            tex.generateMipmaps = false;
            u.uContactMap.value = tex;
        }
        tex.needsUpdate = true;
    }

    // Draws the picture again if the objects or the ground changed. force: at once.
    function refresh(force) {
        const u = uniforms();
        if (!u) return false;
        const on = enabled && !lowQuality();
        u.uContactOn.value.set(on ? 1 : 0, on ? 1 : 0, 0, 0);
        if (!on) return false;
        const objs = collect(), so = objSignature(objs), sg = groundSignature();
        let changed = false;
        if (force || so !== sigObj || !objDark) {
            objDark = stamp(new Float32Array(CONTACT_N * CONTACT_N), CONTACT_N, root.TERRAIN_SIZE || 600, objs);
            sigObj = so; changed = true;
        }
        if (force || !(sg === sigGround) || !cavDark) { rebuildCavity(); sigGround = sg; changed = true; }
        if (changed) upload();
        return changed;
    }

    // the ball's spot: every frame, cheap
    function syncBall() {
        const u = uniforms(), b = root.ballMesh;
        if (!u) return;
        if (!enabled || !b || !b.visible || typeof root.getTerrainHeight !== 'function') { u.uBallC.value.w = 0; return; }
        const g = root.getTerrainHeight(b.position.x, b.position.z);
        const r = (b.geometry && b.geometry.parameters && b.geometry.parameters.radius ? b.geometry.parameters.radius : 0.0427) * b.scale.x;
        const lift = Math.max(0, b.position.y - r - g);
        u.uBallC.value.set(b.position.x, b.position.z, lift, lift < 0.4 ? 1 : 0);
    }

    function tick(now) {
        requestAnimationFrame(tick);
        syncBall();
        if (now - lastCheck < 1000 || root.isFlying) return;
        lastCheck = now;
        try { refresh(false); } catch (e) { /* never break the frame */ }
    }
    requestAnimationFrame(tick);

    root.ContactShadows = Object.assign({}, api, {
        refresh: refresh,
        isEnabled: function () { return enabled; },
        setEnabled: function (on) {
            enabled = !!on;
            try { localStorage.setItem('golf_contact', on ? '1' : '0'); } catch (e) { /* private mode */ }
            refresh(true);
        },
        // for a check: the darkness (0..1, objects and cavity) at a world point
        darknessAt: function (x, z) {
            const n = CONTACT_N, c = toTexel(x, z, root.TERRAIN_SIZE || 600, n);
            const i = Math.max(0, Math.min(n - 1, Math.round(c.i))), j = Math.max(0, Math.min(n - 1, Math.round(c.j)));
            return { obj: objDark ? objDark[j * n + i] : 0, cavity: cavDark ? cavDark[j * n + i] : 0 };
        }
    });
})(typeof window !== 'undefined' ? window : globalThis);
