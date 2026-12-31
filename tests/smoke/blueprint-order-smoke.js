// The plan on the blueprint map (blueprint.js) stays in order and is never lost: a hole planned last goes in at its own number, near the hole
// after it; a kept plan is checked in full; what a try ran into does not stay on the screen; a tap changes nothing; only the left mouse button
// moves holes (part "plan"). The map stays closed while the holes are built, a hole the builders stop at half-way is taken back and stays in the
// plan, "Byt ut" -> undo -> close -> open -> build, the player's pond and the hole types after a reload (part "build").
// PART=plan|build runs one part.
//     CHROMIUM_PATH=... node tests/smoke/blueprint-order-smoke.js
const C = require('../../tools/reference-hole/common.js');
const results = [], T = process.env.CI ? 180000 : 90000;
function check(name, ok, detail) { results.push(!!ok); console.log((ok ? '  PASS  ' : '  FAIL  ') + name + '  ' + (detail === undefined ? '' : JSON.stringify(detail))); }
const HELP = `
  window.__S = function () { return HoleBlueprint.state(); };
  window.__wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  window.__until = async function (f, what) { for (let i = 0; i < 3000; i++) { if (f()) return; await __wait(50); } throw new Error('never: ' + what); };
  window.__rest = function () { return __until(function () { const s = __S(); return s && !s.busy && !s.autoFill && !s.drag; }, 'the map at rest'); };
  window.__nos = function () { const s = __S(); return s.sketches.map(function (k, i) { return s.holes[i] + 1; }).join(); };
  window.__seeds = function () { const s = __S(), o = {}; s.sketches.forEach(function (k, i) { o[s.holes[i] + 1] = k.seed; }); return o; };
  window.__walk = function () { const s = __S(), a = s.sketches[s.holes.indexOf(0)], b = s.sketches[s.holes.indexOf(1)], g = a.ev.world.greenCenter; return Math.round(Math.hypot(g.x - b.origin.x, g.z - b.origin.z)); };
  // the shortest walk from hole 1's green to hole 2's tee there is room for with this very shape (the plan and its steps are put back)
  window.__shortest = function (upTo) {
    const s = __S(), k = s.sketches[0], t = s.sketches[1].origin, st = { base: s.base, undo: s.undo.slice(), redo: s.redo.slice() }, gc = k.plan.greenCenter, o = k.origin, h = k.heading;
    let found = null;
    for (let r = 50; r < upTo && found === null; r += 15) for (let a = 0; a < 24 && found === null; a++) for (let b = 0; b < 24; b++) {
      const H = b * Math.PI / 12, c = Math.cos(H), n = Math.sin(H), A = a * Math.PI / 12;
      k.origin = { x: t.x + Math.cos(A) * r - (gc.f * c - gc.l * n), z: t.z + Math.sin(A) * r - (gc.f * n + gc.l * c) }; k.heading = H;
      HoleBlueprint.evaluate(0); if (k.ev.ok && !(k.ev.shaped || []).length) { found = r; break; }
    }
    k.origin = o; k.heading = h; HoleBlueprint.evaluate(0); Object.assign(s, st);   // (evaluate draws the map, which takes every try here for a step)
    return found === null ? upTo : found;
  };
  window.__oks = function () { return __S().sketches.map(function (k) { return !!(k.ev && k.ev.ok); }); };
  window.__pt = function (i) { const s = __S(), r = s.canvas.getBoundingClientRect(), o = s.sketches[i].origin; return { x: r.left + s.zoom.px(o.x) * r.width / s.C, y: r.top + s.zoom.pz(o.z) * r.height / s.C }; };
  window.__by = function (list, key, val) { return list.filter(function (b) { return b.dataset[key] === val; })[0]; };
  window.__empty = function () { return courseHoles.slice(0, 3).map(function (h) { return HoleGenerator.holeIsEmpty(h); }); };
  window.__heights = function () { const p = window._arcadePlaneGeo.attributes.position.array, o = []; for (let i = 2; i < p.length; i += 3) o.push(p[i]); return o; };`;

async function part(srv, name, fn) {
  if (process.env.PART && process.env.PART !== name) return;
  const B = await C.browserPage({ width: 1280, height: 800 }), page = B.page, base = 'http://127.0.0.1:' + srv.address().port + '/arcade.html?';
  const load = async function (q) {
    await page.goto(base + q, { waitUntil: 'load', timeout: T });
    await page.waitForFunction(function () { return window._levelLoadedAt && window.HoleBlueprint; }, null, { timeout: T });
    await page.evaluate(HELP);
  };
  page.on('dialog', function (d) { d.accept(); });
  try {
    await load('autorun=new_build&world=grass&template=flat&biome=GLOBAL&surround=open');
    await page.evaluate(function () { openHoleBlueprint(); return __rest(); });
    await fn(page, load);
  } catch (e) { check(name + ': ran without an exception', false, e.message.split('\n')[0]); }
  check(name + ': no page errors', B.errors.length === 0, B.errors.slice(0, 3));
  await B.browser.close();
}

async function plan(page) {
  // a tap, a real drag, the right button
  const t = await page.evaluate(function () { __S().sketches[1].failed = 'why'; window.__p = JSON.stringify(__S().sketches[1].origin); return __pt(1); });
  await page.mouse.move(t.x, t.y); await page.mouse.down(); await page.mouse.move(t.x + 2, t.y + 1); await page.mouse.up();
  const tap = await page.evaluate(async function () { await __rest(); const s = __S(); return { sel: s.sel, touched: !!s.touched, failed: s.sketches[1].failed, same: JSON.stringify(s.sketches[1].origin) === __p, undo: s.undo.length }; });
  check('a tap selects a hole and changes nothing: why it was not built stays too', tap.sel === 1 && !tap.touched && tap.failed === 'why' && tap.same && tap.undo === 0, tap);
  await page.mouse.move(t.x, t.y); await page.mouse.down({ button: 'right' }); await page.mouse.move(t.x + 15, t.y + 15, { steps: 3 }); await page.mouse.up({ button: 'right' });
  const right = await page.evaluate(async function () { await __rest(); return { same: JSON.stringify(__S().sketches[1].origin) === __p, touched: !!__S().touched }; });
  check('the right mouse button moves no hole', right.same && !right.touched, right);
  const mow = await page.evaluate(function () { __by(__S().dom.mowBtns, 'mow', 'DIAMOND').click(); return !!__S().touched; });
  check('another mowing pattern counts as a change of the plan', mow);
  await page.mouse.move(t.x, t.y); await page.mouse.down(); await page.mouse.move(t.x + 12, t.y - 9, { steps: 4 }); await page.mouse.up();
  const drag = await page.evaluate(async function () { await __rest(); return { moved: JSON.stringify(__S().sketches[1].origin) !== __p, failed: __S().sketches[1].failed }; });
  check('a drag with the left button moves it, and the old failure is forgotten', drag.moved && !drag.failed, drag);

  const note = await page.evaluate(async function () {
    const s = __S(), find = HoleGenerator.nearestValidSite, k = s.sketches[s.sel], o = k.origin, h = k.heading, out = {};
    HoleGenerator.nearestValidSite = function () { return null; };
    k.origin = { x: 9999, z: 0 }; __by(s.dom.sandBtns, 'sand', 'MANY').click(); await __rest(); out.bad = s.dom.status.textContent;
    HoleGenerator.nearestValidSite = find; k.origin = o; k.heading = h; __by(s.dom.sandBtns, 'sand', 'NORMAL').click(); await __rest(); out.after = s.dom.status.textContent;
    const set = GroundHills.set; GroundHills.set = function () { return { ok: false, why: 'hilly' }; };
    __by(s.dom.hillBtns, 'hills', 'SOFT').click(); await __rest(); GroundHills.set = set; out.hills = s.dom.status.textContent;
    await __wait(6600); out.later = s.dom.status.textContent; out.ok = __oks();
    return out;
  });
  check('a red message goes when the hole fits again, or after a while when nothing is wrong', /^⛔/.test(note.bad) && !/⛔/.test(note.after) && /^⛔/.test(note.hills) && !/⛔/.test(note.later) && note.ok.every(Boolean), note);

  const kept = await page.evaluate(async function () {
    const s = __S(), c = s.sketches[2]; s.sketches[0].origin = { x: c.origin.x, z: c.origin.z }; s.sketches[0].heading = c.heading;
    for (let k = 0; k < 2; k++) for (let i = 0; i < 3; i++) HoleBlueprint.evaluate(i);
    const before = __oks(); HoleBlueprint.close(false, true, true); openHoleBlueprint(); await __rest();
    return { before: before, after: __oks(), build: !__S().dom.build.disabled };
  });
  check('a kept plan with a hole on top of another is as red when the map opens again', !kept.before[0] && kept.before.join() === kept.after.join() && !kept.build, kept);

  const late = await page.evaluate(async function () {
    const out = { orders: [], walks: [], ok: true };
    for (let n = 0; n < 4; n++) {
      HoleBlueprint.close(false, false, true); changeHoleTo(1); openHoleBlueprint(); await __rest();
      HoleBlueprint.close(false, true, true); openHoleBlueprint(); await __rest();
      const before = __nos(), was = __seeds();
      __S().dom.add.click(); await __rest();
      const now = __seeds();
      out.orders.push(before + '>' + __nos()); { const w = __walk(); out.walks.push([w, __shortest(w)]); } out.ok = out.ok && __oks().every(Boolean) && now[2] === was[2] && now[3] === was[3];
      out.sel = __S().holes[__S().sel] + 1;
    }
    out.heads = Array.from(__S().dom.card.querySelectorAll('th button')).map(function (b) { return b.textContent.replace(/\D/g, ''); }).join();
    const a = __seeds(), d = __S().dom; out.first = d.earlier.disabled && !d.later.disabled;
    d.later.click(); await __rest(); const b = __seeds(); out.swapped = b[2] === a[1] && b[1] === a[2] && b[3] === a[3];
    d.undo.click(); await __rest(); out.back = JSON.stringify(__seeds()) === JSON.stringify(a);
    d.undo.click(); await __rest(); out.unadded = __nos(); d.redo.click(); await __rest(); out.added = __nos() + (JSON.stringify(__seeds()) === JSON.stringify(a));
    __S().dom.restart.click(); await __rest(); out.fresh = __nos();
    return out;
  });
  check('a hole planned after the ones it is played before gets its own place in the plan', late.orders.every(function (o) { return o === '2,3>1,2,3'; }) && late.sel === 1 && late.ok && late.heads === '1,2,3' && late.fresh === '1,2,3', late);
  // (the search tries a ring every 35-60 m, so about once in 200 random plans it misses a tight spot between two rings: one of the four may)
  check('it ends as near the tee it is played on to as there is room for (walk, shortest possible)', late.walks.filter(function (w) { return w[0] - w[1] > 40; }).length <= 1, late.walks);
  check('earlier / later follow the round, and the steps take the order along', late.first && late.swapped && late.back && late.unadded === '2,3' && late.added === '1,2,3true', late);
  // a plan an older version saved with hole 1 last
  const old = await page.evaluate(async function () {
    HoleBlueprint.close(false, true, true); const k = window._bpKeep, id = k.sketches.map(function (s) { return s.seed; });
    k.holes = [1, 2, 0]; k.sketches = [k.sketches[1], k.sketches[2], k.sketches[0]]; k.sel = 2; openHoleBlueprint(); await __rest();
    return { nos: __nos(), same: __S().sketches.map(function (s) { return s.seed; }).join() === id.join(), sel: __S().sel };
  });
  check('a plan saved out of order comes back in order', old.nos === '1,2,3' && old.same && old.sel === 0, old);
  // closed while it looks for a spot and opened again: the search of the map before is over, and no hole is left without a spot
  const again = await page.evaluate(async function () {
    HoleBlueprint.close(true, true); window._bpKeep = null; let bad = 0, same = 0;
    for (let i = 0; i < 12; i++) {
      openHoleBlueprint(); const was = __S().findToken; HoleBlueprint.close(true, true); openHoleBlueprint(); const st = __S(), t = Date.now(); if (st.findToken === was) same++;
      while (st.sketches.length < 2 && st.busy && Date.now() - t < 20000) await new Promise(function (r) { setTimeout(r, 30); });
      if (st.sketches.some(function (k, j) { return !(st.busy && j === st.searchIdx) && !(k.ev && k.ev.ok); })) bad++;   // (every hole but the one being looked for)
      HoleBlueprint.close(true, true); window._bpKeep = null;
    }
    openHoleBlueprint(); await __rest(); return { bad: bad, same: same };
  });
  check('closed and opened again while it looks: the old search does not take part in the new plan', again.bad === 0 && again.same === 0, again);
}

async function build(page, load) {
  // drawing is skipped while the holes are built: only the time it takes, nothing that is checked here
  const pause = function () { window._pause3D = true; };
  const first = await page.evaluate(async function () {
    const s = __S(), real = window.executeSmartBunker, out = {}; s.dom.treeBtns[0].click();
    out.types = s.sketches.map(function (k) { return k.shape.type; });
    const ground = [];
    window.executeSmartBunker = function () { if (currentHoleIndex === 1) throw new Error('made up by the test'); return real.apply(this, arguments); };
    const gen = HoleGenerator.generate; HoleGenerator.generate = function () { if (currentHoleIndex === 1) ground.push(__heights()); const r = gen.apply(this, arguments); return r; };
    window._bpLastBuild = null; HoleBlueprint.build();
    openHoleBlueprint(); out.openedMeanwhile = !!__S(); const kept = HoleBlueprint.snapshot(); out.keptMeanwhile = kept && kept.sketches.length;
    // the ground when hole 3's turn comes is the ground before hole 2 was tried
    const step = window.takeBackStep; window.takeBackStep = function () { step(); const now = __heights(); out.groundBack = ground[0].every(function (h, i) { return Math.abs(h - now[i]) < 1e-4; }); };
    await __until(function () { return window._bpLastBuild; }, 'built');
    window.takeBackStep = step; window.executeSmartBunker = real; HoleGenerator.generate = gen;
    await __until(__S, 'the map open again'); await __rest(); await __wait(300);
    out.failed = _bpLastBuild.failed.map(function (f) { return f.no; }); out.empty = __empty(); out.nos = __nos(); out.status = __S().dom.status.textContent; out.ok = __oks(); out.drop = __S().dropNote || null;
    window._bpLastBuild = null; HoleBlueprint.build(); await __until(function () { return window._bpLastBuild; }, 'built again');
    out.second = _bpLastBuild.failed.length; out.end = __empty(); out.keptAfter = HoleBlueprint.snapshot();
    out.redo = undoHistoryInfo().redo;
    return out;
  });
  await page.evaluate(pause);
  check('the map stays closed while the holes are built, and the plan is not lost meanwhile', !first.openedMeanwhile && first.keptMeanwhile === 3 && first.keptAfter === null, [first.openedMeanwhile, first.keptMeanwhile, first.keptAfter]);
  check('a hole the builders stop at is taken back, ground and all, and stays in the plan with why', first.failed.join() === '2' && first.empty.join() === 'false,true,false' && first.groundBack && first.nos === '2' && /Hål 2|Hole 2/.test(first.status) && !first.drop && first.ok[0], first);
  check('and is built the next time', first.second === 0 && first.end.every(function (e) { return !e; }) && first.redo === 0, [first.second, first.end, first.redo]);

  // the types come back with the course
  const types = await page.evaluate(async function () { await saveQuickDraft(true); return courseHoles.slice(0, 3).map(function (h) { return h._bpType || null; }); });
  await load('autorun=edit_build');
  const again = await page.evaluate(function () { return courseHoles.slice(0, 3).map(function (h) { return h._bpType || null; }); });
  check('what the built holes are about is known after a reload', types.filter(Boolean).length > 0 && types.join() === again.join(), [types, again]);
  await page.evaluate(pause);

  const swap = await page.evaluate(async function () {
    const out = {}, change = async function (i) { __S().builtSel = i; __S().dom.builtSwap.click(); await __rest(); };
    // hole 1 had a pond along its side, and its successor is dealt the type that brings a pond of its own
    courseHoles[0].par = 5; courseHoles[0].ponds = [{ kind: 'SIDE', points: [{ x: 0, z: 0 }, { x: 5, z: 0 }, { x: 0, z: 5 }] }];
    const real = HoleGenerator.typesFor; HoleGenerator.typesFor = function (p) { return p === 5 ? ['POND5'] : real(p); };
    openHoleBlueprint(); await __rest(); await change(1); await change(0);
    HoleGenerator.typesFor = real;
    out.nos = __nos(); out.sel = __S().sel; out.pond = [__S().sketches[0].shape.pond, !!__S().sketches[0].shape.pondAuto]; out.ok = __oks();
    // (a par 5 does not always fit where a par 4 stood: then the map says so and does not build)
    out.told = out.ok.every(Boolean) ? !__S().dom.build.disabled : __S().dom.build.disabled && /^⛔/.test(__S().dom.status.textContent);
    // undo in the plan and again, close, open
    __by(__S().dom.sandBtns, 'sand', 'FEW').click(); await __rest(); const few = JSON.stringify(__seeds()); __S().dom.undo.click(); await __rest(); out.undone = !__S().sketches[0].shape.sand || __S().sketches[0].shape.sand !== 'FEW';
    HoleBlueprint.close(false, true, true); openHoleBlueprint(); await __rest(); out.reopened = __nos() + (JSON.stringify(__seeds()) === few); out.redo = !__S().dom.redo.disabled;
    // undo in the builder: hole 1 stands again, and drops out of the plan
    HoleBlueprint.close(false, true, true); performUndo(); await __wait(200); out.standing = __empty();
    openHoleBlueprint(); await __rest(); out.left = __nos(); out.seed = JSON.parse(few)[2] === __seeds()[2]; out.ready = !__S().dom.build.disabled;
    window._bpLastBuild = null; HoleBlueprint.build(); await __until(function () { return window._bpLastBuild; }, 'the last build');
    out.failed = _bpLastBuild.failed.length; out.end = __empty();
    return out;
  });
  check('"Byt ut" on hole 2 and then on hole 1: the plan is in the order of the round', swap.nos === '1,2' && swap.sel === 0 && swap.told, swap);
  check('the pond hole 1 had is the player\'s own in the new plan', swap.pond[0] === 'SIDE' && !swap.pond[1], swap.pond);
  check('undo, close, open: the same plan and its steps', swap.undone && swap.reopened === '1,2true' && swap.redo, swap);
  check('undo in the builder brings hole 1 back, the map keeps hole 2, and it is built', swap.standing.join() === 'false,true,false' && swap.left === '2' && swap.seed && swap.ready && swap.failed === 0 && swap.end.every(function (e) { return !e; }), swap);
}

(async function () {
  const srv = await C.serve();
  await Promise.all([part(srv, 'plan', plan), part(srv, 'build', build)]);
  srv.close();
  const bad = results.filter(function (r) { return !r; }).length;
  console.log(bad ? '\n' + bad + ' failed' : '\nAll ' + results.length + ' checks passed');
  process.exit(bad ? 1 : 0);
})();
