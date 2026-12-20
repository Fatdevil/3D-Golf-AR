// Where a ball may be dropped when it is taken out of play (an unplayable ball, a water hazard, out of bounds under Local Rule E-5): the
// checks of the drop, shared by the game and the tests (no browser needed to test it). Distances in metres; x/z are the scene's ground
// coordinates.
(function (root) {
    'use strict';

    const DROP_RADIUS = 2.5;      // two club lengths
    const LINE_TOLERANCE = 1.5;   // how far off the line a "back on the line" drop may be (one club length and a little)
    const LINE_MAX = 60;          // how far back on the line (and how far back an E-5 drop may go)
    const PATH_STEP = 0.25;       // how finely the ground between the ball and the drop is looked at
    const NEARER_TOLERANCE = 0.05; // "not nearer the hole": only the rounding of where the player put the aim point
    const FAIRWAY_SEARCH_MAX = 150; // E-5: how far from the ball the fairway reference point is looked for
    const FAIRWAY_TYPES = ['FAIRWAY', 'FOREGREEN'];   // the fairway of E-5: grass cut to fairway height or less (not the putting green)

    function dist(a, b) { return Math.hypot(a.x - b.x, a.z - b.z); }

    // The direction away from the hole, from the ball (unit vector), or null when the ball lies on the hole.
    function backLine(ref, flag) {
        if (!flag) return null;
        const vx = ref.x - flag.x, vz = ref.z - flag.z, len = Math.hypot(vx, vz);
        return len < 0.01 ? null : { x: vx / len, z: vz / len };
    }

    // Is the ground the whole way from a to b the given surface? (the same bunker: a painted map has no bunker names)
    function pathAllOf(a, b, type, surfaceAt) {
        const dx = b.x - a.x, dz = b.z - a.z, steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / PATH_STEP));
        for (let i = 1; i < steps; i++) {
            if (surfaceAt(a.x + dx * i / steps, a.z + dz * i / steps) !== type) return false;
        }
        return true;
    }

    // Local Rule E-5: the fairway reference point is the point of the fairway nearest the ball reference point, not nearer the hole than it.
    // Looked for ring by ring around the ball (1 m apart), the nearest point wins; null when there is no fairway within reach.
    function fairwayReference(ballRef, flag, surfaceAt) {
        if (!flag || !surfaceAt) return null;
        const minR = dist(ballRef, flag) - NEARER_TOLERANCE;
        if (FAIRWAY_TYPES.indexOf(surfaceAt(ballRef.x, ballRef.z)) >= 0) return { x: ballRef.x, z: ballRef.z };
        for (let r = 1; r <= FAIRWAY_SEARCH_MAX; r += 1) {
            const n = Math.max(8, Math.ceil(2 * Math.PI * r));
            let best = null, bestFlag = -1;
            for (let i = 0; i < n; i++) {
                const a = i / n * Math.PI * 2, x = ballRef.x + Math.cos(a) * r, z = ballRef.z + Math.sin(a) * r;
                const d = Math.hypot(x - flag.x, z - flag.z);
                if (d < minR) continue;
                if (FAIRWAY_TYPES.indexOf(surfaceAt(x, z)) < 0) continue;
                // the nearest ring wins; on it, the point nearest the hole (the edge of the area that is allowed)
                if (!best || d < bestFlag) { best = { x: x, z: z }; bestFlag = d; }
            }
            if (best) return best;
        }
        return null;
    }

    // the distance from p to the ray from o in the direction of t (beyond o), and how far along it p is
    function rayDistance(p, o, t) {
        const vx = t.x - o.x, vz = t.z - o.z, len = Math.hypot(vx, vz);
        if (len < 0.01) return { off: Math.hypot(p.x - o.x, p.z - o.z), along: 0 };
        const ux = vx / len, uz = vz / len, rx = p.x - o.x, rz = p.z - o.z;
        const along = rx * ux + rz * uz;
        return { off: along < 0 ? Math.hypot(rx, rz) : Math.abs(rx * uz - rz * ux), along: along };
    }

    // E-5 relief area: between the line from the hole through the ball reference point and the line from the hole through the fairway
    // reference point, and two club lengths outside each line; not nearer the hole than the ball reference point.
    function inE5Area(drop, ballRef, fairwayRef, flag) {
        const rBall = dist(ballRef, flag), rDrop = dist(drop, flag);
        if (rDrop < rBall - NEARER_TOLERANCE) return 'closer';
        if (rDrop > rBall + LINE_MAX) return 'far';
        const fw = fairwayRef || ballRef;
        if (rayDistance(drop, flag, ballRef).off <= DROP_RADIUS || rayDistance(drop, flag, fw).off <= DROP_RADIUS) return null;
        // inside the wedge between the two lines (the smaller angle between them)
        const ang = function (p) { return Math.atan2(p.z - flag.z, p.x - flag.x); };
        const norm = function (a) { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
        const a0 = ang(ballRef), span = norm(ang(fw) - a0), at = norm(ang(drop) - a0);
        if (span >= 0 ? (at >= 0 && at <= span) : (at <= 0 && at >= span)) return null;
        return 'outside';
    }

    // o: { ref, flag, drop, surface, mode, mustBeIn, mustBeOutOf, surfaceAt, fairwayRef }
    //   mode 'lateral' (default): inside two club lengths of ref, not nearer the hole
    //   mode 'line': behind ref on the line from the hole through it (back-on-the-line relief: water, an unplayable ball, +2 out of a bunker)
    //   mode 'e5': Local Rule E-5 (out of bounds): between the lines from the hole through ref (where the ball went out) and through
    //              fairwayRef, not nearer the hole than ref, in the general area (not on the putting green, not in a bunker)
    //   mustBeIn: a surface the drop has to be on, and the whole way from the ball to it (SAND: in the same bunker)
    //   mustBeOutOf: a surface the drop may not be on where it is the area the ball lies in (SAND: out of the ball's bunker; with surfaceAt
    //                another bunker further back is allowed, the ground between the two not being sand)
    //   surfaceAt(x, z): the surface type at a point
    // Returns null when the drop is fine, else the reason.
    function checkDrop(o) {
        const ref = o.ref, flag = o.flag, drop = o.drop;
        if (o.mode === 'line') {
            const dir = backLine(ref, flag);
            if (!dir) return 'No line to the hole from here.';
            const rx = drop.x - ref.x, rz = drop.z - ref.z;
            const along = rx * dir.x + rz * dir.z, off = Math.abs(rx * dir.z - rz * dir.x);
            if (along < 0.5) return 'Must be behind the ball, on the line from the hole through the ball.';
            if (along > LINE_MAX) return 'Too far back! Max ' + LINE_MAX + ' m on the line.';
            if (off > LINE_TOLERANCE) return 'Must be on the line from the hole through the ball.';
        } else if (o.mode === 'e5') {
            if (!flag) return 'No hole to measure from.';
            const why = inE5Area(drop, ref, o.fairwayRef, flag);
            if (why === 'closer') return 'Cannot drop closer to the hole than where the ball went out!';
            if (why === 'far') return 'Too far back! Max ' + LINE_MAX + ' m.';
            if (why) return 'Must be between the two blue lines (or within two club lengths of them).';
        } else {
            if (dist(drop, ref) > DROP_RADIUS + 0.05) return 'Too far away! Max 2 club lengths (inside the blue circle).';
            if (flag && dist(drop, flag) < dist(ref, flag) - NEARER_TOLERANCE) return 'Cannot drop closer to the hole!';
        }
        const type = o.surface || null;
        if (type === 'WATER' || type === 'OB') return 'Cannot drop in ' + type + '!';
        // E-5: the relief area is in the general area (Model Local Rule E-5): not on the putting green, not in a bunker
        if (o.mode === 'e5' && type === 'GREEN') return 'Cannot drop on the putting green.';
        if (o.mode === 'e5' && type === 'SAND') return 'Cannot drop in a bunker.';
        if (o.mustBeIn && type !== o.mustBeIn) return 'Must stay in the bunker. (Or take two penalty strokes and drop outside it.)';
        if (o.mustBeIn && o.surfaceAt && !pathAllOf(ref, drop, o.mustBeIn, o.surfaceAt)) return 'Must stay in the same bunker as the ball.';
        if (o.mustBeOutOf && type === o.mustBeOutOf) {
            // another bunker is allowed: between the ball's bunker and the drop the ground is not that surface somewhere
            if (!o.surfaceAt || pathAllOf(ref, drop, o.mustBeOutOf, o.surfaceAt)) return 'Must be outside the bunker.';
        }
        return null;
    }

    const api = { DROP_RADIUS: DROP_RADIUS, LINE_TOLERANCE: LINE_TOLERANCE, LINE_MAX: LINE_MAX, NEARER_TOLERANCE: NEARER_TOLERANCE,
        backLine: backLine, checkDrop: checkDrop, fairwayReference: fairwayReference, inE5Area: inE5Area };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.ReliefRules = api;
})(typeof window !== 'undefined' ? window : this);
