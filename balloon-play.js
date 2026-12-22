// ================================================================
//  BALLONGJAKT ON THE PRACTICE RANGE (window.BalloonPlay) — the kids' game as it is played, on top of the ready practice range.
//
//  Opened from the hub's Games card: arcade.html?autorun=new_build&mode=range&template=flat&practice=1&play=1&game=balloons. What all the
//  mini games share (the start card, the bar, the words, the result card, waiting for the range, the hand-over of each shot from
//  arcade.html) is in minigame-shell.js; the game's shots are not booked in the range session, the shot bank or the bag (a kid's shots
//  would move the account holder's club averages).
//  Here: the balloons in 3D with their stars and distance on them and their hit zones on the ground, POP! or how close it was the moment
//  the ball comes down, the stars, a tap on a balloon to aim at it, the best round alone, and the measurement log of launch monitor shots (balloon-validate.js reads it). The rules are in balloon-core.js; the range frame is RangeSession.rangeFrame.
// ================================================================
(function (root) {
    'use strict';
    if (typeof document === 'undefined') return;
    const C = root.BalloonCore, S = root.MiniGameShell;
    if (!C || !S) return;
    const TXT = {
        sv: { title: 'Ballongjakt', intro: 'Landa bollen i en ballongs ring. Längre bort ger fler stjärnor. Fem slag var.', level: { near: 'Nära', middle: 'Mellan', far: 'Långt', custom: 'Mina 🛠️' }, build: '🛠️ Bygg egna ballonger', edit: '🛠️ Ändra mina ballonger', toMap: '🛠️ Tillbaka till kartan',
              pop: 'POP! +{s} ⭐', wave: 'Alla tre! Nya ballonger 🎈', close: 'Nära! {d} från {c}', miss: 'Miss', colors: ['den röda', 'den gula', 'den blå'],
              stars: 'stjärnor', pops: 'ballonger', confirmQuit: 'Avsluta Ballongjakt?', next: '🎈 Byt',
              log: '⬇ Mätdata ({n} LM-slag)', clearLog: 'Töm mätdata', confirmClear: 'Tömma mätdatan på den här enheten?' },
        en: { title: 'Balloon Hunt', intro: 'Land the ball in a balloon\'s ring. Farther away gives more stars. Five shots each.', level: { near: 'Near', middle: 'Middle', far: 'Far', custom: 'Mine 🛠️' }, build: '🛠️ Build your own balloons', edit: '🛠️ Change my balloons', toMap: '🛠️ Back to the map',
              pop: 'POP! +{s} ⭐', wave: 'All three! New balloons 🎈', close: 'Close! {d} from {c}', miss: 'Miss', colors: ['the red one', 'the yellow one', 'the blue one'],
              stars: 'stars', pops: 'balloons', confirmQuit: 'Quit Balloon Hunt?', next: '🎈 Next',
              log: '⬇ Measurements ({n} LM shots)', clearLog: 'Clear measurements', confirmClear: 'Clear the measurements on this device?' }
    };
    const YD = S.YD, PCOL = S.PCOL, fill = S.fill, pname = S.pname;
    function L() { return TXT[S.lang()]; }

    let state = null, setup = S.loadSetup('balloons', C.LEVEL_KEYS.concat('custom')), first = 0, best = null, shown = null, tee = null, group = null, meshes = [], fx = [], raf = 0;

    const api = { TXT: TXT };
    api.on = function () { return S.GAME === 'balloons'; };
    api.active = function () { return !!(api.on() && state && !state.done); };
    api.state = function () { return state ? JSON.parse(JSON.stringify(state)) : null; };
    // the token a shot started now carries (arcade.html stores it with the range shot's input), null when no round is being played
    api.token = function () { return api.active() ? C.token(state) : null; };
    api.ready = function () { return S.ready(); };
    function world(t) { return S.world(tee, t.along, t.across); }

    // ---- the measurement log ------------------------------------------------------------------------------------------------------
    // Every launch monitor shot of a round, kept on this device (balloon-validate.js reads the file): the launch values as they came, the aim
    // it was hit at, where the game brought it down, the level and which balloons were up, and the launch monitor's own carry when it sent one.
    // Swing shots are not kept: they are the game's own flight, nothing to measure.
    const LOG_KEY = 'golf_balloon_lm_log', LOG_MAX = 1000;
    function readLog() { try { const a = JSON.parse(localStorage.getItem(LOG_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
    function writeLog(a) { try { localStorage.setItem(LOG_KEY, JSON.stringify(a.slice(-LOG_MAX))); } catch (e) { /* storage full or blocked: this shot is not kept */ } }
    function n(v) { return typeof v === 'number' && isFinite(v) ? v : null; }
    function r3(v) { return n(v) === null ? null : Math.round(v * 1000) / 1000; }
    function logShot(before, res, land, out, input) {
        if (!input || input.source !== 'LM') return;
        const p = before.players[res.player], dir = root.shotAimDir;
        // the aim line of this shot (scene x/z) in the range frame: the frame of the point one metre down it, less the tee's
        const aim = dir ? S.frame(tee, tee.x + dir.x, tee.z + dir.z) : null;
        const ref = input.ref && input.ref.carry && typeof input.ref.carry.value === 'number' ? input.ref.carry : null;
        const row = {
            t: Date.now(), round: before.id, level: p.level, player: res.player, shot: res.shot, popped: p.popped.map(function (x) { return x ? '1' : '0'; }).join(''),
            hit: res.hit === null ? -1 : res.hit, aim_along: aim ? r3(aim.along) : null, aim_across: aim ? r3(aim.across) : null,
            land_along: r3(land.along), land_across: r3(land.across), game_carry_m: r3(out.carry), game_side_m: r3(out.offline),
            ball_speed_mph: n(input.ballSpeed), launch_deg: n(input.launch), spin_rpm: n(input.spin), spin_axis_deg: n(input.spinAxis), hla_deg: n(input.hla),
            club_speed_mph: n(input.clubSpeed), measured: input.raw && Array.isArray(input.raw.measured) ? input.raw.measured.slice() : [],
            estimated: Array.isArray(input.estimated) ? input.estimated.slice() : [], lm_shot_number: input.raw ? n(input.raw.shotNumber) : null,
            device: input.device || '', lm_carry_m: ref ? r3(ref.unit === 'yd' ? ref.value / YD : ref.value) : null,
            physics: root.GolfPhysics && root.GolfPhysics.VERSION ? String(root.GolfPhysics.VERSION) : '',
            // the balloons of an arena of one's own (a ready level is known by its name): along:across of each, near first
            targets: p.level === 'custom' ? p.targets.map(function (x) { return x.along + ':' + x.across; }).join(';') : ''
        };
        const a = readLog(); a.push(row); writeLog(a);
    }
    function downloadLog() {
        const rows = readLog();
        if (!rows.length || !root.BalloonValidate) return;
        const blob = new Blob(['\uFEFF' + root.BalloonValidate.toCSV(rows)], { type: 'text/csv;charset=utf-8' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'ballongjakt-matning-' + new Date().toISOString().slice(0, 10) + '.csv';
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
    }
    api.log = readLog;   // for tests


    // ---- the balloons in 3D ----------------------------------------------------------------------------
    function clearMeshes() {
        meshes.forEach(function (m) { S.discard(m.group); });
        meshes = [];
    }
    function build() {
        const sc = S.sceneRef(), THREE = root.THREE;
        if (!sc || !THREE || !tee) return;
        if (!group) { group = new THREE.Group(); group.name = 'balloon-hunt'; sc.add(group); }
        clearMeshes();
        const pi = C.turn(state);
        const p = state.players[pi === null ? 0 : pi];
        p.targets.forEach(function (t, i) {
            const w = world(t), y = S.groundY(w.x, w.z, tee.y), col = new THREE.Color(t.color);
            const g = new THREE.Group(), zone = new THREE.Group();
            g.position.set(w.x, y, w.z);
            // the hit zone on the ground, following it (the range's greens rise under the far balloons): a soft disc and a bright ring at its
            // edge (what the ball has to come down inside), the ring wider farther away so that it is seen from the tee
            const c = { x: w.x, y: y, z: w.z }, edge = Math.max(0.45, t.along * 0.012);
            const disc = S.drapeRing(c, 0, t.r, 0.06, S.groundMat({ color: col, opacity: 0.28 })), ring = S.drapeRing(c, t.r - edge, t.r, 0.08, S.groundMat({ color: col, opacity: 0.95 }));
            disc.renderOrder = 2; ring.renderOrder = 3;
            zone.position.set(-w.x, -y, -w.z); zone.add(disc); zone.add(ring);   // (they are made in scene coordinates)
            // the balloon: big enough to read from the tee (it grows with the distance), on a string over the middle of its zone
            const size = 0.9 + t.along * 0.035, lift = 2.5 + size * 2.2;
            const ball = new THREE.Mesh(new THREE.SphereGeometry(size, 24, 18), new THREE.MeshStandardMaterial({ color: col, roughness: 0.35, metalness: 0.05, emissive: col, emissiveIntensity: 0.25 }));
            ball.scale.set(1, 1.18, 1); ball.position.y = lift;
            const knot = new THREE.Mesh(new THREE.ConeGeometry(size * 0.18, size * 0.25, 10), ball.material);
            knot.position.y = lift - size * 1.22; knot.rotation.x = Math.PI;
            const str = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0.1, 0), new THREE.Vector3(0, lift - size * 1.3, 0)]), new THREE.LineBasicMaterial({ color: 0xf8fafc }));
            const tag = label(t, size);
            tag.position.y = lift;
            g.add(zone); g.add(ball); g.add(knot); g.add(str); g.add(tag);
            g.visible = !p.popped[i];
            group.add(g);
            meshes.push({ group: g, ball: ball, knot: knot, tag: tag, lift: lift, size: size, phase: i * 1.7, index: i });
        });
        loop();
    }
    // what a balloon is worth and how far away it stands, printed on it
    function label(t, size) {
        const THREE = root.THREE, cv = document.createElement('canvas'), x = cv.getContext('2d');
        cv.width = 256; cv.height = 176;
        x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round'; x.strokeStyle = 'rgba(2,6,23,0.75)'; x.fillStyle = '#ffffff';
        const line = function (s, px, y) { x.font = '900 ' + px + 'px Inter, system-ui, sans-serif'; x.lineWidth = px * 0.22; x.strokeText(s, 128, y); x.fillText(s, 128, y); };
        line('★'.repeat(t.points), 78, 52);
        line(S.dist(Math.hypot(t.along, t.across)), 60, 130);
        const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), transparent: true, depthTest: false, depthWrite: false }));
        s.scale.set(size * 1.7, size * 1.7 * 176 / 256, 1); s.renderOrder = 5;
        return s;
    }
    // a soft bob of the balloons, and the pop and landing effects, only while the game is on the screen
    function loop() {
        if (raf) return;
        const tick = function (now) {
            raf = 0;
            if (!group) return;
            const t = now / 1000;
            meshes.forEach(function (m) { const dy = Math.sin(t * 1.6 + m.phase) * 0.25; m.ball.position.y = m.lift + dy; m.knot.position.y = m.lift - m.size * 1.22 + dy; m.tag.position.y = m.lift + dy; });
            fx = fx.filter(function (f) {
                const k = (now - f.t0) / f.ms;
                if (k >= 1) { S.discard(f.obj); return false; }
                f.step(k);
                return true;
            });
            if (meshes.length || fx.length) raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
    }
    function popEffect(i) {
        const m = meshes[i], THREE = root.THREE;
        if (!m || !THREE || !m.group.visible) return;
        m.group.visible = false;
        const col = m.ball.material.color.clone(), parts = new THREE.Group();
        parts.position.set(m.group.position.x, m.group.position.y + m.lift, m.group.position.z);
        const geo = new THREE.SphereGeometry(m.size * 0.16, 6, 4), mat = new THREE.MeshBasicMaterial({ color: col, transparent: true });
        const dirs = [];
        for (let k = 0; k < 18; k++) {
            const d = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.3, Math.random() - 0.5).normalize().multiplyScalar(m.size * (3 + Math.random() * 3));
            const bit = new THREE.Mesh(geo, mat); parts.add(bit); dirs.push(d);
        }
        group.add(parts);
        fx.push({ obj: parts, t0: performance.now(), ms: 900, step: function (k) {
            parts.children.forEach(function (b, n) { b.position.copy(dirs[n]).multiplyScalar(k); b.position.y -= 4 * k * k; });
            mat.opacity = 1 - k;
        } });
        loop();
    }
    // where the ball came down: a white ring that shrinks and fades (also on a miss, so the kid sees how close it was)
    function landMark(x, z) {
        const THREE = root.THREE;
        if (!group || !THREE) return;
        const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false, side: THREE.DoubleSide });
        const ring = new THREE.Mesh(new THREE.RingGeometry(0.6, 1.0, 40), mat), far = Math.max(1, S.frame(tee, x, z).along / 40);   // bigger farther away: it is seen from the tee as well
        ring.rotation.x = -Math.PI / 2; ring.position.set(x, S.groundY(x, z, tee.y) + 0.1, z); ring.renderOrder = 4;
        group.add(ring);
        fx.push({ obj: ring, t0: performance.now(), ms: 2600, step: function (k) { const s = (2.2 - 1.2 * k) * far; ring.scale.set(s, s, s); mat.opacity = 1 - k * k; } });
        loop();
    }


    // ---- the kid's own balloons (the map editor, balloon-editor.js) --------------------------------------------------------------
    // Kept on this device as { v: 1, targets: [{ along, across } x3], updated }: what the editor last held. A copy that breaks a rule of
    // BalloonCore.normalizeArena is not used (the editor then starts from the ready near balloons).
    const ARENA_KEY = 'golf_balloon_arena_v1';
    // The arena is also held in memory: where the device cannot keep it (storage full or blocked, a private window), what the kid built is
    // still what Play plays and what the map shows again, for as long as the page is open
    let memArena = null;
    function loadArena() {
        if (memArena) return memArena;
        try { return C.normalizeArena(JSON.parse(localStorage.getItem(ARENA_KEY) || 'null')); } catch (e) { return null; }
    }
    function saveArena(a) {
        const n = C.normalizeArena(a);
        if (!n) return;
        memArena = n;
        try { localStorage.setItem(ARENA_KEY, JSON.stringify(Object.assign({ updated: Date.now() }, n))); } catch (e) { /* kept in memory only (above) */ }
    }
    let fromEditor = false;   // the round now was started from the editor's Play: its end (or ✕) goes back to the map
    // The editor over the range, with the balloons the kid left there last (or the ready near ones). Play keeps them and plays them alone at
    // once; afterwards the result card has "Back to the map". Close goes back to the start card.
    function openEditor() {
        if (!root.BalloonEditor) return;
        state = null; clearMeshes(); bar(); S.hideCard();
        root.BalloonEditor.open(loadArena() || C.presetArena('near'), {
            onChange: saveArena,
            onPlay: function (a) { saveArena(a); fromEditor = true; setup.count = 1; setup.levels[0] = 'custom'; start(); },
            onClose: function () { fromEditor = false; setupCard(); }
        });
    }
    api.openEditor = openEditor;   // for tests

    // ---- the cards and the bar --------------------------------------------------------------------------
    function setupCard() {
        const t = L(), own = loadArena();
        // a level picked earlier as 'custom' falls back to near when there is no arena of one's own any more
        setup.levels = setup.levels.map(function (l) { return l === 'custom' && !own ? 'near' : l; });
        const levels = C.LEVEL_KEYS.map(function (k) { const ts = C.targets(k); return { key: k, label: t.level[k], sub: S.span(ts[0].along, ts[2].along) }; });
        if (own) { const ts = C.arenaTargets(own); levels.push({ key: 'custom', label: t.level.custom, sub: S.span(ts[0].along, ts[2].along) }); }
        S.setupCard({ icon: '🎈', title: t.title, intro: t.intro, setup: setup, onStart: function () { first = 0; start(); }, levels: levels,
            extra: [{ act: 'build', label: own ? t.edit : t.build }], onAct: function (act) { if (act === 'build') openEditor(); } });
    }
    function resultCard() {
        const t = L(), st = C.standings(state), logged = readLog().length;
        S.resultCard({
            sub: best ? fill(best.isNew ? S.t().newRecord : S.t().record, { v: '⭐ ' + best.best }) : null,
            title: state.players.length > 1 ? (st.winner !== null ? fill(S.t().wins, { p: pname(st.winner) }) : S.t().draw) : S.t().over,
            rows: st.order.map(function (i) { const p = state.players[i]; return { color: PCOL[i], name: pname(i), sub: t.level[p.level], value: '⭐ ' + p.stars, valueSub: t.stars + ' · 🎈 ' + p.pops + ' ' + t.pops }; }),
            // the measurement log (launch monitor shots), for the grown-up checking the game against the launch monitor's own numbers
            extra: (state.players.some(function (p) { return p.level === 'custom'; }) ? [{ act: 'map', label: t.toMap }] : [])
                .concat(logged ? [{ act: 'log', label: fill(t.log, { n: logged }) }, { act: 'clearlog', label: t.clearLog }] : []),
            onAgain: function () { first = 1 - first; start(); },   // a rematch: the other player begins
            onChange: function () { state = null; fromEditor = false; clearMeshes(); bar(); setupCard(); },
            onAct: function (act) {
                if (act === 'map') openEditor();
                else if (act === 'log') downloadLog();
                else if (act === 'clearlog') { if (!root.confirm || root.confirm(t.confirmClear)) { writeLog([]); resultCard(); } }
            }
        });
    }
    function bar() {
        if (!state || state.done) { S.hideBar(); S.aimButton(null); return; }
        S.aimButton(L().next, aimNext);
        const pi = C.turn(state), p = state.players[pi];
        S.bar({ turn: '🎈 ' + pname(pi), shot: fill(S.t().shot, { i: p.shots.length + 1, n: state.shotsPerPlayer }), color: PCOL[pi], quitText: L().confirmQuit,
                chips: state.players.map(function (q, i) { return { text: '⭐ ' + q.stars, color: PCOL[i], up: i === pi && state.players.length > 1 }; }),
                onQuit: function () { state = null; clearMeshes(); bar(); if (fromEditor) openEditor(); else setupCard(); } });
    }
    // the aim of the player up: their nearest balloon still up (the swing meter's shot plan then picks a club for that distance)
    function aimAtBalloon() {
        if (!api.active()) return;
        const pi = C.turn(state), p = state.players[pi], ts = p.targets;
        const t = ts.filter(function (x, i) { return !p.popped[i]; })[0] || ts[0];
        S.aimAt(tee, t.along, t.across);
    }
    // the button under the aim arrows: the next balloon still up (on a phone they are not all on the screen at once)
    function aimNext() {
        if (!api.active() || !root.aimTarget || (root.isBallFlying && root.isBallFlying())) return;
        const p = state.players[C.turn(state)], at = S.frame(tee, root.aimTarget.x, root.aimTarget.z), up = p.targets.filter(function (x, i) { return !p.popped[i]; });
        const now = up.findIndex(function (x) { return Math.hypot(x.along - at.along, x.across - at.across) < 0.5; }), t = up[(now + 1) % up.length];
        S.aimAt(tee, t.along, t.across);
    }
    // a tap on a balloon (or inside its ring) aims at it: a balloon stands above the ground, so the tap itself points far behind it
    api.pick = function (rc) {
        if (!api.active() || !tee) return false;
        const up = meshes.filter(function (m) { return m.group.visible; }), ts = state.players[C.turn(state)].targets;
        const on = rc.intersectObjects(up.map(function (m) { return m.ball; }))[0];
        let m = on ? up.filter(function (q) { return q.ball === on.object; })[0] : null;
        if (!m) {
            const ground = Math.abs(rc.ray.direction.y) > 1e-4 ? (tee.y - rc.ray.origin.y) / rc.ray.direction.y : -1;
            if (ground > 0) {
                const p = rc.ray.at(ground, new root.THREE.Vector3()), at = S.frame(tee, p.x, p.z);
                m = up.filter(function (q) { return Math.hypot(ts[q.index].along - at.along, ts[q.index].across - at.across) <= ts[q.index].r; })[0] || null;
            }
        }
        if (!m) return false;
        S.aimAt(tee, ts[m.index].along, ts[m.index].across);
        return true;
    };

    // ---- the round --------------------------------------------------------------------------------------
    function start() {
        tee = S.tee();
        if (!tee) return;
        const own = loadArena();
        state = C.newRound(setup.levels.slice(0, setup.count).map(function (l) { return l === 'custom' && own ? { level: 'custom', arena: own } : { level: l === 'custom' ? 'near' : l }; }), S.newId('bh'), first);
        best = null; shown = null;
        S.saveSetup('balloons', setup);
        S.hideCard();
        build();
        bar();
        if (typeof root.placeRangeBall === 'function') try { root.placeRangeBall(true); } catch (e) { /* not ready */ }
        aimAtBalloon();
        if (state.players.length > 1) S.word(fill(S.t().upNext, { p: pname(C.turn(state)) }), PCOL[C.turn(state)], 1400);
    }
    // A finished shot (handed on by minigame-shell.js when the ball has stopped on the range): tok the token it was started with, out the
    // flight's result (landX/landZ: where it first came down, scene coordinates), input the shot's launch values. Exactly one result per shot:
    // a shot with no token, another turn's token or no landing gives none, and the turn stays. Returns the result, or null.
    api.landed = function (tok, out, input) {
        const land = landing(tok, out), before = state, r = land ? C.applyShot(state, tok, land) : null;
        if (!r) return null;
        const res = r.result;
        if (shown !== tok) show(res, out);   // not shown at the touch-down (a flight that ended where it came down)
        state = r.state;
        logShot(before, res, land, out, input);
        // The arena, the aim and the bar follow the turn at once: a shot can come in right away (a launch monitor shot that arrived during
        // the flight is played as soon as the ball is back on the tee), and it carries the next turn's token, so it must fly at and be
        // judged against the same balloons. The pop and the landing ring are effects of their own and play on; only the words wait.
        if (!state.done) {
            if (res.newWave || state.players.length > 1) build();
            aimAtBalloon();
        } else if (state.players.length === 1 && state.players[0].level !== 'custom') {
            best = S.record('balloons:' + state.players[0].level, state.players[0].stars);   // (an arena of one's own changes: no record)
        }
        bar();
        const roundId = state.id, shotNo = state.taken;
        setTimeout(function () {
            if (!state || state.id !== roundId || state.taken !== shotNo) return;   // another shot since: its own words
            if (state.done) { resultCard(); if (state.players.some(function (p) { return p.stars > 0; })) S.cheer(); return; }
            if (res.newWave) S.word(L().wave, '#facc15', 1500);
            else if (state.players.length > 1) S.word(fill(S.t().upNext, { p: pname(res.next) }), PCOL[res.next], 1400);
        }, res.hit !== null ? 1300 : 900);
        return res;
    };
    // where the shot of the turn now came down, in the range frame; null when it does not count (no token, another turn's, no landing)
    function landing(tok, out) {
        if (!api.active() || !tok || tok !== C.token(state) || !out || typeof out.landX !== 'number' || typeof out.landZ !== 'number' || !isFinite(out.landX) || !isFinite(out.landZ)) return null;
        return S.frame(tee, out.landX, out.landZ);
    }
    // The ball has just come down: what the shot did is shown there and then, with the camera at the landing. The turn itself waits for
    // landed(), which judges the same point by the same rule.
    api.touched = function (tok, out) {
        const land = landing(tok, out), r = land ? C.applyShot(state, tok, land) : null;
        if (!r || shown === tok) return;
        shown = tok;
        show(r.result, out);
    };
    // the pop or how close it was, and the ring where the ball came down (state: as before the shot)
    function show(res, out) {
        const t = L();
        landMark(out.landX, out.landZ);
        if (res.hit !== null) {
            popEffect(res.hit);
            S.word(fill(t.pop, { s: res.stars }), '#ffffff');
            if (root.AudioEngine && root.AudioEngine.playPop) try { root.AudioEngine.playPop(); } catch (e) { /* no sound */ }
        } else if (res.nearest !== null && res.miss <= 6) {
            S.word(fill(t.close, { d: S.dist(Math.max(1, res.miss)), c: t.colors[res.nearest] }), '#e2e8f0');
        } else {
            S.word(t.miss, '#e2e8f0', 1200);
        }
    }
    // the menu's unit or language changed: the balloons' distances and the bar
    api.refresh = function () { if (api.active()) { build(); bar(); } };
    api.start = function (players) {   // for tests: [{ level }, ...]
        if (!S.ready()) return false;
        setup.count = Math.max(1, Math.min(C.MAX_PLAYERS, (players || []).length || 1));
        (players || []).forEach(function (p, i) { if (p && C.LEVELS[p.level]) setup.levels[i] = p.level; });
        first = 0;
        start();
        return true;
    };
    api.balloonsAt = function () { return meshes.map(function (m) { return { x: m.group.position.x, z: m.group.position.z, visible: m.group.visible }; }); };

    root.BalloonPlay = api;
    // Opened from Build (arcade_hub.html, &build=1): straight to the map editor; closing it shows the start card as usual
    const BUILD = (function () { try { return new URLSearchParams(root.location.search).get('build') === '1'; } catch (e) { return false; } })();
    S.register('balloons', { icon: '🎈', start: function () { if (BUILD && root.BalloonEditor) openEditor(); else setupCard(); }, token: api.token, landed: api.landed, touched: api.touched, pick: api.pick, refresh: api.refresh });
})(typeof window !== 'undefined' ? window : globalThis);
