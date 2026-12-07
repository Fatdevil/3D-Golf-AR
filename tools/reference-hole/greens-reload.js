// Greens through save and reload: a hole made with Blåkopia (HoleBlueprint) and one with Slumpa hål (generateRandomHole), each built,
// saved as a draft (the POST is caught here, it never reaches a server) and loaded again, both for editing (edit_build) and for play
// (setup). For each step: the green's real surface (a plane fitted to the ground within 6 m of its centre: slope, and how much of it rises
// away from the tee), a sample of the heights (they must be the same after reload), and a 5 m putt across the slope (puttBreakPath: the
// made line must bulge out to the higher side, i.e. the ball breaks downhill). Then the stored reference holes loaded the ordinary way:
// REFHOLE was saved before the blueprint green got its tilt (tiltPct 2 % in the data, flat ground) and must stay flat; REFHOLE2 keeps its tilt.
//   node tools/reference-hole/greens-reload.js
const C = require('./common.js');
const MEASURE = async function () {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  for (let w = 0; w < 150; w++) { const h = window.courseHoles && courseHoles[0]; if (h && h.greenData && h.flag && h.tees && Object.values(h.tees).some(Boolean) && window.getTerrainHeight) break; await wait(200); }
  const h = courseHoles[0], gd = h.greenData; if (!gd) return { error: 'no green' };
  let cx = 0, cz = 0; gd.points.forEach(p => { cx += p.x; cz += p.z; }); cx /= gd.points.length; cz /= gd.points.length;
  let n = 0, sx = 0, sz = 0, sh = 0, sxx = 0, szz = 0, sxh = 0, szh = 0;
  for (let a = -6; a <= 6; a++) for (let b = -6; b <= 6; b++) { const hh = getTerrainHeight(cx + a, cz + b); n++; sx += a; sz += b; sh += hh; sxx += a * a; szz += b * b; sxh += a * hh; szh += b * hh; }
  const gx = (sxh - sx * sh / n) / (sxx - sx * sx / n), gz = (szh - sz * sh / n) / (szz - sz * sz / n);
  const t = h.tees.yellow || Object.values(h.tees).filter(Boolean)[0];
  const tl = Math.hypot(cx - t.x, cz - t.z), up = (gx * (cx - t.x) + gz * (cz - t.z)) / tl;
  // a sample of the surface to compare runs exactly
  const samp = []; for (let a = -6; a <= 6; a += 3) for (let b = -6; b <= 6; b += 3) samp.push(+getTerrainHeight(cx + a, cz + b).toFixed(3));
  // the putt: a ball 5 m from the flag, across the fall line; the made line must curve out to the uphill side
  let putt = null;
  const F = h.flag, g = Math.hypot(gx, gz);
  if (g > 0.002 && typeof window.puttBreakPath === 'function') {
    const dx = -gz / g, dz = gx / g;   // across the slope
    const bx = F.x + dx * 5, bz = F.z + dz * 5;
    const pts = window.puttBreakPath(bx, bz, h), info = window._breakLineInfo || {};
    if (pts) {
      // the point of the path farthest from the straight ball->cup line, and which side of it is higher ground
      const lx = F.x - bx, lz = F.z - bz, ll = Math.hypot(lx, lz);
      let best = 0, bi = 0;
      for (let i = 0; i < pts.length; i += 3) { const d = ((pts[i] - bx) * lz - (pts[i + 2] - bz) * lx) / ll; if (Math.abs(d) > Math.abs(best)) { best = d; bi = i; } }
      const px = pts[bi], pz = pts[bi + 2], tt = ((px - bx) * lx + (pz - bz) * lz) / (ll * ll);
      const qx = bx + lx * tt, qz = bz + lz * tt;   // the straight line's point beside it
      const rise = getTerrainHeight(px, pz) - getTerrainHeight(qx, qz);
      putt = { holed: !!info.holed, aimOffsetDeg: info.aimOffsetDeg, bulgeCm: +(Math.abs(best) * 100).toFixed(1), bulgeSideRiseCm: +(rise * 100).toFixed(2), curvesUphillThenBreaksDown: rise > 0 };
    }
  }
  return { tiltPct: gd.tiltPct, tiltAngle: gd.tiltAngle, slopePct: +(g * 100).toFixed(2), risesAwayFromTeePct: +(up * 100).toFixed(2), samp: samp, putt: putt };
};
async function buildAndSave(mode, base) {
  const B = await C.browserPage({ width: 900, height: 1000 });
  let saved = null;
  await B.ctx.route(/\/api\/courses$/, r => { if (r.request().method() !== 'POST') return r.continue(); saved = r.request().postData(); r.fulfill({ contentType: 'application/json', body: JSON.stringify({ success: true, share_code: 'TST' + mode, edit_code: 'TST' + mode }) }); });
  await B.page.goto(base + '/arcade.html?autorun=new_build', { waitUntil: 'load', timeout: 60000 });
  await B.page.waitForTimeout(7000);
  const built = await B.page.evaluate(async function (mode) {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    window.changeHoleTo(0);
    if (mode === 'BP') {
      window.HoleBlueprint.open(); const S = window.HoleBlueprint.state();
      for (let w = 0; w < 300 && S.busy; w++) await wait(100);
      window._bpLastBuild = null; window.HoleBlueprint.build();
      for (let w = 0; w < 600 && !window._bpLastBuild; w++) await wait(200);
    } else {
      const r = window.generateRandomHole({ par: 4, seed: 4242 });
      if (!r) return { error: 'generate failed', why: window.HoleGenerator.lastFailure() };
    }
    await wait(1500); return 'ok';
  }, mode);
  const before = await B.page.evaluate(MEASURE);
  await B.page.evaluate(() => window.publishCourse({ isDraft: true }));
  for (let w = 0; w < 100 && !saved; w++) await B.page.waitForTimeout(200);
  await B.browser.close();
  return { built, before, saved };
}
async function load(base, code, body, url) {
  const B = await C.browserPage({ width: 900, height: 1000 });
  if (body) await B.ctx.route(new RegExp('/api/courses/' + code + '$'), r => r.fulfill({ contentType: 'application/json', body: body }));
  await B.page.goto(base + url, { waitUntil: 'load', timeout: 60000 });
  await B.page.waitForTimeout(9000);
  const m = await B.page.evaluate(MEASURE);
  m.errors = B.errors.slice(0, 3);
  await B.browser.close(); return m;
}
const same = (a, b) => a && b && a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < 0.01);
(async () => {
  const srv = await C.serve(), base = 'http://127.0.0.1:' + srv.address().port, out = {};
  for (const mode of ['BP', 'RND']) {
    const s = await buildAndSave(mode, base);
    if (!s.saved) { out[mode] = { error: 'not saved', built: s.built, before: s.before }; continue; }
    const body = JSON.stringify(Object.assign(JSON.parse(s.saved), { share_code: 'TST' + mode, edit_code: 'TST' + mode, can_edit: true }));
    const ed = await load(base, 'TST' + mode, body, '/arcade.html?autorun=edit_build&edit=TST' + mode);
    const pl = await load(base, 'TST' + mode, body, '/arcade.html?autorun=setup&course=TST' + mode);
    out[mode] = { before: s.before, afterEdit: ed, afterPlay: pl, surfaceSameEdit: same(s.before.samp, ed.samp), surfaceSamePlay: same(s.before.samp, pl.samp) };
  }
  for (const code of ['REFHOLE', 'REFHOLE2']) {
    const a = await load(base, code, null, '/arcade.html?autorun=setup&course=' + code);
    const b = await load(base, code, null, '/arcade.html?autorun=edit_build&edit=' + code);
    out[code] = { play: a, edit: b, surfaceSame: same(a.samp, b.samp) };
  }
  for (const k in out) for (const v of Object.values(out[k])) if (v && v.samp) delete v.samp;
  console.log(JSON.stringify(out, null, 1)); srv.close();
})();
