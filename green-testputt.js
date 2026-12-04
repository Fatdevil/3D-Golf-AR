/**
 * Testputt (window.GreenTestPutt): putts tried out on the green while it is being shaped, in the Green Studio's Lutning tab.
 *
 * With "Lägg ut bollar" on, a tap or click on the green puts a ball there, and the putt from it to the flag is played with the game's own
 * physics (puttBreakPath in arcade-green-viz.js: the pace and aim a player would give it, ~14 simulated putts). The line is drawn on the
 * green and the panel says how long the putt is, how much it breaks and to which side, uphill or downhill, and whether it drops.
 * Up to MAX putts are kept for the hole; when the green, its slope or the flag changes they are played again, so a change can be judged
 * at once. The green speed is chosen here (8,5 / 10 / 11,5 / 13) and only these putts use it: the round's own setting is not touched.
 *
 * The balls and lines are shown only in the Lutning tab of the hole they were put on, and never in a round.
 */
(function (root) {
    'use strict';

    const MAX = 4;
    const COLORS = [0xfbbf24, 0x38bdf8, 0xf472b6, 0xa3e635];
    const CSS = ['#fbbf24', '#38bdf8', '#f472b6', '#a3e635'];
    const STIMPS = [8.5, 10, 11.5, 13];

    const state = { on: false, stimp: null, hole: -1, putts: [], group: null, timer: null, running: false, seq: 0, runs: 0 };

    function sv() { return !(root.getGolfLanguage && root.getGolfLanguage() === 'en'); }
    function L(s, e) { return sv() ? s : e; }
    function num(v, d) { const s = v.toFixed(d); return sv() ? s.replace('.', ',') : s; }
    function toast(msg, col) { if (typeof root.showBuildToast === 'function') root.showBuildToast(msg, col || '#fbbf24'); }
    function hole() { return root.courseHoles && root.courseHoles[root.currentHoleIndex]; }
    function stimp() { return state.stimp || (typeof root.slopeViewStimp === 'function' ? root.slopeViewStimp() : 10); }

    function studioOnLutning() {
        const gs = root.GreenStudio;
        return !!(gs && gs.isOpen && gs.activeTab === 'lutning' && (typeof root.appMode === 'undefined' || root.appMode === 'BUILD' || root.appMode === 'ARCHITECT'));
    }

    function ensureGroup() {
        if (state.group || !root._arcadeScene || typeof THREE === 'undefined') return state.group;
        state.group = new THREE.Group();
        state.group.name = 'testPutts';
        root._arcadeScene.add(state.group);
        return state.group;
    }

    function disposeMeshes(p) {
        [p.line, p.ball].forEach(function (m) {
            if (!m) return;
            if (m.parent) m.parent.remove(m);
            m.traverse(function (o) {   // the ball carries its coloured ring as a child
                if (o.geometry) o.geometry.dispose();
                if (o.material) o.material.dispose();
            });
        });
        p.line = null; p.ball = null;
    }

    function surfaceAt(x, z) {
        try { return typeof root.localGetTerrainAt === 'function' ? root.localGetTerrainAt(x, -z) : null; } catch (e) { return null; }
    }
    function heightAt(x, z) {
        try { return typeof root.getTerrainHeight === 'function' ? root.getTerrainHeight(x, z) : 0; } catch (e) { return 0; }
    }

    // How the putt breaks: the furthest the rolling ball gets from the straight line ball -> cup, and to which side ("right" as the player
    // looks from the ball at the cup, the same as puttRead)
    function breakOf(pts, bx, bz, cx, cz) {
        const dx = cx - bx, dz = cz - bz, d = Math.hypot(dx, dz) || 1;
        const rx = -dz / d, rz = dx / d;
        let best = 0;
        for (let i = 0; i < pts.length; i += 3) {
            const off = (pts[i] - bx) * rx + (pts[i + 2] - bz) * rz;
            if (Math.abs(off) > Math.abs(best)) best = off;
        }
        return best;
    }

    function play(p, h) {
        if (typeof root.puttBreakPath !== 'function') return null;
        const keepStimp = root.GREEN_STIMP;
        root._puttStimpOverride = stimp();
        let pts = null, info = null;
        try {
            pts = root.puttBreakPath(p.x, p.z, h);
            info = root._breakLineInfo ? Object.assign({}, root._breakLineInfo) : null;
        } catch (e) {
            pts = null;
        } finally {
            root._puttStimpOverride = null;
            root.GREEN_STIMP = keepStimp;
        }
        if (!pts || !info) return null;
        const fy = h.flagMesh ? h.flagMesh.position.y : heightAt(h.flag.x, h.flag.z);
        // the break as a golfer reads it: how far beside the hole the putt has to be aimed (the aim the simulation found), and the
        // ball curls back the other way (+ = it breaks right). A putt that bends both ways can need almost no aim: the bow tells then.
        const aimM = Math.tan(info.aimOffsetDeg * Math.PI / 180) * info.distM;   // + = aimed right of the hole
        const bow = breakOf(pts, p.x, p.z, h.flag.x, h.flag.z);                   // the high side the ball rolls on (+ = right)
        return {
            pts: pts, dist: info.distM, holed: !!info.holed, closest: info.closestM,
            brk: -aimM, bow: bow, rise: fy - heightAt(p.x, p.z)
        };
    }

    function draw(p, i) {
        const g = ensureGroup();
        if (!g) return;
        disposeMeshes(p);
        const y = heightAt(p.x, p.z);
        p.ball = new THREE.Mesh(new THREE.SphereGeometry(0.22, 18, 14), new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false }));
        p.ball.position.set(p.x, y + 0.22, p.z);
        p.ball.renderOrder = 4;
        const ring = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.45, 32), new THREE.MeshBasicMaterial({ color: COLORS[i % COLORS.length], depthTest: false, side: THREE.DoubleSide }));
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = -0.2;
        ring.renderOrder = 4;
        p.ball.add(ring);
        g.add(p.ball);
        if (p.res && p.res.pts) {
            const v = [];
            for (let k = 0; k < p.res.pts.length; k += 3) v.push(new THREE.Vector3(p.res.pts[k], p.res.pts[k + 1] + 0.02, p.res.pts[k + 2]));
            const curve = new THREE.CatmullRomCurve3(v);
            const geo = new THREE.TubeGeometry(curve, Math.max(16, Math.min(240, v.length * 2)), 0.06, 6, false);
            p.line = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: COLORS[i % COLORS.length], depthTest: false, transparent: true, opacity: 0.95 }));
            p.line.renderOrder = 3;
            g.add(p.line);
        }
    }

    function rowText(p) {
        if (p.busy) return L('Räknar…', 'Working…');
        const r = p.res;
        if (!r) return L('Kunde inte räknas ut', 'Could not be worked out');
        const parts = [num(r.dist, 1) + ' m'];
        const cm = Math.round(Math.abs(r.brk) * 100);
        const amt = cm >= 100 ? num(Math.abs(r.brk), 1) + ' m' : cm + ' cm';
        parts.push(cm < 5 ? L('rak', 'straight') : L('bryter ' + amt + ' ' + (r.brk > 0 ? 'höger' : 'vänster'), 'breaks ' + amt + ' ' + (r.brk > 0 ? 'right' : 'left')));
        if (Math.abs(r.rise) >= 0.05) parts.push(num(Math.abs(r.rise), 1) + ' m ' + (r.rise > 0 ? L('uppför', 'uphill') : L('nedför', 'downhill')));
        return parts.join(' · ');
    }
    function verdict(p) {
        if (p.busy || !p.res) return '';
        return p.res.holed ? L('I hål', 'Holed') : L('Missar ' + Math.max(1, Math.round(p.res.closest * 100)) + ' cm', 'Misses by ' + Math.max(1, Math.round(p.res.closest * 100)) + ' cm');
    }

    function render() {
        const list = document.getElementById('gs-testputt-list');
        const btn = document.getElementById('gs-testputt-btn');
        const clr = document.getElementById('gs-testputt-clear');
        const hint = document.getElementById('gs-testputt-hint');
        if (btn) {
            btn.setAttribute('aria-pressed', state.on ? 'true' : 'false');
            btn.classList.toggle('is-on', state.on);
            const lbl = btn.querySelector('.btn-label');
            if (lbl) lbl.textContent = state.on ? L('Klar med testputt', 'Done putting') : L('Lägg ut bollar', 'Place balls');
        }
        if (hint) hint.textContent = state.on ? L('Tryck på greenen där bollen ska ligga. Högst ' + MAX + ' bollar.', 'Tap the green where the ball should lie. Up to ' + MAX + ' balls.')
                                              : L('Se hur putten rullar mot flaggan medan du formar greenen.', 'See how a putt rolls to the flag while you shape the green.');
        document.querySelectorAll('#gs-testputt-stimp button').forEach(function (b) {
            const on = Math.abs(parseFloat(b.dataset.stimp) - stimp()) < 0.01;
            b.classList.toggle('is-on', on);
            b.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        if (clr) clr.style.display = state.putts.length ? '' : 'none';
        if (!list) return;
        list.innerHTML = '';
        state.putts.forEach(function (p, i) {
            const row = document.createElement('div');
            row.className = 'gs-testputt-row';
            const dot = document.createElement('span'); dot.className = 'gs-testputt-dot'; dot.style.background = CSS[i % CSS.length];
            const txt = document.createElement('span'); txt.className = 'gs-testputt-text'; txt.textContent = rowText(p);
            const v = document.createElement('span'); v.className = 'gs-testputt-verdict' + (p.res && p.res.holed ? ' is-holed' : ''); v.textContent = verdict(p);
            const x = document.createElement('button'); x.type = 'button'; x.className = 'gs-testputt-remove'; x.textContent = '×';
            x.setAttribute('aria-label', L('Ta bort bollen', 'Remove the ball'));
            x.onclick = function () { api.remove(i); };
            row.append(dot, txt, v, x);
            list.appendChild(row);
        });
    }

    // Play the putts again, one at a time, letting the page draw in between (each is a few hundred ms of physics)
    function replayAll() {
        const h = hole();
        if (!h || !h.flag || !state.putts.length) { render(); return; }
        const seq = ++state.seq;
        // the putts as they are now: a ball removed meanwhile is skipped, the others keep their own place (and colour)
        const todo = state.putts.slice();
        todo.forEach(function (p) { p.busy = true; });
        render();
        let i = 0;
        const next = function () {
            if (seq !== state.seq) return;
            while (i < todo.length && state.putts.indexOf(todo[i]) < 0) i++;
            if (i >= todo.length) { state.running = false; state.runs++; render(); return; }
            const p = todo[i];
            p.res = play(p, h);
            p.busy = false;
            draw(p, state.putts.indexOf(p));
            i++;
            render();
            setTimeout(next, 0);
        };
        state.running = true;
        setTimeout(next, 30);
    }

    const api = {
        MAX: MAX,
        get on() { return state.on; },
        get putts() { return state.putts.map(function (p) { return { x: p.x, z: p.z, busy: !!p.busy, res: p.res ? { dist: p.res.dist, holed: p.res.holed, closest: p.res.closest, brk: p.res.brk, bow: p.res.bow, rise: p.res.rise } : null }; }); },
        get busy() { return state.running || !!state.pending; },
        get runs() { return state.runs; },
        get stimp() { return stimp(); },

        toggle: function (on) {
            state.on = on === undefined ? !state.on : !!on;
            if (state.on) {
                const h = hole();
                if (!h || !h.flag) toast(L('Sätt ut flaggan på greenen först, så kan bollarna puttas mot den.', 'Put the flag on the green first, so the balls can be putted to it.'), '#f59e0b');
            }
            render();
            return state.on;
        },
        setStimp: function (s) {
            state.stimp = s;
            render();
            replayAll();
        },
        // A tap on the green in the Lutning tab while the balls are being placed. true: the tap was taken.
        onPointerDown: function (e, hit) {
            if (!state.on || !hit || !studioOnLutning()) return false;
            if (e && e.button !== undefined && e.button !== 0) return false;
            const h = hole();
            if (!h || !h.greenData) return false;
            const s = surfaceAt(hit.x, hit.z);
            if (!s || (s.type !== 'GREEN' && s.type !== 'FOREGREEN')) {
                toast(L('Lägg bollen på greenen.', 'Put the ball on the green.'), '#94a3b8');
                return true;
            }
            if (!h.flag) { toast(L('Sätt ut flaggan på greenen först.', 'Put the flag on the green first.'), '#f59e0b'); return true; }
            if (Math.hypot(hit.x - h.flag.x, hit.z - h.flag.z) < 0.6) { toast(L('Lägg bollen lite längre från hålet.', 'Put the ball a little further from the hole.'), '#94a3b8'); return true; }
            if (state.hole !== root.currentHoleIndex) api.clear();
            state.hole = root.currentHoleIndex;
            if (state.putts.length >= MAX) { disposeMeshes(state.putts.shift()); }
            state.putts.push({ x: hit.x, z: hit.z, busy: true, res: null });
            state.putts.forEach(draw);
            replayAll();
            return true;
        },
        remove: function (i) {
            const p = state.putts[i];
            if (!p) return;
            disposeMeshes(p);
            state.putts.splice(i, 1);
            state.putts.forEach(draw);
            render();
        },
        clear: function () {
            state.seq++;
            clearTimeout(state.timer);
            state.pending = false;
            state.running = false;
            state.putts.forEach(disposeMeshes);
            state.putts = [];
            render();
        },
        // The green, its slope or the flag changed: play the putts again (once things settle)
        changed: function () {
            if (!state.putts.length || state.hole !== root.currentHoleIndex) return;
            clearTimeout(state.timer);
            state.pending = true;
            state.timer = setTimeout(function () { state.pending = false; replayAll(); }, 450);
        },
        // Each frame: the balls and lines only in the Lutning tab of their own hole; another hole drops them
        tick: function () {
            if (!state.group) return;
            if (state.putts.length && state.hole !== root.currentHoleIndex && !state.running) { api.clear(); state.on = false; render(); }
            const show = studioOnLutning() && state.hole === root.currentHoleIndex;
            if (state.group.visible !== show) state.group.visible = show;
            if (state.on && !studioOnLutning() && !(root.GreenStudio && root.GreenStudio.isOpen)) { state.on = false; render(); }
            const h = hole();
            if (show && h && h.flag && state.putts.length) {
                const key = h.flag.x.toFixed(2) + '|' + h.flag.z.toFixed(2);
                if (state.flagKey && state.flagKey !== key) api.changed();
                state.flagKey = key;
            }
        },
        render: render,
        stimps: STIMPS
    };

    // a change to the green's shape or slope plays the putts again
    function hookPipeline() {
        if (typeof root.applyGreenPipeline !== 'function' || root.applyGreenPipeline._testPutt) return;
        const orig = root.applyGreenPipeline;
        root.applyGreenPipeline = function () {
            const r = orig.apply(this, arguments);
            try { api.changed(); } catch (e) {}
            return r;
        };
        root.applyGreenPipeline._testPutt = true;
    }

    root.GreenTestPutt = api;
    // From the search (builder-commands.js): the hole's Green step, its Lutning tab, and the balls ready to be placed
    root.openTestPutt = function () {
        const h = hole();
        if (typeof root.selectHoleComponent === 'function') root.selectHoleComponent('GREEN');
        setTimeout(function () {
            if (!h || !h.greenData) { toast(L('Bygg greenen först, så kan du testputta på den.', 'Build the green first, then you can putt on it.'), '#f59e0b'); return; }
            if (root.GreenStudio && root.GreenStudio.activeTab !== 'lutning') root.GreenStudio.setTab('lutning');
            api.toggle(true);
            const card = document.getElementById('gs-testputt');
            if (card && card.scrollIntoView) card.scrollIntoView({ block: 'nearest' });
        }, 60);
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { hookPipeline(); render(); });
    else { hookPipeline(); render(); }
    setTimeout(hookPipeline, 1500);
})(typeof window !== 'undefined' ? window : this);
