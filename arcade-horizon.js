/**
 * arcade-horizon.js: the horizon round a real course: the hills, the coast and the sea beyond the plate's surroundings.
 *
 * A plate built from OpenStreetMap (arcade-osm-import.js) carries plate.horizon from the converter (tools/osm-course/horizon.js):
 * heights above the sea on a polar grid round the plate's middle, from ~1.1 km out to ~9.5 km, read from the open elevation tiles
 * through the plate's turn and move (so the hills stand where they really are, seen from that hole), and the real height of the plate's
 * level (zero). Here it becomes one ring of ground with flat, painted faces: the sea where the ground is at the sea's level, grass low
 * down, the dry fescue on the hills and bare rock on the mountains, the biome's own colours. It rises from the plate's level at its
 * inner edge to the real heights ~0.9 km further out, and lies under the surroundings' plane inside the land cover's square (the plane
 * stops at its edge: surroundMat horizonR), so ground lower than the plate (a coast below a hill course) is seen too.
 *
 * The air round a real course is the same for the ground, the trees and the hills: the fog's long view (arcade-painted-depth.js). Round a
 * land made here (cur.made) the ring has a haze of its own, as below.
 *
 * The made land's air: the plate's fog would hide all of it (it is thick from ~1.1 km), so the ring has a haze of its own: as thick as the fog
 * where it lies at the plate's level, thinner where it rises (or falls) away from it, so the hills stand pale and blue in the distance
 * over a ground that melts into the fog.
 *
 * Saved with the course (arcade-save.js theme_data.mapHorizon) and read back when it is opened (arcade-load.js).
 */
(function (root) {
    'use strict';
    const LIFT = 900;          // m: the ring rises from the plate's level to the real heights over this much
    const SEA = 0.5;           // m above the sea: the sea
    const HIDE = -8;           // m: the ring under the surroundings' plane, inside the land cover's square
    const SQUARE = 1150;       // m: half the square the plane keeps (the land cover's grid is 1200, faded over its last 150 m)
    const SQUARE_FREE = 1200;  // m: half the square of the ground round a plate whose edge is free (arcade-surround-ground.js)

    let cur = null, mesh = null, mat = null, matReal = null;

    function b64ToInt16(b64) {
        const bin = root.atob(b64), u8 = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
        return new Int16Array(u8.buffer, 0, u8.length >> 1);
    }
    // what is kept with the course: checked (it is read back on every device that plays it)
    function clean(s) {
        if (!s || typeof s !== 'object' || typeof s.h !== 'string') return null;
        const na = Math.round(+s.na), nr = Math.round(+s.nr), r0 = +s.r0, r1 = +s.r1, unit = +s.unit, zero = +s.zero;
        const scale = s.scale == null ? 1 : +s.scale, free = s.free === true;
        if (!(na >= 8 && na <= 1024) || !(nr >= 2 && nr <= 256) || !(r0 > 100) || !(r1 > r0 && r1 <= 14000) || !(unit > 0 && unit <= 100)) return null;
        if (!isFinite(zero) || !(scale >= 0 && scale <= 5)) return null;
        const h = s.h.replace(/[^A-Za-z0-9+/=]/g, '');
        if (Math.floor(h.length * 3 / 4) < na * nr * 2 - 2 || h.length > 4 * na * nr) return null;
        return { na: na, nr: nr, r0: r0, r1: r1, unit: unit, zero: zero, scale: scale, h: h, free: free || undefined };
    }
    function radius(c, j) { return c.r0 * Math.pow(c.r1 / c.r0, j / (c.nr - 1)); }
    function smooth(a, b, x) { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }

    function colorOf(key, fallback) {
        const cfg = (root.ColourPlan ? root.ColourPlan.shown(root.CURRENT_BIOME_CONFIG) : root.CURRENT_BIOME_CONFIG) || {}, THREE = root.THREE;
        const v = cfg[key];
        return new THREE.Color(v ? parseInt(String(v).replace('#', '0x')) : fallback);
    }
    function palette() {
        const THREE = root.THREE, cfg = root.CURRENT_BIOME_CONFIG || {};
        const sea = cfg.oceanColor ? colorOf('oceanColor') : colorOf('waterColor', 0x38bdf8).lerp(new THREE.Color(0x0f172a), 0.5);
        return {
            sea: sea,
            low: colorOf('roughColor', 0x4c7d32).lerp(colorOf('linksColor', 0x8a9a5b), 0.3),
            hill: colorOf('fescueColor', 0x6b7d3a),
            rock: new THREE.Color(0x8a8172),
            snow: new THREE.Color(0xf2f5f8),
            shore: colorOf('wasteColor', 0xd9c48f)
        };
    }

    // painted as the rest (the toon light)
    function toon(shader) {
        if (typeof root.toonUniforms !== 'function' || !root.TOON_PARS_GLSL || !root.TOON_LIGHT_GLSL) return;
        root.toonUniforms(shader, null);
        shader.uniforms.uKeepColors = { value: 1.0 };
        shader.fragmentShader = root.TOON_PARS_GLSL + shader.fragmentShader.replace('#include <tonemapping_fragment>', root.TOON_LIGHT_GLSL);
    }
    function material() {
        const THREE = root.THREE;
        if (!cur || !cur.made) {
            if (matReal) return matReal;
            matReal = new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true });
            matReal.name = 'map_horizon';
            matReal.onBeforeCompile = toon;
            matReal.customProgramCacheKey = function () { return 'painted-map-horizon-real'; };
            return matReal;
        }
        if (mat) return mat;
        mat = new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true, fog: false });
        mat.name = 'map_horizon';
        mat.extensions = { derivatives: true };   // fwidth in the snow's edge (WebGL 1)
        mat.userData.haze = { uHzColor: { value: new THREE.Color(0xc8d6e5) }, uHzNear: { value: 200 }, uHzFar: { value: 1800 }, uHzThick: { value: 0 } };
        mat.onBeforeCompile = function (shader) {
            Object.assign(shader.uniforms, mat.userData.haze);
            shader.vertexShader = 'attribute float hzRel;\nattribute vec2 hzTop;\nvarying float vHzRel;\nvarying vec2 vHzTop;\nvarying vec3 vHzWorld;\n' + shader.vertexShader.replace('#include <worldpos_vertex>',
                '#include <worldpos_vertex>\n vHzRel = hzRel;\n vHzTop = hzTop;\n vHzWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
            const haze = [
                'float hzD = length(vHzWorld.xz - cameraPosition.xz);',
                'float hzScene = smoothstep(uHzNear, uHzFar, hzD);',
                'float hzLight = 0.32 + 0.5 * smoothstep(1500.0, 12000.0, hzD);',
                'float hzUp = smoothstep(4.0, 70.0, abs(vHzRel));',
                'gl_FragColor.rgb = mix(gl_FragColor.rgb, uHzColor, mix(hzScene, min(hzScene, hzLight), hzUp * (1.0 - uHzThick)));'
            ].join('\n');
            // a made land's peaks (madeLook; zero elsewhere): the shaded sides and the snow with a painted edge, a little ragged, never the mesh's own
            const top = [
                '#include <color_fragment>',
                'if (vHzTop.x + vHzTop.y > 0.001) {',
                '  vec3 hp = vHzWorld * 0.021;',
                '  float hn = (sin(hp.x * 1.3 + sin(hp.z * 1.7 + hp.y)) + sin(hp.z * 1.1 - sin(hp.x * 2.1 - hp.y * 1.6)) + 0.6 * sin(hp.x * 3.7 + hp.z * 2.9 + hp.y * 4.1)) * 0.055;',
                '  float hw = 0.035 + fwidth(vHzTop.x), hv = 0.06 + fwidth(vHzTop.y);',
                '  float hs = smoothstep(0.5 - hw, 0.5 + hw, vHzTop.x + hn);',
                '  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.95, 0.98), hs);',
                '  diffuseColor.rgb *= mix(vec3(1.0), mix(vec3(0.88, 0.91, 0.96), vec3(0.74, 0.81, 0.94), hs), smoothstep(0.5 - hv, 0.5 + hv, vHzTop.y + hn * 0.8));',
                '}'
            ].join('\n');
            shader.fragmentShader = 'uniform vec3 uHzColor;\nuniform float uHzNear;\nuniform float uHzFar;\nuniform float uHzThick;\nvarying float vHzRel;\nvarying vec2 vHzTop;\nvarying vec3 vHzWorld;\n' +
                shader.fragmentShader.replace('#include <color_fragment>', top).replace('#include <fog_fragment>', haze);
            toon(shader);
        };
        mat.customProgramCacheKey = function () { return 'painted-map-horizon-2'; };
        return mat;
    }

    function sceneOf() { return root.scene || (root.G && root.G.scene) || root._arcadeScene; }
    function setPlane(r) {
        const u = root.surroundMat && root.surroundMat.userData && root.surroundMat.userData.horizonR;
        if (u) u.value = r;
    }
    function clear() {
        const scene = sceneOf();
        if (mesh) { if (scene) scene.remove(mesh); if (mesh.parent) mesh.parent.remove(mesh); mesh.geometry.dispose(); }
        mesh = null;
        setPlane(0);
    }

    // the ring's vertices: [x, y, z, rel, sea, height, its own number] for angle i, radius j
    // free: the plate's ground runs on into the ground round it at its real heights (arcade-surround-ground.js), out to its square;
    // the ring takes over there at its real heights too
    function square(c) { return c.free ? SQUARE_FREE : SQUARE; }
    // made: the ring round a land made here (arcade-surround-land.js; h: metres over its sea). Its points inside the square are drawn out to
    // the square's edge and lie there on the ground that ends there, so no ditch opens between the two
    // (the same round a real course whose ground runs on round it, c.free: the ring used to dive 80 m under the ground inside the square, so a
    // ditch ran all the way round it, where the sky showed through and the hills beyond stood with a jagged foot)
    function onEdge(c, i, sq) {
        const t = i * 2 * Math.PI / c.na, m = Math.max(Math.abs(Math.cos(t)), Math.abs(Math.sin(t))), x = Math.cos(t) / m * (sq - 6), z = Math.sin(t) / m * (sq - 6);
        const y = root.SurroundGround.heightAt(x, z);
        if (!c.made) return [x, y - 0.3, z, y, root.LandCover && root.LandCover.at && root.LandCover.at(x, z) === 'sea' ? 1 : 0, y / (c.scale || 1) + c.zero];
        return [x, y - 0.6, z, Math.max(50, y), y <= root.SurroundGround.get().seaY + 0.01 ? 1 : 0, y + c.zero];
    }
    // a broken height in the elevation tiles: one point more than SPIKE m over every point round it (a black pyramid on the skyline by Sydney,
    // 411 m in a land of 40); it gets the height of its highest neighbour
    const SPIKE = 120;
    function despike(v, c) {
        const at = function (j, i) { return v[j * c.na + (i + c.na) % c.na]; }, lim = SPIKE * c.unit;
        for (let j = 0; j < c.nr; j++) for (let i = 0; i < c.na; i++) {
            let m = -Infinity;
            for (let a = Math.max(0, j - 1); a <= Math.min(c.nr - 1, j + 1); a++) for (let b = -1; b <= 1; b++) if (a !== j || b) m = Math.max(m, at(a, i + b));
            if (at(j, i) > m + lim) v[j * c.na + i] = m;
        }
        return v;
    }
    function joined(c) { return (c.made || c.free) && !!root.SurroundGround && root.SurroundGround.active(); }
    function vertices(c) {
        const v = c.made ? c.h : despike(b64ToInt16(c.h), c), edge = joined(c), out = [], sq = square(c);
        for (let j = 0; j < c.nr; j++) {
            const r = radius(c, j), lift = c.free ? 1 : smooth(c.r0, c.r0 + LIFT, r);
            for (let i = 0; i < c.na; i++) {
                const t = i * 2 * Math.PI / c.na, x = r * Math.cos(t), z = r * Math.sin(t);
                const h = v[j * c.na + i] / (c.unit || 1), sea = h <= SEA;
                const rel = ((sea ? 0 : h) - c.zero) * c.scale;
                if (edge && Math.max(Math.abs(x), Math.abs(z)) < sq + 40) { out.push(onEdge(c, i, sq).concat(out.length)); continue; }
                let y = (sea && c.made ? rel - 0.3 : rel) * lift;
                if (Math.max(Math.abs(x), Math.abs(z)) < sq) y = c.free ? rel - 80 : HIDE;   // under the plane or the ground round the plate, which is the ground there
                // (the haze takes low ground whole, into the sky: an island far out stood on a strip of sky)
                out.push([x, y, z, c.made ? Math.max(50, rel) : rel, sea ? 1 : 0, h, out.length]);
            }
        }
        return out;
    }
    // THE MOUNTAINS of a land made round the course, in every season: colour and light are even over each corner of the mesh (a colour of its
    // own per face, by height alone, drew zigzags of snow and rock). Winter: snow all over, bare rock only where it is steep. Else: grass, then
    // rock, and snow on the peaks of a land that has it (c.snow), lying lower on the gentle sides than on the steep ones.
    function madeLook(V, c, P) {
        const THREE = root.THREE, na = c.na, nr = c.nr, N = V.map(function () { return new THREE.Vector3(); }), a = new THREE.Vector3(), b = new THREE.Vector3();
        const tri = function (i, j, k) {   // by the ground's own height (what lies under the plate is sunk)
            a.set(V[j][0] - V[i][0], V[j][5] - V[i][5], V[j][2] - V[i][2]); b.set(V[k][0] - V[i][0], V[k][5] - V[i][5], V[k][2] - V[i][2]); a.cross(b);
            N[i].add(a); N[j].add(a); N[k].add(a);
        };
        for (let j = 0; j < nr - 1; j++) for (let i = 0; i < na; i++) { const i2 = (i + 1) % na; tri(j * na + i, j * na + i2, (j + 1) * na + i); tri(j * na + i2, (j + 1) * na + i2, (j + 1) * na + i); }
        const winter = /^(WINTER|SNOW)$/.test(String(root.ACTIVE_BIOME || ''));
        const white = !root.LandCover || !root.LandCover.snowy || root.LandCover.snowy();   // else the plate's rough is green: so is the low land, up to the snow
        const rock = new THREE.Color(0x5d6675), shade = new THREE.Color(0x8499bd);
        return V.map(function (p, k) {
            const n = N[k].normalize(), slope = Math.sqrt(Math.max(0, 1 - n.y * n.y)) / Math.max(0.05, n.y), at = 0.5 + 0.5 * Math.sin(p[0] * 0.011 + p[2] * 0.017) * Math.sin(p[0] * 0.0057 - p[2] * 0.0083);
            if (!winter) {
                const h = p[5], k = 1 + (Math.sin(p[0] * 0.013 + p[2] * 0.017) * 0.5 + Math.sin(p[0] * 0.0041 - p[2] * 0.0057) * 0.5) * 0.05;
                const col = P.low.clone().lerp(P.hill, smooth(15, 120, h));
                col.lerp(P.rock, c.snow ? Math.max(smooth(130, 230, h), 0.8 * smooth(0.45, 0.9, slope) * smooth(70, 150, h)) : smooth(250, 900, h)).multiplyScalar(k);
                // the snow and the shade as amounts: the shader draws their edges where they pass a half
                const snow = c.snow ? Math.max(0, Math.min(1, 0.5 + (h - 225 + 40 * (at - 0.5) - 60 * smooth(0.45, 1.0, slope)) / 90)) : 0;
                // (seen from the plate every peak has a light side and a shaded one, whichever way one looks: the shade is on the sides that lean
                // the same way round the ring, not on those that face away from the plate)
                const lean = (n.z * p[0] - n.x * p[2]) / Math.max(1, Math.hypot(p[0], p[2]));
                return { n: [n.x * 0.12, n.y * 0.12 + 0.88, n.z * 0.12], c: col, top: [snow, Math.max(0, Math.min(1, 0.4 + lean * 2.6)) * smooth(60, 170, h)] };
            }
            const col = (white ? P.hill.clone() : P.low.clone().lerp(P.hill, smooth(15, 120, p[5]))).lerp(rock, 0.85 * smooth(0.36, 0.72, slope + 0.22 * at) * smooth(60, 170, p[5]));
            // the relief is painted in, a cool shade on the sides that face away: the painted light's own steps cut the large faces into shards
            col.lerp(shade, 0.7 * smooth(-0.12, 0.34, n.x * 0.55 + n.z * 0.45) * smooth(20, 120, p[5]));
            return { n: [n.x * 0.12, n.y * 0.12 + 0.88, n.z * 0.12], c: col };
        });
    }
    function build() {
        const THREE = root.THREE, scene = sceneOf();
        clear();
        if (!THREE || !scene || !cur) return 0;
        const V = vertices(cur), na = cur.na, P = palette();
        const pos = [], col = [], rel = [], nor = [], tops = [], W = cur.made ? madeLook(V, cur, P) : null;
        const tmp = new THREE.Color();
        const face = function (a, b, c) {
            const seaN = a[4] + b[4] + c[4], h = (a[5] + b[5] + c[5]) / 3;
            if (cur.made && seaN === 3) return;   // the surroundings' plane is the sea there, in the same water as near by
            if (seaN >= 2 && !cur.made) tmp.copy(P.sea);
            else if (seaN === 1 && h < 6 && !(cur.made && a[0] * a[0] + a[2] * a[2] > 4e6)) tmp.copy(P.shore);
            else {
                tmp.copy(P.low).lerp(P.hill, smooth(15, 120, h)).lerp(P.rock, smooth(cur.snow ? 110 : 250, cur.snow ? 260 : 900, h));
                if (cur.snow) tmp.lerp(P.snow, smooth(210, 300, h));   // (a land of its own with snow on its peaks: arcade-worlds.js)
            }
            // a painted variation from face to face
            const k = 1 + (Math.sin(a[0] * 0.013 + a[2] * 0.017) * 0.5 + Math.sin(a[0] * 0.0041 - a[2] * 0.0057) * 0.5) * (seaN >= 2 ? 0.02 : 0.05);
            tmp.multiplyScalar(k);
            [a, b, c].forEach(function (p) {
                const w = W && W[p[6]], q = w && !(seaN === 1 && h < 6) ? w.c : tmp;
                pos.push(p[0], p[1], p[2]); col.push(q.r, q.g, q.b); rel.push(p[3]);
                if (w && w.top) tops.push(w.top[0], w.top[1]); else tops.push(0, 0);
                if (w) { const l = Math.hypot(w.n[0], w.n[1], w.n[2]) || 1; nor.push(w.n[0] / l, w.n[1] / l, w.n[2] / l); }
            });
        };
        for (let j = 0; j < cur.nr - 1; j++) for (let i = 0; i < na; i++) {
            const i2 = (i + 1) % na;
            const a = V[j * na + i], b = V[j * na + i2], c = V[(j + 1) * na + i], d = V[(j + 1) * na + i2];
            const sq = square(cur), inside = function (p) { return Math.max(Math.abs(p[0]), Math.abs(p[2])) < sq; };
            if (inside(a) && inside(b) && inside(c) && inside(d)) continue;
            // the ground faces up: angles grow toward +z (south), so a (inner), b (inner, next angle), c (outer) turn counter-clockwise from above
            face(a, b, c);
            face(b, d, c);
        }
        if (!pos.length) return 0;
        // the joint's skirt: the ground's edge bends every 20 m, the ring's only where its angles meet it, so a slit could open between them
        if (cur.free && joined(cur)) for (let i = 0; i < na; i++) {
            const a = onEdge(cur, i, square(cur)), b = onEdge(cur, (i + 1) % na, square(cur)), down = function (p) { const q = p.slice(); q[1] -= 40; return q; };
            face(a, down(a), b); face(b, down(a), down(b));
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
        g.setAttribute('hzRel', new THREE.Float32BufferAttribute(rel, 1));
        g.setAttribute('hzTop', new THREE.Float32BufferAttribute(tops, 2));
        if (W) g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); else g.computeVertexNormals();
        if (cur.free && !W) {   // painted hills, not facets: each face leans half as much
            const n = g.attributes.normal;
            for (let i = 0; i < n.count; i++) { const x = n.getX(i) * 0.4, y = n.getY(i) * 0.4 + 0.6, z = n.getZ(i) * 0.4, l = Math.hypot(x, y, z) || 1; n.setXYZ(i, x / l, y / l, z / l); }
        }
        g.computeBoundingSphere();
        mesh = new THREE.Mesh(g, material());
        mesh.name = 'map_horizon';
        mesh.userData.mapHorizon = true;
        mesh.frustumCulled = false;
        mesh.castShadow = false; mesh.receiveShadow = false;
        mesh.raycast = function () {};   // not picked by the builder's tools
        if (cur.made) mesh.onBeforeRender = function (renderer, sc) {
            const hz = mat.userData.haze, fog = sc && sc.fog;
            if (fog) { hz.uHzColor.value.copy(fog.color); hz.uHzNear.value = fog.near; hz.uHzFar.value = Math.abs(fog.far); hz.uHzThick.value = root.FogAir && root.FogAir.x ? root.FogAir.y : 0; }   // (the far is negative while the painted depth draws: arcade-painted-depth.js)
        };
        scene.add(mesh);
        setPlane(cur.made ? 0 : square(cur));
        return pos.length / 9;
    }

    // set (plate.horizon, or as saved), or clear with null; builds it when the scene is there
    function set(s) {
        cur = s && s.made ? s : clean(s);
        root._mapHorizon = cur && !cur.made ? cur : undefined;   // saved with the course (arcade-save.js theme_data.mapHorizon)
        if (!cur) { clear(); return null; }
        let tries = 0;
        const go = function () {
            if (sceneOf() && root.THREE) { build(); return; }
            if (++tries < 60) setTimeout(go, 250);
        };
        go();
        return cur;
    }
    // the biome's colours changed: paint it again
    function refresh() { if (cur && mesh) build(); }

    root.MapHorizon = {
        real: function () { return !!cur && !cur.made; },
        set: set, get: function () { return cur; }, build: build, clear: clear, refresh: refresh, clean: clean,
        mesh: function () { return mesh; }, _vertices: vertices, SQUARE: SQUARE
    };
})(typeof window !== 'undefined' ? window : globalThis);
