// A new course on ground where a long hole fits in few places (links dunes, a coast, desert dunes): the blueprint map suggests all three
// holes clear of each other, they are built, and the fairways can be played on. A plan closed while it is looked for goes on.
//     CHROMIUM_PATH=... node tests/smoke/blueprint-uneven-smoke.js
const C = require('../../tools/reference-hole/common.js');
const results = [], T = process.env.CI ? 240000 : 120000;
function check(name, ok, detail) { results.push(!!ok); console.log((ok ? '  PASS  ' : '  FAIL  ') + name + (detail ? '  ' + detail : '')); }
const HELP = `
  window.__S = function () { return HoleBlueprint.state(); };
  window.__wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  window.__rest = async function () { for (let i = 0; i < 1200; i++) { const s = __S(); if (s && !s.busy && !s.autoFill && !s.viewLoading) return; await __wait(100); } throw new Error('the plan never came to rest'); };
  window.__plan = function () { return __S().sketches.map(function (k) { return k.par + (k.ev && k.ev.ok ? ' ok' : ' ' + (k.ev && k.ev.reasons)); }); };`;
async function game(srv, name, q, fn) {
  const B = await C.browserPage({ width: 390, height: 760 }), page = B.page;
  page.setDefaultTimeout(T);
  try {
    await page.goto('http://127.0.0.1:' + srv.address().port + '/arcade.html?autorun=new_build&' + q, { waitUntil: 'load', timeout: T });
    await page.waitForFunction(function () { return window._levelLoadedAt && window.HoleBlueprint; }, null, { timeout: T });
    await page.evaluate(HELP);
    await fn(page);
  } catch (e) { check(name + ': ran without an exception', false, e.message.split('\n')[0]); }
  check(name + ': no page errors', B.errors.length === 0, B.errors.slice(0, 3).join(' | '));
  await B.browser.close();
}
const suggested = async function (page, name, again) {
  for (let i = 0; i < again; i++) {
    const p = await page.evaluate(async function (i) {
      if (i) { HoleBlueprint.close(); window._bpKeep = null; }
      openHoleBlueprint(); await __rest(); return __plan();
    }, i);
    check(name + ': three holes suggested, all with room', p.length === 3 && p.every(function (x) { return / ok$/.test(x); }), p.join(', '));
  }
};
const built = async function (page, name) {
  const b = await page.evaluate(async function () {
    window._bpLastBuild = null; HoleBlueprint.build();
    for (let i = 0; i < 1200 && !window._bpLastBuild; i++) await __wait(100);
    const g = getTerrainHeight, steep = [];
    courseHoles.slice(0, 3).forEach(function (h) {
      (h.fairways || []).forEach(function (fd) {
        const xs = fd.points.map(function (p) { return p.x; }), zs = fd.points.map(function (p) { return p.z; });
        for (let x = Math.min.apply(null, xs); x < Math.max.apply(null, xs); x += 4) for (let z = Math.min.apply(null, zs); z < Math.max.apply(null, zs); z += 4) {
          if (pointInPolygon(x, z, fd.points)) steep.push(Math.hypot(g(x + 3, z) - g(x - 3, z), g(x, z + 3) - g(x, z - 3)) / 6);
        }
      });
    });
    steep.sort(function (a, b) { return a - b; });
    return { failed: window._bpLastBuild && window._bpLastBuild.failed.length, holes: courseHoles.filter(function (h) { return h.flag; }).length, mid: steep[steep.length >> 1], p90: steep[Math.floor(steep.length * 0.9)] };
  });
  check(name + ': all three are built, the fairways no steeper than they can be played', b.failed === 0 && b.holes === 3 && b.mid < 0.11 && b.p90 < 0.16, JSON.stringify(b));
};

(async function () {
  const srv = await C.serve();
  const jobs = [
    () => game(srv, 'links dunes', 'world=grass&template=dunes&variant=dunes&template_id=dunes&biome=GLOBAL&surround=links', async function (page) {
      await suggested(page, 'links dunes', 3);
      await built(page, 'links dunes');
    }),
    () => game(srv, 'coast', 'world=grass&template=coastal&variant=coastal&template_id=coastal&biome=GLOBAL&surround=sea', async function (page) {
      await suggested(page, 'coast', 2);
      await built(page, 'coast');
    }),
    () => game(srv, 'desert dunes', 'world=desert&template=dunes&variant=dunes&template_id=dunes&biome=DESERT', async function (page) {
      // closed in the middle of the search: the next opening goes on with it
      const c = await page.evaluate(async function () {
        openHoleBlueprint(); for (let i = 0; i < 300 && !(__S().sketches.length > 1 || !__S().autoFill); i++) await __wait(20);
        const on = __S().busy || __S().autoFill; HoleBlueprint.close(true); openHoleBlueprint(); await __rest(); return { on: on, plan: __plan() };
      });
      check('desert dunes: closed while the holes were looked for, opened again: all three with room', c.plan.length === 3 && c.plan.every(function (x) { return / ok$/.test(x); }), JSON.stringify(c));
      await built(page, 'desert dunes');
    })
  ];
  if (process.env.CI) for (const j of jobs) await j(); else await Promise.all(jobs.map(function (j) { return j(); }));
  srv.close();
  const bad = results.filter(function (r) { return !r; }).length;
  console.log('\n' + (results.length - bad) + ' pass, ' + bad + ' fail');
  process.exit(bad ? 1 : 0);
})().catch(function (e) { console.error(e); process.exit(1); });
