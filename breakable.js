// ================================================================
//  THINGS THAT FALL TO PIECES (window.Breakable) — a toy from tools/breakables/ (breakables/toon-*.glb), hit by a ball.
//
//  The model holds the whole thing in one mesh, and its pieces lying where they belong in it (tools/breakables/kit.py has the details). Until it
//  is hit only the whole one is drawn. hit(point, velocity) breaks the part that was hit into its pieces, thrown from the point along the
//  ball's way, harder the faster the ball. The rest is a wreck that falls, rolling towards the wing it lost, and goes to pieces where it
//  meets the ground. A hit in the body breaks everything at once. The pieces bounce, tip over on to a side and come to rest.
//
//  Breakable.parse(arrayBuffer, done(model))        needs THREE.GLTFLoader; the model is shared by all its copies
//  Breakable.scaled(model, s)                       a larger or smaller one
//  const b = new Breakable.Copy(model, { groundY(x, z), random })
//  scene.add(b.group); b.place(position, quaternion, velocity); b.hit(point, velocity, part) -> { part, all };
//  b.meet(points, far) -> where a ball's path comes nearest to it; b.update(seconds); b.reset()
//  b.state: 'whole', 'falling' (a wreck is in the air), 'broken'; b.resting: every piece lies still
//  new Breakable.Fx(group): smoke and chips of wood round it
//  Lengths in metres, speeds in metres a second. Tested in tests/test_breakable.js.
// ================================================================
(function (root) {
    'use strict';
    const G = 9.81, STEP = 1 / 120, MOST = 8;   // the pieces move in even steps, at most so many a picture (a slow computer runs slower instead)
    const BOUNCE = 0.28, GRIP = 0.55, REST_V = 0.35, REST_W = 0.9, REST_T = 0.35;
    // what goes with a part that breaks: the propeller sits on the plane's cowl and the airship's basket, a helicopter's rotor on its mast and the
    // rest of its tail on the boom; and nothing holds together without the body
    const WITH = { cowl: ['prop'], gondola: ['prop'], mast: ['rotor'], boom: ['fin', 'tailL', 'tailR', 'tailrotor'], body: 'all' };
    const SPINS = ['boom', 'tailrotor'];   // a wreck that has lost one of these spins round (a helicopter)

    function T() { return root.THREE; }

    // the file's nodes as { whole, spins: [{ part, geo, at, axis, speed }], pieces: [{ geo, at, part, mass, r, pts }], mat }
    function read(gltf) {
        const THREE = T(), m = { whole: null, spins: [], pieces: [], mat: new THREE.MeshLambertMaterial({ vertexColors: true }) };
        gltf.scene.updateMatrixWorld(true);
        gltf.scene.traverse(function (o) {
            if (!o.isMesh) return;
            const geo = o.geometry;
            written(geo);
            if (o.name === 'whole') m.whole = geo;
            else if (o.name.indexOf('spin_') === 0) m.spins.push({ part: o.name.slice(5), geo: geo, at: o.position.clone(), axis: o.userData.axis, speed: o.userData.speed });
            else if (o.name.indexOf('piece_') === 0) {
                geo.computeBoundingSphere();
                m.pieces.push({ geo: geo, at: o.position.clone(), part: o.userData.part, mass: Math.max(0.004, o.userData.mass || 0), r: geo.boundingSphere.radius, pts: corners(geo) });
            }
        });
        if (!m.whole || !m.pieces.length) throw new Error('not a breakable model: no whole or no pieces');
        return m;
    }
    // the game draws colours as they are written (no colour-space conversion): the file's linear colours back to that, once
    function written(geo) {
        const c = geo.attributes.color;
        if (!c || geo.userData.written) return;
        const n = c.count, out = new Float32Array(n * 3), f = function (v) { return v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055; };
        const get = function (k, i) { let v = c.array[i * c.itemSize + k]; if (c.normalized) v /= c.array instanceof Uint8Array ? 255 : 65535; return v; };
        for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) out[i * 3 + k] = f(get(k, i));
        geo.setAttribute('color', new (T().BufferAttribute)(out, 3));
        geo.userData.written = true;
    }
    // a piece's corners, each once (what can touch the ground)
    function corners(geo) {
        const p = geo.attributes.position, seen = {}, out = [];
        for (let i = 0; i < p.count; i++) {
            const k = [p.getX(i), p.getY(i), p.getZ(i)].map(function (v) { return Math.round(v * 1000); }).join();
            if (!seen[k]) { seen[k] = 1; out.push(new (T().Vector3)(p.getX(i), p.getY(i), p.getZ(i))); }
        }
        return out;
    }
    function parse(buffer, done, failed) {
        new (T().GLTFLoader)().parse(buffer, '', function (g) { let m; try { m = read(g); } catch (e) { if (failed) failed(e); return; } done(m); }, failed);
    }

    // the same model s times as large (its own geometry; the masses stay, so it breaks as readily)
    function scaled(m, s) {
        const big = function (g) { const c = g.clone().scale(s, s, s); c.computeBoundingSphere(); return c; };
        return { whole: big(m.whole), mat: m.mat, scale: s, spins: m.spins.map(function (p) { return { part: p.part, geo: big(p.geo), at: p.at.clone().multiplyScalar(s), axis: p.axis, speed: p.speed }; }), pieces: m.pieces.map(function (p) {
            return { geo: big(p.geo), at: p.at.clone().multiplyScalar(s), part: p.part, mass: p.mass, r: p.r * s, pts: p.pts.map(function (q) { return q.clone().multiplyScalar(s); }) };
        }) };
    }

    function Copy(model, o) {
        const THREE = T(), me = this;
        o = o || {};
        this.model = model;
        this.groundY = o.groundY || function () { return 0; };
        this.random = o.random || Math.random;
        this.group = new THREE.Group();
        // the thing itself, whole or a wreck
        this.body = new THREE.Group();
        this.group.add(this.body);
        this.whole = new THREE.Mesh(model.whole, model.mat);
        this.body.add(this.whole);
        this.spins = model.spins.map(function (p) {   // what turns: a propeller, rotors
            const mesh = new THREE.Mesh(p.geo, model.mat);
            mesh.position.copy(p.at); me.body.add(mesh);
            return { def: p, mesh: mesh };
        });
        this.pieces = model.pieces.map(function (p) {
            const mesh = new THREE.Mesh(p.geo, model.mat);
            mesh.visible = false;
            me.body.add(mesh);
            return { def: p, mesh: mesh, loose: false, still: false, t: 0, v: new THREE.Vector3(), w: new THREE.Vector3() };
        });
        this.v = new THREE.Vector3();
        this.w = new THREE.Vector3();
        this.reset();
    }
    Copy.prototype.reset = function () {
        const me = this;
        this.state = 'whole'; this.resting = false; this.left = 0; this.lost = {};
        this.v.set(0, 0, 0); this.w.set(0, 0, 0);
        this.body.position.set(0, 0, 0); this.body.quaternion.set(0, 0, 0, 1);
        this.whole.visible = true;
        this.spins.forEach(function (s) { s.mesh.visible = true; s.mesh.rotation.set(0, 0, 0); });
        this.pieces.forEach(function (p) {
            p.loose = p.still = false; p.t = 0;
            p.v.set(0, 0, 0); p.w.set(0, 0, 0);
            me.body.add(p.mesh);
            p.mesh.position.copy(p.def.at); p.mesh.quaternion.set(0, 0, 0, 1); p.mesh.visible = false;
        });
    };
    Copy.prototype.place = function (pos, quat, vel) {
        this.body.position.copy(pos);
        if (quat) this.body.quaternion.copy(quat);
        if (vel) this.v.copy(vel);
    };
    // the piece nearest a point (in the scene), by its corners: { piece, d }
    Copy.prototype.nearest = function (point) {
        const p = this.body.worldToLocal(point.clone()), q = new (T().Vector3)();
        let best = null, d = Infinity;
        this.pieces.forEach(function (x) {
            if (x.loose) return;
            x.def.pts.concat([ZERO]).forEach(function (c) { const e = q.copy(c).add(x.def.at).distanceTo(p); if (e < d) { d = e; best = x; } });
        });
        return best ? { piece: best, d: d } : null;
    };
    const ZERO = { x: 0, y: 0, z: 0 };

    // Where a ball that flies along these points (in the scene) comes nearest to it: { i, d, piece, at }: the number of the point, how far from
    // the piece's surface (roughly: its corners, and a ball inside it), and the piece's point nearest it. null when it never comes within far.
    // boxes: for a car, which is made of flat sides (a ball at the middle of one is not near any corner) and stands on the ground: each piece as
    // the box round it, down to the ground, so that a ball does not roll in under it
    Copy.prototype.meet = function (points, far, boxes) {
        this.body.updateMatrixWorld(true);
        const V3 = T().Vector3, p = new V3(), e = new V3(), at = new V3(), to = new V3();
        let best = null, d = far;
        const reach = this.pieces.reduce(function (m, x) { return Math.max(m, x.def.at.length() + x.def.r); }, 0);
        for (let i = 0; i < points.length; i++) {
            this.body.worldToLocal(p.copy(points[i]));
            if (p.length() > reach + d) continue;
            for (const x of this.pieces) {
                if (x.loose) continue;
                const c = p.distanceTo(x.def.at);
                if (c - x.def.r > d) continue;
                if (boxes) {
                    let b = x.def.box;
                    if (!b) { b = x.def.box = new (T().Box3)().setFromPoints(x.def.pts).translate(x.def.at); b.min.y = Math.min(b.min.y, 0); }
                    const k = b.clampPoint(p, e).distanceTo(p);
                    if (k < d) { d = k; at.copy(e); best = { i: i, d: k, piece: x }; }
                    continue;
                }
                let m = Math.max(0, c - x.def.r * 0.5);
                to.copy(p).sub(x.def.at).multiplyScalar(c > 1e-6 ? Math.min(1, x.def.r * 0.5 / c) : 0).add(x.def.at);
                for (const q of x.def.pts) { const k = e.copy(q).add(x.def.at).distanceTo(p); if (k < m) { m = k; to.copy(e); } }
                if (m < d) { d = m; at.copy(to); best = { i: i, d: m, piece: x }; }
            }
        }
        if (best) best.at = this.body.localToWorld(at.clone());
        return best;
    };

    // The ball meets it at point with the velocity vel (both in the scene). what: the part that meet() said it hits, so that what breaks is what
    // was judged; true: everything breaks, whatever part was hit (a car); left out: the part nearest the point. Returns what broke, or null when
    // there is nothing left to break
    Copy.prototype.hit = function (point, vel, what) {
        if (this.state === 'broken') return null;
        this.body.updateMatrixWorld(true);
        const n = this.nearest(point);
        if (!n) return null;
        const part = this.pieces.some(function (p) { return !p.loose && p.def.part === what; }) ? what : n.piece.def.part, more = WITH[part], all = what === true || more === 'all', off = {};
        off[part] = true;
        if (more && !all) more.forEach(function (k) { off[k] = true; });
        this.crack();
        const took = this.pieces.filter(function (p) { return !p.loose && (all || off[p.def.part]); });
        this.burst(took, point, vel);
        this.pieces.forEach(function (p) { if (!p.loose) p.still = false; });
        if (this.left > 0) {
            // the wreck: pushed along a little, and it rolls towards the side it lost and drops its nose
            const m = this.pieces.reduce(function (a, p) { return a + (p.loose ? 0 : p.def.mass); }, 0);
            this.v.addScaledVector(vel, 0.02 / Math.max(0.4, Math.sqrt(m)));
            const c = new (T().Vector3)();
            took.forEach(function (p) { c.addScaledVector(p.def.at, 1 / took.length); });
            this.w.set(c.z * 0.75 + (this.random() - 0.5) * 0.6, (this.random() - 0.5) * 0.8, -0.35 - this.random() * 0.4);
            if (SPINS.some(function (k) { return off[k]; })) this.w.y = 7;
            this.w.applyQuaternion(this.body.quaternion);
            this.state = 'falling';
        } else this.state = 'broken';
        return { part: part, all: all, pieces: took.length };
    };
    // from the whole mesh to the pieces, in the same place
    Copy.prototype.crack = function () {
        if (!this.whole.visible) return;
        this.whole.visible = false;
        const spun = {};
        this.spins.forEach(function (s) { s.mesh.visible = false; spun[s.def.part] = s; });
        this.left = this.pieces.length;
        this.pieces.forEach(function (p) {
            p.mesh.visible = true;
            const s = spun[p.def.part];   // as far round as it had turned
            if (s) { p.mesh.position.copy(p.def.at).sub(s.def.at).applyQuaternion(s.mesh.quaternion).add(s.def.at); p.mesh.quaternion.copy(s.mesh.quaternion); }
        });
    };
    // pieces let go, thrown from a point: along vel, and outwards; the nearest and the lightest the most
    Copy.prototype.burst = function (list, point, vel) {
        const size = this.model.scale || 1, big = Math.sqrt(size);   // thrown as far, for its size, however large it is
        const THREE = T(), me = this, speed = vel.length(), rnd = function () { return me.random() * 2 - 1; }, out = new THREE.Vector3(), arm = new THREE.Vector3();
        this.body.updateMatrixWorld(true);
        list.forEach(function (p) {
            me.group.attach(p.mesh);
            p.loose = true; me.left--;
            out.copy(p.mesh.position).sub(point);
            const d = out.length();
            if (d > 1e-3) out.divideScalar(d); else out.set(rnd(), 1, rnd()).normalize();
            const k = big / (1 + d * 0.55 / size) / (0.75 + Math.sqrt(p.def.mass) * 0.5);
            // its share of the wreck's own movement where it sat, and the blow
            arm.copy(p.mesh.position).sub(me.body.position);
            p.v.copy(me.w).cross(arm).add(me.v);
            p.v.addScaledVector(vel, 0.10 * k).addScaledVector(out, (1.2 + speed * 0.085) * k);
            p.v.x += rnd() * 0.8; p.v.y += 0.6 + me.random() * 1.6 * k; p.v.z += rnd() * 0.8;
            p.w.set(rnd(), rnd(), rnd()).multiplyScalar(2 + speed * 0.09 * k).add(me.w);
            if (p.def.part === 'wheel') {   // a car's wheels roll away, each its own way: upright, turning as fast as they go
                const way = (me.random() < 0.5 ? -1 : 1) * (4 + me.random() * 5) * big;
                arm.set(1, 0, rnd() * 0.35).normalize();
                p.mesh.quaternion.multiply(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), arm));
                arm.applyQuaternion(me.body.quaternion);
                p.v.copy(arm).multiplyScalar(way); p.v.y = 0.5 + me.random() * 1.5;
                p.w.set(arm.z, 0, -arm.x).multiplyScalar(way / p.def.r);
            }
        });
    };

    Copy.prototype.update = function (dt) {
        if (this.state === 'whole') { this.spins.forEach(function (s) { const a = s.def.axis; s.mesh.rotation[a] = (s.mesh.rotation[a] + dt * s.def.speed) % (Math.PI * 2); }); return; }
        this.over = Math.min((this.over || 0) + dt, STEP * MOST);
        while (this.over >= STEP) { this.over -= STEP; this.step(STEP); }
    };
    Copy.prototype.step = function (dt) {
        const THREE = T(), me = this;
        if (this.state === 'falling') {
            this.v.y -= G * dt;
            this.body.position.addScaledVector(this.v, dt);
            turn(this.body.quaternion, this.w, dt);
            // the first corner of the wreck on the ground: the rest goes to pieces from there
            this.body.updateMatrixWorld(true);
            const c = new THREE.Vector3(), at = new THREE.Vector3();
            let deep = 0;
            this.pieces.forEach(function (p) {
                if (p.loose) return;
                p.def.pts.forEach(function (q) { c.copy(q).applyMatrix4(p.mesh.matrixWorld); const e = me.groundY(c.x, c.z) - c.y; if (e > deep) { deep = e; at.copy(c); } });
            });
            if (deep > 0) {
                const blow = this.v.clone(), rest = this.pieces.filter(function (p) { return !p.loose; });
                this.body.position.y += deep;
                blow.y = Math.abs(blow.y) * 0.8;            // thrown up again
                this.v.multiplyScalar(0.35); this.v.y = 0;   // the ground took the most of it
                this.w.multiplyScalar(0.4);
                this.burst(rest, at, blow.multiplyScalar(2.2));
                this.state = 'broken';
                this.crashed = at;
            }
        }
        let moving = 0;
        this.pieces.forEach(function (p) { if (p.loose && !p.still) { fall(p, dt, me.groundY); if (!p.still) moving++; } });
        this.resting = this.state === 'broken' && moving === 0;
    };
    let _q = null, _c = null, _r = null, _u = null;
    function turn(quat, w, dt) {
        const a = w.length() * dt;
        if (a < 1e-7) return;
        _q = _q || new (T().Quaternion)(); _u = _u || new (T().Vector3)();
        quat.premultiply(_q.setFromAxisAngle(_u.copy(w).normalize(), a)).normalize();
    }
    // One piece, one step: it falls and turns; its lowest corner against the ground takes a blow (a ball's inertia of its size stands in for
    // its own), which makes it bounce, slide and tip over; when it has been slow for a while it stays
    function fall(p, dt, groundY) {
        const THREE = T(), m = p.mesh;
        _c = _c || new THREE.Vector3(); _r = _r || new THREE.Vector3();
        p.v.y -= G * dt;
        p.v.multiplyScalar(1 - 0.10 * dt); p.w.multiplyScalar(1 - 0.35 * dt);
        m.position.addScaledVector(p.v, dt);
        turn(m.quaternion, p.w, dt);
        const floor = groundY(m.position.x, m.position.z);
        if (m.position.y - p.def.r > floor) { p.t = 0; return; }
        let low = Infinity;
        p.def.pts.forEach(function (q) { _c.copy(q).applyQuaternion(m.quaternion); if (_c.y < low) { low = _c.y; _r.copy(_c); } });
        const deep = floor - (m.position.y + low);
        if (deep >= 0) {
            m.position.y += deep;
            const I = 0.35 * p.def.r * p.def.r, vx = p.v.x + p.w.y * _r.z - p.w.z * _r.y, vy = p.v.y + p.w.z * _r.x - p.w.x * _r.z, vz = p.v.z + p.w.x * _r.y - p.w.y * _r.x;
            if (vy < 0) {
                const j = -(1 + (vy < -1 ? BOUNCE : 0)) * vy / (1 + (_r.x * _r.x + _r.z * _r.z) / I), slide = Math.hypot(vx, vz);
                const f = slide > 1e-6 ? -Math.min(GRIP * j, slide / (1 + _r.lengthSq() / I)) / slide : 0, jx = vx * f, jz = vz * f;
                p.v.x += jx; p.v.y += j; p.v.z += jz;
                p.w.x += (_r.y * jz - _r.z * j) / I; p.w.y += (_r.z * jx - _r.x * jz) / I; p.w.z += (_r.x * j - _r.y * jx) / I;
                p.w.multiplyScalar(0.97);
            }
            if (p.v.length() < REST_V && p.w.length() < Math.max(REST_W, REST_V / p.def.r)) p.t += dt; else p.t = Math.max(0, p.t - dt);
        }
        if (p.t > REST_T) { p.still = true; p.v.set(0, 0, 0); p.w.set(0, 0, 0); }
    }

    // Smoke and chips of wood round it, in a group: puff(point, metres, ms, colour, velocity), chips(point, velocity, n, size, colours), update(seconds)
    function Fx(group) {
        const THREE = T(), N = 90, geo = new THREE.IcosahedronGeometry(1, 1);
        this.puffs = [];
        for (let i = 0; i < 40; i++) {
            const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ transparent: true, depthWrite: false }));
            m.visible = false; group.add(m);
            this.puffs.push({ m: m, t: 1, ms: 1, r: 1, v: new THREE.Vector3() });
        }
        this.mesh = new THREE.InstancedMesh(new THREE.TetrahedronGeometry(0.13), new THREE.MeshLambertMaterial({ color: 0xffffff }), N);
        this.mesh.frustumCulled = false; this.mesh.visible = false; group.add(this.mesh);
        this.bits = [];
        for (let i = 0; i < N; i++) {
            this.bits.push({ p: new THREE.Vector3(), v: new THREE.Vector3(), a: 0, b: 0, s: 1, t: 9 });
            this.mesh.setColorAt(i, new THREE.Color(['#e2b577', '#d8392b', '#f6ead0'][i % 3]));
        }
        this.np = this.nb = 0;
        this.o = new THREE.Object3D();
    }
    Fx.prototype.puff = function (at, r, ms, color, v) {
        const q = this.puffs[this.np++ % this.puffs.length];
        q.t = 0; q.ms = ms; q.r = r;
        if (v) q.v.copy(v); else q.v.set(0, 0.8, 0);
        q.m.position.copy(at); q.m.material.color.set(color); q.m.visible = true;
    };
    Fx.prototype.chips = function (at, v, n, size, colors) {   // colors: THREE.Colors, in turn
        const speed = v.length(), R = Math.random;
        for (let i = 0; i < n; i++) {
            const j = this.nb++ % this.bits.length, c = this.bits[j];
            if (colors) { this.mesh.setColorAt(j, colors[i % colors.length]); this.mesh.instanceColor.needsUpdate = true; }
            c.p.copy(at); c.v.set(R() - 0.5, R() - 0.2, R() - 0.5).multiplyScalar(5 + speed * 0.13).addScaledVector(v, 0.09);
            c.a = R() * 6; c.b = R() * 6; c.s = size || 1; c.t = 0;
        }
        this.mesh.visible = true;
    };
    Fx.prototype.update = function (dt, groundY) {
        const me = this, o = this.o;
        this.puffs.forEach(function (q) {
            if (!q.m.visible) return;
            q.t += dt * 1000 / q.ms;
            if (q.t >= 1) { q.m.visible = false; return; }
            q.m.position.addScaledVector(q.v, dt);
            const s = q.r * (0.4 + 1.1 * Math.sqrt(q.t));
            q.m.scale.set(s, s, s); q.m.material.opacity = 0.85 * (1 - q.t);
        });
        if (!this.mesh.visible) return;
        let any = false;
        this.bits.forEach(function (c, i) {
            c.t += dt;
            const left = Math.min(1, Math.max(0, 5 - c.t));   // they shrink away after a few seconds
            if (left > 0) {
                any = true;
                const g = groundY(c.p.x, c.p.z) + 0.05;
                if (c.p.y > g || c.v.y > 0) { c.v.y -= G * dt; c.p.addScaledVector(c.v, dt); c.a += dt * 7; } else c.p.y = g;
            }
            o.position.copy(c.p); o.rotation.set(c.a, c.b, 0); o.scale.setScalar(Math.max(1e-4, c.s * left)); o.updateMatrix();
            me.mesh.setMatrixAt(i, o.matrix);
        });
        this.mesh.instanceMatrix.needsUpdate = true;
        this.mesh.visible = any;
    };

    const api = { Fx: Fx, parse: parse, read: read, scaled: scaled, Copy: Copy, WITH: WITH };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    root.Breakable = api;
})(typeof window !== 'undefined' ? window : globalThis);
