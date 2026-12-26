/**
 * Kontrollera banan (window.CourseCheck): what stands in the way of playing the course, listed in the publish dialog.
 *
 * The rules (core.check) only ask ctx, so they run without a browser; ctx() answers with what the round itself uses: the surface and the
 * water under the ball (localGetTerrainAt), the slope it rolls on (terrainSlopeAt), the flag's own check (pinSlopeCheck) and what a placed
 * object does to a ball (propHitAt).
 *   stop: the course cannot be published (the same rules publishCourse has always had: core.stops)
 *   bad:  the hole cannot be played as it is (a flag off the green or in water, a tee in water, a flag where no ball stops)
 *   look: it can be played, but is probably not meant (a tree in front of the tee, a length far from its par, ...)
 * Only 'stop' keeps a course from being published. A tap on a line opens the hole, the step and the place.
 * Not looked at: free-hand blocks and fences in front of a tee, and how hard a bunker is to get out of.
 */
(function (root) {
    'use strict';

    const TEES = ['red', 'yellow', 'white', 'black'];   // from the flag and out
    const TEE_SV = { red: 'röd', yellow: 'gul', white: 'vit', black: 'svart' };
    // m from the back tee over the aim point to the flag, by par: outside it the par is probably wrong. Wider than the map's own holes
    // (hole-generator.js TEMPLATES and CHARACTERS: 105-175, 245-400, 450-540, 545-600)
    const LENGTHS = { 3: [40, 240], 4: [200, 470], 5: [400, 640], 6: [490, 900] };
    const TEE_SLOPE = 4;          // % under a tee
    const WATER_CARRY = 150;      // m of water in one piece on the front tee's line
    const SHOT_CLEAR = 60;        // m in front of the tee that a normal tee shot has to clear
    const LAUNCH = { long: 11, short: 16 }, SHORT = 200;   // degrees; short: the first target is nearer than SHORT m
    const FAN = 2.5;              // degrees to either side: blocked when two of the three lines are
    const NEAR_LINE = 20, ENDS = 40;   // m from another hole's line; its first and last ENDS m do not count (the next tee is by the green)
    const RANK = { stop: 0, bad: 1, look: 2 };

    function dist(a, b) { return Math.hypot(a.x - b.x, a.z - b.z); }
    function teesOf(h) { return TEES.filter(function (k) { return h && h.tees && h.tees[k]; }).map(function (k) { return { key: k, x: h.tees[k].x, z: h.tees[k].z }; }); }
    function names(list) {
        const join = function (l, and) { return l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' ' + and + ' ' + l[l.length - 1]; };
        const cap = function (s) { return s.charAt(0).toUpperCase() + s.slice(1); };
        return { sv: cap(join(list.map(function (t) { return TEE_SV[t.key]; }), 'och')) + ' tee', en: cap(join(list.map(function (t) { return t.key; }), 'and')) + (list.length > 1 ? ' tees' : ' tee') };
    }
    function issue(level, id, hole, step, at, sv, en) { return { level: level, id: id, hole: hole, step: step, at: at ? { x: at.x, z: at.z } : null, sv: sv, en: en }; }

    // What publishing requires. A range has greens to aim at and one Range Tee, no holes to finish: none of it is asked of a range (until
    // 2026-12 its first green stopped it: "a Flag but no Tee markers")
    function stops(holes, range) {
        const out = [];
        if (range) return out;
        holes.forEach(function (h, i) {
            const tees = teesOf(h), flag = h && h.flag;
            if (!tees.length && !flag) {
                if (i === 0) out.push(issue('stop', 'first', 0, 'TEE', null, 'Banan behöver minst ett färdigt första hål, med tee och flagga', 'The course needs at least a finished first hole, with a tee and a flag'));
                return;
            }
            if (!flag) { out.push(issue('stop', 'no-flag', i, 'GREEN', tees[0], 'Flaggan saknas', 'The flag is missing')); return; }
            if (!tees.length) { out.push(issue('stop', 'no-tee', i, 'TEE', flag, 'Tee saknas', 'The tee is missing')); return; }
            for (let a = 0; a < tees.length; a++) for (let b = a + 1; b < tees.length; b++) {
                const da = dist(tees[a], flag), db = dist(tees[b], flag);
                if (da <= db) continue;
                out.push(issue('stop', 'tee-order', i, 'TEE', tees[a],
                    names([tees[a]]).sv + ' (' + Math.round(da) + ' m) ligger längre från flaggan än ' + TEE_SV[tees[b].key] + ' (' + Math.round(db) + ' m)',
                    names([tees[a]]).en + ' (' + Math.round(da) + ' m) is further from the flag than ' + tees[b].key + ' (' + Math.round(db) + ' m)'));
                return;
            }
        });
        return out;
    }

    // The line a hole is played along, with a point every step m: { x, z, d }. ends: its corners
    function line(from, h, step) {
        const ends = [from].concat(h.aimPoint ? [h.aimPoint] : [], [h.flag]), out = [];
        let d0 = 0;
        for (let k = 1; k < ends.length; k++) {
            const a = ends[k - 1], b = ends[k], L = dist(a, b);
            for (let s = 0; s < L; s += step) out.push({ x: a.x + (b.x - a.x) * s / L, z: a.z + (b.z - a.z) * s / L, d: d0 + s });
            d0 += L;
        }
        out.push({ x: h.flag.x, z: h.flag.z, d: d0 });
        return out;
    }

    // What meets a tee shot in its first metres: 'OBJECT', 'GROUND' or null
    function blocked(tee, h, ctx) {
        const to = h.aimPoint && dist(tee, h.aimPoint) > 1 ? h.aimPoint : h.flag, L = dist(tee, to);
        const up = Math.tan((L < SHORT ? LAUNCH.short : LAUNCH.long) * Math.PI / 180), dir = Math.atan2(to.z - tee.z, to.x - tee.x), y0 = ctx.height(tee.x, tee.z);
        const n = { OBJECT: 0, GROUND: 0 };
        [-FAN, 0, FAN].forEach(function (deg) {
            const a = dir + deg * Math.PI / 180, end = Math.min(SHOT_CLEAR, L - 5);
            for (let d = 1; d <= end; d += 0.5) {
                const x = tee.x + Math.cos(a) * d, z = tee.z + Math.sin(a) * d, over = y0 + 0.05 + d * up - ctx.height(x, z);
                if (over <= 0) { n.GROUND++; return; }
                if (ctx.hit(x, z, over)) { n.OBJECT++; return; }
            }
        });
        return n.OBJECT >= 2 ? 'OBJECT' : (n.GROUND >= 2 ? 'GROUND' : (n.OBJECT + n.GROUND >= 2 ? 'OBJECT' : null));
    }

    function check(holes, ctx) {
        const out = stops(holes, ctx.range);
        if (ctx.range) return out;
        const off = function (p) { return Math.abs(p.x) > ctx.half || Math.abs(p.z) > ctx.half; };
        holes.forEach(function (h, i) {
            const tees = teesOf(h), flag = h && h.flag;
            if (!flag || !tees.length) return;
            const add = function (level, id, step, at, sv, en) { out.push(issue(level, id, i, step, at, sv, en)); };

            // the flag
            const cup = ctx.cupAt(h);
            if (off(flag)) add('bad', 'flag-out', 'GREEN', flag, 'Flaggan står utanför banan', 'The flag stands outside the course');
            else if (ctx.water(flag.x, flag.z)) add('bad', 'flag-water', 'GREEN', flag, 'Flaggan står i vatten', 'The flag stands in water');
            else if (cup === 'OUT' || (cup === null && ctx.type(flag.x, flag.z) !== 'GREEN')) add('bad', 'flag-off', 'GREEN', flag, 'Flaggan står inte på en green', 'The flag does not stand on a green');
            else {
                const pin = ctx.pin(h);
                if (pin && pin.level === 'NO_REST') add('bad', 'flag-steep', 'GREEN', flag, 'Bollen stannar inte vid flaggan: greenen lutar för mycket', 'The ball will not stop at the flag: the green slopes too much');
                else if (pin && pin.level === 'STEEP') add('look', 'flag-hard', 'GREEN', flag, 'Svår flagga: greenen lutar över 3 % vid hålet', 'A hard pin: the green slopes more than 3 % at the hole');
            }
            let near = false;
            for (let r = 0; r <= 2 && !near; r++) for (let k = 0; k < 8 && !near; k++) near = ctx.hit(flag.x + Math.cos(k / 4 * Math.PI) * r, flag.z + Math.sin(k / 4 * Math.PI) * r, 0.3);
            if (near) add('look', 'flag-object', 'GREEN', flag, 'Ett objekt står alldeles intill flaggan', 'An object stands right by the flag');

            // the tees: one line for all of them with the same fault
            const each = function (level, id, bad, sv, en) {
                const l = tees.filter(bad);
                if (l.length) add(level, id, 'TEE', l[0], names(l).sv + ' ' + sv, names(l).en + ' ' + en[l.length > 1 ? 1 : 0]);
                return l;
            };
            each('bad', 'tee-out', off, 'står utanför banan', ['stands outside the course', 'stand outside the course']);
            const dry = function (t) { return !off(t) && !ctx.water(t.x, t.z); };
            each('bad', 'tee-water', function (t) { return !off(t) && !dry(t); }, 'står i vatten', ['stands in water', 'stand in water']);
            each('look', 'tee-slope', function (t) { return dry(t) && ctx.slope(t.x, t.z) > TEE_SLOPE; }, 'lutar över ' + TEE_SLOPE + ' %', ['slopes more than ' + TEE_SLOPE + ' %', 'slope more than ' + TEE_SLOPE + ' %']);
            const what = {};
            tees.forEach(function (t) { what[t.key] = dry(t) ? blocked(t, h, ctx) : null; });
            each('look', 'tee-blocked', function (t) { return what[t.key] === 'OBJECT'; }, 'har ett träd eller annat objekt i vägen för utslaget', ['has a tree or another object in the way of the tee shot', 'have a tree or another object in the way of the tee shot']);
            each('look', 'tee-hill', function (t) { return what[t.key] === 'GROUND'; }, 'har en brant i vägen för utslaget', ['has a slope in the way of the tee shot', 'have a slope in the way of the tee shot']);

            // the way to the green
            const long = tees.reduce(function (a, b) { return dist(b, flag) > dist(a, flag) ? b : a; }), short = tees.reduce(function (a, b) { return dist(b, flag) < dist(a, flag) ? b : a; });
            const way = line(long, h, 2), L = way[way.length - 1].d, par = h.par || 4, lim = LENGTHS[par];
            if (lim && (L < lim[0] || L > lim[1])) add('look', 'length', 'TEE', long, Math.round(L) + ' m är ' + (L < lim[0] ? 'kort' : 'långt') + ' för ett par ' + par, Math.round(L) + ' m is ' + (L < lim[0] ? 'short' : 'long') + ' for a par ' + par);
            if (h.aimPoint && !off(h.aimPoint) && ctx.water(h.aimPoint.x, h.aimPoint.z)) add('look', 'aim-water', 'TEE', h.aimPoint, 'Siktpunkten ligger i vatten', 'The aim point lies in water');
            if (par >= 4 && !way.some(function (p) { const t = ctx.type(p.x, p.z); return t === 'FAIRWAY' || t === 'SEMI-ROUGH'; })) add('look', 'fairway', 'FAIRWAY', way[way.length >> 1], 'Det finns ingen fairway mellan tee och green', 'There is no fairway between the tee and the green');
            let run = 0, most = 0, at = null, last = 0;
            line(short, h, 2).forEach(function (p) { run = ctx.water(p.x, p.z) ? run + p.d - last : 0; last = p.d; if (run > most) { most = run; at = p; } });
            if (most > WATER_CARRY) add('look', 'carry', 'TEE', at, Math.round(most) + ' m vatten att slå över', Math.round(most) + ' m of water to carry');
            holes.forEach(function (o, j) {
                if (j === i || !o) return;
                const mid = way.filter(function (p) { return p.d >= ENDS && p.d <= L - ENDS; });
                const hitBy = function (q) { return q && mid.some(function (p) { return dist(p, q) < NEAR_LINE; }); };
                const green = hitBy(o.flag), tee = !green && teesOf(o).find(hitBy);
                if (green || tee) add('look', 'crossing', 'FAIRWAY', green ? o.flag : tee, 'Hål ' + ctx.number(j) + (green ? ':s green' : ':s tee') + ' ligger i spellinjen', "Hole " + ctx.number(j) + (green ? "'s green" : "'s tee") + ' lies in the line of play');
            });
        });
        return out.sort(function (a, b) { return RANK[a.level] - RANK[b.level] || a.hole - b.hole; });
    }

    const api = { core: { stops: stops, check: check, blocked: blocked, line: line, LENGTHS: LENGTHS } };
    if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }
    root.CourseCheck = api;

    // ---- the course on the screen ----
    function say(sv, en) { return root.builderSay ? root.builderSay(sv, en) : sv; }
    function number(i) { return root.holeNumber ? root.holeNumber(i) : i + 1; }
    function isRange() { return !!root._isRangeMode || new URLSearchParams(root.location.search).get('mode') === 'range'; }
    function holes() { return (root.courseHoles || []).slice(0, root.MAX_HOLES || 3); }
    function hitter(list) {
        // only the objects near a tee shot or a flag are asked: a forest has thousands
        const spots = [];
        holes().forEach(function (h) { if (h && h.flag) { spots.push(h.flag); teesOf(h).forEach(function (t) { spots.push(t); }); } });
        const near = list.filter(function (o) { return o && spots.some(function (p) { return Math.abs(o.x - p.x) < SHOT_CLEAR + 25 && Math.abs(o.z - p.z) < SHOT_CLEAR + 25; }); });
        return function (x, z, over) {
            if (root.BuilderHouses && root.BuilderHouses.hitAt(x, z, over)) return true;
            for (let k = 0; k < near.length; k++) {
                const o = near[k];
                if (Math.abs(o.x - x) < 25 && Math.abs(o.z - z) < 25 && root.propHitAt(o, x, z, over)) return true;
            }
            return false;
        };
    }
    function ctx() {
        return {
            range: isRange(), half: (root.TERRAIN_SIZE || 600) / 2, number: number,
            height: function (x, z) { return root.getTerrainHeight(x, z); },
            type: function (x, z) { return root.localGetTerrainAt(x, -z).type; },
            // the ground the ball meets, not the water's own heights (isWaterSurface): an older course can have painted water only
            water: function (x, z) { return root.localGetTerrainAt(x, -z).type === 'WATER'; },
            slope: function (x, z) { const g = root.terrainSlopeAt(x, z); return Math.hypot(g.dhdx, g.dhdz) * 100; },
            cupAt: function (h) { return root.GreenPinZones ? root.GreenPinZones.cupAt(h, h.flag.x, h.flag.z) : null; },
            pin: function (h) { return root.pinSlopeCheck(h); },
            hit: hitter(root.placedTrees || [])
        };
    }
    function text(i) { return say('Hål ', 'Hole ') + number(i.hole) + ': ' + say(i.sv, i.en); }

    api.run = function () { return check(holes(), ctx()); };
    // what publishCourse asks: the first thing that keeps the course from being published, as text, or null
    api.stop = function () { const s = stops(holes(), isRange())[0]; return s ? text(s) : null; };

    // To the place: the hole, its step in the hole builder, the camera, and what it was about
    api.go = function (i) {
        const modal = document.getElementById('publish-modal');
        if (modal) modal.style.display = 'none';
        if (i.hole !== root.currentHoleIndex) root.changeHoleTo(i.hole);
        root.selectHoleComponent(i.step);
        const cam = root._arcadeCamera, ctl = root.controls;
        if (i.at && cam && ctl && ctl.target) {
            const y = root.getTerrainHeight(i.at.x, i.at.z);
            ctl.target.set(i.at.x, y, i.at.z);
            cam.position.set(i.at.x, y + 38, i.at.z + 42);
            ctl.update();
        }
        if (root.showBuildToast) root.showBuildToast(text(i), i.level === 'look' ? '#f59e0b' : '#ef4444');
    };

    const LOOK = { stop: { color: '#f87171', sv: 'Måste rättas före publicering', en: 'Has to be fixed before publishing' },
        bad: { color: '#fb923c', sv: 'Bör rättas', en: 'Should be fixed' }, look: { color: '#fbbf24', sv: 'Titta gärna på', en: 'Worth a look' } };
    // The list in the publish dialog. It is read anew each time the dialog opens (updatePublishPreview)
    api.show = function () {
        const box = document.getElementById('pub-check');
        if (!box) return;
        box.textContent = '';
        if (isRange()) { box.style.display = 'none'; return; }
        let list;
        try { list = api.run(); } catch (e) { console.error('course check', e); box.style.display = 'none'; return; }   // never in the way of publishing
        box.style.display = '';
        const row = function (tag, cls, t) { const e = document.createElement(tag); e.className = cls; e.textContent = t; box.appendChild(e); return e; };
        if (!list.length) { row('div', 'pub-check-ok', say('✓ Inga spelhinder hittades', '✓ Nothing found that gets in the way of play')); return; }
        let level = null;
        list.forEach(function (i) {
            if (i.level !== level) { level = i.level; row('div', 'pub-check-head', say(LOOK[level].sv, LOOK[level].en)).style.color = LOOK[level].color; }
            const b = row('button', 'pub-check-row', text(i));
            b.type = 'button';
            b.dataset.id = i.id;
            b.title = say('Visa på banan', 'Show on the course');
            b.onclick = function () { api.go(i); };
        });
    };
    api.open = function () {
        document.getElementById('publish-modal').style.display = 'flex';
        root.updatePublishPreview();
        const box = document.getElementById('pub-check');
        if (box) box.scrollIntoView({ block: 'nearest' });
    };
    // the dialog is open while the language is switched
    root.addEventListener('golf_lang_changed', function () { const m = document.getElementById('publish-modal'); if (m && m.style.display !== 'none') api.show(); });
})(typeof window !== 'undefined' ? window : this);
