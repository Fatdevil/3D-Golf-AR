/**
 * What the builder's panels change: one undo step per gesture, and the course's own light, fog and wind (window.BuilderHistory, window.CourseEnv).
 *
 * The tools that work in the 3D view save their undo step themselves (saveUndoState). The sliders and buttons in the panels wrote straight
 * into the hole, the marked object or the sky, so Undo jumped past them to whatever was built before. They are followed here, in one place:
 * the state before the gesture is kept, and it becomes an undo step the first time the gesture has really changed something.
 *   - dragging a slider from end to end is one step, and so is a run of presses on the arrow keys;
 *   - a tab, a view or a value set to what it already was leaves no step;
 *   - a button that saves its own step (Build, Delete ...) is left alone.
 * The step is saved like every other one, and saving a step saves the course (scheduleCourseSave, arcade-save.js).
 */
(function (root) {
    const doc = root.document;
    const PAUSE = 1200;   // ms without a change that end a run of key presses on the same control

    // ---------------------------------------------------------------- what counts as a change
    // The hole's own settings, without what is worked out from them: the ground kept under it, the picture under it, its heights.
    const DERIVED = { origHeights: 1, waterUnder: 1, origCanvasPixels: 1, bbox: 1, lastBuiltPoints: 1, baseElevation: 1, y: 1 };
    function plain(key, v) {
        if (key && (key[0] === '_' || DERIVED[key])) return undefined;
        if (v && typeof v === 'object' && (v.isObject3D || ArrayBuffer.isView(v))) return undefined;
        return v;
    }
    function holeState() {
        const i = root.currentHoleIndex, h = root.courseHoles && root.courseHoles[i];
        if (!h) return null;
        return { scope: 'hole' + i, value: JSON.stringify([h.par, h.tees, h.flag, h.pins, h.aimPoint, h.greenData, h.fairways, h.bunkers, h.teeBoxes, h.teeManualColors, h.rangeLinesEnabled], plain) };
    }
    function propState() {
        const i = root.selectedPropIndex, t = (i === null || i === undefined || !root.placedTrees) ? null : root.placedTrees[i];
        if (!t) return null;
        return { scope: 'prop' + i, value: [t.type, t.scale, t.yOffset || 0, t.rot || 0, t.tiltX || 0, t.rollZ || 0, t.brightness].join('|') };
    }
    function envState() { return { scope: 'env', value: JSON.stringify(CourseEnv.read()) }; }

    function houseState() { return root.BuilderHouses ? root.BuilderHouses.state() : null; }

    function lineState() { return root.BuilderLines ? root.BuilderLines.state() : null; }

    const PANELS = [
        { sel: '#smart-green-action-panel, #hole-picker-group, #topbar-hole-nav .hole-par-btn, #topbar-hole-par', state: holeState },
        { sel: '#prop-editor-panel', state: propState },
        { sel: '#house-edit', state: houseState },
        { sel: '#line-panel', state: lineState },
        { sel: '#env-sun-group, #env-weather-group', state: envState }
    ];

    // ---------------------------------------------------------------- the gesture
    let gesture = null, press = 0, held = false, timer = null;
    const now = function () { return root.performance.now(); };
    const top = function () { return root.undoTop ? root.undoTop() : null; };

    function begin(key, state) {
        if (timer) finish();   // another control's change that has not been looked at yet
        const g = gesture;
        if (g && g.key === key && g.press === press && g.top === top() && (held || now() - g.time < PAUSE)) { g.time = now(); return; }
        const before = state();
        gesture = before ? { key: key, state: state, before: before, press: press, top: top(), time: now(), saved: false, kept: root.captureEditorState() } : null;
    }
    // after the control's own handlers: did it change anything?
    function finish() {
        clearTimeout(timer); timer = null;
        const g = gesture;
        if (!g) return;
        const s = g.state();
        // the control saved a step of its own, or what it changed is no longer there (another hole, another object)
        if (g.top !== top() || !s || s.scope !== g.before.scope) { gesture = null; return; }
        if (s.value === (g.last || g.before.value)) return;
        g.last = s.value;
        if (g.before.scope === 'env') CourseEnv.changed();
        if (!g.saved) {
            root.saveUndoState(false, g.kept);
            g.kept = null; g.saved = true; g.top = top();
        } else if (root.scheduleCourseSave) root.scheduleCourseSave();   // the step is there already: the rest of the drag is saved with it
    }
    function follow(key, state) {
        begin(key, state);
        clearTimeout(timer);
        timer = setTimeout(finish, 0);
    }

    function building() { return typeof appMode !== 'undefined' && appMode === 'BUILD' && !root._courseLoading && typeof root.saveUndoState === 'function' && typeof root.captureEditorState === 'function'; }
    function panelOf(el) { return el && el.closest ? PANELS.find(function (p) { return el.closest(p.sel); }) : null; }

    function onEvent(e) {
        const field = /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName || '');
        if (e.type === 'click' ? field : !field) return;   // a field tells by input and change, a button by its click
        const el = field ? e.target : (e.target.closest && e.target.closest('button, [onclick], [role="button"]'));
        const p = panelOf(el);
        if (!p || !building()) return;
        if (e.type === 'click') { if (timer) finish(); gesture = null; }   // every press of a button is a change of its own
        follow(el, p.state);
    }
    if (doc) {
        ['input', 'change', 'click'].forEach(function (t) { doc.addEventListener(t, onEvent, true); });
        root.addEventListener('pointerdown', function () { held = true; press++; }, true);
        ['pointerup', 'pointercancel', 'blur'].forEach(function (t) {
            root.addEventListener(t, function (e) {
                // (only the window's own blur: a button that loses the focus to the slider now being dragged says blur here too)
                if (t === 'blur' && e.target !== root) return;
                held = false; if (gesture) gesture.time = now();
            }, true);
        });
        root.addEventListener('pointermove', function (e) { if (held && !e.buttons) held = false; }, true);   // let go outside the window
    }

    root.BuilderHistory = {
        /** Is a button or finger down? The course is not saved in the middle of a stroke or a drag. */
        busy: function () { return held; },
        /** A change made by code that belongs to a panel (the command palette): one undo step, if it changes anything. */
        edit: function (what, fn) {
            const state = { env: envState, hole: holeState, prop: propState }[what];
            if (!state || !building()) return fn();
            if (timer) finish();
            gesture = null;
            begin(what, state);
            try { return fn(); } finally { finish(); gesture = null; }
        },
        /** A change that is still waiting to be looked at gets its step now (before Undo and Redo), and a line or house in the middle of a drag goes back. */
        flush: function () {
            if (root.BuilderLines) root.BuilderLines.cancel();
            if (root.BuilderHouses) root.BuilderHouses.cancel();
            if (timer) finish();
            gesture = null;
        }
    };

    // The topbar's button, Ctrl+Z, the command palette and the voice: a drawing just put aside comes back first (builder-drafts.js), else one step
    root.undoLastAction = function () {
        root.BuilderHistory.flush();
        if (root.ToolDrafts && root.ToolDrafts.undoPutAside()) return;
        if (typeof root.performUndo === 'function') root.performUndo();
    };

    // ---------------------------------------------------------------- the course's light, fog and wind
    // What was set in the panels Ljus and Väder & vind. It is kept with the course (theme_data.env), so the builder looks the same when it is
    // opened again. A round has its own time of day and wind (the start dialog); the fog as built is the one it plays in when it says so.
    let own = null;   // null: the course has none of its own (the panels' start values)
    const field = function (id) { return doc.getElementById(id); };
    function put(id, v) { const el = field(id); if (el) el.value = v; }
    const num = function (v, lo, hi, d) { v = parseFloat(v); return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d; };
    function clean(e) {
        if (!e || typeof e !== 'object') return null;
        return { timeOfDay: num(e.timeOfDay, 5, 21, 12), fog: num(e.fog, 0.1, 4, 1), windMph: num(e.windMph, 0, 30, 0), windDir: num(e.windDir, 0, 359, 0) };
    }
    let fog = 1;   // the fog set in the panel; a weather's haze comes on top of it (arcade-particle-engine.js)
    function putFog(v) { fog = v; put('set-fog-env', v); const l = field('fog-val'); if (l) l.textContent = v.toFixed(1); }
    function show(e) {
        if (root.updateSunPreview) root.updateSunPreview(e.timeOfDay);
        if (root.updateWindPreview) root.updateWindPreview(e.windMph);
        if (root.updateWindDirPreview) root.updateWindDirPreview(e.windDir);
    }
    const CourseEnv = root.CourseEnv = {
        // As they are in the world, not as the sliders stand: a slider has its new value before anything has been done with it.
        read: function () {
            const n = function (v, d) { return Number.isFinite(v) ? v : d; };
            return { timeOfDay: n(root.currentTimeOfDay, 12), fog: fog, windMph: n(root.currentWindMph, 0), windDir: n(root.currentWindDir, 0), weather: root.ParticleEngine ? root.ParticleEngine.getWeather() : 'CLEAR' };
        },
        setFog: function (v) { putFog(num(v, 0.1, 4, 1)); if (root.updateFogDensity) root.updateFogDensity(fog); },
        changed: function () { own = clean(CourseEnv.read()); },
        /** For the save: undefined while nothing has been set, so an older course stays as it is. */
        toSave: function () { return own || undefined; },
        /** A course being opened: its fog before its weather is set (which counts from it), the light and the wind in the builder only. */
        load: function (theme) {
            own = clean(theme && theme.env);
            if (own) { putFog(own.fog); CourseEnv.showInBuilder(); }
        },
        showInBuilder: function () { if (own && typeof appMode !== 'undefined' && appMode === 'BUILD') show(own); },
        /** For the undo steps */
        keep: function () { return { own: own, now: CourseEnv.read() }; },
        restore: function (kept) {
            if (!kept) return;
            own = kept.own;
            if (JSON.stringify(kept.now) === JSON.stringify(CourseEnv.read())) return;
            show(kept.now);
            putFog(kept.now.fog);
            if (root.ParticleEngine) root.ParticleEngine.setWeather(kept.now.weather);   // the weather's haze counts from the fog above
        }
    };
})(window);
