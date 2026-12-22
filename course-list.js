/**
 * What the lists of courses have in common (window.CourseList), on a computer (courses.html) and on a phone (arcade_mobile_hub.html): the filter for
 * the number of holes, the search, how long a course is from each tee, and where the server's list is asked for.
 *
 * A course is what GET /api/courses answers: hole_count, total_par, tees, tee_lengths { yellow: metres }, cover (the address of its picture).
 * The lengths follow the player's unit (metres or yards), as in the start dialog (round-setup.js, loaded before this file). Words: i18n.js (cl_).
 * Pure but for the words: tests/test_course_list.js.
 */
(function (root) {
    'use strict';

    // the number of holes to choose from: what is asked of the server (?holes=) and the word for it
    const HOLES = [['', 'cl_all'], ['1-3', 'cl_short_holes'], ['6', null], ['9', null], ['18', null]];

    function T(key, vars) {
        let s = root.t ? root.t(key) : key;
        for (const k in vars || {}) s = s.split('{' + k + '}').join(String(vars[k]));
        return s;
    }
    function sv() { return !(root.getGolfLanguage && root.getGolfLanguage() === 'en'); }

    function filterText(value, word) { return word ? T(word) : T('rs_holes', { n: value }); }
    function holesText(n) { return Number(n) === 1 ? T('rs_hole') : T('rs_holes', { n: n }); }
    // does a course of n holes belong under the filter ('' all, '18', '1-3')
    function fits(n, filter) {
        const m = /^(\d+)(?:-(\d+))?$/.exec(filter || '');
        return !m || (Number(n) >= +m[1] && Number(n) <= +(m[2] || m[1]));
    }
    // the search in what the page has already (the collections); the courses are searched by the server
    function matches(row, q) {
        const s = String(q || '').trim().toLowerCase();
        return !s || [row.name, row.author, row.id].some(function (v) { return String(v || '').toLowerCase().indexOf(s) >= 0; });
    }
    function listPath(o) {
        const p = [];
        if (o.sort && o.sort !== 'new') p.push('sort=' + encodeURIComponent(o.sort));
        if (o.q) p.push('q=' + encodeURIComponent(o.q));
        if (o.holes) p.push('holes=' + encodeURIComponent(o.holes));
        if (o.offset) p.push('offset=' + o.offset);
        return '/api/courses' + (p.length ? '?' + p.join('&') : '');
    }

    function number(v) { return String(Math.round(v)).replace(/\B(?=(\d{3})+$)/g, sv() ? '\u00a0' : ','); }
    function unit(m) { return root.RoundSetup.meters() ? { v: m, u: 'm' } : { v: m / 0.9144, u: 'yd' }; }
    function lengthText(m) { const x = unit(m); return number(x.v) + ' ' + x.u; }
    // the lengths there are, the longest first: [['white', 5812], ['yellow', 5390]]
    function byLength(lengths) {
        return Object.keys(lengths || {}).filter(function (t) { return lengths[t] > 0; }).map(function (t) { return [t, lengths[t]]; }).sort(function (a, b) { return b[1] - a[1]; });
    }
    // one line for a card: "4 902–5 812 m", "912 m" when it is the same from every tee, '' when it is not known
    function rangeText(lengths) {
        const list = byLength(lengths);
        if (!list.length) return '';
        const hi = lengthText(list[0][1]), lo = lengthText(list[list.length - 1][1]);
        return lo === hi ? hi : number(unit(list[list.length - 1][1]).v) + '\u2013' + hi;
    }
    // for the start dialog, where the tee is chosen: "Vit 5 812 m, gul 5 390 m", '' when there is nothing to choose between
    function teesText(lengths) {
        const list = byLength(lengths);
        if (list.length < 2) return '';
        return list.map(function (x, i) { const w = T('rs_tee_' + x[0]); return (i ? w.toLowerCase() : w) + ' ' + lengthText(x[1]); }).join(', ');
    }
    // "3 hål, par 12, 912 m": only what is known
    function factsText(c) {
        return [c.hole_count ? holesText(c.hole_count) : '', c.total_par ? 'par ' + c.total_par : '', rangeText(c.tee_lengths)].filter(Boolean).join(', ');
    }

    const api = { HOLES: HOLES, filterText: filterText, holesText: holesText, fits: fits, matches: matches, listPath: listPath, lengthText: lengthText, byLength: byLength, rangeText: rangeText, teesText: teesText, factsText: factsText };
    root.CourseList = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
