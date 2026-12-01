// ================================================================
//  BALLONGJAKT MEASUREMENT (window.BalloonValidate) — how often the game would pop the wrong balloon, from launch monitor shots.
//
//  Ballongjakt judges a shot by where the game's ball flight first brings it down. For short and low shots (most kids' shots) that flight
//  is not checked against measured shots (Golf Combine says so too). This measures what that costs the game: for each launch monitor shot
//  of a round, the balloon the game popped (or none) against the balloon the launch monitor's own landing would have popped, with the same
//  balloons up.
//
//  The game keeps a log of its launch monitor shots on the device (balloon-play.js): the launch values as they came, the shot's aim, where
//  the game brought it down, the level and which balloons were up. toCSV/parseLog write and read it. The reference is the launch monitor's
//  own carry and side for the same shot: from the launch monitor's own app (a CSV export, matched to the log by shot-reference.js), or the
//  carry the bridge sent live (Open Connect's CarryDistance: a length only, no side).
//
//  Frames: the range frame of arcade-range-session.js (along: metres down the range from the tee; across: to the right). A reference is
//  carry (radial) and side (across the shot's aim line, right positive), so it is put in the range frame along the aim the shot was hit at:
//  down the aim line sqrt(carry² - side²), across it side. The game's landing is compared in the same aim frame.
//  A launch monitor's own carry is a second model of the flight (lm_calculated), not a measured landing: what is measured here is how often
//  the two models disagree about a balloon, not who is right.
//  No DOM. Used by tools/balloon-validation.js; tested in tests/test_balloon_validation.js.
// ================================================================
(function (root) {
    'use strict';
    const B = root.BalloonCore || (typeof require === 'function' ? require('./balloon-core.js') : null);

    // carry bands of the reference (metres), and what counts as a low shot (launch angle, degrees): the shots to watch for kids
    const BANDS = [[0, 20], [20, 40], [40, 60], [60, Infinity]];
    const LOW_LAUNCH = 12;
    const COLUMNS = ['t', 'round', 'level', 'player', 'shot', 'popped', 'hit', 'aim_along', 'aim_across', 'land_along', 'land_across',
                     'game_carry_m', 'game_side_m', 'ball_speed_mph', 'launch_deg', 'spin_rpm', 'spin_axis_deg', 'hla_deg', 'club_speed_mph',
                     'measured', 'estimated', 'lm_shot_number', 'device', 'lm_carry_m', 'physics', 'targets'];
    // a log written before the map editor has no targets column: it is read all the same (its rounds were all on ready levels)
    const OPTIONAL = { targets: 1 };

    function num(v) { return typeof v === 'number' && isFinite(v); }
    function r2(v) { return num(v) ? Math.round(v * 100) / 100 : null; }
    function mean(a) { return a.length ? a.reduce(function (s, v) { return s + v; }, 0) / a.length : null; }
    function median(a) { if (!a.length) return null; const s = a.slice().sort(function (x, y) { return x - y; }), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }
    function stat(a) { return { n: a.length, mean: r2(mean(a)), median: r2(median(a)), meanAbs: r2(mean(a.map(Math.abs))) }; }

    // the aim as a unit vector in the range frame, and its right hand
    function unit(aim) {
        if (!aim || !num(aim.along) || !num(aim.across)) return null;
        const l = Math.hypot(aim.along, aim.across);
        return l > 1e-6 ? { along: aim.along / l, across: aim.across / l } : null;
    }
    // a point of the range frame in the aim frame: { down, side } (down the aim line, across it, right positive)
    function toAim(aim, p) {
        const a = unit(aim);
        if (!a || !p || !num(p.along) || !num(p.across)) return null;
        return { down: p.along * a.along + p.across * a.across, side: -p.along * a.across + p.across * a.along };
    }
    // a reference (radial carry, side across the aim line) in the range frame; null without a side (a length only cannot place a landing)
    function refLanding(aim, carry, side) {
        const a = unit(aim);
        if (!a || !num(carry) || !num(side) || carry <= 0) return null;
        const down = Math.sqrt(Math.max(0, carry * carry - side * side));
        return { along: down * a.along - side * a.across, across: down * a.across + side * a.along };
    }

    // One logged shot against its reference ({ carry_m, side_m }, either may be null). The category:
    //   agree_pop      both pop the same balloon        agree_miss   neither pops one
    //   wrong_balloon  both pop, but not the same one   false_pop    the game pops one, the launch monitor's landing none
    //   missed_pop     the launch monitor's landing pops one, the game none
    //   length_only    the reference has no side: only the carry is compared, no balloon
    // the balloons a logged shot was hit at: a ready level by its name, an arena of one's own from its targets column
    function targetsOf(row) {
        if (row && row.level === 'custom') {
            const t = String(row.targets || '').split(';').map(function (x) { const p = x.split(':'); return { along: Number(p[0]), across: Number(p[1]) }; });
            return B.arenaTargets({ targets: t });
        }
        return row ? B.targets(row.level) : null;
    }
    function compare(row, ref) {
        const ts = targetsOf(row);
        if (!ts || !row || !ref) return null;
        const popped = String(row.popped || '000').split('').map(function (c) { return c === '1'; });
        const game = B.judge(ts, popped, { along: row.land_along, across: row.land_across });
        const aim = { along: row.aim_along, across: row.aim_across };
        const gameAim = toAim(aim, { along: row.land_along, across: row.land_across });
        const gameCarry = gameAim ? Math.hypot(gameAim.down, gameAim.side) : null;
        const out = { level: row.level, launch: num(row.launch_deg) ? row.launch_deg : null, ballSpeed: num(row.ball_speed_mph) ? row.ball_speed_mph : null,
                      refCarry: num(ref.carry_m) ? ref.carry_m : null, refSide: num(ref.side_m) ? ref.side_m : null,
                      gameHit: game ? game.hit : null, loggedHit: num(row.hit) && row.hit >= 0 ? row.hit : null, refHit: null, category: null,
                      dCarry: gameCarry !== null && num(ref.carry_m) ? r2(gameCarry - ref.carry_m) : null, dDown: null, dSide: null };
        const land = refLanding(aim, ref.carry_m, ref.side_m);
        if (!land) { out.category = out.dCarry !== null ? 'length_only' : null; return out; }
        const rj = B.judge(ts, popped, land), refAim = toAim(aim, land);
        out.refHit = rj ? rj.hit : null;
        if (gameAim && refAim) { out.dDown = r2(gameAim.down - refAim.down); out.dSide = r2(gameAim.side - refAim.side); }
        const g = out.gameHit, r = out.refHit;
        out.category = g === null && r === null ? 'agree_miss' : (g !== null && r !== null ? (g === r ? 'agree_pop' : 'wrong_balloon') : (g !== null ? 'false_pop' : 'missed_pop'));
        return out;
    }

    const CATS = ['agree_pop', 'agree_miss', 'wrong_balloon', 'false_pop', 'missed_pop'];
    // A group of compared shots: how many of each category, the share where the game and the launch monitor disagree about a balloon, and
    // the game's error against the reference (game minus reference: + = the game flies it longer / further right)
    function group(results) {
        const full = results.filter(function (x) { return x && CATS.indexOf(x.category) >= 0; });
        const counts = {};
        CATS.forEach(function (c) { counts[c] = full.filter(function (x) { return x.category === c; }).length; });
        const wrong = counts.wrong_balloon + counts.false_pop + counts.missed_pop;
        return { n: full.length, lengthOnly: results.filter(function (x) { return x && x.category === 'length_only'; }).length, counts: counts,
                 wrong: wrong, wrongRate: full.length ? r2(wrong / full.length) : null,
                 dCarry: stat(results.filter(function (x) { return x && num(x.dCarry); }).map(function (x) { return x.dCarry; })),
                 dDown: stat(full.filter(function (x) { return num(x.dDown); }).map(function (x) { return x.dDown; })),
                 dSide: stat(full.filter(function (x) { return num(x.dSide); }).map(function (x) { return x.dSide; })) };
    }
    function bandOf(m) { for (const b of BANDS) if (m >= b[0] && m < b[1]) return b; return null; }
    function bandLabel(b) { return b[1] === Infinity ? b[0] + '+ m' : b[0] + '–' + b[1] + ' m'; }
    // The report: all shots, per level, per band of the reference's carry, and the low shots (launch under LOW_LAUNCH) apart
    function summary(results) {
        const ok = results.filter(Boolean);
        const byLevel = {};
        B.LEVEL_KEYS.forEach(function (l) { const g = ok.filter(function (x) { return x.level === l; }); if (g.length) byLevel[l] = group(g); });
        const byBand = [];
        BANDS.forEach(function (b) { const g = ok.filter(function (x) { return num(x.refCarry) && bandOf(x.refCarry) === b; }); if (g.length) byBand.push(Object.assign({ band: bandLabel(b) }, group(g))); });
        const low = ok.filter(function (x) { return num(x.launch) && x.launch < LOW_LAUNCH; });
        return { all: group(ok), byLevel: byLevel, byBand: byBand, low: group(low),
                 // the game's own record against the rule now: a logged pop the rule does not give again means the log and the rule differ
                 logMismatch: ok.filter(function (x) { return x.loggedHit !== x.gameHit; }).length };
    }

    // ---- the log as a CSV file ----------------------------------------------------------------------------------------------------
    function cell(v) {
        if (v === null || v === undefined) return '';
        const s = Array.isArray(v) ? v.join(';') : String(v);
        return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    }
    function toCSV(rows) {
        return COLUMNS.join(',') + '\n' + (rows || []).map(function (r) { return COLUMNS.map(function (c) { return cell(r[c]); }).join(','); }).join('\n') + ((rows || []).length ? '\n' : '');
    }
    function splitLine(line) {
        const out = []; let cur = '', q = false;
        for (let i = 0; i < line.length; i++) {
            const ch = line[i];
            if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
            else if (ch === '"') q = true; else if (ch === ',') { out.push(cur); cur = ''; } else cur += ch;
        }
        out.push(cur);
        return out;
    }
    const TEXT = { round: 1, level: 1, popped: 1, device: 1, physics: 1, targets: 1 };
    const LIST = { measured: 1, estimated: 1 };
    // parseLog(text) -> { rows, refused }: the game's own file, nothing else (its header must be the game's columns)
    function parseLog(text) {
        if (typeof text !== 'string' || !text.trim()) return { rows: [], refused: 'empty_file' };
        const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter(function (l) { return l.trim(); });
        const head = splitLine(lines[0]).map(function (h) { return h.trim(); });
        if (COLUMNS.some(function (c) { return !OPTIONAL[c] && head.indexOf(c) < 0; })) return { rows: [], refused: 'not_a_balloon_log' };
        const rows = lines.slice(1).map(function (l, i) {
            const v = splitLine(l), r = { line: i + 2 };
            head.forEach(function (h, k) {
                if (COLUMNS.indexOf(h) < 0) return;
                const s = (v[k] || '').trim();
                if (LIST[h]) r[h] = s ? s.split(';') : [];
                else if (TEXT[h]) r[h] = s;
                else r[h] = s === '' ? null : Number(s);
            });
            return r;
        });
        return { rows: rows, refused: null };
    }
    // A logged shot as shot-reference.js matches shots to the rows of the launch monitor's export (the same launch values, the same shot number)
    function asShot(row, i) {
        return { cid: 'log' + i, source: 'LM', ballSpeed: row.ball_speed_mph, launch: row.launch_deg, spin: row.spin_rpm, hla: row.hla_deg,
                 estimated: row.estimated || [], raw: num(row.lm_shot_number) ? { shotNumber: row.lm_shot_number } : {} };
    }

    const api = { BANDS: BANDS, LOW_LAUNCH: LOW_LAUNCH, COLUMNS: COLUMNS, CATS: CATS, toAim: toAim, refLanding: refLanding, compare: compare, group: group, summary: summary,
                  toCSV: toCSV, parseLog: parseLog, asShot: asShot };
    root.BalloonValidate = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
