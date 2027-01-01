/**
 * hole-preview.js: a planned hole seen in 3D before it is built (window.HolePreview), the blueprint's 👁️ button.
 *
 *   open({ holes, sel, mow, ponds, surround, onClose })   holes: [{ no, par, length, rise, world (HoleGenerator.worldPlan), trees (HoleGenerator.treeProps) }]
 *   close()    everything is taken away again and the camera stands where it stood; onClose(sel) gets the hole looked at last
 *   surround: { label(), cards(box) } the surrounding there is, and the cards to pick another (blueprint.js); null: no button for it
 *   isOpen(), key(e), state(), refresh() (the surrounding changed)
 *
 * Nothing on the course changes. The holes are painted on a skin of the terrain's own triangles, the trees are drawn from
 * window.previewTrees (arcade.html rebuildInstancePool: never saved, never hit, never picked), and the builder's tools are out of reach
 * under a clear layer that turns the head. The ground is the ground as it is: what the build levels or digs is painted flat on it.
 */
(function (root) {
    'use strict';
    const EYE = 2.3, BACK = 5;           // m above the ground / behind the back tee
    const GREEN_VIEW = { back: 50, up: 9 };   // m short of the green / above the ground
    const MOVE_MS = 900;                 // from one view to the next
    const PITCH = [-1.1, 0.6];           // rad: how far down and up one can look
    const LIFT = 0.04;                   // m: the painted ground over the ground itself
    // The palette's colours as the terrain shows them (its own shader grades them): measured on built holes beside this view
    const GRADE = { fairwayColor: [0.76, 0.85, 1.15], semiColor: [0.82, 0.92, 1.35], greenColor: [0.7, 0.86, 1.15], foregreenColor: [0.6, 0.72, 0.9], teeColor: [0.9, 0.92, 1.4], bunkerColor: [0.82, 0.86, 1.05] };
    const TEE_BALLS = ['#f8fafc', '#facc15', '#ef4444'];   // white, yellow, red: the markers the build puts out
    let P = null;

    function tr(key, fallback) {
        const s = typeof root.t === 'function' ? root.t(key) : null;
        return s && s !== key ? s : fallback;
    }
    function groundAt(x, z) { const y = root.getTerrainSurfaceHeight ? root.getTerrainSurfaceHeight(x, z) : 0; return isFinite(y) ? y : 0; }
    function centre(pts) { let x = 0, z = 0; pts.forEach(function (p) { x += p.x; z += p.z; }); return { x: x / pts.length, z: z / pts.length }; }
    function lengthOf(line) { let L = 0; for (let i = 1; i < line.length; i++) L += Math.hypot(line[i].x - line[i - 1].x, line[i].z - line[i - 1].z); return L; }
    function along(line, s) {
        for (let i = 1; i < line.length; i++) {
            const a = line[i - 1], b = line[i], L = Math.hypot(b.x - a.x, b.z - a.z);
            if (s <= L || i === line.length - 1) { const t = L ? Math.max(0, Math.min(1, s / L)) : 0; return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }; }
            s -= L;
        }
        return line[0];
    }

    // Where one stands and what one looks at: { x, y, z, yaw, pitch }. 'TEE': behind the back tee, looking where the drive goes (the flag on a
    // par 3). 'GREEN': short of the green, a little up. Pure but for the ground (h(x, z)); half: half the plate
    function viewOf(wp, kind, h, half) {
        const line = wp.centerline, L = lengthOf(line), g = wp.greenCenter;
        const tee = wp.teeBoxes && wp.teeBoxes[0] && wp.teeBoxes[0].length ? centre(wp.teeBoxes[0]) : wp.tee;
        const lim = function (v) { return Math.max(-half + 1, Math.min(half - 1, v)); };
        let eye, at;
        if (kind === 'GREEN') {
            const p = along(line, L - Math.min(GREEN_VIEW.back, L * 0.45));
            eye = { x: p.x, z: p.z, y: Math.max(h(p.x, p.z), h(g.x, g.z)) + GREEN_VIEW.up };
            at = { x: g.x, z: g.z, y: h(g.x, g.z) };
        } else {
            const aim = wp.par === 3 ? g : along(line, Math.min(230, L)), d = Math.hypot(aim.x - tee.x, aim.z - tee.z) || 1;
            const x = lim(tee.x - (aim.x - tee.x) / d * BACK), z = lim(tee.z - (aim.z - tee.z) / d * BACK);
            eye = { x: x, z: z, y: Math.max(h(x, z), h(tee.x, tee.z)) + EYE };
            at = { x: aim.x, z: aim.z, y: h(aim.x, aim.z) };
        }
        const dx = at.x - eye.x, dz = at.z - eye.z;
        return { x: eye.x, y: eye.y, z: eye.z, yaw: Math.atan2(dz, dx), pitch: Math.max(PITCH[0], Math.min(PITCH[1], Math.atan2(at.y - eye.y, Math.hypot(dx, dz)))) };
    }

    // An outline as the builders draw it: a soft curve through its points
    function soft(pts) {
        if (!pts || pts.length < 3) return pts || [];
        const THREE = root.THREE, c = new THREE.CatmullRomCurve3(pts.map(function (p) { return new THREE.Vector3(p.x, 0, p.z); }), true, 'catmullrom', 0.5);
        return c.getPoints(pts.length * 10).slice(0, -1).map(function (p) { return { x: p.x, z: p.z }; });
    }
    function colour(key) {
        const c = root.CourseMap.palette(key), g = GRADE[key];
        return 'rgb(' + c.map(function (v, i) { return Math.round(Math.max(0, Math.min(255, v * g[i]))); }).join(',') + ')';
    }

    // ---- the painted ground ----------------------------------------------------------------------------------------
    // Everything planned, as the map draws it (course-map.js), on one canvas
    function paint(ctx, M, holes, ponds, mow) {
        const CM = root.CourseMap;
        ctx.lineJoin = 'round';
        ponds.forEach(function (p) { CM.pond(ctx, M, p); });
        holes.forEach(function (h) {
            const wp = h.world, a = h.angle;
            if (wp.fairway) {
                CM.polyPath(ctx, M, wp.fairway); ctx.strokeStyle = colour('semiColor'); ctx.lineWidth = 5 * M.m; ctx.stroke();
                CM.turf(ctx, M, wp.fairway, colour('fairwayColor'), mow, a, 5, 0.07);
            }
            CM.polyPath(ctx, M, wp.green); ctx.strokeStyle = colour('foregreenColor'); ctx.lineWidth = 3 * M.m; ctx.stroke();
            CM.turf(ctx, M, wp.green, colour('greenColor'), mow, a, 3.5, 0.08);
            // sand, with a dark lip and a little shade inside it
            wp.bunkers.forEach(function (b) {
                CM.polyPath(ctx, M, b); ctx.fillStyle = colour('bunkerColor'); ctx.fill();
                ctx.save(); ctx.clip();
                [[2.2, 0.12], [1.1, 0.16], [0.5, 0.5]].forEach(function (l) { ctx.strokeStyle = 'rgba(62,48,30,' + l[1] + ')'; ctx.lineWidth = l[0] * M.m; ctx.stroke(); });
                ctx.restore();
            });
            (wp.teeBoxes || []).forEach(function (b) { CM.polyPath(ctx, M, b); ctx.fillStyle = colour('teeColor'); ctx.fill(); });
        });
    }
    // The terrain's own cells under `polys` (and `margin` m around them) as a mesh with the picture on it: the same triangles as the ground,
    // so it lies on it everywhere. null when nothing of it is on the plate
    function skin(polys, margin, maxPx, order, draw) {
        const geo = root._arcadePlaneGeo, THREE = root.THREE;
        if (!geo || !polys.length) return null;
        const size = root.TERRAIN_SIZE || 600, half = size / 2, segs = root.TERRAIN_SEGS, step = size / segs, stride = segs + 1, pos = geo.attributes.position.array;
        let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
        polys.forEach(function (q) { q.forEach(function (p) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); }); });
        const cell = function (v, up) { return Math.max(0, Math.min(segs, (up ? Math.ceil : Math.floor)((v + half) / step))); };
        const i0 = cell(x0 - margin), i1 = cell(x1 + margin, true), j0 = cell(z0 - margin), j1 = cell(z1 + margin, true), nx = i1 - i0, nz = j1 - j0;
        if (nx < 1 || nz < 1) return null;
        // which cells: the shapes drawn with a wide edge on a picture with one pixel a cell
        const mask = document.createElement('canvas');
        mask.width = nx; mask.height = nz;
        const mc = mask.getContext('2d');
        mc.lineJoin = 'round'; mc.lineWidth = (margin * 2) / step + 2;
        const X0 = i0 * step - half, Z0 = j0 * step - half;
        polys.forEach(function (q) {
            mc.beginPath(); q.forEach(function (p, i) { const x = (p.x - X0) / step, z = (p.z - Z0) / step; if (i) mc.lineTo(x, z); else mc.moveTo(x, z); });
            mc.closePath(); mc.fill(); mc.stroke();
        });
        const on = mc.getImageData(0, 0, nx, nz).data;
        const at = {}, v = [], n = [], uv = [], idx = [];
        const H = function (i, j) { return pos[(Math.max(0, Math.min(segs, j)) * stride + Math.max(0, Math.min(segs, i))) * 3 + 2]; };
        const vert = function (i, j) {
            const k = j * stride + i;
            if (at[k] !== undefined) return at[k];
            v.push(i * step - half, H(i, j) + LIFT, j * step - half);
            const ax = (H(i - 1, j) - H(i + 1, j)) / (2 * step), az = (H(i, j - 1) - H(i, j + 1)) / (2 * step), l = Math.hypot(ax, 1, az);
            n.push(ax / l, 1 / l, az / l);
            uv.push((i - i0) / nx, 1 - (j - j0) / nz);
            return (at[k] = v.length / 3 - 1);
        };
        for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
            if (!on[(j * nx + i) * 4 + 3]) continue;
            const a = vert(i0 + i, j0 + j), b = vert(i0 + i, j0 + j + 1), c = vert(i0 + i + 1, j0 + j + 1), d = vert(i0 + i + 1, j0 + j);
            idx.push(a, b, d, b, c, d);   // cut from (x0, z1) to (x1, z0), as the terrain is
        }
        if (!idx.length) return null;
        const w = nx * step, d = nz * step, m = Math.min(24, maxPx / Math.max(w, d)), can = document.createElement('canvas');
        can.width = Math.max(1, Math.round(w * m)); can.height = Math.max(1, Math.round(d * m));
        draw(can.getContext('2d'), { x: function (x) { return (x - X0) * m; }, z: function (z) { return (z - Z0) * m; }, m: m });
        const tex = new THREE.CanvasTexture(can);
        tex.anisotropy = 8;
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
        g.setIndex(idx);
        const mesh = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 - order, polygonOffsetUnits: -4 - 4 * order }));
        mesh.receiveShadow = true; mesh.renderOrder = 1 + order; mesh.raycast = function () { };
        return mesh;
    }
    function solid(geo, color, x, y, z) {
        const THREE = root.THREE, m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: color, side: THREE.DoubleSide }));
        m.position.set(x, y, z); m.raycast = function () { }; m.castShadow = true;
        return m;
    }
    function buildScene(o) {
        const THREE = root.THREE, g = new THREE.Group();
        g.name = 'hole-preview'; g.raycast = function () { };
        const holes = o.holes.map(function (h) {
            const w = h.world;
            return { angle: h.angle, world: Object.assign({}, w, { fairway: w.fairway ? soft(w.fairway) : null, green: soft(w.green), bunkers: w.bunkers.map(soft), teeBoxes: (w.teeBoxes || []).map(soft) }) };
        });
        // no rough grass on what is painted
        const sh = root._terrainShells, all = o.ponds.slice();
        holes.forEach(function (h) { const w = h.world; all.push(w.green); if (w.fairway) all.push(w.fairway); w.bunkers.concat(w.teeBoxes).forEach(function (q) { all.push(q); }); });
        if (sh && sh.mown) P.regrow = sh.mown(all);
        const draw = function (ctx, M) { paint(ctx, M, holes, o.ponds, o.mow); };
        const small = Math.min(root.innerWidth || 1000, root.innerHeight || 1000) < 600, big = small ? 1536 : 2048;
        const add = function (m) { if (m) g.add(m); };
        o.ponds.forEach(function (p) { add(skin([p], 3, 512, 0, draw)); });
        holes.forEach(function (h) {
            const wp = h.world;
            if (wp.fairway) add(skin([wp.fairway].concat(wp.bunkers), 4, big, 0, draw));
            add(skin([wp.green].concat(wp.bunkers.filter(function (b, i) { return (wp.bunkerKinds || [])[i] !== 'fairway'; })), 4, 1024, 1, draw));
            (wp.teeBoxes || []).forEach(function (b, k) {
                add(skin([b], 1.5, 256, 2, draw));
                // two markers across the tee, in its colour (createTeeObject)
                const c = centre(b), to = along(wp.centerline, Math.min(30, lengthOf(wp.centerline))), a = Math.atan2(to.z - c.z, to.x - c.x);
                [-1, 1].forEach(function (s) {
                    const x = c.x - Math.sin(a) * 2.5 * s, z = c.z + Math.cos(a) * 2.5 * s;
                    add(solid(new THREE.SphereGeometry(0.35, 16, 16), TEE_BALLS[k] || TEE_BALLS[0], x, groundAt(x, z) + LIFT + 0.35, z));
                });
            });
            const f = wp.greenCenter, y = groundAt(f.x, f.z);
            // the flag, as big as the game's (createFlagObject)
            add(solid(new THREE.CylinderGeometry(0.05, 0.05, 6, 8), '#ffffff', f.x, y + 3, f.z));
            const cloth = new THREE.BufferGeometry();
            cloth.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, -1, 0, 1.5, -0.5, 0], 3)); cloth.computeVertexNormals();
            add(solid(cloth, '#ef4444', f.x, y + 6, f.z));
        });
        return g;
    }
    function rebuildTrees(types) { if (root.PlacedObjects) Object.keys(types).forEach(function (k) { root.PlacedObjects.rebuild(k); }); }

    // ---- the camera ------------------------------------------------------------------------------------------------
    function place(v) {
        const c = P.gfx.camera, k = P.gfx.controls, q = Math.cos(v.pitch);
        c.position.set(v.x, v.y, v.z);
        k.target.set(v.x + Math.cos(v.yaw) * q, v.y + Math.sin(v.pitch), v.z + Math.sin(v.yaw) * q);
        c.lookAt(k.target);
    }
    function goTo(kind, jump) {
        const h = P.o.holes[P.sel], to = viewOf(h.world, kind, groundAt, (root.TERRAIN_SIZE || 600) / 2);
        const calm = root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches;
        P.kind = kind;
        if (jump || calm) { P.move = null; P.v = to; } else {
            const from = Object.assign({}, P.v);
            from.yaw = to.yaw + Math.atan2(Math.sin(from.yaw - to.yaw), Math.cos(from.yaw - to.yaw));   // the short way round
            P.move = { from: from, to: to, t0: performance.now() };
        }
        place(P.v);
        refresh();
    }
    function tick() {
        if (!P) return;
        P.raf = requestAnimationFrame(tick);
        if (P.move) {
            const t = Math.min(1, (performance.now() - P.move.t0) / MOVE_MS), e = t * t * (3 - 2 * t), a = P.move.from, b = P.move.to, v = {};
            ['x', 'y', 'z', 'yaw', 'pitch'].forEach(function (k) { v[k] = a[k] + (b[k] - a[k]) * e; });
            v.y = Math.max(v.y, groundAt(v.x, v.z) + EYE);   // over a hill on the way, not through it
            P.v = v;
            if (t >= 1) { P.v = b; P.move = null; }
        }
        place(P.v);
        // the sign over the flag: how far it is, also when trees or a hill hide it
        const g = P.o.holes[P.sel].world.greenCenter, c = P.gfx.camera;
        c.updateMatrixWorld();
        const s = new root.THREE.Vector3(g.x, groundAt(g.x, g.z) + 6.5, g.z).project(c), on = s.z < 1 && Math.abs(s.x) < 0.95 && Math.abs(s.y) < 0.95;
        P.dom.flag.style.display = on ? '' : 'none';
        if (on) {
            const W = P.dom.box.clientWidth, H = P.dom.box.clientHeight;
            P.dom.flag.style.transform = 'translate(-50%,-100%) translate(' + ((s.x + 1) / 2 * W).toFixed(1) + 'px,' + ((1 - s.y) / 2 * H).toFixed(1) + 'px)';
            P.dom.flag.textContent = '🚩 ' + Math.round(Math.hypot(g.x - P.v.x, g.z - P.v.z)) + ' m';
        }
    }

    // ---- the layer over the scene ----------------------------------------------------------------------------------
    function button(label, onclick, css) {
        const b = document.createElement('button');
        b.type = 'button'; b.innerHTML = label; b.onclick = onclick;
        b.style.cssText = 'min-height:44px; min-width:44px; padding:0 12px; border:2px solid transparent; border-radius:12px; font:bold 14px system-ui,sans-serif; color:#e2e8f0; background:rgba(15,23,42,0.88); cursor:pointer; white-space:nowrap;' + (css || '');
        return b;
    }
    function refresh() {
        const h = P.o.holes[P.sel], d = P.dom, n = P.o.holes.length;
        d.title.textContent = tr('bp_hole', 'Hål') + ' ' + h.no + ' · Par ' + h.par + ' · ' + h.length + ' m' + (h.rise == null ? '' : ' · ⛰️ ' + h.rise);
        [d.prev, d.next].forEach(function (b) { b.style.display = n > 1 ? '' : 'none'; });
        d.prev.disabled = P.sel === 0; d.next.disabled = P.sel === n - 1;
        [d.prev, d.next].forEach(function (b) { b.style.opacity = b.disabled ? 0.35 : 1; });
        [[d.tee, 'TEE'], [d.green, 'GREEN']].forEach(function (p) {
            const on = P.kind === p[1];
            p[0].style.borderColor = on ? '#38bdf8' : 'transparent'; p[0].setAttribute('aria-pressed', on ? 'true' : 'false');
        });
    }
    // the surrounding: which one it is, and while its button is open the cards to pick another. It changes on the course itself, behind this view
    function refreshSurround(toggle) {
        const d = P.dom, o = P.o.surround;
        if (!o) return;
        if (toggle) d.cards.style.display = d.cards.style.display === 'none' ? 'grid' : 'none';
        const open = d.cards.style.display !== 'none';
        d.surr.textContent = o.label() + (open ? ' ▾' : ' ▴');
        d.surr.setAttribute('aria-expanded', open ? 'true' : 'false');
        if (open && (toggle || d.cards.dataset.sig !== o.label())) { d.cards.dataset.sig = o.label(); o.cards(d.cards); }
    }
    function step(n) { const to = P.sel + n; if (to < 0 || to >= P.o.holes.length) return; P.sel = to; goTo('TEE', true); }
    function layer() {
        const box = document.createElement('div');
        box.id = 'hole-preview';
        box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', tr('hp_name', 'Hålet i 3D innan det byggs'));
        box.style.cssText = 'position:fixed; inset:0; z-index:100001; touch-action:none; cursor:grab; user-select:none; -webkit-user-select:none; font-family:system-ui,sans-serif;';
        const row = function (css) { const r = document.createElement('div'); r.style.cssText = 'position:absolute; left:0; right:0; display:flex; justify-content:center; align-items:center; gap:6px; padding:8px; pointer-events:none;' + css; box.appendChild(r); return r; };
        const top = row('top:env(safe-area-inset-top,0);'), bottom = row('bottom:env(safe-area-inset-bottom,0); flex-wrap:wrap;');
        const title = document.createElement('div'), note = document.createElement('div'), flag = document.createElement('div');
        title.setAttribute('aria-live', 'polite');
        title.style.cssText = 'padding:0 14px; min-height:44px; display:flex; align-items:center; border-radius:12px; background:rgba(15,23,42,0.88); color:#f8fafc; font-weight:bold; font-size:14px;';
        note.textContent = tr('hp_note', 'Dra för att se dig om. Marken är som den är nu och jämnas till när du bygger.');
        note.style.cssText = 'flex-basis:100%; text-align:center; color:#f8fafc; font-size:12px; text-shadow:0 1px 3px #000,0 0 6px #000;';
        flag.style.cssText = 'position:absolute; left:0; top:0; pointer-events:none; padding:2px 8px; border-radius:9px; background:rgba(15,23,42,0.82); color:#fef3c7; font-weight:bold; font-size:12px; white-space:nowrap;';
        const prev = button('◀', function () { step(-1); }), next = button('▶', function () { step(1); });
        prev.setAttribute('aria-label', tr('hp_prev', 'Föregående hål')); next.setAttribute('aria-label', tr('hp_next', 'Nästa hål'));
        const back = button('🗺️ ' + tr('hp_back', 'Till kartan'), function () { close(); }, 'background:#0369a1; color:#fff;');
        const tee = button('🏌️ ' + tr('hp_tee', 'Från tee'), function () { goTo('TEE'); }), green = button('🚩 ' + tr('hp_green', 'Vid green'), function () { goTo('GREEN'); });
        [prev, title, next].forEach(function (e) { top.appendChild(e); });
        const surr = button('', function () { refreshSurround(true); }), cards = document.createElement('div');
        surr.dataset.role = 'surround'; surr.title = tr('hp_surround', 'Byt omgivning');
        surr.style.display = P.o.surround ? '' : 'none';
        cards.dataset.role = 'surround-cards';
        cards.style.cssText = 'display:none; width:min(560px,100%); min-width:0; margin:0 max(0px,calc(50% - 280px)); box-sizing:border-box; grid-template-columns:repeat(auto-fill,minmax(84px,1fr)); gap:6px; padding:8px; border-radius:14px; background:rgba(15,23,42,0.88); pointer-events:auto; cursor:default;';
        cards.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
        [note, cards, back, tee, green, surr].forEach(function (e) { bottom.appendChild(e); });
        [prev, next, back, tee, green, surr].forEach(function (b) { b.style.pointerEvents = 'auto'; b.addEventListener('pointerdown', function (e) { e.stopPropagation(); }); });
        box.insertBefore(flag, box.firstChild);
        box.addEventListener('pointerdown', function (e) { if (P.drag) return; P.drag = { id: e.pointerId, x: e.clientX, y: e.clientY }; try { box.setPointerCapture(e.pointerId); } catch (er) { /* a made-up pointer */ } box.style.cursor = 'grabbing'; });
        box.addEventListener('pointermove', function (e) {
            const d = P && P.drag;
            if (!d || d.id !== e.pointerId) return;
            const k = P.gfx.camera.fov * Math.PI / 180 / (box.clientHeight || 1);   // the ground follows the finger
            P.move = null;
            P.v = Object.assign({}, P.v, { yaw: P.v.yaw - (e.clientX - d.x) * k, pitch: Math.max(PITCH[0], Math.min(PITCH[1], P.v.pitch + (e.clientY - d.y) * k)) });
            d.x = e.clientX; d.y = e.clientY;
        });
        const up = function (e) { if (P && P.drag && P.drag.id === e.pointerId) { P.drag = null; box.style.cursor = 'grab'; } };
        box.addEventListener('pointerup', up); box.addEventListener('pointercancel', up);
        box.addEventListener('wheel', function (e) { e.preventDefault(); }, { passive: false });
        return { box: box, title: title, flag: flag, prev: prev, next: next, back: back, tee: tee, green: green, surr: surr, cards: cards };
    }

    // ---- open / close ----------------------------------------------------------------------------------------------
    function open(o) {
        const gfx = root.CleanView && root.CleanView.gfx();
        if (P || !o || !o.holes.length || !root.THREE || !gfx || !gfx.scene || !gfx.camera || !gfx.controls || !root.CourseMap) return false;
        o = Object.assign({ ponds: [], mow: 'STRIPES' }, o);
        o.holes = o.holes.map(function (h) { const a = h.world.tee, b = h.world.greenCenter; return Object.assign({ angle: Math.atan2(b.z - a.z, b.x - a.x) }, h); });
        const k = gfx.controls, c = gfx.camera;
        P = { o: o, gfx: gfx, sel: Math.max(0, Math.min(o.holes.length - 1, o.sel || 0)), kind: 'TEE', drag: null, move: null, types: {},
            was: { pos: c.position.clone(), target: k.target.clone(), max: k.maxPolarAngle, min: k.minDistance, damping: k.enableDamping, paused: root._pause3D } };
        try {
            P.leave = root.CleanView.enter();
            k.maxPolarAngle = Math.PI - 0.05; k.minDistance = 0; k.enableDamping = false;
            P.group = buildScene(o);
            gfx.scene.add(P.group);
            root.previewTrees = [].concat.apply([], o.holes.map(function (h) { return h.trees || []; })).map(function (t) { return Object.assign({ y: root.propFootY ? root.propFootY(t.type, t.x, t.z, groundAt(t.x, t.z), t) : groundAt(t.x, t.z), color: '#ffffff', trunkColor: '#ffffff', tiltX: 0, rollZ: 0 }, t); });
            root.previewTrees.forEach(function (t) { P.types[t.type] = true; });
            Object.keys(P.types).forEach(function (type) {
                const def = (root.ASSET_REGISTRY || {})[type];
                if (def && (def.file || def.isCloud) && root.loadAsset && !(root.customModels || {})[type]) root.loadAsset(type);
            });
            rebuildTrees(P.types);
            P.dom = layer();
            document.body.appendChild(P.dom.box);
            goTo('TEE', true);
            refreshSurround();
        } catch (e) { console.warn('hole preview:', e); close(); return false; }
        root._pause3D = false;
        tick();
        P.dom.back.focus({ preventScroll: true });
        return true;
    }
    function close() {
        if (!P) return;
        const p = P, k = p.gfx.controls;
        P = null;
        cancelAnimationFrame(p.raf);
        if (p.dom) p.dom.box.remove();
        if (p.group) {
            p.gfx.scene.remove(p.group);
            p.group.traverse(function (m) { if (m.geometry) m.geometry.dispose(); if (m.material) { if (m.material.map) m.material.map.dispose(); m.material.dispose(); } });
        }
        if (p.regrow) p.regrow();
        root.previewTrees = [];
        rebuildTrees(p.types);
        k.maxPolarAngle = p.was.max; k.minDistance = p.was.min; k.enableDamping = p.was.damping;
        p.gfx.camera.position.copy(p.was.pos); k.target.copy(p.was.target); k.update();
        if (p.leave) p.leave();
        root._pause3D = p.was.paused;
        if (p.o.onClose) p.o.onClose(p.sel);
    }
    // Keys while it is open (the map's key handler passes them on): Escape back, arrows to the hole before or after. Everything else stops here,
    // except what moves between the buttons and presses them
    function key(e) {
        if (e.key === 'Escape') { e.preventDefault(); if (P && P.dom.cards.style.display !== 'none') refreshSurround(true); else close(); } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); step(e.key === 'ArrowLeft' ? -1 : 1); }
        else if (e.key === 'Tab' && P) {
            const d = P.dom, all = [d.prev, d.next].concat(d.cards.style.display === 'none' ? [] : Array.from(d.cards.children), [d.back, d.tee, d.green, d.surr]).filter(function (b) { return !b.disabled && b.style.display !== 'none'; }), i = all.indexOf(document.activeElement);
            e.preventDefault(); all[(i + (e.shiftKey ? all.length - 1 : 1) + (i < 0 && e.shiftKey ? 1 : 0)) % all.length].focus();
        }
        e.stopImmediatePropagation();
    }

    root.HolePreview = { open: open, close: close, key: key, isOpen: function () { return !!P; }, state: function () { return P; }, refresh: function () { if (P && P.dom) refreshSurround(); }, viewOf: viewOf };
    if (typeof module !== 'undefined' && module.exports) module.exports = root.HolePreview;
})(typeof window !== 'undefined' ? window : globalThis);
