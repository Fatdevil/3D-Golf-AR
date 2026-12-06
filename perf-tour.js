/*
 * The camera tour for measuring smoothness on a real device (?perftour=1 on arcade.html): the same tour as
 * tools/reference-hole/shoot.js, so a phone can be compared with the reference holes measured in the browser.
 *   arcade.html?autorun=setup&course=REFHOLE2&perftour=1          the shaped reference hole (REFHOLE: the flat control)
 *   ...&perfq=3                                                   the graphics level for the tour (1 the highest .. 5); default: the device's
 * Once the hole has loaded and settled (8 s), the camera stands on the tee for 3 s, then glides along the rough three times, 40 m in 6 s at a
 * golfer's height, 22 m to the side of the line of play, looking along it (the painted tufts fill the picture). The automatic graphics level is
 * held still while it runs (frames are not fed to it) and put back afterwards. A card then shows the frame times (median, 95th percentile,
 * worst, the share of frames over 33 ms and over 50 ms), triangles and draw calls per frame, the tufts, the pixel ratio and the canvas size,
 * with a button that copies them as text.
 *   ...&perfseq=1                                                 hole 1 -> hole 2 -> hole 1 in one go (REFHOLE, REFHOLE2, REFHOLE: the
 *                                                                 last run shows whether the phone has slowed down as it warmed up); each
 *                                                                 run's result is kept in localStorage (golf_perf_seq) and the page moves on
 *                                                                 to the next hole by itself; the last card lists all three
 * The reference holes come from tools/reference-hole/*.json.gz (served as files): ArcadeAPI.loadCourse reads them for REFHOLE and REFHOLE2
 * (arcade-api-service.js).
 */
(function (root) {
    'use strict';
    if (typeof document === 'undefined') return;
    let q = null;
    try { q = new URLSearchParams(root.location.search); } catch (e) { return; }
    if (q.get('perftour') !== '1') return;

    const renderer = function () { return root.renderer || (root.G && root.G.renderer) || null; };
    const wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
    const frame = function () { return new Promise(function (r) { requestAnimationFrame(r); }); };

    function stats(times) {
        const t = times.slice().sort(function (a, b) { return a - b; });
        if (!t.length) return null;
        const at = function (f) { return Math.round(t[Math.min(t.length - 1, Math.floor(t.length * f))] * 10) / 10; };
        const over = function (ms) { return Math.round(t.filter(function (v) { return v > ms; }).length / t.length * 1000) / 10; };
        return { frames: t.length, median: at(0.5), p95: at(0.95), worst: Math.round(t[t.length - 1]), over33pct: over(33.4), over50pct: over(50) };
    }

    async function run() {
        // the hole: tees and flag in place
        for (let i = 0; i < 300; i++) {
            const h = root.courseHoles && root.courseHoles[root.currentHoleIndex || 0];
            if (h && h.flag && h.tees && Object.keys(h.tees).some(function (k) { return h.tees[k]; }) && root.controls && renderer()) break;
            await wait(200);
        }
        const h = root.courseHoles && root.courseHoles[root.currentHoleIndex || 0];
        if (!h || !h.flag) return;
        const AQ = root.AutoQuality, prevLevel = AQ && AQ.level ? AQ.level() : null, prevFeed = AQ && AQ.feed;
        const want = parseInt(q.get('perfq'), 10);
        if (AQ && AQ.setLevel && want >= 1 && want <= 5) AQ.setLevel(want);
        if (AQ) AQ.feed = function () { };   // held still while the tour runs
        const card = document.createElement('div');
        card.id = 'perf-tour-card';
        card.style.cssText = 'position:fixed;left:8px;right:8px;top:8px;z-index:2000000;background:rgba(15,23,42,0.92);color:#e2e8f0;font:13px/1.4 system-ui,sans-serif;padding:10px 12px;border-radius:10px;max-width:520px;margin:0 auto;white-space:pre-wrap;';
        card.textContent = 'Kameratur: väntar på att hålet ska lägga sig (8 s)…';
        document.body.appendChild(card);
        // the page's panels (the round setup, the builder) are hidden while it runs, as in shoot.js: a blurred panel over the picture costs too
        const hide = document.createElement('style');
        hide.textContent = 'body > *:not(canvas):not(#canvas-container):not(#perf-tour-card) { visibility: hidden !important; } canvas { visibility: visible !important; }';
        document.head.appendChild(hide);
        await wait(8000);

        const tee = h.tees.yellow || h.tees.white || Object.values(h.tees).filter(Boolean)[0], F = h.flag;
        const L = Math.hypot(F.x - tee.x, F.z - tee.z), ux = (F.x - tee.x) / L, uz = (F.z - tee.z) / L;
        const gh = root.getTerrainHeight, ctl = root.controls, cam = ctl.object, info = renderer().info;
        const prevFollow = root.camFollowMode;
        root.camFollowMode = 'PERF_TOUR';   // the game's aim camera leaves the camera alone (it follows only in AUTO)
        const place = function (d, side, lookAhead) {
            const x = tee.x + ux * d - uz * side, z = tee.z + uz * d + ux * side;
            cam.position.set(x, gh(x, z) + 1.8, z);
            ctl.target.set(x + ux * lookAhead, gh(x, z), z + uz * lookAhead);
            ctl.update();
        };
        const measure = async function (ms, step) {
            const times = [];
            info.autoReset = false; info.reset();
            let last = performance.now(), n = 0;
            const t0 = last;
            for (;;) {
                const now = await frame();
                times.push(now - last); last = now; n++;
                const t = Math.min(1, (now - t0) / ms);
                if (step) step(t);
                if (t >= 1) break;
            }
            const tri = Math.round(info.render.triangles / n), calls = Math.round(info.render.calls / n);
            info.autoReset = true;
            times.shift();
            return { times: times, tri: tri, calls: calls };
        };
        card.textContent = 'Kameratur: på tee (3 s)…';
        place(-5, 0, 60);
        await frame(); await frame();
        const teeRes = await measure(3000, null);
        const runs = [];
        for (let r = 0; r < 3; r++) {
            card.textContent = 'Kameratur: längs ruffen, varv ' + (r + 1) + ' av 3…';
            place(60, 22, 30);
            await wait(600);
            runs.push(await measure(6000, function (t) { place(60 + t * 40, 22, 30); }));
        }
        // what the frames were measured with, read before the level is put back (that changes the pixel ratio, the canvas and the tufts)
        let tufts = 0;
        const sh = root._terrainShells;
        if (sh && sh.cards) for (const c of sh.cards.values()) tufts += c.count || 0;
        const cv = renderer().domElement;
        const level = AQ && AQ.level ? AQ.level() : null, pixelRatio = renderer().getPixelRatio(), canvas = cv.width + 'x' + cv.height;
        root.camFollowMode = prevFollow;
        hide.remove();
        if (AQ) { AQ.feed = prevFeed; if (prevLevel && AQ.setLevel && want >= 1 && want <= 5) AQ.setLevel(prevLevel); }

        const all = [].concat.apply([], runs.map(function (x) { return x.times; }));
        const res = {
            course: q.get('course') || q.get('edit') || '(egen)', level: level,
            rough: stats(all), roughRuns: runs.map(function (x) { return stats(x.times).median; }),
            tee: stats(teeRes.times),
            trianglesRough: Math.round(runs.reduce(function (a, x) { return a + x.tri; }, 0) / runs.length), callsRough: Math.round(runs.reduce(function (a, x) { return a + x.calls; }, 0) / runs.length),
            trianglesTee: teeRes.tri, callsTee: teeRes.calls, tufts: tufts,
            pixelRatio: pixelRatio, canvas: canvas, ua: navigator.userAgent
        };
        root._perfTourResult = res;
        const fps = res.rough && res.rough.median ? Math.round(1000 / res.rough.median) : 0;
        let text = 'Kameratur ' + res.course + ' (grafiknivå ' + res.level + ')\n' +
            'Ruffen: median ' + res.rough.median + ' ms (≈' + fps + ' fps), p95 ' + res.rough.p95 + ' ms, värst ' + res.rough.worst + ' ms, ' +
            res.rough.over33pct + ' % över 33 ms, ' + res.rough.over50pct + ' % över 50 ms (varv: ' + res.roughRuns.join(' / ') + ' ms)\n' +
            'Tee: median ' + res.tee.median + ' ms, p95 ' + res.tee.p95 + ' ms\n' +
            'Trianglar/ritanrop: ruff ' + res.trianglesRough + ' / ' + res.callsRough + ', tee ' + res.trianglesTee + ' / ' + res.callsTee + ', tuvor ' + res.tufts + '\n' +
            'Pixelratio ' + res.pixelRatio + ', canvas ' + res.canvas;
        let copyRes = res;
        // the chained run: keep this result, go on to the next hole, and on the last one list them all
        if (q.get('perfseq') === '1') {
            const SEQ = ['REFHOLE', 'REFHOLE2', 'REFHOLE'], step = Math.max(0, Math.min(SEQ.length - 1, parseInt(q.get('perfstep'), 10) || 0));
            let done = [];
            try { done = step === 0 ? [] : (JSON.parse(localStorage.getItem('golf_perf_seq')) || []); } catch (e) { done = []; }
            done.push(res);
            try { localStorage.setItem('golf_perf_seq', JSON.stringify(done)); } catch (e) { /* storage blocked */ }
            if (step + 1 < SEQ.length) {
                card.textContent = text + '\n\nKör ' + (step + 2) + ' av ' + SEQ.length + ' (' + SEQ[step + 1] + ') startar om 3 s…';
                q.set('course', SEQ[step + 1]); q.set('perfstep', String(step + 1));
                await wait(3000);
                root.location.search = q.toString();
                return;
            }
            text = 'Kameratur hål 1 → hål 2 → hål 1 (grafiknivå ' + res.level + ', pixelratio ' + res.pixelRatio + ', canvas ' + res.canvas + ')\n' +
                done.map(function (r, i) {
                    return (i + 1) + '. ' + r.course + ': ruff median ' + r.rough.median + ' ms, p95 ' + r.rough.p95 + ' ms, ' + r.rough.over50pct + ' % över 50 ms, ' +
                        r.rough.over33pct + ' % över 33 ms (tee p95 ' + r.tee.p95 + ' ms; ' + r.trianglesRough + ' tri / ' + r.callsRough + ' anrop)';
                }).join('\n');
            copyRes = done;
        }
        card.textContent = text + '\n';
        const copy = document.createElement('button');
        copy.textContent = 'Kopiera';
        copy.style.cssText = 'margin-top:8px;min-height:40px;padding:0 16px;border:none;border-radius:8px;background:#38bdf8;color:#0f172a;font-weight:700;';
        copy.onclick = function () {
            const all2 = text + '\n' + JSON.stringify(copyRes);
            if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(all2).then(function () { copy.textContent = 'Kopierat'; }, function () { copy.textContent = 'Kunde inte kopiera'; });
        };
        const close = document.createElement('button');
        close.textContent = 'Stäng';
        close.style.cssText = copy.style.cssText + 'margin-left:8px;background:#334155;color:#e2e8f0;';
        close.onclick = function () { card.remove(); };
        card.appendChild(copy); card.appendChild(close);
    }
    if (document.readyState === 'complete') run(); else root.addEventListener('load', function () { run(); });
})(typeof window !== 'undefined' ? window : globalThis);
