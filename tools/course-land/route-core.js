// A whole golf course laid out on a piece of real ground (land-core.js), seen from above: 18 holes that follow each other, as a real course.
// Pure: no files, no 3D. A course here is lines: every hole its tee, its landing places and its green, in metres from the middle of the land.
// plan() tries many routings (each from its own start, improved step by step: simulated annealing) and keeps those that break no rule.
//
// Rules (a routing that breaks one is thrown away): every hole inside the boundary; dry tee, landings and green; clear of houses and roads;
// no two holes on top of each other; a short walk from each green to the next tee; both nines start and end at the clubhouse; a short
// player can carry the water. Wishes (the score): a natural fall of the ground, water beside the play, holes that turn different ways,
// lengths that vary, few roads to play over.
(function (root) {
    'use strict';
    const Forms = root.GreenForms || (typeof require === 'function' ? require('../../green-forms.js') : null);   // (the planner's own thread draws nothing and has none)
    const LEN = { 3: [115, 195], 4: [290, 420], 5: [440, 530] };   // m, back tee to green
    const WALK = 90, WALK_MAX = 140, CLUB = 130, CLUB_MAX = 190;      // m from a green to the next tee; from the clubhouse to the tees 1 and 10 and the greens 9 and 18
    const CARRY = 150, FORWARD = 0.72;                                // m of water carried from the back tee at most; the front tee, as a share of the hole's length
    const CLUB_HOUSE = 24, CLUB_ROAD = 16, CLUB_PLAY = 24, CLUB_WET = 10, GREEN_ROAD = 16, TEE_ROAD = 7;   // m the clubhouse (26 x 12 m, from its middle) keeps from other houses, roads, the line of play and water; a green's and a tee's middle from a road
    const DRIVE = 205;                                                // m from the middle tee to where its shot is aimed
    const STEEP = 0.18, CLIMB = 24, FALL = 26;                                  // the lean of a landing or a green at most (levelled when built); m from the tee up to the green, and down to a landing or the green
    // how the three proposals differ (weights on the wishes, and the length aimed at as a share of what the land holds)
    const STYLES = {
        natur: { water: 0.6, relief: 1.6, length: 0.93, bends: 1, par: [70, 71] },
        vatten: { water: 4, relief: 0.7, length: 0.95, bends: 1, par: [70, 72] },
        langd: { water: 0.6, relief: 0.7, length: 1.12, bends: 0.7, par: [71, 72] }
    };

    function rng32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
    const hyp = function (a, b) { return Math.sqrt(a * a + b * b); };   // Math.hypot is many times slower
    function lineLen(p) { let s = 0; for (let i = 2; i < p.length; i += 2) s += hyp(p[i] - p[i - 2], p[i + 1] - p[i - 1]); return s; }

    // the ends of a hole moved, its bends carried along (turned and stretched with them)
    function ends(p, ax, ay, bx, by) {
        const e = p.length, ox = p[0], oy = p[1], dx = p[e - 2] - ox, dy = p[e - 1] - oy, q = dx * dx + dy * dy || 1, ex = bx - ax, ey = by - ay;
        const c = (ex * dx + ey * dy) / q, s = (ey * dx - ex * dy) / q, out = [ax, ay];
        for (let i = 2; i < e - 2; i += 2) { const u = p[i] - ox, v = p[i + 1] - oy; out.push(ax + u * c - v * s, ay + u * s + v * c); }
        out.push(bx, by); return out;
    }
    // nine pars that make a good half: never two par 3 after each other, the first hole no par 3
    function nine(rng, threes, fives) {
        for (let t = 0; t < 400; t++) {
            const a = []; for (let i = 0; i < 9; i++) a.push(i < threes ? 3 : (i < threes + fives ? 5 : 4));
            for (let i = 8; i > 0; i--) { const j = Math.floor(rng() * (i + 1)), v = a[i]; a[i] = a[j]; a[j] = v; }
            if (a[0] === 3 || a[8] === 3) continue;
            if (a.every(function (v, i) { return i === 0 || v === 4 || v !== a[i - 1]; })) return a;
        }
        return [4, 3, 4, 5, 4, 4, 3, 4, 4];
    }
    function pars(rng, par) {
        const want = par[0] + Math.floor(rng() * (par[1] - par[0] + 1)), threes = 4 + (want <= 70 && rng() < 0.5 ? 1 : 0), fives = want - 72 + threes, a = Math.floor(threes / 2), f = Math.floor(fives / 2);
        const flip = rng() < 0.5;
        return nine(rng, flip ? a : threes - a, flip ? fives - f : f).concat(nine(rng, flip ? threes - a : a, flip ? f : fives - f));
    }

    // count: how many holes it has (18; fewer while they are being drawn, which is only measured)
    function create(land, styleName, seed, count) {
        const style = STYLES[styleName], rng = rng32(seed), S = land.step, W = land.w, H = land.h, x0 = land.x0, y0 = land.y0;
        const gauss = function () { return Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(6.2832 * rng()); };
        const at = function (g, x, y, out) { const c = Math.floor((x - x0) / S), r = Math.floor((y - y0) / S); return c < 0 || r < 0 || c >= W || r >= H ? out : g[r * W + c]; };
        const cells = [], ground = function () { if (cells.length) return cells; for (let k = 0; k < land.inside.length; k++) if (land.inside[k] && land.dEdge[k] > 25 && !land.water[k] && land.dBuilding[k] > 30) cells.push(k); return cells; };
        const anywhere = function () { ground(); const k = cells[Math.floor(rng() * cells.length)]; return [x0 + (k % W + 0.5) * S, y0 + (Math.floor(k / W) + 0.5) * S]; };
        // the length the land holds: a hundred metres of golf need about a hectare with what lies round it
        const TOTAL = Math.max(4600, Math.min(6500, land.size.usable * 108 * style.length));
        const P = pars(rng, style.par), N = count === undefined ? 18 : count, holes = [];
        const lenOf = {}; [3, 4, 5].forEach(function (p) { lenOf[p] = LEN[p][0] + (LEN[p][1] - LEN[p][0]) * 0.5; });
        const club = { x: 0, y: 0 };

        // ---------- what one hole costs on its own ----------
        const short = function (v, need) { return v < need ? (need - v) / need : 0; };
        // samples along the hole with the room each needs round it: [x, y, radius]
        function sample(h) {
            const p = h.p, L = lineLen(p), n = Math.max(3, Math.round(L / 32)), out = h.s; out.length = 0;
            let i = 2, done = 0, seg = hyp(p[2] - p[0], p[3] - p[1]);
            for (let k = 0; k <= n; k++) {
                const d = L * k / n;
                while (d > done + seg + 1e-6 && i + 2 < p.length) { done += seg; i += 2; seg = hyp(p[i] - p[i - 2], p[i + 1] - p[i - 1]); }
                const t = seg ? Math.min(1, (d - done) / seg) : 0, left = L - d;
                out.push(p[i - 2] + (p[i] - p[i - 2]) * t, p[i - 1] + (p[i + 1] - p[i - 1]) * t, d < 30 ? 18 : (left < 30 ? 27 : (d < 110 ? 27 : 31)));
            }
            h.L = L;
        }
        function alone(h) {
            sample(h);
            const s = h.s, n = s.length / 3, p = h.p, L = h.L, R = LEN[h.par];
            let bad = 0, want = 0;
            // length
            if (L < R[0]) bad += (R[0] - L) / 25; else if (L > R[1]) bad += (L - R[1]) / 25;
            // the ground under it
            let roads = 0, onRoad = false, waterNear = 0;
            for (let k = 0; k < n; k++) {
                const x = s[k * 3], y = s[k * 3 + 1], r = s[k * 3 + 2], c = Math.floor((x - x0) / S), q = Math.floor((y - y0) / S);
                if (c < 0 || q < 0 || c >= W || q >= H) { bad += 3; continue; }
                const i = q * W + c;
                bad += 2.2 * short(land.dEdge[i], r < 20 ? 12 : 26);
                bad += 1.5 * short(land.dBuilding[i], r < 20 ? 30 : 50);
                if (land.dPond[i] < 38) waterNear++;
            }
            const dry = function (x, y, need) { return short(at(land.dPond, x, y, 0), need) + short(at(land.dWater, x, y, 0), need * 0.8) * 0.7; };   // (dWater: streams too; one under a green or a tee has to be put in a pipe)
            bad += 2 * dry(p[0], p[1], 12) + 2.5 * dry(p[p.length - 2], p[p.length - 1], 20);
            for (let i = 2; i < p.length - 2; i += 2) bad += 2.5 * dry(p[i], p[i + 1], 24) + 1.2 * short(at(land.dRoad, p[i], p[i + 1], 0), 26);
            bad += 1.2 * short(at(land.dRoad, p[p.length - 2], p[p.length - 1], 0), 30) + 1.2 * short(at(land.dRoad, p[0], p[1], 0), 18);
            // the water to carry: the farthest end of a run of water from where the ball was played
            let carry = 0, from = 0, d = 0, wet = 0, along = 0;
            for (let i = 2; i < p.length; i += 2) {
                const dx = p[i] - p[i - 2], dy = p[i + 1] - p[i - 1], q = hyp(dx, dy), m = Math.ceil(q / 6);
                for (let k = 0; k < m; k++) { const t = (k + 0.5) / m, c = land.index(p[i - 2] + dx * t, p[i - 1] + dy * t); if (c < 0) continue; const road = land.dRoad[c] < 6; if (road && !onRoad) roads++; if (land.dRoad[c] < 20) along += q / m; onRoad = road; if (land.pond[c]) { wet += q / m; carry = Math.max(carry, d + q * t - from); } }
                d += q; from = d;
            }
            // played over a road now and then; never along it
            h.roads = roads; want += roads * 2.2 * Math.max(1, style.water / 2.4); if (along > 70) bad += (along - 70) / 60;
            if (carry > CARRY) bad += (carry - CARRY) / 20;
            const share = wet / L; if (share > 0.4) bad += (share - 0.4) * 5;
            h.carry = carry; h.wet = wet; h.water = wet > 5 || waterNear >= 2;
            want -= style.water * ((wet > 5 && carry <= CARRY ? 0.55 : 0) + Math.min(0.55, waterNear * 0.13));
            // the fall of the ground
            const zt = land.heightAt(p[0], p[1]), zg = land.heightAt(p[p.length - 2], p[p.length - 1]), zl = p.length > 4 ? land.heightAt(p[2], p[3]) : zg;
            h.drop = zt - zl; h.rise = zg - zt;
            want -= style.relief * Math.max(-0.5, Math.min(0.45, (zt - zl) / 12));   // a tee above its landing: the view and the drive
            if (zg - zt > 9) want += (zg - zt - 9) / 6; if (zg - zt > CLIMB) bad += (zg - zt - CLIMB) / 6;
            const fall = zt - Math.min(zl, zg); if (fall > 15) want += (fall - 15) / 6; if (fall > FALL) bad += (fall - FALL) / 6;
            for (let i = 2; i < p.length; i += 2) { const g = tilt(land, p[i], p[i + 1]); want += style.relief * Math.max(0, g - 0.05) * 7; if (g > STEEP) bad += (g - STEEP) * 12; }
            // the bends: gentle ones best, none sharper than 50 degrees; a drive of 190-255 m to the corner; a par 5 turns
            for (let i = 2; i < p.length - 2; i += 2) {
                const a = hyp(p[i] - p[i - 2], p[i + 1] - p[i - 1]), ax = p[i] - p[i - 2], ay = p[i + 1] - p[i - 1], bx = p[i + 2] - p[i], by = p[i + 3] - p[i + 1], b = hyp(bx, by);
                const turn = Math.acos(Math.max(-1, Math.min(1, (ax * bx + ay * by) / (a * b || 1))));
                if (turn > 0.85) bad += (turn - 0.85) * 4;
                want += Math.max(0, turn - 0.45) * 2.2 - style.bends * 0.22 * Math.min(1, turn / 0.22);
                if (i === 2) { if (a < 175) bad += (175 - a) / 30; if (a > 262) bad += (a - 262) / 30; } else if (a < 120) bad += (120 - a) / 30;
                if (b < 70) bad += (70 - b) / 25;
            }
            h.dir = Math.atan2(p[p.length - 1] - p[1], p[p.length - 2] - p[0]);
            h.bad = bad; h.want = want;
        }
        // two holes too close to each other (their rooms overlap); next: the second starts where the first ends
        function pair(a, b, next) {
            const s = a.s, t = b.s; let o = 0;
            // far apart: nothing to measure
            const dx = Math.max(0, Math.max(a.bx0, b.bx0) - Math.min(a.bx1, b.bx1)), dy = Math.max(0, Math.max(a.by0, b.by0) - Math.min(a.by1, b.by1));
            if (dx > 62 || dy > 62) return 0;
            const last = s.length - 3;
            for (let i = 0; i < s.length; i += 3) for (let j = 0; j < t.length; j += 3) {
                const ex = s[i] - t[j], ey = s[i + 1] - t[j + 1], d2 = ex * ex + ey * ey; let need = s[i + 2] + t[j + 2];
                if (next && i >= last - 6 && j <= 6) need = i === last && j === 0 ? 34 : 40;   // by the green and the next tee only
                if (d2 < need * need) o += (need - Math.sqrt(d2)) / need;
            }
            return o;
        }
        const box = function (h) { const p = h.p; h.bx0 = h.by0 = 1e9; h.bx1 = h.by1 = -1e9; for (let i = 0; i < p.length; i += 2) { h.bx0 = Math.min(h.bx0, p[i]); h.bx1 = Math.max(h.bx1, p[i]); h.by0 = Math.min(h.by0, p[i + 1]); h.by1 = Math.max(h.by1, p[i + 1]); } };
        const over = new Float64Array(N * N);
        const starts = function (i) { return i === 0 || i === 9; };
        // a walk: over other holes, outside the boundary, through water
        const crosses = function (ax, ay, bx, by, cx, cy, dx, dy) { const o = function (px, py, qx, qy, rx, ry) { return (qx - px) * (ry - py) - (qy - py) * (rx - px) > 0; }; return o(ax, ay, bx, by, cx, cy) !== o(ax, ay, bx, by, dx, dy) && o(cx, cy, dx, dy, ax, ay) !== o(cx, cy, dx, dy, bx, by); };
        function path(ax, ay, bx, by, i, j, f, u) {
            for (let k = 0; k < N; k++) {
                const h = holes[k]; if (k === i || k === j || h.bx0 > Math.max(ax, bx) || h.bx1 < Math.min(ax, bx) || h.by0 > Math.max(ay, by) || h.by1 < Math.min(ay, by)) continue;
                const p = h.p; for (let q = 2; q < p.length; q += 2) if (crosses(ax, ay, bx, by, p[q - 2], p[q - 1], p[q], p[q + 1])) { f.over++; break; }
            }
            // the ground under it, kept while its ends stay
            let g = under[u]; if (!g || g[0] !== ax || g[1] !== ay || g[2] !== bx || g[3] !== by) { g = under[u] = [ax, ay, bx, by, 0, 0]; for (let t = 0.1; t < 0.95; t += 0.1) { const c = land.index(ax + (bx - ax) * t, ay + (by - ay) * t); if (c < 0 || land.dEdge[c] < 5) g[4] += 0.1; else if (land.pond[c]) g[5] += 0.1; } }
            f.out += g[4]; f.wet += g[5];
        }
        const under = [];
        // the walks and the clubhouse, the turning of the holes, the total length
        function links(o) {
            let bad = 0, want = 0, walk = 0, total = 0; const w = o && (o.walks = []), f = { over: 0, out: 0, wet: 0 };
            const far = function (d, wish, max) { want += d > wish ? (d - wish) / 40 : 0; return d > max ? (d - max) / 30 : 0; };
            for (let i = 0; i < N; i++) {
                const h = holes[i], p = h.p, e = p.length; total += h.L;
                if (starts(i)) { const d = hyp(p[0] - club.x, p[1] - club.y); bad += far(d, CLUB, CLUB_MAX) + short(d, 35); if (w) w.push(d); walk += d; path(club.x, club.y, p[0], p[1], i, -1, f, i); }
                else {
                    const q = holes[i - 1].p, d = hyp(p[0] - q[q.length - 2], p[1] - q[q.length - 1]); bad += far(d, WALK * 0.75, WALK_MAX); if (w) w.push(d); walk += d; path(q[q.length - 2], q[q.length - 1], p[0], p[1], i, i - 1, f, i); want += Math.max(0, land.heightAt(p[0], p[1]) - land.heightAt(q[q.length - 2], q[q.length - 1]) - 7) / 5;   // no long pull uphill between them
                    let turn = Math.abs(h.dir - holes[i - 1].dir); if (turn > Math.PI) turn = 2 * Math.PI - turn;
                    if (turn < 0.5) want += (0.5 - turn) * 1.2;
                }
                if (i === 8 || i === 17) { const d = hyp(p[e - 2] - club.x, p[e - 1] - club.y); bad += far(d, CLUB, CLUB_MAX) + short(d, 45); walk += d; path(p[e - 2], p[e - 1], club.x, club.y, i, -1, f, 18 + i); }
            }
            want += f.over * 0.8 + f.wet * 1.5; bad += f.out * 4;
            const c = land.index(club.x, club.y);
            if (c < 0) bad += 5; else {
                bad += 2 * short(land.dEdge[c], 20) + 2 * short(land.dPond[c], 25) + 2 * short(land.dWater[c], 20) + 2 * short(land.dRoad[c], CLUB_ROAD + 4) + 2 * short(land.dBuilding[c], CLUB_HOUSE + 6);
                want += Math.max(0, land.dDrive[c] - 90) / 60;                       // a road to it
                for (let i = 0; i < N; i++) { const s = holes[i].s; for (let k = 0; k < s.length; k += 3) { const d = hyp(s[k] - club.x, s[k + 1] - club.y), need = s[k + 2] + 24; if (d < need) bad += (need - d) / need; } }
            }
            want += Math.abs(total - TOTAL) / 140;
            // lengths that vary: the par 4s spread over their range
            const l4 = []; for (let i = 0; i < N; i++) if (holes[i].par === 4) l4.push(holes[i].L);
            const m = l4.reduce(function (a, b) { return a + b; }, 0) / (l4.length || 1), sd = Math.sqrt(l4.reduce(function (a, b) { return a + (b - m) * (b - m); }, 0) / (l4.length || 1));
            want += Math.max(0, 32 - sd) / 16;
            if (o) { o.walk = walk; o.total = total; o.over = f.over; }
            return [bad, want];
        }
        function refresh(i) {
            const h = holes[i]; alone(h); box(h);
            for (let j = 0; j < N; j++) if (j !== i) { const a = Math.min(i, j), b = Math.max(i, j); over[a * N + b] = pair(holes[a], holes[b], b === a + 1 && b !== 9); }
        }
        const HARD = 6 * Math.max(1, style.water / 2.4);   // a rule weighs more than any wish, also in the style that wishes the most
        let hard = 1;
        function energy() {
            let bad = 0, want = 0; const l = links();
            for (let i = 0; i < N; i++) { bad += holes[i].bad; want += holes[i].want; for (let j = i + 1; j < N; j++) bad += over[i * N + j]; }
            return { bad: bad + l[0], want: want + l[1] };
        }

        // ---------- a start: each nine a loop out from the clubhouse and back ----------
        // the bends of a hole between two points, for its par
        function lay(par, ax, ay, bx, by, k1, k2) {
            const dx = bx - ax, dy = by - ay, d = hyp(dx, dy) || 1, nx = -dy / d, ny = dx / d;
            if (par === 3) return [ax, ay, bx, by];
            if (par === 4) { const t = Math.max(0.52, Math.min(0.7, 215 / d)); return [ax, ay, ax + dx * t + nx * k1, ay + dy * t + ny * k1, bx, by]; }
            return [ax, ay, ax + dx * 0.44 + nx * k1, ay + dy * 0.44 + ny * k1, ax + dx * 0.76 + nx * k2, ay + dy * 0.76 + ny * k2, bx, by];
        }
        // from: the course to go on from, its locked holes (and clubhouse) where they are; the others laid anew, with the pars they had
        function start(from, locked, lockClub) {
            // the clubhouse: near a road, dry
            let best = 1e9; const held = function (i) { return locked && locked[i]; };
            if (from) from.holes.forEach(function (h, i) { P[i] = h.par; if (held(i)) holes[i] = { par: h.par, p: h.pts.slice(), s: [] }; });
            if (lockClub) { club.x = from.club.x; club.y = from.club.y; }
            else if (locked && locked.some(Boolean) && rng() < 0.7) { club.x = from.club.x + gauss() * 40; club.y = from.club.y + gauss() * 40; }
            else for (let t = 0; t < 40; t++) { const q = anywhere(), k = land.index(q[0], q[1]), v = land.dDrive[k] / 60 + short(land.dPond[k], 30) * 3 + rng() * 2.5; if (v < best) { best = v; club.x = q[0]; club.y = q[1]; } }
            let x = club.x, y = club.y;
            for (let i = 0; i < N; i++) {
                if (starts(i)) { x = club.x; y = club.y; }
                if (held(i)) { const q = holes[i].p; x = q[q.length - 2]; y = q[q.length - 1]; continue; }
                const par = P[i], L = lenOf[par]; let b = null, bv = 1e9;
                // where it has to come to: the next locked hole's tee, or home
                let back = 9 - (i % 9), hx = club.x, hy = club.y; for (let j = i + 1; j % 9 !== 0; j++) if (held(j)) { back = j - i; hx = holes[j].p[0]; hy = holes[j].p[1]; break; }
                for (let t = 0; t < 24; t++) {
                    const a = rng() * 6.2832, gx = x + Math.cos(a) * L, gy = y + Math.sin(a) * L, k = land.index(gx, gy);
                    if (k < 0) continue;
                    let v = short(land.dEdge[k], 30) * 6 + rng();
                    // home again in time
                    v += Math.max(0, hyp(gx - hx, gy - hy) - 90 - (back - 1) * 230) / 60;
                    for (let j = 0; j < N; j++) { if (j === i || !holes[j] || j > i && !held(j)) continue; const q = holes[j].p; for (let e = 0; e < q.length; e += 2) { const d = hyp(q[e] - gx, q[e + 1] - gy); if (d < 130) v += (130 - d) / 90; } }
                    if (v < bv) { bv = v; b = [gx, gy]; }
                }
                if (!b) b = anywhere();
                const h = { par: par, p: lay(par, x, y, b[0], b[1], gauss() * 25, gauss() * 25), s: [] };
                holes[i] = h;
                x = b[0] + gauss() * 30; y = b[1] + gauss() * 30;
            }
            for (let i = 0; i < N; i++) { alone(holes[i]); box(holes[i]); }
            for (let i = 0; i < N; i++) refresh(i);
        }

        // ---------- the steps ----------
        const keep = function (i) { const h = holes[i]; return { h: Object.assign({}, h, { s: h.s.slice() }), i: i }; };
        // o (all optional): { from, locked: [18], lockClub, heat } go on from a course: with heat 0 the free holes are laid anew, with heat
        // (0-1) they stay where they are and are only moved about (0.5: a good deal, 0.8: a little). Locked holes are never touched
        function run(steps, o) {
            o = o || {}; const locked = o.locked || [], heat = o.heat || 0, free = []; for (let i = 0; i < N; i++) if (!locked[i]) free.push(i);
            if (o.from && (heat || !free.length)) restore({ club: o.from.club, holes: o.from.holes.map(function (h) { return { par: h.par, p: h.pts }; }) }); else start(o.from, o.locked, o.lockClub);
            if (!free.length) return result();
            // pars after each other that make no good order: none by the planner's own hand, what the locked holes bring is let be
            const order = function () { let n = (holes[0].par === 3) + (holes[17].par === 3) + (holes[9].par === 3); for (let k = 1; k < N; k++) if (holes[k].par !== 4 && holes[k].par === holes[k - 1].par) n++; return n; };
            let odd = order();
            let e = energy(), cur = e.bad * hard + e.want;
            let bestE = Infinity, best = null;
            for (let n = 0; n < steps; n++) {
                const f = heat + (1 - heat) * n / steps, T = 1.6 * Math.pow(0.012, f), sig = 6 + 75 * Math.pow(1 - f, 1.6);
                if (n % 500 === 0) { hard = 1 + (HARD - 1) * f; e = energy(); cur = e.bad * hard + e.want; }
                let barred = false; const changed = [], old = [], oc = { x: club.x, y: club.y }, op = [];
                const put = function (i, p, par) { if (locked[i]) { barred = true; return; } if (changed.indexOf(i) < 0) { changed.push(i); old.push(keep(i)); } holes[i].p = p; if (par) holes[i].par = par; };
                const i = free[Math.floor(rng() * free.length)], h = holes[i], p = h.p, z = p.length, u = rng();
                if (u < 0.26) {           // the green, and the next tee with it
                    const dx = gauss() * sig, dy = gauss() * sig; put(i, ends(p, p[0], p[1], p[z - 2] + dx, p[z - 1] + dy));
                    if (i < 17 && i !== 8 && !locked[i + 1]) { const q = holes[i + 1].p, g = q.length; put(i + 1, ends(q, q[0] + dx, q[1] + dy, q[g - 2], q[g - 1])); }
                } else if (u < 0.44) {    // the tee
                    put(i, ends(p, p[0] + gauss() * sig * 0.7, p[1] + gauss() * sig * 0.7, p[z - 2], p[z - 1]));
                } else if (u < 0.52) {    // the green alone
                    put(i, ends(p, p[0], p[1], p[z - 2] + gauss() * sig * 0.5, p[z - 1] + gauss() * sig * 0.5));
                } else if (u < 0.66) {    // a bend
                    if (z < 6) continue;
                    const k = 2 + 2 * Math.floor(rng() * ((z - 4) / 2)), q = p.slice(); q[k] += gauss() * sig * 0.6; q[k + 1] += gauss() * sig * 0.6; put(i, q);
                } else if (u < 0.78) {    // the whole hole, its neighbours' ends with it
                    const dx = gauss() * sig, dy = gauss() * sig; put(i, p.map(function (v, k) { return v + (k % 2 ? dy : dx); }));
                    if (!starts(i) && !locked[i - 1]) { const q = holes[i - 1].p, g = q.length; put(i - 1, ends(q, q[0], q[1], q[g - 2] + dx, q[g - 1] + dy)); }
                    if (i < 17 && i !== 8 && !locked[i + 1]) { const q = holes[i + 1].p, g = q.length; put(i + 1, ends(q, q[0] + dx, q[1] + dy, q[g - 2], q[g - 1])); }
                } else if (u < 0.84) {    // a run of holes played the other way round
                    const s0 = i < 9 ? 0 : 9, a = s0 + Math.floor(rng() * 9), b = Math.min(s0 + 8, a + Math.floor(rng() * 5)), ps = [], pr = [];
                    for (let k = a; k <= b; k++) { const q = holes[k].p, r = []; for (let m = q.length - 2; m >= 0; m -= 2) r.push(q[m], q[m + 1]); ps.push(r); pr.push(holes[k].par); }
                    ps.reverse(); pr.reverse();
                    for (let k = a; k <= b; k++) put(k, ps[k - a], pr[k - a]);
                } else if (u < 0.90) {    // two holes change their places in the order, the run of pars with them
                    const j = free[Math.floor(rng() * free.length)]; if (j === i) continue; const q = holes[j].p, qp = holes[j].par, hp = h.par; put(i, q, qp); put(j, p, hp);
                } else if (u < 0.95) {    // a hole laid anew from the last green
                    const L = lenOf[h.par] * (0.88 + rng() * 0.24), a = rng() * 6.2832; let x = club.x, y = club.y;
                    if (!starts(i)) { const q = holes[i - 1].p; x = q[q.length - 2]; y = q[q.length - 1]; }
                    x += gauss() * 35; y += gauss() * 35; put(i, lay(h.par, x, y, x + Math.cos(a) * L, y + Math.sin(a) * L, gauss() * 30, gauss() * 30));
                } else if (o.lockClub) continue; else if (u < 0.98) { club.x += gauss() * sig; club.y += gauss() * sig; }
                else { const q = anywhere(); if (rng() < f) continue; club.x = q[0]; club.y = q[1]; }
                // the order of the pars stays a good one
                const od = barred ? 99 : order();
                if (od > odd) { old.forEach(function (o) { holes[o.i] = o.h; }); continue; }
                changed.forEach(function (k) { for (let j = 0; j < N; j++) if (j !== k) { const a = Math.min(j, k) * N + Math.max(j, k); op.push(a, over[a]); } });
                changed.forEach(function (k) { alone(holes[k]); box(holes[k]); });
                changed.forEach(refresh1);
                const e2 = energy(), next = e2.bad * hard + e2.want;
                if (next <= cur || rng() < Math.exp((cur - next) / T)) {
                    cur = next; e = e2; odd = od;
                    if (f > 0.6 && f >= heat) { const v = e2.bad * HARD + e2.want; if (v < bestE) { bestE = v; best = snapshot(); } }
                } else {
                    old.forEach(function (o) { holes[o.i] = o.h; }); for (let k = op.length - 2; k >= 0; k -= 2) over[op[k]] = op[k + 1]; club.x = oc.x; club.y = oc.y;
                }
            }
            if (best) restore(best); return result();
        }
        function refresh1(i) { for (let j = 0; j < N; j++) if (j !== i) { const a = Math.min(i, j), b = Math.max(i, j); over[a * N + b] = pair(holes[a], holes[b], b === a + 1 && b !== 9); } }
        const snapshot = function () { return { club: { x: club.x, y: club.y }, holes: holes.map(function (h) { return { par: h.par, p: h.p.slice() }; }) }; };
        function restore(s) { club.x = s.club.x; club.y = s.club.y; s.holes.forEach(function (h, i) { holes[i] = { par: h.par, p: h.p.slice(), s: [] }; }); for (let i = 0; i < N; i++) { alone(holes[i]); box(holes[i]); } for (let i = 0; i < N; i++) refresh1(i); }
        function result() {
            const o = {}, e = energy(), l = links(o);
            let ov = 0; for (let k = 0; k < over.length; k++) ov += over[k];
            return { style: styleName, seed: seed, bad: e.bad, want: e.want, badLinks: l[0], badHoles: holes.map(function (h) { return +h.bad.toFixed(2); }), overlap: ov, club: { x: club.x, y: club.y }, walks: o.walks, walk: o.walk, walkOver: o.over, total: o.total,
                holes: holes.map(function (h) { return { par: h.par, pts: h.p.slice(), length: h.L, water: h.water, carry: h.carry, wet: h.wet, roads: h.roads, drop: h.drop, rise: h.rise, dir: h.dir }; }) };
        }
        return { run: run, result: result, restore: restore };
    }

    // ---------- a finished course: checked, described, drawn ----------
    // points every `step` m along a hole's line: { x, y, d (from the tee), a (the direction) }
    function points(p, step) {
        const out = []; let base = 0;
        for (let i = 2; i < p.length; i += 2) {
            const dx = p[i] - p[i - 2], dy = p[i + 1] - p[i - 1], L = hyp(dx, dy), n = Math.max(1, Math.round(L / step));
            for (let k = 0; k < n; k++) out.push({ x: p[i - 2] + dx * k / n, y: p[i - 1] + dy * k / n, d: base + L * k / n, a: Math.atan2(dy, dx) });
            base += L; if (i === p.length - 2) out.push({ x: p[i], y: p[i + 1], d: base, a: Math.atan2(dy, dx) });
        }
        return out;
    }
    // how much the ground leans at a place (a share: 0.1 is ten in a hundred), over 28 m
    function tilt(land, x, y) { return hyp(land.heightAt(x + 14, y) - land.heightAt(x - 14, y), land.heightAt(x, y + 14) - land.heightAt(x, y - 14)) / 28; }
    // the rules measured again on the finished lines, metre for metre and without the planner's own sums: what is wrong, [] when nothing is.
    // step: m between the places looked at (5)
    function check(land, course, step) {
        const bad = [], say = function (hole, rule, value, other) { const o = { hole: hole, rule: rule, value: Math.round(value) }; if (other) o.other = other; bad.push(o); }, at = function (g, x, y) { return land.at(g, x, y, 0); };
        const H = course.holes, pts = H.map(function (h) { return points(h.pts, step || 5); });
        if (H.length !== 18) say(0, 'holes', H.length);
        H.forEach(function (h, i) {
            const p = h.pts, q = pts[i], L = q[q.length - 1].d, n = i + 1, R = LEN[h.par];
            if (L < R[0] - 6 || L > R[1] + 6) say(n, 'length', L);
            const edge = Math.min.apply(null, q.map(function (o) { return at(land.dEdge, o.x, o.y) - (o.d < 40 ? 0 : 6); })); if (edge < 7) say(n, 'boundary', edge);
            if (at(land.dRoad, p[p.length - 2], p[p.length - 1]) < GREEN_ROAD) say(n, 'green by a road', at(land.dRoad, p[p.length - 2], p[p.length - 1])); if (at(land.dRoad, p[0], p[1]) < TEE_ROAD) say(n, 'tee on a road', at(land.dRoad, p[0], p[1]));
            const house = Math.min.apply(null, q.map(function (o) { return at(land.dBuilding, o.x, o.y); })); if (house < 22) say(n, 'house', house);
            for (let k = 0; k < p.length; k += 2) { const w = at(land.dPond, p[k], p[k + 1]); if (w < (k === p.length - 2 ? 13 : 7)) say(n, k === 0 ? 'tee in water' : (k === p.length - 2 ? 'green in water' : 'landing in water'), w); }
            for (let k = 2; k < p.length; k += 2) { const t = tilt(land, p[k], p[k + 1]); if (t > STEEP + 0.03) say(n, k === p.length - 2 ? 'steep green' : 'steep landing', t * 100); }
            const up = land.heightAt(p[p.length - 2], p[p.length - 1]) - land.heightAt(p[0], p[1]); if (up > CLIMB + 2) say(n, 'climb', up); const down = land.heightAt(p[0], p[1]) - Math.min(land.heightAt(p[2], p[3]), land.heightAt(p[p.length - 2], p[p.length - 1])); if (down > FALL + 2) say(n, 'fall', down);
            // from each place the ball is played from to the far side of the water before the next
            let from = 0, leg = 2, run = 0; q.forEach(function (o) { while (leg < p.length - 2 && o.d >= lineLen(p.slice(0, leg + 2)) - 0.01) { from = lineLen(p.slice(0, leg + 2)); leg += 2; } if (at(land.pond, o.x, o.y)) run = Math.max(run, o.d + (step || 5) / 2 - from); }); if (run > CARRY + 8) say(n, 'carry', run);
            for (let j = i + 1; j < H.length; j++) {
                const next = j === i + 1 && j !== 9; let near = 1e9, play = 1e9, tee = 1e9;
                q.forEach(function (a) { pts[j].forEach(function (b) { const d = hyp(a.x - b.x, a.y - b.y); if (next && a.d > L - 105 && b.d < 105) return; near = Math.min(near, d); if (a.d < 10 && b.d > 50 || b.d < 10 && a.d > 50) tee = Math.min(tee, d); if (a.d > 115 && b.d > 115) play = Math.min(play, d); }); });
                if (near < 33) say(n, 'too close to hole ' + (j + 1), Math.floor(near), j + 1); else if (play < 50) say(n, 'fairway close to hole ' + (j + 1), Math.floor(play), j + 1); else if (tee < 38) say(n, 'tee in the line of hole ' + (j + 1), Math.floor(tee), j + 1);
            }
            const c = course.club, last = i ? H[i - 1].pts : null, d = i % 9 === 0 ? hyp(p[0] - c.x, p[1] - c.y) - (CLUB_MAX - WALK_MAX) : hyp(p[0] - last[last.length - 2], p[1] - last[last.length - 1]);
            if (d > WALK_MAX + 12) say(n, 'walk to the tee', d, i % 9 ? i : 0);
            if (i % 9 === 8) { const e = hyp(p[p.length - 2] - c.x, p[p.length - 1] - c.y); if (e > CLUB_MAX + 12) say(n, 'green far from the clubhouse', e); }
        });
        return bad.concat(clubFaults(land, course, pts));
    }
    // what is wrong with where the clubhouse stands: [] or one fault, of hole 0 (a hole played too close to it is named as other)
    function clubFaults(land, course, lines) {
        const c = course.club, k = c ? land.index(c.x, c.y) : -1, out = function (rule, value, other) { const o = { hole: 0, rule: rule, value: Math.round(value) }; if (other) o.other = other; return [o]; }; if (!c) return [];
        if (k < 0 || !land.inside[k]) return out('clubhouse outside', 0); if (land.dWater[k] < CLUB_WET) return out('clubhouse in water', land.dWater[k]);
        if (land.dBuilding[k] < CLUB_HOUSE - 4) return out('clubhouse on a house', land.dBuilding[k]); if (land.dRoad[k] < CLUB_ROAD - 4) return out('clubhouse on a road', land.dRoad[k]);
        let d = CLUB_PLAY, no = 0; (lines || course.holes.map(function (h) { return points(h.pts, 5); })).forEach(function (q, i) { q.forEach(function (o) { const e = hyp(o.x - c.x, o.y - c.y); if (e < d) { d = e; no = i + 1; } }); });
        return no ? out('clubhouse in play', d, no) : [];
    }

    const inRing = function (p, r) { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i].y > p.y !== r[j].y > p.y && p.x < (r[j].x - r[i].x) * (p.y - r[i].y) / (r[j].y - r[i].y) + r[i].x) c = !c; return c; };
    // what is drawn of a hole: its fairway, green, tees (back, middle, front), landing places and bunkers; seed: the same course the same drawing.
    // ponds: those dug on the course (dig); a bunker under one of them, or in a stream, is left out
    // golf: how the holes are built there, and this one's green (drawn, below). Without it the hole is drawn as it always was: the courses built before
    // there were others have to come out the same
    function detail(land, hole, seed, ponds, golf) {
        const rng = rng32(seed), raw = hole.pts, P = [raw[0], raw[1]];
        // the corners rounded
        for (let i = 2; i < raw.length - 2; i += 2) {
            const a = hyp(raw[i] - raw[i - 2], raw[i + 1] - raw[i - 1]), b = hyp(raw[i + 2] - raw[i], raw[i + 3] - raw[i + 1]), r = Math.min(a * 0.42, b * 0.42, 85);
            const ax = raw[i] + (raw[i - 2] - raw[i]) * r / a, ay = raw[i + 1] + (raw[i - 1] - raw[i + 1]) * r / a, bx = raw[i] + (raw[i + 2] - raw[i]) * r / b, by = raw[i + 1] + (raw[i + 3] - raw[i + 1]) * r / b;
            for (let t = 0; t <= 8; t++) { const u = t / 8, v = 1 - u; P.push(v * v * ax + 2 * v * u * raw[i] + u * u * bx, v * v * ay + 2 * v * u * raw[i + 1] + u * u * by); }
        }
        P.push(raw[raw.length - 2], raw[raw.length - 1]);
        const q = points(P, 9), L = q[q.length - 1].d, left = [], right = [], f1 = rng() * 6, f2 = rng() * 6, e = q[q.length - 1], G = golf ? greenOf(land, e, hole.par, L, seed, ponds, golf) : null,
            to = G ? L - G.edge(Math.PI) + 2.5 : L - 15, from = hole.par === 3 ? to - 19 : Math.min(125, L * 0.36), half = G ? golf.half : 15.5;   // (with a golf of its own the fairway goes on in under the green's front edge: no rough between them)
        // (a par 3 has only a short apron before its green: in steps of 9 m it was two points a side, which is no shape, and it was never built)
        const along = hole.par === 3 ? points(P, 5) : q, steps = G ? along.filter(function (o) { return o.d < to - 3; }).concat([{ x: e.x - Math.cos(e.a) * (L - to), y: e.y - Math.sin(e.a) * (L - to), a: e.a, d: to }]) : along;
        steps.forEach(function (o) {
            if (o.d < from || o.d > to) return;
            if (G) {   // narrower towards the green, 15 m wide where it meets it
                const wide = (hole.par === 3 ? 9 : half) * Math.sqrt(Math.max(0.12, Math.min(1, (o.d - from) / 26))), u = Math.min(1, (to - o.d) / (hole.par === 3 ? 16 : 38)), s = u * u * (3 - 2 * u), nx = -Math.sin(o.a), ny = Math.cos(o.a), m = Math.min(7.5, wide);
                const l = m + (wide - m + 3 * Math.sin(o.d / 31 + f1)) * s, r = m + (wide - m + 3 * Math.sin(o.d / 37 + f2)) * s;
                left.push({ x: o.x + nx * l, y: o.y + ny * l }); right.push({ x: o.x - nx * r, y: o.y - ny * r }); return;
            }
            const end = Math.min(1, (o.d - from) / 26, (to - o.d) / 14 + 0.45), w = (hole.par === 3 ? 9 : 15.5) * Math.sqrt(Math.max(0.12, end)), nx = -Math.sin(o.a), ny = Math.cos(o.a);
            const l = w + 3 * Math.sin(o.d / 31 + f1), r = w + 3 * Math.sin(o.d / 37 + f2);
            left.push({ x: o.x + nx * l, y: o.y + ny * l }); right.push({ x: o.x - nx * r, y: o.y - ny * r });
        });
        const blob = function (x, y, rx, ry, a, n, rough) { const g1 = rng() * 6, o = []; for (let k = 0; k < n; k++) { const t = 6.2832 * k / n, m = 1 + rough * Math.sin(2 * t + g1) + rough * 0.6 * Math.sin(3 * t + 2 * g1), u = Math.cos(t) * rx * m, v = Math.sin(t) * ry * m; o.push({ x: x + u * Math.cos(a) - v * Math.sin(a), y: y + u * Math.sin(a) + v * Math.cos(a) }); } return o; };
        const landings = []; for (let i = 2; i < raw.length - 2; i += 2) landings.push({ x: raw[i], y: raw[i + 1] });
        const tee = function (d) { let b = q[0]; q.forEach(function (o) { if (Math.abs(o.d - d) < Math.abs(b.d - d)) b = o; }); return b; };
        // (a front tee on the shore of a pond, 9 m long and measured at its middle, stood with an end in the water: it is moved along the line to dry ground)
        const shore = function (o) { return land.at(land.dPond, o.x, o.y, 0); }, ashore = function (d) { for (let k = 0; k <= 3; k++) for (let s = 1; s >= -1; s -= 2) { const o = tee(d + s * k * 9); if (o.d > 12 && shore(o) > 9) return o; } return null; };
        const tees = [q[0], ashore(0.14 * L), ashore((1 - FORWARD) * L)].filter(function (o, i) { return o && (i || shore(o) > 4); }).map(function (o) { return { x: o.x, y: o.y, a: o.a }; });
        // where the tee shot is aimed: DRIVE m down the line from the middle tee, which most play from. (At the bend, which is measured from the back tee,
        // it lay some 150 m from the middle one: a short iron off the tee.) Nearer where the straight way there leaves the fairway's side, or ends in water
        const from2 = tees[1] || tees[0] || q[0], aside = function (x, y) { let d = 1e9; q.forEach(function (o) { d = Math.min(d, hyp(o.x - x, o.y - y)); }); return d; };
        let aim = hole.par === 3 ? { x: q[q.length - 1].x, y: q[q.length - 1].y } : null;
        for (let i = q.length - 1, d0 = aim ? 0 : hyp(from2.x - q[0].x, from2.y - q[0].y); i > 0 && !aim; i--) {
            const o = q[i]; if (o.d > d0 + DRIVE || o.d > L - 60) continue; if (o.d < d0 + 110) break; if (shore(o) < 16) continue;
            let out = 0; for (let t = 0.3; t < 1; t += 0.1) out = Math.max(out, aside(from2.x + (o.x - from2.x) * t, from2.y + (o.y - from2.y) * t)); if (out < 13) aim = { x: o.x, y: o.y };
        }
        if (!aim) aim = { x: raw[2], y: raw[3] };
        const bunkers = [], add = function (x, y, a, r) { if (land.at(land.dPond, x, y, 0) > r + 4 && land.at(land.dRoad, x, y, 0) > 12) bunkers.push(blob(x, y, r * 1.35, r * 0.85, a, 14, 0.16)); };
        landings.forEach(function (c, i) {
            if (i === 1 && rng() < 0.4) return;
            const k = 2 + 2 * i, turn = (raw[k] - raw[k - 2]) * (raw[k + 3] - raw[k + 1]) - (raw[k + 1] - raw[k - 1]) * (raw[k + 2] - raw[k]), a = Math.atan2(raw[k + 3] - raw[k - 1], raw[k + 2] - raw[k - 2]), side = turn > 0 ? 1 : -1;   // the inside of the bend: the short way costs something
            add(c.x - Math.sin(a) * (half + 4.5) * side + Math.cos(a) * 6, c.y + Math.cos(a) * (half + 4.5) * side + Math.sin(a) * 6, a, 7);
            if (rng() < 0.45) add(c.x + Math.sin(a) * (half + 7.5) * side + Math.cos(a) * 24, c.y - Math.cos(a) * (half + 7.5) * side + Math.sin(a) * 24, a, 6);
        });
        const sand = golf && golf.sand || { n: [2, 3], gap: 3 }, n = sand.n[0] + Math.floor(rng() * (sand.n[1] - sand.n[0] + 1)), s0 = rng() < 0.5 ? 1 : -1;
        for (let k = 0; k < n; k++) { const t = e.a + Math.PI + [0.9, -1.5, 2.6, -2.6][k] * s0, d = G ? G.edge(t - e.a) + sand.gap + 4.7 : 21; add(e.x + Math.cos(t) * d, e.y + Math.sin(t) * d, t + 1.57, 5.5); }
        const wet = function (v, r) { return inRing(v, r) || r.some(function (q) { return hyp(q.x - v.x, q.y - v.y) < 2; }); }, dry = bunkers.filter(function (b) {
            const m = b.reduce(function (a, v) { return { x: a.x + v.x / b.length, y: a.y + v.y / b.length }; }, { x: 0, y: 0 }); if (land.at(land.dWater, m.x, m.y, 99) < 7) return false;
            return !(ponds || []).some(function (w) { return inRing(m, w.ring) || b.some(function (v) { return wet(v, w.ring); }) || w.ring.some(function (v) { return inRing(v, b); }); });
        });
        const green = G ? G.ring : blob(e.x, e.y, 14 + rng() * 3, 10.5 + rng() * 2.5, e.a + (rng() - 0.5) * 1.6, 28, 0.07);
        // a bunker that reaches in over the green is moved out from it, until there is a metre between them
        dry.forEach(function (b) {
            const m = b.reduce(function (a, v) { return { x: a.x + v.x / b.length, y: a.y + v.y / b.length }; }, { x: -e.x, y: -e.y }), D = hyp(m.x, m.y) || 1; if (D > 40) return;
            const near = function () { return b.some(function (v) { return inRing(v, green) || green.some(function (q) { return hyp(q.x - v.x, q.y - v.y) < (G ? sand.gap : 1.5); }); }) || green.some(function (q) { return inRing(q, b); }); };
            for (let k = 0; k < (G ? 16 : 8) && near(); k++) b.forEach(function (v) { v.x += m.x / D; v.y += m.y / D; });
        });
        // (one moved out from the green could end in the water beside it, with its middle on dry land)
        const ashoreAll = function (b) { return b.every(function (v) { return land.at(land.dPond, v.x, v.y, 0) > 3 && land.at(land.dWater, v.x, v.y, 99) > 3 && !(ponds || []).some(function (w) { return wet(v, w.ring); }); }); };
        return { fairway: left.concat(right.reverse()), green: green, tees: tees, landings: landings, bunkers: G ? dry.filter(ashoreAll) : dry, aim: aim, line: P };
    }
    // A green of the form this hole has, larger on a hole that is long for its par: { ring, edge(angle from the line in) }. One that would reach water, a road, a house or the
    // boundary is turned, then made smaller, then given another of the forms there are; where nothing fits, the one that fits best
    function greenOf(land, e, par, L, seed, ponds, golf) {
        const rng = rng32(seed ^ 0x2f6e2b1), two = function () { return rng() * 2 - 1; }, k = [two(), two()], wob = [two() * 0.035, two() * 0.035, rng() * 6.28], long = Math.max(0, Math.min(1, (L - LEN[par][0]) / (LEN[par][1] - LEN[par][0])));
        const r = golf.r * (0.92 + 0.16 * long) * (0.97 + 0.06 * rng()), forms = [golf.form].concat(golf.forms.map(function (f) { return f[0]; }), 'ROUND').filter(function (f, i, l) { return l.indexOf(f) === i; });
        const make = function (form, turn, size) { const at = Forms.edge(form, [k[0] * turn, k[1]], wob, r * size), ring = []; for (let i = 0; i < 28; i++) { const a = i * Math.PI / 14, d = at(a); ring.push({ x: e.x + Math.cos(e.a + a) * d, y: e.y + Math.sin(e.a + a) * d }); } return { ring: ring, edge: at, form: form }; };
        // how much of its edge is where it should not be
        const amiss = function (g) {
            return g.ring.filter(function (v) { return land.at(land.dPond, v.x, v.y, 0) <= 3 || land.at(land.dRoad, v.x, v.y, 0) <= 3 || land.at(land.dBuilding, v.x, v.y, 0) <= 6 || land.at(land.dEdge, v.x, v.y, 0) <= 2 ||
                (ponds || []).some(function (w) { return inRing(v, w.ring) || w.ring.some(function (q) { return hyp(q.x - v.x, q.y - v.y) < 3; }); }); }).length;
        };
        let best = null, least = 1e9;
        for (let f = 0; f < forms.length; f++) for (let s = 0; s < 3; s++) for (let t = 1; t >= -1; t -= 2) { const g = make(forms[f], t, 1 - s * 0.07), n = amiss(g); if (!n) return g; if (n < least) { least = n; best = g; } }
        return best;
    }
    // Hole i (from 0) of a plan as it is drawn and built. plan: { seed, ponds, golf (nature.js) }. Each place has a seed of its own, so its greens are not those of every other
    // course; the forms are dealt out over the 18 in their shares. A plan without a seed was made before there were any: its holes stay as they were
    function drawn(land, hole, i, plan) {
        if (!plan.seed || !plan.golf) return detail(land, hole, 100 + i, plan.ponds);
        const rng = rng32(plan.seed), F = plan.golf.forms, all = F.reduce(function (s, f) { return s + f[1]; }, 0), deck = [];
        for (let k = 0; k < 18; k++) { let u = (k + 0.5) / 18 * all, j = 0; while (j < F.length - 1 && u > F[j][1]) u -= F[j++][1]; deck.push(F[j][0]); }
        for (let k = 17; k > 0; k--) { const j = Math.floor(rng() * (k + 1)), f = deck[k]; deck[k] = deck[j]; deck[j] = f; }
        return detail(land, hole, Math.imul(plan.seed, 31) + i * 7919 | 0, plan.ponds, Object.assign({}, plan.golf, { form: deck[i % 18] }));
    }
    // ponds to dig where the ground has little water of its own (the water style only): beside a landing or a green, clear of every line of play.
    // want: holes with water aimed at; keep: ponds that are there already (a locked hole's) and stay while they are clear. Returns [{ x, y, r, hole, ring }]
    function dig(land, course, want, keep) {
        const H = course.holes, lines = H.map(function (h) { return points(h.pts, 6); }), clear = function (s) { return !lines.some(function (l) { return l.some(function (o) { return hyp(o.x - s.x, o.y - s.y) < s.r * 1.25 + 9; }); }) && hyp(course.club.x - s.x, course.club.y - s.y) >= s.r + 30; }, out = (keep || []).filter(clear); let have = H.filter(function (h) { return h.water; }).length;
        const spots = [];
        H.forEach(function (h, i) {
            if (h.water) return;
            const L = h.length, at = h.par === 3 ? [[L * 0.62, 1], [L - 12, 0.9]] : [[L - 42, 1], [L - 12, 0.9], [hyp(h.pts[2] - h.pts[0], h.pts[3] - h.pts[1]) + 12, 0.7]];
            at.forEach(function (t) { const o = lines[i].reduce(function (a, b) { return Math.abs(b.d - t[0]) < Math.abs(a.d - t[0]) ? b : a; }); [1, -1].forEach(function (s) { [22, 18, 14].forEach(function (r) { const d = r + 17, x = o.x - Math.sin(o.a) * d * s, y = o.y + Math.cos(o.a) * d * s; spots.push({ x: x, y: y, r: r, a: o.a, hole: i, v: t[1] + r / 40 }); }); }); });
        });
        spots.sort(function (a, b) { return b.v - a.v; });
        spots.forEach(function (s) {
            if (have + out.length >= want || out.some(function (o) { return o.hole === s.hole + 1 || hyp(o.x - s.x, o.y - s.y) < 90; })) return;
            const k = land.index(s.x, s.y); if (k < 0 || land.dEdge[k] < s.r + 8 || land.dBuilding[k] < s.r + 20 || land.dRoad[k] < s.r + 10 || tilt(land, s.x, s.y) > 0.08) return;
            if (!clear(s)) return;
            const c = Math.cos(s.a), n = Math.sin(s.a), ring = []; for (let q = 0; q < 26; q++) { const t = 6.2832 * q / 26, m = 1 + 0.1 * Math.sin(2 * t + s.hole) + 0.07 * Math.sin(3 * t + 2 * s.hole), u = Math.cos(t) * s.r * 1.25 * m, v = Math.sin(t) * s.r * 0.85 * m; ring.push({ x: s.x + u * c - v * n, y: s.y + u * n + v * c }); }
            out.push({ x: s.x, y: s.y, r: s.r, hole: s.hole + 1, ring: ring });
        });
        return out;
    }
    // the facts of a course: what the proposals are compared by
    function facts(land, course) {
        const H = course.holes, clear = new Uint8Array(land.w * land.h); let sum = 0;
        H.forEach(function (h) { points(h.pts, 8).forEach(function (o) { const r = o.d < 100 ? 14 : 24, n = Math.ceil(r / land.step), k = land.index(o.x, o.y); if (k < 0) return; for (let b = -n; b <= n; b++) for (let a = -n; a <= n; a++) if ((a * a + b * b) * land.step * land.step <= r * r) clear[k + b * land.w + a] = 1; }); });
        for (let k = 0; k < clear.length; k++) if (clear[k] && land.inside[k] && !land.water[k] && land.cls[k] === land.C.FOREST) sum++;
        const by = function (p) { return H.filter(function (h) { return h.par === p; }).length; };
        return { par: H.reduce(function (s, h) { return s + h.par; }, 0), length: Math.round(course.total), out: Math.round(H.slice(0, 9).reduce(function (s, h) { return s + h.length; }, 0)), threes: by(3), fours: by(4), fives: by(5), water: H.filter(function (h) { return h.water; }).length, over: H.filter(function (h) { return h.wet > 5; }).length,
            roads: H.reduce(function (s, h) { return s + h.roads; }, 0), walk: Math.round(course.walk), longestWalk: Math.round(Math.max.apply(null, course.walks.filter(function (w, i) { return i % 9 !== 0; }))), walkOver: course.walkOver, cleared: Math.round(sum * land.step * land.step / 1e3) / 10,
            climb: Math.round(Math.max.apply(null, H.map(function (h) { return h.rise; }))),
            drop: Math.round(Math.max.apply(null, H.map(function (h) { return h.drop; })) * 10) / 10, longest: Math.round(Math.max.apply(null, H.map(function (h) { return h.length; }))), shortest: Math.round(Math.min.apply(null, H.map(function (h) { return h.length; }))) };
    }
    const score = function (c) { return c.bad * 6 + c.want; };
    // the best of many routings in one style; o: { starts, steps, seed, first (skip this many), enough (stop after this many without a fault) }. rejected: how many broke a rule; near: the one with the fewest faults, when none is without.
    // from, locked, lockClub, heat: as run's; mend: a course with a fault is gone on with up to this many times
    function best(land, style, o) {
        let win = null, rejected = 0, i = 0, near = null, least = 1e9;
        // what the locked holes do wrong between themselves is not the planner's fault
        const L = o.locked || [], mine = function (x) { return x.hole === 0 ? !o.lockClub : !L[x.hole - 1] || x.other && !L[x.other - 1]; };
        for (; i < o.starts && !(o.enough && i - rejected >= o.enough); i++) { const seed = (o.seed || 1) * 1000 + (o.first || 0) + i; let c = create(land, style, seed).run(o.steps, o), wrong = check(land, c).filter(mine).length;
            for (let m = 0; wrong && m < (o.mend || 0); m++) { const d = create(land, style, seed + 500 + m).run(o.steps / 2, { from: c, locked: o.locked, lockClub: o.lockClub, heat: 0.3 - 0.12 * m }), w = check(land, d).filter(mine).length; if (w <= wrong) { c = d; wrong = w; } }
            if (wrong) { rejected++; if (wrong < least || wrong === least && score(c) < score(near)) { least = wrong; near = c; } continue; } if (!win || score(c) < score(win)) win = c; }
        return { course: win, near: win ? null : near, tried: i, rejected: rejected };
    }

    // a hole moved by hand: its par by its length now (the one it has, while that still fits), its line with the bends that par has
    function refit(par, p) {
        const L = lineLen(p), fits = function (q) { return L >= LEN[q][0] - 12 && L <= LEN[q][1] + 12; };
        if (fits(par)) return { par: par, pts: p.slice() };
        const to = L < 243 ? 3 : (L < 432 ? 4 : 5); return to === par ? { par: par, pts: p.slice() } : { par: to, pts: bent(to, p) };
    }
    // a hole given another par: as long as that par may be (the green moved along its line), with its bends
    function repar(par, p) {
        const L = lineLen(p), R = LEN[par], want = Math.max(R[0] + 5, Math.min(R[1] - 5, L)), z = p.length, s = want / L;
        return { par: par, pts: bent(par, ends(p, p[0], p[1], p[0] + (p[z - 2] - p[0]) * s, p[1] + (p[z - 1] - p[1]) * s)) };
    }
    function bent(to, p) {
        const L = lineLen(p), q = points(p, 4), at = function (s) { let b = q[0]; q.forEach(function (o) { if (Math.abs(o.d - s * L) < Math.abs(b.d - s * L)) b = o; }); return [b.x, b.y]; }, e = p.slice(-2);
        return to === 3 ? [p[0], p[1]].concat(e) : (to === 4 ? [p[0], p[1]].concat(at(0.6), e) : [p[0], p[1]].concat(at(0.44), at(0.76), e));
    }
    // the figures of a course given by its lines alone ({ club, holes: [{ par, pts }] })
    function measure(land, course, style) { const c = create(land, style || 'natur', 1, course.holes.length); c.restore({ club: course.club, holes: course.holes.map(function (h) { return { par: h.par, p: h.pts }; }) }); return c.result(); }

    const api = { refit: refit, repar: repar, measure: measure, ends: ends, points: points, dig: dig, check: check, clubFaults: clubFaults, detail: detail, drawn: drawn, facts: facts, best: best, score: score, STYLES: STYLES, LEN: LEN, FORWARD: FORWARD, CARRY: CARRY, WALK_MAX: WALK_MAX, CLUB_MAX: CLUB_MAX, create: create, rng32: rng32 };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.CourseRoute = api;
})(typeof window !== 'undefined' ? window : globalThis);
