/**
 * Each nature's own sky in the real page (arcade-nature-air.js): a course planned on the map (norrmjole-min, the north) is built and gets its
 * nature's air and clouds, the quick draft keeps them when it is opened again, a draft from before the name was saved is told by its trees,
 * winter dress goes first, and the sun is seen where its light comes from, melting into the sky.
 * Run: node tests/smoke/nature-air-smoke.js
 */
const C = require('../../tools/reference-hole/common.js');
let failed = 0, n = 0;
function check(name, ok, detail) { n++; if (!ok) failed++; console.log((ok ? '  PASS  ' : '  FAIL  ') + name + (ok || detail === undefined ? '' : '  ' + JSON.stringify(detail))); }
(async function () {
  const srv = await C.serve(), B = await C.browserPage({ width: 640, height: 400 }), base = 'http://127.0.0.1:' + srv.address().port + '/arcade.html?';
  const look = function (p, hour, biome) { return p.evaluate(function (a) {
    if (a[1]) window.changeBiome(a[1]);
    window.setTimeOfDay(a[0]);
    const s = window.G.sunMesh, d = window.G.dirLight.userData.sunDir, el = function (v) { return Math.asin(v.y / v.length()) * 180 / Math.PI; }, f = window.G.scene.fog;
    return { nature: window.NatureAir.get(), drawn: window.NatureAir.name(), clouds: window.Clouds.count(), fog: f.color.getHexString(), sun: +el(s.position).toFixed(1), light: +el(d).toFixed(1), soft: s.isSprite === true && window.sunGlow.isSprite === true && !!s.material.map && s.visible, gain: +window.toonLightUniforms.uToonLit.value.w.toFixed(2) };
  }, [hour, biome]); };
  const open = async function (q, ready) { const p = await B.ctx.newPage(); p.setDefaultTimeout(120000); p.on('pageerror', function (e) { B.errors.push(String(e.message)); }); await p.goto(base + q, { waitUntil: 'load' }); await p.waitForFunction(ready); return p; };
  const reopened = function () { return window._levelLoadedAt && window._courseLoading !== true && window.Clouds && window.G && window.G.sunMesh && (window.placedTrees || []).length > 100; };
  try {
    await B.page.close();
    let p = await open('autorun=new_build&world=grass&biome=GLOBAL&osm=norrmjole-min&osm_plate=1', function () { return window._osmImportSummary || window._osmImportError; });
    const built = await look(p, 12), late = await look(p, 17);
    check('a course planned on the map gets its nature\'s sky', built.nature === 'norden' && built.drawn === 'norden' && built.clouds === 20, built);
    check('the sun is a soft picture, seen where its light comes from', built.soft && Math.abs(built.sun - built.light) < 0.6 && late.soft && Math.abs(late.sun - late.light) < 0.6, [built, late]);
    const sav = await p.evaluate(function () { window.NatureAir.set('savann'); }).then(function () { return look(p, 17); });
    check('on the savanna it stands at the horizon at 17, and the light with it', sav.sun > 3 && sav.sun < 7 && Math.abs(sav.sun - sav.light) < 1 && late.sun > 8 && sav.gain > late.gain, [sav, late]);
    const win = await look(p, 12, 'WINTER'); await p.evaluate(function () { window.NatureAir.set('norden'); }); const back = await look(p, 12, 'GLOBAL');
    check('winter dress has winter\'s sky, and the summer its nature\'s again', win.drawn === '' && win.clouds === 25 && win.fog !== built.fog && back.fog === built.fog && back.clouds === 20, [win, back]);
    const kept = await p.evaluate(async function () { await window.saveLevel(true, true); const d = await window.ArcadeStorage.loadFullDraft('quick_draft'); return { nature: d.theme_data.nature, trees: (d.trees || []).length }; });
    check('the quick draft has its name', kept.nature === 'norden' && kept.trees > 100, kept);
    await p.close();
    p = await open('autorun=edit_build', reopened);
    const again = await look(p, 12);
    check('opened again it has the same sky', again.nature === 'norden' && again.fog === built.fog && again.clouds === built.clouds, [again, built]);
    // as a course saved before the name was: without it, and with the savanna's tree here and there
    await p.evaluate(async function () {
      await window.saveLevel(true, true);
      const d = await window.ArcadeStorage.loadFullDraft('quick_draft'); delete d.theme_data.nature;
      d.trees.slice(0, 40).forEach(function (t) { t.type = 'toon_acacia'; });
      window.saveLevel = function () { }; await window.ArcadeStorage.saveFullDraft('quick_draft', d);
    });
    await p.close();
    p = await open('autorun=edit_build', reopened);
    const old = await look(p, 12);
    check('an older course is told by its trees', old.nature === 'savann' && old.clouds === 15, old);
    // the next plate of a collection starts in the surroundings of such a course (collection-build.js inheritFrom)
    const next = await p.evaluate(function () {
      const N = window.NatureAir, CB = window.CollectionBuild, src = { theme_data: { biomeId: 'GLOBAL', mapSource: { kind: 'osm', planned: true } }, holes: [], trees: [{ type: 'toon_acacia', x: 0, z: 0 }] };
      N.set(null); const took = CB.inheritFrom(src), on = N.name(); CB.revertInherit();
      return { took: took && took.nature, on: on, back: N.get(), none: CB.inheritFrom({ theme_data: { biomeId: 'GLOBAL' }, holes: [], trees: [{ type: 'toon_acacia', x: 0, z: 0 }] }), still: N.get() };
    });
    check('the next plate of a collection takes over its sky, and gives it back; a plate without a nature gives none', next.took === true && next.on === 'savann' && next.back === null && next.still === null, next);
    await p.close();
    check('no page errors', B.errors.length === 0, B.errors);
  } catch (e) { failed++; console.log('  FAIL  ' + (e.stack || e)); }
  await B.browser.close(); srv.close();
  console.log(failed ? failed + ' of ' + n + ' checks FAILED' : 'All ' + n + ' checks passed.');
  process.exit(failed ? 1 : 0);
})();
