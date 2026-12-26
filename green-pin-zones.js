/**
 * Flaggplatser and the measured slope (window.GreenPinZones), in the Green Studio.
 *
 * The green is read where it is sculpted: on a 1 m grid over the putting surface, the slope the ball rolls on (terrainSlopeAt).
 *   - Measured slope (Lutning tab, under "Hur mycket lutar den?"): the usual slope on the green and the steepest, so what the green
 *     really is can be seen next to the chosen tilt (Medel and Svår add waves on top of the tilt).
 *   - Flaggplatser ("Visa flaggplatser" by the flag check, and while the flag is being moved): a dot on every spot of the green
 *     where a cup could go, coloured with the same check as the flag's own (pinSlopeCheck: the slope within 1 m of the cup):
 *     green = fair (at most 3 %), amber = a hard pin, red = the ball cannot stop there. Spots nearer the edge than EDGE_M are left out.
 *
 * Both follow every change of the green (applyGreenPipeline). The dots are shown only in the Green Studio, on the hole they belong to.
 */
(function (root) {
    'use strict';

    const STEP_M = 1.0;      // grid spacing
    const EDGE_M = 1.5;      // a cup no nearer the edge than this
    const CUP_M = 1.0;       // the flag cannot be put nearer the edge than this (the slope is read within 1 m of the cup)
    const INNER_M = 0.5;     // the measured slope leaves out the last half metre (the green's rim blends into the fringe)
    const COLORS = { OK: 0x0b5d2a, STEEP: 0xf59e0b, NO_REST: 0xdc2626 };   // dark green: it has to stand out on the light green surface
    const CSS = { OK: '#16a34a', STEEP: '#f59e0b', NO_REST: '#dc2626' };

    const state = { on: false, hole: -1, mesh: null, timer: null, stats: null, auto: false, runs: 0 };

    function sv() { return !(root.getGolfLanguage && root.getGolfLanguage() === 'en'); }
    function L(s, e) { return sv() ? s : e; }
    function pct(v) { const s = (Math.round(v * 10) / 10).toFixed(1); return (sv() ? s.replace('.', ',') : s) + ' %'; }
    function hole() { return root.courseHoles && root.courseHoles[root.currentHoleIndex]; }
    function studioOpen() {
        const gs = root.GreenStudio;
        return !!(gs && gs.isOpen && (typeof root.appMode === 'undefined' || root.appMode === 'BUILD' || root.appMode === 'ARCHITECT'));
    }
    function outline(h) {
        const gd = h && h.greenData;
        if (!gd) return null;
        const p = (gd.innerDensePts && gd.innerDensePts.length >= 3) ? gd.innerDensePts : (gd.densePts && gd.densePts.length >= 3 ? gd.densePts : gd.points);
        return p && p.length >= 3 ? p : null;
    }
    function inside(x, z, pts) {
        let c = false;
        for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
            const a = pts[i], b = pts[j];
            if ((a.z > z) !== (b.z > z) && x < (b.x - a.x) * (z - a.z) / (b.z - a.z) + a.x) c = !c;
        }
        return c;
    }
    function edgeDist(x, z, pts) {
        let best = Infinity;
        for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
            const a = pts[j], b = pts[i], dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz;
            const t = l2 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / l2)) : 0;
            best = Math.min(best, Math.hypot(x - (a.x + t * dx), z - (a.z + t * dz)));
        }
        return best;
    }

    // The green read on the grid: { spots: [{x, z, level}], usual, steepest, share: {OK, STEEP, NO_REST}, limit, stimp }
    function measure(h) {
        const pts = outline(h);
        if (!pts || typeof root.terrainSlopeAt !== 'function' || typeof root.pinSlopeCheck !== 'function') return null;
        let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
        for (const p of pts) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z); }
        const slopes = [], spots = [], share = { OK: 0, STEEP: 0, NO_REST: 0 };
        let limit = null, stimp = null;
        const x0 = Math.ceil(minX / STEP_M) * STEP_M, z0 = Math.ceil(minZ / STEP_M) * STEP_M;
        for (let x = x0; x <= maxX; x += STEP_M) {
            for (let z = z0; z <= maxZ; z += STEP_M) {
                if (!inside(x, z, pts)) continue;
                const d = edgeDist(x, z, pts);
                if (d < INNER_M) continue;
                const g = root.terrainSlopeAt(x, z);
                slopes.push(Math.hypot(g.dhdx, g.dhdz) * 100);
                if (d < EDGE_M) continue;
                const c = root.pinSlopeCheck({ flag: { x: x, z: z } });
                if (!c) continue;
                limit = c.limitPct; stimp = c.stimp;
                spots.push({ x: x, z: z, level: c.level });
                share[c.level]++;
            }
        }
        if (!slopes.length) return null;
        slopes.sort(function (a, b) { return a - b; });
        const n = spots.length || 1;
        return {
            spots: spots,
            usual: slopes[slopes.length >> 1],
            steepest: slopes[slopes.length - 1],
            share: { OK: share.OK / n, STEEP: share.STEEP / n, NO_REST: share.NO_REST / n },
            limit: limit, stimp: stimp
        };
    }

    function clearMesh() {
        if (!state.mesh) return;
        if (state.mesh.parent) state.mesh.parent.remove(state.mesh);
        state.mesh.geometry.dispose();
        state.mesh.material.dispose();
        state.mesh = null;
    }

    function draw(h, st) {
        clearMesh();
        if (!st || !st.spots.length || !root._arcadeScene || typeof THREE === 'undefined') return;
        const geo = new THREE.CircleGeometry(0.26, 14);
        geo.rotateX(-Math.PI / 2);
        const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
        const mesh = new THREE.InstancedMesh(geo, mat, st.spots.length);
        const m = new THREE.Matrix4(), col = new THREE.Color();
        const height = typeof root.getTerrainHeight === 'function' ? root.getTerrainHeight : function () { return 0; };
        st.spots.forEach(function (s, i) {
            m.makeTranslation(s.x, height(s.x, s.z) + 0.05, s.z);
            mesh.setMatrixAt(i, m);
            mesh.setColorAt(i, col.setHex(COLORS[s.level]));
        });
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        mesh.name = 'pinZones';
        mesh.renderOrder = 3;
        mesh.frustumCulled = false;
        root._arcadeScene.add(mesh);
        state.mesh = mesh;
    }

    function renderPanel() {
        const st = state.stats;
        const meas = document.getElementById('gs-slope-measured');
        if (meas) {
            if (st) {
                const steep = st.limit !== null && st.steepest >= st.limit;
                meas.textContent = L('Uppmätt på greenen: oftast ' + pct(st.usual) + ', som brantast ' + pct(st.steepest),
                    'Measured on the green: mostly ' + pct(st.usual) + ', steepest ' + pct(st.steepest));
                meas.style.color = steep ? '#fca5a5' : '';
                meas.title = steep ? L('Någonstans på greenen stannar inte bollen (stimp ' + st.stimp + ').', 'Somewhere on the green the ball cannot stop (stimp ' + st.stimp + ').') : '';
            } else meas.textContent = '';
        }
        const btn = document.getElementById('gs-pin-zones-btn');
        if (btn) {
            btn.setAttribute('aria-pressed', state.on ? 'true' : 'false');
            const lbl = btn.querySelector('span') || btn;
            lbl.textContent = state.on ? L('Dölj flaggplatser', 'Hide pin spots') : L('Visa flaggplatser', 'Show pin spots');
        }
        const leg = document.getElementById('gs-pin-zones-legend');
        if (leg) {
            leg.style.display = state.on && st ? 'block' : 'none';
            if (state.on && st) {
                const row = function (lvl, text) { return '<span class="gs-pin-key"><span class="gs-pin-dot" style="background:' + CSS[lvl] + '"></span>' + text + '</span>'; };
                const okPct = Math.round(st.share.OK * 100);
                leg.innerHTML = '<div class="gs-pin-legend-rows">' +
                    row('OK', L('Rättvis', 'Fair')) + row('STEEP', L('Svår', 'Hard')) + row('NO_REST', L('Stannar inte', "Won't stop")) + '</div>' +
                    '<div class="gs-pin-legend-share"></div>';
                leg.querySelector('.gs-pin-legend-share').textContent = st.spots.length
                    ? L('Flaggan kan stå rättvist på ' + okPct + ' % av greenen', 'A fair pin fits on ' + okPct + ' % of the green')
                    : L('Greenen är för liten för en flagga ' + EDGE_M.toString().replace('.', ',') + ' m från kanten', 'The green is too small for a pin ' + EDGE_M + ' m from the edge');
            }
        }
    }

    function run() {
        state.timer = null;
        const h = hole();
        if (!studioOpen() || !h || !h.greenData) { clearMesh(); state.stats = null; renderPanel(); return; }
        state.stats = measure(h);
        state.hole = root.currentHoleIndex;
        state.runs++;
        if (state.on) draw(h, state.stats); else clearMesh();
        renderPanel();
    }

    const api = {
        get on() { return state.on; },
        get stats() { return state.stats; },
        get runs() { return state.runs; },
        get spots() { return state.mesh ? state.mesh.count : 0; },
        // the green or the panel changed: read it again (soon, once a drag settles)
        refresh: function (delay) {
            if (state.timer) clearTimeout(state.timer);
            state.timer = setTimeout(run, delay === undefined ? 250 : delay);
        },
        show: function (on) {
            state.on = on === undefined ? true : !!on;
            state.auto = false;
            run();
        },
        toggle: function () { api.show(!state.on); },
        // the Green Studio closed or the hole changed: nothing of this hole stays on screen
        clear: function () {
            if (state.timer) { clearTimeout(state.timer); state.timer = null; }
            clearMesh();
            state.stats = null;
            if (state.auto) { state.on = false; state.auto = false; }
            renderPanel();
        },
        // each frame from GreenStudio.update: the dots belong to the hole they were read on, and only in the studio
        tick: function () {
            if (!state.mesh) return;
            if (state.hole !== root.currentHoleIndex) { api.clear(); api.refresh(0); return; }
            const show = studioOpen();
            if (state.mesh.visible !== show) state.mesh.visible = show;
        },
        measure: measure,
        /** Can the flag stand at (x, z)? 'OK', 'EDGE' (on the green, nearer its edge than CUP_M) or 'OUT'; null when the hole has no built green */
        cupAt: function (h, x, z) {
            const pts = outline(h);
            return !pts ? null : (!inside(x, z, pts) ? 'OUT' : (edgeDist(x, z, pts) < CUP_M ? 'EDGE' : 'OK'));
        },
        /** The same, and says why not. True when the flag can stand there */
        allowCup: function (h, x, z) {
            const at = api.cupAt(h, x, z);
            if (at === null || at === 'OK') return true;
            if (root.showBuildToast) root.showBuildToast(at === 'OUT' ? L('⛳ Flaggan måste stå på greenen', '⛳ The flag has to stand on the green')
                : L('⛳ För nära kanten: flaggan behöver minst 1 m green runt om', '⛳ Too near the edge: the flag needs at least 1 m of green round it'), '#f59e0b');
            return false;
        },
        /** The green was drawn in past its flag: the nearest spot to (x, z) on the hole's green that keeps CUP_M to the edge (the innermost one
         *  on a tiny green), or null when (x, z) is on the green */
        spotFor: function (h, x, z) {
            const pts = outline(h);
            if (!pts || pts.length < 3 || inside(x, z, pts)) return null;
            let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, best = null, deep = null;
            pts.forEach(function (p) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z); });
            const step = Math.max(0.5, Math.max(maxX - minX, maxZ - minZ) / 80);
            for (let a = minX; a <= maxX; a += step) for (let b = minZ; b <= maxZ; b += step) {
                if (!inside(a, b, pts)) continue;
                const e = edgeDist(a, b, pts), d = Math.hypot(a - x, b - z);
                if (!deep || e > deep.e) deep = { x: a, z: b, e: e };
                if (e >= CUP_M && (!best || d < best.d)) best = { x: a, z: b, d: d };
            }
            const s = best || deep;
            return s ? { x: s.x, z: s.z } : null;
        }
    };

    // every change to the green's shape, height or slope is read again
    function hookPipeline() {
        if (typeof root.applyGreenPipeline !== 'function' || root.applyGreenPipeline._pinZones) return;
        const orig = root.applyGreenPipeline;
        root.applyGreenPipeline = function () {
            const r = orig.apply(this, arguments);
            try { if (studioOpen()) api.refresh(); } catch (e) {}
            return r;
        };
        root.applyGreenPipeline._pinZones = true;
    }
    // moving the flag shows where it can go (and the dots stay until hidden, or until the studio closes)
    function hookMoveFlag() {
        if (typeof root.activateMoveFlagMode !== 'function' || root.activateMoveFlagMode._pinZones) return;
        const orig = root.activateMoveFlagMode;
        root.activateMoveFlagMode = function () {
            const r = orig.apply(this, arguments);
            try { if (!state.on) { state.on = true; state.auto = true; run(); } } catch (e) {}
            return r;
        };
        root.activateMoveFlagMode._pinZones = true;
    }
    function hook() { hookPipeline(); hookMoveFlag(); }

    root.GreenPinZones = api;
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', hook);
    else hook();
    setTimeout(hook, 1500);
})(typeof window !== 'undefined' ? window : this);
