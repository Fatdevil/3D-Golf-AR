// ================================================================
//  THINGS THAT FALL TO PIECES (window.Breakable) — a model from tools/breakables/ (breakables/toon-plane.glb), hit by a ball.
//
//  The model holds the whole thing in one mesh, and its pieces lying where they belong in it (the script's header has the details). Until it
//  is hit only the whole one is drawn. hit(point, velocity) breaks the part that was hit into its pieces, thrown from the point along the
//  ball's way, harder the faster the ball. The rest is a wreck that falls, rolling towards the wing it lost, and goes to pieces where it
//  meets the ground. A hit in the body breaks everything at once. The pieces bounce, tip over on to a side and come to rest.
//
//  Breakable.parse(arrayBuffer, done(model))        needs THREE.GLTFLoader; the model is shared by all its copies
//  const b = new Breakable.Copy(model, { groundY(x, z), random })
//  scene.add(b.group); b.place(position, quaternion, velocity); b.hit(point, velocity) -> { part, all }; b.update(seconds); b.reset()
//  b.state: 'whole', 'falling' (a wreck is in the air), 'broken'; b.resting: every piece lies still
//  Lengths in metres, speeds in metres a second. Tested in tests/test_breakable.js.
// ================================================================
(function (root) {
    'use strict';
    const G = 9.81, STEP = 1 / 120, MOST = 8;   // the pieces move in even steps, at most so many a picture (a slow computer runs slower instead)
    const BOUNCE = 0.28, GRIP = 0.55, REST_V = 0.35, REST_W = 0.9, REST_T = 0.35;
    // what goes with a part that breaks: the propeller sits on the cowl, and nothing holds together without the body
    const WITH = { cowl: ['prop'], body: 'all' };

    function T() { return root.THREE; }

    // the file's nodes as { whole, prop, pieces: [{ geo, at, part, mass, r, pts }], mat }
    function read(gltf) {
        const THREE = T(), m = { whole: null, prop: null, propAt: new THREE.Vector3(), pieces: [], mat: new THREE.MeshLambertMaterial({ vertexColors: true }) };
        gltf.scene.updateMatrixWorld(true);
        gltf.scene.traverse(function (o) {
            if (!o.isMesh) return;
            const geo = o.geometry;
            written(geo);
            if (o.name === 'whole') m.whole = geo;
            else if (o.name === 'prop') { m.prop = geo; m.propAt.copy(o.position); }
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
        if (model.prop) { this.prop = new THREE.Mesh(model.prop, model.mat); this.prop.position.copy(model.propAt); this.body.add(this.prop); }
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
        if (this.prop) { this.prop.visible = true; this.prop.rotation.set(0, 0, 0); }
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

    // The ball meets it at point with the velocity vel (both in the scene). Returns what broke, or null when there is nothing left to break
    Copy.prototype.hit = function (point, vel) {
        if (this.state === 'broken') return null;
        this.body.updateMatrixWorld(true);
        const n = this.nearest(point);
        if (!n) return null;
        const part = n.piece.def.part, more = WITH[part], all = more === 'all', off = {};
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
            this.w.set(c.z * 0.75 + (this.random() - 0.5) * 0.6, (this.random() - 0.5) * 0.8, -0.35 - this.random() * 0.4).applyQuaternion(this.body.quaternion);
            this.state = 'falling';
        } else this.state = 'broken';
        return { part: part, all: all, pieces: took.length };
    };
    // from the whole mesh to the pieces, in the same place
    Copy.prototype.crack = function () {
        if (!this.whole.visible) return;
        this.whole.visible = false;
        const turn = this.prop ? this.prop.rotation.x : 0, THREE = T(), q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), turn), hub = this.model.propAt;
        if (this.prop) this.prop.visible = false;
        this.left = this.pieces.length;
        this.pieces.forEach(function (p) {
            p.mesh.visible = true;
            if (p.def.part === 'prop') { p.mesh.position.copy(p.def.at).sub(hub).applyQuaternion(q).add(hub); p.mesh.quaternion.copy(q); }   // as far round as it had turned
        });
    };
    // pieces let go, thrown from a point: along vel, and outwards; the nearest and the lightest the most
    Copy.prototype.burst = function (list, point, vel) {
        const THREE = T(), me = this, speed = vel.length(), rnd = function () { return me.random() * 2 - 1; }, out = new THREE.Vector3(), arm = new THREE.Vector3();
        this.body.updateMatrixWorld(true);
        list.forEach(function (p) {
            me.group.attach(p.mesh);
            p.loose = true; me.left--;
            out.copy(p.mesh.position).sub(point);
            const d = out.length();
            if (d > 1e-3) out.divideScalar(d); else out.set(rnd(), 1, rnd()).normalize();
            const k = 1 / (1 + d * 0.55) / (0.75 + Math.sqrt(p.def.mass) * 0.5);
            // its share of the wreck's own movement where it sat, and the blow
            arm.copy(p.mesh.position).sub(me.body.position);
            p.v.copy(me.w).cross(arm).add(me.v);
            p.v.addScaledVector(vel, 0.10 * k).addScaledVector(out, (1.2 + speed * 0.085) * k);
            p.v.x += rnd() * 0.8; p.v.y += 0.6 + me.random() * 1.6 * k; p.v.z += rnd() * 0.8;
            p.w.set(rnd(), rnd(), rnd()).multiplyScalar(2 + speed * 0.09 * k).add(me.w);
        });
    };

    Copy.prototype.update = function (dt) {
        if (this.state === 'whole') { if (this.prop) this.prop.rotation.x = (this.prop.rotation.x + dt * 34) % (Math.PI * 2); return; }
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
            if (p.v.length() < REST_V && p.w.length() < REST_W) p.t += dt; else p.t = Math.max(0, p.t - dt);
        }
        if (p.t > REST_T) { p.still = true; p.v.set(0, 0, 0); p.w.set(0, 0, 0); }
    }

    const api = { parse: parse, read: read, Copy: Copy, WITH: WITH };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    root.Breakable = api;
})(typeof window !== 'undefined' ? window : globalThis);
