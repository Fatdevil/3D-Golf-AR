// The ready-made worlds (arcade-worlds.js): each published version keeps its ground for ever (a course is only saved with the name of the
// world), the plates are one ground where they meet, a plate and the land made round it are the same world, and what is saved is checked.
const assert = require('assert'), fs = require('fs'), path = require('path');
global.window = global;
require('../arcade-plates.js');
const K = global.PlateKit, CW = require('../arcade-worlds.js');
let n = 0;
function test(name, fn) { fn(); n++; console.log('  ok  ' + name); }

// a number for the ground of a world: heights to 1 cm and kinds in a grid over all six plates and the land outside
function print(id, v) {
    const W = CW._world(id, v);
    let h = 2166136261 >>> 0;
    const add = function (s) { for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } };
    for (let Y = -900; Y <= 900; Y += 37) for (let X = -1100; X <= 1100; X += 41) add((Math.round(W.height(X, Y) * 100) || 0) + W.kind(X, Y) + Math.round(W.forest(X, Y) * 20) + ';');
    return h;
}
// NEVER change a number here for a world that is out: courses lie on that ground. A changed world is a new version (MAKE, LIST v), beside the old one
const PRINTS = { 'klippkusten@1': 3910459690 };
test('a published world never changes', function () {
    Object.keys(PRINTS).forEach(function (k) { const p = k.split('@'); assert.strictEqual(print(p[0], +p[1]), PRINTS[k], k + ' is not the ground it was'); });
    CW.LIST.forEach(function (w) { assert.ok(PRINTS[w.id + '@' + w.v], w.id + '@' + w.v + ' has no print here'); });
});
test('the plates meet: the last metre of one is the first of the next', function () {
    const a = K.build('klippkusten-2', 'grass'), b = K.build('klippkusten-3', 'grass');
    for (let y = -300; y <= 300; y += 5) assert.ok(Math.abs(a.height(300, y) - b.height(-300, y)) < 1e-6, 'a step at y ' + y);
});
test('the land round a plate is the same ground as the plate beside it', function () {
    const L = CW.land(CW.recipe('klippkusten-2')), b = K.build('klippkusten-3', 'grass');
    for (let y = -280; y <= 280; y += 40) for (let x = -280; x <= 280; x += 40) {
        const h = b.height(x, y);
        if (h > 0) assert.ok(Math.abs(L.height(x + 600, -y) - h) < 1e-6, x + ',' + y + ': ' + h);
        else assert.ok(L.height(x + 600, -y) <= 0.01, 'the sea stands above ' + x + ',' + y);
    }
});
test('only the plates that are ready can be built, and the next one is suggested', function () {
    const w = CW.get('klippkusten');
    w.plates.forEach(function (p) {
        assert.strictEqual(!!CW.plate('klippkusten-' + p.n), !!p.ready);
        if (p.ready) assert.ok(fs.existsSync(path.join(__dirname, '../plates/klippkusten-' + p.n + '.webp')), 'no picture of plate ' + p.n);
    });
    assert.strictEqual(CW.next(w, 2).n, 3);
    assert.strictEqual(CW.next(w, 3), null);
});
test('a plate has room to play on: dry ground that is not too steep', function () {
    ['klippkusten-2', 'klippkusten-3'].forEach(function (t) {
        const p = K.build(t, 'grass');
        let good = 0, all = 0;
        for (let y = -280; y <= 280; y += 10) for (let x = -280; x <= 280; x += 10) {
            all++;
            if (p.height(x, y) > 0.5 && Math.hypot(p.height(x + 5, y) - p.height(x - 5, y), p.height(x, y + 5) - p.height(x, y - 5)) / 10 < 0.2) good++;
        }
        assert.ok(good / all > 0.45, t + ': only ' + Math.round(100 * good / all) + ' %');
    });
});
// THE REVIEW: no plate is ready before it looks good from the tee (from the air a cliff is grand, from the grass on top of it nobody sees it)
test('every plate that is ready has three tees with a fine view, and sets of holes to suggest', function () {
    CW.LIST.forEach(function (w) {
        w.plates.filter(function (p) { return p.ready; }).forEach(function (p) {
            const t = w.id + '-' + p.n, r = CW.review(t, 1000);
            assert.ok(r.flat > 0.45, t + ': only ' + Math.round(100 * r.flat) + ' % to play on');
            assert.ok(r.best.length === 3 && r.best.every(function (b) { return b.fine > 0.55; }), t + ': the finest tees ' + JSON.stringify(r.best));
            assert.ok(p.plans.length >= 3, t + ': too few sets of holes');
            p.plans.forEach(function (set) {
                assert.deepStrictEqual(set.map(function (h) { return h[0]; }), [4, 3, 5]);
                assert.ok(set.every(function (h) { return h.length >= 5 && Math.abs(h[1]) < 275 && Math.abs(h[2]) < 275; }), t + ': ' + JSON.stringify(set));
            });
        });
    });
});
test('what a course saved is checked before it is used', function () {
    const ok = { kind: 'world', world: 'klippkusten', plate: 3, v: 1 };
    assert.deepStrictEqual(CW.clean(ok), ok);
    assert.deepStrictEqual(CW.clean(Object.assign({ more: 1 }, ok)), ok);
    [null, 'x', {}, { kind: 'links' }, Object.assign({}, ok, { world: '__proto__' }), Object.assign({}, ok, { world: {} }), Object.assign({}, ok, { plate: 7 }), Object.assign({}, ok, { plate: 'a' }), Object.assign({}, ok, { v: 99 })]
        .forEach(function (l) { assert.strictEqual(CW.clean(l), null, JSON.stringify(l)); });
    assert.strictEqual(CW.parse('klippkusten-7'), null);
    assert.strictEqual(CW.parse('coastal'), null);
});
test('the open course: its place, and how fine a hole is: what is seen from the tee, a green by the sea, a shot over water', function () {
    global.surroundConfig = { land: CW.recipe('klippkusten-3') };
    assert.strictEqual(CW.here().plate.n, 3);
    const W = CW._world('klippkusten', 1), at = CW.here().plate;
    global.getTerrainHeight = function (x, z) { return W.height(at.x + x, at.y - z); };
    const s = CW.scenic(), bay = { x: 39, z: 190 }, over = { x: 120, z: 40 }, inland = { x: -200, z: 60 }, south = { x: -200, z: 200 };
    const v = s(bay, over, over, 80);
    assert.ok(v > 120 && s(bay, over, over, 0) < v - 40, 'over the bay: ' + v);
    assert.ok(s(inland, south, south, 0) < 40, 'a dull hole: ' + s(inland, south, south, 0));
    assert.strictEqual(s.plans, at.plans);
    delete global.getTerrainHeight;
    global.surroundConfig = { land: { kind: 'links', seed: 1, v: 1 } };
    assert.strictEqual(CW.here(), null);
    assert.strictEqual(CW.scenic(), null);
    assert.strictEqual(CW.locked(), false);
});
test('a plate of a world is known on the scorecard of a collection, for the page of the next plate', function () {
    const card = require('../collections-core.js').courseCard(18, [{ share_code: 'ABC123', holes: [{ par: 4, surroundConfig: { land: CW.recipe('klippkusten-2') } }] }, { share_code: 'DEF456', holes: [{ par: 4, surroundConfig: { land: { kind: 'world', world: '"><x', plate: 1 } } }] }]);
    assert.strictEqual(card.plates[0].place, 'klippkusten-2');
    assert.strictEqual(card.plates[1].place, undefined);
});
console.log(n + ' tests passed');
if (process.env.PRINT) CW.LIST.forEach(function (w) { console.log(w.id + '@' + w.v, print(w.id, w.v)); });
