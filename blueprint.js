/*
 * Blueprint map: look down on the whole base plate, drag hole sketches to where you want them, then build them.
 * A sketch is the same shape the random generator would build (HoleGenerator.planFor); the map only decides
 * WHERE it stands. Every position is checked live with HoleGenerator.evaluateSite (water, slope, other holes,
 * other sketches, map edge) and a release on a bad spot glides to the closest good one, so the map is never
 * left invalid. Sketch k belongs to hole S.holes[k]: the planned holes come first there, in the order they are played, then the empty ones
 * without a sketch (a hole that joins the plan later goes in at its own place among them, placeOf).
 * The map opens from any hole: with every hole built it is an overview of the course. A tap on a built hole offers to edit it in
 * the builder (the camera flies there). A plan that is not built yet is kept when the map closes (✕, a built hole, "Forma marken
 * här") and comes back when it opens again; its outlines show in the 3D view meanwhile (planMarkers). "Ny bana" suggests another
 * one. Every change of the plan can be undone on the map (trackPlan, stepPlan).
 */
(function (root) {
    'use strict';
    if (typeof document === 'undefined') return;

    const COLORS = { ok: '#4ade80', warn: '#fbbf24', bad: '#f87171' };
    const TAP_PX = 4;                           // canvas px a finger or the mouse may move and still only be a tap
    const WALK_LONG = 150;                      // m from a green to the next tee: longer is flagged on the map
    const NEAR_RINGS = [35, 50, 65, 80, 100, 125, 155, 190, 220];
    const TEE_RINGS = [50, 65, 80, 95, 110, 125, 140, 155, 190, 230, 280, 340];   // round the next hole's tee, when that hole was planned first
    const AHEAD_RINGS = [35, 55, 80, 110];   // m from a candidate green where the next hole's tee is tried (look-ahead)
    const NO_NEXT_ROOM = 400;                // score penalty for a spot that leaves the next hole no room near this green   // m from the previous green where a new hole's tee is looked for first
    let S = null;   // open map state
    let building = null;   // the plan being built (keepOf) while runJobs works through it: the map stays closed until then

    function tr(key, fb) { return (root.t && root.t(key) !== key) ? root.t(key) : fb; }
    function toast(msg, color) { if (typeof root.showBuildToast === 'function') root.showBuildToast(msg, color || '#38bdf8'); }
    function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

    // the map's look (terrain picture, turf, flags, built holes, scale bar) is shared with the backdrop map: course-map.js
    const CM = root.CourseMap;
    function renderTerrain(half) { return CM.renderTerrain(half); }

    // ---- sketches ----------------------------------------------------------------------------------------
    function cur() { return S.sketches[S.sel]; }
    // the number hole i is shown with: on plate 4 of a collection the first hole is hole 10 (window.holeNumber, collection-build.js)
    function holeNumberOf(idx) { return typeof root.holeNumber === 'function' ? root.holeNumber(idx) : idx + 1; }
    function holeNo(i) { return typeof root.holeNumber === 'function' ? root.holeNumber(S.holes[i]) : S.holes[i] + 1; }
    // the other plates of the collection this plate is built for (collection-build.js), or null
    function collectionOthers() { return root.CollectionBuild && root.CollectionBuild.others ? root.CollectionBuild.others() : null; }
    // The par plan of the collection this plate is built for (collection-build.js plateParPlan), around this plate's holes that have
    // a par: parOf { hole index: par }; skip: the index whose par is being chosen. null: no collection (or a real course's).
    function collectionPlan(parOf, skip) {
        const CB = root.CollectionBuild;
        if (!CB || typeof CB.plateParPlan !== 'function') return null;
        const fixed = {};
        Object.keys(parOf || {}).forEach(function (i) { if (Number(i) !== skip) fixed[i] = parOf[i]; });
        const p = CB.plateParPlan(fixed);
        return p && p.plan.length >= p.first - 1 + (root.MAX_HOLES || 3) ? p : null;
    }
    // This plate's holes that have a par now: the planned ones (their sketch's) and the built ones, { hole index: par }
    function plateParsNow() {
        const HG = root.HoleGenerator, all = root.courseHoles || [], out = {};
        const total = Math.min(root.MAX_HOLES || all.length, all.length);
        for (let i = 0; i < total; i++) {
            const k = S ? S.holes.indexOf(i) : -1;
            if (k >= 0 && k < S.sketches.length) out[i] = S.sketches[k].par;
            else if (all[i] && HG && !HG.holeIsEmpty(all[i])) out[i] = all[i].par;
        }
        return out;
    }
    // The base environment plus every OTHER sketch as an obstacle.
    // Neighbours in the round (by hole number, built or sketched) are softer: the previous hole's green may lie
    // HoleGenerator.TEE_NEAR (not CLEARANCE) from this hole's tee boxes, and the next hole's tee boxes that close to this green,
    // so the walk between them can be short
    function makeEnv() {
        const HG = root.HoleGenerator, env = HG.siteEnv(root._hgParts || null, { allowShaping: true });
        // siteEnv leaves out the hole the builder stands on (the one being built); here that hole may be a built one, and is in the way too
        env.others = HG.otherHoles(root.courseHoles, -1);
        env.others = Array.isArray(env.others) ? { points: env.others, polygons: [] } : (env.others || { points: [], polygons: [] });
        return env;
    }
    function envFor(i) {
        const HG = root.HoleGenerator, base = S.baseEnv, idx = S.holes[i];
        const others = HG.neighbourOthers(base.others, idx);
        others.points = others.points.slice(); others.polygons = others.polygons.slice();
        S.sketches.forEach(function (s, j) {
            if (j === i || !s.ev) return;
            const nb = S.holes[j] === idx - 1 ? 'green' : (S.holes[j] === idx + 1 ? 'tee' : null);
            const o = nb ? HG.obstaclesSplit(s.ev.world, nb) : HG.obstaclesOf(s.ev.world);
            o.points.forEach(function (p) { others.points.push(p); });
            o.polygons.forEach(function (p) { others.polygons.push(p); });
            if (nb) others.soft.push({ polygons: o.soft, mine: nb === 'green' ? 'tee' : 'green' });
        });
        return Object.assign({}, base, { others: others });
    }
    // The same, to look for a spot in: one that also lets the other holes keep theirs. Neighbours are not held to quite the same distances from
    // both sides (the fairway's end at a green counts from one of them only), so a spot that is good for hole i could make the hole before it
    // too close, and the finished plan could not be built
    function searchEnv(i) {
        const HG = root.HoleGenerator, env = envFor(i), idx = S.holes[i];
        const placed = S.sketches.map(function (s, j) { return { s: s, hole: S.holes[j] }; }).filter(function (o, j) { return j !== i && o.s.ev && (o.s.ev.ok || o.s.ev.reasons[0] === 'close'); });   // (one that is too close to a hole may be so to this very one)
        env.keeps = function (world) {
            return placed.every(function (o) {
                const part = idx === o.hole - 1 ? 'green' : (idx === o.hole + 1 ? 'tee' : null), w = part ? HG.obstaclesSplit(world, part) : HG.obstaclesOf(world);
                const others = { points: w.points, polygons: w.polygons, soft: part ? [{ polygons: w.soft, mine: part === 'green' ? 'tee' : 'green' }] : [] };
                return HG.evaluateSite(o.s.plan, o.s.origin, o.s.heading, { half: env.half, others: others }).ok;
            });
        };
        return env;
    }
    function evaluate(i) {
        const s = S.sketches[i];
        s.ev = root.HoleGenerator.evaluateSite(s.plan, s.origin, s.heading, envFor(i));
    }
    // Every sketch against every other. Twice: the first ones were checked before the later ones stood there
    function evaluateAll() { for (let k = 0; k < 2; k++) S.sketches.forEach(function (s, i) { evaluate(i); }); }
    // A sketch that moved may have made room for (or taken room from) the others: refresh their cached results
    function revalidateOthers(except) {
        S.sketches.forEach(function (s, j) { if (j !== except && s.ev) evaluate(j); });
    }
    // ---- ponds (hole-pond.js) ----
    // The pond of each sketch that asks for one (sketch.shape.pond: 'GREEN' | 'SIDE'), as { kind, points }, or null where there is no room.
    // Found together, in order: each keeps clear of every hole and of the ponds before it, so a pond never makes a hole's spot bad; it
    // moves instead. Cached by everything it depends on. While a hole is dragged its pond just follows along.
    function pondsNow() {
        const HP = root.HolePond, HG = root.HoleGenerator;
        if (!HP || !S.sketches.some(function (s) { return s.shape && s.shape.pond; })) return [];
        if (S.drag && S.ponds) return S.ponds.list.map(function (p, i) {
            const s = S.sketches[i], a = S.ponds.at[i];
            if (!p || !s || !a || (a.x === s.origin.x && a.z === s.origin.z && a.h === s.heading)) return p;
            const c = Math.cos(s.heading - a.h), n = Math.sin(s.heading - a.h);
            return { kind: p.kind, points: p.points.map(function (q) { const x = q.x - a.x, z = q.z - a.z; return { x: s.origin.x + x * c - z * n, z: s.origin.z + x * n + z * c }; }) };
        });
        const key = S.sketches.map(function (s, i) { return [S.holes[i], s.seed, s.par, s.origin.x, s.origin.z, s.heading, JSON.stringify(s.shape), !!(s.ev && s.ev.ok)].join(','); }).join('|') + '|' + (S.baseEnv.objects || []).length + '|' + (S.groundRev || 0);
        if (S.ponds && S.ponds.key === key) return S.ponds.list;
        const env = S.baseEnv, worlds = S.sketches.map(function (s) { return s.ev && s.ev.ok ? s.ev.world : null; }), done = [];
        const list = S.sketches.map(function (s, i) {
            if (!worlds[i] || !s.shape || !s.shape.pond) return null;
            const pts = HP.find(worlds[i], s.shape.pond, {
                seed: s.seed, half: S.half, others: HG.treeOthers(S.holes[i], worlds.filter(function (w, k) { return k !== i && w; })), ponds: done, objects: env.objects,
                walls: env.walls, isWater: env.isWater, isOB: env.isOB, isCovered: env.isCovered, heightAt: env.heightAt, greenBlend: HP.greenBlend(s.ev)
            });
            if (pts) done.push(pts);
            return pts ? { kind: s.shape.pond, points: pts } : null;
        });
        S.ponds = { key: key, list: list, at: S.sketches.map(function (s) { return { x: s.origin.x, z: s.origin.z, h: s.heading }; }) };
        return list;
    }
    function pondOutlines() { return pondsNow().filter(Boolean).map(function (p) { return p.points; }); }
    const TREE_KINDS = ['NONE', 'SPARSE', 'DENSE'];
    // Where the build will plant sketch i's trees (HoleGenerator.holeTrees), for the map: the same seed, the same spots, clear of the
    // other sketches and the built holes. Cached by everything it depends on; none while a hole is being dragged (too slow per frame).
    function treesOf(i) {
        const sk = S.sketches[i], HG = root.HoleGenerator;
        if (S.trees === 'NONE' || !sk || !sk.ev || !sk.ev.ok || !HG.holeTrees) return [];
        const planned = S.sketches.map(function (o, j) { return j !== i && o.ev && o.ev.ok ? o.ev.world : null; });
        const ponds = pondOutlines().concat(root.HolePond ? root.HolePond.built() : []);
        const key = [S.trees, sk.seed, sk.par, sk.origin.x, sk.origin.z, sk.heading, JSON.stringify(sk.shape)].join('|') + '|' +
            JSON.stringify(ponds) + '|' + planned.map(function (w, j) { return w ? [S.sketches[j].origin.x, S.sketches[j].origin.z, S.sketches[j].heading, S.sketches[j].seed].join(',') : ''; }).join(';');
        const c = S.treeCache[i];
        if (c && c.key === key) return c.spots;
        if (S.drag) return c ? c.spots : [];
        const spots = HG.holeTrees(sk.ev.world, {
            density: S.trees, seed: sk.seed, half: S.half, isWater: S.baseEnv.isWater,
            others: HG.treeOthers(S.holes[i], planned), objects: S.baseEnv.objects || [], ponds: ponds
        });
        S.treeCache[i] = { key: key, spots: spots };
        return spots;
    }
    // ---- hole types (HoleGenerator.TYPES): what a hole is about -------------------------------------------------
    // A type for a new hole: one no other hole on the plate has, planned or built; not: one more to stay clear of. null for a par without types
    function dealType(par, me, not) {
        const HG = root.HoleGenerator, used = {}, W = root.CourseWorlds && root.CourseWorlds.here();
        const all = HG.typesFor(par).filter(function (t) { return !(W && W.plate.bare && HG.TYPES[t].trees); });   // no trees to play between on a bare plate
        if (S) {
            S.sketches.forEach(function (s) { if (s !== me && s.shape && s.shape.type) used[s.shape.type] = 1; });
            Object.keys(S.pending || {}).forEach(function (k) { const p = S.pending[k]; if (p && p !== me && p.shape && p.shape.type) used[p.shape.type] = 1; });
        }
        (root.courseHoles || []).forEach(function (h) { if (h && h._bpType && !HG.holeIsEmpty(h)) used[h._bpType] = 1; });
        const other = all.filter(function (t) { return t !== not; }), free = other.filter(function (t) { return !used[t]; }), from = free.length ? free : other;
        return from.length ? from[Math.floor(Math.random() * from.length)] : null;
    }
    // The shape with another type, with the pond that belongs to it. pondAuto: the type asked for the pond, not the player
    function withType(shape, type) {
        const T = root.HoleGenerator.TYPES[type], to = Object.assign({}, shape, { keep: true, type: type || null });
        if (to.pondAuto) { delete to.pond; delete to.pondAuto; }
        if (T && T.pond && !to.pond) { to.pond = T.pond; to.pondAuto = true; }
        return to;
    }
    const TYPE_NAMES = { SHORT3: 'Kort par 3', LONG3: 'Lång par 3', WIDE3: 'Bred green', DRIVE4: 'Kort par 4', ELBOW4: 'Skarp sväng', TREES4: 'Smalt mellan träden', MIDDLE4: 'Bunker mitt i', S5: 'S-kurvan', ARC5: 'Långa bågen', POND5: 'Dammen vid green' };
    // What the hole is about, in words; '' when it is no longer that (another length, no trees on the course)
    function typeName(shape) {
        const HG = root.HoleGenerator;
        if (!HG.typeHolds(shape) || (HG.TYPES[shape.type].trees && S && S.trees === 'NONE')) return '';
        return tr('bp_type_' + shape.type, TYPE_NAMES[shape.type]);
    }
    // Another form where there was no room: the same type a few times, then one without a type (an ordinary hole asks for less)
    function redraw(o, n) {
        o.seed = Math.floor(Math.random() * 1e9);
        if (n >= 2 && o.shape && o.shape.type) o.shape = withType(o.shape, null);
        o.plan = root.HoleGenerator.planFor(o.par, o.seed, o.shape);
    }
    // The pond that belongs to the type has no room at the hole's spot: nobody asked for it, so it is just not there and the hole is an
    // ordinary one. The plan keeps it: it is back when the hole or the ground gives it room again
    function pondRests(i) {
        const s = S.sketches[i];
        return !!(s && s.shape && s.shape.pondAuto && s.ev && s.ev.ok && !pondsNow()[i]);
    }
    function makeSketch(par) {
        const seed = Math.floor(Math.random() * 1e9);
        // shape: what the player asked for with the bend / length buttons (null = random), see HoleGenerator.buildPlan
        // keep: another bend or length leaves the rest of the hole as it is
        const shape = withType({ dogleg: null, len: null, keep: true }, dealType(par));
        return { par: par, seed: seed, shape: shape, plan: root.HoleGenerator.planFor(par, seed, shape), origin: { x: 0, z: 0 }, heading: 0, ev: null };
    }

    // Where the player walks from to reach sketch i's tee: the green of the hole numbered just before it, a sketch or a built hole.
    // null when there is none.
    function prevGreen(i) {
        const j = S.holes.indexOf(S.holes[i] - 1);
        if (j >= 0 && j < S.sketches.length) { const ev = S.sketches[j].ev; return ev ? ev.world.greenCenter : null; }
        if (j >= 0) return null;   // an empty hole without a sketch: no green to walk from
        const h = root.courseHoles && root.courseHoles[S.holes[i] - 1];
        if (!h) return null;
        if (h.flag && typeof h.flag.x === 'number') return { x: h.flag.x, z: h.flag.z };
        const g = h.greenData && h.greenData.points;
        if (g && g.length >= 3) {
            let x = 0, z = 0;
            g.forEach(function (p) { x += p.x; z += p.z; });
            return { x: x / g.length, z: z / g.length };
        }
        return null;
    }
    // How much higher (or lower) sketch i's green lies than its tee, in whole metres, on the ground as it is now. null: not known
    function riseOf(i) {
        const wp = S.sketches[i].ev && S.sketches[i].ev.world, h = S.baseEnv && S.baseEnv.heightAt;
        if (!wp || !h) return null;
        const mean = function (pts) { return pts.reduce(function (a, p) { return a + h(p.x, p.z); }, 0) / pts.length; };
        const d = Math.round(mean(wp.green.concat([wp.greenCenter])) - mean(wp.teeBoxes && wp.teeBoxes[0] ? wp.teeBoxes[0] : [wp.tee]));
        return isFinite(d) ? d + 0 : null;
    }
    function riseText(up) { return up === null ? '–' : (up > 0 ? '+' + up : (up < 0 ? '−' + -up : '0')); }
    // null in a ready-made world too (arcade-worlds.js): its holes are played one by one and lie where they are at their finest
    function walkOf(i) {
        if (root.CourseWorlds && root.CourseWorlds.here()) return null;
        const g = prevGreen(i), o = S.sketches[i].origin;
        return g && S.sketches[i].ev ? Math.round(Math.hypot(o.x - g.x, o.z - g.z)) : null;
    }

    // ---- geometry helpers --------------------------------------------------------------------------------
    function distToSegment(px, pz, a, b) {
        const dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz;
        const t = l2 ? clamp(((px - a.x) * dx + (pz - a.z) * dz) / l2, 0, 1) : 0;
        return Math.hypot(px - (a.x + dx * t), pz - (a.z + dz * t));
    }
    function hitSketch(sk, wx, wz) {
        const wp = sk.ev && sk.ev.world;
        if (!wp) return false;
        const HG = root.HoleGenerator;
        const polys = [wp.green].concat(wp.fairway ? [wp.fairway] : [], wp.teeBoxes || []);
        if (polys.some(function (p) { return HG.inPoly(wx, wz, p); })) return true;
        for (let i = 0; i < wp.centerline.length - 1; i++) if (distToSegment(wx, wz, wp.centerline[i], wp.centerline[i + 1]) < 14 / pxPerM()) return true;
        return false;
    }

    // ---- drawing -----------------------------------------------------------------------------------------
    // world metres to canvas px through the map's zoom and pan (course-map.js makeZoom)
    function cx(x) { return S.zoom.px(x); }
    function cz(z) { return S.zoom.pz(z); }
    // this map's projection for course-map.js: world metres to canvas px
    function proj() { return { x: cx, z: cz, m: S.zoom.m() }; }
    function polyPath(ctx, pts) { CM.polyPath(ctx, proj(), pts); }
    // ---- the course-map look (course-map.js) ---------------------------------------------------------------
    const TURF = CM.TURF, TEE_COLORS = CM.TEE_COLORS, MOW_PATTERNS = CM.MOW_PATTERNS;
    function pxPerM() { return S.zoom.m(); }
    function paintMow(ctx, pts, pattern, angle, bandM, alpha) { CM.paintMow(ctx, proj(), pts, pattern, angle, bandM, alpha); }
    function drawFlag(ctx, g, size, color) { CM.drawFlag(ctx, g, size, color); }
    // the hole number on a round tee marker (the tee handle); the selected hole's marker is larger and ringed in sky blue
    function teeMarker(ctx, pt, label, r, selected, statusCol) { CM.teeMarker(ctx, pt, label, r, statusCol || (selected ? '#38bdf8' : '#f8fafc'), selected ? 3 : 2); }
    // The handle that turns the hole: the flag on a light disc
    function flagHandle(ctx, pt) {
        ctx.beginPath(); ctx.arc(pt.x, pt.y + 1.5, 15, 0, 7); ctx.fillStyle = 'rgba(15,23,42,0.35)'; ctx.fill();
        ctx.beginPath(); ctx.arc(pt.x, pt.y, 15, 0, 7); ctx.fillStyle = 'rgba(248,250,252,0.95)'; ctx.fill();
        ctx.lineWidth = 3; ctx.strokeStyle = '#38bdf8'; ctx.stroke();
        drawFlag(ctx, { x: pt.x - 3, y: pt.y + 8 }, 16, '#ef4444');
    }
    // One planned hole as on a course guide: rough edge, mown fairway, sand with a lip, green with its fringe, coloured tee boxes,
    // the flag. Its status shows as an outline (amber: needs reshaping, red: does not fit) and a red wash when it does not fit.
    function drawSketch(ctx, sk, i, selected) {
        const ev = sk.ev, wp = ev && ev.world;
        if (!wp) return;
        const warn = !!(ev.ok && ev.shaped && ev.shaped.length);
        const statusCol = ev.ok ? (warn ? COLORS.warn : null) : COLORS.bad;
        const m = pxPerM(), angle = sk.heading, mow = S.mow;
        ctx.save();
        ctx.globalAlpha = selected ? 1 : 0.82;
        ctx.lineJoin = 'round';
        // the line of play under everything, faint
        ctx.setLineDash([4, 6]); ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 1.2; ctx.beginPath();
        wp.centerline.forEach(function (p, k) { if (k) ctx.lineTo(cx(p.x), cz(p.z)); else ctx.moveTo(cx(p.x), cz(p.z)); });
        ctx.stroke(); ctx.setLineDash([]);
        if (wp.fairway) {
            polyPath(ctx, wp.fairway); ctx.strokeStyle = TURF.rough; ctx.lineWidth = Math.max(3, 5 * m); ctx.stroke();   // semi-rough edge
            polyPath(ctx, wp.fairway); ctx.fillStyle = TURF.fairway; ctx.fill();
            ctx.save(); polyPath(ctx, wp.fairway); ctx.clip(); paintMow(ctx, wp.fairway, mow, angle, 9, 0.13); ctx.restore();
        }
        // water the shot has to carry
        if (ev.ok && ev.carry) {
            ctx.strokeStyle = '#bae6fd'; ctx.lineWidth = selected ? 3.5 : 2.5;
            ev.carry.segs.forEach(function (sg) { ctx.beginPath(); ctx.moveTo(cx(sg.a.x), cz(sg.a.z)); ctx.lineTo(cx(sg.b.x), cz(sg.b.z)); ctx.stroke(); });
        }
        // green with its fringe
        polyPath(ctx, wp.green); ctx.strokeStyle = TURF.fringe; ctx.lineWidth = Math.max(2.5, 3 * m); ctx.stroke();
        polyPath(ctx, wp.green); ctx.fillStyle = TURF.green; ctx.fill();
        ctx.save(); polyPath(ctx, wp.green); ctx.clip(); paintMow(ctx, wp.green, mow, angle, 3.5, 0.16); ctx.restore();
        // sand, darker on the lip that faces the light's far side
        wp.bunkers.forEach(function (b) { CM.sand(ctx, proj(), b); });
        (wp.teeBoxes || []).forEach(function (b, k) {
            polyPath(ctx, b); ctx.fillStyle = TURF.fairway; ctx.fill();
            ctx.strokeStyle = TEE_COLORS[k] || '#f8fafc'; ctx.lineWidth = 2; ctx.stroke();
        });
        // what is wrong with the spot: an outline, and a red wash when it does not fit
        if (statusCol) {
            const parts = [wp.green].concat(wp.fairway ? [wp.fairway] : [], wp.bunkers, wp.teeBoxes || []);
            if (!ev.ok) { ctx.fillStyle = 'rgba(239,68,68,0.38)'; parts.forEach(function (q) { polyPath(ctx, q); ctx.fill(); }); }
            ctx.strokeStyle = statusCol; ctx.lineWidth = selected ? 2.5 : 1.8;
            parts.forEach(function (q) { polyPath(ctx, q); ctx.stroke(); });
        }
        ctx.restore();
        const tee = { x: cx(sk.origin.x), y: cz(sk.origin.z) }, gc = { x: cx(wp.greenCenter.x), y: cz(wp.greenCenter.z) };
        if (selected) {
            // the tee marker carries the hole number (drag to move), the flag turns the hole
            teeMarker(ctx, tee, String(holeNo(i)), 15, true, statusCol);
            flagHandle(ctx, gc);
            S.handles = { tee: tee, green: gc };
        } else {
            drawFlag(ctx, gc, 13, '#ef4444');
            teeMarker(ctx, tee, String(holeNo(i)), 12, false, statusCol);
        }
    }
    // holes already built on the plate (not the ones being planned), each in its own mowing pattern
    function drawBuiltHoles(ctx) { CM.drawBuiltHoles(ctx, proj(), { skip: S.holes, alpha: 0.7 }); }
    // the scale bar is a round length that reads 60-150 px at the current zoom
    function drawMapFurniture(ctx, C) {
        const m = pxPerM(), lens = [10, 20, 25, 50, 100, 200, 250, 500, 1000];
        let len = lens[lens.length - 1];
        for (let k = 0; k < lens.length; k++) if (lens[k] * m >= 60) { len = lens[k]; break; }
        CM.drawFurniture(ctx, proj(), C, len);
    }
    function draw() {
        if (!S) return;
        const ctx = S.ctx, C = S.C;
        ctx.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
        ctx.imageSmoothingEnabled = true;
        ctx.fillStyle = '#0f172a'; ctx.fillRect(0, 0, C, C);
        ctx.drawImage(S.terrain, cx(-S.half), cz(-S.half), S.size * pxPerM(), S.size * pxPerM());
        ctx.strokeStyle = 'rgba(255,255,255,0.07)'; ctx.lineWidth = 1;
        // a line every 100 m (200 m on a big plate), centred on the plate, whatever its size
        const step = S.size > 900 ? 200 : 100, g0 = -Math.floor((S.half - 1) / step) * step;
        for (let g = g0; g < S.half; g += step) {
            ctx.beginPath(); ctx.moveTo(cx(g), 0); ctx.lineTo(cx(g), C); ctx.moveTo(0, cz(g)); ctx.lineTo(C, cz(g)); ctx.stroke();
        }
        drawBuiltHoles(ctx);
        // the built hole tapped on: a sky-blue outline round its parts
        if (S.builtSel != null) {
            const h = (root.courseHoles || [])[S.builtSel];
            if (h) {
                ctx.save(); ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 3; ctx.lineJoin = 'round';
                [h.greenData].concat(h.fairways || [], h.teeBoxes || [], h.bunkers || []).forEach(function (o) { if (o && o.points && o.points.length >= 3) { polyPath(ctx, o.points); ctx.stroke(); } });
                ctx.restore();
            }
        }
        // trees, rocks and buildings on the plate (holes keep clear of them): a canopy or a stone with its shadow
        (S.baseEnv.objects || []).forEach(function (o) {
            const big = o.r >= 4, rr = Math.max(2, o.r * pxPerM()), x = cx(o.x), y = cz(o.z);
            ctx.beginPath(); ctx.ellipse(x + rr * 0.35, y + rr * 0.45, rr, rr * 0.85, 0, 0, 7); ctx.fillStyle = 'rgba(15,23,42,0.28)'; ctx.fill();
            ctx.beginPath(); ctx.arc(x, y, rr, 0, 7); ctx.fillStyle = big ? '#8a837c' : '#2f6b3a'; ctx.fill();
            ctx.beginPath(); ctx.arc(x - rr * 0.3, y - rr * 0.3, rr * 0.45, 0, 7); ctx.fillStyle = big ? 'rgba(255,255,255,0.18)' : 'rgba(163,230,53,0.25)'; ctx.fill();
        });
        // a mountain that reaches in over the plate: no hole goes under it
        (S.baseEnv.mountains || []).forEach(function (poly) { CM.drawMountains(ctx, proj(), poly, { over: true }); });
        // fences, walls and OB lines
        ctx.strokeStyle = 'rgba(146,64,14,0.95)'; ctx.lineWidth = 2.5;
        (S.baseEnv.walls || []).forEach(function (w) { ctx.beginPath(); ctx.moveTo(cx(w.a.x), cz(w.a.z)); ctx.lineTo(cx(w.b.x), cz(w.b.z)); ctx.stroke(); });
        // the walk from each green to the next tee, with its length (red when it is a long walk)
        ctx.lineWidth = 2;
        const labels = [];
        for (let i = 0; i < S.sketches.length; i++) {
            const g = prevGreen(i), d = walkOf(i);
            if (!g || d === null) continue;
            const o = S.sketches[i].origin, long = d > WALK_LONG;
            ctx.setLineDash([2, 6]); ctx.lineCap = 'round'; ctx.strokeStyle = long ? 'rgba(248,113,113,0.95)' : 'rgba(254,243,199,0.9)';
            ctx.beginPath(); ctx.moveTo(cx(g.x), cz(g.z)); ctx.lineTo(cx(o.x), cz(o.z)); ctx.stroke(); ctx.lineCap = 'butt';
            // the label sits a third of the way from the green and a little to the side, clear of the tee marker at the far end
            const gx = cx(g.x), gy = cz(g.z), tx = cx(o.x), ty = cz(o.z), seg = Math.hypot(tx - gx, ty - gy) || 1;
            const nx = -(ty - gy) / seg, ny = (tx - gx) / seg;
            labels.push({ x: gx + (tx - gx) * 0.35 + nx * 14, y: gy + (ty - gy) * 0.35 + ny * 14, text: '🚶 ' + d + ' m', long: long });
        }
        ctx.setLineDash([]);
        // the ponds the build will dig
        pondsNow().forEach(function (p) { if (p) CM.pond(ctx, proj(), p.points); });
        // the trees the build will plant along each hole: small canopies, drawn under the holes
        for (let i = 0; i < S.sketches.length; i++) {
            const rr = Math.max(1.6, 3.2 * pxPerM());
            treesOf(i).forEach(function (t) {
                ctx.beginPath(); ctx.arc(cx(t.x), cz(t.z), rr, 0, 7); ctx.fillStyle = 'rgba(22,101,52,0.9)'; ctx.fill();
                ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(187,247,208,0.55)'; ctx.stroke();
            });
        }
        S.sketches.forEach(function (sk, i) { if (i !== S.sel) drawSketch(ctx, sk, i, false); });
        S.handles = null;
        if (S.sketches.length) drawSketch(ctx, cur(), S.sel, true);
        // walk labels on top, so a hole drawn over the line cannot hide them
        ctx.font = 'bold 11px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        labels.forEach(function (l) {
            const w = l.w = ctx.measureText(l.text).width + 12;
            ctx.fillStyle = l.long ? 'rgba(127,29,29,0.92)' : 'rgba(15,23,42,0.82)';
            ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(l.x - w / 2, l.y - 9, w, 18, 9); else ctx.rect(l.x - w / 2, l.y - 9, w, 18); ctx.fill();
            ctx.fillStyle = l.long ? '#fecaca' : '#fef3c7';
            ctx.fillText(l.text, l.x, l.y + 1);
        });
        drawMapFurniture(ctx, C);
        placeSigns(labels);
    }
    // The signs at the map's edges (edgeMarks) stand in the middle of their side, and step aside along it for whatever is drawn there: the
    // number and the flag of a hole, a walk label, the zoom buttons, the scale and the compass. No free place: the sign is not shown.
    const SIGN_AT = [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8];
    function placeSigns(labels) {
        const C = S.C, taken = [[0, 0, 50, 132], [C - 40, 0, C, 40], [0, C - 34, 190, C]];
        const dot = function (p, r) { if (p) taken.push([cx(p.x) - r, cz(p.z) - r, cx(p.x) + r, cz(p.z) + r]); };
        S.sketches.forEach(function (sk, i) { const w = sk.ev && sk.ev.world; dot(sk.origin, i === S.sel ? 18 : 14); if (w) dot(w.greenCenter, i === S.sel ? 18 : 14); });
        (root.courseHoles || []).forEach(function (h, i) { if (S.holes.indexOf(i) >= 0) return; const sum = CM.holeSummary(i); if (sum) { dot(sum.tee, 13); dot(sum.green, 13); } });
        labels.forEach(function (l) { taken.push([l.x - l.w / 2, l.y - 9, l.x + l.w / 2, l.y + 9]); });
        S.signs.forEach(function (s) {
            if (!s.w) { s.w = s.el.offsetWidth; s.h = s.el.offsetHeight; }
            const w = s.w || 32, h = s.h || 22, flat = s.side === 'N' || s.side === 'S';
            const free = function (f) {
                const x = flat ? f * C : (s.side === 'W' ? 1 + w / 2 : C - 1 - w / 2), y = flat ? (s.side === 'N' ? 1 + h / 2 : C - 1 - h / 2) : f * C;
                return taken.every(function (t) { return x + w / 2 <= t[0] || x - w / 2 >= t[2] || y + h / 2 <= t[1] || y - h / 2 >= t[3]; });
            };
            const at = SIGN_AT.filter(free)[0];
            s.el.style.visibility = at === undefined ? 'hidden' : '';
            if (at !== undefined) s.el.style[flat ? 'left' : 'top'] = at * 100 + '%';
        });
    }

    // ---- status chip & buttons ---------------------------------------------------------------------------
    function reasonText(r) {
        if (r === 'bounds') return tr('bp_r_bounds', 'Utanför banan');
        if (r === 'close') return tr('bp_r_close', 'För nära ett annat hål');
        if (r === 'water') return tr('bp_r_water', 'Vatten i vägen');
        if (r === 'ob') return tr('bp_r_ob', 'Målad OB-mark i vägen');
        if (r === 'carry') return tr('bp_r_carry', 'För långt över vattnet från främre tee');
        if (r === 'object') return tr('bp_r_object', 'Träd eller byggnad i vägen');
        if (r === 'mountain') return tr('bp_r_mountain', 'Ett berg i vägen');
        if (/_range$/.test(r)) return tr('bp_r_range', 'För ojämn mark');
        return tr('bp_r_slope', 'För brant');
    }
    // What the builders will do to the ground on a yellow site, e.g. "green ~1.8 m, fairway mjukas (max 10 %)"
    function shapeBits(ev) {
        const w = ev.work || {}, bits = [];
        const m = function (v) { return (Math.round(v * 10) / 10).toFixed(1); };
        if (ev.shaped.indexOf('green') >= 0) bits.push(tr('bp_shape_green', 'green ~{m} m').replace('{m}', m(w.green || 0)));
        if (ev.shaped.indexOf('tee') >= 0) bits.push(tr('bp_shape_tee', 'tee ~{m} m').replace('{m}', m(w.tee || 0)));
        if (ev.shaped.indexOf('fairway') >= 0) bits.push(tr('bp_shape_fairway', 'fairway mjukas (max {p} %)').replace('{p}', String(w.fairway || 10)));
        return bits.join(', ');
    }
    // "💧 Över vatten: 85 m från främre tee, 141 m från bakre"
    function carryText(ev) {
        return tr('bp_carry', '💧 Över vatten: {f} m från främre tee, {b} m från bakre').replace('{f}', ev.carry.front).replace('{b}', ev.carry.back);
    }
    // Total par and length of the planned holes, and the longest walk between them
    function summaryText() {
        let par = 0, len = 0, walk = 0;
        S.sketches.forEach(function (sk, i) { par += sk.par; len += sk.plan.length; const d = walkOf(i); if (d !== null) walk = Math.max(walk, d); });
        let t = 'Par ' + par + ' · ' + Math.round(len) + ' m';
        if (walk) t += ' · ' + (walk > WALK_LONG ? '⚠️ ' + tr('bp_walk_long', 'lång promenad') + ' ' : '🚶 ' + tr('bp_walk_max', 'max') + ' ') + walk + ' m';
        return t;
    }
    function setStatus(text, ok) {
        const el = S.dom.status;
        el.textContent = text;
        el.title = text;
        el.style.background = ok === true ? 'rgba(34,197,94,0.18)' : (ok === 'warn' ? 'rgba(251,191,36,0.18)' : (ok === false ? 'rgba(239,68,68,0.18)' : 'rgba(148,163,184,0.18)'));
        el.style.color = ok === true ? '#86efac' : (ok === 'warn' ? '#fde68a' : (ok === false ? '#fca5a5' : '#cbd5e1'));
    }
    function enable(btn, on) {
        btn.disabled = !on;
        btn.style.opacity = on ? '1' : '0.4';
        btn.style.cursor = on ? 'pointer' : 'not-allowed';
    }
    // The scorecard: one column per planned hole (tap to select it) with par, length and the walk to its tee, and the totals.
    // A hole that does not fit is marked ⛔, one that needs reshaping ⚠️, a long walk in red.
    function buildScorecard() {
        const box = S.dom.card;
        box.textContent = '';
        const table = document.createElement('table');
        table.style.cssText = 'width:100%; border-collapse:collapse; table-layout:fixed; font-size:12px; font-variant-numeric:tabular-nums;';
        table.title = summaryText();
        const cell = function (row, text, opts) {
            const c = document.createElement(opts && opts.head ? 'th' : 'td');
            c.textContent = text;
            c.style.cssText = 'padding:' + pad + 'px 2px; text-align:center; border-left:1px solid ' + (opts && opts.head ? 'rgba(255,255,255,0.15)' : '#ddd5bd') + ';' + (opts && opts.style || '');
            row.appendChild(c);
            return c;
        };
        const select = function (i) { if (!S.busy) { S.sel = i; S.note = null; S.noteBad = false; refreshUi(); } };
        const rows = [
            { label: tr('bp_card_hole', 'Hål'), head: true },
            { label: 'Par' }, { label: tr('bp_card_len', 'Meter') }, { label: '🚶 ' + tr('bp_card_walk', 'Gång') }, { label: '⛰️ ' + tr('bp_card_rise', 'Höjd') }
        ];
        const pad = S.shell.overlay.classList.contains('cm-wide') ? 4 : 2;   // under the map the rows stand closer: the buttons need the room
        let par = 0, len = 0, walk = 0;
        // a plate built for a place in a collection: the holes of the plates before and after it as one grey column each, and the whole
        // course (the other plates, this plate's built holes and the planned ones) in a last column
        const co = collectionOthers();
        const greyCol = function (row, r, ri, part) {
            if (!part || !part.holes) return;
            const txt = r.head ? (part.from === part.to ? String(part.from) : part.from + '–' + part.to) : (ri === 1 ? String(part.par) : (ri === 2 ? String(part.length || '–') : '–'));
            const c = cell(row, txt, { head: r.head, style: 'width:46px; font-size:11px;' + (r.head ? 'color:#cbd5e1; background:#1f3b2a;' : 'color:#78716c; background:#efe9d6;') });
            if (r.head) c.title = tr('bp_card_other_plates', 'Hålen på de andra plattorna');
        };
        let course = null;
        if (co) {
            course = { par: co.before.par + co.after.par, length: co.before.length + co.after.length };
            const all = root.courseHoles || [];
            for (let i = 0; i < Math.min(root.MAX_HOLES || 3, all.length); i++) {
                const k = S.holes.indexOf(i), sk = k >= 0 && k < S.sketches.length ? S.sketches[k] : null;
                if (sk) { course.par += sk.par; course.length += Math.round(sk.plan.length); }
                else if (all[i] && root.HoleGenerator && !root.HoleGenerator.holeIsEmpty(all[i])) {
                    const sum = CM.holeSummary(i);
                    course.par += all[i].par || 4; course.length += sum ? sum.length : 0;
                }
            }
        }
        const noWalk = !!(root.CourseWorlds && root.CourseWorlds.here());
        rows.forEach(function (r, ri) {
            if (ri === 3 && noWalk) return;
            const tr_ = document.createElement('tr');
            if (r.head) tr_.style.background = '#14532d';
            const lab = cell(tr_, r.label, { head: r.head, style: 'text-align:left; padding-left:8px; width:64px; border-left:none; font-weight:bold;' + (r.head ? 'color:#f8fafc;' : 'color:#3f4d3a;') });
            lab.scope = r.head ? 'col' : 'row';
            if (co) greyCol(tr_, r, ri, co.before);
            S.sketches.forEach(function (sk, i) {
                const on = i === S.sel, bad = (sk.ev && !sk.ev.ok) || !!sk.failed, warnHole = !!(sk.ev && sk.ev.ok && sk.ev.shaped && sk.ev.shaped.length);
                const d = walkOf(i);
                let text = '', style = on ? 'background:' + (r.head ? '#166534' : '#fde68a') + ';' : '';
                if (r.head) {
                    const b = document.createElement('button');
                    b.type = 'button';
                    b.textContent = (bad ? '⛔ ' : (warnHole ? '⚠️ ' : '')) + holeNo(i);
                    b.setAttribute('aria-pressed', on ? 'true' : 'false');
                    b.setAttribute('aria-label', tr('bp_hole', 'Hål') + ' ' + holeNo(i));
                    b.style.cssText = 'all:unset; display:block; width:100%; min-height:28px; cursor:pointer; color:#f8fafc; font-weight:bold; font-size:14px;' + (on ? 'box-shadow:inset 0 -3px 0 #fde68a;' : '');
                    b.onclick = function () { select(i); };
                    const th = cell(tr_, '', { head: true, style: style + 'padding:0;' });
                    th.appendChild(b);
                    return;
                }
                if (ri === 1) { text = String(sk.par); par += sk.par; }
                else if (ri === 2) { const m = Math.round(sk.plan.length); text = String(m); len += m; }   // the total adds the numbers shown
                else if (ri === 4) { text = riseText(riseOf(i)); }
                else { text = d === null ? '–' : String(d); if (d !== null) { walk += d; if (d > WALK_LONG) style += 'color:#b91c1c; font-weight:bold;'; } }
                const td = cell(tr_, text, { style: style + 'cursor:pointer; color:' + (style.indexOf('color:#b91c1c') >= 0 ? '#b91c1c' : '#1f2d1f') + ';' });
                td.onclick = function () { select(i); };
                if (ri === 4) td.title = tr('bp_card_rise_t', 'Greenen jämfört med tee, i meter: + är uppför, − är nedför');
            });
            if (co) greyCol(tr_, r, ri, co.after);
            const tot = r.head ? tr('bp_card_total', 'Tot') : (ri === 1 ? String(par) : (ri === 2 ? String(Math.round(len)) : (ri === 4 ? '' : (walk ? String(walk) : '–'))));
            cell(tr_, tot, { head: r.head, style: 'width:56px; font-weight:bold;' + (r.head ? 'color:#f8fafc;' : 'background:#ece5cf; color:#1f2d1f;') });
            if (course) {
                const ct = r.head ? tr('bp_card_course', 'Bana') : (ri === 1 ? String(course.par) : (ri === 2 ? String(course.length) : (ri === 4 ? '' : '–')));
                const c = cell(tr_, ct, { head: r.head, style: 'width:56px; font-weight:bold;' + (r.head ? 'color:#fde68a;' : 'background:#e4dcc0; color:#1f2d1f;') });
                if (r.head) c.title = tr('bp_card_course_t', 'Hela banan: {n} ({h} hål)').replace('{n}', co.name).replace('{h}', co.size);
            }
            table.appendChild(tr_);
        });
        box.appendChild(table);
        if (co) parPlanRow(box);
    }
    // Under the scorecard of a plate for a collection: the whole course's par plan, plate by plate, this plate marked. The holes the
    // other plates already have are white, the ones still to build grey: they are the plan for those plates and follow it when they
    // are built. The line ends with the mix the plan gives.
    function parPlanRow(box) {
        const p = collectionPlan(plateParsNow(), -1);
        if (!p) return;
        const CB = root.CollectionBuild, card = CB.get && CB.get() && CB.get().card, done = {};
        ((card && card.holes) || []).forEach(function (h) { if (h.length > 0) done[h.no] = true; });
        const per = root.MAX_HOLES || 3, mine = p.first, row = document.createElement('div');
        row.id = 'bp-par-plan';
        row.style.cssText = 'display:flex; flex-wrap:wrap; align-items:center; gap:3px 6px; margin-top:6px; padding:5px 8px; border-radius:8px; background:rgba(15,23,42,0.85); color:#cbd5e1; font-size:12px; font-variant-numeric:tabular-nums;';
        const lab = document.createElement('span');
        lab.textContent = tr('bp_par_plan', 'Banans parplan');
        lab.style.cssText = 'font-weight:bold; color:#e2e8f0;';
        row.appendChild(lab);
        for (let f = 1; f <= p.size; f += per) {
            const g = document.createElement('span'), own = f === mine;
            g.dataset.plate = String((f - 1) / per + 1);
            if (own) g.dataset.own = '1';
            g.style.cssText = 'padding:1px 5px; border-radius:6px; letter-spacing:1px;' + (own ? 'background:#fde68a; color:#0f172a; font-weight:bold;' : '');
            for (let h = f; h < f + per && h <= p.size; h++) {
                const s = document.createElement('span');
                s.textContent = String(p.plan[h - 1]);
                if (!own && !done[h]) s.style.color = '#64748b';
                g.appendChild(s);
            }
            g.title = (own ? tr('bp_par_plan_this', 'Den här plattan') : tr('bp_par_plan_plate', 'Platta {p}').replace('{p}', g.dataset.plate)) +
                ': ' + tr('cb_holes', 'hål {a}–{b}').replace('{a}', f).replace('{b}', Math.min(p.size, f + per - 1));
            row.appendChild(g);
        }
        const mix = { 3: 0, 4: 0, 5: 0 };
        p.plan.forEach(function (x) { if (mix[x] !== undefined) mix[x]++; });
        const sum = document.createElement('span');
        sum.textContent = '= ' + tr('bp_par_plan_mix', '{a} par 3 · {b} par 4 · {c} par 5 · par {t}').replace('{a}', mix[3]).replace('{b}', mix[4]).replace('{c}', mix[5])
            .replace('{t}', p.plan.reduce(function (a, b) { return a + b; }, 0));
        sum.style.cssText = 'color:#94a3b8;';
        row.appendChild(sum);
        row.title = tr('bp_par_plan_t', 'Paren som hålen föreslås få, så att hela banan får en vanlig blandning. Ändra par på ett hål så anpassas resten.');
        box.appendChild(row);
    }
    function refreshUi() {
        if (!S) return;
        refreshBuiltCard();
        if (!S.sketches.length) {
            // the overview: every hole is built, nothing to plan
            setStatus(S.note || tr('bp_overview', 'Alla hål är byggda. Tryck på ett hål för att ändra det i buildern.'), null);
            // why a kept plan is gone: its holes were built in the builder (until the first tap)
            S.dom.detail.textContent = S.dropNote || '';
            S.dom.detail.style.color = '#cbd5e1';
            S.dom.help.style.visibility = S.dropNote ? 'hidden' : '';
            draw();
            return;
        }
        const ev = cur().ev;
        if (S.busy && S.autoFill) setStatus(tr('bp_suggesting', '⏳ Föreslår hål {i} av {n}…').replace('{i}', S.sketches.length).replace('{n}', S.holes.length), null);
        else if (S.busy) setStatus(tr('bp_searching', '⏳ Letar bra plats…'), null);
        else if (S.viewLoading) setStatus(tr('bp_wait_surround', '⏳ Omgivningen laddas… Ångra avbryter.'), null);   // building waits for it: it is one step of its own
        else if (S.note) setStatus(S.noteBad && !/^(⚠️|⏳)/.test(S.note) ? '⛔ ' + S.note : S.note, !S.noteBad);
        else if (cur().failed) setStatus('⛔ ' + tr('bp_failed_hole', 'Hål {h} byggdes inte: {why}').replace('{h}', holeNo(S.sel)).replace('{why}', cur().failed), false);
        else if (ev && ev.ok && ev.shaped && ev.shaped.length) setStatus('⚠️ ' + tr('bp_shape', 'Kräver utplaning'), 'warn');
        else if (ev && ev.ok) setStatus('✓ ' + tr('bp_ok', 'Bra plats!'), true);
        else if (ev) setStatus('⛔ ' + reasonText(ev.reasons[0]), false);
        const allOk = S.sketches.every(function (s) { return s.ev && s.ev.ok; }) && !S.busy;
        const n = S.sketches.length;
        S.dom.build.textContent = '⛳ ' + (n > 1 ? tr('bp_build_n', 'Bygg {n} hål').replace('{n}', n) : tr('bp_build', 'Bygg hålet'));
        enable(S.dom.build, allOk && !S.viewLoading);
        enable(S.dom.look, !S.busy && !!(ev && ev.world));
        const hasPar6 = S.sketches.some(function (s) { return s.par === 6; });
        S.dom.parBtns.forEach(function (b) {
            if (b.dataset.par === '6') b.style.display = hasPar6 ? '' : 'none';   // par 6 is only offered when a hole already has it
            const on = Number(b.dataset.par) === cur().par;
            b.style.background = on ? '#38bdf8' : '#1e293b';
            b.style.color = on ? '#0f172a' : '#e2e8f0';
        });
        const sh = cur().shape || {};
        S.dom.sandBtns.forEach(function (b) {
            const on = (sh.sand || 'NORMAL') === b.dataset.sand;
            b.style.borderColor = on ? '#38bdf8' : '#334155';
            b.style.background = on ? '#0c4a6e' : '#1e293b';
            b.setAttribute('aria-pressed', on ? 'true' : 'false');
            b.disabled = !!S.busy;
        });
        S.dom.shapeBtns.forEach(function (b) {
            const isBend = b.dataset.shapeKey === 'dogleg';
            b.style.display = (isBend && cur().par === 3) ? 'none' : '';   // a par 3 never bends
            const on = sh[b.dataset.shapeKey] === b.dataset.shapeVal;
            b.style.background = on ? '#38bdf8' : '#1e293b';
            b.style.color = on ? '#0f172a' : '#e2e8f0';
            b.setAttribute('aria-pressed', on ? 'true' : 'false');
            b.disabled = !!S.busy;
        });
        S.dom.pondBtns.forEach(function (b) {
            const on = ((!pondRests(S.sel) && sh.pond) || 'NONE') === b.dataset.pond;
            b.style.borderColor = on ? '#38bdf8' : '#334155';
            b.style.background = on ? '#0c4a6e' : '#1e293b';
            b.setAttribute('aria-pressed', on ? 'true' : 'false');
            b.disabled = !!S.busy;
        });
        enable(S.dom.add, S.sketches.length < S.holes.length && !S.busy);
        S.dom.add.title = S.sketches.length < S.holes.length ? '' : tr('bp_no_more', 'Inga fler tomma hål');
        enable(S.dom.remove, S.sketches.length > 1 && !S.busy);
        enable(S.dom.shapeHere, !!(ev && !S.busy));
        enable(S.dom.restart, !S.busy);
        enable(S.dom.earlier, S.sel > 0 && !S.busy);
        enable(S.dom.later, S.sel < S.sketches.length - 1 && !S.busy);
        // The detail row is reserved space (no layout jump) for what the one-line status cannot say: what a yellow site changes,
        // and the whole message whenever the status had to be cut off (narrow phones, where a tooltip is not reachable).
        const shapedNow = !S.busy && !S.note && ev && ev.ok && ev.shaped && ev.shaped.length;
        const carryNow = !S.busy && ev && ev.ok && ev.carry;
        const stEl = S.dom.status, cutOff = stEl.scrollWidth > stEl.clientWidth + 1;
        let detailText = '';
        if (shapedNow) detailText = (cutOff ? stEl.textContent + ': ' : '') + shapeBits(ev);
        else if (cutOff) detailText = stEl.textContent;
        if (carryNow) detailText = (detailText ? detailText + ' · ' : '') + carryText(ev);
        // the chosen pond has no room beside this hole (the hole itself is fine: it is built without one)
        const noPond = !S.busy && !S.drag && ev && ev.ok && sh.pond && !sh.pondAuto && !pondsNow()[S.sel];
        if (noPond) detailText = tr('bp_pond_none', '💧 Dammen får inte plats här. Flytta eller vrid hålet, eller välj en annan plats för den.') + (detailText ? ' · ' + detailText : '');
        const failedNow = !S.busy && !S.note && cur().failed;
        if (failedNow) detailText = (cutOff ? stEl.textContent + '. ' : '') + tr('bp_failed_help', 'Flytta eller vrid hålet, eller välj 🎲 Ny form, och bygg igen. De andra hålen är redan byggda.');
        if (!detailText && S.dropNote) detailText = S.dropNote;   // see open(): a kept plan whose holes were built meanwhile
        S.dom.detail.textContent = detailText;
        S.dom.detail.style.color = failedNow ? '#fca5a5' : (shapedNow || noPond) ? '#fde68a' : (carryNow ? '#7dd3fc' : (ev && !ev.ok && !S.busy ? '#fca5a5' : '#cbd5e1'));
        S.dom.detail.title = detailText;
        S.dom.help.style.visibility = detailText ? 'hidden' : '';
        buildScorecard();
        S.dom.mowBtns.forEach(function (b) {
            const on = b.dataset.mow === S.mow;
            b.style.borderColor = on ? '#38bdf8' : '#334155';
            b.style.background = on ? '#0c4a6e' : '#1e293b';
            b.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        S.dom.treeBtns.forEach(function (b) {
            const on = b.dataset.trees === S.trees;
            b.style.borderColor = on ? '#38bdf8' : '#334155';
            b.style.background = on ? '#0c4a6e' : '#1e293b';
            b.setAttribute('aria-pressed', on ? 'true' : 'false');
            b.disabled = !!S.busy;
        });
        refreshSurround();
        refreshHills();
        refreshTurn();
        const mine = tr('bp_part_hole', 'Det här hålet') + ' (' + holeNo(S.sel) + ')';
        const what = pondRests(S.sel) ? '' : typeName(cur().shape);
        S.dom.holeHead.textContent = mine + (what ? ' · ' + what : '');
        S.dom.partBtns[0].textContent = mine;
        trackPlan();
        draw();
    }

    // ---- undo and redo of the plan (the course's own undo works on what is built) ----------------------------
    // Every time the plan has come to rest (no search, no drag) it is compared with the plan before: a change is one step, with whatever
    // followed from it (a hole that slid to a free spot, a whole new suggestion). S.base is the plan the next change is measured from.
    const PLAN_STEPS = 60;
    let lastSteps = null;   // the steps of the map that was closed with its plan kept: they come back with it
    function copySketch(s) { return { par: s.par, seed: s.seed, shape: Object.assign({}, s.shape), plan: s.plan, origin: { x: s.origin.x, z: s.origin.z }, heading: s.heading, failed: s.failed || null }; }
    function planState() {
        const BD = root.Backdrop, view = BD && BD.view ? BD.view() : null;
        return {
            view: view,   // what stands round the plate: a step brings it back too
            hills: root.GroundHills ? root.GroundHills.state() : null,   // and the hills on it (ground-hills.js)
            sig: JSON.stringify([S.mow, S.trees, S.sketches.map(function (s, i) { return [S.holes[i], s.par, s.seed, s.shape, s.origin.x, s.origin.z, s.heading]; })]),
            holes: S.holes.slice(), sketches: S.sketches.map(copySketch), sel: S.sel, mow: S.mow, trees: S.trees, pending: S.pending ? Object.assign({}, S.pending) : null
        };
    }
    function hillSig(st) { return st && st.hills ? st.hills.sig : ''; }
    function sameState(a, b) { return a.sig === b.sig && (a.view ? a.view.sig : '') === (b.view ? b.view.sig : '') && hillSig(a) === hillSig(b); }
    // The surrounding changed outside the plan's own steps (a new course's mountains came, the tab Omgivning): the steps that had the one
    // before get the new one, so undoing a hole does not take the mountains away
    function rebaseView(was) {
        const now = root.Backdrop && root.Backdrop.view ? root.Backdrop.view() : null;
        if (now) [S.base].concat(S.undo, S.redo).forEach(function (st) { if (st && st.view && st.view.sig === was) st.view = now; });
    }
    // the same for the hills: the builder's own undo took them back while the map was closed
    function rebaseHills(was) {
        const now = root.GroundHills ? root.GroundHills.state() : null;
        if (now) [S.base].concat(S.undo, S.redo).forEach(function (st) { if (st && hillSig(st) === was) st.hills = now; });
    }
    function planMoving() { return !!(S.busy || S.autoFill || S.drag); }
    function trackPlan() {
        if (!S.sketches.length) return;
        if (!planMoving()) {
            const now = planState();
            if (S.base && !sameState(S.base, now)) {
                S.undo.push(S.base); S.redo = [];
                if (S.undo.length > PLAN_STEPS) S.undo.shift();
            }
            S.base = now;
        }
        enable(S.dom.undo, planMoving() || S.viewLoading ? !!S.base : S.undo.length > 0);
        enable(S.dom.redo, !planMoving() && !S.viewLoading && S.redo.length > 0);
    }
    // One step back or forward. While the map is still looking for a spot, back means: never mind, the plan as it was before the search
    function stepPlan(redo) {
        if (!S || S.drag || !S.base) return;
        // a surrounding still on its way: back means never mind, and nothing it would land on top of is stepped meanwhile
        if (S.viewLoading) {
            if (redo) return;
            S.viewLoading = null; root.Backdrop.cancelPick();
            redoSigns(); refreshUi();
            return;
        }
        let to = S.base;
        if (planMoving()) { if (redo) return; }
        else {
            const from = redo ? S.redo : S.undo;
            if (!from.length) return;
            (redo ? S.undo : S.redo).push(S.base);
            to = from.pop();
        }
        S.findToken++; S.snapToken++;
        S.busy = false; S.searchIdx = null; S.autoFill = false;
        S.note = null; S.noteBad = false; S.builtSel = null; S.dropNote = null;
        S.holes = to.holes.slice();
        S.sketches = to.sketches.map(function (s) { return Object.assign(copySketch(s), { ev: null }); });
        S.sel = clamp(to.sel, 0, S.sketches.length - 1);
        S.mow = root._bpMow = to.mow; S.trees = root._bpTrees = to.trees;
        S.pending = to.pending ? Object.assign({}, to.pending) : null;
        S.touched = true;
        S.base = to;
        S.turnAsk = false;
        if (to.view && root.Backdrop.viewSig() !== to.view.sig) { S.viewLoading = null; root.Backdrop.setView(to.view); S.baseEnv = makeEnv(); redoSigns(); }
        if (to.hills && root.GroundHills && root.GroundHills.state().sig !== to.hills.sig) { root.GroundHills.set(to.hills.level, to.hills.seed); groundMoved(); }
        evaluateAll();
        refreshUi();
    }

    // ---- state changes -----------------------------------------------------------------------------------
    // bad: it stays as long as a hole of the plan does not fit, or until the next change (dropBadNote); with nothing wrong in the plan it is
    // only an answer ("there is no room for hills") and goes after a while
    function flashNote(text, bad) {
        const st = S;
        S.note = text; S.noteBad = !!bad;
        clearTimeout(S.noteTimer);
        if (text) S.noteTimer = setTimeout(function () {
            if (S !== st || S.note !== text || (bad && !S.sketches.every(function (s) { return s.ev && s.ev.ok; }))) return;
            S.note = null; S.noteBad = false; refreshUi();
        }, bad ? 6000 : 2500);
    }
    // What the last try ran into says nothing about the plan as it is after a change
    function dropBadNote() { if (S.noteBad) { S.note = null; S.noteBad = false; } }
    // Slide sketch i to the closest legal spot (async so the red state paints first)
    function snapToValid(i, announce) {
        S.busy = true; S.searchIdx = i; refreshUi();   // searchIdx: the sketch whose spot is being looked for (kept on a tab switch)
        const token = ++S.snapToken;
        setTimeout(function () {
            if (!S || token !== S.snapToken) return;
            const s = S.sketches[i];
            const nv = root.HoleGenerator.nearestValidSite(s.plan, s.origin, s.heading, searchEnv(i));
            S.busy = false; S.searchIdx = null;
            if (nv) {
                s.origin = nv.origin; s.heading = nv.heading;
                evaluate(i);
                if (announce) flashNote(tr('bp_moved', 'Flyttade till närmaste lediga plats'));
            } else {
                evaluate(i);
                flashNote(tr('bp_none', 'Ingen ledig plats här – flytta hålet'), true);
            }
            revalidateOthers(i);
            refreshUi();
        }, 30);
    }
    function settle(i) {
        S.touched = true;   // a sketch moved, turned or got a new par or shape
        dropBadNote();
        S.sketches[i].failed = null;   // changed since the build that failed: the plan's own check says the rest
        evaluate(i);
        if (!S.sketches[i].ev.ok) snapToValid(i, true);
        else { revalidateOthers(i); refreshUi(); }
    }
    function newShape() {
        const s = cur();
        s.shape = withType(s.shape, dealType(s.par, s, s.shape.type));
        redraw(s, 0);
        const name = typeName(s.shape);
        if (name) flashNote('🎲 ' + name);
        settle(S.sel);
        if (!S.busy && pondRests(S.sel) && S.note) { S.note = null; refreshUi(); }   // no room for the pond it is named after
    }
    // Bend (left / straight / right) and length (short / mid / long) buttons: only that changes, the green, the bunkers and the tee's place
    // stay (shape.keep, HoleGenerator.buildPlan). Tapping the active one takes the choice away: the hole is as it was drawn at first
    function setShape(key, val) {
        const s = cur(), to = { keep: true };
        to[key] = s.shape[key] === val ? null : val;
        s.shape = Object.assign({}, s.shape, to);
        s.plan = root.HoleGenerator.planFor(s.par, s.seed, s.shape);
        settle(S.sel);
    }
    // A pond beside the selected hole: 'GREEN', 'SIDE' or none. The hole keeps its form and its place
    function setPond(kind) {
        const s = cur(), val = kind === 'NONE' ? null : kind;
        if ((pondRests(S.sel) ? null : s.shape.pond || null) === val) return;
        s.shape = Object.assign({}, s.shape, { pond: val });
        delete s.shape.pondAuto;   // the player's own choice from here on
        S.touched = true; s.failed = null; S.note = null; S.noteBad = false;
        refreshUi();
    }
    // Few, normal or many bunkers on the selected hole: 'FEW', 'MANY' or none. The rest of the hole stays (shape.keep)
    function setSand(kind) {
        const s = cur(), val = kind === 'NORMAL' ? null : kind;
        if ((s.shape.sand || null) === val) return;
        s.shape = Object.assign({}, s.shape, { keep: true, sand: val });
        s.plan = root.HoleGenerator.planFor(s.par, s.seed, s.shape);
        settle(S.sel);
    }
    function setPar(par) {
        const s = cur();
        if (par === s.par) return;
        s.par = par;
        newShape();
    }
    function turn(delta) {
        cur().heading += delta;
        settle(S.sel);
    }
    // The par a new sketch for hole idx starts with. A par the player set on the hole (anything but the default 4) is kept;
    // otherwise the course gets a mix: the par of 4, 3 and 5 used least on the plate so far (built holes and sketches), not the
    // same as the hole before it when that ties, preferring 4, then 3, then 5. holes / sketches: the map's lists.
    function suggestPar(idx, holes, sketches) {
        const HG = root.HoleGenerator, all = root.courseHoles || [], h = all[idx];
        if (h && h.par && h.par !== 4) return clamp(h.par, 3, 6);
        const count = { 3: 0, 4: 0, 5: 0 }, parOf = {};
        const total = Math.min(root.MAX_HOLES || all.length, all.length);
        for (let i = 0; i < total; i++) {
            const k = holes.indexOf(i);
            if (k >= 0 && k < sketches.length) parOf[i] = sketches[k].par;
            else if (i !== idx && all[i] && !HG.holeIsEmpty(all[i])) parOf[i] = all[i].par;
        }
        Object.keys(parOf).forEach(function (i) { if (count[parOf[i]] !== undefined) count[parOf[i]]++; });
        const prev = parOf[idx - 1], pref = [4, 3, 5];
        // a plate for a place in a collection: the hole's par in the whole course's par plan (collection-build.js parPlan), which
        // spreads the usual mix (about 4 par 3s, 10 par 4s and 4 par 5s in 18 holes) over the round around the pars the other plates
        // and this plate's other holes already have, instead of one of each on every plate
        const plan = collectionPlan(parOf, idx);
        if (plan) return plan.plan[plan.first - 1 + idx];
        return pref.slice().sort(function (a, b) {
            return (count[a] - count[b]) || ((a === prev ? 1 : 0) - (b === prev ? 1 : 0)) || (pref.indexOf(a) - pref.indexOf(b));
        })[0];
    }
    // What comes after sketch i in the round: { plan } when the next hole is empty and not sketched yet, { tee } when the next
    // hole stands there already, planned or built (its back tee), else null. The next hole's shape is drawn now (S.pending) and kept for when it is added, so
    // the look-ahead tests the very shape that will have to fit.
    function lookAhead(i) {
        const HG = root.HoleGenerator, next = S.holes[i] + 1, k = S.holes.indexOf(next);
        if (k >= 0) {
            if (k < S.sketches.length) return { tee: S.sketches[k].origin };   // planned already: it stands there, and this green has to come to it
            const par = suggestPar(next, S.holes, S.sketches);
            S.pending = S.pending || {};
            if (!S.pending[next] || S.pending[next].par !== par) {
                const pend = { par: par, shape: withType({ dogleg: null, len: null, keep: true }, dealType(par, S.pending[next])) };
                redraw(pend, 0);
                S.pending[next] = pend;
            }
            return { plan: S.pending[next].plan };
        }
        const h = root.courseHoles && root.courseHoles[next];
        const tb = h && (h.teeBoxes || []).filter(function (t) { return t && t.points && t.points.length >= 3; })[0];
        if (!tb) return null;
        let x = 0, z = 0;
        tb.points.forEach(function (p) { x += p.x; z += p.z; });
        return { tee: { x: x / tb.points.length, z: z / tb.points.length } };
    }
    // Does `plan` (the next hole's shape) fit with its tee near the green of `world` (this hole, placed)? Returns the spot it fits
    // at ({ origin, heading }), or null. env is this hole's environment: its soft neighbours become hard again, and this hole's
    // green is soft for the next tee. The spot is handed on to the next hole's search (S.pending[..].spot -> sketch.hint), which
    // samples other points around the green and could otherwise miss the very spot that was promised here.
    function nextFits(plan, world, env) {
        const HG = root.HoleGenerator, split = HG.obstaclesSplit(world, 'green');
        const hard = env.others.polygons.concat(split.polygons);
        (env.others.soft || []).forEach(function (g) { g.polygons.forEach(function (p) { hard.push(p); }); });
        const env2 = Object.assign({}, env, { keeps: null, others: { points: env.others.points.concat(split.points), polygons: hard, soft: [{ polygons: split.soft, mine: 'tee' }] } });
        const g = world.greenCenter;
        for (let r = 0; r < AHEAD_RINGS.length; r++) for (let a = 0; a < 12; a++) {
            const ang = a / 12 * Math.PI * 2, o = { x: g.x + Math.cos(ang) * AHEAD_RINGS[r], z: g.z + Math.sin(ang) * AHEAD_RINGS[r] };
            for (let t = 0; t < 6; t++) {
                const h = ang + (t - 2.5) * 0.5;
                if (HG.evaluateSite(plan, o, h, env2).ok) return { origin: o, heading: h };
            }
        }
        return null;
    }
    // Find a good starting spot for sketch i: random tries first, then the closest legal spot around a few
    // anchor points, and finally another shape (a crowded map may only have room for a smaller one).
    // Each step runs in its own timer tick (the page stays responsive and the map can be closed) and the
    // whole search shares one deadline (the open-map fallback gets a few seconds of its own).
    // The search starts next to the previous green: rings outward, and from the first ring with room plus the one after it the best
    // spot wins (short walk, no reshaping, and a green that ends away from the map edge, so the NEXT hole also finds room near it).
    // Look-ahead: when the next hole is still to be planned, a spot only counts as good if a typical hole of the next par still
    // fits near ITS green (otherwise the next hole is pushed far away and the walk gets long); when the next hole stands there already,
    // planned or built, the walk from this green to its tee counts too. With no green to walk from (hole 1 planned after hole 2) the rings
    // go round that tee instead, and it is this hole's green that is put on them.
    // A shape that has no room there is swapped for another of the same par a few times (a shorter or straighter one often fits)
    // before the search falls back to the open map.
    function suggest(i) {
        const HG = root.HoleGenerator, s = S.sketches[i];
        const lim = S.half * 0.55, anchors = [[0, 0], [-lim, -lim], [lim, -lim], [-lim, lim], [lim, lim]];
        let deadline = Date.now() + 7000;
        const token = ++S.findToken;
        // the first hole of an empty course starts at the edge of the map, as from a clubhouse, so the round loops around the
        // plate instead of the first hole taking the middle and leaving no room near its green for the next one
        const edge = S.half * 0.78, starts = { W: [-edge, 0], E: [edge, 0], N: [0, -edge], S: [0, edge] };
        // with something to look at round the plate it starts on the open side and plays towards the view (backdrop.js startSide)
        const openSide = (root.Backdrop && root.Backdrop.startSide ? root.Backdrop.startSide() : null) || ['W', 'E', 'N', 'S'][Math.floor(Math.random() * 4)];
        const ahead = lookAhead(i), from = prevGreen(i), toTee = !from && ahead && ahead.tee ? ahead.tee : null;
        const pg = from || toTee || (S.holes[i] === 0 ? { x: starts[openSide][0], z: starts[openSide][1] } : null);
        const rings = toTee ? TEE_RINGS : NEAR_RINGS;
        let round = 0, step = pg ? -2 : -1;
        let ring = 0, cand = 0, best = null, lastRing = rings.length - 1, nearShapes = 0, aheadShapes = 0;
        const score = function (r, ev, env) {
            const g = ev.world.greenCenter, room = Math.min(150, S.half - Math.max(Math.abs(g.x), Math.abs(g.z)));
            let sc = r + ((ev.shaped && ev.shaped.length) ? 60 : 0);
            if (ahead && ahead.tee) sc += Math.hypot(g.x - ahead.tee.x, g.z - ahead.tee.z); else sc -= 0.6 * room;   // room for a next hole that has no spot yet
            // the look-ahead is the expensive part: only for a spot that could still beat the best one found so far
            if (best && sc >= best.score) return { score: sc + NO_NEXT_ROOM, good: false };
            const fit = (ahead && ahead.plan) ? nextFits(ahead.plan, ev.world, env) : null;
            const good = !(ahead && ahead.plan) || !!fit;
            return { score: sc + (good ? 0 : NO_NEXT_ROOM), good: good, fit: fit };
        };
        // the spot the previous hole's placement found for this shape (see nextFits): tried first, the rings may still beat it
        let hint = s.hint && from ? s.hint : null;
        s.hint = null;
        const ANGLES = toTee ? 24 : 16, TURNS = [0, 0.5, -0.5, 1.0, -1.0, 1.5, -1.5, 2.0, -2.0, 2.6, -2.6, Math.PI];   // away from the green first
        if (toTee) { TURNS.length = 0; for (let t = 0; t < 24; t++) TURNS.push((t % 2 ? 1 : -1) * Math.ceil(t / 2) * Math.PI / 12); }   // a whole hole has to fit between the ones that stand: every way in
        S.busy = true; S.searchIdx = i; refreshUi();   // searchIdx: the sketch whose spot is being looked for (kept on a tab switch)
        const finish = function (spot) {
            // no room for the last hole beside the ones suggested before it: the whole plan again, all of its holes together
            if (!spot && S.autoFill && !S.touched) { replan(i); return; }
            S.busy = false; S.searchIdx = null;
            if (spot) { s.origin = spot.origin; s.heading = spot.heading; }
            else { s.origin = { x: -s.plan.length / 2, z: 0 }; s.heading = 0; }
            // hand the next hole the spot its shape was found to fit at, next to this green
            const nextPend = S.pending && S.pending[S.holes[i] + 1];
            if (nextPend) nextPend.spot = (spot && spot.fit && ahead && ahead.plan === nextPend.plan) ? spot.fit : null;
            evaluate(i);
            revalidateOthers(i);
            if (!spot) flashNote(tr('bp_none', 'Ingen ledig plats här – flytta hålet'), true);
            refreshUi();
            autoFillNext(!!spot);
        };
        const tick = function () {
            if (!S || token !== S.findToken) return;
            const env = searchEnv(i);
            let spot = null;
            if (step === -2 && hint) {
                const h0 = hint; hint = null;
                const ev0 = HG.evaluateSite(s.plan, h0.origin, h0.heading, env);
                if (ev0.ok) {
                    const r0 = Math.hypot(h0.origin.x - pg.x, h0.origin.z - pg.z), sc0 = score(r0, ev0, env);
                    best = { origin: h0.origin, heading: h0.heading, score: sc0.score, good: sc0.good, fit: sc0.fit };
                    if (sc0.good) {
                        let k = 0;
                        while (k < rings.length - 1 && rings[k] < r0 - 1) k++;
                        lastRing = Math.min(lastRing, k + 1);
                    }
                }
            }
            if (step === -2) {
                // next to the previous green: a slice of the current ring per tick
                const r = rings[ring], total = ANGLES * TURNS.length, t0 = Date.now();
                while (cand < total && Date.now() - t0 < 25) {
                    const a = Math.floor(cand / TURNS.length) / ANGLES * Math.PI * 2, turn = TURNS[cand % TURNS.length];
                    cand++;
                    const at = { x: pg.x + Math.cos(a) * r, z: pg.z + Math.sin(a) * r };
                    const h = a + turn + (toTee ? Math.PI : 0);   // play away from the green just finished, or in towards the next tee
                    let o = at;
                    if (toTee) { const gc = s.plan.greenCenter, c = Math.cos(h), n = Math.sin(h); o = { x: at.x - (gc.f * c - gc.l * n), z: at.z - (gc.f * n + gc.l * c) }; }
                    const ev = HG.evaluateSite(s.plan, o, h, env);
                    if (!ev.ok) continue;
                    const sc = score(r, ev, env);
                    // the ring search ends one ring after the first spot that leaves room for the next hole
                    // (between a green and a tee that both stand there the walk to that tee counts as much: every ring is looked at)
                    if (sc.good && !(best && best.good) && !(from && ahead && ahead.tee)) lastRing = Math.min(lastRing, ring + 1);
                    if (!best || sc.score < best.score) best = { origin: o, heading: h, score: sc.score, good: sc.good, fit: sc.fit };
                }
                if (cand < total && Date.now() <= deadline) { setTimeout(tick, 0); return; }
                ring++; cand = 0;
                // every spot found leaves the next hole's shape no room near this green: draw the next hole another shape and look
                // again (a crowded plate fits a shorter or differently bent hole), a few times, before settling for a long walk
                // (only in the first seconds of the search: the map must not keep the player waiting for a nicer walk)
                if (best && !best.good && ring >= rings.length && ahead && ahead.plan && aheadShapes < 3 && Date.now() < deadline - 3000) {
                    aheadShapes++;
                    const nextIdx = S.holes[i] + 1, pend = S.pending && S.pending[nextIdx];
                    if (pend) {
                        redraw(pend, aheadShapes);
                        pend.spot = null;
                        ahead.plan = pend.plan;
                        // keep the spot found so far (it may be the only legal one, e.g. the hint), scored against the new shape
                        const keep = best;
                        best = null; ring = 0; lastRing = rings.length - 1;
                        const evK = HG.evaluateSite(s.plan, keep.origin, keep.heading, env);
                        if (evK.ok) {
                            const rK = Math.hypot(keep.origin.x - pg.x, keep.origin.z - pg.z), scK = score(rK, evK, env);
                            best = { origin: keep.origin, heading: keep.heading, score: scK.score, good: scK.good, fit: scK.fit };
                            if (scK.good) {
                                let k = 0;
                                while (k < rings.length - 1 && rings[k] < rK - 1) k++;
                                lastRing = Math.min(lastRing, k + 1);
                            }
                        }
                        setTimeout(tick, 0);
                        return;
                    }
                }
                if (best && (ring > lastRing || Date.now() > deadline)) return finish(best);
                if (ring >= rings.length) {
                    ring = 0;
                    if (++nearShapes < 5 && Date.now() < deadline) {
                        redraw(s, nearShapes);
                    } else step = -1;
                }
                if (Date.now() > deadline) step = -1;
                // the open-map search gets time of its own: a slow device must not end with no spot at all
                if (step === -1) deadline = Math.max(deadline, Date.now() + 4000);
                setTimeout(tick, 0);
                return;
            }
            if (step === -1) {
                const res = HG.place(s.plan, HG.mulberry32((s.seed ^ 0x5bd1e995) >>> 0), env);
                if (res) spot = { origin: { x: res.origin.x, z: res.origin.z }, heading: res.heading };
            } else {
                const nv = HG.nearestValidSite(s.plan, { x: anchors[step][0], z: anchors[step][1] }, 0, env, clamp(deadline - Date.now(), 50, 500));
                if (nv) spot = { origin: nv.origin, heading: nv.heading };
            }
            if (spot) return finish(spot);
            if (Date.now() > deadline) return finish(null);
            step++;
            if (step >= anchors.length) {
                if (++round >= 3) return finish(null);
                step = -1;   // the ring search near the previous green is not repeated: a new shape rarely changes the answer there
                redraw(s, 2);
            }
            setTimeout(tick, 0);
        };
        setTimeout(tick, 40);
    }
    // The holes one after another found no room for the last one (a coast, dunes, a canyon: little ground a long hole fits on, and the first
    // holes took it). Then all of them are looked for together: spots each hole could have on the ground alone, more and more of them, and the
    // set that stands clear of each other with the shortest walks. A par 5, then a par 4, gives way to a shorter hole when the ground has no
    // such set (not a par the player gave the hole). Last, the holes that do fit are kept. In slices, like suggest: the map stays alive.
    function scenicPlate() { return root.CourseWorlds && root.CourseWorlds.scenic ? root.CourseWorlds.scenic() : null; }
    const REPLAN = { first: 5000, then: 3500, polish: 1200, scenic: 3500, tees: 150, pool: 70 };
    let planTurn = Math.floor(Math.random() * 100);   // which of the chosen sets comes next
    function replan(i) {
        const HG = root.HoleGenerator, token = ++S.findToken, holes = S.holes.slice().sort(function (a, b) { return a - b; }), n = holes.length, limit = S.half - 25;   // in the order they are played
        // the pars of the holes without a sketch, one after the other: each is chosen with the ones before it
        const known = S.holes.slice(0, S.sketches.length), drawn = S.sketches.slice();
        let pars = holes.map(function (idx) {
            const k = known.indexOf(idx);
            if (k >= 0) return drawn[k].par;
            const par = suggestPar(idx, known, drawn);
            known.push(idx); drawn.push({ par: par });
            return par;
        });
        const fixed = holes.map(function (idx) { const h = root.courseHoles && root.courseHoles[idx]; return !!(h && h.par && h.par !== 4); });
        const envs = holes.map(function (idx) { return Object.assign({}, S.baseEnv, { others: HG.neighbourOthers(S.baseEnv.others, idx) }); });
        // on a plate of a ready-made world the finest spots decide, greens by the sea, and not how close the holes lie: they are played one by one
        const scenic = scenicPlate();
        // a fresh plate of a world starts from one of its chosen sets of holes, the next one each time (arcade-worlds.js plans)
        const sets = scenic && n === 3 && S.sketches.length < 2 && !fixed.some(Boolean) && envs.every(function (e) { return !(e.others && e.others.polygons && e.others.polygons.length); }) ? scenic.plans : [];
        const pins = sets.length ? sets[planTurn++ % sets.length] : null;
        if (pins) pars = pins.map(function (q) { return q[0]; });
        const start = !scenic && root.Backdrop && root.Backdrop.startSide ? root.Backdrop.startSide() : null;
        let pools = pars.map(function () { return []; }), draws = pars.map(function () { return null; }), best = null, some = null, had = null, turn = 0, shorter = [];   // had: the most that had room before a hole was made shorter
        let until = Date.now() + REPLAN.first;
        const tees = [], teesUntil = Date.now() + (pins ? 0 : 1500);   // on a plate of a world: tees with a fine view, found first; most holes are then tried from one of them
        const pinsUntil = Date.now() + 3000;   // a set with no room after that gets help from the rest of the plate
        let longer = !!pins;
        S.busy = true; S.searchIdx = i; refreshUi();
        // does a (the hole at place p) stand clear of b (at q), seen from both?
        const seenFrom = function (a, p, b, q) {
            const part = holes[q] === holes[p] - 1 ? 'green' : (holes[q] === holes[p] + 1 ? 'tee' : null), w = part ? HG.obstaclesSplit(b.world, part) : HG.obstaclesOf(b.world);
            return HG.evaluateSite(a.plan, a.origin, a.heading, { half: S.half, others: { points: w.points, polygons: w.polygons, soft: part ? [{ polygons: w.soft, mine: part === 'green' ? 'tee' : 'green' }] : [] } }).ok;
        };
        const clear = function (a, p, b, q) { return seenFrom(a, p, b, q) && seenFrom(b, q, a, p); };
        const cost = function (set) {
            let c = 0;
            set.forEach(function (o, k) {
                if (!o) return;
                if (o.shaped) c += scenic ? 15 : 40;
                if (scenic) { c -= o.fine - 1.5 * Math.max(0, 60 - o.fine); return; }   // three good ones rather than one great and two dull
                const next = set[k + 1];
                if (next && holes[k + 1] === holes[k] + 1) c += Math.hypot(next.origin.x - o.world.greenCenter.x, next.origin.z - o.world.greenCenter.z);
            });
            // hole 1 of a new course starts on the open side and plays towards the view, as in suggest
            if (start && set[0] && holes[0] === 0) c += 0.3 * (S.half + (start === 'W' ? set[0].origin.x : start === 'E' ? -set[0].origin.x : start === 'N' ? set[0].origin.z : -set[0].origin.z));
            return c;
        };
        // every set a new spot makes with the ones there are; the best whole one, and the best that lacks some holes
        const join = function (o, p) {
            const set = pars.map(function () { return null; });
            set[p] = o;
            const rest = pars.map(function (x, k) { return k; }).filter(function (k) { return k !== p; });
            const go = function (r, have) {
                if (r === rest.length) {
                    if (have < n && (best || (some && some.have > have))) return;
                    const c = cost(set);
                    if (have === n) { if (!best || c < best.cost) best = { set: set.slice(), cost: c }; }
                    else if (!some || some.have < have || c < some.cost) some = { set: set.slice(), cost: c, have: have };
                    return;
                }
                const k = rest[r];
                pools[k].forEach(function (b) {
                    for (let m = 0; m < n; m++) if (set[m] && !(m === p ? near(b, k, o, p) : clear(b, k, set[m], m))) return;
                    set[k] = b; go(r + 1, have + 1); set[k] = null;
                });
                if (!best) go(r + 1, have);
            };
            const seen = new Map(), near = function (b, k, a, q) { if (!seen.has(b)) seen.set(b, clear(b, k, a, q)); return seen.get(b); };
            go(0, 1);
        };
        const sample = function (p) {
            let d = draws[p];
            if (!d || ++d.n > 14) {
                d = draws[p] = { par: pars[p], shape: withType({ dogleg: null, len: null, keep: true }, dealType(pars[p])), n: 0 };
                redraw(d, Math.random() < 0.6 ? 2 : 0);   // an ordinary hole asks for less than one with a type
            }
            const over = d.par === 3 && Math.random() < 0.5 ? tees.filter(function (t) { return t.over; }) : [], some = over.length ? over : tees;   // a short hole over water, where there is one
            const pin = pins && (best || Date.now() < pinsUntil || Math.random() < 0.5) && pars[p] === pins[p][0] && pins[p].length > 1 ? { x: pins[p][1], z: pins[p][2], heading: pins[p][3] * Math.PI / 180 } : null;
            const from = pin || some.length && Math.random() < 0.85 ? some[Math.floor(Math.random() * some.length)] : null, near5 = function (v) { return v + (Math.random() * 2 - 1) * (pin ? 3 : 5); };
            const o = from ? { x: near5(from.x), z: near5(from.z) } : { x: (Math.random() * 2 - 1) * limit, z: (Math.random() * 2 - 1) * limit };
            const h = from ? from.heading + (Math.random() * 2 - 1) * (pin ? 0.05 : 0.12) : Math.random() * Math.PI * 2, ev = HG.evaluateSite(d.plan, o, h, envs[p]);
            if (ev.ok) offer(p, d, o, h, ev);
        };
        const offer = function (p, d, o, h, ev) {
            const spot = { par: d.par, seed: d.seed, shape: d.shape, plan: d.plan, origin: o, heading: h, world: ev.world, shaped: !!(ev.shaped && ev.shaped.length) };
            if (scenic) spot.fine = scenic(ev.world.tee, ev.world.aim || ev.world.greenCenter, ev.world.greenCenter, ev.carry ? ev.carry.back : 0);
            join(spot, p);
            if (pools[p].length < REPLAN.pool) pools[p].push(spot);
            else if (scenic) {   // the finest are kept
                let w = 0;
                pools[p].forEach(function (b, k) { if (b.fine < pools[p][w].fine) w = k; });
                if (pools[p][w].fine < spot.fine) pools[p][w] = spot;
            } else pools[p][Math.floor(Math.random() * REPLAN.pool)] = spot;
        };
        const done = function (set) {
            S.busy = false; S.searchIdx = null; S.pending = null; S.autoFill = false; S.treeCache = {};
            if (!set) {   // nothing at all: as before, the player moves it
                const s = S.sketches[i];
                s.origin = { x: -s.plan.length / 2, z: 0 }; s.heading = 0;
                evaluate(i); revalidateOthers(i);
                flashNote(tr('bp_none', 'Ingen ledig plats här – flytta hålet'), true);
                refreshUi();
                return;
            }
            // each hole keeps its number: those with room first, as they are played, then the empty ones without a sketch
            const list = set.filter(Boolean);
            S.holes = holes.filter(function (h, k) { return set[k]; }).concat(holes.filter(function (h, k) { return !set[k]; }));
            S.sketches = list.map(function (o) { return Object.assign(makeSketch(o.par), { seed: o.seed, shape: o.shape, plan: o.plan, origin: o.origin, heading: o.heading }); });
            evaluateAll();
            S.sel = 0;
            if (list.length < n) flashNote(tr('bp_some', '{n} hål fick plats på den här marken. Lägg till ett själv om du vill ha fler.').replace('{n}', list.length), false);
            else if (shorter.length) flashNote(tr('bp_shorter', '{n} hål föreslagna. Marken gav inte plats åt ett längre hål.').replace('{n}', n), false);
            else flashNote(tr('bp_filled', '{n} hål föreslagna. Tryck på ett hål för att ändra det.').replace('{n}', n), false);
            refreshUi();
        };
        let whole = !!pins && pins.every(function (q) { return q.length > 4; });
        const tick = function () {
            if (!S || token !== S.findToken) return;
            const t0 = Date.now();
            if (whole) {   // the chosen set as it was found, shapes and all; without room for one of them (another hole generator) the search goes on from its tees
                whole = false;
                pins.forEach(function (q, p) {
                    const d = { par: q[0], seed: q[4], shape: withType({ dogleg: null, len: null, keep: true }, q[5] || null) }, o = { x: q[1], z: q[2] }, h = q[3] * Math.PI / 180;
                    d.plan = HG.planFor(d.par, d.seed, d.shape);
                    const ev = HG.evaluateSite(d.plan, o, h, envs[p]);
                    if (ev.ok) offer(p, d, o, h, ev);
                });
                if (best) return done(best.set);
            }
            if (scenic && tees.length < REPLAN.tees && t0 < teesUntil) {
                while (Date.now() - t0 < 25) { const t = scenic.tee(limit); if (t) tees.push(t); }
                setTimeout(tick, 0);
                return;
            }
            while (Date.now() - t0 < 25) {
                // the hole with the fewest spots every other time: it is the one that decides
                let p = turn++ % n;
                if (turn % 2) pools.forEach(function (q, k) { if (q.length < pools[p].length) p = k; });
                const was = !!best;
                sample(p);
                if (best && !was) until = Math.min(until, Date.now() + (scenic ? REPLAN.scenic : REPLAN.polish));   // a little longer for shorter walks
            }
            if (Date.now() < until) { setTimeout(tick, 0); return; }
            if (scenic && best && !longer && best.cost > -60 * n) { longer = true; until = Date.now() + REPLAN.scenic; setTimeout(tick, 0); return; }   // not fine enough yet: once more
            if (best) return done(best.set);
            // the longest hole that may change gives way: a par 5 to a par 4, then a par 4 to a par 3
            let k = -1;
            pars.forEach(function (par, j) { if (!fixed[j] && par > 3 && (k < 0 || par > pars[k] || (par === pars[k] && pools[j].length < pools[k].length))) k = j; });
            if (k >= 0 && shorter.length < 2) {
                if (some && (!had || some.have > had.have)) had = some;
                pars[k]--; shorter.push(k); pools[k] = []; draws[k] = null; some = null;
                until = Date.now() + REPLAN.then;
                setTimeout(tick, 0);
                return;
            }
            if (had && !(some && some.have > had.have)) some = had;   // shorter holes were no help: the ones there were
            done(some && some.set);   // the holes that do fit
        };
        setTimeout(tick, 0);
    }
    // Where hole idx goes among the n planned ones, which stand first in `holes` in the order they are played
    function placeOf(holes, n, idx) { let at = 0; while (at < n && holes[at] < idx) at++; return at; }
    function addHole() {
        if (S.busy || S.sketches.length >= S.holes.length) return;
        if (!S.autoFill) S.touched = true;
        // the par: see suggestPar (building syncs the hole to its sketch's par)
        const idx = S.holes[S.sketches.length];
        const par = suggestPar(idx, S.holes, S.sketches), sk = makeSketch(par);
        // the shape the previous hole's placement already made room for
        const pend = S.pending && S.pending[idx];
        if (pend && pend.par === par) { sk.seed = pend.seed; sk.plan = pend.plan; sk.shape = Object.assign({}, pend.shape || { dogleg: null, len: null }); sk.hint = pend.spot || null; }
        if (S.pending) delete S.pending[idx];
        const at = placeOf(S.holes, S.sketches.length, idx);
        S.holes.splice(S.sketches.length, 1); S.holes.splice(at, 0, idx);
        S.sketches.splice(at, 0, sk);
        S.sel = at;
        S.note = null; S.noteBad = false;
        suggest(S.sel);
    }
    // A fresh plan fills itself: when a sketch has found its spot the next empty hole gets one, until every empty hole on the
    // plate has a suggestion. It stops at a sketch that found no spot (that one needs the player first); then hole 1 is selected.
    function autoFillNext(found) {
        if (!S || !S.autoFill) return;
        if (found && S.sketches.length < S.holes.length) { addHole(); return; }
        S.autoFill = false;
        if (found && S.sketches.length > 1) {
            S.sel = 0;
            flashNote(tr('bp_filled', '{n} hål föreslagna. Tryck på ett hål för att ändra det.').replace('{n}', S.sketches.length), false);
        }
        refreshUi();
    }
    function removeHole() {
        if (!S.busy && S.sketches.length >= 2) S.touched = true;
        if (S.busy || S.sketches.length < 2) return;
        dropBadNote();
        S.sketches.splice(S.sel, 1);
        S.sel = clamp(S.sel, 0, S.sketches.length - 1);
        S.sketches.forEach(function (s, j) { evaluate(j); });
        refreshUi();
    }
    function moveHole(dir) {
        if (!S.busy && S.sel + dir >= 0 && S.sel + dir < S.sketches.length) S.touched = true;
        const j = S.sel + dir;
        if (S.busy || j < 0 || j >= S.sketches.length) return;
        dropBadNote();
        const t = S.sketches[S.sel]; S.sketches[S.sel] = S.sketches[j]; S.sketches[j] = t;
        S.sel = j;
        // new neighbours: a tee that sat close to the old previous green may now be too close to a hole that is not its neighbour
        S.sketches.forEach(function (s, k) { evaluate(k); });
        refreshUi();
    }

    // ---- pointer handling --------------------------------------------------------------------------------
    function toWorldPt(e) {
        const r = S.canvas.getBoundingClientRect();
        const px = (e.clientX - r.left) * (S.C / r.width), py = (e.clientY - r.top) * (S.C / r.height);
        const w = S.zoom.toWorld(px, py);
        return { px: px, py: py, x: w.x, z: w.z };
    }
    function onDown(e) {
        if (!S || (e.pointerType === 'mouse' && e.button !== 0)) return;   // the other mouse buttons move nothing
        e.preventDefault();
        // a second finger makes it a pinch / two-finger drag of the map: whatever the first finger began is undone
        if (S.zoom.pointerDown(e, S.canvas.getBoundingClientRect())) {
            if (S.drag && S.drag.undo) {
                const u = S.drag.undo;
                u.placements.forEach(function (pl, k) { const sk = S.sketches[k]; if (sk) { sk.origin = pl.origin; sk.heading = pl.heading; } });
                S.sel = u.sel;
                S.sketches.forEach(function (sk, k) { evaluate(k); });
                refreshUi();
            }
            S.drag = null;
            return;
        }
        if (S.busy) return;
        const p = toWorldPt(e);
        S.dropNote = null;
        // a built hole under the finger (and no sketch of the plan): select it, its card offers to edit it in the builder
        const onSketch = S.sketches.some(function (sk) { return hitSketch(sk, p.x, p.z); }) ||
            [S.handles && S.handles.green, S.handles && S.handles.tee].some(function (h) { return h && Math.hypot(p.px - h.x, p.py - h.y) < 24; });
        const built = onSketch ? -1 : CM.builtHoleAt(p.x, p.z, 14 / pxPerM(), { skip: S.holes });
        if (built >= 0 || !S.sketches.length) {
            if (S.builtSel !== (built >= 0 ? built : null)) S.builtTreeChoice = false;
            S.builtSel = built >= 0 ? built : null;
            S.drag = null;
            refreshUi();
            return;
        }
        S.builtSel = null;
        S.snapToken++; S.note = null; S.noteBad = false;
        const near = function (h) { return h && Math.hypot(p.px - h.x, p.py - h.y) < 24; };
        let s = cur();
        // what to put back if this turns into a pinch: the finger may have moved the selected hole, or selected and moved another one
        const undo = { sel: S.sel, placements: S.sketches.map(function (sk) { return { origin: sk.origin, heading: sk.heading }; }) };
        if (near(S.handles && S.handles.green)) S.drag = { mode: 'rotate' };
        else if (near(S.handles && S.handles.tee) || hitSketch(s, p.x, p.z)) S.drag = { mode: 'move', dx: s.origin.x - p.x, dz: s.origin.z - p.z };
        else {
            // another sketch under the finger? select and move it
            let hit = -1;
            for (let i = S.sketches.length - 1; i >= 0; i--) if (i !== S.sel && hitSketch(S.sketches[i], p.x, p.z)) { hit = i; break; }
            if (hit >= 0) { S.sel = hit; s = cur(); S.drag = { mode: 'move', dx: s.origin.x - p.x, dz: s.origin.z - p.z }; }
            // beside every hole: nothing moves (a tap there used to send the selected hole across the map)
        }
        if (S.drag) { S.drag.undo = undo; S.drag.px = p.px; S.drag.py = p.py; }
        if (S.drag) try { S.canvas.setPointerCapture(e.pointerId); } catch (err) { /* older browsers */ }
        queueEval();
    }
    function onMove(e) {
        if (!S) return;
        if (S.zoom.pointerMove(e, S.canvas.getBoundingClientRect())) { e.preventDefault(); return; }
        if (!S.drag) return;
        e.preventDefault();
        const p = toWorldPt(e), s = cur();
        // a finger that only selects a hole is never quite still
        if (!S.drag.moved && Math.hypot(p.px - S.drag.px, p.py - S.drag.py) < TAP_PX) return;
        S.drag.moved = true;
        if (S.drag.mode === 'move') s.origin = { x: p.x + S.drag.dx, z: p.z + S.drag.dz };
        else {
            const gc = s.plan.greenCenter, phi = Math.atan2(gc.l, gc.f);
            s.heading = Math.atan2(p.z - s.origin.z, p.x - s.origin.x) - phi;
        }
        queueEval();
    }
    function onUp(e) {
        if (!S) return;
        if (e && S.zoom.pointerUp(e)) { S.drag = null; return; }
        if (!S.drag) return;
        const moved = S.drag.moved;
        S.drag = null;
        if (moved) settle(S.sel); else refreshUi();   // a tap selects the hole and changes nothing
    }
    function queueEval() {
        if (S.raf) return;
        S.raf = requestAnimationFrame(function () {
            if (!S) return;
            S.raf = 0;
            evaluate(S.sel);
            refreshUi();
        });
    }

    // ---- build -------------------------------------------------------------------------------------------
    function build() {
        if (!S || S.busy || S.viewLoading || !S.sketches.length || !S.sketches.every(function (s) { return s.ev && s.ev.ok; })) return;
        const jobs = S.sketches.map(function (s, i) {
            return { idx: S.holes[i], par: s.par, seed: s.seed, shape: s.shape, mow: S.mow, placement: { x: s.origin.x, z: s.origin.z, heading: s.heading } };
        });
        const ponds = pondsNow();
        jobs.forEach(function (j, i) {
            const s = S.sketches[i], rests = pondRests(i);
            if (s.shape.pond && !rests) j.pond = ponds[i] || null;
            if (!rests && root.HoleGenerator.typeHolds(s.shape)) j.type = s.shape.type;
        });
        // the trees along each hole keep clear of the other holes and ponds this build plans, built or still to come
        const worlds = S.sketches.map(function (s) { return s.ev && s.ev.ok ? s.ev.world : null; });
        // and are of the kinds the course has now: the trees of one hole do not change the mix for the next, and the 3D view shows the same ones
        const mix = root.HoleGenerator.treePool();
        if (S.trees !== 'NONE') jobs.forEach(function (j, i) { j.trees = { density: S.trees, planned: worlds.filter(function (w, k) { return k !== i && w; }), ponds: pondOutlines(), mix: mix, at: treesOf(i) }; });
        const parts = root._hgParts || null;
        // the plan as it is now: the holes that cannot be built come back in it, where they were (see runJobs)
        const plan = keepOf(S);
        close(true);
        building = plan;
        runJobs(jobs, parts, 0, [], plan);
    }
    // One hole at a time, with a pause in between so the progress message can paint
    // Why a hole could not be built, in words: the blueprint's own reasons for a spot that no longer works, else the kind of failure
    function failText(f) {
        if (!f) return tr('bp_fail_unknown', 'okänt fel');
        if (f.code === 'site' && f.reasons && f.reasons.length) return reasonText(f.reasons[0]);
        if (f.code === 'error') return tr('bp_fail_error', 'fel i byggaren');
        if (f.code === 'not_empty') return tr('bp_fail_not_empty', 'hålet har redan delar');
        return tr('bp_fail_unknown', 'okänt fel');
    }
    // After a build that went through: a small card that offers the next step, the Omgivning tab (it goes away by itself)
    function offerNextStep(n) {
        if (!root.CourseMap || typeof root.openBackdropMap !== 'function' || (root.CourseWorlds && root.CourseWorlds.here())) return;   // (a ready-made world has its surroundings)
        const old = document.getElementById('bp-next');
        if (old) old.remove();
        const card = document.createElement('div');
        card.id = 'bp-next';
        card.setAttribute('role', 'status');
        card.style.cssText = 'position:fixed; left:50%; bottom:24px; transform:translateX(-50%); z-index:99999; display:flex; align-items:center; gap:10px; max-width:calc(100vw - 32px); box-sizing:border-box; padding:10px 10px 10px 14px; border-radius:14px; background:#0f172a; border:1px solid #334155; box-shadow:0 8px 24px rgba(0,0,0,0.45); color:#f1f5f9; font-size:14px; font-weight:bold;';
        const txt = document.createElement('span');
        txt.textContent = '✓ ' + tr('bp_built_n', '{n} hål byggda').replace('{n}', n);
        txt.style.whiteSpace = 'nowrap';
        const go = btn(tr('bp_next_surround', 'Fortsätt: Omgivning →'), function () { card.remove(); root.CourseMap.openTab('surround'); }, 'background:#14532d; color:#f8fafc; min-height:40px; padding:0 12px;');
        const x = btn('✕', function () { card.remove(); }, 'min-width:40px;');
        x.setAttribute('aria-label', tr('bp_cancel', 'Stäng'));
        [txt, go, x].forEach(function (el) { card.appendChild(el); });
        document.body.appendChild(card);
        // the 15 s count from when the card is on screen: right after a build the page can be busy for many seconds on a slow computer
        // (and in the browser tests, which draw in software), and a card timed from its creation went away before it was ever seen
        const later = typeof root.requestAnimationFrame === 'function' ? root.requestAnimationFrame.bind(root) : function (f) { setTimeout(f, 0); };
        later(function () { later(function () { setTimeout(function () { if (card.parentNode) card.remove(); }, 15000); }); });
    }
    // failed: [{ no: hole number, why: text }]; plan: the plan that was built (keepOf), for the holes that fail
    function runJobs(jobs, parts, k, failed, plan) {
        const HG = root.HoleGenerator;
        failed = failed || [];
        if (k >= jobs.length) {
            building = null;
            // only an empty hole can stay in the plan: one that got parts of its own meanwhile, or that could not be taken back, is the builder's
            const again = plan ? failed.filter(function (f) { return HG.holeIsEmpty(root.courseHoles[f.no - 1]); }) : [];
            const dry = jobs.filter(function (j) { return j.dry; }).map(function (j) { return holeNumberOf(j.idx); });
            root._bpLastBuild = { jobs: jobs.length, failed: failed, noPond: dry };   // read by the smoke test and when debugging a report
            // the device's working copy at once: the autosave runs once a minute, and a page closed before that lost the last holes built
            if (!again.length && typeof root.saveQuickDraft === 'function') root.saveQuickDraft(true);
            if (jobs.length > 1 || failed.length) {
                if (typeof root.changeHoleTo === 'function') root.changeHoleTo((failed.length ? jobs.filter(function (j) { return j.idx + 1 === failed[0].no; })[0] : jobs[0]).idx);
                if (failed.length) {
                    const list = failed.map(function (f) { return tr('bp_hole', 'Hål') + ' ' + holeNumberOf(f.no - 1) + ': ' + f.why; }).join(' · ');
                    toast((again.length ? tr('bp_done_some_n', '⚠️ {b} av {n} hål byggda. Kartan visar det som inte gick.') : tr('bp_done_some', '⚠️ {b} av {n} hål byggda.')).replace('{b}', jobs.length - failed.length).replace('{n}', jobs.length) + ' (' + list + ')', '#f59e0b');
                } else toast(tr('bp_done_all', '🗺️ Alla hål byggda! Ångra tar bort ett hål i taget.'), '#4ade80');
            }
            if (dry.length && !failed.length) toast(tr('bp_pond_missed', '💧 Dammen fick inte plats vid hål {h}. Resten är byggt.').replace('{h}', dry.join(', ')), '#f59e0b');
            if (again.length) {
                // the holes that failed stay in the plan, marked with why, and the map opens on the first of them: move it, turn it
                // or pick a new shape, and build again (the holes that were built drop out of the plan, see restorePlan)
                const why = {}, holes = [], sketches = [];
                again.forEach(function (f) { why[f.no - 1] = f.why; });
                plan.sketches.forEach(function (sk, i) {
                    const h = plan.holes[i];
                    if (why[h] == null) return;   // built: not part of the plan any more
                    sk.failed = why[h]; holes.push(h); sketches.push(sk);
                });
                plan.holes.slice(plan.sketches.length).forEach(function (h) { if (holes.indexOf(h) < 0) holes.push(h); });
                plan.holes = holes; plan.sketches = sketches;
                plan.sel = Math.max(0, holes.indexOf(again[0].no - 1));
                plan.searching = null;
                root._bpKeep = plan;
                if (typeof root.saveQuickDraft === 'function') root.saveQuickDraft(true);
                setTimeout(function () { if (!S && root._bpKeep === plan) open(); }, 400);
            }
            if (!failed.length) offerNextStep(jobs.length);
            return;
        }
        const job = jobs[k];
        toast(jobs.length > 1 ? tr('bp_busy_n', '⏳ Bygger hål {i} av {n}…').replace('{i}', k + 1).replace('{n}', jobs.length) : tr('hg_busy', '⏳ Bygger hålet…'), '#a855f7');
        setTimeout(function () {
            const step = root.undoTop ? root.undoTop() : null;
            let r = null, fail = null;
            // whatever goes wrong with one hole, the next one is built and the map opens again
            try {
                if (typeof root.changeHoleTo === 'function') root.changeHoleTo(job.idx);
                r = HG.generate({ par: job.par, seed: job.seed, shape: job.shape, mow: job.mow, parts: parts, placement: job.placement, syncPar: true, trees: job.trees || null, pond: job.pond || null });
                if (!r) fail = HG.lastFailure && HG.lastFailure();
            } catch (e) { fail = { code: 'error', message: String((e && e.stack) || e).slice(0, 600) }; console.error('Blueprint build', e); }
            // the builders stopped half-way: the ground and the parts go back to before this hole, so it can stay in the plan and be built again
            if (fail && fail.code === 'error' && root.takeBackStep && root.undoTop() !== step) {
                try { root.takeBackStep(); } catch (e) { console.error('Blueprint build: could not be taken back', e); }
            }
            job.dry = !!r && (job.pond === null || r.pondMissed);   // it asked for a pond and got none
            if (r) root.courseHoles[job.idx]._bpType = job.type || null;   // the next hole planned here gets another
            if (!r) failed.push({ no: job.idx + 1, why: failText(fail), detail: fail });
            runJobs(jobs, parts, k + 1, failed, plan);
        }, 80);
    }

    // ---- the map and the builder ------------------------------------------------------------------------------
    // The card of the built hole that was tapped: "Hål 2 · Par 3 · 152 m" and the way into the builder
    function refreshBuiltCard() {
        const card = S.dom.builtCard, i = S.builtSel;
        const sum = i != null ? CM.holeSummary(i) : null;
        if (!sum) { card.style.display = 'none'; S.builtTreeChoice = false; return; }
        const pick = !!S.builtTreeChoice;
        const n = (root.placedTrees || []).filter(function (t) { return t && t.bp === i; }).length;
        S.dom.builtText.textContent = pick ? '🌲 ' + (S.C < 440 ? tr('bp_hole', 'Hål') + ' ' + sum.number : tr('bp_trees_for', 'Träd längs hål {h}').replace('{h}', sum.number) + (n ? ' (' + n + ')' : ''))
            : tr('bp_hole', 'Hål') + ' ' + sum.number + ' · Par ' + sum.par + (sum.length ? ' · ' + sum.length + ' m' : '');
        [S.dom.builtTrees, S.dom.builtSwap, S.dom.builtEdit].forEach(function (b) { b.style.display = pick ? 'none' : ''; });
        S.dom.treePick.concat([S.dom.builtBack]).forEach(function (b) { b.style.display = pick ? '' : 'none'; });
        card.style.display = 'flex';
    }
    function flyTo(tee, green) {
        const HG = root.HoleGenerator;
        if (tee && green && HG && HG.focusCamera) HG.focusCamera({ tee: tee, greenCenter: green });
    }
    // Into the builder on built hole i: the map closes (a plan that is not built yet is kept) and the camera flies over the hole
    function editBuilt(i) {
        const sum = CM.holeSummary(i), n = S.sketches.length;
        close(true, true, true);
        if (typeof root.changeHoleTo === 'function') root.changeHoleTo(i);
        if (sum) flyTo(sum.tee, sum.green);
        toast(tr('bp_editing', '✏️ Hål {h}: ändra det i buildern. 🗺️ öppnar kartan igen.').replace('{h}', sum ? sum.number : i + 1) +
            (n ? ' ' + tr('bp_plan_kept_short', 'Planen ({n} hål) är sparad.').replace('{n}', n) : ''), '#38bdf8');
    }
    // "🌲 Plantera träd" on built hole i: its blueprint trees are replaced by `density` ones (none for 'NONE'), one undo step, clear of
    // the holes still planned on the map; the map then shows them, and the planned holes are checked again (a tree may be in the way)
    function replantBuilt(i, density) {
        const HG = root.HoleGenerator;
        if (!HG || typeof HG.replantTrees !== 'function') return;
        const planned = S.sketches.map(function (s) { return s.ev && s.ev.ok ? s.ev.world : null; }).filter(Boolean);
        const n = HG.replantTrees(i, density, planned, null, pondOutlines());
        if (n === null) { toast(tr('bp_trees_no_hole', '⚠️ Hålet behöver en green och en tee för att få träd.'), '#f59e0b'); return; }
        S.baseEnv.objects = HG.collectObjects();
        S.treeCache = {};
        S.sketches.forEach(function (sk, k) { if (sk.ev) evaluate(k); });
        S.builtTreeChoice = false;
        const no = (CM.holeSummary(i) || {}).number || i + 1;
        toast(n ? tr('bp_trees_planted', '🌲 {n} träd längs hål {h}. Ångra i buildern tar bort dem.').replace('{n}', n).replace('{h}', no)
            : tr('bp_trees_removed', '🌲 Träden längs hål {h} är borttagna. Ångra i buildern tar tillbaka dem.').replace('{h}', no), '#4ade80');
        refreshUi();
    }
    // "Byt ut": built hole i is emptied (HoleGenerator.clearHole, one undo step) and planned again where it stood: a new sketch
    // with its par, its back tee where the tee was and the green toward where the flag was, so another par or a new shape can be
    // picked and the hole built again. The rest of the plan stays; the map opens again on the new sketch.
    function replaceBuilt(i) {
        const HG = root.HoleGenerator, h = (root.courseHoles || [])[i], sum = CM.holeSummary(i);
        if (!h || !sum || typeof HG.clearHole !== 'function') return;
        const okWas = {};
        S.sketches.forEach(function (s, k) { okWas[S.holes[k]] = !!(s.ev && s.ev.ok); });
        const keep = S.sketches.length ? keepOf(S) : { holes: S.holes.slice(), sel: 0, mow: S.mow, trees: S.trees, pending: null, searching: null, sketches: [] };
        // so do its bunkers: one is few, more than a hole usually gets (3 on a par 3, else 5) is many
        const nSand = (h.bunkers || []).length, sandWas = nSand === 1 ? 'FEW' : (nSand > ((h.par || 4) === 3 ? 3 : 5) ? 'MANY' : null);
        const pondWas = ((h.ponds || [])[0] || {}).kind;   // it goes with the hole; the new plan asks for the same kind
        if (!HG.clearHole(i)) { toast(tr('bp_swap_failed', '⚠️ Hålet kunde inte tas bort helt. Ångra i buildern och försök igen.'), '#ef4444'); return; }
        const sk = makeSketch(clamp(h.par || 4, 3, 6));
        if (pondWas) { sk.shape.pond = pondWas; delete sk.shape.pondAuto; }   // the player's own from here on, also on a hole type that brings one
        if (sandWas) { sk.shape = Object.assign({}, sk.shape, { keep: true, sand: sandWas }); sk.plan = HG.planFor(sk.par, sk.seed, sk.shape); }
        if (sum.tee && sum.green) {
            const gc = sk.plan.greenCenter;
            sk.origin = { x: sum.tee.x, z: sum.tee.z };
            sk.heading = Math.atan2(sum.green.z - sum.tee.z, sum.green.x - sum.tee.x) - Math.atan2(gc.l, gc.f);
        }
        keep.holes = keep.holes.filter(function (x) { return x !== i; });
        const at = placeOf(keep.holes, keep.sketches.length, i);
        keep.holes.splice(at, 0, i);
        keep.sketches.splice(at, 0, { par: sk.par, seed: sk.seed, shape: sk.shape, plan: sk.plan, origin: sk.origin, heading: sk.heading, failed: null });
        keep.sel = at;
        keep.searching = null;
        close(false, false, true);
        root._bpKeep = keep;
        open();
        if (!S) return;
        toast(tr('bp_swapped', '🔄 Hål {h} är borttaget och planeras på nytt. Välj par eller 🎲 Ny form och bygg. Ångra i buildern tar tillbaka det.').replace('{h}', sum.number), '#38bdf8');
        // the new shape does not fit the old spot, or takes the room of a planned hole that stood well: the nearest one that works
        if (!cur().ev.ok) settle(S.sel);
        else if (S.sketches.some(function (s, k) { return !s.ev.ok && okWas[S.holes[k]]; })) snapToValid(S.sel, true);
    }
    // "Forma marken här": the map closes with the plan kept and the camera flies to the selected hole's spot; its outline stays in
    // the 3D view (planMarkers) so a hill or a pond can be built where the plan needs it
    function shapeGround() {
        const s = cur(), wp = s && s.ev && s.ev.world, idx = S.holes[S.sel], no = holeNo(S.sel);
        if (!wp) return;
        close(true, true, true);
        if (typeof root.changeHoleTo === 'function') root.changeHoleTo(idx);
        flyTo(wp.tee, wp.greenCenter);
        toast(tr('bp_shaping', '⛰️ Forma marken vid hål {h}. Den blå konturen visar planen. 🗺️ öppnar kartan igen.').replace('{h}', no), '#38bdf8');
    }
    // ---- hills over the whole plate (ground-hills.js) ------------------------------------------------------------
    // The holes stay where they are. Without a seed a few kinds of hills are tried, and those where the planned holes keep their spots are taken
    function groundMoved() {
        S.groundRev = (S.groundRev || 0) + 1;
        S.baseEnv = makeEnv();
        S.terrain = renderTerrain(S.half);
        S.treeCache = {};
    }
    function setHills(level) {
        const GH = root.GroundHills, st = S;
        if (!GH || S.busy || S.viewLoading || (level === 'NONE' && GH.state().level === 'NONE')) return;
        S.busy = true; S.searchIdx = null; S.note = '⏳ ' + tr('bp_ground_wait', 'Formar marken…'); S.noteBad = false;
        refreshUi();
        const token = ++S.snapToken;   // undo meanwhile means never mind
        setTimeout(function () {
            if (S !== st || token !== S.snapToken) return;
            const was = S.sketches.map(function (s) { return !!(s.ev && s.ev.ok); });
            const res = GH.set(level, null, {
                misfits: function (heightAt) {
                    const real = S.baseEnv;
                    S.baseEnv = Object.assign({}, real, { heightAt: heightAt });
                    const n = S.sketches.filter(function (s, i) { return was[i] && !root.HoleGenerator.evaluateSite(s.plan, s.origin, s.heading, envFor(i)).ok; }).length;
                    S.baseEnv = real;
                    return n;
                }
            });
            S.busy = false; S.note = null; S.touched = true;
            if (!res.ok) flashNote(res.why === 'hilly' ? tr('bp_ground_hilly', 'Marken är redan minst så kuperad') : tr('bp_ground_room', 'Det finns för lite fri mark för kullar'), true);
            else {
                groundMoved();
                S.sketches.forEach(function (s, i) { if (s.ev) evaluate(i); });
                const out = S.sketches.map(function (s, i) { return was[i] && !s.ev.ok ? holeNo(i) : 0; }).filter(Boolean);
                if (out.length) flashNote(tr('bp_ground_misfit', 'Hål {h} får inte plats på kullarna. Dra det, eller tryck 🎲 Nya kullar').replace('{h}', out.join(', ')), true);
                else if (level !== 'NONE') flashNote(tr('bp_ground_done', '⛰️ Kullarna är på plats, och hålen ligger kvar'));
            }
            refreshUi();
        }, 40);
    }
    function refreshHills() {
        const level = root.GroundHills ? root.GroundHills.state().level : 'NONE', off = !!(S.busy || S.viewLoading);
        S.dom.hillBtns.forEach(function (b) {
            const on = b.dataset.hills === level;
            b.style.borderColor = on ? '#38bdf8' : '#334155';
            b.style.background = on ? '#0c4a6e' : '#1e293b';
            b.setAttribute('aria-pressed', on ? 'true' : 'false');
            b.disabled = off;
        });
        S.dom.hillNew.style.display = level === 'NONE' ? 'none' : '';
        enable(S.dom.hillNew, !off);
    }
    // ---- the surrounding, from here (backdrop.js) ---------------------------------------------------------------
    function surroundLabel() {
        const SP = root.SurroundPresets, p = SP && SP.get((root.surroundConfig || {}).set), loading = S && S.viewLoading && SP.get(S.viewLoading);
        const gone = !loading && p && root.Backdrop.missingRanges && root.Backdrop.missingRanges().length;
        if (gone) return p.icon + ' ' + root.Backdrop.presetName(p) + ' · ⚠️ ' + tr('bp_surround_gone', 'berg saknas');
        return loading ? '⏳ ' + root.Backdrop.presetName(loading) : (p ? p.icon + ' ' + root.Backdrop.presetName(p) : '🖼️ ' + tr('bp_surround_own', 'Egen'));
    }
    function refreshSurround() {
        const world = root.CourseWorlds && root.CourseWorlds.here();
        if (world) {   // a plate of a ready-made world (arcade-worlds.js): said here, not chosen
            S.dom.surrBtn.textContent = '🔒 ' + root.CourseWorlds.label(world);
            S.dom.surrCards.style.display = 'none';
            return;
        }
        const d = S.dom, open = d.surrCards.style.display !== 'none';
        d.surrBtn.textContent = tr('bp_surround', 'Omgivning') + ': ' + surroundLabel() + (open ? ' ▾' : ' ▸');
        d.surrBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
        if (open) {
            const sig = [(root.surroundConfig || {}).set, S.viewLoading].join();
            if (d.surrCards.dataset.sig !== sig) { d.surrCards.dataset.sig = sig; root.Backdrop.presetCards(d.surrCards, S.viewLoading, pickSurround); }
        }
        if (root.HolePreview && root.HolePreview.isOpen()) root.HolePreview.refresh();
    }
    // The holes stay where they are; what is planned and what is round it go back together with undo
    function pickSurround(p) {
        const st = S;
        if (!st || st.viewLoading) return;
        st.viewLoading = p.id;
        refreshUi();
        root.Backdrop.applyPreset(p.id, function (ok) {
            const partly = tr('bd_set_partly', '⚠️ {s} är på plats, men bergen gick inte att ladda. Tryck igen för att försöka på nytt.').replace('{s}', root.Backdrop.presetName(p));
            if (S !== st) {   // the map was closed meanwhile: it is told all the same
                toast(ok ? tr('bd_set_done', '✓ {s} är på plats. Ångra tar tillbaka det som var.').replace('{s}', root.Backdrop.presetName(p)) : partly, ok ? '#4ade80' : '#f59e0b');
                return;
            }
            if (!ok) flashNote(partly, true);
            refreshUi();
        }, true);
    }
    // backdrop.js: the surrounding is another one now ('pick'), or a new course's mountains are in place ('start')
    function surroundChanged(how, was) {
        if (!S) return;
        if (how === 'start') rebaseView(was);
        else { S.viewLoading = null; S.turnAsk = true; }
        S.baseEnv = makeEnv();   // a mountain can reach in over the plate
        S.sketches.forEach(function (s, i) { if (s.ev) evaluate(i); });
        redoSigns();
        refreshUi();
    }
    // the plate got another season or another ground while the map was open (collection-build.js: those of the plate before it)
    function groundChanged() {
        if (!S) return;
        groundMoved();
        S.sketches.forEach(function (s, i) { if (s.ev) evaluate(i); });
        refreshUi();
    }
    // Where hole 1 should play for the best view, as a unit vector with how much there is to see; null when it already does, or there is nothing
    const TOWARDS = { S: { x: 0, z: -1, to: 'N' }, N: { x: 0, z: 1, to: 'S' }, W: { x: 1, z: 0, to: 'E' }, E: { x: -1, z: 0, to: 'W' } };
    function betterWay() {
        const s = S.sketches[0], w = S.holes[0] === 0 && s && s.ev && s.ev.world, BD = root.Backdrop, side = w && BD && BD.startSide ? BD.startSide() : null;
        if (!side) return null;
        const t = TOWARDS[side], view = BD.viewOf(), dx = w.greenCenter.x - w.tee.x, dz = w.greenCenter.z - w.tee.z, L = Math.hypot(dx, dz) || 1;
        const ahead = Object.keys(TOWARDS).filter(function (k) { return (TOWARDS[k].x * dx + TOWARDS[k].z * dz) / L >= 0.5; }).map(function (k) { return view[TOWARDS[k].to]; });
        if ((t.x * dx + t.z * dz) / L >= 0.35 || Math.max.apply(null, ahead.concat(0)) >= view[t.to]) return null;
        return { x: t.x, z: t.z, much: view[t.to] };
    }
    function refreshTurn() {
        const way = S.turnAsk && !planMoving() && !S.viewLoading && S.builtSel == null ? betterWay() : null, d = S.dom;
        d.turnCard.style.display = way ? 'flex' : 'none';
        if (!way) return;
        d.turnText.textContent = tr('bp_turn_t', 'Hål 1 spelar bort från utsikten.');
        d.turnGo.textContent = way.much >= 3 ? tr('bp_turn_mtn', '🏔️ Vänd hål 1 mot bergen') : tr('bp_turn', '🔄 Vänd hål 1 mot utsikten');
    }
    // Hole 1 with the same shape, turned towards the view, where the other holes leave room: the shortest walk to hole 2 wins
    function turnHole1() {
        const way = betterWay(), s = S.sketches[0], HG = root.HoleGenerator;
        S.turnAsk = false;
        if (!way) { refreshUi(); return; }
        S.sel = 0; S.busy = true; S.searchIdx = 0; S.touched = true; refreshUi();
        const token = ++S.snapToken;
        setTimeout(function () {
            if (!S || token !== S.snapToken) return;
            const env = searchEnv(0), gc = s.plan.greenCenter, face = Math.atan2(way.z, way.x) - Math.atan2(gc.l, gc.f), next = S.holes[1] === 1 && S.sketches[1] ? S.sketches[1].origin : null;
            const t0 = Date.now(), spots = [], STEP = 20;
            for (let x = -S.half + 20; x <= S.half - 20; x += STEP) for (let z = -S.half + 20; z <= S.half - 20; z += STEP) [0, 0.35, -0.35, 0.7, -0.7].forEach(function (a) {
                const h = face + a, c = Math.cos(h), n = Math.sin(h), g = { x: x + gc.f * c - gc.l * n, z: z + gc.f * n + gc.l * c };
                if (Math.abs(g.x) > S.half - 15 || Math.abs(g.z) > S.half - 15) return;
                spots.push({ o: { x: x, z: z }, h: h, cost: (next ? Math.hypot(next.x - g.x, next.z - g.z) : 0) + Math.abs(a) * 60 });
            });
            spots.sort(function (a, b) { return a.cost - b.cost; });
            let hit = null;
            for (let i = 0; i < spots.length && !hit && Date.now() - t0 < 1500; i++) if (HG.evaluateSite(s.plan, spots[i].o, spots[i].h, env).ok) hit = spots[i];
            S.busy = false; S.searchIdx = null;
            if (hit) { s.origin = hit.o; s.heading = hit.h; s.failed = null; }
            evaluate(0);
            if (hit) flashNote(tr('bp_turned', '🔄 Hål 1 är vänt. Ångra tar tillbaka det.'));
            else flashNote(tr('bp_turn_none', 'Hål 1 får inte plats åt det hållet. 🎲 Ny bana lägger ut alla hål mot utsikten.'), true);
            revalidateOthers(0);
            refreshUi();
        }, 30);
    }
    // The holes as the build would make them, for the 3D view: those that fit where they stand, and the selected one in any case
    function look3D() {
        const HV = root.HolePreview, HG = root.HoleGenerator, st = S;
        if (!HV || S.busy || !cur() || !cur().ev || !cur().ev.world) return;
        const at = [], holes = [];
        S.sketches.forEach(function (sk, i) {
            if (!sk.ev || !sk.ev.world || (!sk.ev.ok && i !== S.sel)) return;
            at.push(i);
            holes.push({ no: holeNo(i), par: sk.par, length: Math.round(sk.plan.length), rise: riseText(riseOf(i)), world: sk.ev.world, trees: HG.treeProps(treesOf(i), sk.seed) });
        });
        // the map stays as it is underneath, out of sight: nothing in the plan changes
        const opened = HV.open({ holes: holes, sel: at.indexOf(S.sel), mow: S.mow, ponds: pondOutlines(), surround: S.dom.surrBox.style.display === 'none' ? null : { label: surroundLabel, cards: function (box) { root.Backdrop.presetCards(box, S && S.viewLoading, pickSurround); } }, onClose: function (k) {
            if (S !== st) return;
            st.dom.overlay.style.visibility = '';
            if (at[k] !== undefined) st.sel = at[k];
            refreshUi();
            st.dom.look.focus({ preventScroll: true });
        } });
        if (opened) S.dom.overlay.style.visibility = 'hidden';
        else toast(tr('hp_failed', '⚠️ 3D-vyn kunde inte öppnas. Planen är kvar.'), '#f59e0b');
    }
    // "Ny bana": every planned hole is suggested anew (one undo step)
    function restartPlan() {
        S.findToken++; S.snapToken++;
        S.pending = null; S.note = null; S.noteBad = false; S.builtSel = null;
        S.holes.sort(function (a, b) { return a - b; });
        S.sketches = [makeSketch(suggestPar(S.holes[0], S.holes, []))];
        S.autoFill = S.holes.length > 1;
        S.sel = 0;
        suggest(0);
    }

    // ---- the kept plan in the 3D view -------------------------------------------------------------------------
    // While a plan is kept and the map is closed, the builder shows its holes as sky-blue outlines on the ground (green, fairway,
    // tee boxes and the line of play), so the ground can be shaped where the plan needs it. Off in play and test, and on a range.
    let marker = null, markerSig = '', markerAt = 0;
    function groundY(x, z) { const s = root.localGetTerrainAt ? root.localGetTerrainAt(x, -z) : null; return (s && typeof s.z === 'number' ? s.z : 0) + 0.5; }
    function planMarkers() {
        const keep = root._bpKeep, mode = typeof root.getAppMode === 'function' ? root.getAppMode() : 'BUILD';
        const show = !!(keep && keep.sketches && keep.sketches.length && !S && !root._isRangeMode && mode !== 'PLAY' && mode !== 'TEST');
        const mapBtn = document.getElementById('topbar-btn-map');
        if (mapBtn) {
            mapBtn.style.display = root._isRangeMode ? 'none' : '';
            const badge = mapBtn.querySelector('.bp-badge');
            if (badge) badge.style.display = keep && keep.sketches && keep.sketches.length ? '' : 'none';
        }
        if (!show) { if (marker) marker.visible = false; return; }
        if (typeof THREE === 'undefined' || !root._arcadeScene) return;
        const HG = root.HoleGenerator;
        const sig = JSON.stringify(keep.sketches.map(function (k) { return [k.seed, k.par, k.origin, k.heading]; }));
        // the ground under the lines is sampled again now and then: it changes while the builder shapes it
        if (marker && sig === markerSig && Date.now() - markerAt < 1500) { marker.visible = true; return; }
        if (marker) { root._arcadeScene.remove(marker); marker.traverse(function (o) { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); }
        marker = new THREE.Group();
        marker.name = 'bp-plan-markers';
        const mat = function (op) { return new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: op, depthTest: false }); };
        const line = function (pts, closed, op) {
            if (!pts || pts.length < 2) return;
            const v = pts.map(function (p) { return new THREE.Vector3(p.x, groundY(p.x, p.z), p.z); });
            if (closed) v.push(v[0].clone());
            const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(v), mat(op));
            l.renderOrder = 997; l.raycast = function () { };
            marker.add(l);
        };
        keep.sketches.forEach(function (k) {
            const wp = HG.worldPlan(k.plan, k.origin, k.heading);
            line(wp.green, true, 1);
            if (wp.fairway) line(wp.fairway, true, 0.85);
            (wp.teeBoxes || []).forEach(function (b) { line(b, true, 0.9); });
            line(wp.centerline, false, 0.5);
        });
        marker.raycast = function () { };
        root._arcadeScene.add(marker);
        markerSig = sig; markerAt = Date.now();
    }
    if (typeof setInterval === 'function') setInterval(planMarkers, 700);

    // ---- open / close ------------------------------------------------------------------------------------
    function btn(label, onclick, extra) {
        const b = document.createElement('button');
        b.type = 'button'; b.innerHTML = label; b.onclick = onclick;
        b.style.cssText = 'min-height:40px; min-width:34px; padding:0 7px; border:none; border-radius:10px; font-weight:bold; font-size:13px; white-space:nowrap; cursor:pointer; background:#1e293b; color:#e2e8f0;' + (extra || '');
        return b;
    }
    // keepPlan: the holes planned but not built yet are kept (root._bpKeep) and come back when the map opens again (✕, a tab
    // switch, editing a built hole, "Forma marken här"); building ends the plan. quiet: no toast about the kept plan.
    function keepOf(st) {
        return {
            holes: st.holes.slice(), sel: st.sel, mow: st.mow, trees: st.trees, pending: st.pending || null,
            // the player changed the plan (not only the map's own suggestions): the draft guard (draft-guard.js) protects it then
            touched: !!st.touched,
            // the map was still suggesting holes one by one: it goes on with the rest when it opens again (a look at the other tab, a reload)
            autoFill: !!st.autoFill,
            // a spot search that was still running is started again when the plan comes back (its sketch has no good spot yet)
            searching: st.busy && st.searchIdx != null ? st.searchIdx : null,
            sketches: st.sketches.map(function (s) { return { par: s.par, seed: s.seed, shape: s.shape, plan: s.plan, origin: s.origin, heading: s.heading, failed: s.failed || null }; })
        };
    }
    // Round the edge of the map: what meets the eye on each side (backdrop.js sideInfo), as a coloured edge and a sign. Only to look at; the
    // tab Omgivning changes it
    function redoSigns() {
        S.signs.forEach(function (s) { s.el.remove(); s.bar.remove(); });
        S.signs = edgeMarks(S.mapWrap);
    }
    function edgeMarks(wrap) {
        const BD = root.Backdrop, signs = [];
        if (!BD || !BD.sideInfo) return signs;
        const at = { N: 'top:2px; left:14px; right:14px; height:5px;', S: 'bottom:2px; left:14px; right:14px; height:5px;', W: 'left:2px; top:14px; bottom:14px; width:5px;', E: 'right:2px; top:14px; bottom:14px; width:5px;' };
        const sign = { N: 'top:3px; left:50%; transform:translateX(-50%);', S: 'bottom:3px; left:50%; transform:translateX(-50%);', W: 'left:3px; top:50%; transform:translateY(-50%);', E: 'right:3px; top:50%; transform:translateY(-50%);' };
        ['N', 'E', 'S', 'W'].forEach(function (side) {
            const i = BD.sideInfo(side), bar = document.createElement('div'), s = document.createElement('div');
            bar.style.cssText = 'position:absolute; pointer-events:none; border-radius:3px; ' + at[side] + ' background:' + i.color + ';';
            s.dataset.edge = side;
            s.style.cssText = 'position:absolute; pointer-events:none; z-index:1; ' + sign[side] + ' padding:1px 6px; border-radius:9px; background:rgba(15,23,42,0.8); border:1px solid ' + i.color + '; font-size:14px; line-height:18px; white-space:nowrap;';
            s.textContent = i.icons;
            s.setAttribute('role', 'img'); s.setAttribute('aria-label', side + ': ' + i.label);
            wrap.appendChild(bar); wrap.appendChild(s);
            signs.push({ side: side, el: s, bar: bar });
        });
        return signs;
    }
    // The plan as it would be kept now (the open map's, or the one kept while it is closed), for the device's working copy
    // (arcade-save.js): a reload brings it back. null: no plan.
    function snapshot() {
        if (root._isRangeMode) return null;
        // while the holes are built the plan is still the one to come back to: those that stand by then drop out of it (restorePlan)
        const k = S ? (S.sketches.length ? keepOf(S) : null) : (root._bpKeep || building);
        return k && k.sketches && k.sketches.length ? JSON.parse(JSON.stringify(k)) : null;
    }
    // A changed plan is saved on the device a moment after it stops changing (a drag is many changes), like the course's own autosave.
    // It does not mark the course as changed: the plan is not part of the course on the server.
    let planSig = null, planSigAt = 0, planSaved = null;
    function savePlanSoon() {
        if (root._courseLoading || typeof root.saveQuickDraft !== 'function') return;
        let k = null;
        try { k = snapshot(); } catch (e) { return; }
        const sig = k ? JSON.stringify(k) : '';
        if (planSaved === null) { planSaved = sig; planSig = sig; return; }   // the plan the page started with is already saved
        if (sig !== planSig) { planSig = sig; planSigAt = Date.now(); return; }
        if (sig !== planSaved && Date.now() - planSigAt > 1200) { planSaved = sig; root.saveQuickDraft(true); }
    }
    if (typeof setInterval === 'function') setInterval(savePlanSoon, 700);
    function close(fade, keepPlan, quiet) {
        if (!S) return;
        if (root.HolePreview && root.HolePreview.isOpen()) root.HolePreview.close();
        const el = S.dom.overlay;
        const kept = !!(keepPlan && S.sketches.length);
        if (kept && !quiet) toast(tr('bp_plan_kept', '🗺️ Planen är sparad på den här enheten ({n} hål). Öppna kartan för att fortsätta.').replace('{n}', S.sketches.length), '#38bdf8');
        root._bpKeep = kept ? keepOf(S) : null;
        // also in the middle of a search: S.base is then the plan before it, which is what undo brings back
        const end = kept && S.base ? planState() : null;
        lastSteps = end ? { sig: end.sig, view: end.view ? end.view.sig : '', hills: hillSig(end), holes: holesSig(S.holes), base: S.base, undo: S.undo, redo: S.redo } : null;
        window.removeEventListener('keydown', S.keyHandler, true);
        cancelAnimationFrame(S.raf); clearTimeout(S.noteTimer);
        S.shell.destroy();
        S = null;
        root._pause3D = false;
        // while it fades out its buttons are still there, with no map behind them
        el.style.pointerEvents = 'none';
        el.addEventListener('click', function (e) { e.stopPropagation(); e.preventDefault(); }, true);
        if (fade) { el.style.opacity = '0'; el.style.transform = 'scale(1.06)'; setTimeout(function () { el.remove(); }, 380); }
        else el.remove();
    }
    function holesSig(holes) { return holes.slice().sort(function (a, b) { return a - b; }).join(); }
    function emptyHolesFrom(start) {
        const HG = root.HoleGenerator, out = [];
        const total = Math.min(root.MAX_HOLES || 3, (root.courseHoles || []).length);
        for (let i = start; i < total; i++) if (HG.holeIsEmpty(root.courseHoles[i])) out.push(i);
        return out;
    }
    // A kept plan for the course as it is now: the sketches whose holes are still empty (a hole built in the builder meanwhile
    // drops out of the plan), the empty holes they belong to first and every other empty hole after them. With no sketch left it
    // only says how many dropped out (the map starts a new plan and tells why).
    function restorePlan(keep) {
        const HG = root.HoleGenerator, all = root.courseHoles || [];
        const total = Math.min(root.MAX_HOLES || 3, all.length);
        const empty = function (i) { return i >= 0 && i < total && !!all[i] && HG.holeIsEmpty(all[i]); };
        const holes = [], sketches = [], from = {};
        // in the order they are played (a plan saved before that was the rule may have them in another)
        keep.sketches.map(function (sk, k) { return { sk: sk, k: k, h: keep.holes[k] }; }).filter(function (o) { return empty(o.h); }).sort(function (a, b) { return a.h - b.h; })
            .forEach(function (o) { from[o.k] = sketches.length; holes.push(o.h); sketches.push(o.sk); });
        for (let i = 0; i < total; i++) if (empty(i) && holes.indexOf(i) < 0) holes.push(i);
        return {
            holes: holes, sketches: sketches, dropped: keep.sketches.length - sketches.length,
            sel: from[keep.sel] != null ? from[keep.sel] : 0, searching: keep.searching != null && from[keep.searching] != null ? from[keep.searching] : null,
            mow: keep.mow, trees: keep.trees, pending: keep.pending, touched: !!keep.touched, autoFill: !!keep.autoFill
        };
    }
    function droppedText(n) { return tr('bp_plan_dropped', '{n} hål i planen har byggts i buildern och togs bort ur planen').replace('{n}', n); }
    function open() {
        const HG = root.HoleGenerator, all = root.courseHoles;
        if (!HG || !all || !all.length) return;   // (the top bar's map button is hidden on a range, see planMarkers)
        if (building) { toast(tr('bp_wait_build', '⏳ Hålen byggs. Kartan går att öppna när de är klara.'), '#38bdf8'); return; }
        if (S) close(false, true, true);
        const steps = lastSteps;
        lastSteps = null;
        let keep = root._bpKeep ? restorePlan(root._bpKeep) : null;
        root._bpKeep = null;
        const dropped = keep ? keep.dropped : 0;
        if (keep && !keep.sketches.length) keep = null;
        // the empty holes to plan: from the current hole onward when it is empty, else all of them; none: the overview
        const curIdx = root.currentHoleIndex || 0;
        const holes = keep ? keep.holes : (all[curIdx] && HG.holeIsEmpty(all[curIdx]) ? emptyHolesFrom(curIdx) : emptyHolesFrom(0));
        const overview = !holes.length;
        const half = (root.TERRAIN_SIZE || 600) / 2;
        const par = overview ? 4 : suggestPar(holes[0], holes, []);
        // the window (course-map.js shell): the map and Bygg always on screen, the choices in a panel under or beside the map
        const canvas = document.createElement('canvas');
        const shell = CM.shell({ id: 'bp-overlay', canvas: canvas, cursor: 'grab', under: 476, onResize: function (c, d) {
            if (!S) return;
            S.C = c; S.dpr = d; S.mPerPx = S.size / c;
            S.zoom.resize(c);
        } });
        const C = shell.C, dpr = shell.dpr, overlay = shell.overlay, mapWrap = shell.wrap;
        const head = document.createElement('div');
        head.style.cssText = 'display:flex; align-items:center; justify-content:space-between; gap:8px; color:#f1f5f9;';
        // the tabs that join this map with the backdrop map (course-map.js); the status gets a row of its own below
        head.appendChild(CM.mapTabs('holes'));
        const status = document.createElement('div');
        // one fixed-height line: a longer message used to wrap, grow the header and make the whole page jump while dragging
        status.style.cssText = 'flex:1; min-width:0; height:32px; line-height:20px; box-sizing:border-box; text-align:center; padding:6px 8px; border-radius:8px; font-size:13px; font-weight:bold; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;';
        const statusRow = document.createElement('div');
        statusRow.style.cssText = 'display:flex;';
        statusRow.appendChild(status);
        const x = btn('✕', function () { close(true, true); }, 'min-width:44px; min-height:44px;');
        x.title = tr('bp_close', 'Stäng (planen sparas)');
        x.setAttribute('aria-label', x.title);
        head.appendChild(x);
        // One reserved row says how the map works, or what the builders will do on a yellow site: the page does not move when it changes
        const infoRow = document.createElement('div');
        infoRow.style.cssText = 'position:relative; height:32px; overflow:hidden; font-size:12px; line-height:16px;';
        const help = document.createElement('div');
        help.style.cssText = 'position:absolute; inset:0; color:#94a3b8;';
        help.textContent = overview ? tr('bp_help_overview', 'Hela banan uppifrån. Tryck på ett hål för att ändra det i buildern.')
            : tr('bp_help', 'Dra hålet dit du vill ha det. Dra i flaggan för att vrida.');
        const detail = document.createElement('div');
        detail.style.cssText = 'position:absolute; inset:0; overflow:hidden; color:#fde68a;';
        infoRow.appendChild(help); infoRow.appendChild(detail);
        // the scorecard (hole / par / metres / walk) in a cream card, like the one in a golfer's pocket
        const card = document.createElement('div');
        card.style.cssText = 'box-sizing:border-box; border-radius:10px; overflow:hidden; background:#f7f2e3; border:1px solid #d6cfb8; box-shadow:0 2px 0 rgba(0,0,0,0.25);';
        // zoom and pan (course-map.js): pinch / two fingers, the wheel, and +, - and show-all buttons over the map's corner
        const zoom = CM.makeZoom({ half: half, C: C, max: 5, onChange: function () { if (S) { S.dom.zoomUi.sync(); draw(); } } });
        const zoomUi = CM.zoomButtons(mapWrap, zoom);
        zoomUi.el.style.left = '10px'; zoomUi.el.style.top = '10px';
        const signs = edgeMarks(mapWrap);
        // another surrounding was picked and hole 1 plays away from what there is to see: an offer, the holes never move on their own
        const turnCard = document.createElement('div');
        turnCard.dataset.role = 'turn-card';
        turnCard.style.cssText = 'position:absolute; left:10px; right:10px; bottom:12px; z-index:3; display:none; align-items:center; justify-content:center; flex-wrap:wrap; gap:8px; padding:8px 12px; border-radius:12px; background:rgba(15,23,42,0.94); border:1px solid #38bdf8; color:#f1f5f9; font-size:13px;';
        const turnText = document.createElement('span'), turnGo = btn('', function () { if (S && !S.busy) turnHole1(); }, 'background:#0284c7; color:#fff; min-height:44px; padding:0 12px;');
        const turnNo = btn(tr('bp_turn_no', 'Låt vara'), function () { if (S) { S.turnAsk = false; refreshUi(); } }, 'min-height:44px; padding:0 12px;');
        turnGo.dataset.role = 'turn';
        [turnText, turnGo, turnNo].forEach(function (e) { turnCard.appendChild(e); });
        mapWrap.appendChild(turnCard);
        // the card of a built hole that was tapped: its numbers and a way into the builder on that hole
        const builtCard = document.createElement('div');
        builtCard.id = 'bp-built-card';
        builtCard.style.cssText = 'position:absolute; left:10px; right:10px; bottom:12px; z-index:3; display:none; align-items:center; gap:8px; padding:8px 8px 8px 12px; border-radius:12px; background:rgba(15,23,42,0.94); border:1px solid #38bdf8; color:#f1f5f9; font-size:13px; font-weight:bold; box-shadow:0 6px 18px rgba(0,0,0,0.45);';
        const builtText = document.createElement('span');
        builtText.style.cssText = 'flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;';
        const builtEdit = btn(CM.words('✏️', tr('bp_edit_built', 'Ändra i buildern'), tr('bp_edit_short', 'Ändra')), function () { if (S && S.builtSel != null) editBuilt(S.builtSel); }, 'background:#0284c7; color:#fff; min-height:40px;');
        builtEdit.dataset.role = 'edit-built';
        builtEdit.title = tr('bp_edit_built', 'Ändra i buildern');
        const builtSwap = btn('🔄 ' + tr('bp_swap_built', 'Byt ut'), function () { if (S && S.builtSel != null && !S.busy) replaceBuilt(S.builtSel); }, 'background:#7c2d12; color:#fff; min-height:40px;');
        builtSwap.dataset.role = 'swap-built';
        builtSwap.title = tr('bp_swap_built_t', 'Ta bort det byggda hålet och planera ett nytt på samma plats. Ångra i buildern tar tillbaka det.');
        const builtX = btn('✕', function () { if (S) { S.builtSel = null; refreshUi(); } }, 'min-width:40px;');
        builtX.setAttribute('aria-label', tr('bp_cancel', 'Stäng'));
        // trees along the built hole: the card turns into a choice (Inga / Glest / Tätt) and back
        // a phone has no room for the words: the tree alone, the words stay in the tooltip / screen-reader name
        const builtTrees = btn(CM.words('🌲', tr('bp_trees_built', 'Plantera träd')), function () { if (S && S.builtSel != null && !S.busy) { S.builtTreeChoice = true; refreshUi(); } }, 'background:#166534; color:#fff; min-height:40px;');
        builtTrees.dataset.role = 'trees-built';
        builtTrees.title = tr('bp_trees_built_t', 'Lägg till, byt eller ta bort träden längs det här hålet');
        builtTrees.setAttribute('aria-label', tr('bp_trees_built', 'Plantera träd'));
        const treePick = TREE_KINDS.map(function (k) {
            const names = { NONE: tr('bp_trees_none', 'Inga'), SPARSE: tr('bp_trees_sparse', 'Glest'), DENSE: tr('bp_trees_dense', 'Tätt') };
            const b = btn(names[k], function () { if (S && S.builtSel != null && !S.busy) replantBuilt(S.builtSel, k); }, 'min-height:40px; display:none;');
            b.dataset.builtTrees = k;
            return b;
        });
        const builtBack = btn('←', function () { if (S) { S.builtTreeChoice = false; refreshUi(); } }, 'min-width:40px; display:none;');
        builtBack.setAttribute('aria-label', tr('bp_back', 'Tillbaka'));
        [builtText, builtTrees, builtSwap, builtEdit].concat(treePick, [builtBack, builtX]).forEach(function (el) { builtCard.appendChild(el); });
        mapWrap.appendChild(builtCard);
        const row1 = document.createElement('div');
        row1.style.cssText = 'display:flex; gap:6px; align-items:center; justify-content:center;';
        const parBtns = [3, 4, 5, 6].map(function (n) {
            const b = btn('Par ' + n, function () { if (!S.busy) setPar(n); }, 'flex:1;');
            b.dataset.par = n;
            row1.appendChild(b);
            return b;
        });
        // the shape of the selected hole: bend and length (random until a button is chosen)
        const rowShape = document.createElement('div');
        rowShape.style.cssText = 'display:flex; gap:4px; align-items:center; justify-content:center;';
        // a phone has no room for the words on the bend buttons: the arrows alone, the words stay in the tooltip / screen-reader name
        const bendLabel = function (arrow, key, fb) { return CM.words(arrow, tr(key, fb)); };
        const shapeBtns = [
            ['dogleg', 'left', bendLabel('↰', 'bp_dl_left', 'Vänster'), tr('bp_dl_left_t', 'Kurva åt vänster')],
            ['dogleg', 'straight', bendLabel('⬆', 'bp_dl_straight', 'Rak'), tr('bp_dl_straight_t', 'Rakt hål')],
            ['dogleg', 'right', bendLabel('↱', 'bp_dl_right', 'Höger'), tr('bp_dl_right_t', 'Kurva åt höger')],
            ['len', 'short', tr('bp_len_short', 'Kort'), tr('bp_len_short_t', 'Kort för sitt par')],
            ['len', 'mid', tr('bp_len_mid', 'Mellan'), tr('bp_len_mid_t', 'Mellanlångt för sitt par')],
            ['len', 'long', tr('bp_len_long', 'Lång'), tr('bp_len_long_t', 'Långt för sitt par')]
        ].map(function (d, k) {
            const b = btn(d[2], function () { if (!S.busy) setShape(d[0], d[1]); }, 'flex:1; padding:0 4px; font-size:12px;' + (k === 3 ? ' margin-left:8px;' : ''));
            b.dataset.shapeKey = d[0]; b.dataset.shapeVal = d[1];
            b.title = d[3] + ' · ' + tr('bp_shape_again', 'tryck igen för att ta bort valet');
            b.setAttribute('aria-label', d[3]);
            b.setAttribute('aria-pressed', 'false');
            rowShape.appendChild(b);
            return b;
        });
        const row2 = document.createElement('div');
        row2.style.cssText = 'display:flex; flex-wrap:wrap; gap:4px; align-items:center; justify-content:center;';
        const add = btn('➕ ' + tr('bp_add', 'Hål'), addHole);
        const reroll = btn('🎲 ' + tr('bp_reroll', 'Ny form'), function () { if (!S.busy) newShape(); }, 'flex:1 0 auto;');
        reroll.title = tr('bp_reroll_t', 'En ny slumpad form på det här hålet');
        const left = btn('⟲', function () { if (!S.busy) turn(-Math.PI / 12); });
        const right = btn('⟳', function () { if (!S.busy) turn(Math.PI / 12); });
        const earlier = btn('◀', function () { moveHole(-1); });
        const later = btn('▶', function () { moveHole(1); });
        const remove = btn('🗑️', removeHole);
        left.title = tr('bp_turn_l', 'Vrid åt vänster'); right.title = tr('bp_turn_r', 'Vrid åt höger');
        earlier.title = tr('bp_earlier', 'Flytta tidigare i banan'); later.title = tr('bp_later', 'Flytta senare i banan');
        remove.title = tr('bp_remove', 'Ta bort hålet från kartan');
        // leave the map with the plan kept and fly to the selected hole's spot, to raise a hill or dig a pond there first
        const shapeHere = btn('⛰️ ' + tr('bp_shape_here', 'Forma marken här'), function () { if (S && !S.busy) shapeGround(); });
        shapeHere.title = tr('bp_shape_here_t', 'Stäng kartan och flyg hit för att forma marken (planen sparas)');
        shapeHere.setAttribute('aria-label', shapeHere.title);
        [reroll, left, right, earlier, later, remove].forEach(function (b) { row2.appendChild(b); });
        // the whole course: a new suggestion for every planned hole, and one more hole
        const rowCourse = document.createElement('div');
        rowCourse.style.cssText = 'display:flex; gap:6px;';
        const restart = btn('🎲 ' + tr('bp_new_course', 'Ny bana'), function () { if (S && !S.busy) restartPlan(); }, 'flex:2;');
        restart.dataset.role = 'new-course';
        restart.title = tr('bp_restart', 'Föreslå nya hål på hela banan. Byggda hål rörs inte, och Ångra tar tillbaka planen');
        add.style.flex = '1';
        [restart, add].forEach(function (b) { rowCourse.appendChild(b); });
        // back and forward in the plan, beside Bygg as on the Omgivning map
        const undo = btn('↶', function () { stepPlan(false); }, 'min-width:44px; min-height:52px; font-size:18px;'), redo = btn('↷', function () { stepPlan(true); }, 'min-width:44px; min-height:52px; font-size:18px;');
        undo.dataset.role = 'undo'; redo.dataset.role = 'redo';
        undo.title = tr('bp_undo', 'Ångra ändringen i planen'); redo.title = tr('bp_redo', 'Gör om ändringen i planen');
        undo.setAttribute('aria-label', undo.title); redo.setAttribute('aria-label', redo.title);
        const build_ = btn('', build, 'flex:1; background:linear-gradient(90deg,#16a34a,#22c55e); color:#fff; font-size:16px; min-height:52px;');
        build_.dataset.role = 'build';
        // the course style: one mowing pattern for every fairway and green the map builds (the studios change single holes later)
        const rowMow = document.createElement('div');
        rowMow.style.cssText = 'display:flex; gap:4px; align-items:center;';
        const mowLabel = document.createElement('span');
        mowLabel.textContent = tr('bp_mow', 'Klippning');
        mowLabel.style.cssText = 'color:#94a3b8; font-size:12px; font-weight:bold; margin-right:4px; white-space:nowrap;';
        rowMow.appendChild(mowLabel);
        const mowNames = { SOLID: tr('bp_mow_solid', 'Slät'), STRIPES: tr('bp_mow_stripes', 'Ränder'), CHECKERBOARD: tr('bp_mow_checker', 'Rutor'), DIAMOND: tr('bp_mow_diamond', 'Romber') };
        const mowBtns = MOW_PATTERNS.map(function (pat) {
            const b = btn('', function () { if (S && !S.busy) { if (S.mow !== pat) S.touched = true; S.mow = pat; root._bpMow = pat; dropBadNote(); refreshUi(); } }, 'flex:1; display:flex; align-items:center; justify-content:center; gap:6px; border:2px solid #334155; padding:0 4px;');
            b.dataset.mow = pat;
            b.title = mowNames[pat];
            b.setAttribute('aria-label', tr('bp_mow', 'Klippning') + ': ' + mowNames[pat]);
            // a swatch of the pattern
            const sw = document.createElement('canvas');
            sw.width = 44; sw.height = 28;
            sw.style.cssText = 'width:22px !important; height:14px !important; position:static !important; border-radius:3px; flex:none;';
            const sctx = sw.getContext('2d');
            sctx.fillStyle = TURF.fairway; sctx.fillRect(0, 0, 44, 28);
            sctx.fillStyle = 'rgba(255,255,255,0.28)';
            if (pat === 'STRIPES') for (let k = 0; k < 44; k += 16) sctx.fillRect(k, 0, 8, 28);
            if (pat === 'CHECKERBOARD') for (let a = 0; a < 4; a++) for (let c = 0; c < 6; c++) if ((a + c) % 2 === 0) sctx.fillRect(c * 8, a * 8, 8, 8);
            if (pat === 'DIAMOND') { sctx.save(); sctx.translate(22, 14); sctx.rotate(Math.PI / 4); for (let a = -5; a < 5; a++) for (let c = -5; c < 5; c++) if ((a + c) % 2 === 0) sctx.fillRect(c * 8, a * 8, 8, 8); sctx.restore(); }
            b.appendChild(sw);
            const t = document.createElement('span'); t.className = 'cm-word'; t.textContent = mowNames[pat]; t.style.fontSize = '12px'; b.appendChild(t);
            rowMow.appendChild(b);
            return b;
        });
        // trees along the holes: one choice for the whole build, like the mowing
        const rowTrees = document.createElement('div');
        rowTrees.style.cssText = 'display:flex; gap:4px; align-items:center;';
        const treesLabel = document.createElement('span');
        treesLabel.textContent = '🌲 ' + tr('bp_trees', 'Träd');
        treesLabel.style.cssText = mowLabel.style.cssText;
        rowTrees.appendChild(treesLabel);
        const treeNames = { NONE: tr('bp_trees_none', 'Inga'), SPARSE: tr('bp_trees_sparse', 'Glest'), DENSE: tr('bp_trees_dense', 'Tätt') };
        const treeTips = { NONE: tr('bp_trees_none_t', 'Inga träd längs hålen'), SPARSE: tr('bp_trees_sparse_t', 'En gles rad träd längs hålen, bakom greenen och i doglegens innerkurva'), DENSE: tr('bp_trees_dense_t', 'Täta trädridåer längs hålen') };
        const treeBtns = TREE_KINDS.map(function (k) {
            const b = btn(treeNames[k], function () { if (S && !S.busy && S.trees !== k) { S.trees = k; root._bpTrees = k; S.touched = true; dropBadNote(); refreshUi(); } }, 'flex:1; border:2px solid #334155; padding:0 4px; font-size:12px;');
            b.dataset.trees = k;
            b.title = treeTips[k];
            b.setAttribute('aria-label', '🌲 ' + tr('bp_trees', 'Träd') + ': ' + treeTips[k]);
            rowTrees.appendChild(b);
            return b;
        });
        // hills over the whole plate
        const rowHills = document.createElement('div');
        rowHills.style.cssText = rowTrees.style.cssText + ' flex-wrap:wrap;';
        const hillsLabel = document.createElement('span');
        hillsLabel.textContent = '⛰️ ' + tr('bp_ground', 'Mark');
        hillsLabel.style.cssText = mowLabel.style.cssText;
        rowHills.appendChild(hillsLabel);
        const hillNames = { NONE: tr('bp_ground_none', 'Som den är'), SOFT: tr('bp_ground_soft', 'Mjuka kullar'), HILLY: tr('bp_ground_hills', 'Kuperat') };
        const hillTips = { NONE: tr('bp_ground_none_t', 'Marken utan extra kullar'), SOFT: tr('bp_ground_soft_t', 'Upp till 9 meter mellan lägsta och högsta punkten'), HILLY: tr('bp_ground_hills_t', 'Upp till 18 meter mellan lägsta och högsta punkten') };
        const hillBtns = ['NONE', 'SOFT', 'HILLY'].map(function (k) {
            const b = btn(hillNames[k], function () { if (S && !(root.GroundHills.state().level === k)) setHills(k); }, 'flex:1; border:2px solid #334155; padding:0 4px; font-size:12px;');
            b.dataset.hills = k;
            b.title = hillTips[k];
            b.setAttribute('aria-label', '⛰️ ' + tr('bp_ground', 'Mark') + ': ' + hillNames[k] + '. ' + hillTips[k]);
            rowHills.appendChild(b);
            return b;
        });
        const hillNew = btn('🎲 ' + tr('bp_ground_new', 'Nya kullar'), function () { if (S) setHills(root.GroundHills.state().level); }, 'flex:1 0 100%; border:2px solid #334155; font-size:12px;');
        hillNew.dataset.role = 'new-hills';
        hillNew.title = tr('bp_ground_new_t', 'Andra kullar, lika höga. Hålen ligger kvar');
        rowHills.appendChild(hillNew);
        // a pond beside the selected hole
        const rowPond = document.createElement('div');
        rowPond.style.cssText = rowTrees.style.cssText;
        const pondLabel = document.createElement('span');
        pondLabel.textContent = '💧 ' + tr('bp_pond', 'Damm');
        pondLabel.style.cssText = mowLabel.style.cssText;
        rowPond.appendChild(pondLabel);
        const pondNames = { NONE: tr('bp_pond_no', 'Ingen'), GREEN: tr('bp_pond_green', 'Vid green'), SIDE: tr('bp_pond_side', 'Längs hålet') };
        const pondTips = { NONE: tr('bp_pond_no_t', 'Ingen damm vid det här hålet'), GREEN: tr('bp_pond_green_t', 'En damm bredvid eller bakom greenen på det här hålet'), SIDE: tr('bp_pond_side_t', 'En damm längs det här hålet, där utslagen landar') };
        const pondBtns = ['NONE', 'GREEN', 'SIDE'].map(function (k) {
            const b = btn(pondNames[k], function () { if (S && !S.busy && S.sketches.length) setPond(k); }, 'flex:1; border:2px solid #334155; padding:0 4px; font-size:12px;');
            b.dataset.pond = k;
            b.title = pondTips[k];
            b.setAttribute('aria-label', '💧 ' + tr('bp_pond', 'Damm') + ': ' + pondTips[k]);
            rowPond.appendChild(b);
            return b;
        });
        // few, normal or many bunkers on the selected hole
        const rowSand = document.createElement('div');
        rowSand.style.cssText = rowTrees.style.cssText;
        const sandLabel = document.createElement('span');
        sandLabel.textContent = '🏖️ ' + tr('bp_sand', 'Bunkrar');
        sandLabel.style.cssText = mowLabel.style.cssText;
        rowSand.appendChild(sandLabel);
        const sandNames = { FEW: tr('bp_sand_few', 'Få'), NORMAL: tr('bp_sand_normal', 'Normalt'), MANY: tr('bp_sand_many', 'Många') };
        const sandTips = { FEW: tr('bp_sand_few_t', 'En bunker vid greenen'), NORMAL: tr('bp_sand_normal_t', 'Några bunkrar vid greenen och där utslagen landar'), MANY: tr('bp_sand_many_t', 'Många bunkrar runt greenen och längs fairwayn') };
        const sandBtns = ['FEW', 'NORMAL', 'MANY'].map(function (k) {
            const b = btn(sandNames[k], function () { if (S && !S.busy && S.sketches.length) setSand(k); }, 'flex:1; border:2px solid #334155; padding:0 4px; font-size:12px;');
            b.dataset.sand = k;
            b.title = sandTips[k];
            b.setAttribute('aria-label', '🏖️ ' + tr('bp_sand', 'Bunkrar') + ': ' + sandTips[k]);
            rowSand.appendChild(b);
            return b;
        });
        // what one rarely changes is folded away: the bend and length of the hole, its bunkers and its pond. Open from the start where there is room
        const moreBtn = btn('', function () {
            root._bpMore = more.style.display === 'none'; showMore(root._bpMore);
            // on a phone the choices open below the edge of the panel: bring them into view
            if (root._bpMore) {
                const p = shell.panel.getBoundingClientRect(), over = more.getBoundingClientRect().bottom - p.bottom;
                if (over > 0) shell.panel.scrollTop += Math.min(over + 2, moreBtn.getBoundingClientRect().top - p.top);
            }
        }, 'flex:1 0 auto; padding:0 5px; color:#cbd5e1; background:transparent; border:1px solid #334155;');
        moreBtn.dataset.role = 'more';
        moreBtn.title = tr('bp_more_t', 'Kurva, längd, bunkrar, damm och Forma marken här');
        moreBtn.setAttribute('aria-label', tr('bp_more', 'Fler val') + ': ' + moreBtn.title);
        row2.appendChild(moreBtn);
        const more = document.createElement('div');
        more.style.cssText = 'display:flex; flex-direction:column; gap:8px;';
        [rowShape, rowSand, rowPond, shapeHere].forEach(function (el) { more.appendChild(el); });
        const showMore = function (on) {
            more.style.display = on ? 'flex' : 'none';
            moreBtn.innerHTML = CM.words(on ? '▾' : '▸', tr('bp_more', 'Fler val'), tr('bp_more_short', 'Fler'));
            moreBtn.setAttribute('aria-expanded', on ? 'true' : 'false');
        };
        showMore(root._bpMore != null ? !!root._bpMore : window.innerHeight >= 640 && overlay.classList.contains('cm-wide'));
        [head, statusRow].forEach(function (el) { shell.top.appendChild(el); });
        // what belongs to the selected hole and what belongs to the whole course, apart: under each other with a heading where the panel stands
        // beside the map, and as two tabs on an upright phone, where only one of them fits
        if (!document.getElementById('bp-parts-css')) {
            const st = document.createElement('style');
            st.id = 'bp-parts-css';
            st.textContent = '.bp-part{display:none;flex-direction:column;gap:8px;}.bp-part.on{display:flex;}.bp-head{display:none;margin:6px 0 0;color:#cbd5e1;font-size:13px;font-weight:bold;}.bp-tabs{display:flex;gap:6px;border-bottom:1px solid #334155;}' +
                '.cm-wide .bp-part{display:flex;}.cm-wide .bp-head{display:block;}.cm-wide .bp-tabs{display:none;}';
            document.head.appendChild(st);
        }
        const tabRow = document.createElement('div');
        tabRow.className = 'bp-tabs';
        tabRow.setAttribute('role', 'tablist');
        const heads = [], parts = ['hole', 'course'].map(function (k) {
            const p = document.createElement('div'), h = document.createElement('div');
            p.className = 'bp-part'; p.dataset.part = k;
            h.className = 'bp-head'; h.setAttribute('role', 'heading'); h.setAttribute('aria-level', '3');
            h.textContent = k === 'hole' ? tr('bp_part_hole', 'Det här hålet') : tr('bp_part_course', 'Hela banan');
            p.appendChild(h); heads.push(h);
            return p;
        });
        const partBtns = parts.map(function (p, k) {
            const b = btn(heads[k].textContent, function () { showPart(k); }, 'flex:1; background:transparent; border-radius:0;');
            b.setAttribute('role', 'tab');
            b.dataset.showPart = p.dataset.part;
            tabRow.appendChild(b);
            return b;
        });
        const showPart = function (k) {
            parts.forEach(function (p, i) {
                p.classList.toggle('on', i === k);
                partBtns[i].setAttribute('aria-selected', i === k ? 'true' : 'false');
                partBtns[i].style.color = i === k ? '#f8fafc' : '#94a3b8';
                partBtns[i].style.boxShadow = i === k ? 'inset 0 -3px 0 #38bdf8' : 'none';
            });
        };
        showPart(0);
        [row1, row2, more].forEach(function (el) { parts[0].appendChild(el); });
        // the surrounding: the same ready-made ones as on the tab Omgivning, folded away under a button that says which one it is
        const BD = root.Backdrop, canSurround = !!(BD && BD.presetCards && root.SurroundPresets) && !(root.LandCover && root.LandCover.real && root.LandCover.real());
        const surrBox = document.createElement('div'), surrCards = document.createElement('div');
        surrBox.style.cssText = 'display:' + (canSurround ? 'flex' : 'none') + '; flex-direction:column; gap:6px;';
        surrCards.dataset.role = 'surround-cards';
        surrCards.style.cssText = 'display:none; grid-template-columns:repeat(auto-fill,minmax(104px,1fr)); gap:6px;';
        const world = root.CourseWorlds && root.CourseWorlds.here();
        const surrBtn = btn('', function () {
            if (root.CourseWorlds && root.CourseWorlds.locked()) return;
            const on = surrCards.style.display === 'none';
            surrCards.style.display = on ? 'grid' : 'none';
            refreshSurround();
            if (on) surrCards.scrollIntoView({ block: 'nearest' });
        }, 'min-height:44px; border:2px solid #334155; text-align:left; padding:0 12px;');
        surrBtn.dataset.role = 'surround';
        surrBox.appendChild(surrBtn); surrBox.appendChild(surrCards);
        if (!canSurround || !root.GroundHills || world) rowHills.style.display = 'none';   // a real course keeps its real ground
        [rowCourse, surrBox, rowHills, rowTrees, rowMow].forEach(function (el) { parts[1].appendChild(el); });
        [infoRow, card, tabRow].concat(parts).forEach(function (el) { shell.panel.appendChild(el); });
        const look = btn(CM.words('👁️', tr('bp_look', 'Se i 3D'), '3D'), function () { if (S) look3D(); }, 'min-height:52px; background:#0369a1; color:#fff;');
        look.title = tr('bp_look_t', 'Se hålen från tee innan du bygger'); look.setAttribute('aria-label', look.title);
        look.dataset.role = 'look';
        [undo, redo, look, build_].forEach(function (el) { shell.foot.appendChild(el); });
        // the overview has nothing to plan: no scorecard of planned holes, no planning buttons
        if (overview) [card, tabRow, parts[0], parts[1], shell.foot].forEach(function (el) { el.style.display = 'none'; });
        document.body.appendChild(overlay);
        // the map covers the whole screen: the 3D scene behind it stops drawing, so the search for good spots gets the time
        root._pause3D = true;

        S = {
            zoom: zoom, shell: shell, signs: signs, mapWrap: mapWrap, viewLoading: null, turnAsk: false,
            dom: { hillBtns: hillBtns, hillNew: hillNew, surrBox: surrBox, surrBtn: surrBtn, surrCards: surrCards, turnCard: turnCard, turnText: turnText, turnGo: turnGo, zoomUi: zoomUi, overlay: overlay, status: status, detail: detail, help: help, more: moreBtn, card: card, mowBtns: mowBtns, treeBtns: treeBtns, pondBtns: pondBtns, sandBtns: sandBtns, shapeBtns: shapeBtns, build: build_, look: look, parBtns: parBtns, undo: undo, redo: redo, holeHead: heads[0], partBtns: partBtns, add: add, remove: remove, earlier: earlier, later: later,
                shapeHere: shapeHere, restart: restart, builtCard: builtCard, builtText: builtText, builtEdit: builtEdit, builtSwap: builtSwap, builtTrees: builtTrees, treePick: treePick, builtBack: builtBack },
            canvas: canvas, ctx: canvas.getContext('2d'), C: C, dpr: dpr, half: half, size: half * 2, mPerPx: half * 2 / C,
            baseEnv: null, holes: holes, sketches: overview ? [] : [makeSketch(par)], sel: 0, builtSel: null,
            mow: MOW_PATTERNS.indexOf(root._bpMow) >= 0 ? root._bpMow : 'STRIPES',
            // trees along the holes: none, a sparse row or a dense one (hole-generator.js holeTrees); the last choice is kept
            trees: TREE_KINDS.indexOf(root._bpTrees) >= 0 ? root._bpTrees : 'SPARSE', treeCache: {},
            undo: [], redo: [], base: null,   // see trackPlan
            drag: null, busy: false, snapToken: 0, findToken: 0, raf: 0, note: null, noteBad: false, handles: null
        };
        S.baseEnv = makeEnv();
        S.terrain = renderTerrain(half);
        S.keyHandler = function (e) {
            if (root.HolePreview && root.HolePreview.isOpen()) { root.HolePreview.key(e); return; }
            // undo / redo work on the course behind the map, which would then show holes that are gone
            // so here they work on the plan
            if ((e.ctrlKey || e.metaKey) && (e.code === 'KeyZ' || e.code === 'KeyY')) { e.preventDefault(); e.stopImmediatePropagation(); stepPlan(e.code === 'KeyY' || e.shiftKey); return; }
            if (e.ctrlKey || e.metaKey || e.altKey) return; if (e.key === 'Escape') close(true, true);
            e.stopImmediatePropagation();
        };
        window.addEventListener('keydown', S.keyHandler, true);
        canvas.addEventListener('pointerdown', onDown);
        canvas.addEventListener('pointermove', onMove);
        canvas.addEventListener('pointerup', onUp);
        canvas.addEventListener('pointercancel', onUp);
        canvas.addEventListener('wheel', function (e) { if (S) S.zoom.wheel(e, canvas.getBoundingClientRect()); }, { passive: false });
        // the plan kept from the last time the map was open (see restorePlan): its holes that are still empty, where they were
        if (keep) {
            S.sketches = keep.sketches.map(function (k) { return Object.assign(makeSketch(k.par), k); });
            S.touched = keep.touched;
            S.sel = clamp(keep.sel, 0, S.sketches.length - 1);
            S.mow = keep.mow || S.mow;
            if (TREE_KINDS.indexOf(keep.trees) >= 0) S.trees = keep.trees;
            S.pending = keep.pending;
            const goOn = keep.searching != null && keep.searching < S.sketches.length;
            S.autoFill = keep.autoFill && (goOn || S.sketches.length < S.holes.length);
            evaluateAll();
            if (dropped) S.dropNote = droppedText(dropped);
            S.busy = goOn;   // the plan is not at rest yet (trackPlan)
            if (steps && steps.sig === planState().sig && steps.holes === holesSig(S.holes)) {
                S.base = steps.base; S.undo = steps.undo; S.redo = steps.redo;
                if (root.Backdrop && root.Backdrop.viewSig && root.Backdrop.viewSig() !== steps.view) { rebaseView(steps.view); S.turnAsk = true; }
                if (root.GroundHills && root.GroundHills.state().sig !== steps.hills) rebaseHills(steps.hills);
            }
            refreshUi();
            if (goOn && S.autoFill && S.sketches.length === 1 && scenicPlate()) replan(0);
            else if (goOn) suggest(keep.searching);
            else if (S.autoFill) addHole();   // it was suggesting the holes one by one when the map closed: the rest now
            return;
        }
        if (dropped) S.dropNote = droppedText(dropped);
        S.busy = !overview;   // the first suggestion is where the steps to undo begin (trackPlan)
        refreshUi();
        // a fresh plan suggests every empty hole on the plate, one after the other (see autoFillNext); each can then be changed
        if (!overview) {
            S.autoFill = S.holes.length > 1;
            if (S.autoFill && scenicPlate()) replan(0); else suggest(0);
        }
    }

    root.openHoleBlueprint = open;
    root.HoleBlueprint = { note: function (text) { if (!S) return false; flashNote(text, true); refreshUi(); return true; }, surroundChanged: surroundChanged, groundChanged: groundChanged, keptPlan: function () { return root._bpKeep; }, snapshot: snapshot, planMarkers: function () { planMarkers(); return marker; }, editBuilt: function (i) { if (S) editBuilt(i); }, shapeGround: function () { if (S) shapeGround(); }, restart: function () { if (S && !S.busy) restartPlan(); }, undo: function () { stepPlan(false); }, redo: function () { stepPlan(true); }, envFor: function (i) { return envFor(i); }, searchEnv: function (i) { return searchEnv(i); }, treesOf: function (i) { return S ? treesOf(i) : []; }, pondsNow: function () { return S ? pondsNow() : []; }, renderTerrain: renderTerrain, open: open, close: close, state: function () { return S; }, build: build, addHole: addHole, evaluate: function (i) { evaluate(i); refreshUi(); } };
})(typeof window !== 'undefined' ? window : globalThis);
