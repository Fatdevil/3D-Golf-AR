/**
 * Håll kvar för att ta bort (window.StudioLongPress): the touch way to do what a right-click does in the shape studios.
 *
 * Touch and pen have no right-click. Holding a golf ball still for MS takes it away, in every studio that has golf balls
 * (Green, Tee, Bunker, Fairway; built shapes and the balls of a shape still being drawn). A finger that moves the ball more
 * than a little is a drag, not a press. One press is pending at a time: a second press replaces the first.
 *
 *   StudioLongPress.start(e, { still: () => bool, fire: () => void })   on the pointerdown that grabbed a ball (mouse is ignored)
 *   StudioLongPress.release(e)   on pointerup, before the studios end their drags: a press held long enough fires here
 *   StudioLongPress.cancel()     a touch cut short (pointercancel, the window losing focus) never takes a ball away
 *
 * A busy page can run the timer and the lift in either order, so the press is measured by the two events' own times: one held
 * long enough still counts. The timer waits for the next frame, by when a lift already made has been handled.
 */
(function (root) {
    'use strict';

    const api = {
        MS: 600,
        _timer: null,
        _due: null,
        get pending() { return !!api._due; },

        start: function (e, opts) {
            api.cancel();
            if (!e || e.pointerType === 'mouse' || e.pointerType === undefined || !opts || typeof opts.fire !== 'function') return false;
            const t0 = e.timeStamp;   // when the finger came down, not when this ran
            const fire = function () {
                api.cancel();
                if (typeof opts.still === 'function' && !opts.still()) return;
                opts.fire();
            };
            const due = function (up) { return (up && up.timeStamp - t0 >= api.MS) ? fire : null; };
            api._due = due;
            api._timer = setTimeout(function () {
                api._timer = null;
                root.requestAnimationFrame(function () { if (api._due === due) fire(); });
            }, api.MS);
            return true;
        },

        release: function (e) {
            const fire = api._due ? api._due(e) : null;
            api.cancel();
            if (fire) { fire(); return true; }
            return false;
        },

        cancel: function () {
            if (api._timer) { clearTimeout(api._timer); api._timer = null; }
            api._due = null;
        },

        // A ball of a shape still being drawn (smartGreenPoints), grabbed by a studio's draggingDrawNodeIndex: a long press takes
        // that one ball away, as a right-click on it does. `after` refreshes the studio's panel.
        drawBall: function (e, studio, ptIdx, after) {
            const pts = root.smartGreenPoints;
            if (!pts || !pts[ptIdx]) return false;
            const sx = pts[ptIdx].x, sz = pts[ptIdx].z;
            return api.start(e, {
                still: function () {
                    const p = root.smartGreenPoints && root.smartGreenPoints[ptIdx];
                    return studio.draggingDrawNodeIndex === ptIdx && !!p && Math.hypot(p.x - sx, p.z - sz) <= 0.6;
                },
                fire: function () {
                    const list = root.smartGreenPoints;
                    const ball = root.smartGreenSpheres && root.smartGreenSpheres[ptIdx];
                    if (ball) { if (studio.materials && studio.materials.ball) ball.material = studio.materials.ball; ball.scale.set(1, 1, 1); }
                    studio.draggingDrawNodeIndex = -1;
                    if (root.controls) root.controls.enabled = true;
                    document.body.style.cursor = 'default';
                    list.splice(ptIdx, 1);
                    if (list.length < 3) root._smartShapeClosed = false;
                    if (typeof studio.clearDrawHover === 'function') studio.clearDrawHover();
                    if (typeof root.updateSmartGreenPreview === 'function') root.updateSmartGreenPreview();
                    if (typeof after === 'function') after();
                    const sv = !(root.getGolfLanguage && root.getGolfLanguage() === 'en');
                    if (typeof root.showBuildToast === 'function') root.showBuildToast(sv ? '🗑️ Boll #' + (ptIdx + 1) + ' borttagen' : '🗑️ Ball #' + (ptIdx + 1) + ' removed', '#f87171');
                }
            });
        },

        // A golf ball of a built shape, grabbed by a studio's draggingHandleIndex: the drag is let go where it began (the points
        // are put back), then `remove(idx)` takes the ball away the way the studio's right-click does. `points()` gives the shape's
        // live points; `rebuild()` redraws the balls when nothing was taken away (fewer than the shape needs).
        handle: function (e, studio, idx, points, remove, rebuild) {
            const pts0 = points();
            if (!pts0 || !pts0[idx]) return false;
            const start = pts0.map(function (p) { return { x: p.x, y: p.y, z: p.z }; });
            return api.start(e, {
                still: function () {
                    const now = points(), p = now && now[idx];
                    return now === pts0 && studio.draggingHandleIndex === idx && !!p && Math.hypot(p.x - start[idx].x, p.z - start[idx].z) <= 0.6;
                },
                fire: function () {
                    const pts = points();
                    pts.forEach(function (p, i) { if (start[i]) { p.x = start[i].x; p.y = start[i].y; p.z = start[i].z; } });
                    const mesh = studio.handleMeshes && studio.handleMeshes[idx];
                    if (mesh) { if (studio.materials && studio.materials.ball) mesh.material = studio.materials.ball; mesh.scale.set(1, 1, 1); }
                    studio.draggingHandleIndex = -1;
                    studio._dragUndoSaved = false;
                    studio._pendingRebuild = false;
                    studio.dragStartPoints = null;
                    if (root.controls) root.controls.enabled = true;
                    document.body.style.cursor = 'default';
                    if (!remove(idx) && typeof rebuild === 'function') rebuild();
                }
            });
        }
    };

    root.StudioLongPress = api;
})(typeof window !== 'undefined' ? window : this);
