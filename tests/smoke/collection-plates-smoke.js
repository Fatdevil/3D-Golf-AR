/**
 * The next plate of a course of several plates, as a player makes it: "Same as plate 1" on the new-course page, and in the builder the
 * ground, the land and the mountains of the plate before it (collection-build.js inheritFrom). Before 2026-12 a links course went on with
 * a green plate in its dunes, the mountains stayed behind, and the page showed a forest as chosen.
 * Run: node tests/smoke/collection-plates-smoke.js [page|links|alps|winter|world]  (no argument: all, side by side)
 */
const C = require('../../tools/reference-hole/common.js');
const T = process.env.CI ? 180000 : 90000, only = process.argv[2];
let failed = 0, n = 0;
function check(name, ok, detail) { n++; if (!ok) failed++; console.log((ok ? '  PASS  ' : '  FAIL  ') + name + (ok || detail === undefined ? '' : '  ' + JSON.stringify(detail))); }
const ME = function (srv) { return 'http://127.0.0.1:' + srv.address().port; };
// what the plate is made of, what the tufts take it for, the land and the mountains round it
const state = function () {
  const kinds = {}, T = { 1: 'ROUGH', 2: 'DEEP ROUGH', 3: 'SEMI-ROUGH', 4: 'WASTE', 5: 'FESCUE' }, cls = window._terrainShells._cls; let off = 0, tot = 0;
  for (let y = 0; y < 1024; y += 16) for (let x = 0; x < 1024; x += 16) {
    const k = SurfaceMap.typeAt(x * 4 + 2, y * 4 + 2); kinds[k] = (kinds[k] || 0) + 1; tot++;
    if (cls && (T[cls[y * 1024 + x]] || '') !== (Object.values(T).indexOf(k) >= 0 ? k : '')) off++;
  }
  const px = pCtx.getImageData(2048, 2048, 1, 1).data, card = document.getElementById('cb-inherit');
  return { most: Object.keys(kinds).sort(function (a, b) { return kinds[b] - kinds[a]; })[0], share: +(Math.max.apply(null, Object.values(kinds)) / tot).toFixed(2), off: off, sum: Object.keys(kinds).sort().map(function (k) { return k + kinds[k]; }).join(),
    px: [px[0], px[1], px[2]].join(), biome: ACTIVE_BIOME, set: surroundConfig.set || null, land: surroundConfig.land || null,
    ranges: Backdrop.rangesOn(null).map(function (o) { return [o.type, Math.round(o.x), Math.round(o.z)].join(); }).sort().join(' '), card: card ? card.textContent : null };
};
// The plate is in place `slow` ms later than it was (a slow phone): what comes along must wait for it.
async function open(srv, q, course, late, slow) {
  const B = await C.browserPage({ width: 700, height: 460 }), page = B.page;
  // the card goes away by itself after 30 s, and a slow machine had lost it by the next step: its text is kept as it comes
  await B.ctx.addInitScript(function (slow) {
    new MutationObserver(function () { const c = document.getElementById('cb-inherit'); if (c && !window.__card) window.__card = c.textContent; }).observe(document, { childList: true, subtree: true });
    let v, at; if (slow) Object.defineProperty(window, '_levelLoadedAt', { configurable: true, get: function () { return v && Date.now() - at > slow ? v : undefined; }, set: function (x) { v = x; at = at || Date.now(); } });
  }, slow || 0);
  const json = function (r, o) { return r.fulfill({ contentType: 'application/json', body: JSON.stringify(o) }); };
  if (course) await B.ctx.route(/\/api\/(courses|collections)\//, async function (r) {
    const u = new URL(r.request().url()).pathname;
    if (/courses\/PLATE1$/.test(u)) { if (late) await late; return json(r, course); }
    if (/collections\/COL\/card$/.test(u)) return json(r, { id: 'COL', name: 'Min bana', type: '18', room: 6, filled: 1, plateHoles: 3, is_mine: true, holes: [], plates: [{ code: 'PLATE1', name: 'Ett', world: 'grass' }] });
    return r.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
  });
  await B.ctx.route(/\/api\/starter-plates\/OWN$/, function (r) { return json(r, { name: 'Egen', course_data: { theme_data: { biomeId: 'GLOBAL' }, holes: [], trees: [], terrain_heightmap: { ground: new Array(121).fill(0), segs: 10, surface: 's1c:3' }, terrain_biomemap: 'data:image/gif;base64,R0lGODlhAQABAIAAAMKFOgAAACH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==' } }); });
  await page.goto(ME(srv) + '/arcade.html?autorun=new_build&world=grass&' + q + (course ? '&collection=COL&slot=1' : ''), { waitUntil: 'load', timeout: T });
  await page.waitForFunction(function () { return window._levelLoadedAt && window.Backdrop && window.CollectionBuild; }, null, { timeout: T });
  return B;
}
// a plate as the server would give it
const asSaved = function () {
  return { share_code: 'PLATE1', version: 1, name: 'Ett', theme_data: { biomeId: ACTIVE_BIOME }, holes: JSON.parse(JSON.stringify(courseHoles.map(function (h) { return { par: 4, surroundConfig: h.surroundConfig, surroundVeg: h.surroundVeg }; }))),
    trees: placedTrees.map(function (t) { return { type: t.type, x: t.x, z: t.z, s: t.scale, r: t.rot }; }), terrain_heightmap: JSON.stringify({ surface: SurfaceMap.pack() }) };
};
async function plates(srv, name, first, second, mountains) {
  let B = await open(srv, first);
  if (mountains) await B.page.waitForFunction(function (k) { return Backdrop.rangesOn(null).length === k; }, mountains, { timeout: T });
  const one = await B.page.evaluate(state), course = await B.page.evaluate(asSaved);
  await B.browser.close();
  B = await open(srv, second, course);
  const page = B.page;
  const bare = await page.evaluate(function () { return document.getElementById('cb-inherit') ? null : SurfaceMap.typeAt(2048, 2048); });
  const card = await page.waitForFunction(function () { return window.__card; }, null, { timeout: T }).then(function (h) { return h.jsonValue(); });
  const two = await page.evaluate(state); two.card = card;
  check(name + ': plate 2 is made of the same ground as plate 1, in the same colour, and its own grass grows on it', two.most === one.most && two.px === one.px && two.biome === one.biome && two.off === 0, { one: one, two: two, bare: bare });
  check(name + ': the same land and mountains stand round it', two.set === one.set && JSON.stringify(two.land) === JSON.stringify(one.land) && two.ranges === one.ranges && one.ranges.split(' ').filter(Boolean).length === (mountains || 0), { one: one, two: two });
  check(name + ': the card says what came along', /1/.test(two.card) && (!mountains || /bergen|mountains/.test(two.card)) && !/bakgrundsfigurerna|backdrop figures/.test(two.card), two.card);
  if (mountains) {   // the page reloaded: the builder's own copy, once each
    const again = await page.evaluate(async function () { await window.saveQuickDraft(true); return location.href; });
    await page.goto(again, { waitUntil: 'load', timeout: T });
    await page.waitForFunction(function (k) { return window._levelLoadedAt && window.Backdrop && Backdrop.rangesOn(null).length >= k; }, mountains, { timeout: T });
    await page.waitForTimeout(3000);
    const re = await page.evaluate(state);
    check(name + ': a reload keeps the mountains, each of them once', re.ranges === one.ranges && re.most === one.most && !re.card, re);
    check(name + ': no page errors', B.errors.length === 0, B.errors.slice(0, 3));
    await B.browser.close();
    return course;
  }
  const edit = await page.evaluate(function () { return { rev: window._editRev, base: window._editRevBase }; });
  check(name + ': nothing the player has to save yet', edit.rev === edit.base, edit);
  const back = await page.evaluate(function (f) { CollectionBuild.revertInherit(); return new Function('return (' + f + ')()')(); }, state.toString());
  check(name + ': "Start from the start values" gives the plate it started as', back.ranges === '' && back.set !== one.set && back.off === 0 && (one.most === 'ROUGH' || back.most !== one.most), back);
  check(name + ': no page errors', B.errors.length === 0, B.errors.slice(0, 3));
  await B.browser.close();
  return course;
}
const parts = {
  links: async function (srv) {
    const course = await plates(srv, 'links', 'template=flat&biome=GLOBAL&surround=links', 'template=dunes&template_id=dunes&biome=GLOBAL', 0);
    const B = await open(srv, 'template=flat&biome=GLOBAL&surround=forest', course);
    await B.page.waitForTimeout(3000);
    const s = await B.page.evaluate(state);
    check('links: a forest picked for plate 2 is a forest on rough', s.most === 'ROUGH' && s.set === 'forest' && !s.land && s.off === 0, s);
    await B.browser.close();
    // the map of the holes opened before the earlier plate has come: it is drawn in the season it became. And a plate from Admin keeps its own
    let send; const held = new Promise(function (ok) { send = ok; });
    const slow = await open(srv, 'template=flat&biome=GLOBAL', Object.assign({}, course, { theme_data: { biomeId: 'WINTER' } }), held);
    const mid = function () { const t = HoleBlueprint.state().terrain, d = t.getContext('2d').getImageData(t.width >> 1, t.height >> 1, 1, 1).data; return { px: [d[0], d[1], d[2]].join(), biome: ACTIVE_BIOME }; };
    await slow.page.evaluate(function () { openHoleBlueprint(); });
    await slow.page.waitForFunction(function () { return HoleBlueprint.state() && HoleBlueprint.state().terrain; }, null, { timeout: T });
    const map = { before: await slow.page.evaluate(mid) };
    send();
    await slow.page.waitForFunction(function () { return window.__card; }, null, { timeout: T });
    map.after = await slow.page.evaluate(mid);
    check('links: a map of the holes that was open already is drawn again in the season that came', map.before.biome === 'GLOBAL' && map.after.biome === 'WINTER' && map.before.px !== map.after.px, map);
    await slow.browser.close();
    const late = await open(srv, 'template=flat&biome=GLOBAL', Object.assign({}, course, { theme_data: { biomeId: 'WINTER' } }), null, 33000);
    const came = await late.page.waitForFunction(function () { return window.__card; }, null, { timeout: 20000 }).then(function () { return late.page.evaluate(function () { return ACTIVE_BIOME; }); }, function () { return 'nothing'; });
    check('links: a plate that is long in loading still takes the season of the one before', came === 'WINTER', came);
    await late.browser.close();
    const own = await open(srv, 'template=OWN&template_id=OWN&biome=GLOBAL', course);
    await own.page.waitForFunction(function () { return window.__card; }, null, { timeout: T });
    const o = await own.page.evaluate(state);
    check('links: a plate from Admin keeps the ground it was painted with', o.most === 'WASTE' && o.set === 'links', o);
    await own.browser.close();
  },
  alps: function (srv) { return plates(srv, 'alps', 'template=flat&biome=GLOBAL&surround=alps', 'template=flat&biome=GLOBAL', 4); },
  winter: function (srv) { return plates(srv, 'winter', 'template=flat&biome=WINTER&surround=forest', 'template=hills&template_id=hills&biome=GLOBAL', 0); },
  // two plates of a ready-made world: plate 2 is the plate it would have been, opened in that season at once (it was green under a winter sky)
  world: async function (srv) {
    const direct = await open(srv, 'template=klippkusten-3&template_id=klippkusten-3&biome=WINTER'), want = await direct.page.evaluate(state);
    await direct.browser.close();
    const first = { share_code: 'PLATE1', version: 1, name: 'Ett', theme_data: { biomeId: 'WINTER' }, holes: [{ par: 4, surroundConfig: { land: { kind: 'world', world: 'klippkusten', plate: 2, v: 1 } } }], trees: [] };
    const B = await open(srv, 'template=klippkusten-3&template_id=klippkusten-3&biome=GLOBAL', first);
    await B.page.waitForFunction(function () { return window.__card; }, null, { timeout: T });
    const got = await B.page.evaluate(state);
    check('world: plate 2 lies in the season of plate 1, its ground too', got.biome === 'WINTER' && got.sum === want.sum && got.off === 0 && JSON.stringify(got.land) === JSON.stringify(want.land), { want: want, got: got });
    const back = await B.page.evaluate(function (f) { CollectionBuild.revertInherit(); return new Function('return (' + f + ')()')(); }, state.toString());
    check('world: "Start from the start values" gives the summer plate back', back.biome === 'GLOBAL' && /ROUGH/.test(back.sum) && back.sum !== want.sum && back.off === 0, back);
    check('world: no page errors', B.errors.length === 0, B.errors.slice(0, 3));
    await B.browser.close();
  },
  page: async function (srv) {
    const B = await C.browserPage({ width: 1100, height: 800 }), page = B.page;
    const at = async function (q) { await page.goto(ME(srv) + '/new_course.html' + q, { waitUntil: 'load', timeout: T }); await page.waitForFunction(function () { return document.querySelector('.surround-card.active'); }, null, { timeout: T }); };
    const now = function () { return page.evaluate(function () { const on = function (k) { return Array.from(document.querySelectorAll('#' + k + '-gallery .surround-card.active')).map(function (e) { return e.dataset.surround || e.dataset.grass; }).join(); }; return { surround: on('surround'), grass: on('grass'), text: document.querySelector('.surround-card.active .surround-name').textContent, sum: document.getElementById('summary-surround-tag').textContent }; }); };
    const go = async function () { let u = null; await page.route(/\/arcade\.html/, function (r) { u = r.request().url(); r.fulfill({ status: 204, body: '' }); }); await page.evaluate(function () { launchBuilder(); }); for (let i = 0; i < 100 && !u; i++) await page.waitForTimeout(100); await page.unroute(/\/arcade\.html/); return new URL(u).searchParams; };
    await at('?collection=COL&slot=1&world=grass');
    const a = await now(), ua = await go();
    check('page: plate 2 starts as "Same as plate 1", and the builder is left to take it over', a.surround === 'same' && a.grass === 'same' && /1/.test(a.text) && a.sum.indexOf(a.text) >= 0 && !ua.has('surround') && !ua.has('grass') && ua.get('slot') === '1', { a: a, u: ua.toString() });
    const season = function () { return page.evaluate(function () { const vis = function (e) { return !!e && e.offsetParent !== null; }, q = function (s) { return document.querySelector(s); };
      return { pick: vis(q('#season-gallery')), note: vis(q('#season-locked')) ? q('#season-locked').textContent : '', winter: vis(q('[data-mood="winter"]')), tag: q('#summary-season-tag').textContent }; }); };
    const sa = await season();
    check('page: plate 2 has no season to pick: it is plate 1\'s, and the page says so', !sa.pick && !sa.winter && /1/.test(sa.note) && /1/.test(sa.tag) && !ua.has('seasonPick'), sa);
    await page.evaluate(function () { selectWorld('desert', null); });
    const sd = await season(), ud = await go(); await page.evaluate(function () { selectWorld('grass', null); });
    check('page: ... but in another world than plate 1 it is picked as before', sd.pick && !sd.note && ud.get('biome') === 'DESERT' && !(await season()).pick, sd);
    await page.click('[data-surround="links"]');
    const b = await now(), ub = await go();
    check('page: another one picked is sent', b.surround === 'links' && ub.get('surround') === 'links', { b: b, u: ub.toString() });
    await page.click('[data-surround="same"]');
    const c = await now();
    await page.evaluate(function () { selectMood('mountain', document.querySelector('[data-mood="mountain"]')); });
    const d = await now(); await page.click('[data-surround="same"]');
    const e = await now(), ue = await go();
    check('page: and "same" can be picked again, after a mood too', c.surround === 'same' && d.surround === 'alps' && e.surround === 'same' && !ue.has('mood') && !ue.has('surround'), [c, d, e, ue.toString()]);
    await page.evaluate(function () { selectWorld('desert', document.querySelector('[data-world="desert"]')); });
    const f = await now(), uf = await go();
    check('page: a plate in another world has its own surroundings', f.surround === 'desert' && uf.get('surround') === 'desert' && await page.evaluate(function () { return !document.querySelector('[data-surround="same"]'); }), f);
    await at('?collection=COL&slot=0');
    const g = await now(), ug = await go();
    check('page: plate 1 gets the surroundings the page shows', g.surround === 'forest' && ug.get('surround') === 'forest' && ug.get('grass') === g.grass, { g: g, u: ug.toString() });
    check('page: no page errors', B.errors.filter(function (x) { return !/abort|ERR_FAILED/i.test(x); }).length === 0, B.errors.slice(0, 3));
    await B.browser.close();
  }
};
(async function () {
  const srv = await C.serve();
  await Promise.all(Object.keys(parts).filter(function (k) { return !only || k === only; }).map(function (k) { return parts[k](srv).catch(function (e) { check(k + ': ran to the end', false, e.message.split('\n')[0]); }); }));
  srv.close();
  console.log(failed ? failed + ' of ' + n + ' checks FAILED' : 'All ' + n + ' checks passed.');
  process.exit(failed ? 1 : 0);
})();
