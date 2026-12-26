/*
 * The eraser (the Radera tool): takes exactly what is pointed at, and shows it in red before the click.
 *
 * What is under the pointer is the thing nearest the camera along the ray: an object (tree, rock ...), a line (fence, wall, hedge, stakes,
 * bridge, road, path: envObjects, on any hole), a house (builder-houses.js) or a block of an older course. Something the ground hides is not under it. Nothing there: a click beside a thing
 * still takes the nearest one within about a finger's or a pointer's width on the screen (never more than MAX_NEAR metres).
 * It used to take any tree within 10 m of the click before it looked at a road, could not take a fence or a wall at all (a group of
 * instanced pieces) and saw only the lines of the chosen hole.
 *
 * Greens, fairways, bunkers and tees are taken away in the hole builder; the ground, water and paint with their own tools.
 */
(function (root) {
    'use strict';
    const MAX_NEAR = 3;          // m
    const NEAR_PX = { mouse: 12, touch: 26 };
    const GROUND_SLACK = 0.6;    // m along the ray: a road lies a few centimetres over the ground, and the ground's points can stand through it
    const RED = 0xef4444;

    function sv() { return !(root.getGolfLanguage && root.getGolfLanguage() === 'en'); }
    const NAMES = {
        WOOD_FENCE: ['Staketet', 'The fence'], WHITE_FENCE: ['Det vita staketet', 'The white fence'], STONE_WALL: ['Muren', 'The wall'],
        OB_STAKES: ['OB-pinnarna', 'The O.B. stakes'], HEDGE: ['Häcken', 'The hedge'], STONE_BRIDGE: ['Bron', 'The bridge'],
        ROAD_ASPHALT: ['Asfaltvägen', 'The tarmac road'], ROAD_CART: ['Golfbilsvägen', 'The cart path'], ROAD_GRAVEL: ['Grusvägen', 'The gravel track'], ROAD_FOOT: ['Gångstigen', 'The footpath']
    };
    function isRoad(type) { return !!(root.Roads && root.Roads.isRoad(type)); }
    function lineOf(o) { return o.collisionData && o.collisionData.length >= 2 ? o.collisionData : (o.splineData || []); }

    // the shortest distance on the ground from (x, z) to a line of points
    function lineDist(x, z, pts) {
        let best = Infinity;
        for (let i = 0; i + 1 < pts.length; i++) {
            const a = pts[i], b = pts[i + 1], dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz;
            const t = l2 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / l2)) : 0;
            best = Math.min(best, Math.hypot(x - (a.x + t * dx), z - (a.z + t * dz)));
        }
        return best;
    }

    // Which of the things the ray meets is meant: the nearest, unless the ground is in front of it. hits: [{ kind, distance, ... }]
    function nearest(hits, groundDistance) {
        let best = null;
        hits.forEach(function (h) {
            if (h.distance > groundDistance + GROUND_SLACK) return;
            if (!best || h.distance < best.distance) best = h;
        });
        return best;
    }
    // Nothing under the pointer: the nearest thing to the point on the ground, within `reach` metres. things: [{ kind, off, ... }]
    function beside(things, reach) {
        let best = null;
        things.forEach(function (t) { if (t.off <= reach && (!best || t.off < best.off)) best = t; });
        return best;
    }

    function lines() {   // every hole's
        const out = [];
        (root.courseHoles || []).forEach(function (h, hole) { ((h && h.envObjects) || []).forEach(function (o) { if (o && o.mesh) out.push({ kind: 'line', hole: hole, object: o }); }); });
        return out;
    }

    function pick(rc, touch) {
        const grounds = [plane, root.surroundPlane].filter(Boolean), g = rc.intersectObjects(grounds)[0];
        const gd = g ? g.distance : Infinity, hits = [];
        const p = (root._propMeshes || []).length ? rc.intersectObjects(root._propMeshes)[0] : null;
        if (p && p.instanceId !== undefined) {
            const i = root.getGlobalPropIndex(p.object.propType, p.instanceId, p.object);
            if (i >= 0) hits.push({ kind: 'prop', distance: p.distance, prop: root.placedTrees[i] });
        }
        const all = lines();
        all.forEach(function (l) { const h = rc.intersectObject(l.object.mesh, true)[0]; if (h) hits.push(Object.assign({ distance: h.distance }, l)); });
        targets.forEach(function (t) { if (!t.mesh) return; const h = rc.intersectObject(t.mesh, true)[0]; if (h) hits.push({ kind: 'block', distance: h.distance, block: t }); });
        const house = root.BuilderHouses ? root.BuilderHouses.pick(rc) : null;
        if (house) hits.push({ kind: 'house', distance: house.distance, house: root.BuilderHouses.list()[house.index] });
        const hit = nearest(hits, gd);
        if (hit || !g) return hit;
        const px = touch ? NEAR_PX.touch : NEAR_PX.mouse, view = renderer.domElement.clientHeight || 800;
        const reach = Math.min(MAX_NEAR, g.distance * 2 * Math.tan(camera.fov * Math.PI / 360) / view * px), x = g.point.x, z = g.point.z;
        const things = root.placedTrees.filter(function (t) { return Math.abs(t.x - x) <= reach && Math.abs(t.z - z) <= reach && !root.propIsHidden(t); })
            .map(function (t) { return { kind: 'prop', prop: t, off: Math.hypot(t.x - x, t.z - z) }; });
        all.forEach(function (l) { things.push(Object.assign({ off: lineDist(x, z, lineOf(l.object)) }, l)); });
        return beside(things, reach);
    }

    // ---- what would go, in red ----
    let mark = null, marked = null;
    function thing(t) { return t ? (t.prop || t.block || t.object || t.house) : null; }
    function clear() {
        if (mark) { scene.remove(mark); mark.traverse(function (n) { if (n.geometry) n.geometry.dispose(); if (n.material) n.material.dispose(); }); }
        mark = marked = null;
    }
    // a strip along a line, over everything
    function strip(pts, half) {
        const pos = [], idx = [];
        pts.forEach(function (p, i) {
            const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
            const nx = -(b.z - a.z) / l * half, nz = (b.x - a.x) / l * half, y = root.getTerrainHeight(p.x, p.z) + 0.15;
            pos.push(p.x - nx, y, p.z - nz, p.x + nx, y, p.z + nz);
            if (i) { const k = i * 2; idx.push(k - 2, k - 1, k, k - 1, k + 1, k); }
        });
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx);
        const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: RED, side: THREE.DoubleSide, transparent: true, opacity: 0.55, depthTest: false, depthWrite: false }));
        m.renderOrder = 998; m.frustumCulled = false;
        return m;
    }
    function box(b) {
        const h = new THREE.Box3Helper(b, RED);
        h.material.depthTest = false; h.material.transparent = true; h.renderOrder = 998;
        return h;
    }
    function markFor(t) {
        if (t.kind === 'line') {
            const o = t.object, v = lineOf(o).map(function (p) { return new THREE.Vector3(p.x, 0, p.z); });
            if (v.length < 2) return null;
            const c = new THREE.CatmullRomCurve3(v, false, 'centripetal');
            return strip(c.getSpacedPoints(Math.max(2, Math.min(400, Math.ceil(c.getLength())))), isRoad(o.type) ? root.Roads.widthOf(o.type, o.width) / 2 : 0.4);
        }
        if (t.kind === 'block') return box(new THREE.Box3().setFromObject(t.block.mesh));
        if (t.kind === 'house') return box(new THREE.Box3().setFromObject(root.BuilderHouses.meshes()[root.BuilderHouses.list().indexOf(t.house)]));
        const p = t.prop, m = root.customModels && root.customModels[p.type], s = p.scale || 1, b = new THREE.Box3();
        if (m && m.isObject3D) { b.setFromObject(m); b.min.multiplyScalar(s); b.max.multiplyScalar(s); }
        else b.set(new THREE.Vector3(-s, 0, -s), new THREE.Vector3(s, 2 * s, s));
        return box(b.translate(new THREE.Vector3(p.x, (p.y || 0) + (p.yOffset || 0), p.z)));
    }
    function show(t) {
        if (thing(t) === marked && (mark || !t)) return;
        clear();
        if (!t) return;
        mark = markFor(t); marked = thing(t);
        if (mark) scene.add(mark);
    }

    function nameOf(t) {
        const k = sv() ? 0 : 1;
        if (t.kind === 'line') return (NAMES[t.object.type] || ['Linjen', 'The line'])[k];
        if (t.kind === 'block') return ['Blocket', 'The block'][k];
        if (t.kind === 'house') return ['Huset', 'The house'][k];
        return ['Objektet', 'The object'][k];
    }

    const api = {
        pick: pick,
        hover: function (rc) { show(pick(rc, false)); },
        clear: clear,
        marked: function () { return marked; },
        /** One click: takes away what is pointed at, as one undo step. Returns what it was, or null when nothing was there */
        erase: function (rc, touch) {
            const t = pick(rc, touch);
            clear();
            if (!t) {
                root.showBuildToast(sv() ? 'Inget att radera här. Peka på ett träd, ett staket, en väg eller ett hus' : 'Nothing to erase here. Point at a tree, a fence, a road or a house', '#94a3b8');
                return null;
            }
            root.saveUndoState();
            if (t.kind === 'prop') {
                const i = root.placedTrees.indexOf(t.prop);
                root.placedTrees.splice(i, 1);
                if (root.selectedPropIndex !== null && root.selectedPropIndex !== undefined) {
                    if (i === root.selectedPropIndex) root.deselectProp(); else if (i < root.selectedPropIndex) root.selectedPropIndex--;
                }
                root.rebuildInstancePool(t.prop.type);
            } else if (t.kind === 'line') {
                const list = root.courseHoles[t.hole].envObjects;
                list.splice(list.indexOf(t.object), 1);
                scene.remove(t.object.mesh);   // kept whole: the undo step puts this very mesh back
                if (root.Roads) root.Roads.changed();
            } else if (t.kind === 'house') {
                root.BuilderHouses.take(root.BuilderHouses.list().indexOf(t.house));
            } else {
                targets.splice(targets.indexOf(t.block), 1);
                scene.remove(t.block.mesh);
            }
            root.saveLevel();
            root.showBuildToast('🗑️ ' + nameOf(t) + (sv() ? ' togs bort' : ' was removed'), '#f87171');
            return t;
        },
        _core: { nearest: nearest, beside: beside, lineDist: lineDist }
    };
    root.BuilderEraser = api;
})(window);
