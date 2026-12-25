// The ready-made surroundings in the game: the new-course page sends one, the builder puts it in place, and on the backdrop map one tap
// replaces it all as one undo step. And the faults the surroundings had: mountains lost by an undo, rings piling up, trees inside the
// mountains, holes laid out under them, the blend not saved, the guide ticking the step off by itself, suggestions cut short by a tab.
//     CHROMIUM_PATH=... node tests/smoke/surround-presets-smoke.js
const C = require('../../tools/reference-hole/common.js');
const results = [], T = process.env.CI ? 180000 : 90000;   // ms to wait for a page, or for the mountains
function check(name, ok, detail) { results.push(!!ok); console.log((ok ? '  PASS  ' : '  FAIL  ') + name + (detail ? '  ' + detail : '')); }
const IN_POLY = 'window.__in = function (x, z, p) { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > z) !== (p[j][1] > z) && x < (p[j][0] - p[i][0]) * (z - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; return c; };' +
  'window.__ranges = function () { return placedTrees.filter(function (t) { return ASSET_REGISTRY[t.type] && ASSET_REGISTRY[t.type].backdropRange; }).length; };' +
  'window.__state = function () { return { r: __ranges(), cfg: JSON.stringify(surroundConfig), hole: JSON.stringify(courseHoles[0].surroundConfig), veg: JSON.stringify(SurroundVeg.config().sides), undo: undoHistoryInfo().undo }; };' +
  'window.__preset = function (id) { return new Promise(function (r) { Backdrop.applyPreset(id, r); }); };';

async function game(srv, query, vp, fn, before) {
  const B = await C.browserPage(vp || { width: 1280, height: 800 }), page = B.page;
  try {
    if (before) await before(page);
    await page.goto('http://127.0.0.1:' + srv.address().port + '/arcade.html?' + query, { waitUntil: 'load', timeout: T });
    await page.waitForFunction(function () { return window._levelLoadedAt && window.Backdrop && window.SurroundVeg; }, null, { timeout: T });
    await page.evaluate(IN_POLY);
    await fn(page);
  } catch (e) { check('ran without an exception (' + query.slice(0, 60) + ')', false, e.message.split('\n')[0]); }
  check('no page errors (' + query.replace('autorun=new_build&', '').slice(0, 50) + ')', B.errors.length === 0, B.errors.slice(0, 3).join(' | '));
  await B.browser.close();
}
const nRanges = function (page, n) { return page.waitForFunction(function (k) { return __ranges() === k; }, n, { timeout: T }).then(function () { return true; }, function () { return false; }); };

(async function () {
  const srv = await C.serve();
  const jobs = [
    // 1. the plate and the surrounding are picked apart: a flat plate with the alps
    () => game(srv, 'autorun=new_build&world=grass&template=flat&biome=GLOBAL&surround=alps', null, async function (page) {
      // an undo point taken before the mountains arrive must not lose them
      await page.evaluate(function () { window.saveUndoState(); });
      check('a new course gets the mountains of the surrounding picked for it', await nRanges(page, 4));
      const undone = await page.evaluate(function () { performUndo(); const u = __ranges(); performRedo(); return [u, __ranges()]; });
      check('undo and redo of something done meanwhile keep the mountains', undone.join() === '4,4', undone.join());
      await page.evaluate(function () { openBackdropMap(); });
      const a = await page.evaluate(async function () { const x = __state(); await __preset('forest'); const y = __state(); performUndo(); await new Promise(function (r) { setTimeout(r, 700); }); return [x, y, __state()]; });
      check('another surrounding takes the place of the first: ground, trees and mountains', a[1].r === 0 && /"set":"forest"/.test(a[1].cfg) && /fescueColor/.test(a[1].cfg) && a[1].hole === a[1].cfg, JSON.stringify(a[1]));
      check('as one undo step, which brings the mountains back too', a[1].undo === a[0].undo + 1 && a[2].r === 4 && a[2].cfg === a[0].cfg && a[2].veg === a[0].veg, JSON.stringify([a[0], a[2]]));
      const ring = await page.evaluate(async function () {
        const out = [];
        for (let k = 0; k < 2; k++) { Backdrop.state().shelfType = 'toon_range_highland'; Backdrop.ring(); for (let i = 0; i < 300 && Backdrop.state().ringJob; i++) await new Promise(function (r) { setTimeout(r, 200); }); out.push(__ranges()); }
        return out;
      });
      check('"Runt om hela" replaces the mountains instead of piling them up', ring.join() === '4,4', ring.join());
      const one = await page.evaluate(async function () { const b = __state(); await new Promise(function (r) { Backdrop.setSideRange('E', 'toon_range_fjord', r); }); const on = Backdrop.rangesOn('E').map(function (o) { return o.type; }); await new Promise(function (r) { Backdrop.setSideRange('E', null, r); }); return { on: on, left: Backdrop.rangesOn('E').length, all: __ranges(), undo: undoHistoryInfo().undo - b.undo, set: surroundConfig.set }; });
      check('a mountain is chosen per side, and can be none', one.on.join() === 'toon_range_fjord' && one.left === 0 && one.all === 3 && one.undo === 2 && one.set === 'custom', JSON.stringify(one));
      const trees = await page.evaluate(async function () {
        await __preset('alps');
        SurroundVeg.setDepth && SurroundVeg.setDepth(700);
        const v = SurroundVeg.spotsVersion();
        for (let i = 0; i < 300 && (SurroundVeg.spotsVersion() === v || !SurroundVeg.spots().length); i++) await new Promise(function (r) { setTimeout(r, 200); });
        await new Promise(function (r) { setTimeout(r, 2500); });
        const s = SurroundVeg.spots(), o = Backdrop.obstacles();
        return { trees: s.length, hills: o.length, inside: s.filter(function (t) { return o.some(function (p) { return __in(t[0], t[1], p); }); }).length };
      });
      check('no tree of the forest stands inside a mountain, however deep the forest', trees.trees > 500 && trees.hills === 4 && trees.inside === 0, JSON.stringify(trees));
      const veg = await page.evaluate(function () { const n = undoHistoryInfo().undo; SurroundVeg.setSide('N', 'NONE'); const set = SurroundVeg.config().sides.N; performUndo(); return { n: undoHistoryInfo().undo === n, set: set, back: SurroundVeg.config().sides.N }; });
      check('a change of the forest is an undo step', veg.n && veg.set === 'NONE' && veg.back === 'AUTO', JSON.stringify(veg));
      const blend = await page.evaluate(function () { const el = document.getElementById('set-surround-blend'); el.value = 5; el.dispatchEvent(new Event('input')); el.dispatchEvent(new Event('change')); const h = courseHoles[0].surroundConfig.blend; surroundMat.userData.blendPower.value = 1.5; restoreSurrounding(); return [h, surroundMat.userData.blendPower.value, document.getElementById('blend-val').textContent]; });
      check('the blend of the sides is saved with the course and comes back', blend.join() === '5,5,5.0', blend.join());
      const under = await page.evaluate(function () {
        // the alps moved in over the plate: the blueprint must not lay a hole there
        Backdrop.close();
        const o = placedTrees.filter(function (t) { return t.type === 'toon_range_alps'; })[0]; o.x = 0; o.z = -150;
        const HG = HoleGenerator, env = HG.siteEnv(null, { allowShaping: true }), plan = HG.planFor(3, 7); env.others = { points: [], polygons: [] };
        const poly = Backdrop.outline(o); let bad = 0, inside = 0;
        for (let x = -200; x <= 100; x += 25) for (let z = -260; z <= 260; z += 20) { if (!__in(x, z, poly)) continue; inside++; if (HG.evaluateSite(plan, { x: x, z: z }, 0, env).ok) bad++; }
        return { bad: bad, inside: inside };
      });
      check('no hole is accepted under a mountain that reaches in over the plate', under.inside > 20 && under.bad === 0, JSON.stringify(under));
    }),
    // 2. the desert, and what is left alone when nothing is picked
    () => game(srv, 'autorun=new_build&world=desert&template=flat_sand&biome=DESERT', { width: 390, height: 844 }, async function (page) {
      const s = await page.evaluate(function () { return { cfg: surroundConfig, veg: ['N', 'E', 'S', 'W'].map(SurroundVeg.vegOf).join(), guide: NextStepGuide.steps().filter(function (x) { return x.id === 'surround'; })[0].done }; });
      check('a desert course grows desert plants round it, not palms', s.veg === 'DESERT,DESERT,DESERT,DESERT', JSON.stringify(s));
      check('the guide does not tick the surroundings off before anything is done', s.guide === false && !s.cfg.set, JSON.stringify(s));
      await page.evaluate(function () { openBackdropMap(); });
      const cards = await page.evaluate(function () { return Array.from(document.querySelectorAll('#bd-overlay [data-preset]')).map(function (b) { return b.dataset.preset; }).join(); });
      check('the map offers the surroundings of the desert', cards === 'sea,desert,open', cards);
      await page.click('#bd-overlay [data-preset="desert"]');
      check('one tap: three mesas', await nRanges(page, 3));
      check('and the guide ticks the step off', await page.evaluate(function () { return NextStepGuide.steps().filter(function (x) { return x.id === 'surround'; })[0].done; }));
      const undoOk = await page.evaluate(function () { const b = document.querySelector('#bd-overlay [data-role="undo"]'); return !b.disabled; });
      await page.click('#bd-overlay [data-role="undo"]'); await page.waitForTimeout(700);
      check('undo is a button on the map', undoOk && await page.evaluate(function () { return __ranges(); }) === 0);
      // a side: ground, forest and mountains in one place
      await page.evaluate(function () { Backdrop.state().dom.edge.E.click(); });
      await page.click('#bd-overlay [data-kind="ground"][data-val="linksColor"]'); await page.click('#bd-overlay [data-kind="veg"][data-val="NONE"]');
      const side = await page.evaluate(function () { return [surroundConfig.E, SurroundVeg.config().sides.E, surroundConfig.set, document.querySelectorAll('#bd-overlay [data-kind="range"]').length]; });
      check('a tapped side has its ground, trees and mountains in one place', side.join() === 'linksColor,NONE,custom,3', side.join());
    }),
    // 3. the blueprint: suggestions over a tab switch, the open side, a turned phone
    () => game(srv, 'autorun=new_build&world=grass&template=flat&biome=GLOBAL&surround=links', { width: 390, height: 844 }, async function (page) {
      const fits = function () {
        return page.evaluate(function () {
          const o = document.querySelector('.cm-shell'), b = (o.querySelector('[data-role="build"]') || o.querySelector('.cm-foot')).getBoundingClientRect(), m = o.querySelector('canvas').getBoundingClientRect();
          return { build: b.top >= 0 && b.bottom <= innerHeight && b.height >= 44, map: m.top >= 0 && m.bottom <= innerHeight && m.left >= 0 && m.right <= innerWidth, C: Math.round(m.width), x: o.scrollWidth <= innerWidth };
        });
      };
      await page.evaluate(function () { openHoleBlueprint(); });
      const early = await page.evaluate(function () { const n = HoleBlueprint.state().sketches.length; CourseMap.openTab('surround'); return n; });
      await page.waitForTimeout(300);
      await page.evaluate(function () { CourseMap.openTab('holes'); });
      await page.waitForFunction(function () { const S = HoleBlueprint.state(); return S && !S.busy && !S.autoFill; }, null, { timeout: T });
      const pl = await page.evaluate(function () { const S = HoleBlueprint.state(); return { n: S.sketches.length, holes: S.holes.length, tee: S.sketches[0].origin, side: Backdrop.startSide(), marks: Array.from(document.querySelectorAll('#bp-overlay [data-edge]')).map(function (e) { return e.dataset.edge + e.textContent; }).join() }; });
      check('the suggestions go on after a look at the other tab', early === 1 && pl.n === pl.holes && pl.n > 1, JSON.stringify(pl));
      check('hole 1 starts on the side away from the sea and plays towards it', pl.side === 'S' && pl.tee.z > 60, JSON.stringify(pl));
      check('the edge of the hole map shows what lies on each side', /N🌊/.test(pl.marks) && /S🌾/.test(pl.marks), pl.marks);
      const sizes = [];
      for (const v of [[390, 844], [844, 390], [1440, 900], [320, 568]]) {
        await page.setViewportSize({ width: v[0], height: v[1] }); await page.waitForTimeout(400);
        const f = await fits(); f.v = v.join('x'); sizes.push(f);
      }
      check('the map and Bygg are on the screen at every size, also after the phone is turned', sizes.every(function (f) { return f.build && f.map && f.x; }) && sizes[1].C > 340 && sizes[2].C > 800, JSON.stringify(sizes));
    }),
    // 4. a plate from Admin: opened in the season it was painted in, with its own surroundings
    () => game(srv, 'autorun=new_build&world=grass&template=my_plate&biome=GLOBAL', null, async function (page) {
      const s = await page.evaluate(function () { return { biome: ACTIVE_BIOME, N: surroundConfig.N, E: surroundConfig.E, veg: SurroundVeg.config().sides.E, blend: surroundMat.userData.blendPower.value, hole: courseHoles[1].surroundConfig.N }; });
      check('a plate from Admin opens in its own season with its own surroundings', JSON.stringify(s) === JSON.stringify({ biome: 'WINTER', N: 'oceanColor', E: 'fescueColor', veg: 'NONE', blend: 3, hole: 'oceanColor' }), JSON.stringify(s));
    }, function (page) {
      return page.route('**/api/starter-plates/my_plate', function (r) {
        return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ id: 'my_plate', course_data: { theme_data: { biomeId: 'WINTER' }, trees: [], holes: [],
          surroundConfig: { N: 'oceanColor', E: 'fescueColor', S: 'fescueColor', W: 'fescueColor', blend: 3 }, surroundVeg: { sides: { N: 'NONE', E: 'NONE', S: 'NONE', W: 'NONE' } } } }) });
      });
    }),
    // 5. a side changed by hand while the library (and so the new course's own mountains) is still on its way
    () => game(srv, 'autorun=new_build&world=grass&template=flat&biome=GLOBAL&surround=alps', null, async function (page) {
      const early = await page.evaluate(async function () {
        const waiting = window._cloudAssetsState === 'loading' && __ranges() === 0;
        // (a model that takes more than a minute is given up with "try again" - on CI's slowest machine it did: so it is tried again)
        let got = false, tries = 0;
        while (!got && tries++ < 4) got = await new Promise(function (r) { Backdrop.setSideRange('E', 'toon_range_fjord', r); });
        await new Promise(function (r) { Backdrop.setSideRange('W', null, r); });
        const still = window._cloudAssetsState === 'loading';
        window.__letAssets = true;
        return { waiting: waiting, still: still, got: got, tries: tries };
      });
      const came = await nRanges(page, 3);
      await page.waitForTimeout(1500);
      const s = await page.evaluate(function () { return ['N', 'E', 'S', 'W'].map(function (k) { return Backdrop.rangesOn(k).map(function (o) { return o.type.replace('toon_range_', ''); }).join('+'); }).join(); });
      check('mountains chosen by hand before a new course has got its own are left alone, the other sides get theirs', early.waiting && early.still && early.got && came && s === 'alps,fjord,highland,', JSON.stringify([early, s]));
    }, function (page) {
      // hold the library until the test has made its changes
      return page.addInitScript(function () {
        const f = window.fetch;
        window.fetch = function (u) {
          const me = this, args = arguments;
          if (!/\/api\/assets/.test(String(u && u.url || u))) return f.apply(me, args);
          return new Promise(function (ok) { const t = setInterval(function () { if (window.__letAssets) { clearInterval(t); ok(new Response('[]', { headers: { 'Content-Type': 'application/json' } })); } }, 50); });
        };
      });
    }),
    // 6. the new-course page
    async function () {
      const B = await C.browserPage({ width: 1280, height: 900 }), page = B.page;
      try {
        await page.goto('http://127.0.0.1:' + srv.address().port + '/new_course.html', { waitUntil: 'load', timeout: T });
        await page.waitForTimeout(500);
        const now = function () { return page.evaluate(function () { return surroundNow() + '/' + activeVariant; }); };
        const s0 = await now();
        await page.evaluate(function () { selectVariant('highland'); });
        const s1 = await now();
        await page.click('.surround-card[data-surround="sea"]');
        await page.evaluate(function () { selectVariant('valley'); });
        const s2 = await now();
        await page.evaluate(function () { selectMood('mountain', document.querySelector('[data-mood="mountain"]')); selectVariant('lake'); });
        const s3 = await now();
        await page.evaluate(function () { selectWorld('desert', document.querySelector('[data-world="desert"]')); });
        const s4 = await now();
        check('the plate suggests; what was picked (or came with a mood) stays when the plate changes; another world starts over',
          [s0, s1, s2, s3, s4].join() === 'forest/flat,alps/highland,sea/valley,alps/lake,desert/flat_sand', [s0, s1, s2, s3, s4].join());
        await page.evaluate(function () { selectSurround('open'); });
        await Promise.all([page.waitForURL(/arcade\.html/, { waitUntil: 'commit' }), page.evaluate(function () { launchBuilder(); })]);
        check('and is sent to the builder', /surround=open/.test(page.url()) && !/mood=/.test(page.url()), page.url().replace(/^[^?]*/, ''));
      } catch (e) { check('the new-course page ran without an exception', false, e.message.split('\n')[0]); }
      await B.browser.close();
    },
    // a slow connection: a mountain that takes more than the minute the others wait for it comes when it is here
    () => game(srv, 'autorun=new_build&world=grass&template=flat&biome=GLOBAL&surround=alps', null, async function (page) {
      const late = await page.waitForFunction(function () { return __ranges() === 3 ? placedTrees.every(function (t) { return t.type !== 'toon_range_alps'; }) : __ranges() === 4 && 'early'; }, null, { timeout: T }).then(function (h) { return h.jsonValue(); }, function () { return 'none'; });
      await page.evaluate(function () { window.saveUndoState(); });
      page.__letAlps();
      const four = await nRanges(page, 4), undone = await page.evaluate(function () { performUndo(); return __ranges(); });
      check('a mountain that loads slowly comes after the others, and Undo does not lose it', late === true && four && undone === 4, JSON.stringify([late, four, undone]));
    }, async function (page) {
      // held until the others stand there without it (a fixed 80 s ran out before the game's own minute had, on a slow machine)
      const held = new Promise(function (ok) { page.__letAlps = ok; });
      await page.route(/toon-range-alps\.glb/, async function (r) { await held; await r.continue().catch(function () { /* the page is closed */ }); });
    })
  ];
  // a few pages at a time; one on a CI runner, where the software renderer needs the whole machine
  const next = async function () { while (jobs.length) await jobs.shift()(); };
  await Promise.all(Array.from({ length: process.env.CI ? 1 : 4 }, next));
  srv.close();
  const bad = results.filter(function (x) { return !x; }).length;
  console.log(bad ? '\n' + bad + ' FAILED of ' + results.length : '\nAll ' + results.length + ' checks passed.');
  process.exit(bad ? 1 : 0);
})();
