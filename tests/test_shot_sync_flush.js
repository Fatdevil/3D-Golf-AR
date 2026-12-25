// shot-sync.js in a stand-in page: when the outbox is sent. A shot booked while an earlier run only waits for the bag was handed that
// run's promise and stayed behind until the 60 s timer (and that timer skipped its turn as long as the bag was awaited).
//   node tests/test_shot_sync_flush.js [path to shot-sync.js]
let failed = 0;
const check = function (name, ok, detail) { console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (ok ? '' : '  ' + JSON.stringify(detail))); if (!ok) failed++; };
const wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
const m = new Map([['golf_os_device_id', 'device-1'], ['golf_shot_legacy_v1', '1']]);
global.window = global;
global.document = {};
global.dispatchEvent = function () {};
global.localStorage = {
    getItem: function (k) { return m.has(k) ? m.get(k) : null; }, setItem: function (k, v) { m.set(k, String(v)); }, removeItem: function (k) { m.delete(k); },
    key: function (i) { return Array.from(m.keys())[i]; }, get length() { return m.size; }
};
let shown = null;
global.PlayerBag = { replace: function (shots) { shown = shots; }, entryOf: function (s) { return { t: s.t, club: s.club }; }, trim: function (list) { return list; } };
// every request waits until the test answers it
let asked = [];
global.fetch = function (url, o) { return new Promise(function (r) { asked.push({ url: url, body: o && o.body ? JSON.parse(o.body) : null, answer: function (status, json) { r({ ok: status === 200, status: status, json: function () { return Promise.resolve(json); } }); } }); }); };
const of = function (part) { return asked.filter(function (a) { return a.url.indexOf(part) >= 0; }); };
const S = require(process.argv[2] || '../shot-sync.js');
const shot = function (t) { return { t: t, cid: 'c' + t, club: '7i', carry: 150 }; };

(async function () {
    S.flush();                         // the page opens with an empty outbox: only the bag is asked for, and its answer takes its time
    await wait(10);
    check('en tom utkorg frågar bara efter bagen', of('/api/bag').length === 1 && !of('/shots/sync').length, asked);
    S.enqueue(shot(1000));
    await wait(150);
    check('ett slag som slås medan bagen är på väg skickas direkt', of('/shots/sync').length === 1 && of('/shots/sync')[0].body.shots[0].cid === 'c1000', asked.map(function (a) { return a.url; }));

    const first = of('/shots/sync')[0];
    if (first) {
        let same = 0;
        S.flush().then(function () { same++; });
        await wait(10);
        check('medan utkorgen skickas startar ingen andra sändning', of('/shots/sync').length === 1 && same === 0, asked.length);
        first.answer(401, {});
        await wait(10);
        check('servern nekar: slaget ligger kvar, och den som väntade får svar', S.status().blocked === true && S.pending() === 1 && same === 1, S.status());
    }

    // two bags on their way, the newer answered first: the older one must not take its place
    asked = [];
    const a = S.refreshBag(), b = S.refreshBag(), bags = of('/api/bag');
    bags[1].answer(200, { shots: [{ cid: 'old', t: 1, club: 'PW' }, { cid: 'new', t: 2, club: 'Dr' }] });
    await b;
    bags[0].answer(200, { shots: [{ cid: 'old', t: 1, club: 'PW' }] });
    await a;
    check('ett äldre svar om bagen skriver inte över ett nyare', !!shown && shown.some(function (e) { return e.club === 'Dr'; }), shown);
    console.log(failed ? failed + ' failed' : 'Shot sync flush: all checks passed');
    process.exit(failed ? 1 : 0);
})();
