/*
 * Walls, fences, OB stakes and hedges in the painted style (2026-12).
 *
 * The builder draws them along a line (executeSplinePath in smart-builder.js: WOOD_FENCE, STONE_WALL, OB_STAKES, HEDGE); a saved course
 * builds them again from that line (arcade-save.js), and so does a change of the ground (arcade.html). They were plain boxes and
 * cylinders in a realistic light; they are now built like the painted rocks and trees:
 *  - the game's painted light (TOON_LIGHT_GLSL: the lit colour in flat steps, a cool shade, the time of day's tints), on faceted shapes
 *    (a normal a face), so each face is one tone;
 *  - a few fixed tones per material, not a random grey: a dry-stone wall of large irregular stones in the painted boulders' own tones
 *    (pale chamfers, moss on some of the cope), a post-and-rail fence of darker posts and lighter rails, white stakes, a clipped hedge
 *    covered with the painted bush's own leaves (trees/toon-hedge-leaves.webp: its leaf picture, four levels of light);
 *  - a dark ink outline (an inverted shell round each piece, no shadow), shown with the other outlines (Konturer: setInk / inkOn);
 *  - the stones of a wall sit close together on a core in their shade, so only the joints between them read as dark lines;
 *  - the same wall is built the same way every time (a random sequence seeded by its line), so moving the ground does not reshuffle it.
 * The collision is unchanged: the same points (every 3 m for a fence, 2 m for a wall, 5 m for stakes) and the same heights in
 * arcade.html (fence 1.2 m, wall 0.85 m, stakes 1.2 m); a hedge has none, as before. The shapes keep inside those heights.
 */
(function (root) {
    'use strict';
    const THREE = root.THREE;
    if (!THREE) return;

    // ---- small helpers ----
    function rng(seed) {   // mulberry32
        let a = seed >>> 0;
        return function () {
            a = (a + 0x6D2B79F5) >>> 0;
            let t = a;
            t = Math.imul(t ^ (t >>> 15), t | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }
    function seedOf(type, pts) {
        let h = 2166136261;
        const s = type + ':' + pts.map(function (p) { return p.x.toFixed(2) + ',' + p.z.toFixed(2); }).join(';');
        for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
        return h >>> 0;
    }
    function groundAt(x, z) {
        const f = root.localGetTerrainAt;
        const s = typeof f === 'function' ? f(x, -z) : null;
        return s && isFinite(s.z) ? s.z : 0;
    }
    function pick(r, list) { return list[Math.min(list.length - 1, Math.floor(r() * list.length))]; }

    // the world's palette for stone: the painted boulders' tones in the green worlds (tools/rocks/build_toon_rocks.py), warm sandstone in
    // the desert, pale grey on the moon. moss: none where nothing grows
    function stoneTones() {
        const b = String(root.ACTIVE_BIOME || 'GLOBAL');
        if (b.indexOf('DESERT') === 0) return { stone: ['#c49a6c', '#b88c5f', '#d0a77a', '#a97e55'], cope: ['#c99f70', '#bb8f62'], core: '#7a5a3e', ink: '#2e2016', moss: null };
        if (b === 'MOON') return { stone: ['#a3a3a8', '#93939a', '#b2b2b6', '#86868e'], cope: ['#a9a9ae', '#9a9aa1'], core: '#55555c', ink: '#1c1c20', moss: null };
        return { stone: ['#a0957f', '#8f877c', '#b0a58f', '#7f7a75', '#9c8470', '#8a8272', '#a79c88'], cope: ['#aba08a', '#9a9180', '#8f8674', '#b3a992'], core: '#5f5a52', ink: '#24221e', moss: ['#6a8f43', '#5d8240', '#769a4a'] };
    }

    // geometry pieces put into one (non-indexed, so flat shading gives one tone a face)
    function merge(geos) {
        const pos = [];
        geos.forEach(function (g) {
            const n = g.index ? g.toNonIndexed() : g;
            const a = n.attributes.position.array;
            for (let i = 0; i < a.length; i++) pos.push(a[i]);
        });
        const out = new THREE.BufferGeometry();
        out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        out.computeVertexNormals();
        return out;
    }
    // A stone: a block 1 x 1 x 1 with uneven corners and its edges cut off, so stones laid end to end fill the wall (only the cut edges make
    // a joint), as the painted boulders are cut. Its own colours are a tone to multiply the stone's with, by the way a face looks: a pale
    // rim on the upper edges, a cool dark underside.
    function stoneGeometry(seed, cut) {
        const r = rng(seed || 7), C = cut || 0.11, corner = {}, pos = [], col = [];
        [-1, 1].forEach(function (x) { [-1, 1].forEach(function (y) { [-1, 1].forEach(function (z) {
            corner[[x, y, z]] = new THREE.Vector3(x * (0.5 - r() * 0.09), y * (0.5 - r() * 0.13), z * (0.5 - r() * 0.09));
        }); }); });
        // the corner's point on one of its three faces: drawn in along the other two
        const at = function (c, axis) {
            const p = corner[c].clone();
            [0, 1, 2].forEach(function (k) { if (k !== axis) p.setComponent(k, p.getComponent(k) - c[k] * C * (k === 2 ? 0.75 : 1)); });
            return p;
        };
        const face = function (list) {
            const n = new THREE.Vector3().crossVectors(list[1].clone().sub(list[0]), list[2].clone().sub(list[0])), mid = new THREE.Vector3();
            list.forEach(function (p) { mid.add(p); });
            if (n.dot(mid) < 0) { list.reverse(); n.negate(); }
            n.normalize();
            const edge = Math.max(Math.abs(n.x), Math.abs(n.y), Math.abs(n.z)) < 0.94;
            const t = n.y < -0.3 ? [0.66, 0.68, 0.78] : (edge ? (n.y > 0.3 ? [1.2, 1.18, 1.12] : [1.08, 1.07, 1.04]) : (n.y > 0.5 ? [1.06, 1.05, 1.0] : [0.97, 0.97, 0.98]));
            for (let i = 1; i + 1 < list.length; i++) [list[0], list[i], list[i + 1]].forEach(function (p) { pos.push(p.x, p.y, p.z); col.push(t[0], t[1], t[2]); });
        };
        const mk = function (axis, a, u, v) { const c = [0, 0, 0]; c[axis] = a; c[(axis + 1) % 3] = u; c[(axis + 2) % 3] = v; return c; };
        [0, 1, 2].forEach(function (ax) {
            [-1, 1].forEach(function (s) {
                face([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(function (q) { return at(mk(ax, s, q[0], q[1]), ax); }));
                // the four edges along this axis
                [-1, 1].forEach(function (v) {
                    const a = mk(ax, -1, s, v), b = mk(ax, 1, s, v), m = (ax + 1) % 3, n = (ax + 2) % 3;
                    face([at(a, m), at(b, m), at(b, n), at(a, n)]);
                });
            });
        });
        Object.keys(corner).forEach(function (k) { const c = k.split(',').map(Number); face([at(c, 0), at(c, 1), at(c, 2)]); });
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
        g.computeVertexNormals();
        g.userData = { dims: [1, 1, 1] };
        return g;
    }
    // stone and leaves take the light as the painted rocks and bushes do (uPropToon)
    function stoneMaterial() { const m = paintedMaterial('fence_stone', { prop: true }); m.vertexColors = true; return m; }
    // a square post 1 m tall (origin at its foot), a little narrower at the top, with a pointed cap of four faces
    function postGeometry(w, capH) {
        const body = new THREE.CylinderGeometry(w * 0.5 * 0.9 * Math.SQRT2, w * 0.5 * Math.SQRT2, 1, 4, 1, true);
        body.rotateY(Math.PI / 4); body.translate(0, 0.5, 0);
        const cap = new THREE.ConeGeometry(w * 0.5 * 0.9 * Math.SQRT2, capH, 4, 1, true);
        cap.rotateY(Math.PI / 4); cap.translate(0, 1 + capH / 2, 0);
        const g = merge([body, cap]);
        g.userData = { dims: [w, 1 + capH, w] };
        return g;
    }

    // a shape with one normal a face (r128's Lambert light has no flat shading: a face of its own vertices is one tone)
    function faceted(g) {
        const dims = g.userData && g.userData.dims;
        const n = g.index ? g.toNonIndexed() : g;
        if (g.userData && g.userData.leaves) return n;   // leaves keep the light's direction they were given
        n.deleteAttribute('normal'); n.computeVertexNormals();
        n.userData = { dims: dims };
        return n;
    }

    // ---- materials ----
    // the painted light of the props (TOON_LIGHT_GLSL), with the instances' own colours; realistic light when the player chose it
    function paintedMaterial(name, opts) {
        const m = new THREE.MeshLambertMaterial({ color: 0xffffff });
        m.name = name;
        m.onBeforeCompile = function (shader) {
            if (typeof root.toonUniforms !== 'function' || !root.TOON_PARS_GLSL || !root.TOON_LIGHT_GLSL) return;
            root.toonUniforms(shader, null);
            shader.uniforms.uKeepColors = { value: 1.0 };
            if (opts && opts.prop) shader.uniforms.uPropToon = { value: 1.0 };
            if (opts && opts.crown) {
                shader.uniforms.uCrownTint = CROWN_TINT;
                shader.fragmentShader = 'uniform vec3 uCrownTint;\n' + shader.fragmentShader.replace('#include <color_fragment>',
                    '#include <color_fragment>\n if (uCrownTint.r >= 0.0) diffuseColor.rgb = uCrownTint * (dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114)) / 0.42);');
            }
            shader.fragmentShader = root.TOON_PARS_GLSL + shader.fragmentShader.replace('#include <tonemapping_fragment>', root.TOON_LIGHT_GLSL);
        };
        m.customProgramCacheKey = function () { return opts && opts.crown ? 'painted-fence-crown' : (opts && opts.prop ? 'painted-fence-prop' : 'painted-fence'); };
        return m;
    }
    // The hedge's green follows the world as the bushes' does (window._currentBiomeTint, the props' tint in arcade.html): dry in the
    // desert, frosted in winter, grey on the moon. Evergreen: in the autumn it is a dark green, as the spruces (its summer green was too
    // fresh among the red crowns). r < 0: its own green.
    const AUTUMN_HEDGE = '#385a35';
    const CROWN_TINT = { value: new THREE.Color(-1, -1, -1) };
    function crownTint() {
        const t = root._currentBiomeTint, c = t && t.canopy ? (t.deciduous ? AUTUMN_HEDGE : t.canopy[0]) : '#ffffff';
        if (c === '#ffffff') CROWN_TINT.value.setRGB(-1, -1, -1); else CROWN_TINT.value.set(c);
        return CROWN_TINT.value;
    }
    function inkMaterial(color) {
        const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(color), side: THREE.BackSide });
        m.name = 'fence_ink';
        return m;
    }
    function inkShown() { return typeof root.inkOn === 'function' ? !!root.inkOn() : false; }

    // the pieces of one kind: an instanced mesh, and its ink shell (the same pieces pushed out by `grow` metres on every side)
    function Pieces(geo, mat, cap) {
        this.geo = faceted(geo); this.mat = mat; this.cap = cap;
        this.mats = []; this.cols = []; this.dims = [];
    }
    Pieces.prototype.add = function (pos, quat, scale, color) {
        this.mats.push({ p: pos.clone(), q: quat.clone(), s: scale.clone() });
        this.cols.push(new THREE.Color(color));
    };
    Pieces.prototype.build = function (group, opts) {
        const n = this.mats.length;
        if (!n) return;
        // seen or not: by a sphere round all the pieces (three.js asks the geometry's, which is one piece's at the course's middle: a wall
        // was not drawn when that point was out of the picture). A ray asks for each piece's own
        this.geo.computeBoundingSphere();
        const own = this.geo.boundingSphere, all = new THREE.Box3(), q = new THREE.Vector3();
        this.mats.forEach(function (it) { const e = own.radius * Math.max(it.s.x, it.s.y, it.s.z) + own.center.length() * 2; all.expandByPoint(q.copy(it.p).addScalar(e)); all.expandByPoint(q.copy(it.p).addScalar(-e)); });
        this.geo.boundingSphere = all.getBoundingSphere(new THREE.Sphere());
        const ray = function (rc, hits) { const g = this.geometry, b = g.boundingSphere; g.boundingSphere = own; THREE.InstancedMesh.prototype.raycast.call(this, rc, hits); g.boundingSphere = b; };
        const mesh = new THREE.InstancedMesh(this.geo, this.mat, n);
        const ink = opts.ink ? new THREE.InstancedMesh(this.geo, opts.ink, n) : null;
        const m4 = new THREE.Matrix4(), sc = new THREE.Vector3();
        for (let i = 0; i < n; i++) {
            const it = this.mats[i];
            m4.compose(it.p, it.q, it.s);
            mesh.setMatrixAt(i, m4);
            mesh.setColorAt(i, this.cols[i]);
            if (ink) {
                // the shell: as much bigger on every side, whatever the piece's size (a long rail and a short stone get the same line)
                // (the piece's size at scale 1 is the geometry's: dims)
                const g = opts.grow, D = (this.geo.userData && this.geo.userData.dims) || [1, 1, 1];
                sc.set(it.s.x + 2 * g / D[0], it.s.y + (opts.footed ? g : 2 * g) / D[1], it.s.z + 2 * g / D[2]);
                const p = it.p.clone();
                if (opts.footed) p.y -= g * 0.5;   // a post's foot is its origin: the shell grows up from a little below it
                m4.compose(p, it.q, sc);
                ink.setMatrixAt(i, m4);
            }
        }
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        mesh.castShadow = opts.shadow !== false; mesh.receiveShadow = true; mesh.raycast = ray;
        group.add(mesh);
        if (ink) {
            ink.instanceMatrix.needsUpdate = true;
            ink.castShadow = false; ink.receiveShadow = false; ink.raycast = ray;
            ink.userData.fenceInk = true;
            ink.visible = inkShown();
            group.add(ink);
        }
    };

    // a point and the direction along the line, every `step` metres, on the ground
    function along(curve, step) {
        const len = curve.getLength(), n = Math.max(1, Math.round(len / step)), out = [];
        for (let i = 0; i <= n; i++) {
            const u = i / n, p = curve.getPointAt(u), t = curve.getTangentAt(u);
            t.y = 0; if (t.lengthSq() < 1e-8) t.set(1, 0, 0); t.normalize();
            out.push({ p: new THREE.Vector3(p.x, groundAt(p.x, p.z), p.z), t: t, d: u * len });
        }
        return out;
    }
    const UP = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
    function facing(dir, tilt) {   // local Z along `dir` (on the level), then a small tilt
        const q = new THREE.Quaternion().setFromUnitVectors(Z, new THREE.Vector3(dir.x, 0, dir.z).normalize());
        if (tilt) q.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt.x || 0, tilt.y || 0, tilt.z || 0)));
        return q;
    }

    // ---- the four kinds ----
    // the line's frame at u: the point, its direction, the ground, and how the ground slopes along a piece `l` long (radians, up is minus)
    function at(curve, u, l) {
        const p = curve.getPointAt(u), t = curve.getTangentAt(u);
        t.y = 0; if (t.lengthSq() < 1e-8) t.set(1, 0, 0); t.normalize();
        const h = Math.max(0.2, l / 2), a = groundAt(p.x - t.x * h, p.z - t.z * h), b = groundAt(p.x + t.x * h, p.z + t.z * h);
        return { p: p, t: t, g: (a + b) / 2, pitch: -Math.atan2(b - a, 2 * h) };
    }
    // A dry-stone wall (a dyke, as round the links): 0.85 m (the collision's height), 0.7 m thick at the foot and 0.52 m under the cope.
    // Large uneven stones fitted together, never in even rows: a single one the height of the wall, two on each other, or one and two; on
    // them a cope of flat stones a little wider than the wall, with moss on some, a few in a row.
    function stoneWall(group, curve, r) {
        const T = stoneTones(), len = curve.getLength();
        const mat = stoneMaterial(), kinds = [new Pieces(stoneGeometry(7), mat), new Pieces(stoneGeometry(23), mat)], core = new Pieces(new THREE.BoxGeometry(1, 1, 1), paintedMaterial('fence_core', { prop: true }));
        const moss = new Pieces(stoneGeometry(5, 0.2), mat);
        const BODY = 0.62, COPE = 0.21, thick = function (y) { return 0.7 - 0.18 * Math.min(1, y / BODY); };
        // the core: in the stones' shade, well inside them and a little short of the ends (the end is stone too)
        const n = Math.max(1, Math.round(len));
        for (let i = 0; i < n; i++) {
            const a = i ? i / n : Math.min(0.4, 0.2 / len), b = i + 1 < n ? (i + 1) / n : 1 - Math.min(0.4, 0.2 / len), l = (b - a) * len, f = at(curve, (a + b) / 2, l);
            core.add(new THREE.Vector3(f.p.x, f.g + (BODY - 0.1) / 2, f.p.z), facing(f.t, { x: f.pitch }), new THREE.Vector3(0.44, BODY + 0.2, l + 0.04), T.core);
        }
        // a stone from d0 to d1 along the wall, y0 to y1 up it: a little larger than its place, so its neighbours meet it
        const lay = function (d0, d1, y0, y1) {
            const l = d1 - d0, f = at(curve, (d0 + d1) / 2 / len, l), foot = y0 < 0.01 ? 0.12 : 0;   // the lowest go into the ground
            const tilt = { x: f.pitch + (r() - 0.5) * 0.1, y: (r() - 0.5) * 0.1 + (r() < 0.5 ? Math.PI : 0), z: (r() - 0.5) * 0.06 };
            if (Math.abs(tilt.y) > 1) tilt.x = -tilt.x;   // turned end for end, it leans the other way
            kinds[r() < 0.5 ? 0 : 1].add(new THREE.Vector3(f.p.x, f.g + (y0 + y1 - foot) / 2, f.p.z), facing(f.t, tilt), new THREE.Vector3(thick((y0 + y1) / 2) * (0.98 + r() * 0.16), y1 - y0 + foot + 0.06, l + 0.06), pick(r, T.stone));
        };
        for (let d = 0; d < len - 0.01;) {
            let w = 0.5 + r() * 0.6; if (len - d - w < 0.4) w = len - d;
            const e = d + w, y = BODY * (0.42 + r() * 0.2), m = d + w * (0.38 + r() * 0.24), k = r();
            if (w > 1.15) { lay(d, m, 0, BODY); lay(m, e, 0, y); lay(m, e, y, BODY); }
            else if (k < 0.24) lay(d, e, 0, BODY);
            else if (k < 0.52 || w < 0.62) { lay(d, e, 0, y); lay(d, e, y, BODY); }
            else if (k < 0.78) { lay(d, e, 0, y); lay(d, m, y, BODY); lay(m, e, y, BODY); }
            else { lay(d, m, 0, y); lay(m, e, 0, y); lay(d, e, y, BODY); }
            d = e;
        }
        let mossy = 0;
        for (let d = 0; d < len - 0.01;) {
            let w = 0.36 + r() * 0.42; if (len - d - w < 0.3) w = len - d;
            const f = at(curve, (d + w / 2) / len, w), h = COPE * (0.88 + r() * 0.24), tilt = { x: f.pitch + (r() - 0.5) * 0.08, y: (r() - 0.5) * 0.1, z: (r() - 0.5) * 0.07 };
            const q = facing(f.t, tilt), wide = 0.6 + r() * 0.07;
            kinds[r() < 0.5 ? 0 : 1].add(new THREE.Vector3(f.p.x, f.g + BODY + h / 2 - 0.02, f.p.z), q, new THREE.Vector3(wide, h, w + 0.05), pick(r, T.cope));
            if (mossy <= 0 && r() < 0.16) mossy = 1 + Math.floor(r() * 4);
            if (mossy-- > 0 && T.moss) {   // a cushion over the stone's top, down a little on one side
                const o = new THREE.Vector3((r() - 0.5) * 0.16, h * 0.5 - 0.045, 0).applyQuaternion(q);
                moss.add(new THREE.Vector3(f.p.x, f.g + BODY + h / 2 - 0.02, f.p.z).add(o), q, new THREE.Vector3(wide * (0.9 + r() * 0.2), 0.15, w * (0.9 + r() * 0.24)), pick(r, T.moss));
            }
            d += w;
        }
        // the shadow is the core's: the stones' own fell on their faces in jagged marks (a shadow map's texel is as large as their edges)
        core.build(group, { ink: null });
        const ink = inkMaterial(T.ink);
        kinds.forEach(function (k) { k.build(group, { ink: ink, grow: 0.02, shadow: false }); });
        moss.build(group, { ink: null, shadow: false });
    }

    // A post-and-rail fence: square posts with a pointed top every 2.4 m (a darker wood), two rails (a lighter wood) from post to post
    // on the ground's slope; 1.15 m, inside the collision's 1.2 m.
    // white: the painted white rails round a links' home green and along its streets (as by the 18th at St Andrews), the same shape
    function woodFence(group, curve, r, white) {
        const posts = new Pieces(postGeometry(0.14, 0.1), paintedMaterial('fence_post'));
        const rails = new Pieces(new THREE.BoxGeometry(1, 1, 1), paintedMaterial('fence_rail'));
        const POST = white ? ['#f3f0e7', '#ebe7dc', '#f8f6ef'] : ['#6b4a2e', '#73502f', '#5f4128'];
        const RAIL = white ? ['#fbfaf5', '#f4f1e9', '#efebe1'] : ['#9b6d40', '#a77745', '#8f6439'];
        const pts = along(curve, 2.4);
        const tops = [];
        pts.forEach(function (a, i) {
            const lean = { x: (r() - 0.5) * 0.05, y: (r() - 0.5) * 0.4, z: (r() - 0.5) * 0.05 };
            const h = 1.05;   // the body; the cap puts it at 1.15 m
            const pos = a.p.clone(); pos.y -= 0.05;
            posts.add(pos, facing(a.t, lean), new THREE.Vector3(1, h, 1), pick(r, POST));
            tops.push(a.p);
            void i;
        });
        [0.42, 0.88].forEach(function (y) {
            for (let i = 0; i < tops.length - 1; i++) {
                const a = tops[i].clone(), b = tops[i + 1].clone();
                a.y += y; b.y += y;
                const mid = a.clone().lerp(b, 0.5), dir = b.clone().sub(a), dl = dir.length();
                const q = new THREE.Quaternion().setFromUnitVectors(Z, dir.clone().normalize());
                // a rail turned a little about its own length, so its faces catch the light differently from the next one
                q.multiply(new THREE.Quaternion().setFromAxisAngle(Z, (r() - 0.5) * 0.12));
                mid.y += (r() - 0.5) * 0.03;
                rails.add(mid, q, new THREE.Vector3(0.06, 0.13, dl + 0.1), pick(r, RAIL));
            }
        });
        const ink = inkMaterial(white ? '#55534e' : '#2b1c10');
        posts.build(group, { ink: ink, grow: 0.018, footed: true });
        rails.build(group, { ink: ink, grow: 0.018 });
    }

    // OB stakes: white square stakes with a pointed top, 1.1 m, each leaning a little; a dark outline
    function obStakes(group, pts, r) {
        const stakes = new Pieces(postGeometry(0.11, 0.12), paintedMaterial('fence_stake'));
        const WHITE = ['#fbfaf6', '#f6f4ee', '#ffffff'];
        pts.forEach(function (p) {
            const g = groundAt(p.x, p.z);
            stakes.add(new THREE.Vector3(p.x, g - 0.04, p.z), facing(new THREE.Vector3(r() - 0.5, 0, r() - 0.5).normalize(), { x: (r() - 0.5) * 0.06, z: (r() - 0.5) * 0.06 }),
                new THREE.Vector3(1, 1.02, 1), pick(r, WHITE));
        });
        stakes.build(group, { ink: inkMaterial('#3a3a3a'), grow: 0.014, footed: true });
    }

    // the painted bush's leaf picture (2 x 2 clusters: deep shade, shade, lit, the lightest), read once; the leaves show when it is in
    let LEAVES = null;
    function leafMaterial() {
        if (LEAVES) return LEAVES;
        const m = LEAVES = paintedMaterial('fence_hedge_leaves', { prop: true, crown: true });
        m.alphaTest = 0.5; m.visible = false;
        if (typeof document !== 'undefined' && THREE.TextureLoader) new THREE.TextureLoader().load('trees/toon-hedge-leaves.webp?v=1', function (t) {
            t.anisotropy = 4; m.map = t; m.visible = true; m.needsUpdate = true;
        });
        return m;
    }
    // A metre of a clipped hedge, 1 wide and 1 high (scaled to its size): clusters of leaves over its sides and top, each facing out and a
    // little up or down so the light falls on it in patches; the light clusters on top, the dark ones low, as they are painted in the bush
    function leavesGeometry(seed) {
        const r = rng(seed), pos = [], nor = [], uv = [];
        const card = function (p, n, size, cell) {
            const q = new THREE.Quaternion().setFromUnitVectors(Z, n.clone().normalize()), a = r() * Math.PI * 2, u0 = cell % 2 * 0.5, v0 = cell < 2 ? 0.5 : 0;
            const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(function (k) {
                return new THREE.Vector3(k[0] * Math.cos(a) - k[1] * Math.sin(a), k[0] * Math.sin(a) + k[1] * Math.cos(a), 0).multiplyScalar(size / 2).applyQuaternion(q).add(p);
            });
            const l = n.clone().add(new THREE.Vector3(0, 0.25, 0)).normalize();
            [0, 1, 2, 0, 2, 3].forEach(function (k) {
                pos.push(c[k].x, c[k].y, c[k].z); nor.push(l.x, l.y, l.z);
                uv.push(u0 + (k === 1 || k === 2 ? 0.5 : 0), v0 + (k > 1 ? 0.5 : 0));
            });
        };
        const N = 4, M = 5;
        for (let i = 0; i < N; i++) {
            const z = (i + 0.5) / N - 0.5;
            [-1, 1].forEach(function (s) {
                for (let k = 0; k < M; k++) {
                    const y = 0.08 + k / (M - 1) * 0.84, lit = y + (r() - 0.5) * 0.55;
                    card(new THREE.Vector3(s * (0.47 + r() * 0.05), y + (r() - 0.5) * 0.08, z + (r() - 0.5) * 0.12 + (k % 2 ? 0.06 : -0.06)),
                        new THREE.Vector3(s, (r() - 0.45) * 0.7 + (k === M - 1 ? 0.5 : 0), (r() - 0.5) * 0.7), 0.46 + r() * 0.12, lit < 0.02 ? 0 : (lit < 0.42 ? 1 : (lit < 0.86 ? 2 : 3)));
                }
            });
            for (let k = 0; k < 4; k++) card(new THREE.Vector3((k + 0.5) / 4 - 0.5 + (r() - 0.5) * 0.08, 0.97 + r() * 0.04, z + (r() - 0.5) * 0.14),
                new THREE.Vector3((r() - 0.5) * 0.7, 1, (r() - 0.5) * 0.7), 0.44 + r() * 0.12, r() < 0.6 ? 3 : 2);
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
        g.userData = { dims: [1, 1, 1], leaves: true };
        return g;
    }
    // A clipped hedge: about 1.3 m high and 1 m wide, a green body in the leaves' shade with leaves all over it
    function hedge(group, curve, r) {
        const body = new Pieces(new THREE.BoxGeometry(1, 1, 1), paintedMaterial('fence_hedge', { prop: true, crown: true })), leaves = [new Pieces(leavesGeometry(11), leafMaterial()), new Pieces(leavesGeometry(29), leafMaterial())];
        const BODY = ['#2f6b34', '#2b6330'], LEAF = [[1.1, 1.08, 0.98], [1.06, 1.05, 0.96], [1.03, 1.05, 1.0], [1.13, 1.09, 0.95]].map(function (c) { return new THREE.Color(c[0], c[1], c[2]); });
        const put = function (p, dir, tilt, size) { const turn = r() < 0.5; leaves[r() < 0.5 ? 0 : 1].add(p, facing(dir, { x: turn ? -(tilt.x || 0) : tilt.x, y: (tilt.y || 0) + (turn ? Math.PI : 0) }), size, pick(r, LEAF)); };
        const len = curve.getLength(), n = Math.max(1, Math.round(len));
        for (let i = 0; i < n; i++) {
            const l = len / n, f = at(curve, (i + 0.5) / n, l), h = 1.24 + r() * 0.08, w = 0.98 + r() * 0.08, tilt = { x: f.pitch, y: (r() - 0.5) * 0.03 };
            const end = (i === 0 || i === n - 1) ? 0.06 : 0;
            body.add(new THREE.Vector3(f.p.x, f.g + h * 0.45, f.p.z), facing(f.t, tilt), new THREE.Vector3(w * 0.86, h * 0.98, l + 0.05 - end), pick(r, BODY));
            put(new THREE.Vector3(f.p.x, f.g - 0.02, f.p.z), f.t, tilt, new THREE.Vector3(w, h, l));
            // the two ends: the same leaves, turned across the line
            if (i === 0 || i === n - 1) {
                const s = i === 0 ? -1 : 1, e = curve.getPointAt(i === 0 ? 0 : 1), o = w * 0.5;
                put(new THREE.Vector3(e.x - f.t.x * s * o, groundAt(e.x, e.z) - 0.02, e.z - f.t.z * s * o), new THREE.Vector3(f.t.z, 0, -f.t.x), {}, new THREE.Vector3(w, h, w * 0.92));
            }
        }
        body.build(group, { ink: null });
        leaves.forEach(function (k) { k.build(group, { ink: null, shadow: false }); });
        group.children.forEach(function (m) { m.onBeforeRender = crownTint; });
    }

    // A stone footbridge (as the Swilken Bridge over its burn): a humped single arch, drawn along a line from bank to bank.
    // The body: two faces of coursed stone (a quad a stone, each its own tone of the wall's palette) from below the ground up to the
    // deck, with the arch cut out of them where the ground is low enough, the vault's underside dark; a ring of voussoirs round the arch
    // on both faces, a parapet of stones and a cope along both sides, and a deck of flags. The deck rises in a hump from the banks
    // (up to 1.4 m). No collision yet: the ball flies through it, as it does through a hedge.
    function stoneBridge(group, curve, r) {
        // old weathered stone, paler and warmer than a dyke's, some of it grey-green with lichen
        const T0 = stoneTones(), green = String(root.ACTIVE_BIOME || 'GLOBAL').indexOf('DESERT') !== 0 && root.ACTIVE_BIOME !== 'MOON';
        const T = green ? { stone: ['#a99f8b', '#9a9182', '#b4a993', '#8c867d', '#a3987f', '#94917d'], cope: ['#b5ab95', '#a89e8a', '#9b9280'], core: T0.core, ink: '#3a362f' } : T0;
        const len = Math.max(2, curve.getLength());
        const HW = 1.55, PAR = 0.34, PH = 0.5;                 // half its width, the parapets' thickness and height above the deck
        const ga = groundAt(curve.getPointAt(0).x, curve.getPointAt(0).z), gb = groundAt(curve.getPointAt(1).x, curve.getPointAt(1).z);
        const RISE = Math.min(1.4, 0.12 * len + 0.2);
        const deck = function (u) { return ga + (gb - ga) * u + 0.06 + RISE * Math.sin(Math.PI * u); };
        const frame = function (u) {
            const p = curve.getPointAt(Math.min(1, Math.max(0, u))), t = curve.getTangentAt(Math.min(1, Math.max(0, u)));
            t.y = 0; if (t.lengthSq() < 1e-8) t.set(1, 0, 0); t.normalize();
            return { p: p, t: t, n: new THREE.Vector3(t.z, 0, -t.x) };
        };
        // the arch: from the low ground between the banks, its crown 0.55 m under the deck
        const STEP = 0.4, N = Math.max(6, Math.ceil(len / STEP));
        let low = Infinity, lowU = 0.5;
        // the bed under it (the terrain itself: over water the lie's height is the water's)
        const bedAt = function (x, z) { return typeof root.getTerrainHeight === 'function' && root._arcadePlaneGeo ? root.getTerrainHeight(x, z) : groundAt(x, z); };
        for (let i = 0; i <= N; i++) { const f = frame(i / N), g = Math.min(groundAt(f.p.x, f.p.z), bedAt(f.p.x, f.p.z)); if (g < low) { low = g; lowU = i / N; } }
        const crown = deck(0.5) - 0.55, spring = low - 0.15, archH = crown - spring;
        const half = Math.min(0.32, 0.5 * (archH + 0.6) / len);   // the arch's half span, as a share of the length
        const hasArch = archH > 0.45;   // over a dip (a burn, a ditch), and over level ground where the hump is high enough
        const archAt = function (u) {   // the arch's soffit at u, or null outside it
            if (!hasArch) return null;
            const x = (u - 0.5) / half;
            if (Math.abs(x) >= 1) return null;
            return spring + archH * Math.sqrt(1 - x * x);
        };
        void lowU;
        // the body behind the stones: a plain core in their shade, cut out where the arch is
        const pos = [], col = [], c = new THREE.Color();
        const tone = function (dark) { c.set(T.core); if (dark) c.multiplyScalar(0.7); return [c.r, c.g, c.b]; };
        const quad = function (a, b, cc, d, rgb) {   // a b c d counter-clockwise seen from the outside
            [a, b, cc, a, cc, d].forEach(function (v) { pos.push(v.x, v.y, v.z); col.push(rgb[0], rgb[1], rgb[2]); });
        };
        const V = function (f, side, y) { return new THREE.Vector3(f.p.x + f.n.x * side, y, f.p.z + f.n.z * side); };
        const NS = Math.max(8, Math.ceil(len / 0.25)), IN = HW - 0.12;
        const under = function (u, f) { const a = archAt(u); return a !== null ? a : groundAt(f.p.x, f.p.z) - 0.4; };
        for (let i = 0; i < NS; i++) {
            const u0 = i / NS, u1 = (i + 1) / NS, f0 = frame(u0), f1 = frame(u1), top0 = deck(u0) - 0.05, top1 = deck(u1) - 0.05, bot0 = under(u0, f0), bot1 = under(u1, f1);
            quad(V(f0, IN, bot0), V(f1, IN, bot1), V(f1, IN, top1), V(f0, IN, top0), tone(false));
            quad(V(f1, -IN, bot1), V(f0, -IN, bot0), V(f0, -IN, top0), V(f1, -IN, top1), tone(false));
            quad(V(f0, IN, top0), V(f1, IN, top1), V(f1, -IN, top1), V(f0, -IN, top0), tone(false));
            // the vault's underside (dark) where the arch is, the ground's hidden part elsewhere
            if (archAt(u0) !== null || archAt(u1) !== null) {
                quad(V(f0, -HW, bot0), V(f0, HW, bot0), V(f1, HW, bot1), V(f1, -HW, bot1), tone(true));
            }
        }
        // the ends: down into the bank
        [0, 1].forEach(function (u) {
            const f = frame(u), top = deck(u), bot = groundAt(f.p.x, f.p.z) - 0.4;
            const a = V(f, -HW, bot), b = V(f, HW, bot), cc = V(f, HW, top), d = V(f, -HW, top);
            if (u === 0) quad(b, a, d, cc, tone(false)); else quad(a, b, cc, d, tone(false));
        });
        const body = new THREE.BufferGeometry();
        body.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        body.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
        body.computeVertexNormals();
        const bm = paintedMaterial('fence_bridge', { prop: true }); bm.vertexColors = true; bm.side = THREE.DoubleSide;
        const bodyMesh = new THREE.Mesh(body, bm);
        bodyMesh.castShadow = true; bodyMesh.receiveShadow = false;   // (its own shadow fell on it in dots)
        group.add(bodyMesh);
        // the pieces: voussoirs, parapets, cope and deck
        const stones = new Pieces(stoneGeometry(), stoneMaterial());
        // the two faces: the wall's stones, set into the core, from the ground (or the arch) up to the deck
        [-1, 1].forEach(function (s) {
            for (let d = 0; d < len - 0.01;) {
                let w = 0.4 + r() * 0.35; if (len - d - w < 0.3) w = len - d;
                const u = (d + w / 2) / len, f = frame(u), ends = [frame(d / len), frame(Math.min(1, (d + w) / len))];
                const slope = -Math.atan2(deck(Math.min(1, u + 0.01)) - deck(Math.max(0, u - 0.01)), 0.02 * len), top = deck(u) + 0.02;
                // where the arch springs beside it, down to the higher of the two (the arch's own stones close the rest)
                const bot = Math.max(under(u, f), under(d / len, ends[0]), under(Math.min(1, (d + w) / len), ends[1]));
                for (let y = top; y > bot + 0.03;) {
                    let h = 0.24 + r() * 0.2; if (y - h - bot < 0.14) h = y - bot;
                    const k = (top - y + h / 2) / 1.2;   // the upper ones follow the deck, the lower ones lie level
                    stones.add(V(f, s * (HW - 0.12 + r() * 0.03), y - h / 2), facing(f.t, { x: slope * Math.max(0, 1 - k), y: (r() - 0.5) * 0.05, z: 0 }), new THREE.Vector3(0.28, h + 0.03, w + 0.03), pick(r, T.stone));
                    y -= h;
                }
                d += w;
            }
        });
        if (hasArch) {
            const NV = 13;
            [-1, 1].forEach(function (s) {
                for (let k = 0; k <= NV; k++) {
                    const a = Math.PI * k / NV, x = -Math.cos(a), u = 0.5 + x * half;
                    const f = frame(u), y = spring + archH * Math.sin(a);
                    const out = new THREE.Vector3(-Math.cos(a) * half * len, Math.sin(a) * archH, 0).normalize();   // radial, in the face's plane
                    const p = V(f, s * (HW + 0.04), y + out.y * 0.16);
                    p.addScaledVector(f.t, out.x * 0.16);
                    const q = new THREE.Quaternion().setFromUnitVectors(Z, f.n.clone().multiplyScalar(s));
                    q.multiply(new THREE.Quaternion().setFromAxisAngle(Z, -Math.atan2(out.x, out.y)));
                    stones.add(p, q, new THREE.Vector3(0.25 + r() * 0.05, 0.36, 0.2), pick(r, T.cope));
                }
            });
        }
        [-1, 1].forEach(function (s) {
            const off = s * (HW - PAR / 2);
            let d = -r() * 0.3;
            while (d < len) {   // the parapet: one course of long stones, then the cope
                const sl = 0.45 + r() * 0.35, d0 = Math.max(0, d), d1 = Math.min(len, d + sl);
                if (d1 - d0 > 0.1) {
                    const u = ((d0 + d1) / 2) / len, f = frame(u);
                    const slope = Math.atan2(deck(Math.min(1, u + 0.01)) - deck(Math.max(0, u - 0.01)), 0.02 * len);
                    const p = V(f, off, deck(u) + PH * 0.36);
                    const q = facing(f.t, { x: -slope + (r() - 0.5) * 0.05, y: (r() - 0.5) * 0.06, z: (r() - 0.5) * 0.06 });
                    stones.add(p, q, new THREE.Vector3(PAR, PH * 0.74, (d1 - d0) * 1.02), pick(r, T.stone));
                }
                d += sl;
            }
            d = r() * 0.1;
            while (d < len) {
                const sl = Math.min(0.3 + r() * 0.25, len - d), u = (d + sl / 2) / len, f = frame(u);
                if (sl < 0.12) break;
                const slope = Math.atan2(deck(Math.min(1, u + 0.01)) - deck(Math.max(0, u - 0.01)), 0.02 * len);
                const p = V(f, off, deck(u) + PH * 0.86);
                stones.add(p, facing(f.t, { x: -slope + (r() - 0.5) * 0.08, y: (r() - 0.5) * 0.08, z: 0 }), new THREE.Vector3(PAR * 1.12, 0.17, sl * 1.04), pick(r, T.cope));
                d += sl;
            }
        });
        const flags = new Pieces(new THREE.BoxGeometry(1, 1, 1), paintedMaterial('fence_flag'));
        const FLAG = ['#a8a090', '#b4ab99', '#9d9584', '#bbb2a0'];
        for (let d = 0.2; d < len - 0.1; d += 0.55) {
            const u = d / len, f = frame(u);
            const slope = Math.atan2(deck(Math.min(1, u + 0.01)) - deck(Math.max(0, u - 0.01)), 0.02 * len);
            for (let x = -(HW - PAR) + 0.3; x < HW - PAR - 0.1; x += 0.62) {
                const w = Math.min(0.6, HW - PAR - x + 0.3);
                const p = V(f, x + (r() - 0.5) * 0.06, deck(u) - 0.02);
                flags.add(p, facing(f.t, { x: -slope + (r() - 0.5) * 0.04, y: (r() - 0.5) * 0.08, z: (r() - 0.5) * 0.04 }), new THREE.Vector3(w * 0.94, 0.1, 0.5), pick(r, FLAG));
            }
        }
        const ink = inkMaterial(T.ink);
        stones.build(group, { ink: ink, grow: 0.025, shadow: false });   // (the body behind them casts the shadow)
        flags.build(group, { ink: null, shadow: false });
        group.userData.bridge = { len: len, rise: RISE, arch: hasArch ? archH : 0 };
    }

    // ---- the builder's entry ----
    root.buildFenceMesh = function (pathType, splinePoints, opts) {
        // roads and paths are drawn with the same tool and kept the same way (arcade-roads.js)
        if (root.Roads && root.Roads.isRoad(pathType)) return root.Roads.buildMesh(pathType, splinePoints, opts && opts.width);
        const curve = new THREE.CatmullRomCurve3(splinePoints);
        const len = curve.getLength();
        // the collision's points, as before (arcade.html's spline collision): a fence every 3 m, a wall every 2 m, the rest every 5 m
        const spacing = (pathType === 'WOOD_FENCE' || pathType === 'WHITE_FENCE') ? 3.0 : (pathType === 'STONE_WALL' ? 2.0 : 5.0);
        const count = Math.max(2, Math.floor(len / spacing));
        const pts = curve.getSpacedPoints(count);
        const r = rng(seedOf(pathType, splinePoints));
        const group = new THREE.Group();
        group.userData.paintedFence = pathType;
        if (pathType === 'STONE_WALL') stoneWall(group, curve, r);
        else if (pathType === 'WOOD_FENCE') woodFence(group, curve, r);
        else if (pathType === 'WHITE_FENCE') woodFence(group, curve, r, true);
        else if (pathType === 'STONE_BRIDGE') { stoneBridge(group, curve, r); group.userData.collisionPts = []; return group; }
        else if (pathType === 'OB_STAKES') {
            pts.forEach(function (p) { p.y = groundAt(p.x, p.z); });   // the stakes stand on the points the collision uses
            obStakes(group, pts, r);
        } else if (pathType === 'HEDGE') hedge(group, curve, r);
        group.userData.collisionPts = pts.map(function (p) { return { x: p.x, y: p.y, z: p.z }; });
        return group;
    };

    // the outline switch (Konturer) shows and hides the walls' and fences' outlines too
    function showInk(on) {
        const scene = root._arcadeScene || root.scene;
        if (!scene || !scene.traverse) return;
        scene.traverse(function (o) { if (o.userData && o.userData.fenceInk) o.visible = !!on; });
    }
    function hookInk() {
        if (typeof root.setInk !== 'function' || root.setInk._fences) return false;
        const orig = root.setInk;
        root.setInk = function (on) { const out = orig.apply(this, arguments); showInk(on); return out; };
        root.setInk._fences = true;
        return true;
    }
    if (!hookInk()) {
        // arcade.html defines setInk in its main script: hook it once it is there
        let tries = 0;
        const t = setInterval(function () { if (hookInk() || ++tries > 120) clearInterval(t); }, 500);
    }

    root.PaintedFences = { stoneTones: stoneTones, seedOf: seedOf, rng: rng, showInk: showInk, crownTint: crownTint };
})(typeof window !== 'undefined' ? window : globalThis);
