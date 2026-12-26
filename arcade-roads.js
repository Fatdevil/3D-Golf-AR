/**
 * arcade-roads.js: roads and paths drawn along a line, in the painted style (window.Roads).
 *
 * The builder draws them as it draws walls and fences (smart-builder.js executeSplinePath; the path objects of a hole, envObjects, saved
 * and rebuilt with the course: arcade-save.js), and a plate from the map gets its streets and paths the same way (arcade-osm-import.js):
 *   ROAD_ASPHALT  a road, 6 m by default: dark cool grey asphalt with mended patches, cracks, lighter wheel tracks and a faint dashed centre
 *                 line, a darker kerb edge and a worn verge;
 *   ROAD_CART     a cart path, 2.4 m: clearly lighter and greyer than a road, cleaner, no centre line;
 *   ROAD_GRAVEL   a gravel track, 3 m: sandy gravel with painted pebbles, a strip of grass down the middle on a wide one;
 *   ROAD_FOOT     a footpath, 1.4 m: trodden earth and fine gravel, its edges ragged.
 * Each is a ribbon laid on the ground (following it, a few centimetres up), its look painted in its shader from where on the ribbon a
 * point is (across and along), in the plate's painted light, with the clouds' shadows; its edges fade into the grass.
 * The ball knows them: on a road or a cart path the ground is ROAD (hard: high bounces, a long roll), on gravel or a footpath PATH
 * (firmer than the fairway, a little bumpier). typeAt(x, z) answers the lie and the physics (arcade.html localGetTerrainAt and
 * physicsTerrainAt ask it before the paint). The tufts do not grow through them (clearClassMap on the grass class map).
 * No collision: the ball rolls over them.
 */
(function (root) {
    'use strict';
    const TYPES = {
        ROAD_ASPHALT: { w: 6.0, surface: 'ROAD', kind: 0, verge: 0.9 },
        ROAD_CART:    { w: 2.4, surface: 'ROAD', kind: 1, verge: 0.5 },
        ROAD_GRAVEL:  { w: 3.0, surface: 'PATH', kind: 2, verge: 0.7 },
        ROAD_FOOT:    { w: 1.4, surface: 'PATH', kind: 3, verge: 0.5 }
    };
    const STEP = 1.0;           // m between the ribbon's rows along it
    const LIFT = 0.035;         // m above the ground
    const CELL = 10;            // m: the index's cells

    function isRoad(type) { return !!TYPES[type]; }
    function widthOf(type, w) { const t = TYPES[type]; return Math.max(0.6, Math.min(30, +w || (t ? t.w : 3))); }
    function groundAt(x, z) {
        const f = root.localGetTerrainAt;
        const s = typeof f === 'function' ? f(x, -z) : null;
        return s && isFinite(s.z) ? s.z : 0;
    }

    // ---------- the line ----------
    // the centre line every STEP m: { x, z, tx, tz (the direction), d (m from the start) }; a curve through the points, without overshoot
    function centreLine(pts) {
        const THREE = root.THREE;
        const v = pts.map(function (p) { return new THREE.Vector3(p.x, 0, p.z); });
        const out = [];
        if (v.length < 2) return out;
        const curve = new THREE.CatmullRomCurve3(v, false, 'centripetal');
        const len = curve.getLength(), n = Math.max(1, Math.ceil(len / STEP));
        for (let i = 0; i <= n; i++) {
            const u = i / n, p = curve.getPointAt(u), t = curve.getTangentAt(u);
            let tx = t.x, tz = t.z; const l = Math.hypot(tx, tz) || 1;
            out.push({ x: p.x, z: p.z, tx: tx / l, tz: tz / l, d: u * len });
        }
        return out;
    }

    // ---------- the ribbon ----------
    // across: from the verge's outer edge to the other's, through the edges of the road; each vertex carries (across in m, along in m,
    // half width, kind) for the shader
    function ribbon(type, pts, width) {
        const THREE = root.THREE, T = TYPES[type], half = width / 2, vg = T.verge;
        const line = centreLine(pts);
        const across = [-half - vg, -half, -half * 0.5, 0, half * 0.5, half, half + vg];
        const pos = [], road = [], idx = [];
        const cols = across.length;
        line.forEach(function (c) {
            const nx = -c.tz, nz = c.tx;
            across.forEach(function (a) {
                const x = c.x + nx * a, z = c.z + nz * a;
                pos.push(x, groundAt(x, z) + LIFT, z);
                road.push(a, c.d, half, T.kind);
            });
        });
        for (let r = 0; r + 1 < line.length; r++) {
            for (let k = 0; k + 1 < cols; k++) {
                const a = r * cols + k, b = a + 1, c = a + cols, d = c + 1;
                idx.push(a, b, c, b, d, c);   // facing up
            }
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute('aRoad', new THREE.Float32BufferAttribute(road, 4));
        g.setIndex(idx);
        g.computeVertexNormals();
        return { geo: g, line: line, half: half };
    }

    // ---------- the look ----------
    const FRAG = `
        float rdH(vec2 p) { p = fract(p * vec2(127.1, 311.7)); p += dot(p, p + 19.19); return fract(p.x * p.y); }
        float rdN(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
            return mix(mix(rdH(i), rdH(i + vec2(1.0, 0.0)), u.x), mix(rdH(i + vec2(0.0, 1.0)), rdH(i + vec2(1.0, 1.0)), u.x), u.y); }
        // painted pebbles: uneven rounded stones, one in some of the cells of a jittered grid, no two alike. x: how much of one is here,
        // y: its own tone 0-1, z: lit (its upper left) or in shade
        vec3 rdPeb(vec2 p, float some) {
            vec2 c = floor(p); vec3 o = vec3(0.0); float best = 9.0;
            for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
                vec2 g = c + vec2(float(i), float(j)); float h = rdH(g + 11.0);
                if (h > some) continue;
                float t = rdH(g + 47.0), an = rdH(g + 83.0) * 3.14159;
                vec2 d = p - g - 0.5 - (vec2(rdH(g + 3.0), rdH(g + 29.0)) - 0.5) * 0.7;
                vec2 e = vec2(d.x * cos(an) + d.y * sin(an), d.y * cos(an) - d.x * sin(an)) * vec2(1.0, 1.45);
                float r = length(e) / (0.2 + 0.24 * t);
                if (r < best) { best = r; o = vec3(0.0, fract(t * 7.31), dot(d, vec2(-0.7, -0.7)) / (0.2 + 0.24 * t)); }
            }
            o.x = 1.0 - smoothstep(0.82, 1.0, best);
            return o;
        }
        vec4 roadPaint(vec4 rd, vec2 wp, float pxm) {
            float a = rd.x, v = rd.y, h = rd.z, kind = floor(rd.w + 0.5);
            float ea = abs(a);
            // the edge: ragged (a footpath and gravel more), fading into the grass over the verge
            float rag = (rdN(vec2(v * 0.7, a * 0.3) + 3.0) - 0.5) * (kind > 1.5 ? 0.55 : 0.18) + (rdN(vec2(v * 3.1, 7.0)) - 0.5) * 0.12;
            float edge = ea - h - rag;
            float alpha = 1.0 - smoothstep(0.0, kind < 0.5 ? 0.9 : 0.5, edge);
            float fieldN = rdN(wp * 0.13) * 0.6 + rdN(wp * 0.41 + 5.0) * 0.4;
            vec3 col;
            if (kind < 1.5) {
                // asphalt: a dark cool grey (the painted sun warms it), large soft fields; a cart path clearly lighter, a pale concrete grey
                col = kind < 0.5 ? vec3(0.37, 0.39, 0.42) : vec3(0.62, 0.64, 0.655);
                col *= 0.93 + 0.12 * smoothstep(0.35, 0.65, fieldN);
                // the wheel tracks: lighter, worn smooth (a road's two lanes)
                if (kind < 0.5) {
                    float lane = abs(ea - h * 0.5);
                    float trk = 1.0 - smoothstep(0.35, 0.9, abs(lane - 0.75));
                    col *= 1.0 + 0.06 * trk;
                }
                // brush streaks along the road and a slow warm / cool drift (painted, not a texture)
                float strk = rdN(vec2(v * 0.18, a * 2.2) + 9.0) - 0.5;
                col *= 1.0 + strk * 0.07;
                float drift = rdN(wp * 0.035 + 2.0);
                col = mix(col * vec3(0.97, 0.98, 1.03), col * vec3(1.04, 1.01, 0.95), drift);
                // mended patches: a few soft, uneven blots of newer tar
                float pn = rdN(vec2(v * 0.16, (a + h) * 0.45) + 31.0) * 0.7 + rdN(vec2(v * 0.5, a * 1.1) + 4.0) * 0.3;
                float rdPatch = smoothstep(0.7, 0.74, pn);
                col = mix(col, col * vec3(0.88, 0.88, 0.9), rdPatch * 0.8);
                // cracks: a few fine dark strokes, only up close
                float cn = rdN(wp * 0.6 + 21.0) * 0.75 + rdN(wp * 2.3) * 0.25;
                float crack = (1.0 - smoothstep(0.0, 0.012, abs(cn - 0.5))) * smoothstep(0.55, 0.75, rdN(wp * 0.21 + 40.0)) * (1.0 - smoothstep(0.02, 0.07, pxm));
                col *= 1.0 - 0.16 * crack;
                // the faint dashed centre line (a road), cream, and worn
                if (kind < 0.5 && h > 2.2) {
                    float dash = step(fract(v / 6.0), 0.5) * (1.0 - smoothstep(0.05, 0.08, ea));
                    col = mix(col, vec3(0.86, 0.82, 0.68), dash * 0.42 * (0.55 + 0.45 * rdN(vec2(v * 0.5, 1.0))));
                }
                // the kerb: a darker line along the edge, then the verge's trodden earth and grass
                col *= 1.0 - 0.16 * (1.0 - smoothstep(0.0, 0.22, abs(ea - h + 0.12)));
                col = mix(col, vec3(0.42, 0.44, 0.3), smoothstep(-0.05, 0.25, edge));
            } else {
                // gravel and trodden earth: sandy, specks of light and dark stones up close
                col = kind < 2.5 ? vec3(0.72, 0.66, 0.53) : vec3(0.62, 0.54, 0.41);
                col *= 0.92 + 0.14 * smoothstep(0.3, 0.7, fieldN);
                // soft dabs of the brush, then pebbles (a few larger ones, more small): flat tones with a lit and a shaded side, never squares
                col *= 0.95 + 0.1 * smoothstep(0.42, 0.58, rdN(wp * 1.7 + 13.0));
                float near = 1.0 - smoothstep(0.02, 0.06, pxm);
                vec3 p1 = rdPeb(wp * 3.4, kind < 2.5 ? 0.34 : 0.16), p2 = rdPeb(wp * 8.0 + 5.0, kind < 2.5 ? 0.42 : 0.22);
                vec3 s1 = mix(vec3(0.8, 0.8, 0.82), vec3(1.16, 1.15, 1.12), step(0.4, p1.y)) * (0.93 + 0.14 * smoothstep(-0.1, 0.1, p1.z));
                vec3 s2 = mix(vec3(0.86, 0.86, 0.87), vec3(1.11, 1.1, 1.07), step(0.45, p2.y));
                col *= mix(vec3(1.0), s2, p2.x * near * 0.85);
                col *= mix(vec3(1.0), s1, p1.x * near);
                // a footpath: lighter where it is trodden most (its middle)
                if (kind > 2.5) col *= 1.0 + 0.08 * (1.0 - smoothstep(0.0, h, ea));
                // a wide gravel track: grass down its middle between the wheel tracks
                if (kind < 2.5 && h > 1.2) {
                    float mid = 1.0 - smoothstep(0.25, 0.5, ea + (rdN(vec2(v * 0.8, 2.0)) - 0.5) * 0.2);
                    col = mix(col, vec3(0.38, 0.5, 0.25), mid * 0.85);
                }
                col = mix(col, vec3(0.45, 0.47, 0.3), smoothstep(-0.1, 0.2, edge));
            }
            return vec4(col, alpha);
        }
    `;
    let MAT = null;
    function material() {
        const THREE = root.THREE;
        if (MAT) return MAT;
        const m = new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, depthWrite: false });
        m.name = 'painted_road';
        m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -2;
        m.extensions = { derivatives: true };
        m.onBeforeCompile = function (shader) {
            shader.vertexShader = 'attribute vec4 aRoad;\nvarying vec4 vRoad;\nvarying vec3 vRdW;\n' + shader.vertexShader.replace('#include <worldpos_vertex>',
                '#include <worldpos_vertex>\n vRoad = aRoad;\n vRdW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
            const toon = typeof root.toonUniforms === 'function' && root.TOON_PARS_GLSL && root.TOON_LIGHT_GLSL;
            if (toon) { root.toonUniforms(shader, null); shader.uniforms.uKeepColors = { value: 1.0 }; }
            const clouds = !!(root.CLOUD_SHADOW_GLSL && root.cloudShadowUniform);
            if (clouds) shader.uniforms.uCloudSh = root.cloudShadowUniform;
            shader.fragmentShader = (toon ? root.TOON_PARS_GLSL : '') + 'varying vec4 vRoad;\nvarying vec3 vRdW;\n' + (clouds ? root.CLOUD_SHADOW_GLSL : '') + FRAG +
                shader.fragmentShader.replace('#include <color_fragment>',
                    '#include <color_fragment>\n vec4 rdc = roadPaint(vRoad, vRdW.xz, length(fwidth(vRdW.xz)));\n diffuseColor.rgb = rdc.rgb;\n diffuseColor.a *= rdc.a;' +
                    (clouds ? '\n diffuseColor.rgb *= mix(vec3(1.0), CLOUD_SHADE_TINT, cloudShade(vRdW.xz));' : ''));
            if (toon) shader.fragmentShader = shader.fragmentShader.replace('#include <tonemapping_fragment>', root.TOON_LIGHT_GLSL);
        };
        m.customProgramCacheKey = function () { return 'painted-road'; };
        MAT = m;
        return m;
    }

    // the mesh of a road or path along `pts` (Vector3s or {x, z}), `width` m wide (its type's default when not given)
    function buildMesh(type, pts, width) {
        const THREE = root.THREE;
        const w = widthOf(type, width), r = ribbon(type, pts, w);
        const mesh = new THREE.Mesh(r.geo, material());
        mesh.name = 'road_' + type;
        mesh.receiveShadow = true;
        mesh.renderOrder = 2 + (3 - TYPES[type].kind);   // a road drawn over a path where they meet
        mesh.userData.road = { type: type, surface: TYPES[type].surface, width: w, line: r.line.map(function (c) { return { x: c.x, z: c.z }; }) };
        mesh.userData.collisionPts = [];   // not in the ball's way
        dirty();
        return mesh;
    }

    // ---------- what lies where ----------
    // every road and path of every hole (they all stand in the same world), indexed in cells; rebuilt when the set of meshes changes
    let seen = [], index = null;
    function roadMeshes() {
        const out = [];
        (root.courseHoles || []).forEach(function (h) {
            (h && h.envObjects || []).forEach(function (o) { if (o && o.mesh && o.mesh.userData && o.mesh.userData.road) out.push(o.mesh); });
        });
        return out;
    }
    function dirty() { index = null; }
    // the ground's lie asks for every point it looks at (the grass, the shots, the brushes): the courses' objects are walked again at
    // most every 250 ms (an edit calls changed(), which rebuilds at once), not on every call
    let checkedAt = 0;
    const now = function () { return (root.performance && root.performance.now) ? root.performance.now() : Date.now(); };
    function ensure() {
        if (index) { const t = now(); if (t - checkedAt < 250) return index; checkedAt = t; }
        else checkedAt = now();
        const ms = roadMeshes();
        let same = !!index && ms.length === seen.length;
        for (let i = 0; same && i < ms.length; i++) if (ms[i] !== seen[i]) same = false;
        if (same) return index;
        seen = ms;
        const cells = new Map();
        ms.forEach(function (m) {
            const R = m.userData.road, half = R.width / 2, L = R.line;
            for (let i = 0; i + 1 < L.length; i++) {
                const a = L[i], b = L[i + 1], seg = { ax: a.x, az: a.z, bx: b.x, bz: b.z, half: half, surface: R.surface };
                const x0 = Math.floor((Math.min(a.x, b.x) - half) / CELL), x1 = Math.floor((Math.max(a.x, b.x) + half) / CELL);
                const z0 = Math.floor((Math.min(a.z, b.z) - half) / CELL), z1 = Math.floor((Math.max(a.z, b.z) + half) / CELL);
                for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
                    const k = x + ',' + z; let c = cells.get(k); if (!c) cells.set(k, c = []); c.push(seg);
                }
            }
        });
        index = { cells: cells, n: ms.length };
        return index;
    }
    function segDist(x, z, s) {
        const dx = s.bx - s.ax, dz = s.bz - s.az, L = dx * dx + dz * dz;
        const t = L ? Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / L)) : 0;
        return Math.hypot(s.ax + t * dx - x, s.az + t * dz - z);
    }
    // the surface at world x, z: 'ROAD', 'PATH' or null (a road wins over a path where they meet)
    function typeAt(x, z) {
        const ix = ensure();
        if (!ix.n) return null;
        const c = ix.cells.get(Math.floor(x / CELL) + ',' + Math.floor(z / CELL));
        if (!c) return null;
        let out = null;
        for (let i = 0; i < c.length; i++) {
            const s = c[i];
            if (segDist(x, z, s) <= s.half) { if (s.surface === 'ROAD') return 'ROAD'; out = 'PATH'; }
        }
        return out;
    }
    // the grass class map (arcade.html rebuildRoughMask: n x n cells over the plate, 0 = no tufts): nothing grows on a road or a path
    function clearClassMap(cls, n, size) {
        const ix = ensure();
        if (!ix.n) return 0;
        let cleared = 0;
        const cell = size / n;
        ix.cells.forEach(function (segs) {
            segs.forEach(function (s) {
                const x0 = Math.max(0, Math.floor((Math.min(s.ax, s.bx) - s.half + size / 2) / cell)), x1 = Math.min(n - 1, Math.floor((Math.max(s.ax, s.bx) + s.half + size / 2) / cell));
                const z0 = Math.max(0, Math.floor((Math.min(s.az, s.bz) - s.half + size / 2) / cell)), z1 = Math.min(n - 1, Math.floor((Math.max(s.az, s.bz) + s.half + size / 2) / cell));
                for (let gz = z0; gz <= z1; gz++) for (let gx = x0; gx <= x1; gx++) {
                    const k = gz * n + gx;
                    if (!cls[k]) continue;
                    if (segDist((gx + 0.5) * cell - size / 2, (gz + 0.5) * cell - size / 2, s) <= s.half + 0.3) { cls[k] = 0; cleared++; }
                }
            });
        });
        return cleared;
    }
    // a road was drawn, removed or rebuilt: the lie, the physics and the tufts follow
    let gardenTimer = null;
    function changed() {
        dirty();
        if (typeof root.debounceRebuildRoughMask === 'function') root.debounceRebuildRoughMask(300);
        // the gardens round the map's houses keep off the roads (arcade-gardens.js): grown again once the roads are in
        if (root.MapBuildings && typeof root.MapBuildings.count === 'function' && root.MapBuildings.count() > 0) {
            if (gardenTimer) clearTimeout(gardenTimer);
            gardenTimer = setTimeout(function () { gardenTimer = null; root.MapBuildings.build(); }, 600);
        }
    }

    root.Roads = {
        TYPES: TYPES, isRoad: isRoad, widthOf: widthOf, buildMesh: buildMesh, typeAt: typeAt, clearClassMap: clearClassMap,
        changed: changed, material: material, FRAG: FRAG, _centreLine: centreLine
    };
})(typeof window !== 'undefined' ? window : globalThis);
