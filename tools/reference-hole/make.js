// Makes the reference hole for judging the painted style: a par 4 from the Smart Builder's blueprint map with a fixed seed, the cartoon
// oak as a character tree beside the line of play, saved as a draft and written to reference-hole.json.gz (the save is caught here, it
// never reaches a server). Run once; shoot.js photographs and measures it.
//   node tools/reference-hole/make.js [seed]
const fs = require('fs');
const zlib = require('zlib');
const C = require('./common.js');

(async function () {
  const seed = parseInt(process.argv[2], 10) || 20261206;
  const srv = await C.serve();
  const base = 'http://127.0.0.1:' + srv.address().port;
  const B = await C.browserPage({ width: 900, height: 1000 });
  let saved = null;
  await B.ctx.route(/\/api\/courses$/, function (r) {
    if (r.request().method() !== 'POST') return r.continue();
    saved = r.request().postData();
    r.fulfill({ contentType: 'application/json', body: JSON.stringify({ success: true, share_code: 'REFHOLE', edit_code: 'REFHOLE' }) });
  });
  await B.page.goto(base + '/arcade.html?autorun=new_build', { waitUntil: 'load', timeout: 60000 });
  await B.page.waitForTimeout(7000);
  const info = await B.page.evaluate(async function (seed) {
    const wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
    (function (s) {
      let a = s >>> 0;
      Math.random = function () { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    })(seed);
    window.changeHoleTo(0);
    window.HoleBlueprint.open();
    const S = window.HoleBlueprint.state();
    for (let w = 0; w < 300 && S.busy; w++) await wait(100);
    const sk = S.sketches[0];
    if (!sk || !sk.ev || !sk.ev.ok) return { error: 'no good spot', sk: !!sk };
    window._bpLastBuild = null;
    window.HoleBlueprint.build();
    for (let w = 0; w < 600 && !window._bpLastBuild; w++) await wait(200);
    await wait(1500);
    const h = courseHoles[0];
    const tee = h.tees.yellow || h.tees.white || Object.values(h.tees).filter(Boolean)[0];
    const flag = h.flag;
    // the character tree: 55 % of the way to the green, 16 m to the side of the line
    const dx = flag.x - tee.x, dz = flag.z - tee.z, L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L;
    const tx = tee.x + dx * 0.55 - uz * 16, tz = tee.z + dz * 0.55 + ux * 16;
    window.placedTrees.push({ type: 'toon_oak', x: tx, z: tz, y: window.getTerrainHeight(tx, tz), scale: 1, rot: 0.4 });
    await new Promise(function (r) { window.loadAsset('toon_oak', r); setTimeout(r, 30000); });
    window.PlacedObjects.rebuild('toon_oak');
    document.getElementById('course-name-input').value = 'Referenshål';
    return { par: h.par, tee: tee, flag: flag, length: Math.round(L), bunkers: (h.bunkers || []).length, fairways: (h.fairways || []).length, tree: { x: tx, z: tz } };
  }, seed);
  console.log(JSON.stringify(info));
  if (info.error) { await B.browser.close(); srv.close(); process.exit(1); }
  await B.page.evaluate(function () { return window.publishCourse({ isDraft: true }); });
  for (let w = 0; w < 100 && !saved; w++) await B.page.waitForTimeout(200);
  if (!saved) { console.error('nothing saved'); process.exit(1); }
  const course = JSON.parse(saved);
  course.share_code = 'REFHOLE'; course.edit_code = 'REFHOLE'; course.can_edit = true; course.is_draft = true;
  course.cover_image = null;
  course._reference = { seed: seed, made: new Date().toISOString().slice(0, 10), info: info };
  fs.writeFileSync(C.HOLE, zlib.gzipSync(JSON.stringify(course), { level: 9 }));
  console.log('wrote', C.HOLE, Math.round(fs.statSync(C.HOLE).size / 1024) + ' kB', 'errors', JSON.stringify(B.errors.slice(0, 5)));
  await B.browser.close(); srv.close();
})();
