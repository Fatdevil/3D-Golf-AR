    // ================================================================
    //  RULES: penalty relief (water, out of bounds, an unplayable ball), Rehit (stroke and distance) and Mulligan.
    //  The checks of where a ball may be dropped are in arcade-relief.js (window.ReliefRules).
    //
    //  Water (Rule 17, every penalty area played as red): +1 and replay from the previous spot, a drop within two club lengths of where
    //  the ball last crossed the edge, or a drop back on the line from the hole through that point.
    //  Out of bounds (Rule 18.2): +1 and replay from the previous spot; outside a tournament also Local Rule E-5 (+2, a drop between the
    //  lines from the hole through where the ball went out and through the nearest fairway). The ball is out where it comes to rest (physics.js).
    //  Unplayable (Rule 19): +1 and stroke and distance, back on the line, or two club lengths; in a bunker the two drops stay in the
    //  bunker, and for +2 the ball is dropped back on the line outside it.
    // ================================================================

    // one scope of its own: a top-level function of a classic script is a property of window, so window.cancelPendingDrop = ... used to
    // replace the function it called (endless recursion), and helper names here could clash with the page's own
    (function () {

    const BALL_REST = 0.0213;   // the ball's centre over the ground when it lies on it (its radius)

    function scorePopup(text, color, ms) {
        let pop = document.getElementById('score-popup');
        if (!pop) return;
        pop.classList.toggle('long', text.length > 24);   // what to do, not a word to cheer at: small, and above the place the ball is dropped at
        pop.innerText = text; pop.style.color = color; pop.style.opacity = '1';
        pop.style.transform = 'translate(-50%, -60%) scale(1.0)';
        if (ms) setTimeout(() => { pop.style.opacity = '0'; }, ms);
    }
    function surfaceAt(x, z) {
        let s = (typeof localGetTerrainAt === 'function') ? localGetTerrainAt(x, -z) : null;
        return s ? s.type : null;
    }
    function groundAt(x, z, fallback) {
        let s = (typeof localGetTerrainAt === 'function') ? localGetTerrainAt(x, -z) : null;
        return s ? s.z : fallback;
    }
    function currentFlag() {
        let hole = (typeof courseHoles !== 'undefined') ? courseHoles[playingHoleIndex] : null;
        return hole ? hole.flag : null;
    }
    function activePlayer() { return window.players ? window.players[window.activePlayerIndex] : null; }
    function penaltyPlayer() { return window._penaltyPlayer || activePlayer(); }
    function updateStrokesHud(p) {
        let el = document.getElementById('hud-play-strokes');
        if (el && p) el.innerText = p.strokes + p.penaltyStrokes;
        if (typeof window.updatePlayerBanner === 'function') window.updatePlayerBanner();
    }
    // the player is up again from where his ball now lies (p.lie): ball, sink in the grass, putting mode, camera and aim as at any turn
    function resumeTurn(idx) {
        if (typeof window.switchTurnTo === 'function') { window.switchTurnTo(idx); return; }
        window.activePlayerIndex = idx;
        let p = window.players[idx];
        window.ballMesh.position.set(p.lie.x, p.lie.y, p.lie.z);
        window.ballLocked = false;
        window.isPuttingMode = false;
        if (window.resetAimTarget) window.resetAimTarget();
    }

    // Where the ball last crossed into the given surface (WATER, OB): walk the shot's path back from where it ended until the ground under
    // it is something else. path points are in physics order (x, forward y, height); the point is returned in scene coordinates.
    window.lastPointOutside = function (path, type) {
        if (!path || !path.length) return null;
        for (let i = path.length - 1; i >= 0; i--) {
            let fp = path[i];
            let s = (typeof localGetTerrainAt === 'function') ? localGetTerrainAt(fp.x, fp.y) : null;
            if (s && s.type !== type && s.type !== 'WATER' && s.type !== 'OB') return { x: fp.x, y: s.z + BALL_REST, z: -fp.y };
        }
        return null;
    };

    // ---------------- the relief chooser (the penalty dialog, its buttons made here) ----------------
    // cfg: { title, color, subtitle, info, options: [{ id, label, bg, fg, pick }] }
    function showReliefChoice(cfg) {
        let modal = document.getElementById('penalty-decision-modal');
        if (!modal) return;
        let title = document.getElementById('penalty-title');
        title.innerHTML = cfg.title;
        title.style.color = cfg.color || '#fff';
        document.getElementById('penalty-subtitle').textContent = cfg.subtitle || '';
        document.getElementById('penalty-info').textContent = cfg.info || '';
        let box = document.getElementById('penalty-buttons');
        box.innerHTML = '';
        cfg.options.forEach(function (o) {
            let b = document.createElement('button');
            b.id = o.id;
            b.type = 'button';
            b.innerText = o.label;
            b.style.cssText = 'flex:1 1 140px; min-width:140px; padding:14px; background:' + (o.bg || '#3b82f6') + '; color:' + (o.fg || '#fff') +
                '; border:none; border-radius:10px; font-weight:800; font-size:14px; cursor:pointer;';
            b.onclick = function () { hideReliefChoice(); o.pick(); };
            box.appendChild(b);
        });
        modal.style.display = 'flex';
    }
    function hideReliefChoice() {
        let modal = document.getElementById('penalty-decision-modal');
        if (modal) modal.style.display = 'none';
    }
    window.hideReliefChoice = hideReliefChoice;

    // ---------------- a drop being placed ----------------
    // window._pendingDrop = { player, penalty, onCancel }: the circle (or lines) and the confirm / cancel buttons are up.
    // Cancelling it takes them away and gives back the drop's own penalty strokes to its player, unless that player's counts are restored
    // anyway (keepFor: the player a mulligan puts back to before the shot); without keepFor the drop's onCancel runs (back to the choice).
    function removeDropUi() {
        if (window._dropZoneCircle) { scene.remove(window._dropZoneCircle); window._dropZoneCircle = null; }
        ['btn-confirm-drop', 'btn-cancel-drop'].forEach(function (id) { let b = document.getElementById(id); if (b) b.remove(); });
        window.camFollowMode = 'AUTO';
        let btnCam = document.getElementById('btn-cam-mode');
        if (btnCam) { btnCam.innerText = '🎥 AUTO'; btnCam.style.background = '#4f46e5'; }
    }
    function cancelPendingDrop(keepFor) {
        let d = window._pendingDrop;
        if (!d) return;
        window._pendingDrop = null;
        if (d.player && d.penalty && d.player !== keepFor) {
            d.player.penaltyStrokes = Math.max(0, d.player.penaltyStrokes - d.penalty);
            if (d.player === activePlayer()) updateStrokesHud(d.player);
        }
        removeDropUi();
        let pop = document.getElementById('score-popup');
        if (pop) pop.style.opacity = '0';
        if (keepFor === undefined && typeof d.onCancel === 'function') d.onCancel();
    }
    window.cancelPendingDrop = function () { cancelPendingDrop(); };

    // Relief by dropping: the player places the ball in the relief area and confirms. ref is the reference point (where the ball lies, where
    // it crossed into the water or out of bounds); onDone is the end of the drop (evaluateNextTurn).
    // opts: { mode: 'lateral' (default) | 'line' | 'e5', mustBeIn, mustBeOutOf, fairwayRef (e5) } as in arcade-relief.js,
    //   penalty: the strokes this drop itself added (given back if the drop is called off), onCancel: what a cancel goes back to
    const DROP_RADIUS = window.ReliefRules.DROP_RADIUS;   // two club lengths, in metres
    window.startLateralDrop = function(ref, label, doneText, opts) {
        opts = opts || {};
        let p = opts.player || activePlayer();
        window._pendingDrop = { player: p, penalty: opts.penalty || 0, onCancel: opts.onCancel || null };
        let flag = currentFlag();
        let btnCam = document.getElementById('btn-cam-mode');

        // camera to the reference point, free camera so the player can move the aim point
        let h = groundAt(ref.x, ref.z, 0.2) + BALL_REST;
        window.ballMesh.position.set(ref.x, h, ref.z);
        window.ballLocked = true;   // no shot until the drop is confirmed (evaluateNextTurn > switchTurnTo unlocks)
        window.camFollowMode = 'FREE';
        if (btnCam) { btnCam.innerText = '🎥 DROP MODE'; btnCam.style.background = '#3b82f6'; }
        let camBack = opts.mode === 'e5' ? 30 : 12;
        camera.position.set(ref.x, h + camBack * 0.7, ref.z + camBack);
        controls.target.set(ref.x, h, ref.z);
        controls.enabled = true;
        controls.update();

        // the relief area: a circle, the line behind the reference point, or (E-5) the two lines from the hole and the arc between them
        if (window._dropZoneCircle) { scene.remove(window._dropZoneCircle); }
        let pts = [];
        const at = function (x, z) { pts.push(x, groundAt(x, z, 0.15) + 0.15, z); };
        const RR = window.ReliefRules;
        const lineDir = opts.mode === 'line' ? RR.backLine(ref, flag) : null;
        if (opts.mode === 'e5' && flag) {
            const fw = opts.fairwayRef || ref;
            const r0 = Math.hypot(ref.x - flag.x, ref.z - flag.z);
            const a0 = Math.atan2(ref.z - flag.z, ref.x - flag.x);
            let span = Math.atan2(fw.z - flag.z, fw.x - flag.x) - a0;
            while (span > Math.PI) span -= 2 * Math.PI; while (span < -Math.PI) span += 2 * Math.PI;
            for (let d = RR.LINE_MAX; d >= 0; d -= 2) at(flag.x + Math.cos(a0) * (r0 + d), flag.z + Math.sin(a0) * (r0 + d));
            const steps = Math.max(2, Math.ceil(Math.abs(span) * r0 / 2));
            for (let i = 1; i <= steps; i++) { const a = a0 + span * i / steps; at(flag.x + Math.cos(a) * r0, flag.z + Math.sin(a) * r0); }
            for (let d = 2; d <= RR.LINE_MAX; d += 2) at(flag.x + Math.cos(a0 + span) * (r0 + d), flag.z + Math.sin(a0 + span) * (r0 + d));
        } else if (lineDir) {
            for (let d = 0; d <= RR.LINE_MAX; d += 2) at(ref.x + lineDir.x * d, ref.z + lineDir.z * d);
        } else {
            for (let a = 0; a <= 64; a++) {
                let angle = (a / 64) * Math.PI * 2;
                at(ref.x + Math.cos(angle) * DROP_RADIUS, ref.z + Math.sin(angle) * DROP_RADIUS);
            }
        }
        let circGeo = new THREE.BufferGeometry();
        circGeo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
        window._dropZoneCircle = new THREE.Line(circGeo, new THREE.LineBasicMaterial({ color: 0x3b82f6, linewidth: 2 }));
        window._dropZoneCircle.name = 'dropZoneCircle';
        scene.add(window._dropZoneCircle);

        // confirm and cancel buttons
        let tools = document.getElementById('play-tools');
        ['btn-confirm-drop', 'btn-cancel-drop'].forEach(function (id) { let b = document.getElementById(id); if (b) b.remove(); });
        let confirmBtn = document.createElement('button');
        confirmBtn.id = 'btn-confirm-drop';
        confirmBtn.innerText = '✅ CONFIRM DROP';
        confirmBtn.style.cssText = 'background:#10b981; color:#fff; padding:10px 20px; font-weight:900; border:none; border-radius:8px; cursor:pointer; font-size:13px;';
        let cancelBtn = document.createElement('button');
        cancelBtn.id = 'btn-cancel-drop';
        cancelBtn.innerText = '✖ CANCEL';
        cancelBtn.style.cssText = 'background:#475569; color:#fff; padding:10px 16px; font-weight:900; border:none; border-radius:8px; cursor:pointer; font-size:13px;';
        cancelBtn.onclick = function () { cancelPendingDrop(); };
        confirmBtn.onclick = function () {
            let dropX = controls.target.x;
            let dropZ = controls.target.z;
            let why = RR.checkDrop({ ref: ref, flag: flag, drop: { x: dropX, z: dropZ }, surface: surfaceAt(dropX, dropZ),
                                     mode: opts.mode, mustBeIn: opts.mustBeIn, mustBeOutOf: opts.mustBeOutOf, fairwayRef: opts.fairwayRef,
                                     surfaceAt: surfaceAt });
            if (why) {
                scorePopup('❌ ' + why, '#ef4444', 2500);
                return;
            }
            let dh = groundAt(dropX, dropZ, 0.2) + BALL_REST;
            window.ballMesh.position.set(dropX, dh, dropZ);
            if (window.ballMesh.velocity) window.ballMesh.velocity.set(0, 0, 0);
            if (window.ballMesh.angularVelocity) window.ballMesh.angularVelocity.set(0, 0, 0);
            window.ballPos.x = dropX; window.ballPos.y = dh; window.ballPos.z = dropZ;
            p.lie = {x: dropX, y: dh, z: dropZ};
            // p.prevPos stays where the last stroke was played from: a mulligan replays that stroke, stroke and distance goes back there
            p.penaltyResolved = true;   // relief taken: no Rehit on top of it
            window._pendingDrop = null;
            if (window.resetAimTarget) window.resetAimTarget();
            removeDropUi();
            camera.position.set(dropX, dh + 4, dropZ + 10);
            controls.target.copy(window.ballMesh.position);
            controls.update();
            scorePopup(doneText, '#3b82f6', 0);
            window.nextTurnTimeout = setTimeout(() => { document.getElementById('score-popup').style.opacity = '0'; evaluateNextTurn(); }, 1500);
        };
        if (tools) { tools.insertBefore(cancelBtn, tools.firstChild); tools.insertBefore(confirmBtn, tools.firstChild); }
        let prompt = opts.mode === 'e5' ? '📍 Place the drop between the blue lines, not closer to the hole'
            : opts.mode === 'line' ? '📍 Place the drop on the blue line behind the ' + (opts.mustBeOutOf ? 'ball, outside the bunker' : opts.mustBeIn ? 'ball, in the bunker' : 'reference point')
            : (opts.mustBeIn ? '📍 Place the drop inside the blue circle, in the bunker, not closer to the hole' : '📍 Place the drop inside the blue circle, not closer to the hole');
        scorePopup(prompt, '#3b82f6', 0);
    };

    // ---------------- stroke and distance ----------------
    // Back to where the player's last stroke was played from, +1 (Rehit; the unplayable ball's first option). p.prevPos is that spot.
    function strokeAndDistance(idx, text) {
        let p = window.players[idx];
        if (window.nextTurnTimeout) clearTimeout(window.nextTurnTimeout);
        if (p.holedOut) {
            // the hole was finished for the shot (a gimme, auto-putt or concede added strokes that were never played): back to the
            // count before the shot, plus the shot itself, and the penalty below
            if (p.prevStrokes !== undefined) p.strokes = p.prevStrokes + 1;
            if (p.prevPenalty !== undefined) p.penaltyStrokes = p.prevPenalty;
            p.holedOut = false;
            if (p.scores) p.scores[playingHoleIndex] = null;
            if (p.scoreVsPar) p.scoreVsPar[playingHoleIndex] = null;
        }
        p.penaltyStrokes++;
        p.lie = { x: p.prevPos.x, y: p.prevPos.y, z: p.prevPos.z };
        p.prevPos = null;
        p.penaltyResolved = true;
        if (window.lastShotPlayerIndex === idx) window.lastShotPlayerIndex = undefined;
        window.activePlayerIndex = idx;
        window.ballMesh.position.set(p.lie.x, p.lie.y, p.lie.z);
        updateStrokesHud(p);

        // the penalty may take the hole to the Auto Concede limit: then it is picked up, as after any other penalty
        let concede = window.matchSettings ? window.matchSettings.autoConcede : 99;
        let holeNow = typeof courseHoles !== 'undefined' ? courseHoles[playingHoleIndex] : null;
        if (concede !== 99 && holeNow && p.strokes + p.penaltyStrokes >= (holeNow.par || 4) + concede && typeof window.evaluateNextTurn === 'function') {
            window.evaluateNextTurn();
            return;
        }
        resumeTurn(idx);
        scorePopup(text || '↩️ REHIT (+1 Penalty)', '#f59e0b', 2500);
    }

    // Rehit: for the player who is up (his own last stroke), or for the player who just hit when the hole was finished for that shot
    // (a gimme or auto-putt he does not want: the turn has moved on then)
    function rehitIndex() {
        if (!window.players) return -1;
        let up = window.activePlayerIndex, pu = window.players[up];
        if (pu && pu.prevPos && !pu.penaltyResolved && !pu.holedOut) return up;
        let last = window.lastShotPlayerIndex, pl = last !== undefined ? window.players[last] : null;
        if (pl && pl.prevPos && !pl.penaltyResolved && pl.holedOut) return last;
        return -1;
    }
    window.takeRehit = function() {
        if (typeof appMode === 'undefined' || (appMode !== 'PLAY' && appMode !== 'TEST')) return;
        if (playState !== 'ROUND_IDLE') return;
        if (window._pendingDrop) return;   // a drop is being placed: that relief first (cancel it, or a mulligan calls it off)
        let idx = rehitIndex();
        if (idx < 0) return;   // after out of bounds or a water decision the relief is already taken
        strokeAndDistance(idx);
    };

    // ---------------- mulligan ----------------
    // The last shot again, free (casual rounds): whoever hit it plays it again from where it was played, the counts as before it.
    window.takeMulligan = function() {
        if (typeof appMode === 'undefined' || (appMode !== 'PLAY' && appMode !== 'TEST')) return;
        if (appMode === 'PLAY' && (!window.matchSettings || !window.matchSettings.mulligans)) return;
        if (playState !== 'ROUND_IDLE') return;

        let lastIdx = window.lastShotPlayerIndex !== undefined ? window.lastShotPlayerIndex : window.activePlayerIndex;
        let p = window.players[lastIdx];
        if (!p || !p.prevPos) return;

        if (window.nextTurnTimeout) clearTimeout(window.nextTurnTimeout);
        hideReliefChoice();   // a water or out-of-bounds decision for the shot is off: the shot is replayed
        cancelPendingDrop(p);   // a drop being placed is called off too

        p.holedOut = false;
        if (p.scores) p.scores[playingHoleIndex] = null;
        if (p.scoreVsPar) p.scoreVsPar[playingHoleIndex] = null;
        p.strokes = (p.prevStrokes !== undefined) ? p.prevStrokes : p.strokes;
        p.penaltyStrokes = (p.prevPenalty !== undefined) ? p.prevPenalty : p.penaltyStrokes;
        p.lie = { x: p.prevPos.x, y: p.prevPos.y, z: p.prevPos.z };
        p.prevPos = null;
        p.penaltyResolved = false;
        window.lastShotPlayerIndex = undefined;

        resumeTurn(lastIdx);
        updateStrokesHud(p);
        scorePopup('MULLIGAN!', '#ef4444', 2000);
        let mBtn = document.getElementById('btn-mulligan');
        if (mBtn) mBtn.style.display = 'none';
    };

    // ---------------- unplayable ball ----------------
    // The player who is up declares his ball unplayable (Rule 19): a choice, the penalty only once an option is picked (Cancel costs nothing).
    function canDeclareUnplayable(p) {
        // not before the player has teed off (no ball in play), not for one who has finished the hole, not while a drop is being placed,
        // and only once the player is up: while the turn is being settled the ball is locked (a pending turn change would move the turn on
        // with the choice still open, and the drop would go to the next player)
        return !!p && !!p.lie && !p.holedOut && p.strokes > 0 && !window._pendingDrop && !window.ballLocked;
    }
    window.takePenaltyDrop = function() {
        if (typeof appMode === 'undefined' || (appMode !== 'PLAY' && appMode !== 'TEST')) return;
        if (playState !== 'ROUND_IDLE') return;
        let idx = window.activePlayerIndex, p = window.players[idx];
        if (!canDeclareUnplayable(p)) return;
        let ref = { x: p.lie.x, z: p.lie.z };
        let inBunker = surfaceAt(ref.x, ref.z) === 'SAND';
        let back = function () { resumeTurn(idx); };   // a cancelled drop: the ball where it lay, the player up again
        let drop = function (penalty, label, opts) {
            return function () {
                if (window.nextTurnTimeout) clearTimeout(window.nextTurnTimeout);
                p.penaltyStrokes += penalty;
                updateStrokesHud(p);
                window.startLateralDrop(ref, 'PENALTY DROP', '📍 Unplayable (+' + penalty + ') — ' + label, Object.assign({ penalty: penalty, player: p, onCancel: back }, opts));
            };
        };
        let options = [];
        if (p.prevPos) options.push({ id: 'relief-opt-stroke', label: '🔄 REPLAY (+1)', bg: '#f59e0b', fg: '#0f172a',
            pick: function () { strokeAndDistance(idx, '🔄 Unplayable — replay from the previous spot (+1)'); } });
        if (inBunker) {
            options.push({ id: 'relief-opt-lateral', label: '📍 2 CLUBS, IN BUNKER (+1)', pick: drop(1, 'in the bunker', { mustBeIn: 'SAND' }) });
            options.push({ id: 'relief-opt-line', label: '📏 BACK ON LINE, IN BUNKER (+1)', pick: drop(1, 'back on the line', { mode: 'line', mustBeIn: 'SAND' }) });
            options.push({ id: 'relief-opt-out', label: '⛳ BACK ON LINE, OUT OF BUNKER (+2)', bg: '#7c3aed', pick: drop(2, 'out of the bunker', { mode: 'line', mustBeOutOf: 'SAND' }) });
        } else {
            options.push({ id: 'relief-opt-lateral', label: '📍 2 CLUB LENGTHS (+1)', pick: drop(1, 'play on', {}) });
            options.push({ id: 'relief-opt-line', label: '📏 BACK ON LINE (+1)', pick: drop(1, 'back on the line', { mode: 'line' }) });
        }
        options.push({ id: 'relief-opt-cancel', label: '✖ CANCEL', bg: '#475569', pick: function () {} });
        showReliefChoice({
            title: '🚫 UNPLAYABLE BALL', color: '#fbbf24',
            subtitle: inBunker ? 'In a bunker: the drops stay in the bunker (+1), or out of it back on the line (+2)' : '+1 penalty stroke',
            info: 'Replay: from where the last stroke was played | 2 club lengths: not closer to the hole | Back on line: behind the ball, on the line from the hole',
            options: options
        });
    };

    // ---------------- water and out of bounds (the shot's landing in arcade.html calls this, the +1 already counted) ----------------
    window.showPenaltyDecision = function(type) {
        let p = penaltyPlayer();
        let rehit = { id: 'penalty-btn-rehit', label: '🔄 REHIT', bg: '#f59e0b', fg: '#0f172a', pick: function () { window.penaltyDecisionRehit(); } };
        if (type === 'WATER') {
            showReliefChoice({
                title: '💦 WATER HAZARD', color: '#38bdf8', subtitle: '+1 Penalty Stroke',
                info: 'Rehit: from the previous spot | Lateral: within 2 club lengths of where the ball crossed into the water, not closer to the hole | Back on line: behind that point, on the line from the hole',
                options: [rehit,
                    { id: 'penalty-btn-drop', label: '📍 LATERAL DROP', pick: function () { window.penaltyDecisionDrop(); } },
                    { id: 'penalty-btn-line', label: '📏 BACK ON LINE', bg: '#0ea5e9', pick: function () { window.penaltyDecisionLine(); } }]
            });
        } else if (type === 'OB') {
            let e5 = !(window.matchSettings && window.matchSettings.tournamentMode) && !!window._penaltyEntryPoint && !!currentFlag();
            let options = [rehit];
            if (e5) options.push({ id: 'penalty-btn-e5', label: '⛳ DROP AHEAD (+2)', bg: '#7c3aed', pick: function () { window.penaltyDecisionE5(); } });
            showReliefChoice({
                title: '🔴 OUT OF BOUNDS', color: '#ef4444', subtitle: 'Stroke & Distance (+1)',
                info: e5 ? 'Rehit: from the previous spot (+1) | Drop ahead (Local Rule E-5): between where the ball went out and the fairway, not closer to the hole (+2 in all)'
                         : 'Ball returns to the previous spot with +1 penalty stroke',
                options: options
            });
        }
        if (p) updateStrokesHud(p);
    };

    window.penaltyDecisionRehit = function() {
        hideReliefChoice();
        let p = penaltyPlayer();
        if (!p) return;
        let prevLie = window._penaltyPrevLie || p.prevPos || p.teePosition || p.lie;
        p.penaltyResolved = true;   // stroke and distance taken: no Rehit button on top of it
        window.ballMesh.position.set(prevLie.x, prevLie.y, prevLie.z);
        window.ballPos.x = prevLie.x;
        window.ballPos.y = prevLie.y;
        window.ballPos.z = prevLie.z;
        scorePopup('🔄 REHIT from previous (+1)', '#f59e0b', 0);
        window.nextTurnTimeout = setTimeout(() => { document.getElementById('score-popup').style.opacity = '0'; evaluateNextTurn(); }, 2000);
    };

    function penaltyDrop(opts, label, done) {
        hideReliefChoice();
        let entry = window._penaltyEntryPoint;
        if (!entry) { window.penaltyDecisionRehit(); return; }   // nowhere to drop from: stroke and distance
        let type = window._penaltyType || 'WATER';
        let p = penaltyPlayer();
        window.startLateralDrop({ x: entry.x, z: entry.z }, label, done,
            Object.assign({ player: p, onCancel: function () { window.showPenaltyDecision(type); } }, opts));
    }
    window.penaltyDecisionDrop = function() { penaltyDrop({}, 'LATERAL DROP', '📍 Lateral Drop — Play On'); };
    window.penaltyDecisionLine = function() { penaltyDrop({ mode: 'line' }, 'BACK ON LINE', '📏 Back on the line — Play On'); };
    // Local Rule E-5: one more penalty stroke (two in all), a drop between where the ball went out and the nearest fairway
    window.penaltyDecisionE5 = function() {
        let entry = window._penaltyEntryPoint, flag = currentFlag();
        let p = penaltyPlayer();
        if (!entry || !flag || !p) { window.penaltyDecisionRehit(); return; }
        let fw = window.ReliefRules.fairwayReference({ x: entry.x, z: entry.z }, flag, surfaceAt);
        p.penaltyStrokes += 1;
        updateStrokesHud(p);
        penaltyDrop({ mode: 'e5', fairwayRef: fw, penalty: 1 }, 'E-5 DROP', '⛳ Drop ahead (+2) — Play On');
    };

    // ---------------- the action buttons (Mulligan, Rehit, Unplayable) ----------------
    setInterval(() => {
        let mBtn = document.getElementById('btn-mulligan');
        let rBtn = document.getElementById('btn-rehit');
        let dBtn = document.getElementById('btn-drop');
        let actionsContainer = document.getElementById('actions-menu-container');
        let actionsPopup = document.getElementById('actions-popup');
        if (!mBtn) return;
        let showM = false, showR = false, showD = false;
        if (typeof appMode !== 'undefined' && appMode === 'PLAY' && typeof playState !== 'undefined' && playState === 'ROUND_IDLE' && window.players) {
            let multi = window.players.length > 1;
            let dropping = !!window._pendingDrop;
            let lastIdx = window.lastShotPlayerIndex !== undefined ? window.lastShotPlayerIndex : window.activePlayerIndex;
            let last = window.players[lastIdx];
            let up = window.players[window.activePlayerIndex];
            // a name on the button when it is not the player who is up
            let who = function (i) { return multi && i !== window.activePlayerIndex && window.players[i] ? ' — ' + window.players[i].name : ''; };
            if (last && last.prevPos && window.matchSettings && window.matchSettings.mulligans) {
                showM = true;
                mBtn.innerText = '↺ MULLIGAN' + who(lastIdx);
            }
            let rIdx = dropping ? -1 : rehitIndex();
            if (rBtn && rIdx >= 0) { showR = true; rBtn.innerText = '↩️ REHIT (+1)' + who(rIdx); }
            showD = !!dBtn && canDeclareUnplayable(up);
        }
        mBtn.style.display = showM ? 'block' : 'none';
        if (rBtn) rBtn.style.display = showR ? 'block' : 'none';
        if (dBtn) dBtn.style.display = showD ? 'block' : 'none';
        let any = showM || showR || showD;
        if (actionsContainer) actionsContainer.style.display = any ? 'block' : 'none';
        if (!any && actionsPopup) actionsPopup.classList.remove('open');
    }, 500);

    })();
