// Looks for the finest three holes of a plate for its list `plans` in arcade-worlds.js: the blueprint's own search (replan) with much more time.
// Prints each set with its worth, best first. Choose sets that differ. Chrome: CHROMIUM_PATH
//     node tools/worlds/plans.js klippkusten-3 [sets] [seconds a set] [water]      (water: shots over water count three times as much;
//                                                                                  or a set where some holes are kept: [[4],[3,148,51,106],[5]])
'use strict';
const C = require('../reference-hole/common.js');
const keep = /^\[/.test(process.argv[5] || '') ? process.argv[5] : null;   // the whole set, a hole that is free as [par]
const tpl = process.argv[2] || 'klippkusten-3', sets = +process.argv[3] || 3, secs = +process.argv[4] || 15;
(async function () {
    const srv = await C.serve(), B = await C.browserPage({ width: 700, height: 900 }), p = B.page;
    p.setDefaultTimeout(120000);
    await p.route(/\/blueprint\.js/, async function (r) {
        const res = await r.fetch(), body = (await res.text()).replace(/const REPLAN = \{[^}]*\}/, 'const REPLAN = { first: ' + secs * 1000 + ', then: 3000, polish: 0, scenic: ' + secs * 1000 + ', tees: 600, pool: 130 }')
            .replace('scenic.plans : []', (keep ? '[' + keep + ']' : '[]') + ' : []').replace('pins ? 0 : 1500', '1500');
        r.fulfill({ response: res, body: body });
    });
    if (process.argv[5] === 'water') await p.route(/\/arcade-worlds\.js/, async function (r) {
        const res = await r.fetch();
        r.fulfill({ response: res, body: (await res.text()).replace('50 * ss(15, 40, carry', '150 * ss(15, 40, carry') });
    });
    await p.goto('http://127.0.0.1:' + srv.address().port + '/arcade.html?autorun=new_build&world=grass&template=' + tpl + '&biome=GLOBAL', { waitUntil: 'load' });
    await p.waitForFunction(function () { return window._levelLoadedAt && window.HoleBlueprint && window.SurroundLand && SurroundLand.active(); }, null, { timeout: 90000 });
    const out = [];
    for (let i = 0; i < sets; i++) out.push(await p.evaluate(async function () {
        const S = function () { return HoleBlueprint.state(); };
        if (S()) HoleBlueprint.close();
        window._bpKeep = null;
        openHoleBlueprint();
        for (let k = 0; k < 900 && (S().busy || S().autoFill); k++) await new Promise(function (r) { setTimeout(r, 100); });
        const f = CourseWorlds.scenic();
        return S().sketches.map(function (s) {
            const w = s.ev.world;
            return { spot: [s.par, Math.round(s.origin.x), Math.round(s.origin.z), Math.round(s.heading * 1800 / Math.PI) / 10, s.seed].concat(s.shape.type ? [s.shape.type] : []), fine: Math.round(f(w.tee, w.aim || w.greenCenter, w.greenCenter, s.ev.carry ? s.ev.carry.back : 0)) };
        });
    }));
    const least = function (o) { return Math.min.apply(null, o.map(function (s) { return s.fine; })); };
    out.sort(function (a, b) { return least(b) - least(a); }).forEach(function (o) { console.log(tpl, JSON.stringify(o.map(function (s) { return s.spot; })) + ',', 'worth ' + o.map(function (s) { return s.fine; }).join(' ')); });
    await B.browser.close(); srv.close(); process.exit(0);
})().catch(function (e) { console.error(e); process.exit(1); });
