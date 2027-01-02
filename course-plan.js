// The course planner (course_plan.html?area=<id>): the land saved on the world map, three proposals of 18 holes on it or holes drawn by hand; moved,
// locked, laid out again round the locked ones; and then all 18 built in 3D in one go (osm-batch.js) and opened one by one in the builder.
// The planner is tools/course-land/route-core.js, run in threads of its own (course-plan-worker.js), the picture draw.js, the words course-plan-text.js.
(function () {
    'use strict';
    const Land = window.CourseLand, Q = window.CourseRoute, Draw = window.CourseDraw, Core = window.WorldMapCore, T = window.t, $ = function (id) { return document.getElementById(id); };
    const AREAS = 'golf_areas', PLANS = 'golf_plans', STYLES = ['natur', 'vatten', 'langd', 'egen'], CLUB = 18, LONGEST = 700, NEAREST = 60;   // CLUB: the clubhouse, among the holes that can be chosen
    const sv = window.getGolfLanguage() === 'sv', esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
    const say = function (key, o) { return T(key).replace(/\{(\w+)\}/g, function (m, k) { return o && o[k] !== undefined ? o[k] : m; }); }, num = function (v) { return Math.round(v).toLocaleString(sv ? 'sv-SE' : 'en-GB'); };
    const metric = window.golfMeters(), inUnit = function (m) { return num(metric ? m : m / 0.9144); }, len = function (m) { return inUnit(m) + (metric ? ' m' : ' yd'); };   // a length in the player's unit, as in the round
    const read = function (k, or) { try { return JSON.parse(localStorage.getItem(k)) || or; } catch (e) { return or; } }, clone = function (o) { return JSON.parse(JSON.stringify(o)); };
    const LOCK = '<path d="M5 11h14v10H5z" fill="#24402f"/><path d="M8 11V8a4 4 0 0 1 8 0v3" fill="none" stroke="#24402f" stroke-width="2.6"/>';
    const wanted = new URLSearchParams(location.search).get('area'), areas = read(AREAS, []), area = areas.find(function (a) { return a.id === wanted; }) || (wanted ? null : areas[0]) || null;
    document.title = 'Golf OS — ' + T('cp_title'); $('stop').textContent = T('cp_stop');

    // keep: what is remembered of this area: { at, style, courses, first (the proposals as they came), nature (when chosen by hand), seed (what the greens, bunkers and fairways are drawn from), built: { id, col, style, sig, seed } }
    let land = null, packed = null, keep = null, style = 'natur', cur = null, full = null, bad = [], details = [], past = [], ahead = [], sel = -1, view = null, note = '', failed = false;
    // laying: a hole being drawn, { tee } once its tee is there; asking: the question before the building; making: the land being made ready for it; built: the course's card in its collection
    let laying = null, asking = false, making = false, built = null;
    // what grows there and the colours of the ground (tools/course-land/nature.js): that of the place, as the server says, or the one chosen here
    let ofPlace = 'norden'; const Nature = window.CourseNature, nature = function () { return keep && Nature.NAMES.indexOf(keep.nature) >= 0 ? keep.nature : ofPlace; };
    const S = window.coursePlanState = { get cur() { return cur; }, get bad() { return bad; }, get details() { return details; }, get busy() { return !!task; }, get land() { return land; }, get view() { return view; }, get seeking() { return searches.length; } };   // (for the tests)

    // ---------- the course as it is now ----------
    const whole = function () { return cur && cur.holes.length === 18; }, planned = function (s) { return s === 'egen' ? 'natur' : s; }, locked = function () { return cur.holes.map(function (h) { return !!h.lock; }); };
    const WALKS = /^(walk to the tee|green far from|holes$)/;   // (nobody walks the course in the game: the planner keeps the holes together, a hand may lay them as it likes)
    function measure(rough) {
        const c = { club: cur.club || { x: 0, y: 0 }, holes: cur.holes }; full = Q.measure(land, c, planned(style)); full.club = cur.club;
        bad = Q.check(land, { club: c.club, holes: full.holes }, rough ? 10 : 5).filter(function (b) { return !WALKS.test(b.rule) && (b.hole || cur.club); });
        if (!rough) cur.ponds = style === 'vatten' ? Q.dig(land, full, 7, (cur.ponds || []).filter(function (p) { return cur.holes[p.hole - 1] && cur.holes[p.hole - 1].lock; })) : [];
        const wet = (cur.ponds || []).map(function (p) { return Math.round(p.x) + ' ' + Math.round(p.y) + ' ' + p.r; }).join();   // (a bunker gives way to a pond)
        const how = { seed: drawnFrom(), ponds: cur.ponds, golf: Nature.get(nature()).golf };
        details.length = cur.holes.length; cur.holes.forEach(function (h, i) { const key = h.par + '|' + h.pts.join() + '|' + wet + '|' + how.seed + nature(); if (!details[i] || details[i].key !== key) { details[i] = Q.drawn(land, h, i, how); details[i].key = key; } });
    }
    // the seed the holes are drawn from. A course that is built, or half built, goes on as it was begun: one from before there were seeds without any
    function drawnFrom() { const b = keep.built; return b && whole() && b.style === style && b.sig === mark() ? b.seed : keep.seed + STYLES.indexOf(planned(style)); }
    const snap = function () { return JSON.stringify(cur); };
    function changed(before) { past.push(before); if (past.length > 60) past.shift(); ahead = []; save(); }
    function save() { keep.style = style; if (cur) keep.courses[style] = cur; const all = read(PLANS, {}); all[area.id] = keep; try { localStorage.setItem(PLANS, JSON.stringify(all)); } catch (e) { note = T('cp_full'); } }
    // what would be built, as a short mark: the same drawing has the same one
    function mark() { let h = 5381; const s = JSON.stringify([cur.club, cur.holes.map(function (q) { return [q.par, q.pts]; }), cur.ponds.length]); for (let i = 0; i < s.length; i++) h = (Math.imul(h, 33) ^ s.charCodeAt(i)) >>> 0; return style + h.toString(36) + (nature() === 'norden' ? '' : nature()); }

    // ---------- the picture ----------
    const svg = $('svg'), NS = 'http://www.w3.org/2000/svg', group = {}; ['ground', 'under', 'water', 'over', 'top'].forEach(function (g) { group[g] = svg.appendChild(document.createElementNS(NS, 'g')); });
    const top = function () { return land.y0 + land.h * land.step; }, X = function (x) { return (x - land.x0).toFixed(1); }, Y = function (y) { return (top() - y).toFixed(1); };
    const size = function () { const r = svg.getBoundingClientRect(); return { w: Math.max(1, r.width), h: Math.max(1, r.height), l: r.left, t: r.top }; };
    // view: the picture's metres at the middle of the screen, and metres a pixel
    let shown = null, late = false;   // the size the picture was last drawn for; late: the map got another size while something was dragged
    function show() { const s = shown = size(); svg.setAttribute('viewBox', [view.x - s.w * view.k / 2, view.y - s.h * view.k / 2, s.w * view.k, s.h * view.k].join(' ')); }
    function fit() { const f = Draw.frame(land), s = size(); view = { x: f[0] + f[2] / 2, y: f[1] + f[3] / 2, k: Math.max(f[2] / s.w, f[3] / s.h) * 0.96 }; view.max = view.k * 1.5; view.whole = true; show(); }
    function zoom(f, px, py) {
        const s = size(), dx = (px == null ? s.w / 2 : px - s.l) - s.w / 2, dy = (py == null ? s.h / 2 : py - s.t) - s.h / 2, k = Math.max(0.15, Math.min(view.max, view.k * f));
        view.x += dx * (view.k - k); view.y += dy * (view.k - k); view.k = k; view.whole = false; show(); marks();
    }
    const world = function (e) { const s = size(); return { x: land.x0 + view.x + (e.clientX - s.l - s.w / 2) * view.k, y: top() - view.y - (e.clientY - s.t - s.h / 2) * view.k }; };
    function drawLand() {
        const p = Draw.pixels(land), c = document.createElement('canvas'); c.width = p.W; c.height = p.H; const x = c.getContext('2d'), im = x.createImageData(p.W, p.H);
        for (let i = 0, k = 0; i < p.rgb.length; i += 3, k += 4) { im.data[k] = p.rgb[i]; im.data[k + 1] = p.rgb[i + 1]; im.data[k + 2] = p.rgb[i + 2]; im.data[k + 3] = 255; }
        x.putImageData(im, 0, 0);
        group.ground.innerHTML = '<image href="' + c.toDataURL() + '" width="' + land.w * land.step + '" height="' + land.h * land.step + '"/>'; group.water.innerHTML = Draw.water(land);
    }
    function draw() {
        if (!cur) { group.under.innerHTML = group.top.innerHTML = ''; group.over.innerHTML = Draw.layers({ land: land, course: { holes: [] }, detail: [] }).over; return; }
        const l = Draw.layers({ land: land, course: full, detail: details, ponds: cur.ponds, bad: bad, walks: !!whole() }); group.under.innerHTML = l.under; group.over.innerHTML = l.over; marks();
    }
    // the numbers, the locks, the chosen hole and what can be dragged on it: the same size on the screen however far in
    function marks() {
        if (!cur) return; const k = view.k, z = Math.max(1, Math.min(2, 0.8 * k)); let s = Draw.labels({ land: land, course: full, house: sv ? 'HUS' : 'CLUB' }, z);
        const padlock = function (x, y) { const r = 9 * z;   /* (beside the number it belongs to, not on it) */ return '<g transform="translate(' + (+X(x) - r / 2) + ',' + (+Y(y) - r / 2) + ') scale(' + r / 24 + ')"><circle cx="12" cy="13" r="15" fill="#fff"/>' + LOCK + '</g>'; };
        cur.holes.forEach(function (h, i) { if (!h.lock || style === 'egen' && !whole()) return; const p = h.pts, a = Math.atan2(p[3] - p[1], p[2] - p[0]); s += padlock(p[0] - Math.cos(a) * (5 + 12 * z) + 14 * z, p[1] - Math.sin(a) * (5 + 12 * z) + 14 * z); });
        if (cur.lockClub && whole()) s += padlock(cur.club.x + 18 * z, cur.club.y + 16 * z);
        const dot = function (x, y, r) { return '<circle cx="' + X(x) + '" cy="' + Y(y) + '" r="' + r * k + '" fill="#d6f08c" fill-opacity=".55" stroke="#fff" stroke-width="' + 3 * k + '"/>'; };
        if (sel >= 0 && sel < 18) {
            const p = cur.holes[sel].pts, l = details[sel].line, q = []; for (let i = 0; i < l.length; i += 2) q.push(X(l[i]) + ',' + Y(l[i + 1]));
            s += '<polyline points="' + q.join(' ') + '" fill="none" stroke="#d6f08c" stroke-width="' + 4 * k + '"/>'; for (let i = 0; i < p.length; i += 2) s += dot(p[i], p[i + 1], i && i < p.length - 2 ? 10 : 13);
        } else if (sel === CLUB) s += dot(cur.club.x, cur.club.y, 20);
        if (laying && laying.tee) { const t = laying.tee, to = laying.to; if (to) s += '<line x1="' + X(t.x) + '" y1="' + Y(t.y) + '" x2="' + X(to.x) + '" y2="' + Y(to.y) + '" stroke="#d6f08c" stroke-width="' + 4 * k + '" stroke-dasharray="' + 10 * k + ' ' + 7 * k + '"/>'; s += dot(t.x, t.y, 13); }
        group.top.innerHTML = s;
    }

    // ---------- the words ----------
    const RULES = { 'length': 'length', 'boundary': 'boundary', 'house': 'house', 'tee in water': 'tee_wet', 'green in water': 'green_wet', 'landing in water': 'land_wet', 'steep green': 'green_steep', 'steep landing': 'land_steep', 'climb': 'climb', 'fall': 'fall', 'carry': 'carry', 'green by a road': 'green_road', 'tee on a road': 'tee_road', 'clubhouse in play': 'in_play' };
    const HOUSE = { 'clubhouse in water': 'club', 'clubhouse outside': 'club_out', 'clubhouse on a house': 'club_house', 'clubhouse on a road': 'club_road', 'clubhouse in play': 'club_play' };   // (of no hole's own)
    function says(b, from) {
        const o = { v: /^steep/.test(b.rule) ? num(b.value) : len(b.value), o: b.other === from ? b.hole : b.other };
        if (/^too close/.test(b.rule)) return say('cp_b_close', o); if (/^fairway close/.test(b.rule)) return say('cp_b_fairway', o); if (/^tee in the line/.test(b.rule)) return say('cp_b_tee', o);
        if (b.rule === 'length') { const h = cur.holes[b.hole - 1], R = Q.LEN[h.par]; o.par = h.par; o.a = inUnit(R[0]); o.b = len(R[1]); }
        return RULES[b.rule] ? say('cp_b_' + RULES[b.rule], o) : b.rule;
    }
    const faulty = function () { return cur.holes.map(function (h, i) { return of(i).length ? i + 1 : 0; }).filter(Boolean); }, these = function (f) { return f.length === 1 ? f[0] : f.slice(0, -1).join(', ') + ' ' + T('cp_and') + ' ' + f[f.length - 1]; };
    const of = function (i) { return bad.filter(function (b) { return b.hole === i + 1 || b.other === i + 1; }); };
    const button = function (id, key, o) { o = o || {}; return '<button type="button" id="' + id + '"' + (o.main ? ' class="main"' : '') + (o.off ? ' disabled' : '') + (o.on !== undefined ? ' aria-pressed="' + !!o.on + '"' : '') + '>' + (o.text || T(key)) + '</button>'; };
    const row = function (list) { const s = list.filter(Boolean).join(''); return s ? '<div class="row">' + s + '</div>' : ''; };
    // (a course half built is gone on with only inside the boundary it was begun with: the plates left are made from it. One whose boundary was not kept, built before it was, is taken as it is)
    const bounds = function () { return area.ring.map(function (p) { return p[0].toFixed(5) + ',' + p[1].toFixed(5); }).join(';'); };
    const sameAsBuilt = function () { return !!(built && keep.built && whole() && keep.built.sig === mark() && (built.filled === 18 || !keep.built.ring || keep.built.ring === bounds())); };
    const playLink = function () { return 'arcade.html?v=' + Date.now() + '&course=' + encodeURIComponent(built.plates[0].code) + '&collection=' + encodeURIComponent(keep.built.col) + '&plate=0&autorun=setup'; };
    const openLink = function (i) { return 'arcade.html?v=' + Date.now() + '&autorun=edit_build&edit=' + encodeURIComponent(built.plates[i].code) + '&collection=' + encodeURIComponent(keep.built.col) + '&slot=' + i; };

    function tabs() {
        $('styles').innerHTML = STYLES.map(function (s) {
            const c = s === style ? cur : keep && keep.courses[s]; let t = s === 'egen' ? T('cp_own_none') : searches.some(function (q) { return q.propose === s; }) ? T('cp_wait') : '–';
            if (c && c.holes.length && land) { let m = 0; c.holes.forEach(function (h) { for (let i = 2; i < h.pts.length; i += 2) m += Math.hypot(h.pts[i] - h.pts[i - 2], h.pts[i + 1] - h.pts[i - 1]); }); t = len(m); }
            return '<button type="button" data-s="' + s + '" id="s-' + s + '" aria-pressed="' + (s === style) + '"' + (land ? '' : ' disabled') + '>' + T('cp_' + s) + '<span>' + t + '</span></button>';
        }).join('');
    }
    function words() {
        const focus = document.activeElement && document.activeElement.id, more = $('more') && $('more').open, busy = !!task || making, L = cur ? locked() : [], n = L.filter(Boolean).length, card = $('card'), was = card.scrollLeft, wasN = ($('natures') || {}).scrollLeft || 0; let s = '', d = '';
        $('undo').disabled = busy || !past.length; $('again').disabled = busy || !ahead.length; tabs();
        card.hidden = !cur || !cur.holes.length; svg.classList.toggle('drawing', !!laying);
        if (cur) card.innerHTML = cur.holes.map(function (h, i) { const f = of(i).length; return '<button type="button" data-i="' + i + '" id="h' + i + '" data-par="' + h.par + '" aria-pressed="' + (sel === i) + '"' + (f ? ' class="bad"' : '') + ' aria-label="' + esc(say('cp_hole', { n: i + 1, par: h.par, m: len(full.holes[i].length) })) + '"><b>' + (i + 1) + '</b><span>' + inUnit(full.holes[i].length) + '</span>' + (h.lock && whole() ? '<svg viewBox="0 0 24 24" aria-hidden="true">' + LOCK + '</svg>' : '') + '</button>'; }).join('');
        card.scrollLeft = was;
        const P = function (t, c) { return t ? '<p' + (c ? ' class="' + c + '"' : '') + '>' + t + '</p>' : ''; };
        if (!area) { s = '<h2>' + T('cp_no_area') + '</h2>' + P(T('cp_no_area_how')); d = '<div class="row"><a class="main" href="world_map.html">' + T('cp_to_map') + '</a></div>'; }
        else if (!land) { s = P(T(failed ? 'cp_fetch_failed' : 'cp_fetching'), 'say'); if (failed) d = row([button('refetch', 'cp_try', { main: true })]); }
        else if (asking) {
            s = '<h2>' + (sameAsBuilt() && built.filled ? say(built.filled === 17 ? 'cp_go_on1' : 'cp_go_on', { a: built.filled + 1 }) + '?' : T('cp_ask')) + '</h2>' + (!sameAsBuilt() && faulty().length ? P(say(faulty().length === 1 ? 'cp_ask_bad1' : 'cp_ask_bad', { n: these(faulty()) }), 'bad') : '') + P(T('cp_ask_how') + (matchMedia('(pointer: coarse)').matches ? ' ' + T('cp_ask_phone') : '')) + (built && !sameAsBuilt() ? P(T('cp_ask_new')) : ''); d = row([button('ask-no', 'cp_ask_no', { off: making }), button('ask-yes', making ? 'cp_making' : 'cp_ask_yes', { main: true, off: making })]) + P(note && esc(note), 'bad');
        } else if (laying) {
            const at = { n: cur.holes.length + 1 }, t = laying.tee, m = t && laying.to ? Math.hypot(laying.to.x - t.x, laying.to.y - t.y) : 0;
            s = '<h2>' + say(t ? 'cp_green' : 'cp_tee', at) + '</h2>' + P(note ? esc(note) : m ? say('cp_from_tee', { m: len(m), par: m < 243 ? 3 : m < 432 ? 4 : 5 }) : T('cp_draw_hint'), note ? 'bad' : ''); d = row([button('drawn', 'cp_drawn')]);
        } else if (!cur) s = task ? P(T('cp_' + style + '_what')) : P(T('cp_none'), 'say');
        else if (!cur.holes.length) { s = '<h2>' + T('cp_own_start') + '</h2>' + P(T('cp_own_how')) + P(esc(note), 'say'); d = row([button('draw', '', { main: true, text: say('cp_draw', { n: 1 }), off: busy }), button('rest', 'cp_all_mine', { off: busy })]); }
        else {
            if (sel >= 0 && sel < 18) {
                const h = full.holes[sel], f = [], open = sameAsBuilt() && built.plates[sel];
                if (h.drop > 2) f.push(say('cp_falls', { n: len(h.drop) })); if (h.rise > 2) f.push(say('cp_climbs', { n: len(h.rise) })); if (h.carry > 5) f.push(say('cp_carry', { n: len(h.carry) })); else if (h.water || cur.ponds.some(function (p) { return p.hole === sel + 1; })) f.push(T('cp_beside')); if (h.roads) f.push(T('cp_crosses')); if (!f.length) f.push(T('cp_level'));
                s = '<h2>' + say('cp_hole', { n: sel + 1, par: h.par, m: len(h.length) }) + '</h2>' + P(f.join(', ')) + of(sel).map(function (b) { return P(esc(says(b, sel + 1)), 'bad'); }).join('');
                d = (open ? '<div class="row"><a class="main" id="open" href="' + openLink(sel) + '">' + T('cp_open') + '</a></div>' : '') +
                    '<div class="row">' + button('lock', L[sel] ? 'cp_unlock' : 'cp_lock', { on: L[sel], off: busy }) + (whole() ? button('redo1', 'cp_one', { off: busy }) : button('remove', 'cp_remove', { off: busy })) +
                    '<div class="par" role="group" aria-label="' + T('cp_par') + '">' + [3, 4, 5].map(function (p) { return '<button type="button" id="p' + p + '" data-p="' + p + '" aria-pressed="' + (p === h.par) + '" aria-label="' + T('cp_par') + ' ' + p + '"' + (busy ? ' disabled' : '') + '>' + p + '</button>'; }).join('') + '</div></div>';
            } else if (sel === CLUB) { s = '<h2>' + T('cp_club') + '</h2>' + P(T('cp_club_how')); d = row([button('lock', cur.lockClub ? 'cp_unlock' : 'cp_lock', { on: cur.lockClub, off: busy })]); }
            else if (!whole()) s = '<h2>' + say('cp_sum_some', { n: cur.holes.length, m: len(full.total) }) + '</h2>' + P(T('cp_tap'));
            else {
                const F = Q.facts(land, full), w = F.water + cur.ponds.length;
                s = '<h2>' + say('cp_sum', { par: F.par, m: len(F.length) }) + '</h2>' + P([T('cp_' + style + '_what'), [w === 1 ? T('cp_s_water1') : say('cp_s_water', { n: w }) + (cur.ponds.length ? ' (' + say('cp_s_dug', { n: cur.ponds.length }) + ')' : ''), F.roads === 1 ? T('cp_s_road') : F.roads ? say('cp_s_roads', { n: F.roads }) : '', F.cleared >= 1 ? say('cp_s_clear', { n: num(F.cleared) }) : ''].filter(Boolean).join(', ') + '.', built ? '' : T('cp_tap')].join(' '));
            }
            if (sel < 0) {
                const f = faulty(), house = bad.find(function (b) { return HOUSE[b.rule]; }); if (f.length) s += P(say(f.length === 1 ? 'cp_b_one' : 'cp_b_many', { n: these(f) }), 'bad'); if (house) s += P(say('cp_b_' + HOUSE[house.rule], { o: house.other }), 'bad');
                if ((f.length || house) && land.size.usable < Core.NONE) s += P(say('cp_small', { n: num(land.size.usable), m: Core.WANT }), 'bad');
                if (built && whole()) s = (sameAsBuilt() ? (built.filled === 18 ? P('<b>' + T('cp_built') + '.</b> ' + T('cp_built_how'), 'say') : P('<b>' + say('cp_built_some', { n: built.filled }) + '.</b>', 'say')) : P(T('cp_changed'), 'say')) + s;
                if (!whole()) d = row([button('draw', '', { main: true, text: say('cp_draw', { n: cur.holes.length + 1 }), off: busy }), button('rest', 'cp_rest', { off: busy })]);
                else {
                    const same = sameAsBuilt(), left = same ? 18 - built.filled : 18;
                    d = row([button('fresh', '', { text: n === 17 ? T('cp_fresh1') : say('cp_fresh', { n: 18 - n }), off: busy || n === 18 }), button('mend', n ? 'cp_mend' : 'cp_mend_all', { off: busy || n === 18 })]) +
                        (same && !left ? '<div class="row"><a class="main" id="play" href="' + playLink() + '">' + T('cp_play') + '</a></div>' : row([button('build', '', { main: true, off: busy, text: same && built.filled ? left === 1 ? T('cp_go_on1') : say('cp_go_on', { a: built.filled + 1 }) : T(built ? 'cp_build_again' : 'cp_build') })]));
                }
                if (whole()) d += '<div class="row nature"><span id="nature">' + T(nature() === ofPlace ? 'cp_nature_place' : 'cp_nature') + '</span><div class="par" id="natures" role="group" aria-labelledby="nature">' + Nature.NAMES.map(function (n) { return '<button type="button" id="n-' + n + '" data-n="' + n + '" aria-pressed="' + (n === nature()) + '"' + (busy ? ' disabled' : '') + '>' + T('cp_n_' + n) + '</button>'; }).join('') + '</div></div>';
                d += '<details id="more"><summary>' + T('cp_more') + '</summary>' + row([whole() && button('all', 'cp_lock_all', { off: busy || n === 18 }), whole() && button('none', 'cp_unlock_all', { off: busy || !n && !cur.lockClub }), keep.first[style] && button('reset', 'cp_reset', { off: busy }), style === 'egen' && button('clear', 'cp_clear', { off: busy })]) + P(T('cp_help')) + '</details>';
            }
            if (report) s = '<div class="bad">' + P(T('cp_warn'), 'bad') + report.map(function (w) { return P(esc(w), 'bad'); }).join('') + '</div>' + s;
            s += P(esc(note), 'say');
        }
        $('info').innerHTML = s; $('does').innerHTML = d; if (more && $('more')) $('more').open = true;
        const N = $('natures'), on = N && $('n-' + nature());   // the row of landscapes stays where it was pushed, with the chosen one in sight
        if (on) { const a = N.getBoundingClientRect(), b = on.getBoundingClientRect(), x = b.left - a.left; N.scrollLeft = Math.max(x + b.width + 24 - a.width, Math.min(x - 24, wasN)); }
        if (focus && $(focus) && document.activeElement !== $(focus)) $(focus).focus({ preventScroll: true });
    }
    function all() { if (cur) measure(); draw(); words(); }
    function choose(i, from) {
        sel = i; note = ''; report = null; marks(); words(); const b = $('h' + i);
        if (b && from !== 'card') { const c = $('card'); c.scrollLeft = b.offsetLeft - c.offsetLeft - c.clientWidth / 2 + b.offsetWidth / 2; }
    }

    // ---------- holes drawn by hand ----------
    function lay(p) {
        const k = land.index(p.x, p.y), flat = function (v) { return Math.round(v * 10) / 10; }; note = '';
        if (k < 0 || !land.inside[k]) { note = T('cp_outside'); return words(); }
        if (!laying.tee) { laying = { tee: p }; marks(); return words(); }
        const t = laying.tee; if (Math.hypot(p.x - t.x, p.y - t.y) < NEAREST) { note = say('cp_too_near', { m: len(NEAREST) }); return words(); }
        const before = snap(), line = [t.x, t.y, p.x, p.y], r = Q.refit(3, line), h = { par: r.par, pts: r.pts.map(flat), lock: true };
        // the first tee brings the clubhouse: on dry ground beside it, away from the play
        if (!cur.club) {
            const a = Math.atan2(t.y - p.y, t.x - p.x); let best = null, v = 1e9;
            for (let d = 45; d <= 90; d += 15) for (let q = -8; q <= 8; q++) { const x = t.x + Math.cos(a + q * 0.2) * d, y = t.y + Math.sin(a + q * 0.2) * d, c = land.index(x, y); if (c < 0 || !land.inside[c]) continue; const w = Math.abs(q) * 0.2 + d / 60 + (land.dPond[c] < 20 ? 9 : 0) + (land.dEdge[c] < 15 ? 4 : 0) + (land.dBuilding[c] < 24 ? 4 : 0) + (land.dRoad[c] < 16 ? 4 : 0); if (w < v) { v = w; best = { x: flat(x), y: flat(y) }; } }
            cur.club = best || { x: flat(t.x), y: flat(t.y) }; cur.lockClub = true;
        }
        cur.holes.push(h); changed(before); laying = whole() ? null : {}; all(); const c = $('card'); c.scrollLeft = c.scrollWidth;
    }

    // ---------- the fingers ----------
    const fingers = new Map(); let grab = null, pinch = null, frame = 0;
    const seg = function (p, ax, ay, bx, by) { const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.y - ay) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(p.x - ax - dx * t, p.y - ay - dy * t); };
    const toHole = function (p, i) { const l = details[i].line; let d = 1e9; for (let k = 2; k < l.length; k += 2) d = Math.min(d, seg(p, l[k - 2], l[k - 1], l[k], l[k + 1])); return d; };
    // what lies under the finger: a handle of the chosen hole, the chosen hole itself, or nothing
    function under(p, touch) {
        const near = (touch ? 26 : 16) * view.k;
        if (sel === CLUB) return Math.hypot(p.x - cur.club.x, p.y - cur.club.y) < Math.max(near * 1.2, 16) ? { club: true } : null;
        if (sel < 0) return null;
        const q = cur.holes[sel].pts; let b = -1, bd = near; for (let k = 0; k < q.length; k += 2) { const d = Math.hypot(q[k] - p.x, q[k + 1] - p.y); if (d < bd) { bd = d; b = k; } }
        if (b >= 0) return { point: b };
        return toHole(p, sel) < Math.max(near * 0.7, 14) ? { whole: true } : null;
    }
    function moved(o, dx, dy) {
        if (o.club) { cur.club = { x: o.from.club.x + dx, y: o.from.club.y + dy }; return; }
        const p = o.from.holes[o.hole].pts, z = p.length; let q;
        if (o.whole) q = p.map(function (v, k) { return v + (k % 2 ? dy : dx); });
        else if (o.point === 0) q = Q.ends(p, p[0] + dx, p[1] + dy, p[z - 2], p[z - 1]);
        else if (o.point === z - 2) q = Q.ends(p, p[0], p[1], p[z - 2] + dx, p[z - 1] + dy);
        else { q = p.slice(); q[o.point] += dx; q[o.point + 1] += dy; }
        cur.holes[o.hole].pts = q.map(function (v) { return Math.round(v * 10) / 10; });
    }
    svg.addEventListener('pointerdown', function (e) {
        if (!land || e.button) return; svg.setPointerCapture(e.pointerId); fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (fingers.size === 2) { if (grab && grab.on) drop(true); grab = null; const f = Array.from(fingers.values()); pinch = { d: Math.hypot(f[0].x - f[1].x, f[0].y - f[1].y), x: (f[0].x + f[1].x) / 2, y: (f[0].y + f[1].y) / 2 }; return; }
        if (fingers.size > 2) return;
        const p = world(e), touch = e.pointerType !== 'mouse'; grab = { sx: e.clientX, sy: e.clientY, at: p, vx: view.x, vy: view.y, touch: touch, what: task || !cur || laying || asking ? null : under(p, touch), on: false };
    });
    svg.addEventListener('pointermove', function (e) {
        const f = fingers.get(e.pointerId);
        if (!f) { if (laying && laying.tee && e.pointerType === 'mouse') { laying.to = world(e); marks(); words(); } return; }
        f.x = e.clientX; f.y = e.clientY;
        if (pinch && fingers.size === 2) {
            const a = Array.from(fingers.values()), d = Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y), x = (a[0].x + a[1].x) / 2, y = (a[0].y + a[1].y) / 2;
            view.x -= (x - pinch.x) * view.k; view.y -= (y - pinch.y) * view.k; zoom(pinch.d / Math.max(20, d), x, y); pinch = { d: Math.max(20, d), x: x, y: y }; return;
        }
        if (!grab) return; const dx = e.clientX - grab.sx, dy = e.clientY - grab.sy;
        if (!grab.on) { if (Math.hypot(dx, dy) < (grab.touch ? 8 : 4)) return; grab.on = true; if (grab.what) { grab.before = snap(); grab.what.from = JSON.parse(grab.before); grab.what.hole = sel; } }
        if (!grab.what) { view.x = grab.vx - dx * view.k; view.y = grab.vy - dy * view.k; view.whole = false; show(); return; }
        const w = grab.what; if (frame) cancelAnimationFrame(frame);
        frame = requestAnimationFrame(function () { frame = 0; moved(w, dx * view.k, -dy * view.k); measure(true); draw(); words(); });
    });
    // let go: the hole gets the par its length asks for, and is locked
    function drop(back) {
        const w = grab.what; if (!w) return; if (frame) { cancelAnimationFrame(frame); frame = 0; }
        if (back) { cur = JSON.parse(grab.before); all(); return; }
        note = ''; report = null;
        if (w.club) cur.lockClub = true; else {
            const h = cur.holes[w.hole], r = Q.refit(h.par, h.pts); if (r.par !== h.par) note = say('cp_became', { par: r.par }); h.par = r.par; h.pts = r.pts; h.lock = true;
        }
        changed(grab.before); all();
    }
    const up = function (e) {
        if (!fingers.delete(e.pointerId)) return;
        if (pinch) { if (fingers.size < 2) pinch = null; grab = null; return; }
        if (!grab) return;
        if (grab.on) { if (grab.what) { const w = grab.what; moved(w, (e.clientX - grab.sx) * view.k, -(e.clientY - grab.sy) * view.k); drop(e.type === 'pointercancel'); } else marks(); }
        else if (e.type === 'pointerup' && laying) lay(grab.at);
        else if (e.type === 'pointerup' && cur && !asking) {
            const p = grab.at; let b = -1, bd = Math.max(20, (grab.touch ? 22 : 12) * view.k); if (cur.club && Math.hypot(p.x - cur.club.x, p.y - cur.club.y) < Math.max(18, 20 * view.k)) b = CLUB; else for (let i = 0; i < cur.holes.length; i++) { const d = toHole(p, i); if (d < bd) { bd = d; b = i; } }
            choose(b);
        }
        grab = null;
    };
    const letGo = function (e) { up(e); if (late && !(grab && grab.on)) { late = false; if (view.whole) fit(); marks(); } };
    svg.addEventListener('pointerup', letGo); svg.addEventListener('pointercancel', letGo);
    svg.addEventListener('wheel', function (e) { e.preventDefault(); if (view) zoom(Math.exp(e.deltaY * (e.deltaMode ? 0.05 : 0.0015)), e.clientX, e.clientY); }, { passive: false });

    // ---------- the planner ----------
    // searches: what is being looked for, the one somebody waits for first; each thread takes one start at a time from the first that has any left.
    // A thread cannot be stopped in the middle: what it answers for a search that is over is let go.
    const searches = [], pool = []; let runNo = 0, seed = Date.now() % 100000, task = null, report = null;   // task: the search the page waits for
    function threads() {
        if (pool.length) return; const n = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));
        for (let i = 0; i < n; i++) {
            const w = new Worker('course-plan-worker.js?v=3'), me = { w: w, for: null }; w.postMessage({ land: packed }); pool.push(me);
            w.onmessage = function (e) { const s = me.for; me.for = null; if (searches.indexOf(s) >= 0) { s.out--; s.done++; if (e.data.course) s.got.push(e.data); if (e.data.ok) s.good++; if (s.bar) s.bar(Math.max(s.done / s.total, Math.min(1, s.good / s.enough))); over(s); } pump(); };
            w.onerror = function (e) { e.preventDefault(); const s = me.for; me.for = null; pool.splice(pool.indexOf(me), 1); w.terminate(); if (searches.indexOf(s) >= 0) { s.out--; s.done++; } if (!pool.length) searches.slice().forEach(function (q) { q.broken = true; q.end(); }); else { if (searches.indexOf(s) >= 0) over(s); pump(); } };
        }
    }
    const left = function (s) { return s.sent < s.total && s.good < s.enough || s.soft && s.sent >= s.total && !s.good && s.sent < s.total + 4; }, over = function (s) { if (!left(s) && !s.out) s.end(); };
    function pump() {
        pool.forEach(function (t) {
            if (t.for) return; const s = searches.find(left); if (!s) return;
            // new holes that never came out without a fault: some softer tries from where they are
            t.for = s; t.w.postMessage({ run: s.run, style: s.style, o: Object.assign({}, s.o, { first: s.sent }, s.sent >= s.total ? { heat: 0.12, mend: 1 } : null) }); s.sent++; s.out++;
        });
    }
    // o: { style, o (route-core.js best), total, enough (without a fault), soft, bar(share), propose }. -> { got: [...], stopped, broken }
    function search(o) {
        const s = Object.assign({ run: ++runNo, sent: 0, out: 0, done: 0, good: 0, got: [] }, o);
        s.ready = new Promise(function (ok) { s.end = function () { const i = searches.indexOf(s); if (i >= 0) searches.splice(i, 1); ok(s); pump(); }; });
        if (s.propose) searches.push(s); else searches.unshift(s);
        try { threads(); } catch (e) { s.broken = true; s.end(); return s; } pump(); return s;
    }
    const fromPlan = function (c, lock) { return { club: { x: Math.round(c.club.x * 10) / 10, y: Math.round(c.club.y * 10) / 10 }, lockClub: false, ponds: [], holes: c.holes.map(function (h, i) { return { par: h.par, pts: h.pts.map(function (v) { return Math.round(v * 10) / 10; }), lock: !!(lock && lock[i]) }; }) }; };
    const best = function (got) { return got.sort(function (a, b) { return b.ok - a.ok || Q.score(a.course) - Q.score(b.course); })[0]; };

    // the three proposals, each found once for a land and then kept
    function propose(s) {
        if (searches.some(function (q) { return q.propose === s; })) return;
        const q = search({ style: s, propose: s, o: { starts: 1, steps: 60000, seed: ++seed, mend: 2 }, total: 32, enough: 3, bar: function (v) { if (s === style && !cur) $('bar').firstChild.style.width = 100 * v + '%'; } });
        q.ready.then(function () {
            const g = best(q.got); if (q.broken) note = T('cp_no_worker'); if (!g) { if (s === style) waiting(null); return words(); }
            keep.first[s] = fromPlan(g.course); keep.courses[s] = clone(keep.first[s]);
            if (s === style) { cur = keep.courses[s]; waiting(null); note = g.ok ? '' : T('cp_best_bad0'); save(); all(); } else { save(); words(); }
        });
    }
    function waiting(s, key, o) { task = s; $('busy').hidden = !s; if (s) { $('busytext').textContent = say(key, o); $('bar').firstChild.style.width = '0'; $('stop').hidden = !!s.propose; } }

    // how far the free holes lie from where they were (m, the mean of tees and greens)
    function away(c, L) { let s = 0, n = 0; c.holes.forEach(function (h, i) { if (L[i] || !cur.holes[i]) return; const p = cur.holes[i].pts, q = h.pts, a = p.length, b = q.length; s += Math.hypot(p[0] - q[0], p[1] - q[1]) + Math.hypot(p[a - 2] - q[b - 2], p[a - 1] - q[b - 1]); n += 2; }); return n ? s / n : 0; }
    // kind: 'fresh' (the free holes laid anew, and those that are not there yet), 'mend' (moved about only as needed), 'one' (the chosen hole laid anew)
    async function plan(kind) {
        if (task) return; const L = kind === 'one' ? cur.holes.map(function (h, i) { return i !== sel; }) : whole() ? locked() : cur.holes.map(function () { return true; }), some = !whole(), many = L.some(Boolean);
        const o = { starts: 1, steps: kind === 'one' ? 30000 : 60000, seed: ++seed, from: { club: cur.club, holes: cur.holes.map(function (h) { return { par: h.par, pts: h.pts }; }) }, locked: L, lockClub: kind === 'one' || !!cur.lockClub, mend: kind === 'mend' ? 0 : 2 };
        if (kind === 'mend') o.heat = 0.5; else if (!cur.club || kind === 'fresh' && !many && !cur.lockClub) delete o.from;   // nothing kept: a new course, new pars too
        note = ''; report = null;
        const s = search({ style: planned(style), o: o, total: kind === 'fresh' ? 24 : 8, enough: kind === 'fresh' ? 4 : 8, soft: kind === 'fresh' && many && !some, bar: function (v) { $('bar').firstChild.style.width = 100 * v + '%'; } }), st = style;
        waiting(s, some ? 'cp_rest_busy' : 'cp_' + kind + '_busy', { n: sel + 1 }); words(); await s.ready; if (task !== s) return; waiting(null);
        const end = function (text) { note = text; words(); };
        if (st !== style) return; if (s.broken) return end(T('cp_no_worker'));
        // without a fault first, then one that is not what was there already, then the best
        const moves = kind === 'one' ? 25 : 0, g = s.got.sort(function (a, b) { return b.ok - a.ok || (away(b.course, L) > moves) - (away(a.course, L) > moves) || Q.score(a.course) - Q.score(b.course); })[0];
        if (!g) return end(T(s.stopped ? 'cp_stopped' : 'cp_none'));
        if (kind === 'one' && away(g.course, L) <= 5) return end(T('cp_same'));
        const before = snap(), old = JSON.parse(before), c = fromPlan(g.course, locked()); c.lockClub = !!old.lockClub; c.ponds = old.ponds || [];
        // the locked ones exactly as they were
        L.forEach(function (l, i) { if (l) { c.holes[i].par = old.holes[i].par; c.holes[i].pts = old.holes[i].pts; } }); if (o.lockClub && old.club) c.club = old.club;
        cur = c; note = !g.ok ? T(many ? 'cp_best_bad' : 'cp_best_bad0') : kind === 'fresh' && g.warm ? T('cp_moved') : ''; changed(before); if (kind !== 'one') sel = -1; all();
    }
    $('stop').onclick = function () { if (task && !task.propose) { task.stopped = true; task.end(); } };

    // ---------- the buttons ----------
    const edit = function (fn) { const b = snap(); fn(); note = ''; report = null; changed(b); all(); };
    const DO = {
        fresh: function () { plan('fresh'); }, rest: function () { plan('fresh'); }, mend: function () { plan('mend'); }, redo1: function () { plan('one'); },
        lock: function () { edit(function () { if (sel === CLUB) cur.lockClub = !cur.lockClub; else cur.holes[sel].lock = !cur.holes[sel].lock; }); },
        all: function () { edit(function () { cur.holes.forEach(function (h) { h.lock = true; }); }); },
        none: function () { edit(function () { cur.holes.forEach(function (h) { h.lock = false; }); cur.lockClub = false; }); },
        reset: function () { edit(function () { cur = clone(keep.first[style]); sel = -1; }); },
        clear: function () { edit(function () { cur = { club: null, holes: [], ponds: [] }; sel = -1; }); },
        remove: function () { edit(function () { cur.holes.splice(sel, 1); details = []; sel = -1; if (!cur.holes.length) { cur.club = null; cur.lockClub = false; } }); },
        draw: function () { sel = -1; note = ''; laying = {}; marks(); words(); }, drawn: function () { laying = null; note = ''; marks(); words(); },
        refetch: function () { fetchLand(); }, build: build, 'ask-no': function () { asking = false; note = ''; words(); }, 'ask-yes': make
    };
    $('does').addEventListener('click', function (e) { const b = e.target.closest('button'); if (!b) return; if (b.dataset.n) { keep.nature = b.dataset.n; note = ''; save(); all(); return; } if (b.dataset.p) { const p = +b.dataset.p; if (p !== cur.holes[sel].par) edit(function () { const h = cur.holes[sel], r = Q.repar(p, h.pts); h.par = r.par; h.pts = r.pts.map(function (v) { return Math.round(v * 10) / 10; }); h.lock = true; }); } else if (DO[b.id]) DO[b.id](); });
    $('card').addEventListener('click', function (e) { const b = e.target.closest('button'); if (!b || asking) return; laying = null; choose(sel === +b.dataset.i ? -1 : +b.dataset.i, 'card'); });
    $('styles').addEventListener('click', function (e) { const b = e.target.closest('button'); if (b && b.dataset.s !== style) open(b.dataset.s); });
    const step = function (a, b) { if (!a.length || task || making) return; b.push(snap()); cur = JSON.parse(a.pop()); if (sel < 18 && sel >= cur.holes.length || sel === CLUB && !cur.club) sel = -1; laying = null; asking = false; note = ''; details = []; save(); all(); };
    $('undo').onclick = function () { step(past, ahead); }; $('again').onclick = function () { step(ahead, past); };
    document.addEventListener('keydown', function (e) {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) step(ahead, past); else step(past, ahead); }
        else if (e.key === 'Escape') { if (laying) { if (laying.tee) { laying = {}; marks(); words(); } else DO.drawn(); } else if (asking && !making) DO['ask-no'](); else if (sel >= 0) choose(-1); }
    });
    $('zin').onclick = function () { if (view) zoom(0.7); }; $('zout').onclick = function () { if (view) zoom(1.43); }; $('zfit').onclick = function () { if (view) { fit(); marks(); } };

    // ---------- all 18 in 3D ----------
    function headers() {
        let id = null; try { id = localStorage.getItem('golf_os_device_id'); if (!id) { id = crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, function () { return (Math.random() * 16 | 0).toString(16); }); localStorage.setItem('golf_os_device_id', id); } } catch (e) { /* none */ }
        return { 'Content-Type': 'application/json', 'x-user-id': id || '' };
    }
    function build() {
        let why = ''; cur.holes.some(function (h, i) {
            if (details[i].line.some(function (v, k, l) { if (k % 2) return false; const c = land.index(v, l[k + 1]); return c < 0 || !land.inside[c]; })) why = say('cp_b_outside', { n: i + 1 }); else if (full.holes[i].length > LONGEST) why = say('cp_b_long', { n: i + 1, m: len(LONGEST) }); if (why) { sel = i; marks(); } return !!why;
        });
        note = why; asking = !why; words();
    }
    const sleep = function (ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); };
    // the drawing made into plates on the server, a collection of 18 for them, and then the plates built one after the other (osm-batch.js), which ends here again
    async function make() {
        if (making) return; making = true; note = ''; words(); const sig = mark();
        try {
            // the same drawing goes on where it stopped, in the collection it has: also when the area has got another name since, or the server makes its
            // plates a little differently now (either gives the course another name there, and a whole new collection was begun with hole 1)
            if (!built && keep.built && keep.built.sig === sig) { await lookBuilt(); if (!built && keep.built) throw new Error(T('cp_why_net')); }
            const seed = drawnFrom(), on = sameAsBuilt(), id = on ? keep.built.id : null, from = on ? built.filled : 0; let col = on ? keep.built.col : null;
            const body = JSON.stringify({ name: area.name, ring: area.ring.map(function (p) { return [+p[0].toFixed(5), +p[1].toFixed(5)]; }), nature: nature(), plan: { style: planned(style), seed: seed, club: cur.club, holes: cur.holes.map(function (h) { return { par: h.par, pts: h.pts }; }), ponds: cur.ponds.map(function (p) { return { ring: p.ring }; }) } });
            // (the server may have let an old course go: then it is asked for again)
            let r = id ? await fetch('/api/world/courses/' + encodeURIComponent(id)) : null; if (!r || r.status !== 200) r = await fetch('/api/world/courses', { method: 'POST', headers: headers(), body: body });
            let a = await r.json().catch(function () { return {}; });
            for (let i = 0; r.status === 202 && i < 240; i++) { await sleep(500); r = await fetch('/api/world/courses/' + a.id); a = await r.json().catch(function () { return {}; }); }
            if (r.status !== 200) throw new Error(r.status === 429 ? T('cp_why_often') : a.error || T('cp_why_net'));
            const no = a.entry.plates.findIndex(function (p) { return p.error; }); if (no >= 0) { asking = making = false; sel = no; note = say('cp_b_long', { n: no + 1, m: len(LONGEST) }); marks(); return words(); }
            if (!on) {
                let who = 'Golfer'; try { who = localStorage.getItem('golf_os_display_name') || who; } catch (e) { /* none */ }
                const c = await fetch('/api/collections', { method: 'POST', headers: headers(), body: JSON.stringify({ name: area.name, author: who, type: '18', plate_holes: 1, plates: [] }) }), j = await c.json().catch(function () { return {}; });
                if (!c.ok || !j.id) throw new Error(j.error || T('cp_why_net')); col = j.id;
            }
            keep.built = { id: a.id, col: col, style: style, sig: sig, seed: seed, ring: bounds() }; save();
            try { localStorage.setItem('osm_collection_' + a.id, col); } catch (e) { /* none */ }
            sessionStorage.setItem('osm_batch', JSON.stringify({ osm: a.id, col: col, total: 18, warnings: [], back: 'course_plan.html?area=' + encodeURIComponent(area.id) }));
            location.href = 'arcade.html?autorun=new_build&template=flat&biome=GLOBAL&osm=' + encodeURIComponent(a.id) + '&osm_plate=' + (from + 1) + '&collection=' + encodeURIComponent(col) + '&slot=' + from + '&osm_batch=1';
        } catch (e) { making = false; note = say('cp_make_failed', { why: e instanceof TypeError ? T('cp_why_net') : e.message }); words(); }
    }
    // how far the building has come, and what the last run left behind
    async function lookBuilt() {
        if (!keep.built) return;
        try {
            const r = await fetch('/api/collections/' + encodeURIComponent(keep.built.col) + '/card', { headers: headers() });
            if (r.status === 404) { delete keep.built; save(); if (land && cur) all(); } else if (r.ok) built = await r.json();
        } catch (e) { /* asked again the next time the page is opened */ }
        if (!built) return; let st = null; try { st = JSON.parse(sessionStorage.getItem('osm_batch') || 'null'); if (st && st.osm === keep.built.id) sessionStorage.removeItem('osm_batch'); else st = null; } catch (e) { st = null; }
        if (st && st.warnings && st.warnings.length) report = st.warnings;
        if (land) words();
    }

    // ---------- the land ----------
    function open(s) {
        if (task && !task.propose) { task.stopped = true; const t = task; waiting(null); t.end(); } waiting(null);
        style = s; cur = keep.courses[s] || (s === 'egen' ? { club: null, holes: [], ponds: [] } : null); past = []; ahead = []; details = []; sel = -1; note = ''; laying = null; asking = false; report = null;
        if (!cur) { propose(s); const q = searches.find(function (v) { return v.propose === s; }); if (q) { searches.splice(searches.indexOf(q), 1); searches.unshift(q); waiting(q, 'cp_seeking'); } }
        save(); all();
    }
    async function fetchLand() {
        failed = false; words(); const url = '/api/world/land?ring=' + bounds(); let a = null;
        try { for (let i = 0; i < 180 && !a; i++) { const r = await fetch(url); if (r.status === 200) a = await r.json(); else if (r.status !== 202) throw new Error(r.status); else await sleep(600); } if (!a) throw new Error('late'); } catch (e) { failed = true; return words(); }
        packed = a.land; land = Land.unpack(packed); ofPlace = Nature.NAMES.indexOf(a.nature) >= 0 ? a.nature : 'norden'; const at = a.at.map(function (v) { return +v.toFixed(6); });
        keep = read(PLANS, {})[area.id]; if (!keep || !keep.courses) keep = { at: at, courses: {}, first: {} };
        if (!keep.seed) keep.seed = 1 + Math.floor(Math.random() * 2e9);   // (kept with the plan: the same course is drawn the same each time)
        // the boundary has been moved since: the holes stay where they lie on the ground (they are kept in metres from the middle of the land)
        if (keep.at[0] !== at[0] || keep.at[1] !== at[1]) {
            const k = Math.PI / 180 * 6378137, dy = (keep.at[0] - at[0]) * k, dx = Core.wrap(keep.at[1] - at[1]) * k * Math.cos(at[0] * Math.PI / 180), shift = function (p) { p.x += dx; p.y += dy; };
            [keep.courses, keep.first].forEach(function (g) { Object.keys(g).forEach(function (s) { const c = g[s]; if (c.club) shift(c.club); c.ponds = []; c.holes.forEach(function (h) { h.pts = h.pts.map(function (v, i) { return Math.round((v + (i % 2 ? dy : dx)) * 10) / 10; }); }); }); });
            keep.at = at; delete keep.built;
        }
        // built before its place got another nature: it goes on as it was built (mark() ends with the nature's name, or nothing for the north's)
        if (keep.built && keep.built.sig && Nature.NAMES.indexOf(keep.nature) < 0) { const was = Nature.NAMES.find(function (n) { return keep.built.sig.slice(-n.length) === n; }) || 'norden'; if (was !== ofPlace) keep.nature = was; }
        drawLand(); fit(); open(STYLES.indexOf(keep.style) >= 0 ? keep.style : 'natur');
        STYLES.forEach(function (s) { if (s !== 'egen' && !keep.courses[s]) propose(s); }); words(); lookBuilt();
    }
    new ResizeObserver(function () {
        if (!view) return; const s = size(); if (s.w <= 1) return;
        // the words under the map took another line while a hole is dragged: same scale and same corner, so that it stays under the finger
        if (grab && grab.on && shown) { const dx = (s.w - shown.w) / 2 * view.k, dy = (s.h - shown.h) / 2 * view.k; view.x += dx; view.y += dy; grab.vx += dx; grab.vy += dy; late = true; show(); return; }
        if (view.whole) fit(); else show(); marks();
    }).observe($('map'));
    $('name').textContent = area ? area.name : T('cp_title');
    if (area) { $('back').href = 'world_map.html'; fetchLand(); } else { tabs(); words(); }
    window.addEventListener('pageshow', function (e) { if (e.persisted) { making = asking = false; if (keep) lookBuilt(); } });
    void S;
})();
