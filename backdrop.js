/*
 * Backdrop map: look down on the course AND the land around it, then put big figures (mountains, boats, a clubhouse)
 * where they belong. The figures are the ordinary placed objects (window.placedTrees), so they save, load and undo
 * like everything else; the map only makes them easy to aim, size and repeat. The ground outside the plate is a flat
 * colour, so a figure there stands at height 0 and the asset's own Y offset (set in Admin) decides how deep it sinks.
 */
(function (root) {
    'use strict';
    if (typeof document === 'undefined') return;

    const BACKDROP_MIN = 80;      // m: assets this tall count as backdrop figures (mountains) and push the fog out
    const SHELF_MIN = 20;         // m: the "Big" shelf (boats, clubhouses) starts here
    const VIEW = 1400;            // m from the plate centre to the map edge
    const RING_GAP = 80;          // m of open ground between the plate edge and a figure placed by "All around"
    const RING_COUNT = 8;
    const FOG_LIMIT = 4000;
    let B = null;                 // open map state
    const CHECK_WAIT_MS = 60000;        // how long a deferred coverage check waits for a slow model
    let pendingChecks = [];       // figures to test against the plate once their model has loaded; outlives the map, which may be closed first

    function tr(key, fb) { return (root.t && root.t(key) !== key) ? root.t(key) : fb; }
    function toast(msg, color) { if (typeof root.showBuildToast === 'function') root.showBuildToast(msg, color || '#38bdf8'); }
    function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
    function reg(type) { return (root.ASSET_REGISTRY && root.ASSET_REGISTRY[type]) || null; }
    function plateHalf() { return (root.TERRAIN_SIZE || 600) / 2; }
    // Heights are remembered per type: switching asset presets empties the registry, but the figures stay in the course
    const knownHeight = {};
    function remember(type) { const d = reg(type); if (d && d.targetHeight) knownHeight[type] = d.targetHeight; }
    function heightOf(o) {
        remember(o.type);
        const h = knownHeight[o.type];
        return h ? h * (o.scale || 1) : 0;
    }
    function outsidePlate(o) { const half = plateHalf(); return Math.abs(o.x) > half || Math.abs(o.z) > half; }
    // ---- exact footprint ---------------------------------------------------------------------------------
    // A model is scaled uniformly so its HEIGHT equals the asset's targetHeight, and is centred on x/z (arcade.html loadAsset),
    // so its width and depth are whatever the mesh happens to be. We therefore read the loaded mesh itself: the convex hull of
    // every vertex seen from above, in metres at scale 1. A placed figure is that hull * o.scale, turned the way the renderer turns it.
    // fpCache holds a hull per type; a type whose model has not loaded yet gets none, and the old rough circle is used meanwhile.
    const fpCache = {};
    const fpAsked = {};
    function cross(o, a, b) { return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); }
    function convexHull(pts) {
        pts.sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; });
        const lo = [], up = [];
        pts.forEach(function (p) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); });
        for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
        lo.pop(); up.pop();
        return lo.concat(up);
    }
    // Mirrors rebuildInstancePool (arcade.html): each sub-mesh sits at the instance position + its world position * scale, UNturned,
    // and only its geometry (stretched by the mesh's signed world scale) is turned by the instance's Euler YXZ rotation and scaled.
    // A vertex therefore lands at  offset + R * (localVertex * worldScale). Every vertex is used, none is sampled away.
    function computeFootprint(type) {
        const model = root.customModels && root.customModels[type];
        if (!model || model === 'LOADING' || !model.isObject3D) return null;
        model.updateWorldMatrix(true, true);
        const meshes = [];
        let total = 0, reach = 0;
        model.traverse(function (m) {
            if (!m.isMesh || !m.geometry || !m.geometry.attributes.position) return;
            const pos = m.geometry.attributes.position, e = m.matrixWorld.elements, n = pos.count;
            // signed like Object3D.getWorldScale, which the renderer uses: a mirrored mesh (negative determinant) flips x
            const det = e[0] * (e[5] * e[10] - e[9] * e[6]) - e[4] * (e[1] * e[10] - e[9] * e[2]) + e[8] * (e[1] * e[6] - e[5] * e[2]);
            const mesh = { pos: pos, n: n, sx: Math.hypot(e[0], e[1], e[2]) * (det < 0 ? -1 : 1), sy: Math.hypot(e[4], e[5], e[6]), sz: Math.hypot(e[8], e[9], e[10]), ox: e[12], oz: e[14] };
            let far = 0;
            for (let i = 0; i < n; i++) { const x = pos.getX(i) * mesh.sx, z = pos.getZ(i) * mesh.sz; far = Math.max(far, x * x + z * z); }
            reach = Math.max(reach, Math.hypot(mesh.ox, mesh.oz) + Math.sqrt(far));   // furthest a vertex gets from the centre, turned about Y
            total += n;
            meshes.push(mesh);
        });
        if (total < 3) return null;
        const fp = { meshes: meshes, model: model, sx: model.scale.x, cache: new Map(), reach: reach };
        const flat = outlineFor(fp, 0, 0, 0);
        fp.w = flat.w; fp.d = flat.d;
        return fp;
    }
    // Outline of a figure at scale 1 relative to its centre, for the given turn/tilt/roll (cached per angle set, least recently used out first).
    // Every vertex is turned and looked at and the outline is exact: a rough hull from the point furthest out in each of SECTORS angular
    // slices is built first, and only the points that fall outside it are added to the final hull.
    const SECTORS = 2048;
    function outlineFor(fp, rot, tilt, roll) {
        const key = rot + '|' + tilt + '|' + roll, hit = fp.cache.get(key);   // exact angles: a rounded key would hand one figure another's outline
        if (hit) { fp.cache.delete(key); fp.cache.set(key, hit); return hit; }   // most recently used goes last
        const cz = Math.cos(roll), sz = Math.sin(roll), cx = Math.cos(tilt), sx = Math.sin(tilt), cy = Math.cos(rot), sy = Math.sin(rot);
        const out = [0, 0];
        function at(m, i) {
            const lx = m.pos.getX(i) * m.sx, ly = m.pos.getY(i) * m.sy, lz = m.pos.getZ(i) * m.sz;
            const x1 = lx * cz - ly * sz, y1 = lx * sz + ly * cz, z2 = y1 * sx + lz * cx;
            out[0] = m.ox + x1 * cy + z2 * sy; out[1] = m.oz - x1 * sy + z2 * cy;
        }
        let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
        fp.meshes.forEach(function (m) { for (let i = 0; i < m.n; i++) { at(m, i); x0 = Math.min(x0, out[0]); x1 = Math.max(x1, out[0]); z0 = Math.min(z0, out[1]); z1 = Math.max(z1, out[1]); } });
        const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;   // only the origin for the angular slices below, which any point can serve as
        const bestR = new Float64Array(SECTORS).fill(-1), bestX = new Float64Array(SECTORS), bestZ = new Float64Array(SECTORS);
        fp.meshes.forEach(function (m) {
            for (let i = 0; i < m.n; i++) {
                at(m, i);
                const dx = out[0] - mx, dz = out[1] - mz, k = Math.min(SECTORS - 1, Math.floor((Math.atan2(dz, dx) + Math.PI) / (2 * Math.PI) * SECTORS)), r = dx * dx + dz * dz;
                if (r > bestR[k]) { bestR[k] = r; bestX[k] = out[0]; bestZ[k] = out[1]; }
            }
        });
        const kept = [];
        for (let k = 0; k < SECTORS; k++) if (bestR[k] >= 0) kept.push([bestX[k], bestZ[k]]);
        const rough = convexHull(kept);
        // Exact step: a point strictly inside a convex polygon made of real vertices can never be a corner of the true outline, so
        // only the (few) points outside `rough` can add to it. Find each point's wedge of `rough` by angle and test it against that edge.
        let hull = rough;
        if (rough.length >= 3) {
            // the wedges need a point that really is inside `rough`: the mean of a convex polygon's corners always is (the box middle need not be)
            let cxm = 0, czm = 0;
            rough.forEach(function (p) { cxm += p[0]; czm += p[1]; });
            cxm /= rough.length; czm /= rough.length;
            const ring = rough.map(function (p) { return { p: p, a: Math.atan2(p[1] - czm, p[0] - cxm) }; }).sort(function (u, v) { return u.a - v.a; });
            const H = ring.length, ang = ring.map(function (r) { return r.a; });
            const side = function (u, v, x, z) { return (v[0] - u[0]) * (z - u[1]) - (v[1] - u[1]) * (x - u[0]); };
            const extra = [];
            fp.meshes.forEach(function (m) {
                for (let i = 0; i < m.n; i++) {
                    at(m, i);
                    const x = out[0], z = out[1], a = Math.atan2(z - czm, x - cxm);
                    let lo = 0, hi = H - 1, j = H - 1;   // last wedge start at or before a (the wrap-around wedge when a precedes them all)
                    if (a >= ang[0]) { while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (ang[mid] <= a) lo = mid; else hi = mid - 1; } j = lo; }
                    const u = ring[j].p, v = ring[(j + 1) % H].p;
                    if (side(u, v, x, z) * side(u, v, cxm, czm) < 0) extra.push([x, z]);
                }
            });
            if (extra.length) hull = convexHull(rough.concat(extra));
        }
        let rad = 0;
        hull.forEach(function (p) { rad = Math.max(rad, Math.hypot(p[0], p[1])); });
        const res = { hull: hull, rad: rad, w: x1 - x0, d: z1 - z0 };
        fp.cache.set(key, res);
        // drop the longest-unused outlines one at a time; never fewer than the orientations placed figures are using right now
        if (fp.cache.size > 400) {
            const keep = Math.max(400, 2 * (root.placedTrees || []).length);
            for (const k of fp.cache.keys()) { if (fp.cache.size <= keep) break; fp.cache.delete(k); }
        }
        return res;
    }
    function footprintOf(type) {
        const hit = fpCache[type], live = root.customModels && root.customModels[type];
        // a model that was scaled since (its size is the model's own): measure it again
        if (hit && hit.model === live && hit.sx === live.scale.x) return hit;
        const fp = computeFootprint(type);
        if (fp) { fpCache[type] = fp; return fp; }
        // not loaded yet: ask for it once; the map redraws twice a second and picks it up
        // (a failed download leaves customModels[type] empty again, so ask again after a few seconds rather than never)
        const now = Date.now();
        if ((!fpAsked[type] || now - fpAsked[type] > 4000) && live !== 'LOADING' && typeof root.loadAsset === 'function' && reg(type)) {
            fpAsked[type] = now;
            try { root.loadAsset(type); } catch (err) { /* stays a circle */ }
        }
        return null;
    }
    // Outline of a placed figure at scale 1, relative to its centre, turned the way rebuildInstancePool turns it (Euler YXZ)
    function relativeOutline(o) {
        const fp = footprintOf(o.type);
        return fp ? outlineFor(fp, o.rot || 0, o.tiltX || 0, o.rollZ || 0) : null;
    }
    // The figure's outline on the ground in world metres, or null while its model has not loaded
    function outlineOf(o) {
        const rel = relativeOutline(o);
        if (!rel) return null;
        const s = o.scale || 1;
        return rel.hull.map(function (p) { return [o.x + s * p[0], o.z + s * p[1]]; });
    }
    // Furthest reach of a figure from its centre. Without a loaded model: a rough guess
    function radiusOf(o) { const rel = relativeOutline(o); return rel ? rel.rad * (o.scale || 1) : 0.6 * heightOf(o); }
    function pointInPoly(x, z, poly) {
        let inside = false;
        for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
            if (((poly[i][1] > z) !== (poly[j][1] > z)) && (x < (poly[j][0] - poly[i][0]) * (z - poly[i][1]) / (poly[j][1] - poly[i][1]) + poly[i][0])) inside = !inside;
        }
        return inside;
    }
    // Does the figure's base reach over the course plate? Exact and linear in the outline's corners: for a convex outline and a box, if they
    // do not overlap there is a separating line along one of the box's sides or along one of the outline's edges (with the outline behind it)
    function coversPlate(o) {
        const half = plateHalf(), poly = outlineOf(o);
        if (!poly) return Math.hypot(Math.max(0, Math.abs(o.x) - half), Math.max(0, Math.abs(o.z) - half)) < radiusOf(o);
        let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
        poly.forEach(function (p) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); });
        if (x0 >= half || x1 <= -half || z0 >= half || z1 <= -half) return false;
        // the hull runs counter-clockwise, so an edge a->b has its outside on the (dz, -dx) side; the plate (centred on 0) lies fully beyond
        // that edge when its smallest value along the normal, -half * (|nx| + |nz|), is at least the edge's own
        for (let i = 0; i < poly.length; i++) {
            const a = poly[i], b = poly[(i + 1) % poly.length], nx = b[1] - a[1], nz = -(b[0] - a[0]);
            if (-half * (Math.abs(nx) + Math.abs(nz)) >= a[0] * nx + a[1] * nz) return false;
        }
        return true;
    }

    // The ground outlines ([[x, z], ...]) of the big figures: mountain ranges, and anything as tall as one. The surrounding forest keeps out of
    // them (arcade-surround-veg.js) and so do the holes of the blueprint where one reaches in over the plate (hole-generator.js siteEnv).
    // A figure whose model has not loaded has no outline yet; the 2 s timer above notices when it does
    function obstacles() {
        const out = [];
        (root.placedTrees || []).forEach(function (o) {
            if (!o || !(isRange(o.type) || heightOf(o) >= BACKDROP_MIN)) return;
            const poly = outlineOf(o);
            if (poly && poly.length >= 3) out.push(poly);
        });
        return out;
    }

    // ---- fog: far figures must stay visible at dawn and dusk -------------------------------------------
    // arcade-scene-engine.js reads this when it sets the fog, so the fog ends beyond the farthest big figure.
    // Fog is measured from the camera, which can stand anywhere on the plate: use the farthest plate corner
    function sceneryMaxRadius() {
        const half = plateHalf();
        let far = 0;
        (root.placedTrees || []).forEach(function (o) {
            if (!o) return;
            const h = heightOf(o);
            if (h < SHELF_MIN || !(h >= BACKDROP_MIN || outsidePlate(o))) return;
            far = Math.max(far, Math.hypot(Math.abs(o.x) + half, Math.abs(o.z) + half) + 0.5 * h);
        });
        return Math.min(far, FOG_LIMIT);
    }
    root.getSceneryMaxRadius = sceneryMaxRadius;
    // a big figure (shelf size or more) really stands outside the plate
    root.hasOuterScenery = function () {
        return (root.placedTrees || []).some(function (o) { return o && outsidePlate(o) && heightOf(o) >= SHELF_MIN; });
    };
    let lastFog = 0;
    function refreshFog() {
        const r = Math.round(sceneryMaxRadius());
        if (r === lastFog) return;
        lastFog = r;
        if (typeof root.setTimeOfDay === 'function' && root.currentTimeOfDay != null) root.setTimeOfDay(root.currentTimeOfDay);
    }
    // courses are loaded by several different paths, so look now and then instead of hooking each one
    setInterval(function () { (root.placedTrees || []).forEach(function (o) { if (o) remember(o.type); }); refreshFog(); recheckLoaded(); if (root.SurroundVeg && root.SurroundVeg.figuresChanged) root.SurroundVeg.figuresChanged(); }, 2000);

    // ---- the picture ---------------------------------------------------------------------------------------
    // The colour a surround choice has in the scene (same lookup as updateSurroundColors)
    const EDGE_CHOICES = ['roughColor', 'fescueColor', 'linksColor', 'wasteColor', 'waterColor', 'oceanColor', 'horizonColor', 'skyColor', 'NONE'];
    function edgeRgb(key) {
        const biome = root.CURRENT_BIOME_CONFIG || {};
        if (key === 'NONE') key = 'skyColor';
        let hex = biome[key];
        if (!hex && key === 'oceanColor') hex = biome.waterColor || '#1e3a5f';
        if (!hex && key === 'horizonColor') hex = '#ffffff';
        if (!hex && key === 'skyColor') hex = '#87ceeb';
        if (!hex) hex = '#315b2b';
        const n = parseInt(String(hex).replace('#', ''), 16);
        return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    }
    function edgeLabel(key) { return tr('surr_opt_' + String(key).replace('Color', '').toLowerCase(), key); }
    function presetName(p) { return p ? (root.getGolfLanguage && root.getGolfLanguage() === 'en' ? p.en : p.sv) : ''; }
    // What meets the eye on a side, for the edge of the Hål map (blueprint.js) and the side buttons here: { icons, label, color }
    function sideInfo(side) {
        const key = (root.surroundConfig || {})[side] || 'roughColor', rgb = edgeRgb(key), names = [edgeLabel(key)];
        const veg = root.SurroundVeg && root.SurroundVeg.vegOf ? root.SurroundVeg.vegOf(side) : 'NONE';
        const GROUND = { oceanColor: '🌊', waterColor: '💧', horizonColor: '🌫️', skyColor: '⛅', NONE: '⛅', linksColor: '🌾', wasteColor: '🟡' };
        const moon = root.ACTIVE_BIOME === 'MOON', TREES = { FOREST: moon ? '🪨' : '🌲', SPARSE: '🌲', PALMS: '🌴', DESERT: '🌵', CUSTOM: '🌳' };
        const water = key === 'oceanColor' || key === 'waterColor';
        let icons = water || key === 'skyColor' || key === 'NONE' ? GROUND[key] : (TREES[veg] || GROUND[key] || '🟩');
        if (key === 'linksColor') icons = '🌾';
        if (rangesOn(side).length || comingOn(side)) { icons = '🏔️' + (water ? '🌊' : ''); names.push(tr('bd_mountain', 'Berg')); }
        return { icons: icons, label: names.join(', '), color: 'rgb(' + rgb.join(',') + ')' };
    }

    // The same four-way blend the real surround uses, drawn small and stretched
    function surroundPicture() {
        const cfg = root.surroundConfig || { N: 'roughColor', E: 'roughColor', S: 'roughColor', W: 'roughColor' };
        const col = edgeRgb, cN = col(cfg.N), cE = col(cfg.E), cS = col(cfg.S), cW = col(cfg.W);
        const power = root.surroundMat && root.surroundMat.userData && root.surroundMat.userData.blendPower ? root.surroundMat.userData.blendPower.value : 1.5;
        const N = 48, off = document.createElement('canvas');
        off.width = N; off.height = N;
        const octx = off.getContext('2d'), img = octx.createImageData(N, N);
        for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
            const a = Math.atan2(j - N / 2 + 0.5, i - N / 2 + 0.5);
            const wE = Math.pow(Math.max(0, Math.cos(a)), power), wS = Math.pow(Math.max(0, Math.sin(a)), power);
            const wW = Math.pow(Math.max(0, -Math.cos(a)), power), wN = Math.pow(Math.max(0, -Math.sin(a)), power);
            const sum = (wE + wS + wW + wN) || 1, p = (j * N + i) * 4;
            for (let c = 0; c < 3; c++) img.data[p + c] = (cE[c] * wE + cS[c] * wS + cW[c] * wW + cN[c] * wN) / sum;
            img.data[p + 3] = 255;
        }
        octx.putImageData(img, 0, 0);
        return off;
    }

    // world metres to canvas px through the map's zoom and pan (course-map.js makeZoom; a plain fit when it is missing)
    function cx(x) { return B.zoom ? B.zoom.px(x) : (x + VIEW) / (2 * VIEW) * B.C; }
    function cz(z) { return B.zoom ? B.zoom.pz(z) : (z + VIEW) / (2 * VIEW) * B.C; }
    function mToPx(m) { return m * (B.zoom ? B.zoom.m() : B.C / (2 * VIEW)); }

    // Figures shown on the map: big ones, and anything outside the plate (trees and bushes on the plate are too small to draw)
    function mapObjects() {
        return (root.placedTrees || []).filter(function (o) {
            if (!o) return false;
            const h = heightOf(o);
            return h >= SHELF_MIN || (outsidePlate(o) && h > 0);
        });
    }
    function minPickPx() { return 16; }

    // The trees round the plate, one dot each, where they really stand (arcade-surround-veg.js spots)
    function drawForest(ctx) {
        const SV = root.SurroundVeg, list = SV && SV.spots ? SV.spots() : [];
        if (!list.length) return;
        const r = Math.max(1, mToPx(4)), C = B.C, a = String(root.ACTIVE_BIOME || '');
        const col = a.indexOf('DESERT') === 0 ? ['#3f5a2c', '#6b8a45'] : a === 'MOON' ? ['#4b5563', '#9ca3af'] : a === 'WINTER' || a === 'SNOW' ? ['#2f4a45', '#a9c4c2'] : a === 'AUTUMN' ? ['#7a3f12', '#d18a2c'] : ['#14421f', '#3f8a45'];
        [[0, r], [r * 0.3, r * 0.5]].forEach(function (pass, k) {
            ctx.beginPath();
            list.forEach(function (p) {
                const x = cx(p[0]) - pass[0], y = cz(p[1]) - pass[0];
                if (x < -r || y < -r || x > C + r || y > C + r) return;
                ctx.moveTo(x + pass[1], y); ctx.arc(x, y, pass[1], 0, 7);
            });
            ctx.fillStyle = col[k]; ctx.fill();
        });
    }

    function draw() {
        if (!B) return;
        const ctx = B.ctx, C = B.C, half = plateHalf();
        ctx.setTransform(B.dpr, 0, 0, B.dpr, 0, 0);
        ctx.imageSmoothingEnabled = true;
        ctx.fillStyle = '#0f172a'; ctx.fillRect(0, 0, C, C);
        ctx.drawImage(B.surround, cx(-VIEW), cz(-VIEW), mToPx(2 * VIEW), mToPx(2 * VIEW));
        // distance rings every 500 m
        ctx.strokeStyle = 'rgba(255,255,255,0.10)'; ctx.lineWidth = 1;
        [500, 1000].forEach(function (m) { ctx.beginPath(); ctx.arc(cx(0), cz(0), mToPx(m), 0, 7); ctx.stroke(); });
        drawForest(ctx);
        // the course plate: the same topographic picture and course-guide holes as the blueprint map (course-map.js)
        const CM = root.CourseMap, P = { x: cx, z: cz, m: mToPx(1) };
        ctx.drawImage(B.plate, cx(-half), cz(-half), mToPx(half * 2), mToPx(half * 2));
        ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 1.5;
        ctx.strokeRect(cx(-half), cz(-half), mToPx(half * 2), mToPx(half * 2));
        // the holes already built, numbered; far out on this map they are drawn without the finer details
        if (CM) CM.drawBuiltHoles(ctx, P, { alpha: 0.95, small: P.m < 0.5 });
        // figures: the real outline of the base (same shape, size and turn as the 3D model); a circle until the model has loaded
        mapObjects().forEach(function (o) {
            const big = heightOf(o) >= BACKDROP_MIN, sel = o === B.sel, poly = outlineOf(o);
            const rr = Math.max(heightOf(o) >= SHELF_MIN ? 5 : 3, mToPx(radiusOf(o))), over = big && coversPlate(o);
            const hill = isRange(o.type) || (big && String((reg(o.type) || {}).subcat || '').toUpperCase() === 'MOUNTAINS');
            if (poly && hill && CM && CM.drawMountains) CM.drawMountains(ctx, P, poly, { over: over, sel: sel, mesa: /mesa/.test(o.type), snow: !/mesa|highland/.test(o.type) });
            else {
            ctx.beginPath();
            if (poly) poly.forEach(function (p, i) { if (i) ctx.lineTo(cx(p[0]), cz(p[1])); else ctx.moveTo(cx(p[0]), cz(p[1])); });
            else ctx.arc(cx(o.x), cz(o.z), rr, 0, 7);
            ctx.closePath();
            ctx.fillStyle = over ? 'rgba(239,68,68,0.55)' : (big ? 'rgba(120,113,108,0.65)' : 'rgba(56,189,248,0.7)'); ctx.fill();
            ctx.lineWidth = sel ? 3 : 1.2; ctx.strokeStyle = sel ? '#facc15' : (over ? '#ef4444' : 'rgba(15,23,42,0.8)');
            if (!poly) ctx.setLineDash([4, 3]);
            ctx.stroke(); ctx.setLineDash([]);
            }
            // a figure too small to see as an outline still gets a dot to grab
            if (poly && mToPx(radiusOf(o)) < 5) { ctx.beginPath(); ctx.arc(cx(o.x), cz(o.z), 4, 0, 7); ctx.fillStyle = 'rgba(56,189,248,0.9)'; ctx.fill(); }
            // an arrow shows which way the figure faces (its front, local +z, turned by rot): a range's painted side should look at the plate
            if (sel || (big && !hill)) {
                const dx = Math.sin(o.rot || 0), dz = Math.cos(o.rot || 0), fp = footprintOf(o.type);
                const front = fp ? mToPx(fp.d * (o.scale || 1) / 2) : 0, tip = front + 16;
                const x1 = cx(o.x) + dx * tip, y1 = cz(o.z) + dz * tip;
                ctx.beginPath(); ctx.moveTo(cx(o.x) + dx * front, cz(o.z) + dz * front); ctx.lineTo(x1, y1);
                ctx.moveTo(x1 - dx * 6 - dz * 4, y1 - dz * 6 + dx * 4); ctx.lineTo(x1, y1); ctx.lineTo(x1 - dx * 6 + dz * 4, y1 - dz * 6 - dx * 4);
                ctx.strokeStyle = sel ? '#facc15' : 'rgba(15,23,42,0.8)'; ctx.lineWidth = 2; ctx.stroke();
            }
            if (sel) {
                const d = reg(o.type), fp = footprintOf(o.type), sc = o.scale || 1;
                const size = fp ? ' · ' + Math.round(fp.w * sc) + '×' + Math.round(fp.d * sc) + ' m' : '';
                ctx.fillStyle = '#f8fafc'; ctx.font = 'bold 11px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
                ctx.fillText(((d && d.name) || o.type) + ' · ' + Math.round(heightOf(o)) + ' m h' + size, cx(o.x), cz(o.z) + rr + 3);
            }
        });
        // the plate's name just above its top edge (its middle now shows the holes), a scale bar and a north arrow
        ctx.fillStyle = 'rgba(248,250,252,0.85)'; ctx.font = 'bold 11px system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
        ctx.fillText(tr('bd_plate', 'Banan'), cx(-half), cz(-half) - 3);
        // the scale bar: a round length that reads 60-150 px at the current zoom
        const lens = [50, 100, 200, 250, 500, 1000];
        let len = 1000;
        for (let k = 0; k < lens.length; k++) if (mToPx(lens[k]) >= 60) { len = lens[k]; break; }
        if (CM) CM.drawFurniture(ctx, P, C, len);
    }

    // ---- shelf & buttons -----------------------------------------------------------------------------------
    // The figures the shelf offers: big ones (or all sizes), and only those tagged for the course's biome in Admin (the same rule as the
    // builder's library and the 2D trees, assetFitsBiome in arcade-biomes.js) unless "other worlds" is on. `hidden` counts the
    // figures of the right size the biome filter left out, `any` all figures of the right size.
    function fitsHere(d) { return !root.assetFitsBiome || root.assetFitsBiome(d.biomes, root.ACTIVE_BIOME); }
    function shelfAssets() {
        const out = [];
        out.hidden = 0; out.any = 0;
        Object.keys(root.ASSET_REGISTRY || {}).forEach(function (type) {
            const d = root.ASSET_REGISTRY[type];
            if (!d) return;
            const h = d.targetHeight || 0;
            if (!(B.showAll ? true : h >= SHELF_MIN)) return;
            out.any++;
            if (!fitsHere(d)) { out.hidden++; if (!B.anyBiome) return; }
            out.push({ type: type, def: d, h: h });
        });
        out.sort(function (a, b) { return b.h - a.h; });
        return out;
    }
    // "öken", "vinter" ... for the shelf's messages; null for the summer world
    function biomeWord() {
        const a = String(root.ACTIVE_BIOME || '');
        if (a.indexOf('DESERT') === 0) return tr('bd_world_desert', 'öknen');
        if (a === 'WINTER' || a === 'SNOW') return tr('bd_world_winter', 'vinter');
        if (a === 'AUTUMN') return tr('bd_world_autumn', 'höst');
        if (a === 'MOON') return tr('bd_world_moon', 'månen');
        return null;
    }
    function worldToggle(text) {
        const t = document.createElement('button');
        t.type = 'button';
        t.className = 'bd-world-toggle';
        t.style.cssText = 'flex:none; min-width:78px; min-height:44px; padding:4px 8px; border-radius:10px; cursor:pointer; color:#e2e8f0; font-size:11px; line-height:1.2; border:2px dashed #475569; background:transparent;';
        t.textContent = text;
        t.onclick = function () { B.anyBiome = !B.anyBiome; B.shelfType = null; refresh(); };
        return t;
    }
    function buildShelf() {
        const box = B.dom.shelf;
        box.textContent = '';
        const list = shelfAssets();
        // a figure the active filter hides must not stay selected without anything showing it
        if (B.shelfType && !list.some(function (a) { return a.type === B.shelfType; })) B.shelfType = null;
        const word = biomeWord();
        if (!list.length) {
            const m = document.createElement('div');
            m.className = 'bd-shelf-empty';
            m.style.cssText = 'color:#94a3b8; font-size:12px; padding:8px; line-height:1.35; flex:1;';
            if (list.hidden) {
                // there are figures, just none tagged for this world yet
                m.textContent = (word ? tr('bd_empty_biome', 'Inga figurer för {world} än. Kryssa i rätt miljö under Biomes i Admin.').replace('{world}', word)
                    : tr('bd_empty_biome_any', 'Inga figurer för den här miljön än. Kryssa i rätt miljö under Biomes i Admin.'));
                box.appendChild(m);
                box.appendChild(worldToggle(tr('bd_other_worlds', 'Visa andra miljöer') + ' (' + list.hidden + ')'));
            } else {
                m.textContent = B.showAll ? tr('bd_empty_all', 'Inga figurer än. Ladda upp en .glb i Admin.')
                    : tr('bd_empty', 'Inga stora figurer än. Ladda upp en .glb i Admin med Target Height {m} m eller mer.').replace('{m}', SHELF_MIN);
                box.appendChild(m);
            }
            return;
        }
        list.forEach(function (a) {
            const b = document.createElement('button');
            b.type = 'button';
            const on = B.shelfType === a.type;
            b.style.cssText = 'flex:none; width:78px; padding:4px; border-radius:10px; cursor:pointer; color:#e2e8f0; font-size:10px; line-height:1.15; border:2px solid ' + (on ? '#facc15' : '#334155') + '; background:' + (on ? '#422006' : '#1e293b') + ';';
            const pic = document.createElement('div');
            pic.style.cssText = 'width:100%; height:44px; border-radius:6px; background:#0f172a center/cover no-repeat; display:flex; align-items:center; justify-content:center; font-size:22px;';
            if (a.def.thumbnail) pic.style.backgroundImage = 'url("' + String(a.def.thumbnail).replace(/"/g, '%22') + '")'; else pic.textContent = a.def.icon || '🏔️';
            const nm = document.createElement('div');
            nm.style.cssText = 'margin-top:3px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;';
            nm.textContent = isRange(a.type) ? rangeName(a.def) : (a.def.name || a.type);
            const hh = document.createElement('div');
            hh.style.cssText = 'color:#94a3b8;';
            hh.textContent = Math.round(a.h) + ' m';
            b.appendChild(pic); b.appendChild(nm); b.appendChild(hh);
            b.onclick = function () { B.shelfType = on ? null : a.type; B.sel = null; B.edge = null; refresh(); };
            box.appendChild(b);
        });
        // figures tagged for other worlds: one chip at the end to show them (an oasis palm in the desert is the builder's call)
        if (list.hidden) box.appendChild(worldToggle(B.anyBiome ? (word ? tr('bd_only_world', 'Bara {world}').replace('{world}', word) : tr('bd_only_this', 'Bara den här miljön'))
            : '+' + list.hidden + ' ' + tr('bd_more_worlds', 'andra miljöer')));
    }
    function enable(btn, on) { btn.disabled = !on; btn.style.opacity = on ? '1' : '0.4'; btn.style.cursor = on ? 'pointer' : 'not-allowed'; }
    function refresh() {
        if (!B) return;
        refreshEdges();
        buildPresets();
        B.dom.own.style.display = B.edge ? 'none' : 'flex';
        buildShelf();
        const has = !!B.sel;
        [B.dom.bigger, B.dom.smaller, B.dom.higher, B.dom.lower, B.dom.turnL, B.dom.turnR, B.dom.del].forEach(function (b) { enable(b, has); });
        const h = root.undoHistoryInfo ? root.undoHistoryInfo() : { undo: 1, redo: 1 };
        enable(B.dom.undo, h.undo > 0); enable(B.dom.redo, h.redo > 0);
        enable(B.dom.ring, !!(B.shelfType || (B.sel && B.sel.type)));
        B.dom.big.style.background = B.showAll ? '#1e293b' : '#38bdf8'; B.dom.big.style.color = B.showAll ? '#e2e8f0' : '#0f172a';
        B.dom.all.style.background = B.showAll ? '#38bdf8' : '#1e293b'; B.dom.all.style.color = B.showAll ? '#0f172a' : '#e2e8f0';
        draw();
    }
    // ---- the ready-made surroundings (surround-presets.js): the same cards as on the new-course page ----
    // Hidden on a plate made from the real map, whose surroundings are painted from it (arcade-landcover.js)
    function buildPresets() {
        const box = B.dom.presets, SP = root.SurroundPresets, on = !!SP && !(root.LandCover && root.LandCover.real && root.LandCover.real());
        B.dom.presetBox.style.display = on && !B.edge ? 'flex' : 'none';
        if (!on) return;
        const set = (root.surroundConfig || {}).set;
        const sig = [set, B.loading, root.ACTIVE_BIOME, root.getGolfLanguage ? root.getGolfLanguage() : ''].join();
        if (box.dataset.sig === sig) return;
        box.dataset.sig = sig;
        presetCards(box, B.loading, function (p) { say(tr('bd_set_loading', '⏳ Bygger {s}…').replace('{s}', presetName(p))); applyPreset(p.id); });
    }
    // One card per ready-made surrounding that goes with this world, the one the course has marked: here, on the map of the holes and in its 3D view
    function presetCards(box, loading, pick) {
        const SP = root.SurroundPresets, set = (root.surroundConfig || {}).set, busy = !!loading;
        box.textContent = '';
        SP.forWorld(SP.worldOf(root.ACTIVE_BIOME)).forEach(function (p) {
            const b = document.createElement('button'), sel = p.id === set, en = root.getGolfLanguage && root.getGolfLanguage() === 'en';
            b.type = 'button';
            b.dataset.preset = p.id;
            b.title = en ? p.subEn : p.subSv;
            b.setAttribute('aria-pressed', sel ? 'true' : 'false');
            b.style.cssText = 'min-height:48px; padding:4px 6px; border-radius:10px; font-size:13px; font-weight:bold; cursor:pointer; display:flex; align-items:center; justify-content:center; gap:6px; color:#f1f5f9; border:2px solid ' + (sel ? '#22c55e' : '#334155') + '; background:' + (sel ? '#14532d' : '#1e293b') + ';' + (busy && loading !== p.id ? ' opacity:0.5;' : '');
            b.disabled = busy;
            const ic = document.createElement('span'); ic.textContent = loading === p.id ? '⏳' : p.icon; ic.style.fontSize = '18px';
            const nm = document.createElement('span'); nm.textContent = presetName(p);
            b.appendChild(ic); b.appendChild(nm);
            b.onclick = function () { pick(p); };
            box.appendChild(b);
        });
    }
    function say(text) { B.dom.status.textContent = text; }

    // ---- edge buttons: pick what meets the eye on each side of the plate -----------------------------------
    const SIDES = ['N', 'E', 'S', 'W'];
    function sideName(side) { return side === 'W' ? tr('bd_dir_w', 'V') : (side === 'E' ? tr('bd_dir_e', 'Ö') : side); }
    function emojiOf(key) { const m = String(edgeLabel(key)).match(/^\S+/); return m ? m[0] : ''; }
    function refreshEdges() {
        if (!B) return;
        const cfg = root.surroundConfig || {};
        SIDES.forEach(function (side) {
            const chip = B.dom.edge[side], c = edgeRgb(cfg[side]);
            const on = B.edge === side;
            chip.style.background = 'rgb(' + c.map(Math.round).join(',') + ')';
            chip.style.borderColor = on ? '#facc15' : 'rgba(15,23,42,0.85)';
            chip.style.boxShadow = on ? '0 0 0 2px #facc15' : 'none';
            const inf = sideInfo(side);
            chip.textContent = sideName(side) + ' ' + inf.icons;
            chip.setAttribute('aria-label', tr({ N: 'env_surround_north', E: 'env_surround_east', S: 'env_surround_south', W: 'env_surround_west' }[side], side) + ': ' + inf.label);
            chip.setAttribute('aria-expanded', on ? 'true' : 'false');
        });
        const box = B.dom.choices;
        box.style.display = B.edge ? 'flex' : 'none';
        box.textContent = '';
        if (!B.edge) return;
        // everything about the side in one place: its ground, what grows there and the mountain behind
        const side = B.edge, group = function (title) {
            const g = document.createElement('div'), t = document.createElement('div'), row = document.createElement('div');
            g.style.cssText = 'width:100%;';
            t.textContent = title; t.style.cssText = 'color:#94a3b8; font-size:12px; font-weight:bold; margin-bottom:4px;';
            row.style.cssText = 'display:flex; flex-wrap:wrap; gap:6px;';
            g.appendChild(t); g.appendChild(row); box.appendChild(g);
            return row;
        };
        const choice = function (row, kind, val, text, on, fn, rgb) {
            const bg = rgb ? 'rgb(' + rgb.map(Math.round).join(',') + ')' : null, light = !!rgb && rgb[0] * 0.3 + rgb[1] * 0.59 + rgb[2] * 0.11 > 170;
            const b = document.createElement('button');
            b.type = 'button'; b.dataset.kind = kind; b.dataset.val = val || 'NONE'; b.textContent = text;
            b.setAttribute('aria-pressed', on ? 'true' : 'false');
            b.disabled = !!B.loading;
            b.style.cssText = 'flex:1 1 30%; min-height:40px; padding:2px 6px; border-radius:10px; font-size:12px; font-weight:bold; cursor:pointer; ' + (light ? 'color:#0f172a;' : 'color:#f8fafc; text-shadow:0 1px 2px rgba(0,0,0,0.9);') + ' border:2px solid ' + (on ? '#facc15' : 'rgba(148,163,184,0.25)') + '; background:' + (bg || '#1e293b') + ';';
            b.onclick = fn;
            row.appendChild(b);
        };
        const top = document.createElement('div'), back = btn('← ' + tr('bd_side_back', 'Hela omgivningen'), function () { B.edge = null; refresh(); }, 'min-height:40px; font-size:13px;'), nm = document.createElement('b');
        top.style.cssText = 'width:100%; display:flex; align-items:center; gap:10px; color:#f1f5f9;';
        nm.textContent = tr({ N: 'env_surround_north', E: 'env_surround_east', S: 'env_surround_south', W: 'env_surround_west' }[side], side);
        top.appendChild(back); top.appendChild(nm); box.appendChild(top);
        const gr = group(tr('bd_side_ground', 'Mark'));
        EDGE_CHOICES.forEach(function (key) { choice(gr, 'ground', key, edgeLabel(key), cfg[side] === key, function () { setEdge(side, key); }, edgeRgb(key)); });
        // the same choices as the select in the panel (its words are translated already)
        const SV = root.SurroundVeg, sel = document.getElementById('veg-' + side);
        if (SV && SV.setSide && sel) {
            const vr = group(tr('bd_side_veg', 'Skog')), now = SV.config().sides[side] || 'AUTO';
            Array.prototype.forEach.call(sel.options, function (o) { choice(vr, 'veg', o.value, o.textContent, o.value === now, function () { SV.setSide(side, o.value); refresh(); }); });
        }
        const mr = group(tr('bd_side_range', 'Berg')), here = rangesOn(side)[0], types = Object.keys(root.ASSET_REGISTRY || {}).filter(function (t) { return isRange(t) && fitsHere(reg(t)); });
        choice(mr, 'range', '', '❌ ' + tr('bd_none', 'Inget'), !here, function () { setSideRange(side, null); });
        types.forEach(function (t) {
            const d = reg(t);
            choice(mr, 'range', t, (B.loading === 'range:' + t ? '⏳ ' : (d.icon || '🏔️') + ' ') + rangeName(d), !!here && here.type === t, function () { setSideRange(side, t); });
        });
    }
    // "Bergskedja: Alperna (målad)" is the library's name; the choice under the heading Berg only needs "Alperna"
    function rangeName(d) { return String(d.name || '').replace(/^[^:]*:\s*/, '').replace(/\s*\([^)]*\)\s*$/, '') || tr('bd_mountain', 'Berg'); }
    function setEdge(side, key) {
        if (typeof root.surroundSideChanged !== 'function') return;
        root.surroundSideChanged(side, key);   // one undo step; saved on every hole of the plate, and the scene recoloured (arcade.html)
        B.surround = surroundPicture();
        refresh();
    }

    // ---- editing -------------------------------------------------------------------------------------------
    // Undo and redo rebuild every placed object, so a selection can point at one that no longer exists
    function dropStaleSelection() {
        if (B && B.sel && (root.placedTrees || []).indexOf(B.sel) < 0) { B.sel = null; B.drag = null; }
    }
    function undoPoint() { if (typeof root.saveUndoState === 'function') root.saveUndoState(); }
    let saveTimer = 0;
    function persist() {
        clearTimeout(saveTimer);
        root._editRev = (root._editRev || 0) + 1;   // the change counts now, not when it is saved: a publish may come between
        if (root.SurroundVeg && root.SurroundVeg.figuresChanged) root.SurroundVeg.figuresChanged();   // the forest makes room for a mountain (and closes after one)
        saveTimer = setTimeout(function () { if (typeof root.saveLevel === 'function') root.saveLevel(false, true); refreshFog(); }, 400);
    }
    function groundAt(x, z) {
        const half = plateHalf();
        if (root.outsideGround && root.outsideGround(x, z) !== null) return root.outsideGround(x, z);
        if (Math.abs(x) > half || Math.abs(z) > half || !root.localGetTerrainAt) return 0;
        const s = root.localGetTerrainAt(x, -z);
        return s && typeof s.z === 'number' ? s.z : 0;
    }
    function rebuild(type) { if (root.PlacedObjects) root.PlacedObjects.rebuild(type); }
    function create(type, x, z, scale, rot, defer) {
        const d = reg(type), list = root.placedTrees;
        // the brightness multiplier as the catalogue sets it (arcade-library.js placeBrightnessOf): a built-in's or a cloud asset's registry
        // `brightness` is a boost on the material, not a multiplier (as one it drew the painted ranges, brightness 0, black)
        const bright = typeof root.placeBrightnessOf === 'function' ? root.placeBrightnessOf(type) : 1.0;
        root.PlacedObjects.create(type, x, z, scale, rot, '#ffffff', '#ffffff', d && d.yOffset !== undefined ? d.yOffset : 0, bright, !!defer, 0, 0);
        return list[list.length - 1];
    }
    // A mountain range (registry backdropRange: a long band, its front +z in the model) is turned to face the plate's centre, so the side
    // that was painted to be seen is the one seen; any other figure gets a random turn
    function isRange(type) { const d = reg(type); return !!(d && d.backdropRange); }
    function faceIn(x, z) { return Math.atan2(-x, -z); }
    // open ground in front of a range's foot: just beyond the surrounding forest (arcade-surround-veg.js: 20 m gap + its depth), so the
    // trees stand before the foothills and not inside them
    function rangeGap() {
        const c = root.SurroundVeg && root.SurroundVeg.config ? root.SurroundVeg.config() : null;
        return 20 + (c && isFinite(c.depth) ? c.depth : 250) + 10;
    }
    function place(x, z) {
        undoPoint();
        const o = create(B.shelfType, x, z, 1, isRange(B.shelfType) ? faceIn(x, z) : Math.random() * Math.PI * 2, false);
        B.sel = o;
        rangeByHand(o);
        persist();
        return o;
    }
    function remove(o) {
        const i = root.placedTrees.indexOf(o);
        if (i < 0) return;
        undoPoint();
        rangeByHand(o);
        root.placedTrees.splice(i, 1);
        rebuild(o.type);
        if (B.sel === o) B.sel = null;
        persist();
    }
    function change(fn) {
        dropStaleSelection();
        if (!B || !B.sel) return;
        undoPoint();
        fn(B.sel);
        rebuild(B.sel.type);
        persist();
        warnIfCovering(B.sel);
        refresh();
    }
    // A range on side k (0 E, 1 S, 2 W, 3 N: the angle k * 90 degrees), facing the plate, scaled 0.9-1.1, its whole outline (its edges in
    // steps of at most 20 m: a long straight edge can cross the plate between two corners that both clear it) clear of the plate by
    // rangeGap: the foot just beyond the forest. Added without a rebuild (the caller rebuilds once).
    function placeRange(type, fp, k) {
        const half = plateHalf(), limit = VIEW * 0.95, gap = rangeGap();
        function gapAt(x, z) { return Math.hypot(Math.max(0, Math.abs(x) - half), Math.max(0, Math.abs(z) - half)); }
        const ang = k * Math.PI / 2 + (Math.random() - 0.5) * 0.12, ux = Math.cos(ang), uz = Math.sin(ang);
        const rot = faceIn(ux, uz), sc = 0.9 + Math.random() * 0.2, hull = outlineFor(fp, rot, 0, 0).hull;
        const pts = [];
        hull.forEach(function (p, i) {
            const q = hull[(i + 1) % hull.length], n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) * sc / 20));
            for (let j = 0; j < n; j++) pts.push([p[0] + (q[0] - p[0]) * j / n, p[1] + (q[1] - p[1]) * j / n]);
        });
        let lo = 0, hi = limit * 2;
        for (let i = 0; i < 40; i++) {
            const mid = (lo + hi) / 2;
            if (pts.every(function (p) { return gapAt(ux * mid + sc * p[0], uz * mid + sc * p[1]) >= gap; })) hi = mid; else lo = mid;
        }
        return create(type, ux * hi, uz * hi, sc, rot, true);
    }
    // ---- waiting for models ----
    // Only the last request of its kind counts. set: the whole surrounding (a new course's, or a ready-made one tapped on the map); side: the
    // mountain of one side. Another surrounding, or the course being cleared, drops both; a side only takes its own place out of a
    // surrounding still on its way (byHand)
    const jobs = { set: 0, side: 0 };
    // The sides whose mountain was chosen, placed, moved or removed by hand since the page opened. A new course's own mountains come late (the
    // library can take 10 s, their models longer) and leave these sides alone, also when the change came before they were asked for
    const byHand = {};
    function handsOn(sides) {
        sides.forEach(function (k) { if (k) byHand[k] = true; });
        const c = (root.surroundConfig || {}).coming;
        if (c && sides.some(function (k) { return c[k]; })) { const left = Object.assign({}, c); sides.forEach(function (k) { delete left[k]; }); keepComing(left); }
    }
    function rangeByHand(o) { if (o && isRange(o.type) && outsidePlate(o)) { handsOn([sideOf(o)]); markCustom(); } }
    // The mountains are no longer the ready-made surrounding's: on the holes too (they are what is saved, and read back)
    function onConfig(fn) { [root.surroundConfig].concat((root.courseHoles || []).map(function (h) { return h && h.surroundConfig; })).forEach(function (c) { if (c) fn(c); }); }
    function markCustom() { onConfig(function (c) { c.set = 'custom'; }); }
    // surroundConfig.coming: { N: type, ... }, the mountains of the ready-made surrounding that do not stand there yet. Saved with the
    // course, so a page closed or reloaded before their models came asks for them again (resumeRanges) instead of losing them
    function keepComing(sides) {
        const left = {};
        SIDES.forEach(function (k) { if (sides && sides[k]) left[k] = sides[k]; });
        onConfig(function (c) { if (Object.keys(left).length) c.coming = Object.assign({}, left); else delete c.coming; });
    }
    // The sides whose mountain should be there but is neither standing nor on its way
    function missingRanges() {
        const c = (root.surroundConfig || {}).coming;
        return c && !root._rangesComing ? SIDES.filter(function (k) { return c[k] && !rangesOn(k).length; }) : [];
    }
    let pick = null;   // the ready-made surrounding on its way: { lost: the mountains it took the place of, hands: byHand before it }
    function cancelJobs() { jobs.set++; jobs.side++; pick = null; root._rangesComing = null; if (B) B.loading = null; }
    // root._rangesComing: the sides ({ N: type, ... }) a new course gets its mountains on, from when it is made until they stand there
    // (arcade-load.js). The map of the holes counts them already: what it shows, and where hole 1 starts, does not depend on when it opens
    function comingOn(side) { return !!(root._rangesComing && root._rangesComing[side] && !byHand[side]); }
    // the map of the holes shows the surrounding too. how: 'start' (a new course's own mountains are here) or 'pick'; was: viewSig() before
    function tellMap(how, was) { const M = root.HoleBlueprint; if (M && M.surroundChanged) M.surroundChanged(how, was); }
    // Calls done(ready types as { type: true }) when every type's model has loaded (its outline decides how far out a figure stands), or
    // after a minute without the ones that did not
    function whenLoaded(kind, types, done) {
        const mine = ++jobs[kind], t0 = Date.now();
        (function look() {
            if (mine !== jobs[kind]) return;
            const ready = {};
            types.forEach(function (t) { if (footprintOf(t)) ready[t] = true; });
            if (types.every(function (t) { return ready[t]; }) || Date.now() - t0 > CHECK_WAIT_MS) { done(ready); return; }
            setTimeout(look, 300);
        })();
    }
    const RANGE_ANGLE = { E: 0, S: 1, W: 2, N: 3 };
    function putRanges(sides, ready) {
        const placed = [], types = {};
        SIDES.forEach(function (k) {
            const type = sides && sides[k];
            if (!type || !reg(type) || !ready[type]) return;
            placed.push(placeRange(type, footprintOf(type), RANGE_ANGLE[k]));
            types[type] = 1;
        });
        Object.keys(types).forEach(rebuild);
        return placed;
    }
    // The ranges standing round the plate: on one side, or all of them
    function sideOf(o) { return root.SurroundVeg && root.SurroundVeg.sideAt ? root.SurroundVeg.sideAt(o.x, o.z) : null; }
    function rangesOn(side) { return (root.placedTrees || []).filter(function (o) { return o && isRange(o.type) && outsidePlate(o) && (!side || sideOf(o) === side); }); }
    function takeAway(list) {
        const types = {};
        list.forEach(function (o) { const i = root.placedTrees.indexOf(o); if (i >= 0) { root.placedTrees.splice(i, 1); types[o.type] = 1; } });
        Object.keys(types).forEach(rebuild);
        return list.length;
    }
    // Ranges round a new course (arcade-load.js, the surrounding picked for it): sides = { N: type, E: type, ... } (a side left out gets none).
    // They belong to how the course starts: no undo step, and the steps taken while the models loaded get them too. done(placed) at the end.
    function surroundWithRanges(sides, done) {
        const free = function (k) { return !byHand[k]; };
        if (!SIDES.some(free)) { root._rangesComing = null; if (done) done([]); return; }   // all chosen by hand already, or a ready-made surrounding tapped on the map
        const types = SIDES.filter(free).map(function (k) { return sides && sides[k]; }).filter(function (t, i, all) { return t && reg(t) && all.indexOf(t) === i; });
        const old = rangesOn(null);   // a plate from Admin may bring mountains of its own: the surrounding picked for it replaces them
        whenLoaded('set', types, function (ready) {
            const now = {}, was = viewSig();
            root._rangesComing = null;
            keepComing(null);
            SIDES.filter(free).forEach(function (k) { if (sides && sides[k]) now[k] = sides[k]; });
            takeAway(old.filter(function (o) { return root.placedTrees.indexOf(o) >= 0 && free(sideOf(o)); }));
            const placed = putRanges(now, ready), left = stillOut(now, ready);
            keepComing(left);
            settle(placed, was);
            if (done) done(placed);
            if (Object.keys(left).length) tell(tr('bd_ranges_late', '⏳ Bergen laddar långsamt. De ställs ut när de har kommit.'));
            lateRanges(now, ready, 4);
        });
    }
    function settle(placed, was) {
        if (placed.length && typeof root.addTreesToHistory === 'function') root.addTreesToHistory(placed);
        refreshFog();
        if (placed.length && typeof root.saveLevel === 'function') root.saveLevel(false, true);
        if (B) refresh();
        tellMap('start', was);
    }
    // The mountains whose models took more than the minute (a slow connection): they come when they are here, on a side that still has none and
    // was not touched by hand meanwhile, for `tries` minutes more. Another surrounding, or the course being cleared, drops them (jobs)
    function stillOut(sides, ready) {
        const left = {};
        SIDES.forEach(function (k) { if (sides[k] && reg(sides[k]) && !ready[sides[k]] && !byHand[k]) left[k] = sides[k]; });
        return left;
    }
    function lateRanges(sides, ready, tries) {
        const left = stillOut(sides, ready);
        const types = SIDES.map(function (k) { return left[k]; }).filter(function (t, i, all) { return t && all.indexOf(t) === i; });
        if (!types.length) return;
        if (tries <= 0) { tell(tr('bd_ranges_failed', '⚠️ Bergen gick inte att ladda. Välj omgivningen igen för att försöka på nytt.')); return; }
        whenLoaded('set', types, function (here) {
            const was = viewSig(), now = {};
            root._rangesComing = null;
            SIDES.forEach(function (k) { if (left[k] && !byHand[k] && !rangesOn(k).length) now[k] = left[k]; });
            const placed = putRanges(now, here);
            keepComing(stillOut(now, here));
            if (placed.length) settle(placed, was);
            lateRanges(now, here, tries - 1);
        });
    }
    // A course opened again whose mountains had not come when it was closed (surroundConfig.coming): they are asked for, on the sides that
    // are still empty. The library comes first (its own mountains may be among them): up to 10 s
    function resumeRanges(tries) {
        const c = (root.surroundConfig || {}).coming;
        if (!c) return;
        const left = {};
        SIDES.forEach(function (k) { if (c[k] && !byHand[k] && !rangesOn(k).length) left[k] = c[k]; });
        if (!Object.keys(left).length) { keepComing(null); return; }
        root._rangesComing = left;
        if (root._cloudAssetsState === 'loading' && (tries || 0) < 50) { setTimeout(function () { if (root._rangesComing === left) resumeRanges((tries || 0) + 1); }, 200); return; }
        lateRanges(left, {}, 4);
    }
    // A message where the builder is looking: the map of the holes, this map, or the scene
    function tell(text) {
        const M = root.HoleBlueprint;
        if (M && M.note && M.note(text)) return;
        if (B) say(text); else toast(text, '#f59e0b');
    }
    // A ready-made surrounding (surround-presets.js) on the course: the four sides, what grows there and the mountains, in place of the ones
    // before, as one undo step. Nothing changes until the models are here, so the step is never taken half-way. Figures of the builder's
    // own (boats, houses, single peaks) stay. done(true / false). quiet: whoever asked tells how it went
    function applyPreset(id, done, quiet) {
        const SP = root.SurroundPresets, plan = SP && SP.plan(id, {});
        if (!plan) { if (done) done(false); return; }
        const types = SIDES.map(function (k) { return plan.ranges[k]; }).filter(function (t, i, all) { return t && all.indexOf(t) === i; });
        const lost = root._rangesComing || (pick && pick.lost) || null, hands = pick ? pick.hands : Object.assign({}, byHand);
        cancelJobs();
        pick = { lost: lost, hands: hands };
        handsOn(SIDES);
        if (B) { B.loading = id; refresh(); }
        whenLoaded('set', types, function (ready) {
            pick = null;
            if (B) B.loading = null;
            undoPoint();
            root.setSurround(plan.sides, id, plan.land);
            const out = {};
            SIDES.forEach(function (k) { if (plan.ranges[k] && !ready[plan.ranges[k]]) out[k] = plan.ranges[k]; });
            keepComing(out);   // (asked for again when the course is opened)
            if (root.SurroundVeg) root.SurroundVeg.setSides(plan.veg);
            root._surroundTouched = true;
            takeAway(rangesOn(null));
            putRanges(plan.ranges, ready);
            persist();
            const missing = types.filter(function (t) { return !ready[t]; }).length, nm = presetName(SP.get(id));
            const msg = missing ? tr('bd_set_partly', '⚠️ {s} är på plats, men bergen gick inte att ladda. Tryck igen för att försöka på nytt.') : tr('bd_set_done', '✓ {s} är på plats. Ångra tar tillbaka det som var.');
            if (B) { dropStaleSelection(); B.surround = surroundPicture(); say(msg.replace('{s}', nm)); refresh(); }
            else if (!quiet) toast(msg.replace('{s}', nm), missing ? '#f59e0b' : '#4ade80');
            tellMap('pick');
            if (done) done(!missing);
        });
    }
    // Another plate's ranges in place of the ones here (collection-build.js): as saved ({ type, x, z, s, r, ... }) or as they stood ({ scale })
    function takeOverRanges(list) {
        const was = viewSig(), old = root.placedTrees.length, types = {};
        takeAway(rangesOn(null));
        const from = root.placedTrees.length;
        list.forEach(function (t) {
            if (!reg(t.type)) return;
            if (t.scale !== undefined) root.placedTrees.push(Object.assign({}, t));
            else root.createTree(t.type, t.x, t.z, t.s, t.r, t.c, t.tc, t.yOffset || 0, t.brightness !== undefined ? t.brightness : 1.0, true, t.tilt, t.roll);
            types[t.type] = 1;
        });
        Object.keys(types).forEach(rebuild);
        const placed = root.placedTrees.slice(from);
        if (placed.length || from !== old) settle(placed, was);
        return placed.length;
    }
    // Never mind the ready-made surrounding whose mountains are still loading: what is there stays. The mountains a new course was waiting for
    // when it was tapped are asked for again
    function cancelPick() {
        const p = pick;
        if (!p) return;
        cancelJobs();
        SIDES.forEach(function (k) { if (p.hands[k]) byHand[k] = true; else delete byHand[k]; });
        if (p.lost) { root._rangesComing = p.lost; surroundWithRanges(p.lost); }
    }
    // The whole surrounding as it is now, to bring back later (the undo of the map of the holes): the four sides, what grows there and the
    // ranges. sig tells two of them apart
    function view() {
        const v = { cfg: Object.assign({}, root.surroundConfig), veg: root.SurroundVeg ? root.SurroundVeg.config() : null, ranges: rangesOn(null).map(function (o) { return Object.assign({}, o); }), coming: !!root._rangesComing };
        v.sig = JSON.stringify([SIDES.map(function (k) { return v.cfg[k]; }), v.cfg.set || '', v.cfg.blend || 0, v.veg, v.coming, v.ranges.map(function (o) { return [o.type, Math.round(o.x), Math.round(o.z), o.scale, o.rot]; })]);
        return v;
    }
    function viewSig() { return view().sig; }
    // Puts a view() back, as one step of the course's own undo
    function setView(v) {
        const types = {}, SP = root.SurroundPresets;
        undoPoint();
        cancelJobs();
        takeAway(rangesOn(null));
        v.ranges.forEach(function (o) { root.placedTrees.push(Object.assign({}, o)); types[o.type] = 1; });
        Object.keys(types).forEach(rebuild);
        (root.courseHoles || []).forEach(function (h) { if (!h) return; h.surroundConfig = Object.assign({}, v.cfg); if (v.veg) h.surroundVeg = JSON.parse(JSON.stringify(v.veg)); });
        if (typeof root.restoreSurrounding === 'function') root.restoreSurrounding();
        handsOn(SIDES);
        persist();
        // back to a new course whose mountains had not come yet: they are asked for again
        const plan = v.coming && SP ? SP.plan(v.cfg.set, {}) : null;
        if (plan) { SIDES.forEach(function (k) { delete byHand[k]; }); root._rangesComing = plan.ranges; surroundWithRanges(plan.ranges); }
    }
    // The mountain on one side: `type` in place of whatever range stands there, or none (null). One undo step
    function setSideRange(side, type, done) {
        if (B) { B.loading = type ? 'range:' + type : null; refresh(); }
        handsOn([side]);
        whenLoaded('side', type ? [type] : [], function (ready) {
            if (B) B.loading = null;
            if (type && !ready[type]) { if (B) { say(tr('bd_load_failed', '⚠️ Figuren gick inte att ladda. Försök igen.')); refresh(); } if (done) done(false); return; }
            undoPoint();
            takeAway(rangesOn(side));
            if (type) { const s = {}; s[side] = type; putRanges(s, ready); }
            root.surroundConfig.set = 'custom';
            root._surroundTouched = true;
            if (typeof root.updateSurroundColors === 'function') root.updateSurroundColors();   // keeps the setting on the holes
            persist();
            if (B) { dropStaleSelection(); refresh(); }
            if (done) done(true);
        });
    }
    // How much there is to look at on each side (0-3): mountains, then the sea or the hazy horizon. startSide: where hole 1 starts from
    function viewOf() {
        const c = root.surroundConfig || {}, v = {};
        SIDES.forEach(function (s) { v[s] = (c[s] === 'oceanColor' || c[s] === 'horizonColor' || c[s] === 'waterColor') ? 1 : 0; });
        rangesOn(null).forEach(function (o) { const s = sideOf(o); if (s) v[s] = 3; });
        SIDES.forEach(function (s) { if (comingOn(s)) v[s] = 3; });
        return v;
    }
    function startSide() { return root.SurroundPresets ? root.SurroundPresets.startSide(viewOf()) : null; }

    // Place figures evenly around the plate with open ground between plate and figure
    // `job` is only passed by ring's own retries: it pins the figure that was asked for, and B.ringJob lets one request wait at a time
    function ring(job) {
        if (!job && B.ringJob) return;   // already waiting for a model to load: another tap must not queue a second ring
        const type = job ? job.type : (B.shelfType || (B.sel && B.sel.type));
        const d = type && reg(type);
        if (!d) { B.ringJob = null; toast(tr('bd_pick_first', 'Välj först en figur i hyllan.'), '#f59e0b'); return; }
        // the real size is only known once the model has loaded: wait for it rather than lay out a guess. Keep waiting while it is still
        // LOADING (at most a minute); if the load has plainly failed, give up after ~10 s and use the rough guess
        const ready = footprintOf(type);   // (this may start a retry, so read the loading state only after it)
        const stillLoading = root.customModels && root.customModels[type] === 'LOADING';
        if (!ready && !(job && (job.waited >= 120 || (job.waited >= 20 && !stillLoading)))) {
            job = job || { type: type, waited: 0 };
            job.waited++;
            B.ringJob = job;
            say(tr('bd_loading', 'Laddar figuren…'));
            const mine = B;
            setTimeout(function () { if (B === mine && B.ringJob === job) ring(job); }, 500);
            return;
        }
        B.ringJob = null;
        undoPoint();
        const H = d.targetHeight || 10, half = plateHalf(), a0 = Math.random() * Math.PI * 2, limit = VIEW * 0.95;
        const fp = footprintOf(type), unitR = fp ? fp.reach : 0.6 * H;   // reach of one figure at scale 1, whatever way it is turned
        // distance from the plate square (not from its centre) to a point at distance t along the direction (ux, uz)
        function gapAt(t, ux, uz) { return Math.hypot(Math.max(0, Math.abs(ux * t) - half), Math.max(0, Math.abs(uz * t) - half)); }
        const placed = [];
        // laid out in place of the ones already round the plate: every range for a range, else the figures of this kind (a second tap used
        // to put a new ring on top of the first)
        if (isRange(type)) { handsOn(SIDES); markCustom(); }
        const before = takeAway(isRange(type) ? rangesOn(null) : root.placedTrees.filter(function (o) { return o && o.type === type && outsidePlate(o); }));
        if (isRange(type) && fp) {
            // ranges: one on each side (N, E, S, W), facing the plate, their foot just beyond the forest; a range is 1.5 km and more long,
            // so four of them close the horizon (eight would pile into each other)
            for (let k = 0; k < 4; k++) placed.push(placeRange(type, fp, k));
        }
        for (let k = 0; k < (placed.length ? 0 : RING_COUNT); k++) {
            const ang = a0 + k * 2 * Math.PI / RING_COUNT + (Math.random() - 0.5) * 0.25, ux = Math.cos(ang), uz = Math.sin(ang);
            let sc = 0.8 + Math.random() * 0.4, R = unitR * sc, dist = 0;
            // push the centre out until the figure's whole reach clears the plate by RING_GAP; shrink it if that goes off the map
            for (let tries = 0; tries < 14; tries++) {
                let lo = 0, hi = limit * 2;
                for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (gapAt(mid, ux, uz) >= R + RING_GAP) hi = mid; else lo = mid; }
                dist = hi;
                if (dist + R <= limit || R <= 10) break;
                sc *= 0.85; R = unitR * sc;
            }
            placed.push(create(type, ux * dist, uz * dist, sc, Math.random() * Math.PI * 2, true));
        }
        rebuild(type);
        if (!fp) placed.forEach(function (o) { warnIfCovering(o); });   // laid out from a guess: check again once the real outline exists
        B.sel = null;
        persist();
        say((before ? tr('bd_ring_replaced', '{n} figurer utlagda runt banan i stället för de {m} som stod där.').replace('{m}', before)
            : tr('bd_ring_done', '{n} figurer utlagda runt banan. Flytta dem som du vill.')).replace('{n}', placed.length));
        refresh();
    }

    // A figure placed before its model has loaded is only checked against a rough guess, so it is checked again once its real outline exists.
    // The queue is not part of the map's state: tapping Done before a slow model arrives must not drop the warning.
    // Entries are { o, type, x, z, since }: undo/redo rebuild placedTrees with new objects, so a queued figure is looked up again by its
    // type and spot when its own object is gone.
    function warnIfCovering(o, since) {
        if (!o || heightOf(o) < BACKDROP_MIN) return;
        if (!footprintOf(o.type)) {
            // wall-clock budget, since both the map's and the module's timer call this
            const t0 = since || Date.now(), queued = pendingChecks.filter(function (e) { return e.o === o; })[0];
            if (queued) { queued.x = o.x; queued.z = o.z; }   // moved again while waiting: undo/redo must look for it where it is now
            else if (Date.now() - t0 <= CHECK_WAIT_MS) pendingChecks.push({ o: o, type: o.type, x: o.x, z: o.z, since: t0 });   // after that the model is taken as unloadable
            return;
        }
        pendingChecks = pendingChecks.filter(function (e) { return e.o !== o; });
        if (coversPlate(o)) toast(tr('bd_covers', '⚠️ Figurens bas ligger över banan. Flytta den längre ut eller gör den mindre.'), '#ef4444');
    }
    function recheckLoaded() {
        if (!pendingChecks.length) return;
        const waiting = pendingChecks, list = root.placedTrees || [];
        pendingChecks = [];
        waiting.forEach(function (e) {
            let o = e.o;
            if (list.indexOf(o) < 0) {   // removed, or replaced by undo/redo: take the equivalent figure if one is still there
                o = list.find(function (t) { return t && t.type === e.type && Math.abs(t.x - e.x) < 0.01 && Math.abs(t.z - e.z) < 0.01; });
            }
            if (o) warnIfCovering(o, e.since);   // asks again if the model is still not there
        });
    }

    // ---- pointer handling ----------------------------------------------------------------------------------
    function toWorld(e) {
        const r = B.canvas.getBoundingClientRect();
        const px = (e.clientX - r.left) * (B.C / r.width), py = (e.clientY - r.top) * (B.C / r.height);
        const w = B.zoom ? B.zoom.toWorld(px, py) : { x: px / B.C * 2 * VIEW - VIEW, z: py / B.C * 2 * VIEW - VIEW };
        return { px: px, py: py, x: w.x, z: w.z };
    }
    function hit(p) {
        const list = mapObjects();
        for (let i = list.length - 1; i >= 0; i--) {
            const o = list[i], poly = outlineOf(o);
            // inside the drawn outline, or near the centre (so a thin figure can still be grabbed)
            if (poly ? (pointInPoly(p.x, p.z, poly) || Math.hypot(p.px - cx(o.x), p.py - cz(o.z)) <= minPickPx())
                     : Math.hypot(p.px - cx(o.x), p.py - cz(o.z)) <= Math.max(minPickPx(), mToPx(radiusOf(o)))) return o;
        }
        return null;
    }
    function onDown(e) {
        if (!B) return;
        e.preventDefault();
        // a second finger makes it a pinch / two-finger drag of the map: the first finger's drag stops
        if (B.zoom && B.zoom.pointerDown(e, B.canvas.getBoundingClientRect())) { finishDrag(); return; }
        dropStaleSelection();
        const p = toWorld(e), o = hit(p);
        if (o) {
            B.sel = o; B.shelfType = null;
            // the undo snapshot waits for the first real movement, so merely selecting a figure keeps the redo history
            B.drag = { dx: o.x - p.x, dz: o.z - p.z, px: p.px, py: p.py, snapped: false };
            say(tr('bd_placed', 'Utlagd. Dra i den för att flytta.'));
        } else if (B.shelfType) {
            const n = place(p.x, p.z);
            B.drag = { dx: n.x - p.x, dz: n.z - p.z, snapped: true };
            say(tr('bd_placed', 'Utlagd. Dra i den för att flytta.'));
        } else {
            B.sel = null;
            say(tr('bd_help', ''));
        }
        try { B.canvas.setPointerCapture(e.pointerId); } catch (err) { /* older browsers */ }
        refresh();
    }
    function onMove(e) {
        if (!B) return;
        if (B.zoom && B.zoom.pointerMove(e, B.canvas.getBoundingClientRect())) { e.preventDefault(); return; }
        if (!B.drag || !B.sel) return;
        e.preventDefault();
        const p = toWorld(e), o = B.sel;
        if (!B.drag.snapped) {
            if (B.drag.px !== undefined && Math.hypot(p.px - B.drag.px, p.py - B.drag.py) < 4) return;
            undoPoint();
            B.drag.snapped = true;
        }
        // a range that faced the plate keeps facing it as it is dragged round (one turned by hand with the turn buttons keeps its turn)
        const d0 = isRange(o.type) ? Math.atan2(Math.sin((o.rot || 0) - faceIn(o.x, o.z)), Math.cos((o.rot || 0) - faceIn(o.x, o.z))) : 1;
        o.x = clamp(p.x + B.drag.dx, -VIEW, VIEW); o.z = clamp(p.z + B.drag.dz, -VIEW, VIEW);
        if (Math.abs(d0) < 0.05) o.rot = faceIn(o.x, o.z);
        o.y = groundAt(o.x, o.z);
        if (!B.raf) B.raf = requestAnimationFrame(function () {
            if (!B) return;
            B.raf = 0;
            if (B.sel) rebuild(B.sel.type);
            draw();
        });
    }
    // End a figure drag: a figure that moved is rebuilt, saved and checked against the course (also when a pinch interrupts the drag)
    function finishDrag() {
        if (!B || !B.drag) return;
        const moved = B.drag.snapped;
        B.drag = null;
        if (moved && B.sel) { rangeByHand(B.sel); rebuild(B.sel.type); persist(); }
        warnIfCovering(B.sel);
        refresh();
    }
    function onUp(e) {
        if (!B) return;
        if (e && B.zoom && B.zoom.pointerUp(e)) { B.drag = null; return; }
        finishDrag();
    }

    // Terrain, holes and surround colours may have changed (undo/redo): take the pictures again
    function resnap() {
        if (!B) return;
        const HG = root.HoleGenerator;
        let others = null;
        try { others = HG && HG.otherHoles ? HG.otherHoles(root.courseHoles, -1) : null; } catch (err) { others = null; }
        B.others = others;
        // undo/redo restore the saved surround on the holes; bring the live setting, the dropdowns and the scene in line
        if (typeof root.restoreSurrounding === 'function') root.restoreSurrounding();
        B.surround = surroundPicture();
        if (root.CourseMap) B.plate = root.CourseMap.renderTerrain(plateHalf());
        // undo/redo may have emptied (or filled) a hole: the Hål tab is on only while there is an empty hole to plan
        if (root.CourseMap && B.dom.tabs && B.dom.tabs.parentNode) {
            const t = root.CourseMap.mapTabs('surround');
            B.dom.tabs.parentNode.replaceChild(t, B.dom.tabs);
            B.dom.tabs = t;
        }
        dropStaleSelection();
        refresh();
    }

    function history_(redo) {
        const fn = redo ? root.performRedo : root.performUndo;
        if (B.loading) cancelJobs();   // a surrounding tapped and still loading its mountains is given up: it would land on top of what was taken back
        if (typeof fn === 'function') fn();
        setTimeout(resnap, 500);
        refresh();
    }

    // ---- open / close --------------------------------------------------------------------------------------
    function btn(label, onclick, extra) {
        const b = document.createElement('button');
        b.type = 'button'; b.innerHTML = label; b.onclick = onclick;
        b.style.cssText = 'min-height:40px; min-width:40px; padding:0 8px; border:none; border-radius:10px; font-weight:bold; font-size:14px; white-space:nowrap; cursor:pointer; background:#1e293b; color:#e2e8f0;' + (extra || '');
        return b;
    }
    function close() {
        if (!B) return;
        const el = B.dom.overlay;
        window.removeEventListener('keydown', B.keyHandler, true);
        cancelAnimationFrame(B.raf); clearInterval(B.timer);
        if (B.shell) B.shell.destroy();
        B = null;
        el.remove();
        root._pause3D = false;
        refreshFog();
    }
    function open() {
        if (!root.PlacedObjects || !root.ASSET_REGISTRY || !root.CourseMap) return;
        if (root.CourseWorlds && root.CourseWorlds.locked()) return;   // a ready-made world's own surroundings
        if (B) close();
        if (root.HoleBlueprint && root.HoleBlueprint.close) root.HoleBlueprint.close(false, true, true);   // a plan on the map is kept
        // the window (course-map.js shell): the map and Klar always on screen, the choices in a panel under or beside the map
        const canvas = document.createElement('canvas');
        const shell = root.CourseMap.shell({ id: 'bd-overlay', canvas: canvas, cursor: 'crosshair', onResize: function (c, d) { if (B) { B.C = c; B.dpr = d; if (B.zoom) B.zoom.resize(c); } } });
        const C = shell.C, dpr = shell.dpr, overlay = shell.overlay, wrap = shell.wrap;
        const head = document.createElement('div');
        head.style.cssText = 'display:flex; align-items:center; justify-content:space-between; gap:8px; color:#f1f5f9;';
        // the tabs that join this map with the blueprint map (course-map.js); the help gets a row of its own below
        const tabs = root.CourseMap.mapTabs('surround');
        head.appendChild(tabs);
        const status = document.createElement('div');
        // two lines, always the same height: the map does not move when the message changes
        status.style.cssText = 'height:32px; overflow:hidden; text-align:left; font-size:12px; color:#94a3b8; line-height:16px;';
        status.setAttribute('role', 'status');
        status.textContent = tr('bd_help', 'Välj en omgivning, eller tryck på N, Ö, S eller V på kartan för att ändra en sida.');
        const x = btn('✕', close, 'min-width:44px; min-height:44px;');
        x.setAttribute('aria-label', tr('bd_done', 'Klar'));
        head.appendChild(x);

        const heading = function (text) { const h = document.createElement('div'); h.textContent = text; h.style.cssText = 'color:#94a3b8; font-size:12px; font-weight:bold;'; return h; };
        const presetBox = document.createElement('div');
        presetBox.style.cssText = 'display:flex; flex-direction:column; gap:4px;';
        const presets = document.createElement('div');
        presets.style.cssText = 'display:grid; grid-template-columns:repeat(3, minmax(0, 1fr)); gap:6px;';
        presetBox.appendChild(heading(tr('bd_sets', 'Färdiga omgivningar'))); presetBox.appendChild(presets);

        const filters = document.createElement('div');
        filters.style.cssText = 'display:flex; gap:6px; align-items:center;';
        const bigBtn = btn(tr('bd_big', 'Stora'), function () { B.showAll = false; refresh(); }, 'min-height:32px; font-size:12px;');
        const allBtn = btn(tr('bd_all', 'Alla'), function () { B.showAll = true; refresh(); }, 'min-height:32px; font-size:12px;');
        filters.appendChild(bigBtn); filters.appendChild(allBtn);
        const ring_ = btn(tr('bd_ring', '🔁 Runt om hela'), function () { ring(); }, 'flex:1; min-height:32px; font-size:12px; background:#7c2d12; color:#fff;');
        filters.appendChild(ring_);

        const shelf = document.createElement('div');
        shelf.style.cssText = 'display:flex; gap:6px; overflow-x:auto; padding:2px 0 4px; flex:none; touch-action:pan-x;';

        const row = document.createElement('div');
        row.style.cssText = 'display:flex; gap:4px; align-items:center; justify-content:center;';
        const smaller = btn('➖', function () { change(function (o) { o.scale = Math.max(0.1, (o.scale || 1) / 1.18); }); });
        const bigger = btn('➕', function () { change(function (o) { o.scale = Math.min(8, (o.scale || 1) * 1.18); }); });
        const turnL = btn('⟲', function () { change(function (o) { o.rot = (o.rot || 0) - Math.PI / 12; }); });
        const turnR = btn('⟳', function () { change(function (o) { o.rot = (o.rot || 0) + Math.PI / 12; }); });
        const lower = btn('⬇', function () { change(function (o) { o.yOffset = (o.yOffset || 0) - Math.max(1, Math.round(heightOf(o) * 0.03)); }); });
        const higher = btn('⬆', function () { change(function (o) { o.yOffset = (o.yOffset || 0) + Math.max(1, Math.round(heightOf(o) * 0.03)); }); });
        const del = btn('🗑️', function () { dropStaleSelection(); if (B.sel) { remove(B.sel); refresh(); } });
        smaller.title = tr('bd_smaller', 'Mindre'); bigger.title = tr('bd_bigger', 'Större');
        turnL.title = tr('bd_turn', 'Vrid'); turnR.title = tr('bd_turn', 'Vrid');
        lower.title = tr('bd_lower', 'Sänk ner i marken'); higher.title = tr('bd_higher', 'Höj');
        del.title = tr('bd_delete', 'Ta bort figuren');
        [smaller, bigger, turnL, turnR, lower, higher, del].forEach(function (b) { row.appendChild(b); });
        // a wrong tap is taken back here: Ctrl+Z needs a keyboard
        const undo = btn('↶', function () { history_(false); }, 'min-width:52px; min-height:48px; font-size:18px;'), redo = btn('↷', function () { history_(true); }, 'min-width:52px; min-height:48px; font-size:18px;');
        undo.dataset.role = 'undo'; redo.dataset.role = 'redo';
        undo.title = tr('bd_undo', 'Ångra'); redo.title = tr('bd_redo', 'Gör om');
        undo.setAttribute('aria-label', undo.title); redo.setAttribute('aria-label', redo.title);
        const done = btn('✓ ' + tr('bd_done', 'Klar'), close, 'flex:1; background:linear-gradient(90deg,#16a34a,#22c55e); color:#fff; font-size:16px; min-height:48px;');
        // zoom and pan (course-map.js): pinch / two fingers, the wheel, and +, - and show-all buttons in the corner
        const zoom = root.CourseMap.makeZoom({ half: VIEW, C: C, max: 8, onChange: function () { if (B) { if (B.dom.zoomUi) B.dom.zoomUi.sync(); draw(); } } });
        const zoomUi = root.CourseMap.zoomButtons(wrap, zoom);
        if (zoomUi) { zoomUi.el.style.left = '10px'; zoomUi.el.style.top = '10px'; }
        const edgeChips = {};
        const pos = { N: 'top:8px; left:50%; transform:translateX(-50%);', S: 'bottom:8px; left:50%; transform:translateX(-50%);', W: 'left:8px; top:50%; transform:translateY(-50%);', E: 'right:8px; top:50%; transform:translateY(-50%);' };
        SIDES.forEach(function (side) {
            const chip = document.createElement('button');
            chip.type = 'button';
            chip.style.cssText = 'position:absolute; ' + pos[side] + ' min-width:52px; min-height:40px; padding:0 9px; border-radius:20px; white-space:nowrap; font-size:13px; font-weight:bold; color:#f8fafc; text-shadow:0 1px 2px rgba(0,0,0,0.9); border:2px solid rgba(15,23,42,0.85); cursor:pointer;';
            chip.onclick = function () { B.edge = B.edge === side ? null : side; B.sel = null; B.shelfType = null; refresh(); shell.panel.scrollTop = 0; };
            wrap.appendChild(chip);
            edgeChips[side] = chip;
        });
        const choices = document.createElement('div');
        choices.style.cssText = 'display:none; flex-wrap:wrap; gap:6px; flex:none;';
        const own = document.createElement('div');   // the builder's own figures: boats, houses, single mountains
        own.style.cssText = 'display:flex; flex-direction:column; gap:6px; min-width:0;';
        [heading(tr('bd_own', 'Egna figurer: välj en och tryck på kartan')), filters, shelf, row].forEach(function (el) { own.appendChild(el); });
        [head, status].forEach(function (el) { shell.top.appendChild(el); });
        [presetBox, choices, own].forEach(function (el) { shell.panel.appendChild(el); });
        [undo, redo, done].forEach(function (el) { shell.foot.appendChild(el); });
        // the map covers the whole screen: the 3D scene behind it stops drawing (like the blueprint map)
        root._pause3D = true;
        document.body.appendChild(overlay);

        const HG = root.HoleGenerator;
        let others = null;
        // every hole counts here, the one being edited too (siteEnv leaves the current hole out)
        try { others = HG && HG.otherHoles ? HG.otherHoles(root.courseHoles, -1) : null; } catch (err) { others = null; }
        if (Array.isArray(others)) others = { points: others, polygons: [] };
        B = {
            zoom: zoom,
            shell: shell, loading: null,
            dom: { presetBox: presetBox, presets: presets, own: own, undo: undo, redo: redo, zoomUi: zoomUi, tabs: tabs, edge: edgeChips, choices: choices, overlay: overlay, status: status, shelf: shelf, big: bigBtn, all: allBtn, ring: ring_, bigger: bigger, smaller: smaller, higher: higher, lower: lower, turnL: turnL, turnR: turnR, del: del },
            canvas: canvas, ctx: canvas.getContext('2d'), C: C, dpr: dpr, sel: null, shelfType: null, edge: null, showAll: false, anyBiome: false, drag: null, raf: 0, others: others
        };
        B.surround = surroundPicture();
        B.plate = root.CourseMap ? root.CourseMap.renderTerrain(plateHalf()) : document.createElement('canvas');
        // Ctrl+Z / Ctrl+Y reach the editor's own undo while the map is open; keep the picture in step with it
        B.timer = setInterval(function () { if (!B) return; recheckLoaded(); const had = B.sel; dropStaleSelection(); if (had && !B.sel) refresh(); else draw(); }, 500);
        B.keyHandler = function (e) {
            if (e.ctrlKey || e.metaKey) {
                // undo / redo run here so the map can take a fresh picture of the course afterwards
                if (e.code === 'KeyZ' || e.code === 'KeyY') {
                    e.preventDefault(); e.stopImmediatePropagation();
                    history_(e.code === 'KeyY' || e.shiftKey);
                }
                return;
            }
            if (e.altKey) return;
            if (e.key === 'Escape') close();
            e.stopImmediatePropagation();
        };
        window.addEventListener('keydown', B.keyHandler, true);
        canvas.addEventListener('pointerdown', onDown);
        canvas.addEventListener('pointermove', onMove);
        canvas.addEventListener('pointerup', onUp);
        canvas.addEventListener('pointercancel', onUp);
        canvas.addEventListener('wheel', function (e) { if (B && B.zoom) B.zoom.wheel(e, canvas.getBoundingClientRect()); }, { passive: false });
        refreshEdges();
        refresh();
    }

    root.openBackdropMap = open;
    root.Backdrop = { applyPreset: applyPreset, presetCards: presetCards, presetName: presetName, view: view, viewSig: viewSig, setView: setView, cancelPick: cancelPick, resumeRanges: resumeRanges, takeOverRanges: takeOverRanges, missingRanges: missingRanges, setSideRange: setSideRange, cancelJobs: cancelJobs, rangesOn: rangesOn, obstacles: obstacles, startSide: startSide, viewOf: viewOf, sideInfo: sideInfo, surroundPicture: surroundPicture, surroundWithRanges: surroundWithRanges, warnIfCovering: warnIfCovering, footprint: footprintOf, outline: outlineOf, coversPlate: coversPlate, open: open, close: close, state: function () { return B; }, ring: ring, refresh: refresh, refreshFog: refreshFog };
})(typeof window !== 'undefined' ? window : globalThis);
