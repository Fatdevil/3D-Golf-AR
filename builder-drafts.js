/**
 * Drawings that are not built yet (window.ToolDrafts): an outline to paint or fill, a fence's line, a mountain's outline, the hole builder's points.
 *
 * The tools share two lists of points (smartGreenPoints and splinePoints), so a drawing has to leave the list when another tool takes over.
 * It used to be thrown away there. Now every tool keeps its own: it is put aside when the tool is left and comes back when the tool is opened
 * again. The hole builder keeps one per hole and step, so points never turn up on another hole or in another step.
 */
(function (root) {
    const kept = new Map();
    let opened = 0;   // how many times a tool, a step or a hole has been opened (justPutAside)
    const HB = 'SMART_BUILDER';
    const sv = function () { return !(root.getGolfLanguage && root.getGolfLanguage() === 'en'); };
    const step = function (type) { return type === 'AIM' ? 'TEE' : (type || 'GREEN'); };   // the tee and its aim point are one step
    const NAMES = { SMART_BUILDER: ['Hålbyggaren', 'the Hole Builder'], PAINT: ['Måla', 'Paint'], PROPS: ['Objekt', 'Objects'], SPLINE: ['Staket och vägar', 'Fences and roads'], MTN: ['Berg', 'Mountain'] };

    // which of the lists a tool draws in now (null: it is not drawing points)
    function listOf(tool) {
        if (tool === HB || (tool === 'PAINT' && root._paintToolMode === 'POLYGON') || (tool === 'PROPS' && root._propsToolMode === 'POLYGON')) return 'smart';
        return (tool === 'SPLINE' || tool === 'MTN') ? 'spline' : null;
    }
    const pointsOf = function (list) { return (list === 'smart' ? root.smartGreenPoints : root.splinePoints) || []; };
    const keyOf = function (tool, hole, type) { return tool === HB ? HB + '|' + hole + '|' + step(type) : tool; };
    const undoTop = function () { return root.undoTop ? root.undoTop() : null; };

    function clear(list) {
        if (list === 'smart') { if (root.clearSmartGreen) root.clearSmartGreen(); }
        else if (root.clearSpline) { root._mtnClosed = false; root.clearSpline(); }
    }
    function put(list, d) {
        const pts = d.points.map(function (p) { return new root.THREE.Vector3(p.x, p.y, p.z); });
        if (list === 'smart') {
            root.smartGreenPoints = pts;
            root._smartShapeClosed = d.closed;
            if (root.updateSmartGreenPreview) root.updateSmartGreenPreview();
        } else {
            root.splinePoints.length = 0;
            pts.forEach(function (p) { root.splinePoints.push(p); });
            root._mtnClosed = d.closed;
            if (root.refreshSplinePreview) root.refreshSplinePreview();
        }
    }
    function syncStudio(type) {
        const S = { GREEN: root.GreenStudio, FAIRWAY: root.FairwayStudio, BUNKER: root.BunkerStudio, TEE: root.TeeStudio }[step(type)];
        if (S && S.sync) S.sync();
    }
    // The hole builder's step as it was when the points were drawn: a new shape, not one that is built already
    function readyForDrawing(hole, type) {
        const h = root.courseHoles && root.courseHoles[hole], s = step(type);
        if (!h) return false;
        if (s === 'GREEN') return !h.greenData;   // a green built since (from the course map): the drawing has nowhere to go
        const active = { FAIRWAY: 'activeFairwayIndex', BUNKER: 'activeBunkerIndex', TEE: 'activeTeeBoxIndex' }[s];
        if (active) h[active] = null;
        return true;
    }

    const api = root.ToolDrafts = {
        /**
         * A tool is being left: its drawing, if there is one, is kept and taken off the ground.
         * at: { hole, type } the hole builder's hole and step it was drawn in (else the ones open now)
         */
        putAside: function (tool, at) {
            const list = listOf(tool), pts = list ? pointsOf(list) : [];
            if (!pts.length) return false;
            const hole = at && at.hole !== undefined ? at.hole : root.currentHoleIndex, type = (at && at.type) || root._smartBuilderType || 'GREEN';
            const key = keyOf(tool, hole, type);
            kept.delete(key);   // the newest is last
            kept.set(key, {
                tool: tool, hole: hole, type: type, timestamp: Date.now(), undoTop: undoTop(), opened: opened,
                points: pts.map(function (p) { return { x: p.x, y: p.y, z: p.z }; }),
                closed: !!(list === 'smart' ? root._smartShapeClosed : root._mtnClosed)
            });
            clear(list);
            if (root.updateUndoRedoUI) root.updateUndoRedoUI();
            const n = NAMES[tool];
            if (root.showBuildToast) root.showBuildToast(sv() ? '📌 Din ritning ligger kvar i ' + n[0] : '📌 Your drawing is kept in ' + n[1], '#94a3b8');
            return true;
        },
        /** A tool (or a step or hole in the hole builder) has been opened: its drawing comes back, if nothing is drawn there now. */
        bringBack: function (tool) {
            opened++;
            const list = listOf(tool);
            if (!list || pointsOf(list).length) return false;
            const type = root._smartBuilderType || 'GREEN', key = keyOf(tool, root.currentHoleIndex, type), d = kept.get(key);
            if (!d) return false;
            if (tool === HB && !readyForDrawing(d.hole, type)) return false;
            kept.delete(key);
            put(list, d);
            if (tool === HB) syncStudio(type);
            if (root.updateUndoRedoUI) root.updateUndoRedoUI();
            return true;
        },
        // Undo right after a drawing in the hole builder was put aside: the drawing that comes back. Only straight after it: once something has
        // been built, or another tool, step or hole has been opened since, Undo is about what was built.
        justPutAside: function () {
            if (typeof currentTool === 'undefined' || currentTool !== HB || pointsOf('smart').length) return null;
            const d = Array.from(kept.values()).pop();
            return d && d.tool === HB && d.hole === root.currentHoleIndex && d.undoTop === undoTop() && opened - d.opened <= 1 && Date.now() - d.timestamp < 60000 ? d : null;
        },
        undoPutAside: function () {
            const d = api.justPutAside();
            if (!d) return false;
            if (root.setSmartBuilderType && step(d.type) !== step(root._smartBuilderType)) root.setSmartBuilderType(d.type);   // its step brings it back
            else api.bringBack(HB);
            if (!pointsOf('smart').length) return false;
            if (root.showBuildToast) root.showBuildToast(sv() ? '↩️ Återställde ritning!' : '↩️ Restored drawing!', '#4ade80');
            return true;
        },
        /** The course is being cleared (tool: only that tool's drawings) */
        forget: function (tool) { Array.from(kept.keys()).forEach(function (k) { if (!tool || kept.get(k).tool === tool) kept.delete(k); }); },
        count: function () { return kept.size; }
    };

    // the name the hole builder's kept drawing had before it was one per hole and step
    Object.defineProperty(root, '_discardedSplineDraft', {
        configurable: true, enumerable: true,
        get: function () { return Array.from(kept.values()).filter(function (d) { return d.tool === HB; }).pop() || null; },
        set: function (v) { if (!v) api.forget(HB); }
    });
})(window);
