// The surrounding on the blueprint map (blueprint.js, backdrop.js): a map opened before a new course's mountains have loaded counts them; another
// ready-made surrounding from the map and from the 3D view; the holes stay, undo and redo take the surrounding with them; the offer to turn
// hole 1 towards the view. On a computer and on a phone. SHOTS=<dir> also saves screenshots.
//     CHROMIUM_PATH=... node tests/smoke/blueprint-surround-smoke.js
const C = require('../../tools/reference-hole/common.js');
const results = [], T = process.env.CI ? 180000 : 90000, SHOTS = process.env.SHOTS;
function check(name, ok, detail) { results.push(!!ok); console.log((ok ? '  PASS  ' : '  FAIL  ') + name + (detail ? '  ' + detail : '')); }
const HELP = `
  window.__S = function () { return HoleBlueprint.state(); };
  window.__q = function (sel) { return document.querySelector('#bp-overlay ' + sel); };
  window.__plan = function () { const s = __S(); return JSON.stringify([s.mow, s.trees, s.sketches.map(function (k) { return [k.par, k.seed, k.shape, k.origin, k.heading]; })]); };
  window.__view = function () { return { set: surroundConfig.set, ranges: ['N', 'E', 'S', 'W'].map(function (k) { return Backdrop.rangesOn(k).length; }).join(''), at: Backdrop.rangesOn(null).map(function (o) { return o.type + Math.round(o.x) + ',' + Math.round(o.z); }).sort().join(' '), veg: JSON.stringify(SurroundVeg.config().sides) }; };
  window.__tap = function (sel) { const b = document.querySelector(sel), r = b.getBoundingClientRect(), hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2), free = !!hit && b.contains(hit); if (free) b.click(); return free; };   // false: something lies over it
  window.__signs = function () { return __S().signs.map(function (x) { return x.side + x.el.textContent; }).join(' '); };
  window.__dir = function () { const w = __S().sketches[0].ev.world, x = w.greenCenter.x - w.tee.x, z = w.greenCenter.z - w.tee.z, L = Math.hypot(x, z); return { x: +(x / L).toFixed(2), z: +(z / L).toFixed(2) }; };
  window.__rest = async function () { for (let i = 0; i < 1200; i++) { const s = __S(); if (s && !s.busy && !s.autoFill && !s.drag && !s.viewLoading) return; await new Promise(function (r) { setTimeout(r, 100); }); } throw new Error('the map never came to rest'); };`;
async function game(srv, name, vp, surround, fn) {
  const B = await C.browserPage(vp), page = B.page;
  page.setDefaultTimeout(T);
  try {
    await page.goto('http://127.0.0.1:' + srv.address().port + '/arcade.html?autorun=new_build&world=grass&template=flat&biome=GLOBAL&surround=' + surround, { waitUntil: 'load', timeout: T });
    await page.waitForFunction(function () { return window._levelLoadedAt && window.HoleBlueprint; }, null, { timeout: T });
    await page.evaluate(HELP);
    await fn(page);
  } catch (e) { check(name + ': ran without an exception', false, e.message.split('\n')[0]); }
  check(name + ': no page errors', B.errors.length === 0, B.errors.slice(0, 3).join(' | '));
  await B.browser.close();
}
const shot = function (page, n) { return SHOTS ? page.screenshot({ path: SHOTS + '/' + n + '.png' }) : null; };

(async function () {
  const srv = await C.serve();
  const jobs = [
    () => game(srv, 'early', { width: 1100, height: 700 }, 'alps', async function (page) {
      const a = await page.evaluate(function () { const n = __view().ranges; openHoleBlueprint(); return { there: n, signs: __signs(), start: Backdrop.startSide() }; });
      check('opened before the mountains stand there, the map already shows them and starts hole 1 opposite the best view', a.there === '0000' && a.signs === 'N🏔️ E🏔️ S🏔️ W🏔️' && a.start === 'S', JSON.stringify(a));
      await page.evaluate(function () { return __rest(); });
      const d = await page.evaluate(function () { return __dir(); });
      check('hole 1 plays north, towards them', d.z < -0.3, JSON.stringify(d));
      // another one tapped and given up while the course's own mountains were on their way: they still come
      const g = await page.evaluate(function () { const s = __S(); __q('[data-role="surround"]').click(); __q('[data-preset="fjord"]').click(); const on = s.viewLoading; s.dom.undo.click(); return { on: on, off: s.viewLoading, there: __view().ranges, signs: __signs() }; });
      check('a surrounding given up leaves the mountains on their way', (g.on === 'fjord' && g.off === null && g.signs === 'N🏔️ E🏔️ S🏔️ W🏔️'), JSON.stringify(g));
      await page.evaluate(function () { __q('[data-trees="NONE"]').click(); });
      await page.waitForFunction(function () { return __view().ranges === '1111'; }, null, { timeout: T });
      const b = await page.evaluate(function () { const s = __S(), n = s.undo.length; __S().dom.undo.click(); const v = __view(); return { steps: n, trees: s.trees, left: s.undo.length, ranges: v.ranges, signs: __signs(), offer: s.dom.turnCard.style.display }; });
      check('when they come it is no step of its own, and undoing the step before leaves them standing', b.steps === 1 && b.trees === 'SPARSE' && b.left === 0 && b.ranges === '1111' && b.signs === 'N🏔️ E🏔️ S🏔️ W🏔️' && b.offer === 'none', JSON.stringify(b));
    }),
    () => game(srv, 'pick', { width: 1100, height: 700 }, 'forest', async function (page) {
      await page.evaluate(function () { openHoleBlueprint(); return __rest(); });
      const p0 = await page.evaluate(function () { window.__p0 = __plan(); window.__v0 = __view(); window.__u0 = undoStack.length; return { label: __q('[data-role="surround"]').textContent, v: __v0 }; });
      await page.click('#bp-overlay [data-role="surround"]');
      const cards = await page.evaluate(function () { return Array.from(document.querySelectorAll('#bp-overlay [data-preset]')).map(function (b) { return b.dataset.preset + (b.getAttribute('aria-pressed') === 'true' ? '*' : ''); }).join(); });
      check('the button says which surrounding there is and opens the ready-made ones', /Skog|Forest/.test(p0.label) && /forest\*/.test(cards) && /alps/.test(cards) && /open/.test(cards) && !/moon/.test(cards), p0.label + ' ' + cards);
      await page.click('#bp-overlay [data-preset="alps"]');
      const wait = await page.evaluate(function () { return { label: __q('[data-role="surround"]').textContent, off: __q('[data-preset="sea"]').disabled }; });
      await page.evaluate(function () { return __rest(); });
      const p1 = await page.evaluate(function () { window.__v1 = __view(); return { v: __v1, same: __plan() === __p0, label: __q('[data-role="surround"]').textContent, signs: __signs(), undo: !__S().dom.undo.disabled, steps: undoStack.length - __u0 }; });
      check('a tapped one is put in place, the holes stay where they are', /⏳/.test(wait.label) && wait.off && p1.v.set === 'alps' && p1.v.ranges === '1111' && p1.same && /Alper|Alps/.test(p1.label) && p1.signs === 'N🏔️ E🏔️ S🏔️ W🏔️' && p1.undo && p1.steps === 1, JSON.stringify([wait, p1]));
      await shot(page, 'pick_map');
      const p2 = await page.evaluate(function () {
        __S().dom.undo.click(); const u = __view(), us = __signs(), up = __plan() === __p0; __S().dom.redo.click(); const r = __view();
        return { undo: JSON.stringify(u) === JSON.stringify(__v0), signs: us, plan: up, redo: JSON.stringify(r) === JSON.stringify(__v1), rsigns: __signs() };
      });
      check('undo takes the surrounding back and redo brings the same mountains', p2.undo && p2.signs === 'N🌲 E🌲 S🌲 W🌲' && p2.plan && p2.redo && p2.rsigns === 'N🏔️ E🏔️ S🏔️ W🏔️', JSON.stringify(p2));

      // undo while the mountains load: never mind the surrounding, and only that
      const p3 = await page.evaluate(async function () {
        const s = __S(), v = __view(); __q('[data-trees="NONE"]').click();
        const n = s.undo.length, wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
        __q('[data-preset="fjord"]').click();
        const on = s.viewLoading, can = !s.dom.undo.disabled;
        s.dom.undo.click();
        const off = s.viewLoading, left = s.undo.length, trees = s.trees;
        await wait(5000);
        const same = JSON.stringify(__view()) === JSON.stringify(v), kept = s.undo.length;
        s.dom.undo.click(); const redo = !s.dom.redo.disabled; s.dom.redo.click();
        return { on: on, can: can, off: off, steps: [n, left, kept], trees: [trees, s.trees], same: same, redo: redo };
      });
      check('undo while a surrounding loads gives it up and nothing else', p3.on === 'fjord' && p3.can && p3.off === null && p3.steps[0] === p3.steps[1] && p3.steps[1] === p3.steps[2] && p3.trees.join() === 'NONE,NONE' && p3.same && p3.redo, JSON.stringify(p3));

      // the offer: hole 1 alone on the plate, playing south; the sea and heath of Links lie to the north
      await page.evaluate(function () {
        const s = __S(), k = s.sketches[0], g = k.plan.greenCenter;
        s.sketches.length = 1; s.sel = 0;
        k.origin = { x: 0, z: -190 }; k.heading = Math.PI / 2 - Math.atan2(g.l, g.f);
        HoleBlueprint.surroundChanged('start', '');
        __q('[data-preset="links"]').click();
        return __rest();
      });
      const o = await page.evaluate(function () { window.__p3 = __plan(); return { dir: __dir(), ok: __S().sketches[0].ev.ok, shown: __S().dom.turnCard.style.display, text: __S().dom.turnGo.textContent }; });
      check('hole 1 that plays away from the view stays, with an offer to turn it', o.dir.z > 0.9 && o.ok && o.shown === 'flex' && /1/.test(o.text), JSON.stringify(o));
      await shot(page, 'pick_turn');
      await page.click('#bp-overlay [data-role="turn"]');
      const t = await page.evaluate(async function () { await __rest(); const d = __dir(), ok = __S().sketches[0].ev.ok, shown = __S().dom.turnCard.style.display; __S().dom.undo.click(); return { dir: d, ok: ok, shown: shown, back: __plan() === __p3, view: surroundConfig.set }; });
      check('turned, it plays towards the view; undo turns it back and leaves the surrounding', t.dir.z < -0.6 && t.ok && t.shown === 'none' && t.back && t.view === 'links', JSON.stringify(t));

      // from the 3D view
      await page.evaluate(function () { __S().dom.look.click(); window.__p4 = __plan(); });
      // tapped from inside the page: a software-rendered 3D view draws a frame in seconds, and Playwright's own click waits for several
      const tapped = await page.evaluate(function () { return [__tap('#hole-preview [data-role="surround"]'), __tap('#hole-preview [data-preset="alps"]')]; });
      check('the 3D view\'s button and its cards can be reached', tapped.every(Boolean), JSON.stringify(tapped));
      await page.waitForFunction(function () { return !__S().viewLoading && Backdrop.rangesOn(null).length === 4; }, null, { timeout: T });
      if (SHOTS) await page.waitForTimeout(5000);
      const v = await page.evaluate(function () {
        const P = HolePreview.state(), w = __S().sketches[0].ev.world, k = 1024 / TERRAIN_SIZE, c = _terrainShells._cls, g = w.greenCenter;
        return { open: HolePreview.isOpen(), label: P.dom.surr.textContent, on: P.dom.cards.querySelector('[aria-pressed="true"]').dataset.preset, tufts: c ? c[Math.floor(g.z * k + 512) * 1024 + Math.floor(g.x * k + 512)] : 0, plan: __plan() === __p4 };
      });
      check('in the 3D view the same cards change it while one looks', v.open && /Alper|Alps/.test(v.label) && v.on === 'alps' && v.tufts === 0 && v.plan, JSON.stringify(v));
      await shot(page, 'pick_look');
      await page.keyboard.press('Escape');
      const e1 = await page.evaluate(function () { return HolePreview.isOpen() && HolePreview.state().dom.cards.style.display; });
      await page.keyboard.press('Escape');
      const e2 = await page.evaluate(function () { return { open: HolePreview.isOpen(), label: __q('[data-role="surround"]').textContent }; });
      check('Esc closes the cards first, then the view', e1 === 'none' && !e2.open && /Alper|Alps/.test(e2.label), JSON.stringify([e1, e2]));

      // the builder's own undo works on it too, with the map closed; the map opened again has its steps and the surrounding as it is
      const c = await page.evaluate(function () { const n = __S().undo.length; HoleBlueprint.close(false, true, true); performUndo(); const v = __view().set; openHoleBlueprint(); return { before: n, set: v, steps: __S().undo.length, plan: __plan() === __p4, label: __q('[data-role="surround"]').textContent }; });
      check('the builder\'s undo takes it back as well, and the map keeps its steps', c.set === 'links' && c.plan && c.steps === c.before && /Links/.test(c.label), JSON.stringify(c));
    }),
    () => game(srv, 'phone', { width: 360, height: 640 }, 'forest', async function (page) {
      await page.evaluate(function () { openHoleBlueprint(); return __rest(); });
      await page.evaluate(function () { __q('[data-show-part="course"]').click(); __q('[data-role="surround"]').click(); });
      const fits = function (sel) { return Array.from(document.querySelectorAll(sel)).map(function (b) { const r = b.getBoundingClientRect(); return r.width > 40 && r.height >= 44 && r.left >= 0 && r.right <= innerWidth && b.scrollWidth <= b.clientWidth + 1; }); };
      const m = await page.evaluate(fits, '#bp-overlay [data-role="surround"], #bp-overlay [data-preset]');
      await shot(page, 'phone_map');
      await page.evaluate(function () { __S().dom.look.click(); HolePreview.state().dom.surr.click(); });
      await page.waitForTimeout(SHOTS ? 5000 : 300);
      const l = await page.evaluate(fits, '#hole-preview [data-preset], #hole-preview [data-role="surround"]');
      const top = await page.evaluate(function () { return HolePreview.state().dom.cards.getBoundingClientRect().top; });
      await shot(page, 'phone_look');
      check('on a phone the cards fit, on the map and in the 3D view', m.length >= 7 && m.every(Boolean) && l.length >= 7 && l.every(Boolean) && top > 60, JSON.stringify([m, l, top]));
    })
  ];
  if (process.env.CI) for (const j of jobs) await j(); else await Promise.all(jobs.map(function (j) { return j(); }));
  srv.close();
  const bad = results.filter(function (r) { return !r; }).length;
  console.log(bad ? bad + ' FAILED of ' + results.length : 'All ' + results.length + ' checks passed.');
  process.exit(bad ? 1 : 0);
})();
