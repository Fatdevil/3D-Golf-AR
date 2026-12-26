/*
 * The fences, walls, hedges, stakes, bridges, roads and paths that are built (a hole's envObjects), changed afterwards. Markera (INSPECT)
 * and a click on one chooses it: its points can be dragged, a small dot between two of them makes a new one, the cross moves the whole
 * line, and the panel (#line-panel) changes its kind and a road's width or takes away a point or the line.
 *
 * A line is never changed in place: a changed copy with the same id takes its place in envObjects. The undo steps keep the lists of
 * objects (captureEditorState), so the line as it was, with its mesh, comes back from there.
 */
(function (root) {
    'use strict';
    const NEAR_PX = { mouse: 14, touch: 24 }, SIZE_PX = { point: 20, mid: 13, move: 30 }, LIFT = 1.5;   // LIFT: the cross hangs this many of its own sizes over the line
    const JOIN = 1.5;      // m: a point dropped this near its neighbour becomes one with it
    const LIVE_MS = 25;    // a line that takes longer than this to build is built when it is let go, not all the way
    const NAMES = { WOOD_FENCE: 'spline_wood_fence', STONE_WALL: 'spline_stone_wall', OB_STAKES: 'spline_ob_stakes', HEDGE: 'spline_hedge', WHITE_FENCE: 'spline_white_fence',
        STONE_BRIDGE: 'spline_stone_bridge', ROAD_ASPHALT: 'spline_road', ROAD_CART: 'spline_cart', ROAD_GRAVEL: 'spline_gravel', ROAD_FOOT: 'spline_foot' };

    // ---------------------------------------------------------------- the points, without a page
    const core = {
        /** Point i moved to (x, z); on top of a neighbour it goes away, unless only two are left (then null: not possible) */
        moved: function (pts, i, x, z) {
            const out = pts.map(function (p, k) { return k === i ? { x: x, z: z } : { x: p.x, z: p.z }; });
            const on = [i - 1, i + 1].some(function (k) { return out[k] && Math.hypot(out[k].x - x, out[k].z - z) < JOIN; });
            if (on) { if (out.length < 3) return null; out.splice(i, 1); }
            return out;
        },
        /** The whole line moved, as far as every point stays on the course */
        shifted: function (pts, dx, dz, half) {
            const lim = function (key, d) {
                let lo = Infinity, hi = -Infinity;
                pts.forEach(function (p) { lo = Math.min(lo, p[key]); hi = Math.max(hi, p[key]); });
                // (a road from the map can reach outside already: it is not moved further out)
                return Math.max(Math.min(0, -half - lo), Math.min(Math.max(0, half - hi), d));
            };
            const x = lim('x', dx), z = lim('z', dz);
            return pts.map(function (p) { return { x: p.x + x, z: p.z + z }; });
        },
        without: function (pts, i) { return pts.length > 2 && pts[i] ? pts.filter(function (p, k) { return k !== i; }) : null; }
    };
    if (typeof module !== 'undefined' && module.exports) { module.exports = { core: core }; return; }

    // ---------------------------------------------------------------- the chosen line
    let id = null, active = null, dots = [], curve = null, drag = null, buildMs = 0;
    function say(sv, en) { return root.builderSay ? root.builderSay(sv, en) : sv; }
    function half() { return (root.TERRAIN_SIZE || 600) / 2 - 1; }
    function isRoad(t) { return !!(root.Roads && root.Roads.isRoad(t)); }
    function ground(x, z) { return root.getTerrainHeight(x, z) || 0; }
    // { list, i, o } of the chosen line, or null (it is gone: erased, undone, another course)
    function find() {
        if (id === null) return null;
        const hs = root.courseHoles || [];
        for (let h = 0; h < hs.length; h++) {
            const list = (hs[h] && hs[h].envObjects) || [], i = list.findIndex(function (o) { return o && o.id === id; });
            if (i >= 0) return { list: list, i: i, o: list[i] };
        }
        return null;
    }
    // A changed copy in the line's place. temp: the one there now was made on the way (a drag) and is in no undo step
    function put(f, change, temp) {
        const o = Object.assign({}, f.o, change), t0 = performance.now();
        o.splineData = o.splineData.map(function (p) { return { x: p.x, y: ground(p.x, p.z), z: p.z }; });
        if (!o.width) delete o.width;
        o.mesh = root.buildFenceMesh(o.type, o.splineData.map(function (p) { return new THREE.Vector3(p.x, p.y, p.z); }), { width: o.width });
        o.collisionData = o.mesh.userData.collisionPts || [];
        scene.remove(f.o.mesh); scene.add(o.mesh);
        if (temp) f.o.mesh.traverse(function (n) { if (n.geometry) n.geometry.dispose(); });
        f.list[f.i] = o; f.o = o;
        buildMs = performance.now() - t0;
        return o;
    }
    function changed() { if (root.Roads) root.Roads.changed(); }

    // ---- its points on the ground, the same size on the screen however far away ----
    const MATS = {};
    function material(kind) {
        if (MATS[kind]) return MATS[kind];
        const c = document.createElement('canvas'), g = c.getContext('2d');
        c.width = c.height = 64;
        g.beginPath(); g.arc(32, 32, 26, 0, Math.PI * 2);
        g.fillStyle = kind === 'active' ? '#f59e0b' : (kind === 'mid' ? 'rgba(56,189,248,0.75)' : '#0284c7'); g.fill();
        g.lineWidth = 6; g.strokeStyle = '#fff'; g.stroke();
        if (kind === 'move') {
            g.lineWidth = 5; g.lineCap = 'round'; g.beginPath();
            [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d) {
                const x = 32 + d[0] * 16, y = 32 + d[1] * 16;
                g.moveTo(32, 32); g.lineTo(x, y);
                g.moveTo(x - d[0] * 5 + d[1] * 5, y - d[1] * 5 + d[0] * 5); g.lineTo(x, y); g.lineTo(x - d[0] * 5 - d[1] * 5, y - d[1] * 5 - d[0] * 5);
            });
            g.stroke();
        }
        MATS[kind] = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, depthWrite: false, transparent: true, sizeAttenuation: false });
        return MATS[kind];
    }
    function pathOf(pts) { return new THREE.CatmullRomCurve3(pts.map(function (p) { return new THREE.Vector3(p.x, 0, p.z); })); }   // the curve the line is built along
    function dot(kind, i, x, z) {
        const s = new THREE.Sprite(material(kind === 'point' && i === active ? 'active' : kind)), h = renderer.domElement.clientHeight || 800;
        s.scale.setScalar(SIZE_PX[kind] / h * 2 * Math.tan(camera.fov * Math.PI / 360));
        s.position.set(x, ground(x, z) + 0.3, z);
        if (kind === 'move') s.center.set(0.5, 0.5 - LIFT);
        s.renderOrder = 1001; s.raycast = function () {}; s.userData.line = { kind: kind, i: i };
        scene.add(s); dots.push(s);
    }
    function clearMarks() {
        dots.forEach(function (s) { scene.remove(s); }); dots = [];
        if (curve) { scene.remove(curve); curve.geometry.dispose(); curve.material.dispose(); curve = null; }
    }
    function marks(pts) {
        clearMarks();
        if (!pts) return;
        const c = pathOf(pts), n = pts.length, line = c.getPoints(Math.min(1500, Math.max(20, n * 12)));
        line.forEach(function (p) { p.y = ground(p.x, p.z) + 0.25; });
        curve = new THREE.Line(new THREE.BufferGeometry().setFromPoints(line), new THREE.LineBasicMaterial({ color: 0x38bdf8, depthTest: false, transparent: true }));
        curve.renderOrder = 997; curve.raycast = function () {}; scene.add(curve);
        for (let i = 0; i + 1 < n; i++) { const p = c.getPoint((i + 0.5) / (n - 1)); dot('mid', i, p.x, p.z); }
        pts.forEach(function (p, i) { dot('point', i, p.x, p.z); });
        const m = c.getPoint(0.5); dot('move', 0, m.x, m.z);
    }
    // the dot under the pointer, on the screen: a point before a dot between two, the cross last
    function dotAt(e) {
        const r = renderer.domElement.getBoundingClientRect(), touch = e.pointerType === 'touch', order = { point: 0, mid: 6, move: 3 };
        let best = null, bd = Infinity;
        dots.forEach(function (s) {
            const v = s.position.clone().project(camera), k = s.userData.line;
            if (v.z > 1) return;
            const y = (1 - v.y) / 2 * r.height + r.top - (k.kind === 'move' ? LIFT * SIZE_PX.move : 0);
            const d = Math.hypot((v.x + 1) / 2 * r.width + r.left - e.clientX, y - e.clientY);
            if (d <= (touch ? NEAR_PX.touch : NEAR_PX.mouse) && d + order[k.kind] < bd) { bd = d + order[k.kind]; best = k; }
        });
        return best;
    }

    function select(o) {
        cancel();
        id = o ? (o.id || (o.id = Math.random().toString(36).slice(2, 11))) : null; active = null;
        if (o) {
            root.deselectProp();
            if (root.BuilderHouses) root.BuilderHouses.select(null);
        }
        refresh();
        if (o && root.syncBuilderDock) root.syncBuilderDock({ collapsed: false });
    }
    /** The line as it is now, drawn anew: after a change, an undo step or another ground */
    function refresh() {
        const f = find();
        if (!f) { id = null; active = null; }
        else if (active !== null && active >= f.o.splineData.length) active = null;
        marks(f && appMode === 'BUILD' ? f.o.splineData : null);
        sync();
    }

    // ---------------------------------------------------------------- the pointer
    function groundAt(e) {
        const r = renderer.domElement.getBoundingClientRect(), rc = new THREE.Raycaster();
        rc.setFromCamera({ x: (e.clientX - r.left) / r.width * 2 - 1, y: 1 - (e.clientY - r.top) / r.height * 2 }, camera);
        const g = rc.intersectObject(plane)[0];
        return g ? g.point : null;
    }
    /** The view's pointerdown with Markera in hand (arcade.html). True when it was a line's own */
    function down(rc, e) {
        if (drag) { cancel(); return true; }   // a second finger: the camera's
        const f = find(), d = f ? dotAt(e) : null;
        if (d) {
            const at = groundAt(e), pts = f.o.splineData.map(function (p) { return { x: p.x, z: p.z }; });
            if (d.kind === 'point') { active = d.i; marks(pts); sync(); }
            drag = { id: e.pointerId, x: e.clientX, y: e.clientY, kind: d.kind, i: d.i, at: at, pts: pts, now: null, from: f.o, moved: false };
            controls.enabled = false;
            return true;
        }
        // the very thing the eraser would take: the nearest under the pointer, or just beside it
        const t = root.BuilderEraser.pick(rc, e.pointerType === 'touch');
        if (t && t.kind === 'line') { select(t.object); return true; }
        if (id !== null) select(null);
        return false;
    }
    let waiting = false, last = null;
    function step() {
        waiting = false;
        if (!drag || !last) return;
        const at = groundAt(last), f = find();
        if (!at || !f) return;
        if (!drag.moved) { drag.moved = true; drag.kept = root.captureEditorState(); }
        const h = half(), x = Math.max(-h, Math.min(h, at.x)), z = Math.max(-h, Math.min(h, at.z));
        let pts;
        if (drag.kind === 'move') pts = drag.at ? core.shifted(drag.pts, at.x - drag.at.x, at.z - drag.at.z, h) : null;
        else if (drag.kind === 'mid') { pts = drag.pts.slice(); pts.splice(drag.i + 1, 0, { x: x, z: z }); active = drag.i + 1; }
        else pts = drag.pts.map(function (p, i) { return i === drag.i ? { x: x, z: z } : p; });
        if (!pts) return;
        drag.now = pts;
        if (buildMs < LIVE_MS) put(f, { splineData: pts }, f.o !== drag.from);
        marks(pts);
    }
    function move(e) {
        if (!drag || e.pointerId !== drag.id) return;
        if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5) return;
        last = { clientX: e.clientX, clientY: e.clientY };
        if (!waiting) { waiting = true; root.requestAnimationFrame(step); }
    }
    function back(d) {   // the line as it was before the drag
        const f = find();
        if (!f || f.o === d.from) return;
        scene.remove(f.o.mesh); f.o.mesh.traverse(function (n) { if (n.geometry) n.geometry.dispose(); });
        f.list[f.i] = d.from; scene.add(d.from.mesh);
    }
    function up(e) {
        if (!drag || e.pointerId !== drag.id) return;
        if (waiting) step();   // the last move has not been drawn yet
        const d = drag, f = find();
        drag = null; last = null; controls.enabled = true;
        if (!d.moved || !f || !d.now) { refresh(); return; }
        const i = d.kind === 'mid' ? d.i + 1 : d.i, pts = d.kind === 'move' ? d.now : core.moved(d.now, i, d.now[i].x, d.now[i].z);
        // on top of its only neighbour, or a new point let go on an old one: nothing has changed
        if (!pts || (d.kind === 'mid' && pts.length === d.pts.length)) { back(d); active = null; refresh(); return; }
        put(f, { splineData: pts }, f.o !== d.from);
        if (d.kind !== 'move') active = pts.length === d.now.length ? i : null;
        root.saveUndoState(false, d.kept);
        changed(); refresh();
        root.saveLevel();
    }
    function cancel() {
        const d = drag;
        drag = null; last = null;
        if (!d) return;
        controls.enabled = true;
        if (d.moved) { back(d); active = null; }
        refresh();
    }
    root.addEventListener('pointermove', move);
    root.addEventListener('pointerup', up);
    root.addEventListener('pointercancel', cancel);
    root.addEventListener('blur', cancel);

    // ---------------------------------------------------------------- the panel. builder-history.js makes its undo steps and saves
    const $ = function (n) { return document.getElementById(n); };
    function sync() {
        const panel = $('line-panel');
        if (!panel || typeof currentTool === 'undefined') return;
        const f = find(), on = !!f && appMode === 'BUILD' && currentTool === 'INSPECT';
        panel.style.display = on ? 'flex' : 'none';
        if (!on) return;
        const o = f.o, road = isRoad(o.type);
        $('line-title').textContent = root.t(NAMES[o.type] || 'spline_header');
        Object.keys(NAMES).forEach(function (t) { root.segPress($('line-type-' + t), t === o.type); });
        $('line-width-row').style.display = road ? '' : 'none';
        if (road) {
            const w = root.Roads.widthOf(o.type, o.width), s = $('line-width');
            s.max = Math.max(12, Math.ceil(w)); s.value = w;
            $('line-width-val').textContent = root.fmtM(w, 1);
        }
        const b = $('line-point-del');
        b.disabled = active === null || o.splineData.length < 3;
        b.title = active === null ? say('Tryck på en av linjens punkter först', 'Tap one of the line\'s points first') : (o.splineData.length < 3 ? say('En linje har minst två punkter', 'A line has at least two points') : '');
    }
    function edit(change) { const f = find(); if (!f) return; put(f, change); changed(); refresh(); }
    root.addEventListener('golf_lang_changed', function () { sync(); });

    root.BuilderLines = {
        core: core, select: select, refresh: refresh, sync: sync, down: down, cancel: cancel,
        /** Undo or redo has put the lists back: the dots and the panel show the line as it is there, with no point chosen (the points can be others) */
        restored: function () { active = null; refresh(); },
        selected: function () { const f = find(); return f ? f.o : null; },
        active: function () { return active; },
        dots: function () { return dots.slice(); },
        /** Another kind: it gets that kind's own width */
        setType: function (t) { const f = find(); if (f && NAMES[t] && t !== f.o.type) edit({ type: t, width: undefined }); },
        setWidth: function (v) { const f = find(); if (f && isRoad(f.o.type) && +v > 0) edit({ width: Math.max(1, Math.min(30, +v)) }); },
        removePoint: function () {
            const f = find(), pts = f && active !== null ? core.without(f.o.splineData, active) : null;
            if (pts) { active = null; edit({ splineData: pts }); }
        },
        remove: function () {
            const f = find();
            if (!f) return;
            root.saveUndoState();
            f.list.splice(f.i, 1);
            scene.remove(f.o.mesh);   // kept whole: the undo step puts this very mesh back
            changed(); select(null);
            root.saveLevel();
            root.showBuildToast('🗑️ ' + root.t(NAMES[f.o.type] || 'spline_header') + say(': borttagen', ': removed'), '#f87171');
        },
        toolChanged: function () { select(null); },
        modeChanged: function () { select(null); },
        /** For the panel's undo steps (builder-history.js) */
        state: function () { const f = find(); return f ? { scope: 'line' + id, value: JSON.stringify([f.o.type, f.o.width || 0, f.o.splineData.map(function (p) { return [p.x, p.z]; })]) } : null; }
    };
})(typeof window !== 'undefined' ? window : globalThis);
