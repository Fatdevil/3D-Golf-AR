// Planning on the blueprint map (blueprint.js) without losing the plan: undo and redo of every change (buttons and Ctrl+Z), also of a whole
// new suggestion and while the map still searches; a tap beside the holes moves nothing; another length or bend keeps the rest of the hole;
// the steps survive a look at the tab Omgivning; the controls of the hole and of the course, apart, on a computer and on a phone.
// SHOTS=<dir> also saves screenshots.
//     CHROMIUM_PATH=... node tests/smoke/blueprint-plan-smoke.js
const C = require('../../tools/reference-hole/common.js');
const results = [], T = process.env.CI ? 180000 : 90000, SHOTS = process.env.SHOTS;
function check(name, ok, detail) { results.push(!!ok); console.log((ok ? '  PASS  ' : '  FAIL  ') + name + (detail ? '  ' + detail : '')); }
const HELP = `
  window.__S = function () { return HoleBlueprint.state(); };
  window.__plan = function () { const s = __S(); return JSON.stringify([s.mow, s.trees, s.sketches.map(function (k) { return [k.par, k.seed, k.shape, k.origin, k.heading]; })]); };
  window.__rest = async function () { for (let i = 0; i < 900; i++) { const s = __S(); if (s && !s.busy && !s.autoFill && !s.drag) return; await new Promise(function (r) { setTimeout(r, 50); }); } throw new Error('the map never came to rest'); };
  window.__by = function (list, key, val) { return list.filter(function (b) { return b.dataset[key] === val; })[0]; };
  // a spot on the map with no hole near it, in page px
  window.__empty = function () {
    const s = __S(), r = s.canvas.getBoundingClientRect(), pts = [];
    s.sketches.forEach(function (k) { const w = k.ev.world; [w.green, w.fairway || []].concat(w.teeBoxes, [w.centerline]).forEach(function (p) { p.forEach(function (q) { pts.push(q); }); }); });
    let best = null, far = -1;
    for (let x = -230; x <= 230; x += 20) for (let z = -230; z <= 230; z += 20) { const d = Math.min.apply(null, pts.map(function (q) { return Math.hypot(q.x - x, q.z - z); })); if (d > far) { far = d; best = { x: x, z: z }; } }
    return { x: r.left + s.zoom.px(best.x) * r.width / s.C, y: r.top + s.zoom.pz(best.z) * r.height / s.C, far: Math.round(far) };
  };
  window.__tee = function (i) { const s = __S(), r = s.canvas.getBoundingClientRect(), o = s.sketches[i].origin; return { x: r.left + s.zoom.px(o.x) * r.width / s.C, y: r.top + s.zoom.pz(o.z) * r.height / s.C }; };`;

async function game(srv, name, vp, fn) {
  const B = await C.browserPage(vp), page = B.page;
  try {
    await page.goto('http://127.0.0.1:' + srv.address().port + '/arcade.html?autorun=new_build&world=grass&template=flat&biome=GLOBAL&surround=open', { waitUntil: 'load', timeout: T });
    await page.waitForFunction(function () { return window._levelLoadedAt && window.HoleBlueprint; }, null, { timeout: T });
    await page.evaluate(HELP);
    await page.evaluate(function () { openHoleBlueprint(); return __rest(); });
    await fn(page);
  } catch (e) { check(name + ': ran without an exception', false, e.message.split('\n')[0]); }
  check(name + ': no page errors', B.errors.length === 0, B.errors.slice(0, 3).join(' | '));
  await B.browser.close();
}
const shot = function (page, n) { return SHOTS ? page.screenshot({ path: SHOTS + '/' + n + '.png' }) : null; };

(async function () {
  const srv = await C.serve();
  const jobs = [
    () => game(srv, 'computer', { width: 1440, height: 900 }, async function (page) {
      await shot(page, 'pc');
      const start = await page.evaluate(function () { const s = __S(); return { n: s.sketches.length, undo: !s.dom.undo.disabled, redo: !s.dom.redo.disabled }; });
      check('the first suggestion is where the steps begin: nothing to undo', start.n === 3 && !start.undo && !start.redo, JSON.stringify(start));
      const looks = await page.evaluate(function () {
        const d = document.getElementById('bp-overlay'), seen = function (e) { return !!(e && e.offsetParent); }, part = function (k) { return d.querySelector('[data-part="' + k + '"]'); };
        return { both: seen(part('hole')) && seen(part('course')), heads: Array.from(d.querySelectorAll('.bp-head')).filter(seen).map(function (e) { return e.textContent; }), tabs: seen(d.querySelector('.bp-tabs')),
          hole: ['data-par', 'data-pond', 'data-shape-key'].every(function (a) { return part('hole').querySelector('[' + a + ']') && !part('course').querySelector('[' + a + ']'); }),
          course: ['data-mow', 'data-trees'].every(function (a) { return part('course').querySelector('[' + a + ']') && !part('hole').querySelector('[' + a + ']'); }) && !!part('course').querySelector('[data-role="new-course"]') };
      });
      check('beside the map both groups are shown with their headings: what belongs to the hole and what belongs to the course', looks.both && looks.heads.length === 2 && /1/.test(looks.heads[0]) && !looks.tabs && looks.hole && looks.course, JSON.stringify(looks));

      // a tap beside the holes
      const spot = await page.evaluate(function () { window.__p0 = __plan(); return __empty(); });
      await page.mouse.click(spot.x, spot.y);
      await page.mouse.move(spot.x, spot.y); await page.mouse.down(); await page.mouse.move(spot.x + 30, spot.y + 20, { steps: 3 }); await page.mouse.up();
      const tap = await page.evaluate(async function () { await __rest(); return { same: __plan() === __p0, undo: !__S().dom.undo.disabled }; });
      check('a tap or a drag beside the holes moves nothing', spot.far > 25 && tap.same && !tap.undo, JSON.stringify([spot, tap]));

      // a dragged hole is one step, however long the drag
      const t = await page.evaluate(function () { return __tee(0); });
      await page.mouse.move(t.x, t.y); await page.mouse.down(); await page.mouse.move(t.x + 14, t.y - 10, { steps: 6 }); await page.mouse.up();
      const drag = await page.evaluate(async function () { await __rest(); const moved = __plan() !== __p0, n = __S().undo.length; __S().dom.undo.click(); return { moved: moved, steps: n, back: __plan() === __p0, ok: __S().sketches.every(function (k) { return k.ev && k.ev.ok; }) }; });
      check('dragging a hole still moves it, and is one step to undo', drag.moved && drag.steps === 1 && drag.back && drag.ok, JSON.stringify(drag));

      // every button that changes the plan, undone one by one with Ctrl+Z and done again with Ctrl+Y
      const all = await page.evaluate(async function () {
        const s = __S(), d = s.dom, press = function (code, shift) { window.dispatchEvent(new KeyboardEvent('keydown', { code: code, key: code.slice(3).toLowerCase(), ctrlKey: true, shiftKey: !!shift, bubbles: true, cancelable: true })); };
        const does = {
          par: function () { __by(d.parBtns, 'par', s.sketches[s.sel].par === 5 ? '3' : '5').click(); }, form: function () { document.querySelector('[data-part="hole"] button[title*="lump"], [data-part="hole"] button[title*="random shape"]').click(); },
          length: function () { __by(d.shapeBtns, 'shapeVal', 'short').click(); }, pond: function () { __by(d.pondBtns, 'pond', 'GREEN').click(); }, trees: function () { __by(d.treeBtns, 'trees', 'DENSE').click(); },
          mowing: function () { __by(d.mowBtns, 'mow', 'DIAMOND').click(); }, order: function () { d.later.click(); }, remove: function () { d.remove.click(); }, add: function () { d.add.click(); }, 'new course': function () { d.restart.click(); }
        };
        const courseUndo = undoHistoryInfo().undo, plans = [__plan()], names = Object.keys(does), out = { silent: [], wrongBack: [], wrongAgain: [] };
        for (const k of names) { does[k](); await __rest(); const p = __plan(); if (p === plans[plans.length - 1]) out.silent.push(k); plans.push(p); }
        out.steps = s.undo.length;
        for (let i = names.length - 1; i >= 0; i--) { press('KeyZ'); if (__plan() !== plans[i]) out.wrongBack.push(names[i]); }
        out.end = d.undo.disabled;
        for (let i = 0; i < names.length; i++) { press(i % 2 ? 'KeyZ' : 'KeyY', i % 2); if (__plan() !== plans[i + 1]) out.wrongAgain.push(names[i]); }
        out.redoEnd = d.redo.disabled; out.names = names.length; out.course = undoHistoryInfo().undo === courseUndo;
        return out;
      });
      check('par, form, length, pond, trees, mowing, order, remove, add and a whole new course: one step each, back and forward, and the course itself is not touched',
        !all.silent.length && all.steps === all.names && !all.wrongBack.length && all.end && !all.wrongAgain.length && all.redoEnd && all.course, JSON.stringify(all));

      // regret while the new course is still being suggested
      const early = await page.evaluate(async function () {
        const s = __S(), p = __plan(); s.dom.restart.click(); await new Promise(function (r) { setTimeout(r, 60); });
        const searching = s.busy || s.autoFill, can = !s.dom.undo.disabled; s.dom.undo.click();
        const back = __plan() === p; await new Promise(function (r) { setTimeout(r, 1500); });
        return { searching: searching, can: can, back: back, stays: __plan() === p, busy: s.busy, build: !s.dom.build.disabled };
      });
      check('undo while the map is still searching stops the search and brings the plan back', early.searching && early.can && early.back && early.stays && !early.busy && early.build, JSON.stringify(early));

      // length and bend keep the rest of the hole
      const keep = await page.evaluate(async function () {
        const s = __S(); s.sel = s.sketches.findIndex(function (k) { return k.par === 4; }); if (s.sel < 0) { s.sel = 0; __by(s.dom.parBtns, 'par', '4').click(); await __rest(); }
        const k = function () { return s.sketches[s.sel]; }, green = function () { const p = k().plan; return p.green.map(function (q) { return Math.hypot(q.f - p.greenCenter.f, q.l - p.greenCenter.l) / p.greenReach; }); };
        const a = { seed: k().seed, len: k().plan.length, bend: k().plan.dogleg, green: green(), form: JSON.stringify(k().plan.fairway) }, to = a.len > 345 ? 'short' : 'long';
        __by(s.dom.shapeBtns, 'shapeVal', to).click(); await __rest();
        const g = green(), out = { from: Math.round(a.len), to: Math.round(k().plan.length), seed: k().seed === a.seed, bend: k().plan.dogleg === a.bend, green: g.every(function (v, i) { return Math.abs(v - a.green[i]) < 0.03; }) };
        __by(s.dom.shapeBtns, 'shapeVal', to).click(); await __rest();
        out.back = JSON.stringify(k().plan.fairway) === a.form;
        // what is built is drawn again from the seed and the shape: it must be the hole on the map
        out.built = JSON.stringify(HoleGenerator.planFor(k().par, k().seed, k().shape)) === JSON.stringify(k().plan) && s.sketches.every(function (q) { return JSON.stringify(HoleGenerator.planFor(q.par, q.seed, q.shape).green) === JSON.stringify(q.plan.green); });
        return out;
      });
      check('another length keeps the hole\'s green and bend, and the same button again brings the first form back', keep.from !== keep.to && keep.seed && keep.bend && keep.green && keep.back && keep.built, JSON.stringify(keep));

      // to Omgivning and back
      const tabs = await page.evaluate(async function () {
        const s = __S(), n = s.undo.length, p = __plan(); CourseMap.openTab('surround'); await new Promise(function (r) { setTimeout(r, 300); }); CourseMap.openTab('holes'); await __rest();
        const s2 = __S(), same = __plan() === p, m = s2.undo.length; s2.dom.undo.click(); return { n: n, m: m, same: same, moved: __plan() !== p };
      });
      const away = await page.evaluate(async function () {
        const p = __plan(), wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); }, out = [];
        for (const early of [false, true]) {
          __S().dom.restart.click(); await wait(60);
          const searching = __S().busy || __S().autoFill;
          CourseMap.openTab('surround'); await wait(200); CourseMap.openTab('holes');
          if (early) await wait(20); else await __rest();
          const can = !__S().dom.undo.disabled, still = __S().busy || __S().autoFill; __S().dom.undo.click(); await __rest();
          out.push({ searching: searching, still: still, can: can, back: __plan() === p });
        }
        return out;
      });
      check('a look at Omgivning while a new course is being suggested: the plan before it can still be brought back', away.every(function (a) { return a.searching && a.can && a.back; }) && !away[0].still, JSON.stringify(away));
      check('the steps are still there after a look at Omgivning', tabs.n > 0 && tabs.m === tabs.n && tabs.same && tabs.moved, JSON.stringify(tabs));
    }),
    () => game(srv, 'phone', { width: 390, height: 844 }, async function (page) {
      await shot(page, 'phone_hole');
      const view = await page.evaluate(function () {
        const d = document.getElementById('bp-overlay'), panel = d.querySelector('.cm-panel').getBoundingClientRect(), shown = function (e) { return !!(e && e.offsetParent); };
        const inPanel = function (e) { const r = e.getBoundingClientRect(); return r.height > 0 && r.top >= panel.top - 1 && r.bottom <= panel.bottom + 1; };
        window.__shown = shown; window.__inPanel = inPanel;
        const foot = Array.from(d.querySelectorAll('.cm-foot button')).map(function (b) { return b.getBoundingClientRect(); });
        return { tabs: Array.from(d.querySelectorAll('.bp-tabs button')).map(function (b) { return inPanel(b) && b.scrollWidth <= b.clientWidth + 1; }), hole: shown(d.querySelector('[data-part="hole"]')), course: shown(d.querySelector('[data-part="course"]')), more: inPanel(__S().dom.more),
          foot: foot.length === 3 && foot.every(function (r) { return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && r.height >= 44; }), wide: Array.from(d.querySelectorAll('button')).filter(shown).every(function (b) { const r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 1; }) };
      });
      check('on a phone the two groups are tabs, and the hole\'s controls, undo, redo and Bygg fit on the screen', view.tabs.join() === 'true,true' && view.hole && !view.course && view.more && view.foot && view.wide, JSON.stringify(view));
      await page.click('#bp-overlay [data-role="more"]');
      const more = await page.evaluate(function () { const d = __S().dom; return { shape: d.shapeBtns.filter(__shown).every(__inPanel), pond: d.pondBtns.every(__inPanel), ground: __inPanel(d.shapeHere) }; });
      await shot(page, 'phone_more');
      check('"Fler val" brings its choices into view', more.shape && more.pond && more.ground, JSON.stringify(more));
      await page.click('#bp-overlay [data-show-part="course"]');
      const course = await page.evaluate(function () { const d = __S().dom; return { shown: [d.restart, d.add].concat(d.treeBtns, d.mowBtns).every(__inPanel), hole: __shown(d.more), sel: d.partBtns.map(function (b) { return b.getAttribute('aria-selected'); }).join() }; });
      await shot(page, 'phone_course');
      check('the tab "Hela banan" shows the new course, the trees and the mowing without scrolling', course.shown && !course.hole && course.sel === 'false,true', JSON.stringify(course));
    })
  ];
  if (process.env.CI) for (const j of jobs) await j(); else await Promise.all(jobs.map(function (j) { return j(); }));
  srv.close();
  const bad = results.filter(function (r) { return !r; }).length;
  console.log(bad ? '\n' + bad + ' FAILED of ' + results.length : '\nAll ' + results.length + ' checks passed.');
  process.exit(bad ? 1 : 0);
})();
