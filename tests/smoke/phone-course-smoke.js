/**
 * A course of one's own on a phone, all the way: built in the blueprint with mountains around it, chosen in arcade_mobile_hub.html and played
 * in the full player (arcade.html) with its trees and surroundings, what was chosen in the hub along and no second dialog; a collection goes on
 * to its next plate there; and the simple player (arcade_mobile.html) for a phone that is too slow, chosen under Grafik and remembered.
 * Run: node tests/smoke/phone-course-smoke.js
 *   SHOTS=<dir> also saves pictures      COURSE=<file> plays a course saved before (the body of POST /api/courses) instead of building one
 */
const fs = require('fs');
const C = require('../../tools/reference-hole/common.js');
const T = process.env.CI ? 240000 : 90000, SHOTS = process.env.SHOTS;
let failed = 0;
function check(name, ok, detail) { if (!ok) failed++; console.log((ok ? '  PASS  ' : '  FAIL  ') + name + (detail === undefined ? '' : '  ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)))); }
const shot = function (page, name) { return SHOTS ? page.screenshot({ path: SHOTS + '/phone_' + name + '.png' }) : null; };
const PHONE = { hasTouch: true, isMobile: true, userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36' };
const LUCIDE = 'window.lucide = { createIcons: function () {} };';
const ME = 'http://127.0.0.1:';

async function build(srv) {
  const B = await C.browserPage({ width: 390, height: 700 }), page = B.page;
  let saved = null;
  await B.ctx.route(/\/api\/courses$/, function (r) { if (r.request().method() !== 'POST') return r.continue(); saved = r.request().postData(); r.fulfill({ contentType: 'application/json', body: JSON.stringify({ success: true, share_code: 'MINE', edit_code: 'MINE' }) }); });
  await page.goto(ME + srv.address().port + '/arcade.html?autorun=new_build&world=grass&template=flat&biome=GLOBAL&surround=alps', { waitUntil: 'load', timeout: T });
  await page.waitForFunction(function () { return window._levelLoadedAt && window.HoleBlueprint; }, null, { timeout: T });
  await page.evaluate(async function () {
    const wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
    openHoleBlueprint();
    for (let i = 0; i < 1200; i++) { const s = HoleBlueprint.state(); if (s && !s.busy && !s.autoFill && !s.viewLoading) break; await wait(100); }
    window._bpLastBuild = null; HoleBlueprint.build();
    for (let i = 0; i < 1200 && !window._bpLastBuild; i++) await wait(100);
    await wait(1000); window.publishCourse({ isDraft: true });
  });
  for (let i = 0; i < 240 && !saved; i++) await page.waitForTimeout(250);
  await B.browser.close();
  return saved;
}

// the hub on a phone, with the course and a collection of two plates of it
async function phone(srv, body) {
  const B = await C.browserPage({ width: 390, height: 760 }, PHONE), page = B.page, posted = [];
  const json = function (r, o) { return r.fulfill({ contentType: 'application/json', body: typeof o === 'string' ? o : JSON.stringify(o) }); };
  const col = { id: 'COLMINE', name: 'Min bana', author: 'Kim', type: '6', total_par: 24, plate_versions: { PLATE1: 1, PLATE2: 1 }, plates: [{ plate_code: 'PLATE1', plate_name: 'Ett' }, { plate_code: 'PLATE2', plate_name: 'Två' }] };
  await B.ctx.route(/unpkg\.com\/lucide/, function (r) { return r.fulfill({ contentType: 'application/javascript', body: LUCIDE }); });
  await B.ctx.route(/\/api\//, function (r) {
    const u = new URL(r.request().url()), code = (/^\/api\/courses\/(\w+)$/.exec(u.pathname) || [])[1];
    if (r.request().method() === 'POST') { posted.push(u.pathname); return json(r, { success: true }); }
    if (u.pathname === '/api/courses') return json(r, [{ share_code: 'MINE', name: 'Min alpbana', author: 'Kim', hole_count: 3, total_par: 12, tees: ['red', 'yellow', 'white'], tee_lengths: { red: 800, yellow: 1000, white: 1100 } }]);
    if (u.pathname === '/api/collections') return json(r, [col]);
    if (u.pathname === '/api/collections/COLMINE') return json(r, col);
    if (code) return json(r, JSON.stringify(Object.assign({}, body, { share_code: code })));
    return r.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
  });
  await page.goto(ME + srv.address().port + '/arcade_mobile_hub.html', { waitUntil: 'load', timeout: T });
  await page.evaluate(function () { navTo('view-courses'); });
  return Object.assign(B, { posted: posted });
}
const chosen = function () {
  const shown = function (id) { const e = document.getElementById(id); return !!e && e.offsetParent !== null; };
  return { tee: shown('setup-tee-0'), wind: shown('setup-wind'), gfx: shown('setup-graphics'), on: (document.querySelector('#gfx-choice [aria-pressed="true"]') || {}).dataset.gfx, text: document.getElementById('gfx-text').textContent, sum: document.getElementById('setup-summary').textContent };
};
const inRound = function () { return typeof playState !== 'undefined' && playState === 'ROUND_IDLE' && window._courseLoading === false && window.players && window.players.length > 0 && !!window.players[0].lie; };
// the ball by the flag and a tap: the hole is over
async function holeOut(page) {
  const at = await page.evaluate(function () {
    const h = courseHoles[playingHoleIndex], x = h.flag.x + 0.3, z = h.flag.z;
    window.players.forEach(function (p) { p.lie = { x: x, y: getTerrainHeight(x, z) + 0.0213, z: z }; });
    window.switchTurnTo(0);
    return playingHoleIndex;
  });
  for (let k = 0; k < 6; k++) {
    await page.waitForFunction(function (i) { return playingHoleIndex !== i || window.players.every(function (p) { return p.holedOut; }) || (!window.ballLocked && !window.isBallFlying()); }, at, { timeout: T });
    const done = await page.evaluate(function (i) {
      if (playingHoleIndex !== i || window.players.every(function (p) { return p.holedOut; })) return true;
      window.triggerRealShot({ ballSpeedMph: 2, launchAngleDeg: 0, totalSpinRpm: 0, spinAxisDeg: 0, azimDeg: 0, isLiveData: true }); return false;
    }, at);
    if (done) return;
    await page.waitForTimeout(700);
  }
}

(async function () {
  const srv = await C.serve();
  let B = null;
  try {
    const saved = process.env.COURSE ? fs.readFileSync(process.env.COURSE, 'utf8') : await build(srv);
    check('a course is built in the blueprint and saved', !!saved && JSON.parse(saved).holes.filter(function (h) { return h && h.flag; }).length === 3);
    const body = JSON.parse(saved);

    const single = async function () {
      const B = await phone(srv, body), page = B.page;
      try {
        await page.click('[data-course="MINE"]', { timeout: T });
        await page.click('#main-action-btn');
        const f = await page.evaluate(chosen);
        check('hub: a course of one\'s own asks for the tee and the wind too, and the graphics are full', f.tee && f.wind && f.gfx && f.on === 'full' && /omgivning/.test(f.text), f);
        await page.click('#setup-count [data-v="2"]');
        await page.fill('#setup-name-0', 'Anna');
        await page.fill('#setup-name-1', 'Bo');
        await page.click('#setup-wind [data-v="1"]');
        await page.evaluate(function () { document.getElementById('setup-graphics').scrollIntoView(); });
        await shot(page, 'hub');
        await page.click('#main-action-btn');
        await page.waitForURL(/\/arcade\.html\?/, { timeout: T, waitUntil: 'commit' });
        await page.waitForFunction(inRound, null, { timeout: T });
        const r = await page.evaluate(function () { return { dialog: getComputedStyle(document.getElementById('settings-modal')).display, players: players.map(function (p) { return p.name; }).join(), wind: matchSettings.windStrength, back: document.getElementById('btn-home').getAttribute('href') }; });
        check('the round starts in the full player with the players and the wind, without a second dialog', r.dialog === 'none' && r.players === 'Anna,Bo' && r.wind === 1, r);
        const o = await page.evaluate(function () {
          document.getElementById('pb-name').innerText = 'Alexandra Testarsson-Bana';
          document.getElementById('pb-score').innerText = '+12';
          const b = document.getElementById('hamburger-btn').getBoundingClientRect(), side = document.getElementById('pb-side').getBoundingClientRect(), t = document.getElementById('pb-score').getBoundingClientRect(), n = document.getElementById('pb-name').getBoundingClientRect();
          return { gap: Math.round(b.left - side.right), inside: t.left >= side.left && t.right <= side.right, name: n.right <= side.left };
        });
        check('the score beside a long name is not under the menu button', o.gap >= 4 && o.inside && o.name, o);
        await page.evaluate(function () { document.getElementById('pb-name').innerText = 'Anna'; document.getElementById('pb-score').innerText = 'E'; });
        const seen = await page.waitForFunction(function () { return window.Backdrop && (Backdrop.rangesOn(null).length === 4 || surroundConfig.set !== 'alps') && window.SurroundVeg && (SurroundVeg.count() > 0 || surroundConfig.set === 'links') && (window.placedTrees || []).length > 0; }, null, { timeout: T }).then(function () { return true; }, function () { return false; });
        const w = await page.evaluate(function () { return { ranges: Backdrop.rangesOn(null).length, set: surroundConfig.set, trees: (window.placedTrees || []).length, forest: SurroundVeg.count() }; });
        check('the mountains around it stand there, the forest and the trees along the holes', seen && (w.set === 'alps' || !!process.env.COURSE), w);
        await page.waitForTimeout(3000);
        await shot(page, 'tee');
        const at = await page.evaluate(function () { window.camFollowMode = 'AUTO'; const b = ballMesh.position; window.__n = players[0].strokes; window.triggerRealShot({ ballSpeedMph: 120, launchAngleDeg: 16, totalSpinRpm: 4000, spinAxisDeg: 0, azimDeg: 0, isLiveData: true }); return { x: b.x, z: b.z }; });
        if (SHOTS) { await page.waitForTimeout(2500); await shot(page, 'flight'); }
        await page.waitForFunction(function () { if (window.isBallFlying()) window.skipFlight(); return players[0].strokes > __n && !window.isBallFlying(); }, null, { timeout: T, polling: 300 });
        const m = await page.evaluate(function (a) { const l = players[0].lie; return Math.round(Math.hypot(l.x - a.x, l.z - a.z)); }, at);
        check('a shot off the tee flies', m > 80, m + ' m');
        await page.waitForTimeout(3000);
        await shot(page, 'after');
        // mulligan, rehit and unplayable: SWING covered the button that opens them, and it opened nothing
        await page.waitForFunction(function () { return playState === 'ROUND_IDLE' && document.getElementById('btn-actions').offsetParent; }, null, { timeout: T });
        const over = function (id) { return page.evaluate(function (id) { const e = document.getElementById(id), r = e.getBoundingClientRect(), t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return r.width > 0 && !!t && e.contains(t); }, id); };
        const open = await over('btn-actions'); await page.evaluate(function () { document.getElementById('btn-actions').click(); }); await page.waitForTimeout(400);
        check('after a shot the mulligan can be taken: nothing lies over its button, and the menu opens', open && await over('btn-mulligan'), { open: open });
        await page.evaluate(function () { document.getElementById('btn-actions').click(); startLateralDrop({ x: ballMesh.position.x, z: ballMesh.position.z }, 'T', 'T', {}); }); await page.waitForTimeout(400);
        check('a drop can be confirmed and called off', await over('btn-confirm-drop') && await over('btn-cancel-drop'));
        await page.evaluate(function () { cancelPendingDrop(); });
      } catch (e) { check('a single course: ran without an exception', false, e.message.split('\n')[0]); }
      check('a single course: no page errors', B.errors.length === 0, B.errors.slice(0, 3));
      await B.browser.close();
    };

    const whole = async function () {
      const B = await phone(srv, body), page = B.page;
      try {
        await page.click('[data-collection="COLMINE"]', { timeout: T });
        await page.click('#main-action-btn');
        await page.fill('#setup-name-0', 'Anna');
        await page.click('#setup-style [data-v="quick"]');
        await page.click('#main-action-btn');
        await page.waitForURL(/\/arcade\.html\?.*course=PLATE1.*collection=COLMINE.*plate=0/, { timeout: T, waitUntil: 'commit' });
        await page.waitForFunction(inRound, null, { timeout: T });
        for (let i = 0; i < 3; i++) {
          await page.waitForFunction(function (n) { return playingHoleIndex === n && playState === 'ROUND_IDLE' && !window.ballLocked; }, i, { timeout: T });
          await holeOut(page);
        }
        await page.waitForURL(/\/arcade\.html\?.*course=PLATE2.*plate=1/, { timeout: T, waitUntil: 'commit' });
        await page.waitForFunction(inRound, null, { timeout: T });
        const r = await page.evaluate(function () { return { players: players.map(function (p) { return p.name; }).join(), putt: matchSettings.autoPutt, dialog: getComputedStyle(document.getElementById('settings-modal')).display, before: JSON.parse(sessionStorage.getItem('collection_scores_COLMINE') || '[]').length, sum: JSON.parse(sessionStorage.getItem('collection_scores_COLMINE') || '[]').reduce(function (n, a) { return n + a.plateScores[0].scores.reduce(function (m, v, i) { return v > 0 ? m + v - a.platePars[i] : m; }, 0); }, 0), banner: document.getElementById('pb-score').innerText }; });
        check('a course of several plates goes on to the next one in the full player, with its player, rules and scores', r.players === 'Anna' && r.putt === 'TOUR_PRO' && r.dialog === 'none' && r.before === 1, r);
        check('and the banner goes on from the score of the plates before', r.sum !== 0 && parseInt(r.banner, 10) === r.sum, r);
      } catch (e) { check('a collection: ran without an exception', false, e.message.split('\n')[0]); }
      check('a collection: no page errors', B.errors.length === 0, B.errors.slice(0, 3));
      await B.browser.close();
    };

    const simple = async function () {
      const B = await phone(srv, body), page = B.page;
      try {
        await page.click('[data-course="MINE"]', { timeout: T });
        await page.click('#main-action-btn');
        await page.fill('#setup-name-0', 'Anna');
        await page.click('#gfx-choice [data-gfx="simple"]');
        const f = await page.evaluate(chosen), name = await page.inputValue('#setup-name-0');
        check('simple graphics: the form asks only what the simple player does, and keeps the names', f.on === 'simple' && !f.tee && !f.wind && name === 'Anna' && !/vind/.test(f.sum), f);
        await page.reload({ waitUntil: 'load' });
        await page.evaluate(function () { navTo('view-courses'); });
        await page.click('[data-course="MINE"]', { timeout: T });
        await page.click('#main-action-btn');
        await page.fill('#setup-name-0', 'Anna');
        const g = await page.evaluate(chosen);
        check('it is remembered on the phone', g.on === 'simple' && !g.wind, g);
        await page.click('#main-action-btn');
        await page.waitForURL(/\/arcade_mobile\.html\?course=MINE$/, { timeout: T, waitUntil: 'commit' });
        await page.waitForFunction(function () { return window._terrainChunks && window.GolfEngine && document.body.innerText.indexOf('Anna') >= 0; }, null, { timeout: T });
        check('and the round opens in the simple player', /arcade_mobile\.html/.test(page.url()));
      } catch (e) { check('the simple player: ran without an exception', false, e.message.split('\n')[0]); }
      check('the simple player: no page errors', B.errors.length === 0, B.errors.slice(0, 3));
      await B.browser.close();
    };
    await Promise.all([single(), whole(), simple()]);
  } catch (e) { check('ran without an exception', false, e.message.split('\n').slice(0, 2).join(' | ')); }
  srv.close();
  console.log(failed ? '\n' + failed + ' check(s) failed' : '\nAll phone course checks passed');
  process.exit(failed ? 1 : 0);
})();
