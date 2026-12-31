/**
 * What a start of the game no longer makes or fetches before it is needed: the builder's three ground overlays (slope, contours, height
 * colours; about 85 MB of memory together), the explosion's picture (0.9 MB) and the full-size hole icon (0.8 MB). Each still works.
 * Run: node tests/smoke/light-start-smoke.js
 */
const C = require('../../tools/reference-hole/common.js');
let failed = 0, n = 0;
function check(name, ok, detail) { n++; if (!ok) failed++; console.log((ok ? '  PASS  ' : '  FAIL  ') + name + (ok || detail === undefined ? '' : '  ' + JSON.stringify(detail))); }
(async function () {
  const srv = await C.serve(), B = await C.browserPage({ width: 900, height: 600 }), p = B.page, asked = [];
  p.setDefaultTimeout(120000);
  p.on('request', function (r) { asked.push(r.url().replace(/^.*?\/\/[^/]+\//, '').split('?')[0]); });
  try {
    await p.goto('http://127.0.0.1:' + srv.address().port + '/arcade.html?autorun=new_build&world=grass&template=flat&biome=GLOBAL', { waitUntil: 'load' });
    await p.waitForFunction(function () { return window._levelLoadedAt && window.toggleSlopeOverlay; });
    check('the explosion\'s picture is not fetched at the start', asked.indexOf('explosion_sprite_orange_25.png') < 0);
    check('the hole icon is the small one', asked.indexOf('icons/hole_3d.png') < 0 && await p.evaluate(function () { const i = document.querySelector('img[src^="icons/hole_3d"]'); return !!i && i.naturalWidth === 64; }));
    const r = await p.evaluate(async function () {
      const wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
      const S = G.scene, all = function () { const o = []; S.traverse(function (m) { if (/^overlay_/.test(m.name)) o.push(m); }); return o; };
      const z = function (g, i) { return g.attributes.position.array[i * 3 + 2]; }, out = { start: all().length };
      const A = G.plane.geometry.attributes.position.array, mid = Math.floor(A.length / 6);
      for (let i = 0; i < A.length; i += 3) A[i + 2] = 3 * Math.sin(A[i] / 40) * Math.cos(A[i + 1] / 50);
      const T = [['toggleSlopeOverlay', 'slope', 0.1], ['toggleContourLines', 'contour', 0.05], ['toggleElevationHeatmap', 'heat', 0.08]];
      out.each = T.map(function (t) {
        window[t[0]](); const m = all()[0], ok = all().length === 1 && m.name === 'overlay_' + t[1] && m.visible && Math.abs(z(m.geometry, mid) - A[mid * 3 + 2] - t[2]) < 1e-4;
        const c = m.geometry.attributes.color, cols = c ? new Set(Array.from(c.array.slice(0, 90000)).map(function (v) { return Math.round(v * 20); })).size : 0;
        let ink = 0; if (m.material.map) { const d = m.material.map.image.getContext('2d').getImageData(0, 0, 2048, 256).data; for (let i = 3; i < d.length; i += 4) if (d[i]) ink++; }
        window[t[0]](); return [t[1], ok, all().length === 0, cols > 3 || ink > 500];
      });
      // shown while the ground gets another resolution: the next update makes it anew for that ground
      window.toggleSlopeOverlay(); window.toggleContourLines(); const segs = window.TERRAIN_SEGS;
      const resample = async function (n) { window.updateTerrainResolution(n); for (let i = 0; i < 600 && window.TERRAIN_SEGS !== n; i++) await wait(50); };
      await resample(300); window.updateSlopeOverlay(); window.updateContourLines();
      const g = G.plane.geometry.attributes.position.count;
      out.res = [window.TERRAIN_SEGS, all().length, all().every(function (m) { return m.geometry.attributes.position.count === g; })];
      await resample(segs); window.updateSlopeOverlay(); window.updateContourLines(); window.toggleSlopeOverlay(); window.toggleContourLines();
      out.end = all().length;
      const before = window.activeExplosions.length; window.triggerExplosion(0, 0, 0); window.triggerExplosion(5, 0, 5);
      for (let i = 0; i < 50 && window.activeExplosions.length < before + 2; i++) await wait(20);
      out.boom = window.activeExplosions.length - before;
      return out;
    });
    check('no overlay is made at the start', r.start === 0, r.start);
    r.each.forEach(function (e) { check('overlay ' + e[0] + ': made on the ground when switched on, gone when switched off, with a picture', e[1] && e[2] && e[3], e); });
    check('an overlay follows a ground of another resolution', r.res[0] === 300 && r.res[1] === 2 && r.res[2], r.res);
    check('none is left behind', r.end === 0, r.end);
    check('an explosion still goes off (two at once, one fetch)', r.boom === 2 && asked.filter(function (u) { return u === 'explosion_sprite_orange_25.png'; }).length === 1, [r.boom]);
    check('no page errors', B.errors.length === 0, B.errors);
  } catch (e) { failed++; console.log('  FAIL  ' + (e.stack || e)); }
  await B.browser.close(); srv.close();
  console.log(failed ? failed + ' of ' + n + ' checks FAILED' : 'All ' + n + ' checks passed.');
  process.exit(failed ? 1 : 0);
})();
