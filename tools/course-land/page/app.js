// The trial page for planning a course on real ground (step 3): the proposals on the map, holes moved by hand, locked, and the rest laid out
// again round them. Uses the same planner as plan.js. Nothing of the game uses it. Built by ../page.js.
(function () {
    'use strict';
    const Land = window.CourseLand, Q = window.CourseRoute, Draw = window.CourseDraw, $ = function (id) { return document.getElementById(id); }, KEY = 'banritaren/1';
    const STYLES = { natur: 'Följer marken', vatten: 'Vattnet i spel', langd: 'Lång bana' };
    const LOCK = '<path d="M5 11h14v10H5z" fill="FILL"/><path d="M8 11V8a4 4 0 0 1 8 0v3" fill="none" stroke="FILL" stroke-width="2.6"/>';
    const num = function (v) { return Math.round(v).toLocaleString('sv-SE'); }, clone = function (o) { return JSON.parse(JSON.stringify(o)); }, text = async function (f) { const r = await fetch(f); if (!r.ok) throw new Error(f + ' ' + r.status); return r.text(); };
    let keep = {}; try { keep = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { keep = {}; }
    keep.courses = keep.courses || {};
    const store = function () { try { localStorage.setItem(KEY, JSON.stringify(keep)); } catch (e) { /* no storage here: the course lives as long as the page */ } };

    let lands = [], name = '', style = 'natur', land = null, given = null, cur = null, full = null, bad = [], sel = -1, view = null, runNo = 0, running = null, details = [], past = [], ahead = [], pool = [], packed = null, seed = Date.now() % 100000, note = '';
    const CLUB = 18;   // sel: 0-17 a hole, 18 the clubhouse, -1 none

    // ---------- the course as it is now ----------
    const locked = function () { return cur.holes.map(function (h) { return !!h.lock; }); };
    function ponds() { cur.ponds = style === 'vatten' ? Q.dig(land, full, 7, (cur.ponds || []).filter(function (p) { return cur.holes[p.hole - 1].lock; })) : []; }
    function measure(rough) {
        full = Q.measure(land, cur, style); bad = Q.check(land, full, rough ? 10 : 5);
        if (!rough) ponds();
        const wet = (cur.ponds || []).map(function (p) { return Math.round(p.x) + ' ' + Math.round(p.y) + ' ' + p.r; }).join();
        cur.holes.forEach(function (h, i) { const key = h.par + '|' + h.pts.join() + '|' + wet; if (!details[i] || details[i].key !== key) { details[i] = Q.detail(land, h, 100 + i, cur.ponds); details[i].key = key; } });
    }
    // a change that can be taken back: before is the course as it was
    function changed(before) { past.push(before); if (past.length > 60) past.shift(); ahead = []; save(); }
    function save() { keep.land = name; keep.style = style; keep.courses[name + '/' + style] = cur; store(); }
    const snap = function () { return JSON.stringify(cur); };

    // ---------- the picture ----------
    const svg = $('svg'), NS = 'http://www.w3.org/2000/svg', group = {}; ['ground', 'under', 'water', 'over', 'top'].forEach(function (g) { group[g] = svg.appendChild(document.createElementNS(NS, 'g')); });
    const top = function () { return land.y0 + land.h * land.step; };
    const size = function () { const r = svg.getBoundingClientRect(); return { w: Math.max(1, r.width), h: Math.max(1, r.height), l: r.left, t: r.top }; };
    // view: the picture's metres at the middle of the screen, and metres a pixel
    function show() { const s = size(); svg.setAttribute('viewBox', [view.x - s.w * view.k / 2, view.y - s.h * view.k / 2, s.w * view.k, s.h * view.k].join(' ')); }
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
        group.ground.innerHTML = '<image href="' + c.toDataURL() + '" width="' + land.w * land.step + '" height="' + land.h * land.step + '"/>';
        group.water.innerHTML = Draw.water(land);
    }
    function draw() {
        const l = Draw.layers({ land: land, course: full, detail: details, ponds: cur.ponds, bad: bad }); group.under.innerHTML = l.under; group.over.innerHTML = l.over; marks();
    }
    // the locks, the chosen hole and what can be dragged on it: the same size on the screen however far in
    function marks() {
        const X = function (x) { return (x - land.x0).toFixed(1); }, Y = function (y) { return (top() - y).toFixed(1); }, k = view.k, z = Math.max(1, Math.min(2, 0.8 * k)); let s = Draw.labels({ land: land, course: full }, z);
        const padlock = function (x, y) { const z = Math.max(12, 14 * k); return '<g transform="translate(' + (+X(x) - z / 2) + ',' + (+Y(y) - z / 2) + ') scale(' + z / 24 + ')"><circle cx="12" cy="13" r="15" fill="#fff"/>' + LOCK.replace(/FILL/g, '#24402f') + '</g>'; };
        cur.holes.forEach(function (h, i) { if (!h.lock) return; const p = h.pts, a = Math.atan2(p[3] - p[1], p[2] - p[0]); s += padlock(p[0] - Math.cos(a) * (5 + 12 * z) + 11 * z, p[1] - Math.sin(a) * (5 + 12 * z) + 11 * z); });
        if (cur.lockClub) s += padlock(cur.club.x + 18 * z, cur.club.y + 16 * z);
        const dot = function (x, y, r) { return '<circle cx="' + X(x) + '" cy="' + Y(y) + '" r="' + r * k + '" fill="#d6f08c" fill-opacity=".55" stroke="#fff" stroke-width="' + 3 * k + '"/>'; };
        if (sel >= 0 && sel < 18) {
            const p = cur.holes[sel].pts, l = details[sel].line, q = []; for (let i = 0; i < l.length; i += 2) q.push(X(l[i]) + ',' + Y(l[i + 1]));
            s += '<polyline points="' + q.join(' ') + '" fill="none" stroke="#d6f08c" stroke-width="' + 4 * k + '"/>'; for (let i = 0; i < p.length; i += 2) s += dot(p[i], p[i + 1], i && i < p.length - 2 ? 10 : 13);
        } else if (sel === CLUB) s += dot(cur.club.x, cur.club.y, 20);
        group.top.innerHTML = s;
    }

    // ---------- the words ----------
    const SAY = {
        'length': function (b) { const R = Q.LEN[cur.holes[b.hole - 1].par]; return b.value + ' m passar inte ett par ' + cur.holes[b.hole - 1].par + ' (' + R[0] + '–' + R[1] + ' m)'; },
        'boundary': 'går för nära områdets kant', 'house': function (b) { return 'går ' + b.value + ' m från ett hus'; }, 'tee in water': 'utslaget ligger i vatten', 'green in water': 'green ligger i vatten', 'landing in water': 'landningen ligger i vatten',
        'steep green': function (b) { return 'green ligger i en för brant backe (' + b.value + ' %)'; }, 'steep landing': function (b) { return 'landningen ligger i en för brant backe (' + b.value + ' %)'; },
        'climb': function (b) { return 'stiger ' + b.value + ' m, för mycket'; }, 'fall': function (b) { return 'faller ' + b.value + ' m, för mycket'; }, 'carry': function (b) { return b.value + ' m vatten att slå över, för långt'; },
        'walk to the tee': function (b) { return b.other ? num(b.value) + ' m från green ' + b.other + ' till utslaget, för långt' : 'utslaget ligger för långt från klubbhuset'; }, 'green far from the clubhouse': 'green ligger för långt från klubbhuset', 'green by a road': 'green ligger intill en väg', 'tee on a road': 'utslaget ligger på en väg',
        'clubhouse in water': 'Klubbhuset står i eller för nära vatten', 'clubhouse outside': 'Klubbhuset står utanför området', 'clubhouse on a house': 'Klubbhuset står på ett annat hus', 'clubhouse on a road': 'Klubbhuset står på en väg', 'clubhouse in play': 'Klubbhuset står i spelet'
    };
    function says(b, from) {
        const other = b.other === from ? b.hole : b.other;
        if (/^too close/.test(b.rule)) return 'ligger för nära hål ' + other + ' (' + b.value + ' m)';
        if (/^fairway close/.test(b.rule)) return 'fairway ligger för nära hål ' + other + ' (' + b.value + ' m)';
        if (/^tee in the line/.test(b.rule)) return 'ett utslag ligger i vägen, vid hål ' + other;
        const s = SAY[b.rule]; return typeof s === 'function' ? s(b) : s || b.rule;
    }
    const of = function (i) { return bad.filter(function (b) { return b.hole === i + 1 || b.other === i + 1 && !/^walk/.test(b.rule); }); };
    function words() {
        const L = locked(), n = L.filter(Boolean).length, busy = !!running, esc = function (s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;'); };
        const card = $('card'), was = card.scrollLeft;
        card.innerHTML = cur.holes.map(function (h, i) { const f = of(i).length; return '<button data-i="' + i + '" data-par="' + h.par + '" aria-pressed="' + (sel === i) + '"' + (f ? ' class="bad"' : '') + ' aria-label="Hål ' + (i + 1) + ', par ' + h.par + (h.lock ? ', låst' : '') + (f ? ', har fel' : '') + '"><b>' + (i + 1) + '</b><span>' + num(full.holes[i].length) + '</span>' + (h.lock ? '<svg viewBox="0 0 24 24">' + LOCK.replace(/FILL/g, '#24402f') + '</svg>' : '') + '</button>'; }).join('');
        card.scrollLeft = was;
        let s = '';
        if (sel >= 0 && sel < 18) {
            const h = full.holes[sel], f = [], w = of(sel);
            if (h.drop > 2) f.push('faller ' + num(h.drop) + ' m'); if (h.rise > 2) f.push('stiger ' + num(h.rise) + ' m'); if (h.carry > 5) f.push(num(h.carry) + ' m vatten att slå över'); else if (h.water || cur.ponds.some(function (p) { return p.hole === sel + 1; })) f.push('vatten bredvid'); if (h.roads) f.push('korsar en väg'); if (!f.length) f.push('plant');
            s = '<h2>Hål ' + (sel + 1) + ', par ' + h.par + ', ' + num(h.length) + ' m</h2><p>' + f.join(', ') + '</p>' + w.map(function (b) { return '<p class="bad">' + esc(says(b, sel + 1)) + '</p>'; }).join('');
        } else if (sel === CLUB) s = '<h2>Klubbhuset</h2><p>Dra det dit du vill. Hål 1 och 10 börjar här, hål 9 och 18 slutar här.</p>';
        else {
            const F = Q.facts(land, full), w = F.water + cur.ponds.length;
            s = '<h2>Par ' + F.par + ', ' + num(F.length) + ' m</h2><p>' + [w + ' hål med vatten' + (cur.ponds.length ? ' (' + cur.ponds.length + ' grävda dammar)' : ''), F.roads ? F.roads + (F.roads === 1 ? ' vägkorsning' : ' vägkorsningar') : 'ingen väg att korsa', F.cleared >= 1 ? num(F.cleared) + ' ha skog att röja' : ''].filter(Boolean).join(', ') + '. Tryck på ett hål för att ändra det.</p>';
            const holes = cur.holes.map(function (h, i) { return of(i).length ? i + 1 : 0; }).filter(Boolean); if (holes.length) s += '<p class="bad">' + (holes.length === 1 ? 'Hål ' + holes[0] + ' bryter' : 'Hål ' + holes.slice(0, -1).join(', ') + ' och ' + holes[holes.length - 1] + ' bryter') + ' mot en regel.</p>';
            bad.filter(function (b) { return /^clubhouse/.test(b.rule); }).forEach(function (b) { s += '<p class="bad">' + SAY[b.rule] + '.</p>'; });
        }
        $('info').innerHTML = s + (note ? '<p>' + esc(note) + '</p>' : '');
        $('hole').hidden = sel < 0; $('nohole').hidden = sel >= 0; const isLocked = sel === CLUB ? cur.lockClub : sel >= 0 && L[sel];
        $('lock').textContent = isLocked ? 'Lås upp' : 'Lås'; $('lock').setAttribute('aria-pressed', !!isLocked); $('redo1').hidden = $('par').hidden = sel === CLUB;
        $('redo1').disabled = busy; $('lock').disabled = busy; document.querySelectorAll('#par button').forEach(function (b) { b.disabled = busy; b.setAttribute('aria-pressed', sel >= 0 && sel < 18 && +b.dataset.p === cur.holes[sel].par); });
        $('fresh').textContent = n ? (n === 17 ? '1 nytt hål' : 18 - n + ' nya hål') : '18 nya hål'; $('fresh').disabled = $('mend').disabled = busy || n === 18; $('mend').textContent = n ? 'Rätta till resten' : 'Rätta till banan';
        $('undo').disabled = busy || !past.length; $('again').disabled = busy || !ahead.length; $('all').disabled = busy || n === 18; $('none').disabled = busy || !n && !cur.lockClub; $('reset').disabled = busy;
    }
    function all() { measure(); draw(); words(); }
    function choose(i, centre) {
        sel = i; note = ''; marks(); words(); const b = $('card').querySelector('[data-i="' + i + '"]');
        if (b && centre !== 'card') { const c = $('card'); c.scrollLeft = b.offsetLeft - c.offsetLeft - c.clientWidth / 2 + b.offsetWidth / 2; }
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
        if (!cur || e.button) return; svg.setPointerCapture(e.pointerId); fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (fingers.size === 2) { if (grab && grab.on) drop(true); grab = null; const f = Array.from(fingers.values()); pinch = { d: Math.hypot(f[0].x - f[1].x, f[0].y - f[1].y), x: (f[0].x + f[1].x) / 2, y: (f[0].y + f[1].y) / 2 }; return; }
        if (fingers.size > 2) return;
        const p = world(e); grab = { sx: e.clientX, sy: e.clientY, at: p, vx: view.x, vy: view.y, touch: e.pointerType !== 'mouse', what: running ? null : under(p, e.pointerType !== 'mouse'), on: false };
    });
    svg.addEventListener('pointermove', function (e) {
        const f = fingers.get(e.pointerId); if (!f) return; f.x = e.clientX; f.y = e.clientY;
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
        note = '';
        if (w.club) cur.lockClub = true; else {
            const h = cur.holes[w.hole], r = Q.refit(h.par, h.pts); if (r.par !== h.par) note = 'Längden gjorde hålet till ett par ' + r.par + '.'; h.par = r.par; h.pts = r.pts; h.lock = true;
        }
        changed(grab.before); all();
    }
    const up = function (e) {
        if (!fingers.delete(e.pointerId)) return;
        if (pinch) { if (fingers.size < 2) pinch = null; grab = null; return; }
        if (!grab) return;
        if (grab.on) { if (grab.what) { const w = grab.what; moved(w, (e.clientX - grab.sx) * view.k, -(e.clientY - grab.sy) * view.k); drop(e.type === 'pointercancel'); } }
        else if (e.type === 'pointerup') {
            const p = grab.at; let b = -1, bd = Math.max(20, (grab.touch ? 22 : 12) * view.k); if (Math.hypot(p.x - cur.club.x, p.y - cur.club.y) < Math.max(18, 20 * view.k)) b = CLUB; else for (let i = 0; i < 18; i++) { const d = toHole(p, i); if (d < bd) { bd = d; b = i; } }
            choose(b);
        }
        grab = null;
    };
    svg.addEventListener('pointerup', up); svg.addEventListener('pointercancel', up);
    svg.addEventListener('wheel', function (e) { e.preventDefault(); if (view) zoom(Math.exp(e.deltaY * (e.deltaMode ? 0.05 : 0.0015)), e.clientX, e.clientY); }, { passive: false });

    // ---------- the planner ----------
    let source = null;
    async function workers() {
        if (pool.length) return;
        source = source || (await Promise.all(['land-core.js', 'route-core.js', 'worker.js'].map(text))).join('\n');
        const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' })), n = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2)));
        for (let i = 0; i < n; i++) { const w = new Worker(url); w.postMessage({ land: packed }); pool.push(w); }
    }
    const kill = function () { pool.forEach(function (w) { w.terminate(); }); pool = []; };
    // how far the free holes lie from where they were (m, the mean of tees and greens)
    function away(c, L) { let s = 0, n = 0; c.holes.forEach(function (h, i) { if (L[i]) return; const p = cur.holes[i].pts, q = h.pts, a = p.length, b = q.length; s += Math.hypot(p[0] - q[0], p[1] - q[1]) + Math.hypot(p[a - 2] - q[b - 2], p[a - 1] - q[b - 1]); n += 2; }); return n ? s / n : 0; }
    // kind: 'fresh' (the free holes laid anew), 'mend' (moved about only as needed), 'one' (the chosen hole laid anew)
    async function plan(kind) {
        if (running) return; const L = kind === 'one' ? cur.holes.map(function (h, i) { return i !== sel; }) : locked(), run = ++runNo, base = { club: cur.club, holes: cur.holes.map(function (h) { return { par: h.par, pts: h.pts }; }) };
        const many = L.some(Boolean), o = { starts: 1, steps: kind === 'one' ? 30000 : 60000, seed: ++seed, from: base, locked: L, lockClub: kind === 'one' || !!cur.lockClub, mend: kind === 'mend' ? 0 : 2 };
        const total = kind === 'fresh' ? 24 : 8, enough = kind === 'fresh' ? 4 : 8, got = []; let sent = 0, done = 0;
        if (kind === 'mend') o.heat = 0.5; else if (kind === 'fresh' && !many && !cur.lockClub) delete o.from;   // nothing kept: a new course, new pars too
        note = ''; running = { run: run }; $('busytext').textContent = kind === 'one' ? 'Lägger om hål ' + (sel + 1) + ' …' : kind === 'mend' ? 'Rättar till de olåsta hålen …' : 'Provar nya sträckningar …'; $('bar').firstChild.style.width = '0'; $('busy').hidden = false; words();
        const finish = function (msg) { running = null; $('busy').hidden = true; note = msg || ''; };
        try { await workers(); } catch (e) { finish('Planeraren gick inte att starta: ' + e.message); words(); return; }
        if (!running || running.run !== run) return;
        await new Promise(function (ready) {
            running.stop = function () { kill(); ready(); };
            const next = function (w) {
                const good = got.filter(function (g) { return g.ok; }).length;
                // new holes that never came out without a fault: some softer tries from where they are
                const soft = kind === 'fresh' && sent >= total && !good && many && sent < total + 4;
                if ((sent < total && good < enough) || soft) { w.postMessage({ run: run, style: style, o: Object.assign({}, o, { first: sent }, soft ? { heat: 0.12, mend: 1 } : null) }); sent++; return true; }
                if (done >= sent) ready(); return false;
            };
            pool.forEach(function (w) {
                w.onmessage = function (e) { if (e.data.run !== run) return; done++; if (e.data.course) got.push(e.data); const good = got.filter(function (g) { return g.ok; }).length; $('bar').firstChild.style.width = 100 * Math.max(done / total, Math.min(1, good / enough)) + '%'; next(w); };
                w.onerror = function (e) { e.preventDefault(); done++; note = 'fel'; if (done >= sent) ready(); }; next(w);
            });
        });
        if (runNo !== run) return;
        const stopped = running && running.stopped, moves = kind === 'one' ? 25 : 0;
        // without a fault first, then one that is not what was there already, then the best
        got.sort(function (a, b) { return b.ok - a.ok || (away(b.course, L) > moves) - (away(a.course, L) > moves) || Q.score(a.course) - Q.score(b.course); });
        const g = got[0];
        if (!g) { finish(stopped ? 'Avbrutet, inget ändrat.' : 'Det gick inte att räkna fram en bana.'); words(); return; }
        if (kind === 'one' && away(g.course, L) <= 5) { finish('Hålet ligger redan bäst där det är, mellan de andra. Flytta det för hand eller gör om fler hål.'); words(); return; }
        const before = snap(), was = locked(); cur = { club: g.course.club, lockClub: !!cur.lockClub, ponds: cur.ponds, holes: g.course.holes.map(function (h, i) { return { par: h.par, pts: h.pts.map(function (v) { return Math.round(v * 10) / 10; }), lock: was[i] }; }) };
        // the locked ones exactly as they were
        const old = JSON.parse(before); L.forEach(function (l, i) { if (l) { cur.holes[i].par = old.holes[i].par; cur.holes[i].pts = old.holes[i].pts; } }); if (o.lockClub) cur.club = old.club;
        finish(!g.ok ? 'Ingen felfri bana hittades. Det här är den bästa. Lås upp något hål och prova igen.' : (kind === 'fresh' && g.warm ? 'Helt nya hål gick inte runt de låsta, så de andra flyttades i stället.' : ''));
        changed(before); if (kind !== 'one') sel = -1; all();
    }
    $('stop').onclick = function () { if (!running) return; running.stopped = true; if (running.stop) running.stop(); else { runNo++; running = null; $('busy').hidden = true; words(); } };
    $('fresh').onclick = function () { plan('fresh'); }; $('mend').onclick = function () { plan('mend'); }; $('redo1').onclick = function () { plan('one'); };

    // ---------- the buttons ----------
    const edit = function (fn) { const b = snap(); fn(); note = ''; changed(b); all(); };
    $('card').onclick = function (e) { const b = e.target.closest('button'); if (b) { choose(sel === +b.dataset.i ? -1 : +b.dataset.i, 'card'); const f = $('card').querySelector('[data-i="' + b.dataset.i + '"]'); if (f) f.focus({ preventScroll: true }); } };
    $('lock').onclick = function () { edit(function () { if (sel === CLUB) cur.lockClub = !cur.lockClub; else cur.holes[sel].lock = !cur.holes[sel].lock; }); };
    $('par').onclick = function (e) { const p = +(e.target.dataset.p || 0); if (p && p !== cur.holes[sel].par) edit(function () { const h = cur.holes[sel], r = Q.repar(p, h.pts); h.par = r.par; h.pts = r.pts; h.lock = true; }); };
    $('all').onclick = function () { edit(function () { cur.holes.forEach(function (h) { h.lock = true; }); }); };
    $('none').onclick = function () { edit(function () { cur.holes.forEach(function (h) { h.lock = false; }); cur.lockClub = false; }); };
    $('reset').onclick = function () { edit(function () { cur = clone(given.courses[style]); sel = -1; }); };
    const step = function (a, b) { if (!a.length || running) return; b.push(snap()); cur = JSON.parse(a.pop()); note = ''; save(); all(); };
    $('undo').onclick = function () { step(past, ahead); }; $('again').onclick = function () { step(ahead, past); };
    document.addEventListener('keydown', function (e) { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) step(ahead, past); else step(past, ahead); } else if (e.key === 'Escape' && sel >= 0) choose(-1); });
    $('copy').onclick = function () {
        const t = JSON.stringify({ format: 'banritaren/1', land: name, style: style, club: cur.club, holes: cur.holes }), box = $('copybox'); box.value = t;
        const by = function () { box.hidden = false; box.select(); note = 'Markera texten under Mer och kopiera den.'; words(); };
        try { navigator.clipboard.writeText(t).then(function () { note = 'Banan är kopierad som text. Klistra in den i chatten.'; words(); }, by); } catch (e) { by(); }
    };
    $('zin').onclick = function () { zoom(0.7); }; $('zout').onclick = function () { zoom(1.43); }; $('zfit').onclick = function () { fit(); marks(); };
    $('land').onchange = function () { open(this.value, style); }; $('style').onclick = function (e) { const b = e.target.closest('button'); if (b) open(name, b.dataset.s); };

    let asked = 0;
    async function open(n, s) {
        const mine = ++asked; if (running) { runNo++; running = null; $('busy').hidden = true; kill(); }
        if (n !== name) {
            $('info').textContent = 'Hämtar marken …'; let o; try { o = JSON.parse(await text('lands/' + n + '.json')); } catch (e) { if (mine === asked) { $('info').textContent = 'Marken gick inte att hämta. Ladda om sidan och prova igen.'; $('land').value = name || n; } return; }
            if (mine !== asked) return; kill(); given = o; packed = o.land; land = Land.unpack(packed); name = n; view = null;
        }
        style = s; $('land').value = n; $('style').querySelectorAll('button').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.s === s); });
        const k = keep.courses[n + '/' + s]; cur = k && k.holes && k.holes.length === 18 ? k : clone(given.courses[s]); past = []; ahead = []; details = []; sel = -1; note = ''; save();
        if (!view) { drawLand(); fit(); } all();
    }
    new ResizeObserver(function () { if (view) { const s = size(); if (s.w > 1) { if (view.whole) fit(); else show(); marks(); } } }).observe($('map'));
    (async function () {
        $('style').innerHTML = Object.keys(STYLES).map(function (s) { return '<button data-s="' + s + '">' + STYLES[s] + '</button>'; }).join('');
        try { lands = JSON.parse(await text('lands/index.json')); } catch (e) { $('info').textContent = 'Platserna gick inte att hämta. Ladda om sidan.'; return; }
        lands.forEach(function (l) { const o = document.createElement('option'); o.value = l.name; o.textContent = l.title; $('land').appendChild(o); });
        open(lands.some(function (l) { return l.name === keep.land; }) ? keep.land : lands[0].name, STYLES[keep.style] ? keep.style : 'natur');
    })();
})();
