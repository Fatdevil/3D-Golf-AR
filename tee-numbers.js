/**
 * tee-numbers.js: the hole's number painted on the tee (window.TeeNumbers).
 *
 * The number hung in the air over every tee, drawn over everything, and covered the hole it was to be played along. Now it lies on the ground
 * between the markers, a little ahead of the ball, turned to be read by who stands there looking down the hole (towards the aim point, else the
 * flag), and drawn long, as a number on a road is, so it reads from a standing eye. It follows the ground under it and has the number the hole
 * is shown with (holeNumber: hole 7 of a course is 7, on whichever plate). The numbers over the flags and the aim points are the builder's
 * only: they are hidden in play and test (arcade.html createHoleLabel).
 * update(): from the page's drawing loop, twice a second; only a tee or a hole that has changed is painted again.
 */
(function (root) {
    'use strict';
    const AHEAD = 1.9, LONG = 2.2, WIDE = 1.5, LIFT = 0.035, N = 6;   // m: from the ball to the number's middle, along the hole, across, over the ground; its grid
    const pictures = {};
    function picture(n) {
        if (pictures[n]) return pictures[n];
        const c = root.document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
        g.font = '900 ' + (String(n).length > 1 ? 190 : 235) + 'px "Arial Rounded MT Bold", "Nunito", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.lineJoin = 'round'; g.lineWidth = 10; g.strokeStyle = 'rgba(28,66,34,0.55)'; g.fillStyle = '#fbf8ea'; g.strokeText(String(n), 128, 138); g.fillText(String(n), 128, 138);
        const t = new root.THREE.CanvasTexture(c); t.anisotropy = 8; if (root.THREE.sRGBEncoding) t.encoding = root.THREE.sRGBEncoding;
        return pictures[n] = new root.THREE.MeshLambertMaterial({ map: t, transparent: true, opacity: 0.88, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    }
    const height = function (x, z, or) { const y = root.getTerrainHeight ? root.getTerrainHeight(x, z) : NaN; return isFinite(y) ? y : or; };
    // where the hole goes from a tee: the aim point when it is well ahead, else the flag; none: the way the tee is turned
    function towards(hole, p, turn) {
        const far = function (q) { return q && Math.hypot(q.x - p.x, q.z - p.z) > 20 ? q : null; }, q = far(hole.aimPoint) || far(hole.flag);
        if (!q) return { x: -Math.sin(turn), z: -Math.cos(turn) };
        const d = Math.hypot(q.x - p.x, q.z - p.z); return { x: (q.x - p.x) / d, z: (q.z - p.z) / d };
    }
    function paint(group, hole, number) {
        const p = group.position, turn = group.rotation.y, to = towards(hole, p, turn), mx = p.x + to.x * AHEAD, mz = p.z + to.z * AHEAD;
        const key = [number, p.x, p.z, p.y, to.x, to.z, turn, height(mx, mz, p.y), height(mx + to.x, mz + to.z, p.y)].map(function (v) { return Math.round(v * 200); }).join();
        let m = group.userData.teeNumber;
        if (m && m.userData.key === key) return m;
        if (!m) { m = new root.THREE.Mesh(new root.THREE.PlaneGeometry(1, 1, N, N), picture(number)); m.name = 'teeNumber'; m.receiveShadow = true; m.renderOrder = 2; group.add(m); group.userData.teeNumber = m; }
        m.material = picture(number); m.userData.key = key; m.userData.number = number;
        // laid on the ground point by point, in the tee's own axes (the group stands at the tee, turned)
        const a = m.geometry.attributes.position, c = Math.cos(turn), s = Math.sin(turn);
        for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
            const u = (i / N - 0.5) * WIDE, v = (0.5 - j / N) * LONG, dx = to.x * (AHEAD + v) - to.z * u, dz = to.z * (AHEAD + v) + to.x * u;   // the right of who looks along `to` is (-to.z, to.x)
            a.setXYZ(j * (N + 1) + i, dx * c - dz * s, height(p.x + dx, p.z + dz, p.y) - p.y + LIFT, dx * s + dz * c);
        }
        a.needsUpdate = true; m.geometry.computeVertexNormals(); m.geometry.computeBoundingSphere();
        return m;
    }
    function update(holes, building) {
        if (!root.THREE || !holes) return;
        for (let i = 0; i < holes.length; i++) {
            const h = holes[i]; if (!h) continue; const number = root.holeNumber ? root.holeNumber(i) : i + 1;
            Object.keys(h.teeMeshes || {}).forEach(function (k) { const g = h.teeMeshes[k]; if (g && k !== 'range') paint(g, h, number); });
            [h.flagMesh, h.aimMesh].forEach(function (g) { if (g) g.children.forEach(function (o) { if (o.name === 'holeLabel') o.visible = building; }); });
        }
    }
    root.TeeNumbers = { update: update };
})(typeof window !== 'undefined' ? window : globalThis);
