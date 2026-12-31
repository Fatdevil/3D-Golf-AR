// The world map (world_map.html) as a player uses it, on a phone and on a computer: search, mark out land by finger, mouse, button and keys,
// move corners, the help when it is too small or too large, undo, save, reload, no connection. The page and the search are the real ones;
// the map's tiles and the ground's answers are made here, so nothing outside is asked.
// WORLD_SHOTS=<folder>: keep pictures. Needs a Chromium: CHROMIUM_PATH, or the one Playwright has.
const fs = require('fs'), path = require('path'), express = require('express'), { chromium } = require('playwright-core'), ROOT = path.join(__dirname, '..', '..'), C = require('../../world-map-core.js'), zlib = require('zlib'), Land = require('../../tools/course-land/land-core.js');
const LAND = { packed: Land.pack(require('../../tools/course-land/plan.js').load('norrmjole').land) };
let bad = 0; const check = function (name, ok, detail) { console.log((ok ? '  pass  ' : '  FAIL  ') + name + (ok ? '' : '  ' + JSON.stringify(detail))); if (!ok) bad++; };
const near = function (a, b, d) { return Math.abs(a - b) <= d; };

(async function () {
    const warn = console.warn; console.warn = function () { };
    const found = process.env.CHROMIUM_PATH || ['chrome-linux64', 'chrome-linux'].map(function (d) { return '/opt/pw-browsers/chromium/' + d + '/chrome'; }).find(fs.existsSync);
    const browser = await chromium.launch({ executablePath: found, args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

    async function run(kind) {
        const app = express(); let share = 0.95, away = false, slow = 0, landAway = false, asked = 0;
        app.use('/api', function (q, r, next) { if (away) return r.status(502).json({ error: 'away' }); next(); });
        require('../../world-server').mount(app, {
            tiles: { tile: async function () { return null; } }, places: require('../../world-server/places.js').create({ fetch: async function () { throw new Error('no network in the test'); } }),
            ground: { look: async function (ring) { if (slow) await new Promise(function (ok) { setTimeout(ok, slow); }); const ha = C.hectares(ring); return { ha: ha, usable: ha * share, steep: 3, houses: 4, share: { woods: 60, open: 20, field: 15, built: 5, bare: 0, snow: 0, water: 0, wet: 0 }, low: 8, high: 27, fall: 2, heights: 30, quality: 'rough' }; } },
            // the land: two questions told how far it is, then a small real one from the planner's own kept ground, put where the boundary is
            land: { ask: function (ring) {
                if (landAway) throw new Error('away'); asked++; if (asked % 3) return { done: asked % 3 === 1 ? [] : ['map', 'heights'], waiting: false };
                const la = ring.map(function (p) { return p[0]; }), lo = ring.map(function (p) { return p[1]; }), n = Math.max.apply(null, la), s = Math.min.apply(null, la), w = Math.min.apply(null, lo), e = Math.max.apply(null, lo);
                return { land: zlib.gzipSync(JSON.stringify({ land: LAND.packed, at: ring[0], corners: [[n, w], [n, e], [s, e], [s, w]], size: { total: 70, water: 6, built: 0.2, steep: 3.4, wet: 0, usable: 58.4 }, heights: { name: 'EU-DEM', metres: 25, ground: false }, made: '2026-12-31' })) };
            } }
        });
        app.use(express.static(ROOT));
        const srv = await new Promise(function (ok) { const s = app.listen(0, '127.0.0.1', function () { ok(s); }); }), url = 'http://127.0.0.1:' + srv.address().port + '/world_map.html';
        const phone = kind === 'phone', say = function (n, ok, d) { check(kind + ': ' + n, ok, d); };
        const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 800 }, hasTouch: phone, isMobile: phone, locale: 'sv-SE', reducedMotion: 'reduce', serviceWorkers: 'block' }), page = await ctx.newPage(), errors = [];
        await ctx.route(function (u) { return u.hostname !== '127.0.0.1'; }, function (r) { r.abort(); });
        await ctx.addInitScript(function () { if (!localStorage.getItem('golf_os_lang')) localStorage.setItem('golf_os_lang', 'sv'); });
        page.on('pageerror', function (e) { errors.push(e.message); });
        const S = function () { return page.evaluate(function () { const s = window.worldMapState, m = window.worldMap, c = m.getCenter(); return { mode: s.mode, ring: s.ring, ha: s.ring ? WorldMapCore.hectares(s.ring) : 0, zoom: m.getZoom(), at: [c.lat, c.lng], level: document.querySelector('#panel').className, text: document.querySelector('#panel').innerText }; }); };
        const ready = function () { return page.waitForFunction(function () { return window.worldMap && worldMap.isStyleLoaded() && !worldMap.isMoving(); }, null, { timeout: 30000 }); };
        const told = function () { return page.waitForFunction(function () { return window.worldMapState.ground || window.worldMapState.failed; }, null, { timeout: 15000 }); };
        const shot = async function (n) { if (process.env.WORLD_SHOTS) await page.screenshot({ path: path.join(process.env.WORLD_SHOTS, 'world_' + kind + '_' + n + '.png') }); };
        const cdp = await ctx.newCDPSession(page), touch = function (type, pts) { return cdp.send('Input.dispatchTouchEvent', { type: type, touchPoints: pts.map(function (p, i) { return { x: p[0], y: p[1], id: i }; }) }); };
        // a line through points, with one finger or the mouse
        const drag = async function (pts) {
            if (phone) { await touch('touchStart', [pts[0]]); for (const p of pts.slice(1)) await touch('touchMove', [p]); await touch('touchEnd', []); }
            else { await page.mouse.move(pts[0][0], pts[0][1]); await page.mouse.down(); for (const p of pts.slice(1)) await page.mouse.move(p[0], p[1]); await page.mouse.up(); }
        };
        const loop = function (x, y, r) { const o = []; for (let i = 0; i <= 40; i++) { const a = i / 41 * 2 * Math.PI; o.push([Math.round(x + r * Math.cos(a)), Math.round(y + r * 0.8 * Math.sin(a))]); } return o; };
        const steps = function (a, b) { const o = []; for (let i = 0; i <= 8; i++) o.push([a[0] + (b[0] - a[0]) * i / 8, a[1] + (b[1] - a[1]) * i / 8]); return o; };
        // where a handle is, when the map has come to rest
        const spot = async function (sel, i) { await told(); await page.waitForTimeout(150); await page.waitForFunction(function () { return !worldMap.isMoving(); }); const b = await page.locator(sel).nth(i || 0).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };

        await page.goto(url); await ready(); let s = await S();
        say('starts with the world, in Swedish, and land can not be marked out from space', s.mode === 'find' && /Bygg var som helst/.test(s.text) && await page.locator('#draw').isDisabled() && await page.locator('#ready').isDisabled(), s); await shot('start');
        await page.fill('#q', 'umea'); await page.waitForSelector('#hits [data-i="0"]'); await page.waitForTimeout(300);
        say('finds Umeå without its ring', /Umeå/.test(await page.innerText('#hits')), await page.innerText('#hits')); await shot('search');
        await page.press('#q', 'ArrowDown'); say('the arrow keys choose in the list', await page.getAttribute('#hit0', 'aria-selected') === 'true'); await page.press('#q', 'Enter'); await ready(); s = await S();
        say('goes to Umeå', near(s.at[0], 63.83, 0.05) && near(s.at[1], 20.26, 0.05) && s.zoom > 12 && await page.locator('#hits').isHidden(), s);
        await page.fill('#q', 'zzzqqx'); await page.waitForSelector('#hits .say'); await page.waitForTimeout(400); say('says so when no place has the name', /Ingen plats med det namnet|Letar/.test(await page.innerText('#hits')), await page.innerText('#hits')); await page.press('#q', 'Escape');

        // marked out by hand
        const box = await page.locator('#map').boundingBox(), mx = box.x + box.width / 2, my = box.y + box.height / 2 + 10, before = (await S()).at;
        await page.click('#draw'); await drag(loop(mx, my, 100)); await ready(); s = await S();
        const mpp = 78271.5 * Math.cos(63.83 * Math.PI / 180) / Math.pow(2, 13), want = Math.PI * 100 * 80 * mpp * mpp / 1e4;
        say('a loop drawn by hand becomes an area of its size', s.mode === 'area' && s.ring.length >= 5 && s.ring.length <= 10 && near(s.ha / want, 1, 0.05), [s.ha, want, s.ring && s.ring.length]);
        say('the map stood still under the hand', near(s.at[0], before[0], 0.03), [s.at, before]);
        await told(); await page.waitForTimeout(200); await page.waitForFunction(function () { return !window.worldMap.isMoving(); }); await shot('drawn');
        s = await S(); say('the ground is told', /Skog 60 %/.test(s.text) && /4 innanför gränsen/.test(s.text) && /8 till 27 m/.test(s.text) && /Ungefär/.test(s.text), s.text);
        const whole = await page.evaluate(function () { const r = document.getElementById('map').getBoundingClientRect(); return worldMapState.ring.every(function (p) { const q = worldMap.project([p[1], p[0]]); return q.x > 0 && q.y > 60 && q.x < r.width && q.y < r.height; }); }); say('the whole area is in the picture, also when the panel has grown', whole);

        // changed
        const ha0 = s.ha, n0 = s.ring.length; let a = await spot('.stake', 0), m = [mx, my]; const c0 = s.ring[0];
        await drag(steps(a, [a[0] + (m[0] - a[0]) * 0.4, a[1] + (m[1] - a[1]) * 0.4])); s = await S(); say('a corner moves with the hand', s.ring.length === n0 && s.ha < ha0 - 1 && s.ring[0].join() !== c0.join(), [ha0, s.ha]);
        await page.click('#undo'); s = await S(); say('undo puts it back', near(s.ha, ha0, 0.01), [ha0, s.ha]);
        const free = await page.evaluate(function () { return [].findIndex.call(document.querySelectorAll('.mid'), function (e) { return !e.hidden; }); });
        if (free >= 0) { a = await spot('.mid', free); await drag(steps(a, [a[0] + (a[0] - m[0]) * 0.2, a[1] + (a[1] - m[1]) * 0.2])); s = await S(); say('a new corner is pulled out of a side', s.ring.length === n0 + 1 && s.ha > ha0, [n0, s.ring.length, ha0, s.ha]); await page.click('#undo'); } else say('a side has a handle for a new corner', false);
        // an answer about the ground that comes while a corner is held does not move the map under the finger
        slow = 900; a = await spot('.stake', 0); await page.locator('.stake').nth(2).focus(); await page.keyboard.press('ArrowUp'); await page.waitForTimeout(550); const t0 = await page.evaluate(function () { const c = worldMap.getCenter(); return [c.lat, c.lng, document.getElementById('map').clientHeight]; });
        const half = steps(a, [a[0] + (m[0] - a[0]) * 0.3, a[1] + (m[1] - a[1]) * 0.3]), now = function () { return page.evaluate(function () { const c = worldMap.getCenter(); return [c.lat, c.lng, document.getElementById('map').clientHeight]; }); };
        if (phone) { await touch('touchStart', [half[0]]); for (const p of half.slice(1)) await touch('touchMove', [p]); } else { await page.mouse.move(half[0][0], half[0][1]); await page.mouse.down(); for (const p of half.slice(1)) await page.mouse.move(p[0], p[1]); }
        await page.waitForTimeout(1100); const t1 = await now(); say('the map stands still while a corner is held', t0.join() === t1.join(), [t0, t1]); if (phone) await touch('touchEnd', []); else await page.mouse.up(); slow = 0; await page.click('#undo'); await page.click('#undo'); s = await S(); say('two steps back', near(s.ha, ha0, 0.01), [s.ha, ha0]);
        a = await spot('.whole'); await drag(steps(a, [a[0] + 30, a[1] + 20])); s = await S(); say('the whole area is moved, its size kept', near(s.ha, ha0, 0.2) && s.ring[0][1] > c0[1] && s.ring[0][0] < c0[0], [s.ha, ha0]); await page.click('#undo');
        await page.locator('.stake').nth(1).focus(); await page.keyboard.press('ArrowLeft'); s = await S(); const kept = await page.evaluate(function () { return document.activeElement.className.indexOf('stake') >= 0; }); say('a corner moves with the arrow keys and keeps the focus', kept && !near(s.ha, ha0, 1e-6), s.ha);
        await page.keyboard.press('Delete'); s = await S(); say('Delete takes a corner away', s.ring.length === n0 - 1, s.ring.length); await page.click('#undo'); await page.click('#undo');

        // help with the size
        const set = function (ha, r) { return page.evaluate(function (q) { worldMapState.ring = q[1] || WorldMapCore.readyMade([63.8, 20.2], q[0]); worldMapState.undo = [null]; document.getElementById('undo').disabled = false; const s = worldMapState.ring; worldMapState.undo = [s]; document.getElementById('undo').click(); }, [ha, r]); };
        await set(25); await told(); await page.waitForTimeout(100); s = await S(); say('too small: says so and offers what is enough', s.level === 'no' && /Gör det till 70 hektar/.test(s.text), s.text); await shot('small');
        await page.click('#resize'); await told(); await page.waitForTimeout(100); s = await S(); say('one press makes it enough', near(s.ha, 70, 0.5) && s.level === 'yes', [s.ha, s.level]);
        await set(300); s = await S(); say('too large: can not be kept, and is made smaller with one press', s.level === 'most' && await page.locator('#save').isDisabled(), s.text); await page.click('#resize'); s = await S(); say('... to 80 hectares', near(s.ha, 80, 0.5), s.ha);
        share = 0.2; await set(90); await told(); await page.waitForTimeout(100); s = await S(); share = 0.95; say('poor land: another spot is advised', s.level === 'poor', s.level);
        await set(0, [[63.8, 20.2], [63.808, 20.22], [63.808, 20.2], [63.8, 20.22]]); s = await S(); say('a boundary that crosses itself is told', s.level === 'crossed' && await page.locator('#save').isDisabled(), s.level);

        // begun and dropped
        await set(70); await page.click('#again'); await page.waitForTimeout(700); await page.keyboard.press('Escape'); s = await S(); say('drawing again, given up: the area is still there', s.mode === 'area' && near(s.ha, 70, 0.5), s);
        await page.click('#again'); await drag([[mx, my], [mx + 4, my + 3]]); s = await S(); say('a tap is no boundary, and says what to do', s.mode === 'draw' && /för litet för en gräns/.test(s.text), s.text);
        if (phone) {
            const z = (await S()).zoom; await touch('touchStart', [[mx, my]]); await touch('touchMove', [[mx + 10, my]]); await touch('touchStart', [[mx + 10, my], [mx - 60, my]]); for (let i = 1; i < 8; i++) await touch('touchMove', [[mx + 10 + i * 8, my], [mx - 60 - i * 8, my]]); await touch('touchEnd', []); await ready(); s = await S();
            say('two fingers move the map in the middle of drawing', s.mode === 'draw' && s.zoom > z + 0.3, [z, s.zoom]);
        }
        await page.click('#cancel');

        // kept
        await told(); await page.click('#save'); s = await S(); say('saved', s.mode === 'saved' && /Mina områden/.test(s.text), s.text); await page.fill('#name', 'Åkern <b>&'); await shot('fetching');
        const have = function () { return page.waitForFunction(function () { const l = window.worldMapState.land; return l && (l.ready || l.failed); }, null, { timeout: 15000 }); }, painted = function () { return page.evaluate(function () { return worldMap.getLayoutProperty('found', 'visibility') === 'visible'; }); };
        say('the land is fetched at once, step by step', /Hämtar marken/.test(s.text) && !await painted(), s.text); await page.waitForFunction(function () { return document.querySelectorAll('.steps li.ok').length === 2; }, null, { timeout: 8000 });
        await have(); await page.waitForTimeout(150); s = await S(); say('then shown on the map, with its numbers and how sure the heights are', await painted() && /Går att bygga på\s+58 hektar/.test(s.text) && /25 m mellan punkterna \(EU-DEM\)\. Trädtoppar/.test(s.text) && !/Vid hus/.test(s.text), s.text); await shot('saved');
        say('the name typed meanwhile is kept', await page.inputValue('#name') === 'Åkern <b>&', await page.inputValue('#name'));
        await page.reload(); await ready(); s = await S(); say('there after a new start, under its name', s.mode === 'find' && /Åkern <b>&/.test(s.text) && /70 hektar/.test(s.text), s.text);
        const list = await page.evaluate(function () { return JSON.parse(localStorage.getItem('golf_areas')); }); say('kept as the planner reads it', list.length === 1 && list[0].ring.length === 8 && near(list[0].ring[0][0], 63.8, 0.02), list);
        await page.click('#go0'); await ready(); s = await S(); say('opened again on its place', s.mode === 'saved' && near(s.at[0], 63.8, 0.02) && near(s.ha, 70, 0.5), s); await have(); say('with its land', await painted());
        await page.click('#edit'); await ready(); s = await S(); say('the boundary can be changed again: the painted land goes away', s.mode === 'area' && !await painted() && await page.locator('.stake').count() > 3, s.mode); await told(); landAway = true; await page.click('#save'); await have(); s = await S();
        say('no answer about the land: said, the area is kept', /gick inte att hämta/.test(s.text) && !await painted(), s.text); landAway = false; await page.click('#refetch'); await have(); say('and fetched when asked again', await painted());
        say('saved again it is still one', await page.evaluate(function () { return JSON.parse(localStorage.getItem('golf_areas')).length; }) === 1);
        await page.click('#new'); await page.click('[data-off="0"]'); s = await S(); say('taken away', !/70 hektar\s*$/m.test(s.text.split('Mina områden')[1] || '') && /är borttaget/.test(s.text), s.text); await page.click('#back-again'); s = await S(); say('and brought back', /Åkern/.test(s.text), s.text);
        await page.evaluate(function () { worldMap.jumpTo({ center: [179.999, -16.8], zoom: 13 }); }); await page.click('#ready'); await ready(); await told(); s = await S(); say('an area over the date line is whole', near(s.ha, 70, 0.5) && s.ring.every(function (p) { return Math.abs(p[1]) <= 180; }) && s.zoom > 11, s);
        await page.reload(); await ready(); s = await S(); say('an area not saved is not lost', s.mode === 'area' && near(s.ha, 70, 0.5), s.mode);

        // no answer
        away = true; await set(75); await told(); await page.waitForTimeout(100); s = await S(); say('no answer about the ground: said, the area can be kept all the same', /Det gick inte att titta på marken/.test(s.text) && await page.locator('#save').isEnabled(), s.text);
        away = false; await page.click('#relook'); await page.waitForFunction(function () { return window.worldMapState.ground; }, null, { timeout: 15000 }); await page.waitForTimeout(100); say('and asked again', /Skog 60 %/.test((await S()).text));
        const wide = await page.evaluate(function () { return [document.documentElement.scrollWidth, innerWidth, [].filter.call(document.querySelectorAll('#panel button, .tools button, header button, #q'), function (b) { const r = b.getBoundingClientRect(); return r.width && (r.width < 44 || r.height < 44); }).map(function (b) { return b.id || b.className; })]; }); say('nothing is wider than the screen, and every button is large enough for a finger', wide[0] <= wide[1] && !wide[2].length, wide);
        await page.evaluate(function () { localStorage.setItem('golf_os_lang', 'en'); }); await page.reload(); await ready(); await told(); await page.waitForTimeout(100); s = await S(); say('in English too', /Room for 18 holes/.test(s.text) && !/wm_/.test(s.text), s.text);
        say('no errors on the page', !errors.length, errors); await ctx.close(); srv.close();
    }
    try { await Promise.all([run('phone'), run('computer')]); } catch (e) { check('the run', false, e.message.slice(0, 500)); }
    console.warn = warn; await browser.close(); console.log(bad ? bad + ' failed' : 'all passed'); process.exit(bad ? 1 : 0);
})();
