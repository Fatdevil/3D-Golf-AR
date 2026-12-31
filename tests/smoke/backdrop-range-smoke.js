// The painted mountain ranges (and the ski resort) (registry backdropRange) on the backdrop map: they are on its shelf and not in the nature catalogue,
// "Runt om hela" puts one on each side, facing the plate, clear of the plate and of the forest, and a dragged range keeps facing it.
//     CHROMIUM_PATH=... node tests/smoke/backdrop-range-smoke.js
const C = require('../../tools/reference-hole/common.js');
const results = [];
function check(name, ok, detail) { results.push(!!ok); console.log((ok ? '  PASS  ' : '  FAIL  ') + name + (detail ? '  ' + detail : '')); }
(async function () {
  const srv = await C.serve();
  const B = await C.browserPage({ width: 1280, height: 720 });
  const page = B.page;
  try {
    await page.goto('http://127.0.0.1:' + srv.address().port + '/arcade.html?autorun=edit_build&edit=REFHOLE', { waitUntil: 'load', timeout: 60000 });
    // the course itself has loaded (its world decides what the shelf shows): 9 s alone was too short on a busy computer
    await page.waitForFunction(function () { return window._levelLoadedAt; }, null, { timeout: 60000 });
    await page.waitForTimeout(9000);
    const r = await page.evaluate(async function () {
      const wait = function (ms) { return new Promise(function (res) { setTimeout(res, ms); }); };
      const R = window.ASSET_REGISTRY, ranges = Object.keys(R).filter(function (k) { return R[k].backdropRange; });
      window.Backdrop.open();
      await wait(1500);
      const st = window.Backdrop.state();
      const shelf = Array.from(st.dom.shelf.querySelectorAll('button')).map(function (b) { return b.textContent; });
      st.shelfType = 'toon_range_alps';
      window.Backdrop.ring();
      for (let i = 0; i < 120 && st.ringJob; i++) await wait(500);
      await wait(500);
      const half = (window.TERRAIN_SIZE || 600) / 2, depth = window.SurroundVeg.config().depth;
      const placed = window.placedTrees.filter(function (o) { return o.type === 'toon_range_alps'; }).map(function (o) {
        const f = Math.atan2(-o.x, -o.z), d = Math.atan2(Math.sin(o.rot - f), Math.cos(o.rot - f));
        const poly = window.Backdrop.outline(o);
        const gap = poly ? Math.min.apply(null, poly.map(function (p) { return Math.hypot(Math.max(0, Math.abs(p[0]) - half), Math.max(0, Math.abs(p[1]) - half)); })) : -1;
        return { x: Math.round(o.x), z: Math.round(o.z), facing: Math.abs(d) < 1e-6, gap: Math.round(gap), covers: window.Backdrop.coversPlate(o), b: o.brightness };
      });
      const sides = placed.map(function (p) { return window.SurroundVeg.sideAt(p.x, p.z); }).sort().join('');
      window.ASSET_REGISTRY._T_POLY = { subcat: 'TREES', brightness: 0.6, yOffset: 0 };
      const bright = { poly: window.getPlacementParams('_T_POLY').brightness, oak: window.getPlacementParams('toon_oak').brightness, stone: window.getPlacementParams('toon_stone').brightness,
        oldOak: window.savedPropBrightness('toon_oak', 0.15), oldStone: window.savedPropBrightness('toon_stone', 0), setByHand: window.savedPropBrightness('toon_oak', 0.6), none: window.savedPropBrightness('toon_oak') };
      return { ranges: ranges, shelf: shelf, placed: placed, sides: sides, depth: depth, fog: window.getSceneryMaxRadius(), bright: bright };
    });
    check('six painted ranges in the registry', r.ranges.join() === 'toon_range_alps,toon_range_highland,toon_range_fjord,toon_range_skiresort,toon_range_mesa,toon_range_mesa-b', r.ranges.join());
    check('the green ones are on the backdrop shelf', ['Alperna', 'Högland', 'Fjordväggar', 'Skidorten'].every(function (n) { return r.shelf.some(function (t) { return t.indexOf(n) >= 0; }); }));
    check('the desert mesas are not, on a green course', !r.shelf.some(function (t) { return t.indexOf('Mesa') >= 0; }), r.shelf.join('|'));
    check('"Runt om hela": four ranges, one on each side', r.placed.length === 4 && r.sides === 'ENSW', r.sides);
    check('each faces the plate', r.placed.every(function (p) { return p.facing; }), JSON.stringify(r.placed));
    check('each stands clear of the plate and beyond the forest', r.placed.every(function (p) { return !p.covers && p.gap >= 20 + r.depth; }), JSON.stringify(r.placed.map(function (p) { return p.gap; })) + ' depth ' + r.depth);
    check('placed at full brightness (the registry brightness is a material boost, not a multiplier)', r.placed.every(function (p) { return p.b === 1; }), JSON.stringify(r.placed.map(function (p) { return p.b; })));
    check('the catalogue places built-in props at full brightness, and old saves at the boost value load at 1 (a hand-set value stays)',
      r.bright.poly === 0.6 && r.bright.oak === 1 && r.bright.stone === 1 && r.bright.oldOak === 1 && r.bright.oldStone === 1 && r.bright.setByHand === 0.6 && r.bright.none === 1, JSON.stringify(r.bright));
    check('the fog is pushed out past them', r.fog > 1200, String(Math.round(r.fog)));
    const nat = await page.evaluate(function () {
      window.Backdrop.close && window.Backdrop.close();
      if (window.setPropsCategory) window.setPropsCategory('ALL');
      return Array.from(document.querySelectorAll('[data-asset-key], .asset-card')).map(function (c) { return c.getAttribute('data-asset-key') || c.textContent; }).join('|');
    });
    check('not in the nature catalogue', !/range|Bergskedja/.test(nat));
  } catch (e) {
    check('ran without an exception', false, e.message.split('\n')[0]);
  }
  check('no page errors', B.errors.length === 0, B.errors.slice(0, 3).join(' | '));
  await B.browser.close();
  srv.close();
  const failed = results.filter(function (x) { return !x; }).length;
  console.log(failed ? '\n' + failed + ' FAILED of ' + results.length : '\nAll ' + results.length + ' checks passed.');
  process.exit(failed ? 1 : 0);
})();
