/**
 * The automatic graphics level (window.AutoQuality). The picture's options used to be set once at the start from the kind of device (a
 * computer or a phone), so a mid-range phone and a new one got the same. Now the frame time is measured in play and test mode and the
 * level steps down when frames are slow and back up when there is room, between five levels (1 the highest):
 *   1  colour grading (PostFX LOW), ground detail, the full pixel ratio, all the trees in the surroundings and the OB areas
 *   2  grading off
 *   3  pixel ratio at most 1.25
 *   4  ground detail off, the 2D trees thinned to 60 %, the painted grass tufts at most LOW, the trees on the plate
 *      drawn as cards from 105 m instead of 150 m
 *   5  pixel ratio 1, the 2D trees at 40 %, the trees on the plate as cards from 75 m
 *   Ultra (level 0, above 1; a computer only, golf_ultra = '0' turns it off): everything of level 1, and the painted world at its fullest:
 *      the shadow map 4096 texels over 260 m (sharper, further out; setShadowUltra), the trees on the plate as 3D models out to 240 m
 *      (far 1.6), the painted tufts out to 80 m and the flowers to 100 m (terrain-shells.js setUltra), the tufts fluttering and a gust's
 *      sheen rolling over the rough (uGrassUltra), the ground's picture sharp far down the hole (setGroundAniso), smoother edges (FXAA in the
 *      grade pass, PostFX.setSmooth), the water's true mirror at 1024 (setWaterUltra; unless the player chose the water, golf_water_q)
 *      and the outlines on (setInk; unless the player has chosen them, golf_ink). It is reached as any step up (three smooth windows at level 1) and left as any step down;
 *      a computer never starts there on its first run. More can be added: a lever in ULTRA and in applyUltra().
 * From level 4 a budget of pixels a frame too (maxPx: the 1440p count at 4, the 1080p count at 5; arcade-render-scale.js): a big screen (a 4K projector) is
 * drawn below its own resolution, at most down to half of it each way. A render scale the player has chosen (golf_render_scale) is theirs.
 * From level 3 the water's true mirror (HIGH, which draws the whole scene a second time) is capped at sky & glint (MED): a cap, like the
 * tufts', so the player's choice (golf_water_q, arcade-water.js) comes back when the level goes up again. The mirror is never turned on.
 * The tuft level is a cap on the player's choice, not a choice of its own: the player's level stays stored and comes back
 * when the level goes up again (setGrassAutoCap, terrain-shells.js setCardCap). The 2D grass is never turned on by this.
 * Bloom (PostFX HIGH) is never chosen by it: it is the player's. An option the player has set (golf_post_q, golf_ground_detail in
 * localStorage, as the buttons store them) is theirs and is left as it is; the other levers still move. The first start begins at level 1
 * on a computer and 2 on a phone (as before); after that at the level the device ended on (golf_auto_q).
 * How it decides (decide()): frames are gathered over WINDOW_MS (hitches over 250 ms, a tab switch or a load, are left out, unless
 * most frames are that slow: then they are the frame rate). A window counts from 5 frames, so a very slow device steps down too.
 *   slow:   the mean over SLOW_MS (under 45 frames a second): one step down at once
 *   smooth: the mean under SMOOTH_MS and nine frames in ten under 21 ms, three windows in a row: one step up, if that level has not
 *           failed lately; a level that is slow in either of the first two windows weighed after stepping up to it is blocked for 1 minute,
 *           then 2, 4 ... minutes
 * After a change the next 1.5 s are not counted (shaders compile, the trees regrow). With vsync a frame never shows its room, so a step
 * up is a try, taken back when it does not hold.
 * Off (golf_auto_q_on = 0): nothing moves; the level stays where it is. Turning it on again forgets the player's own light & colour and
 * ground detail choices (the levers are its again).
 */
(function (root) {
    'use strict';
    const LEVELS = [
        // cards: the highest level of the painted grass tufts (null: the player's), far: the distance at which the trees
        // on the plate turn into cards, as a share of its normal 150 m
        // maxPx: pixels a frame at most (arcade-render-scale.js): a big screen is drawn below its own resolution, at most down to half of it
        // each way (2560 × 1440 and 1920 × 1080 pixels; a 4K screen at level 5 is drawn at half its width and height)
        { post: 'LOW', detail: true,  pixel: Infinity, maxPx: Infinity, veg: 1,   cards: null,  far: 1,   water: null },
        { post: 'OFF', detail: true,  pixel: Infinity, maxPx: Infinity, veg: 1,   cards: null,  far: 1,   water: null },
        { post: 'OFF', detail: true,  pixel: 1.25,     maxPx: Infinity, veg: 1,   cards: null,  far: 1,   water: 'MED' },
        { post: 'OFF', detail: false, pixel: 1.25,     maxPx: 2560 * 1440, veg: 0.6, cards: 'LOW', far: 0.7, water: 'MED' },
        { post: 'OFF', detail: false, pixel: 1,        maxPx: 1920 * 1080, veg: 0.4, cards: 'LOW', far: 0.5, water: 'MED' }
    ];
    // Ultra: level 1 and the painted world at its fullest (the levers that only Ultra moves: ultra: true, applyUltra)
    const ULTRA = { post: 'LOW', detail: true, pixel: Infinity, maxPx: Infinity, veg: 1, cards: null, far: 1.6, water: null, ultra: true };
    const WINDOW_MS = 3000, SETTLE_MS = 1500, HITCH_MS = 250, MIN_FRAMES = 5;
    const SLOW_MS = 1000 / 45, SMOOTH_MS = 1000 / 57, SMOOTH_P90 = 21, SMOOTH_WINDOWS = 3, BLOCK_MS = 60000;

    // the numbers of a window of frame times (ms), hitches left out; when most frames are that long they are the frame rate, not hitches
    // (a phone at 3 frames a second must still step down)
    function stats(dts) {
        const all = dts.filter(function (v) { return v > 0; });
        const short = all.filter(function (v) { return v < HITCH_MS; });
        const d = (short.length >= all.length * 0.75 ? short : all).sort(function (a, b) { return a - b; });
        if (!d.length) return null;
        let sum = 0; d.forEach(function (v) { sum += v; });
        return { mean: sum / d.length, p90: d[Math.min(d.length - 1, Math.floor(d.length * 0.9))], n: d.length };
    }

    // the decision after a window: { level, smooth, blocked } in, the same out (pure: the unit test drives it)
    //   st.level      the current level (0-based; -1 is Ultra)
    //   st.min        the highest level it may step up to (-1 with Ultra allowed, else 0)
    //   st.smooth     smooth windows in a row
    //   st.blocked    level -> { until, tries }
    //   st.upAt       the last step up: the level it went to and the windows weighed since (to tell a failed try)
    // A window needs MIN_FRAMES frames to count (a few, so that a very slow device still steps down).
    function decide(st, s, now) {
        const out = { level: st.level, min: st.min || 0, smooth: st.smooth, blocked: Object.assign({}, st.blocked), upAt: st.upAt ? Object.assign({}, st.upAt) : null, changed: false };
        if (!s || s.n < MIN_FRAMES) return out;
        if (out.upAt) out.upAt.windows = (out.upAt.windows || 0) + 1;
        if (s.mean > SLOW_MS) {
            out.smooth = 0;
            if (out.level < LEVELS.length - 1) {
                // a step up that did not hold (slow within the first two windows weighed at the new level): that level is blocked for a
                // while, longer each time
                if (out.upAt && out.upAt.windows <= 2 && out.upAt.to === out.level) {
                    const b = out.blocked[out.level] || { tries: 0 };
                    b.tries++; b.until = now + BLOCK_MS * Math.pow(2, b.tries - 1);
                    out.blocked[out.level] = b;
                }
                out.level++; out.changed = true; out.upAt = null;
            }
            return out;
        }
        if (s.mean <= SMOOTH_MS && s.p90 <= SMOOTH_P90) {
            out.smooth++;
            if (out.smooth >= SMOOTH_WINDOWS && out.level > out.min) {
                const b = out.blocked[out.level - 1];
                if (!b || now >= b.until) { out.upAt = { t: now, to: out.level - 1, windows: 0 }; out.level--; out.changed = true; out.smooth = 0; }
            }
        } else out.smooth = 0;
        if (out.upAt && !out.changed && out.upAt.windows >= 2) out.upAt = null;   // it held for two windows
        return out;
    }

    // ---- the levers ---------------------------------------------------------------------------------------------------------------------
    function stored(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }
    function store(key, v) { try { if (v === null) localStorage.removeItem(key); else localStorage.setItem(key, v); } catch (e) { /* storage blocked */ } }
    // a lever the player has set is theirs
    function locked() { return { post: stored('golf_post_q') !== null, detail: stored('golf_ground_detail') !== null, scale: stored('golf_render_scale') !== null }; }

    let st = { level: 0, min: 0, smooth: 0, blocked: {}, upAt: null };
    let mobile = false;
    let on = true, started = false, dts = [], last = 0, windowStart = 0, settleUntil = 0, lastStats = null;
    let lastDrawn = -1;   // the last drawn picture's time weighed (frame-rate cap)

    function lv(level) { return level < 0 ? ULTRA : LEVELS[level]; }
    // Ultra allowed: a computer, and not turned off (golf_ultra = '0', ?ultra=0; ?ultra=1 turns it back on)
    // (the address is read once, at the start: after that the panel's buttons decide)
    let ultraUrlRead = false;
    function ultraAllowed() {
        if (mobile) return false;
        if (!ultraUrlRead) {
            ultraUrlRead = true;
            try {
                const q = root.location ? root.location.search : '';
                if (/[?&]ultra=0\b/.test(q)) store('golf_ultra', '0');
                else if (/[?&]ultra=1\b/.test(q)) store('golf_ultra', null);
            } catch (e) { /* no address */ }
        }
        return stored('golf_ultra') !== '0';
    }
    // the levers only Ultra moves (each a no-op when it is already so)
    let ultraOn = null;
    function applyUltra(v) {
        if (v === ultraOn) return;
        ultraOn = v;
        if (typeof root.setShadowUltra === 'function') root.setShadowUltra(v); else root._shadowUltraPending = v;
        if (root._terrainShells && typeof root._terrainShells.setUltra === 'function') root._terrainShells.setUltra(v); else root._grassUltraPending = v;
        // the ground's picture with full anisotropic filtering (sharp far down the hole)
        if (typeof root.setGroundAniso === 'function') root.setGroundAniso(v); else root._groundAnisoPending = v;
        // smoother edges: FXAA in the grade pass (the edges cut out of pictures: tufts, leaf cards, outlines)
        if (root.PostFX && root.PostFX.setSmooth) root.PostFX.setSmooth(v);
        // the water's true mirror at 1024, unless the player chose the water (golf_water_q)
        if (typeof root.setWaterUltra === 'function') root.setWaterUltra(v); else root._waterUltra = v;
        // the outlines: on in Ultra, unless the player has chosen (golf_ink); not remembered
        if (stored('golf_ink') === null && typeof root.setInk === 'function') root.setInk(v, false);
        else if (stored('golf_ink') === null) root._inkUltraPending = v;
    }

    function apply(level) {
        const L = lv(level), lk = locked();
        if (!lk.post && root.PostFX && root.PostFX.level() !== L.post) root.PostFX.setLevel(L.post, false);
        if (!lk.detail && typeof root.setGroundDetail === 'function') root.setGroundDetail(L.detail, false);
        if (root._autoPixelCap !== L.pixel || root._autoMaxPx !== L.maxPx) {
            root._autoPixelCap = L.pixel;
            root._autoMaxPx = L.maxPx;
            let r = null;
            try { r = renderer; } catch (e) { /* not made yet */ }
            if (r && typeof root.getCapPixelRatio === 'function') {
                const el = r.domElement, w = el.clientWidth || root.innerWidth, h = el.clientHeight || root.innerHeight;
                r.setPixelRatio(root.getCapPixelRatio());
                if (w > 0 && h > 0) r.setSize(w, h, false);
            }
            if (root.RenderScale && root.RenderScale.syncUI) root.RenderScale.syncUI();
        }
        if (root.SurroundVeg && root.SurroundVeg.setAutoScale) root.SurroundVeg.setAutoScale(L.veg);
        if (root.Gardens && root.Gardens.setAutoScale) root.Gardens.setAutoScale(L.veg);
        if (root.SurroundLand) root.SurroundLand.setShare(L.veg);   // the dune grass round a links course
        if (typeof root.setGrassAutoCap === 'function') root.setGrassAutoCap(L.cards);
        root._autoCardFar = L.far;
        // the water's mirror: a cap on the player's choice (arcade-water.js may load after the first apply: then it reads _waterAutoCap)
        if (typeof root.setWaterAutoCap === 'function') root.setWaterAutoCap(L.water); else root._waterAutoCap = L.water;
        // Follow the quality tier even when Ultra does not change. Drop the depth pass's
        // extra fog arithmetic on tiers 4 and 5, keeping the mobile starting tier (2).
        if (root.PaintedDepth && root.PaintedDepth.set) root.PaintedDepth.set(L.detail);
        else root._depthUltraPending = L.detail;
        applyUltra(!!L.ultra);
        store('golf_auto_q', String(level + 1));   // ('0': Ultra)
        syncUI();
    }

    function setLevel(level, now) {
        st.min = ultraAllowed() ? -1 : 0;
        st.level = Math.max(st.min, Math.min(LEVELS.length - 1, level | 0));
        apply(st.level);
        settleUntil = (now || 0) + SETTLE_MS; dts = []; windowStart = 0;
    }

    function playing() {
        const m = typeof root.getAppMode === 'function' ? root.getAppMode() : 'PLAY';
        return (m === 'PLAY' || m === 'TEST') && !(typeof document !== 'undefined' && document.hidden) && root._courseLoading !== true;
    }

    // one frame's time; a window's worth is weighed by decide()
    function feed(dt, now) {
        if (!on || now < settleUntil) return;
        if (!windowStart) windowStart = now;
        dts.push(dt);
        if (now - windowStart < WINDOW_MS) return;
        lastStats = stats(dts);
        dts = []; windowStart = 0;
        const next = decide(st, lastStats, now);
        st = { level: next.level, min: st.min, smooth: next.smooth, blocked: next.blocked, upAt: next.upAt };
        if (next.changed) setLevel(st.level, now); else syncUI();
    }

    // a drawn interval under the frame-rate cap as an uncapped refresh would weigh: on time (the expected k refreshes) it
    // weighs one refresh, and every refresh it is late by is added in full (pure: the unit test drives it)
    function capped(dt, late) { return late > 0 ? Math.max(1, dt - late) : dt; }

    function frame(now) {
        // with the frame-rate cap drawing every k-th refresh, the intervals between the drawn pictures are the ones to weigh
        // (the skipped refreshes are cheap and would hide a slow picture); arcade-fps-cap.js sets _renderAt
        const k = root.FpsCap && root.FpsCap.k ? root.FpsCap.k() : 1;
        let t = now;
        let late = 0;   // under the cap: the drawn interval's lateness over the expected one, weighed from one refresh
        if (k > 1 && typeof root._renderAt === 'number') {
            if (root._renderAt === lastDrawn) { root.requestAnimationFrame(frame); return; }
            t = lastDrawn = root._renderAt;
            late = root.FpsCap.expected ? root.FpsCap.expected() - root.FpsCap.refresh() : 0;
        }
        if (last && playing()) feed(capped(t - last, late), t);
        else if (!playing()) { dts = []; windowStart = 0; }
        last = t;
        root.requestAnimationFrame(frame);
    }

    // the start: the stored level, else 1 on a computer and 2 on a phone; on unless the player turned it off
    function start(isMobile) {
        mobile = !!isMobile;
        on = stored('golf_auto_q_on') !== '0';
        const saved = parseInt(stored('golf_auto_q'), 10);
        setLevel(saved >= 0 && saved <= LEVELS.length ? saved - 1 : (isMobile ? 1 : 0), 0);   // (0: Ultra, where it is allowed)
        if (!started && typeof root.requestAnimationFrame === 'function') { started = true; root.requestAnimationFrame(frame); }
    }

    // on / off (the panel's buttons). Turning it on hands the levers back to it: the player's own light & colour and ground detail
    // choices are forgotten (the option they set goes back to the level's)
    function setOn(v) {
        on = !!v; store('golf_auto_q_on', on ? null : '0');
        st.smooth = 0; st.blocked = {}; dts = []; windowStart = 0;
        if (on) {
            store('golf_post_q', null); store('golf_ground_detail', null); store('golf_render_scale', null);
            if (root.RenderScale && root.RenderScale.apply) root.RenderScale.apply();
            apply(st.level);
        }
        syncUI();
        return on;
    }

    function tr(key, fb) { return (root.t && root.t(key) !== key) ? root.t(key) : fb; }
    function syncUI() {
        if (typeof document === 'undefined') return;
        ['0', '1'].forEach(function (v) {
            const b = document.getElementById('auto-q-' + v), act = (v === '1') === on;
            if (b) { b.classList.toggle('is-active', act); b.setAttribute('aria-pressed', act ? 'true' : 'false'); }
        });
        const ua = st.min < 0;
        ['0', '1'].forEach(function (v) {
            const b = document.getElementById('ultra-q-' + v), act = (v === '1') === ua;
            if (b) { b.classList.toggle('is-active', act); b.setAttribute('aria-pressed', act ? 'true' : 'false'); }
        });
        const urow = document.getElementById('ultra-q-row');
        if (urow) urow.style.display = mobile ? 'none' : '';
        const el = document.getElementById('auto-q-status');
        if (el) {
            const fps = lastStats ? Math.round(1000 / lastStats.mean) : null, lk = locked();
            const mine = (lk.post ? [tr('auto_q_mine_post', 'ljus & färg')] : []).concat(lk.detail ? [tr('auto_q_mine_detail', 'markdetalj')] : [])
                .concat(lk.scale ? [tr('auto_q_mine_scale', 'upplösning')] : []);
            el.textContent = (st.level < 0 ? tr('auto_q_ultra', 'Ultra') : tr('auto_q_level', 'Nivå') + ' ' + (st.level + 1) + '/' + LEVELS.length) + (fps ? ' · ' + fps + ' fps' : '') +
                (on ? '' : ' · ' + tr('auto_q_off', 'låst')) + (mine.length ? ' · ' + tr('auto_q_mine', 'ditt val') + ': ' + mine.join(', ') : '');
        }
        if (root.RenderScale && root.RenderScale.syncUI) root.RenderScale.syncUI();
    }

    // Ultra allowed or not (the panel's buttons): off leaves Ultra at once (to level 1); on lets the next smooth windows step up to it
    function setUltraAllowed(v) {
        store('golf_ultra', v ? null : '0');
        st.blocked = {}; st.smooth = 0;
        setLevel(v ? st.level : Math.max(0, st.level), root.performance ? root.performance.now() : 0);
        syncUI();
        return st.min < 0;
    }

    root.AutoQuality = {
        LEVELS: LEVELS, ULTRA: ULTRA, stats: stats, decide: decide, capped: capped, setUltraAllowed: setUltraAllowed,
        ultra: function () { return st.level < 0; }, ultraAllowed: function () { return st.min < 0; },
        start: start, setOn: setOn, setLevel: function (l) { setLevel(l - 1, root.performance ? root.performance.now() : 0); return st.level + 1; },
        level: function () { return st.level + 1; }, on: function () { return on; }, locked: locked,
        feed: feed, lastStats: function () { return lastStats; }, syncUI: syncUI
    };
    root.setAutoQuality = function (v) { return setOn(v); };
})(typeof window !== 'undefined' ? window : globalThis);
