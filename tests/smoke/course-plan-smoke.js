// The course planner (course_plan.html) as a player uses it, on a phone and on a computer: three proposals on the saved land, a hole chosen, dragged,
// locked, its par changed, undo; new holes round the locked ones; holes drawn by hand with the rest laid out by the planner; and "build all 18",
// up to the first plate's page. The page, the planner and its threads are the real ones; the land is the planner's own kept ground, and the building
// (world-server/courses.js, tested in test_world_courses.js) and the collections are answered here.
// PLAN_SHOTS=<folder>: keep pictures. Needs a Chromium: CHROMIUM_PATH, or the one Playwright has.
const fs = require('fs'), path = require('path'), zlib = require('zlib'), express = require('express'), { chromium } = require('playwright-core'), ROOT = path.join(__dirname, '..', '..');
const P = require('../../tools/course-land/plan.js').load('norrmjole'), Land = require('../../tools/course-land/land-core.js'), Plan = require('../../world-server/course-plan.js');
const ANSWER = zlib.gzipSync(JSON.stringify({ land: Land.pack(P.land), at: [P.land.proj.lat0, P.land.proj.lon0], corners: [], size: P.land.size, nature: 'norden', heights: { name: 'x', metres: 25, ground: false }, made: '2026-12-31' }));
const MINE = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'lands', 'norrmjole.min.json'), 'utf8')).holes, AREA = { id: 'a1', name: 'Norrmjöle', ring: P.def.ring };
let bad = 0; const check = function (name, ok, detail) { console.log((ok ? '  pass  ' : '  FAIL  ') + name + (ok ? '' : '  ' + JSON.stringify(detail))); if (!ok) bad++; };

(async function () {
    const found = process.env.CHROMIUM_PATH || ['chrome-linux64', 'chrome-linux'].map(function (d) { return '/opt/pw-browsers/chromium/' + d + '/chrome'; }).find(fs.existsSync);
    const browser = await chromium.launch({ executablePath: found, args: ['--no-sandbox'] });
    async function run(kind) {
        const app = express(), got = { body: null, collection: null }, plates = []; let away = false, builds = 0, made = 0, noCard = false; app.use(express.json());
        app.use('/api', function (q, r, next) { if (away) return r.status(502).json({}); next(); });
        const courses = { begin: async function (b) { const c = Plan.read(b); got.body = c; builds++; return { id: c.id, waiting: false }; }, look: async function (id) { return { id: id, entry: { id: id, plates: MINE.map(function (h, i) { return { plate: i + 1, holes: [i + 1], error: null }; }) } }; }, file: async function () { return null; } };
        require('../../world-server').mount(app, { tiles: {}, places: {}, ground: {}, land: { ask: function () { return { land: ANSWER }; } }, courses: courses });
        // as the real server does for a device that has an account (server.js checkDevice): the id alone is not enough
        app.use('/api/collections', function (q, r, next) { if (!q.headers['x-user-id'] || !/^[0-9a-f]{64}$/.test(q.headers['x-user-token'] || '')) return r.status(401).json({ error: 'not this device' }); next(); });
        app.post('/api/collections', function (q, r) { got.collection = q.body; made++; r.json({ success: true, id: 'COL1' }); });
        app.get('/api/collections/COL1/card', function (q, r) { if (noCard) return r.status(502).json({}); r.json({ id: 'COL1', name: 'Norrmjöle', plateHoles: 1, room: 18, filled: plates.length, plates: Array.from({ length: 18 }, function (v, i) { return plates[i] ? { code: plates[i] } : null; }), total: { par: 70 } }); });
        app.get('/arcade.html', function (q, r) { r.send('<title>the builder</title>'); });
        app.use(express.static(ROOT));
        const srv = await new Promise(function (ok) { const s = app.listen(0, '127.0.0.1', function () { ok(s); }); }), url = 'http://127.0.0.1:' + srv.address().port + '/course_plan.html';
        const phone = kind === 'phone', say = function (n, ok, d) { check(kind + ': ' + n, ok, d); };
        const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: 780 } : { width: 1280, height: 800 }, hasTouch: phone, isMobile: phone, locale: 'sv-SE', serviceWorkers: 'block' }), page = await ctx.newPage(), errors = [];
        await ctx.route(function (u) { return u.hostname !== '127.0.0.1'; }, function (r) { r.abort(); });
        await ctx.addInitScript(function () { if (!localStorage.getItem('golf_os_lang')) localStorage.setItem('golf_os_lang', 'sv'); });
        page.on('pageerror', function (e) { errors.push(e.message); });
        const shot = async function (n) { if (process.env.PLAN_SHOTS) await page.screenshot({ path: path.join(process.env.PLAN_SHOTS, 'plan_' + kind + '_' + n + '.png') }); };
        const S = function () { return page.evaluate(function () { const s = window.coursePlanState; return { holes: s.cur && s.cur.holes, club: s.cur && s.cur.club, info: document.getElementById('info').innerText, bad: s.bad.length, name: document.getElementById('name').textContent, over: document.documentElement.scrollWidth > innerWidth || document.querySelector('#panel').getBoundingClientRect().bottom > innerHeight + 1 }; }); };
        const at = function (x, y) { return page.evaluate(async function (q) { await new Promise(function (r) { requestAnimationFrame(function () { requestAnimationFrame(r); }); });   /* (the map has its size: the words under it may just have changed) */
            const s = window.coursePlanState, r = document.getElementById('svg').getBoundingClientRect(), l = s.land, v = s.view; return [r.left + r.width / 2 + (q[0] - l.x0 - v.x) / v.k, r.top + r.height / 2 + (l.y0 + l.h * l.step - q[1] - v.y) / v.k]; }, [x, y]); };
        const cdp = await ctx.newCDPSession(page), touch = function (type, p) { return cdp.send('Input.dispatchTouchEvent', { type: type, touchPoints: p ? [{ x: p[0], y: p[1] }] : [] }); };
        const tap = async function (x, y) { const p = await at(x, y); if (phone) await page.touchscreen.tap(p[0], p[1]); else await page.mouse.click(p[0], p[1]); };
        const drag = async function (a, b, midway) { const p = await at(a[0], a[1]), q = await at(b[0], b[1]), m = phone ? [p[0] + (p[0] > 195 ? -40 : 40), p[1]] : [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];   /* (a finger counts as dragging after 8 px: on a small map, with long words under it, 50 m is hardly more) */ if (phone) { await touch('touchStart', p); await touch('touchMove', m); if (midway) await midway(); await touch('touchMove', q); await touch('touchEnd'); } else { await page.mouse.move(p[0], p[1]); await page.mouse.down(); await page.mouse.move(m[0], m[1]); if (midway) await midway(); await page.mouse.move(q[0], q[1]); await page.mouse.up(); } };
        const idle = function () { return page.waitForFunction(function () { return !window.coursePlanState.busy; }, null, { timeout: 60000 }); };

        await page.goto(url); await page.waitForSelector('#info h2'); say('without a saved area it leads to the map', /Ringa in marken/.test(await page.innerText('#info')) && await page.getAttribute('#does a', 'href') === 'world_map.html');
        await page.evaluate(function (a) { localStorage.setItem('golf_areas', JSON.stringify([a])); }, AREA); away = true; await page.goto(url + '?area=a1'); await page.waitForSelector('#refetch'); say('says so when the land cannot be fetched', /gick inte att hämta/.test(await page.innerText('#info')));
        away = false; await page.click('#refetch'); await page.waitForFunction(function () { return coursePlanState.cur && coursePlanState.cur.holes.length === 18; }, null, { timeout: 90000 }); let s = await S();
        say('a first proposal of 18 holes on the land', s.holes.length === 18 && /^Par 7\d, /m.test(s.info) && s.name === 'Norrmjöle', s.info); say('fits the screen', !s.over); if (phone) { const map = await page.evaluate(function () { return document.getElementById('map').clientHeight; }); say('the map keeps its room above the words', map > 250, map); }
        say('all landscapes can be reached, the chosen one is in sight', await page.evaluate(function () { const r = document.getElementById('natures'), a = r.getBoundingClientRect(), b = r.querySelector('[aria-pressed=true]').getBoundingClientRect(); return r.children.length === 11 && b.left >= a.left - 1 && b.right <= a.right + 1 && (r.scrollWidth <= r.clientWidth + 1 || getComputedStyle(r).overflowX === 'auto'); })); await shot('proposal');

        // drawn by hand (the other proposals are worked out meanwhile)
        await page.click('#s-egen'); say('one\'s own course begins empty', /Rita din egen bana/.test(await page.innerText('#info'))); await page.click('#draw');
        const h = MINE[0].pts, g = MINE[3].pts; await tap(h[0], h[1]); say('the tee, then the green', /green ska vara/.test(await page.innerText('#info'))); await tap(h[0] + 12, h[1]); say('a green on the tee is not taken', /minst 60 m/.test(await page.innerText('#info')));
        await tap(h[4], h[5]); await tap(g[0], g[1]); await tap(g[2], g[3]); s = await S();
        say('two holes drawn, a par 4 with a bend and a par 3, and a clubhouse by the first tee', s.holes.length === 2 && s.holes[0].par === 4 && s.holes[0].pts.length === 6 && s.holes[1].par === 3 && Math.hypot(s.club.x - h[0], s.club.y - h[1]) < 110, s); await shot('drawing');
        await tap(-63, 1e3); say('not outside the land', (await S()).holes.length === 2); await page.click('#drawn'); const mine = (await S()).holes.map(function (q) { return q.pts.join(); });
        await page.click('#rest'); await idle(); s = await S(); say('the planner lays out the other 16 round them', s.holes.length === 18 && s.holes.slice(0, 2).map(function (q) { return q.pts.join(); }).join('|') === mine.join('|') && s.holes[0].lock && !s.holes[5].lock, s.info); await shot('rest');
        await page.click('#undo'); say('undo takes them back', (await S()).holes.length === 2); await page.click('#again'); say('and redo gives them again', (await S()).holes.length === 18);

        // a hole changed
        // (the planner works by the clock, so the holes lie differently every time: one whose green, and where it is dragged, is clear of the map's buttons)
        const clear = async function (i) { const g = (await S()).holes[i].pts.slice(-2); for (const d of [[0, 0], [40, 30]]) { const p = await at(g[0] + d[0], g[1] + d[1]); if (!await page.evaluate(function (p) { const e = document.elementFromPoint(p[0], p[1]); return !!e && document.getElementById('svg').contains(e); }, p)) return false; } return true; };
        let N = 4; for (; N < 17; N++) { await page.click('#h' + N); if (await clear(N)) break; }   // (chosen first: the map has another size then)
        let q = (await S()).holes[N], z = q.pts.length; say('a hole chosen on the card', (await page.innerText('#info')).indexOf('Hål ' + (N + 1) + ', par') === 0);
        await drag([q.pts[z - 2], q.pts[z - 1]], [q.pts[z - 2] + 40, q.pts[z - 1] + 30]); s = await S(); say('its green dragged, and the hole locked', s.holes[N].lock && Math.hypot(s.holes[N].pts[s.holes[N].pts.length - 2] - q.pts[z - 2] - 40, s.holes[N].pts[s.holes[N].pts.length - 1] - q.pts[z - 1] - 30) < 4, [q.pts, s.holes[N]]); await shot('hole');
        // the words under the map may take another line while a hole is dragged: the map gets smaller, and the hole stays under the finger
        if (phone) { const room = function (px) { return page.evaluate(async function (h) { document.getElementById('panel').style.minHeight = h; await new Promise(function (r) { requestAnimationFrame(function () { requestAnimationFrame(r); }); }); return [coursePlanState.view.k, document.getElementById('map').clientHeight]; }, px); };
        const k0 = await room(''), e0 = s.holes[N].pts.slice(-2); let k1 = null; await drag(e0, [e0[0] - 40, e0[1] - 30], async function () { k1 = await room('480px'); }); const e1 = (await S()).holes[N].pts.slice(-2), k2 = await room('480px');
        say('dragged while the map gets smaller: it follows the finger, and the map fits again when let go', k1[1] < k0[1] - 40 && k1[0] === k0[0] && k2[0] > k0[0] * 1.1 && Math.hypot(e1[0] - e0[0] + 40, e1[1] - e0[1] + 30) < 4, [k0, k1, k2, e0, e1]);
        await room(''); await page.click('#undo'); s = await S(); say('and undone in one step', s.holes[N].pts.slice(-2).join() === e0.join(), [s.holes[N].pts, e0]); }
        await page.click('#lock'); say('unlocked with the button', !(await S()).holes[N].lock); const to = s.holes[N].par === 3 ? 4 : 3; await page.click('#p' + to); s = await S(); say('made another par, with the bends it has', s.holes[N].par === to && s.holes[N].pts.length === 4 + 2 * (to - 3), s.holes[N]); await page.click('#undo'); await page.click('#undo'); await page.click('#undo');
        say('back as it was', (await S()).holes[N].pts.join() === q.pts.join());

        // the same page again: everything is there
        await page.reload(); await page.waitForFunction(function () { return coursePlanState.cur; }); s = await S(); say('kept on the device', s.holes.length === 18 && s.holes[0].pts.join() === mine[0] && await page.getAttribute('#s-egen', 'aria-pressed') === 'true');

        // what grows there: the place's own, or another
        say('the landscape is that of the place', /efter platsen/.test(await page.innerText('#nature')) && await page.getAttribute('#n-norden', 'aria-pressed') === 'true'); await page.click('#n-medelhavet');
        say('and can be another', await page.innerText('#nature') === 'Miljö' && await page.getAttribute('#n-medelhavet', 'aria-pressed') === 'true' && !(await S()).over); await shot('nature');

        // all 18 in 3D
        await page.click('#build'); say('asks before it builds', /Bygga alla 18/.test(await page.innerText('#info')) && !builds); await shot('ask'); await page.click('#ask-no'); say('and can be answered no', await page.isVisible('#build')); await page.click('#build');
        away = true; await page.click('#ask-yes'); await page.waitForFunction(function () { return /gick inte att förbereda/.test(document.getElementById('does').innerText); }); say('says so when the server does not answer', true); away = false;
        await Promise.all([page.waitForURL(/arcade\.html/), page.click('#ask-yes')]); const u = new URL(page.url()).searchParams, b = JSON.parse(await page.evaluate(function () { return sessionStorage.getItem('osm_batch'); }));
        say('the drawing is sent, 18 places are made, and the first plate is opened', got.body.plan.holes.length === 18 && got.body.name === 'Norrmjöle' && got.collection.type === '18' && got.collection.plate_holes === 1 && u.get('osm') === got.body.id && u.get('osm_plate') === '1' && u.get('slot') === '0' && u.get('collection') === 'COL1' && u.get('osm_batch') === '1', page.url());
        say('with the landscape that was chosen', got.body.plan.nature === 'medelhavet', got.body.plan.nature);
        const seedOf = function () { return page.evaluate(function () { const k = JSON.parse(localStorage.getItem('golf_plans')).a1; return [k.seed, k.built.seed]; }); }, sd = await seedOf();
        say('with the seed its greens are drawn from, kept with the plan', Number.isInteger(got.body.plan.seed) && got.body.plan.seed > 0 && sd[1] === got.body.plan.seed && Math.abs(sd[0] - sd[1]) < 4, [got.body.plan.seed, sd]);
        say('the run knows where to come back to', b.osm === got.body.id && b.total === 18 && b.back === 'course_plan.html?area=a1', b);
        // stopped after seven
        for (let i = 0; i < 7; i++) plates.push('CODE' + i); await page.goto(url + '?area=a1'); await page.waitForFunction(function () { return /7 av 18/.test(document.getElementById('info').innerText); }); await page.click('#build'); await Promise.all([page.waitForURL(/arcade\.html/), page.click('#ask-yes')]);
        say('goes on with hole 8 in the same course', /osm_plate=8&/.test(page.url()) && /slot=7/.test(page.url()) && /collection=COL1/.test(page.url()), page.url());
        // another name on the land since, and the card of the built holes not to be had just when the page opens: still hole 8 of the same course (it began anew with hole 1)
        noCard = true; await page.goto(url + '?area=a1'); await page.waitForSelector('#h1'); await page.evaluate(function () { const a = JSON.parse(localStorage.getItem('golf_areas')); a[0].name = 'Ett annat namn'; localStorage.setItem('golf_areas', JSON.stringify(a)); }); await page.reload(); await page.waitForSelector('#build'); await page.click('#build');
        await page.click('#ask-yes'); await page.waitForFunction(function () { return /gick inte att förbereda/.test(document.getElementById('does').innerText); }); noCard = false; await Promise.all([page.waitForURL(/arcade\.html/), page.click('#ask-yes')]);
        say('also with another name on the land, and when the card came late', /osm_plate=8&/.test(page.url()) && /slot=7/.test(page.url()) && /collection=COL1/.test(page.url()) && made === 1, [page.url(), made]);
        // a corner of the land moved a little: the holes and the middle are the same, but the plates left would be made from the old boundary. A new course
        await page.goto(url + '?area=a1'); await page.waitForSelector('#h1'); await page.evaluate(function () { const a = JSON.parse(localStorage.getItem('golf_areas')); a[0].ring[0][0] += 0.0002; localStorage.setItem('golf_areas', JSON.stringify(a)); });
        await page.reload(); await page.waitForFunction(function () { return /ändrat banan/.test(document.getElementById('info').innerText) || /7 av 18/.test(document.getElementById('info').innerText); }); await page.click('#build'); await Promise.all([page.waitForURL(/arcade\.html/), page.click('#ask-yes')]);
        say('begins a new course when the boundary has been moved', /osm_plate=1&/.test(page.url()) && /slot=0/.test(page.url()) && made === 2 && Math.abs(got.body.ring[0][0] - AREA.ring[0][0] - 0.0002) < 2e-5, [page.url(), made]);
        for (let i = 7; i < 18; i++) plates.push('CODE' + i); await page.evaluate(function () { const o = JSON.parse(sessionStorage.getItem('osm_batch')); o.warnings = ['hål 3: bunker']; o.done = true; sessionStorage.setItem('osm_batch', JSON.stringify(o)); });
        await page.goto(url + '?area=a1&batch_done=' + got.body.id); await page.waitForSelector('#play'); s = await S(); say('finished: played from here, and told what could not be built', /course=CODE0&collection=COL1/.test(await page.getAttribute('#play', 'href')) && /hål 3: bunker/.test(s.info), s.info); await shot('built');
        // built when the place had another nature than it is given now: it keeps the one it was built with
        await page.evaluate(function () { const all = JSON.parse(localStorage.getItem('golf_plans')); delete all.a1.nature; localStorage.setItem('golf_plans', JSON.stringify(all)); }); await page.reload(); await page.waitForSelector('#play');
        say('a course that is built keeps its landscape when the place gets another', await page.getAttribute('#n-medelhavet', 'aria-pressed') === 'true' && !/ändrat banan/.test(await page.innerText('#info')), await page.innerText('#info'));
        // built before there were seeds: drawn as it was built, not as a new one would be
        const green = function () { return page.evaluate(function () { return coursePlanState.details[0].green.map(function (p) { return p.x.toFixed(2) + ' ' + p.y.toFixed(2); }).join(); }); }, built = function (s) { return page.evaluate(function (v) { const all = JSON.parse(localStorage.getItem('golf_plans')); if (v) all.a1.built.seed = v; else delete all.a1.built.seed; localStorage.setItem('golf_plans', JSON.stringify(all)); }, s); };
        const g1 = await green(), s1 = (await seedOf())[1]; await built(0); await page.reload(); await page.waitForSelector('#play'); const g0 = await green(), want = await page.evaluate(function () { const s = coursePlanState; return CourseRoute.detail(s.land, s.cur.holes[0], 100, s.cur.ponds).green.map(function (p) { return p.x.toFixed(2) + ' ' + p.y.toFixed(2); }).join(); });
        say('a course built before the greens were drawn by place keeps the ones it has', g0 === want && g0 !== g1, [g0, want]); await built(s1); await page.reload(); await page.waitForSelector('#play'); say('... and one built since keeps its own', await green() === g1);
        // the place's own landscape chosen over the one it was built with: the choice is still there when the page is opened again
        await page.click('#n-norden'); await page.reload(); await page.waitForSelector('#h1'); await page.waitForSelector('#n-norden');
        say('the place\'s own landscape, chosen afterwards, stays chosen', await page.getAttribute('#n-norden', 'aria-pressed') === 'true', await page.evaluate(function () { return JSON.parse(localStorage.getItem('golf_plans')).a1.nature; })); await page.click('#n-medelhavet'); await page.waitForSelector('#play');
        await page.click('#h6'); say('every hole opens in the builder', /autorun=edit_build&edit=CODE6&collection=COL1&slot=6/.test(await page.getAttribute('#open', 'href')));
        await page.click('#h6'); await page.click('#h1'); q = (await S()).holes[1]; await drag([q.pts[2], q.pts[3]], [q.pts[2] + 40, q.pts[3] - 30]); await page.click('#h1'); say('changed afterwards: said, and a new build offered', /ändrat banan/.test(await page.innerText('#info')) && /ändrade/.test(await page.innerText('#build')));
        await page.evaluate(function () { localStorage.setItem('golf_os_lang', 'en'); }); await page.reload(); await page.waitForSelector('#build'); say('in English too', /holes/.test(await page.innerText('#fresh')) && !/cp_/.test(await page.innerText('body')), await page.innerText('body')); say('no errors on the page', !errors.length, errors);
        await ctx.close(); srv.close();
    }
    await Promise.all((process.env.PLAN_KIND ? [process.env.PLAN_KIND] : ['phone', 'computer']).map(run));
    await browser.close(); console.log(bad ? bad + ' failed' : 'all passed'); process.exit(bad ? 1 : 0);
})().catch(function (e) { console.error(e); process.exit(1); });
