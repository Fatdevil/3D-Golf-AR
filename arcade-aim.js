// Aim maths for game mode (no THREE, no DOM): the shot goes along ball -> aimTarget (see executeArcadeShot), bearing 0 = -Z, positive = towards +X (right).
(function (root) {
    const RAD = Math.PI / 180;

    const AimMath = {
        // compass-style bearing from a to b on the ground plane, degrees
        bearingDeg: function (a, b) { return Math.atan2(b.x - a.x, -(b.z - a.z)) / RAD; },

        // how far the aim is turned from the flag line, signed degrees (+ right, - left), in (-180, 180]
        offsetFromFlagDeg: function (ball, aim, flag) {
            let d = AimMath.bearingDeg(ball, aim) - AimMath.bearingDeg(ball, flag);
            while (d > 180) d -= 360;
            while (d <= -180) d += 360;
            return d;
        },

        // the aim point turned by deg around the ball (+ right), same ground distance; y is left to the caller (it must be re-read from the terrain)
        rotateAim: function (ball, aim, deg) {
            const dx = aim.x - ball.x, dz = aim.z - ball.z;
            const dist = Math.hypot(dx, dz);
            const b = Math.atan2(dx, -dz) + deg * RAD;
            return { x: ball.x + Math.sin(b) * dist, z: ball.z - Math.cos(b) * dist };
        },

        // a hand-set aim survives the shot only while it is still a place to play towards: far enough from the ball and on the hole's side of it
        keepManualAim: function (ball, aim, flag, minDist) {
            minDist = minDist === undefined ? 10 : minDist;
            const ax = aim.x - ball.x, az = aim.z - ball.z;
            if (Math.hypot(ax, az) < minDist) return false;
            return ax * (flag.x - ball.x) + az * (flag.z - ball.z) > 0;
        },

        // a press and release that stayed put and was quick is a tap (aim), anything else is a camera drag
        isTap: function (down, up, maxMovePx, maxMs) {
            maxMovePx = maxMovePx === undefined ? 6 : maxMovePx;
            maxMs = maxMs === undefined ? 350 : maxMs;
            return Math.hypot(up.x - down.x, up.y - down.y) <= maxMovePx && (up.t - down.t) <= maxMs;
        },

        // ---- where to play towards on a hole that bends (2026-12): the aim was always the flag, across the corner on every dogleg ----

        // The middle of the fairway at the station s metres along a -> b, measured square to that line. null: no fairway there.
        fairwayMid: function (fairways, a, b, s) {
            const len = Math.hypot(b.x - a.x, b.z - a.z);
            if (!(len > 0)) return null;
            const ux = (b.x - a.x) / len, uz = (b.z - a.z) / len, px = a.x + ux * s, pz = a.z + uz * s;
            let best = null;
            (fairways || []).forEach(function (f) {
                const pts = (f && f.points) || [], cut = [];
                if (pts.length < 3) return;
                for (let i = 0; i < pts.length; i++) {
                    const p = pts[i], q = pts[(i + 1) % pts.length];
                    const dp = (p.x - px) * ux + (p.z - pz) * uz, dq = (q.x - px) * ux + (q.z - pz) * uz;   // along the line, from the station
                    if ((dp > 0) === (dq > 0)) continue;
                    const t = dp / (dp - dq);
                    cut.push((p.x + (q.x - p.x) * t - px) * -uz + (p.z + (q.z - p.z) * t - pz) * ux);        // across it
                }
                cut.sort(function (m, n) { return m - n; });
                for (let i = 0; i + 1 < cut.length; i += 2) {
                    const mid = (cut[i] + cut[i + 1]) / 2;
                    if (cut[i + 1] - cut[i] >= 8 && (best === null || Math.abs(mid) < Math.abs(best))) best = mid;
                }
            });
            return best === null ? null : { x: px - uz * best, z: pz + ux * best };
        },

        // The places a hole is played by way of, tee to green (the flag is not among them): the builder's aim point (the bend), or the
        // fairway where a drive ends when the hole has none, and on a long hole the fairway where the next shot ends.
        // Only x and z: the height is the ground's. The server sends the same list with a published course (playLine).
        playLine: function (hole) {
            const num = function (p) { return !!p && isFinite(p.x) && isFinite(p.z) && p.x !== null && p.z !== null; };
            if (!hole || !num(hole.flag) || !((hole.par || 4) >= 4)) return [];
            const flag = hole.flag, d = function (p, q) { return Math.hypot(p.x - q.x, p.z - q.z); };
            const fairways = (hole.fairways && hole.fairways.length) ? hole.fairways : (hole.fairwayData ? [hole.fairwayData] : []);
            let tee = null;
            ['black', 'white', 'yellow', 'red'].forEach(function (c) { const t = hole.tees && hole.tees[c]; if (num(t) && (!tee || d(t, flag) > d(tee, flag))) tee = t; });
            const out = [], a = hole.aimPoint;
            // an aim point by the green is only where the tees were turned (the builder copies the flag when none was set)
            let at = num(a) && d(a, flag) >= 40 && (!tee || d(a, tee) >= 60) ? { x: a.x, z: a.z } : null;
            if (!at && tee && d(tee, flag) >= AimMath.DRIVE + 60) at = AimMath.fairwayMid(fairways, tee, flag, AimMath.DRIVE);
            while (at && out.length < 3) {
                out.push(at);
                const left = d(at, flag);
                at = (hole.par || 4) >= 5 && left > 200 ? AimMath.fairwayMid(fairways, at, flag, Math.min(left - 95, AimMath.DRIVE)) : null;
            }
            return out;
        },

        DRIVE: 210,    // m, a drive and a long second shot
        REACH: 170,    // m to the flag: from here the shot is for the green, whatever the hole does before it

        // Where the next shot from the ball is aimed: the next place on the play line that is still well ahead, or null for the flag: within
        // reach of the green, past the last bend, or when the line to the flag goes over that place anyway (within 8 m)
        nextAim: function (ball, flag, line) {
            const fx = flag.x - ball.x, fz = flag.z - ball.z, toFlag = Math.hypot(fx, fz);
            if (toFlag <= AimMath.REACH) return null;
            for (let i = 0; i < (line || []).length; i++) {
                const p = line[i];
                if (!p || !isFinite(p.x) || !isFinite(p.z)) continue;
                const dx = p.x - ball.x, dz = p.z - ball.z, ahead = (dx * fx + dz * fz) / toFlag;   // along the line to the flag: behind the ball, or beyond the flag, is not on the way
                if (Math.hypot(dx, dz) < 60 || ahead <= 0 || ahead >= toFlag || Math.hypot(flag.x - p.x, flag.z - p.z) >= toFlag) continue;
                return Math.abs(dx * fz - dz * fx) / toFlag < 8 ? null : { x: p.x, z: p.z };
            }
            return null;
        },

        // the same for a hole as the game holds it: the builder's definitions when they are there, else the line the server sent
        nextAimOnHole: function (ball, hole) {
            if (!hole || !hole.flag || !((hole.par || 4) >= 4)) return null;
            const built = AimMath.playLine(hole);
            return AimMath.nextAim(ball, hole.flag, built.length ? built : hole.playLine);
        },

        // "2.0° R", "0.5° L", "0.0°"; in Swedish "2,0° H", "0,5° V"
        formatOffset: function (deg) {
            const a = Math.abs(deg), num = root.mmNum ? root.mmNum(a) : a.toFixed(1);
            return num + '°' + (a < 0.05 ? '' : ' ' + (deg > 0 ? (root.t ? root.t('pl_side_r') : 'R') : (root.t ? root.t('pl_side_l') : 'L')));
        }
    };

    root.AimMath = AimMath;
    if (typeof module !== 'undefined' && module.exports) module.exports = AimMath;
})(typeof window !== 'undefined' ? window : globalThis);
