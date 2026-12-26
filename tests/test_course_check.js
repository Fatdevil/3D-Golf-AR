/**
 * The course check (course-check.js) without a browser: the rules, on a made-up course where one thing at a time is wrong.
 * In the publish dialog, on a real page: npm run smoke:tools, part 4. Run: node tests/test_course_check.js
 */
const C = require('../course-check.js').core;
let failed = 0;
function check(name, ok, detail) { console.log((ok ? 'PASS  ' : '❌ FAIL  ') + name + (ok ? '' : '  ' + JSON.stringify(detail))); if (!ok) failed++; }

// three holes side by side, 350 m par 4s, 100 m apart; flat, fairway everywhere but round the flags
const course = function () {
  return [-150, 0, 150].map(function (x) { return { par: 4, tees: { yellow: { x: x, z: 170 }, white: { x: x, z: 178 } }, flag: { x: x, z: -172 }, aimPoint: { x: x, z: -40 } }; });
};
const world = function (o) {
  return Object.assign({
    range: false, half: 300, number: function (i) { return i + 1; }, height: function () { return 0; }, water: function () { return false; }, slope: function () { return 0; },
    type: function (x, z) { return z < -155 ? 'GREEN' : 'FAIRWAY'; }, cupAt: function () { return 'OK'; }, pin: function () { return { level: 'OK' }; }, hit: function () { return false; }
  }, o);
};
const run = function (edit, o) { const h = course(); if (edit) edit(h); return C.check(h, world(o)); };
const ids = function (l) { return l.map(function (i) { return i.level + ' ' + (i.hole + 1) + ' ' + i.id; }).join('|'); };
const only = function (name, want, edit, o) { const l = run(edit, o); check(name, ids(l) === want, ids(l)); return l; };
const box = function (x0, x1, z0, z1) { return function (x, z) { return x >= x0 && x <= x1 && z >= z0 && z <= z1; }; };

console.log('1. Det som stoppar publiceringen');
only('en hel bana har inget att anmärka på', '');
only('tomma hål efter det första räknas inte', '', function (h) { h[1] = { tees: {} }; h[2] = { tees: {} }; });
only('ett tomt första hål stoppar', 'stop 1 first', function (h) { h[0] = { tees: {} }; });
only('en tee utan flagga och en flagga utan tee stoppar', 'stop 2 no-flag|stop 3 no-tee', function (h) { h[1].flag = null; h[2].tees = {}; });
const order = only('tee i fel ordning stoppar', 'stop 1 tee-order', function (h) { h[0].tees.red = { x: -150, z: 185 }; });
check('... och säger vilka och hur långt, på båda språken', order[0].sv === 'Röd tee (357 m) ligger längre från flaggan än gul (342 m)' && order[0].en === 'Red tee (357 m) is further from the flag than yellow (342 m)', order[0]);
check('en range har greener att sikta på, inga hål: inget stoppar den och den får inga spelråd', ids(run(function (h) { h[0].tees = { range: { x: 0, z: 200 } }; h[1].tees = {}; h[2] = { tees: {} }; }, { range: true })) === '');

console.log('2. Flaggan');
only('utanför banan', 'bad 1 flag-out', function (h) { h[0].flag.z = -301; h[0].tees = { yellow: { x: -150, z: 120 } }; });
only('i vatten', 'bad 2 flag-water', null, { water: box(-5, 5, -177, -167) });
only('utanför greenen', 'bad 3 flag-off', null, { cupAt: function (h) { return h.flag.x === 150 ? 'OUT' : 'OK'; } });
only('utan byggd green räknas ytan under flaggan', 'bad 1 flag-off', null, { cupAt: function () { return null; }, type: function (x, z) { return z < -155 && x > -100 ? 'GREEN' : 'FAIRWAY'; } });
only('för brant och svår', 'bad 1 flag-steep|look 2 flag-hard', null, { pin: function (h) { return { level: h.flag.x < 0 ? 'NO_REST' : h.flag.x > 0 ? 'OK' : 'STEEP' }; } });
only('ett objekt intill', 'look 1 flag-object', null, { hit: box(-149.5, -147, -173, -171) });

console.log('3. Tee');
const wet = only('i vatten: en rad för båda', 'bad 1 tee-water', null, { water: box(-160, -140, 165, 185) });
check('... med namnen', wet[0].sv === 'Gul och vit tee står i vatten' && wet[0].en === 'Yellow and white tees stand in water', wet[0]);
only('utanför banan', 'bad 1 tee-out', function (h) { h[0].tees.black = { x: -150, z: 305 }; h[0].par = 5; });
only('lutar', 'look 2 tee-slope', null, { slope: function (x, z) { return Math.abs(x) < 5 && z > 160 ? 6 : 0; } });
// a tree 20 m in front of the yellow tee, 4 m wide and 12 m tall: the ball is about 4 m up there
only('ett träd framför', 'look 1 tee-blocked', null, { hit: function (x, z, over) { return Math.hypot(x + 150, z - 150) < 2 && over < 12; } });
only('ett träd bredvid är inte i vägen', '', null, { hit: function (x, z, over) { return Math.hypot(x + 156, z - 150) < 2 && over < 12; } });
only('en låg buske framför är inte i vägen', '', null, { hit: function (x, z, over) { return Math.hypot(x + 150, z - 150) < 2 && over < 1.5; } });
only('en brant framför', 'look 3 tee-hill', null, { height: function (x, z) { return x > 100 && z < 150 && z > 100 ? 12 : 0; } });

console.log('4. Vägen till greenen');
const len = only('längden mot par', 'look 1 length|look 2 length', function (h) { h[0].par = 3; h[1].par = 5; });
check('... åt rätt håll', /^350 m är långt för ett par 3$/.test(len[0].sv) && /^350 m is short for a par 5$/.test(len[1].en), len);
check('banans egna längder är rimliga', [[3, 105], [3, 175], [4, 245], [4, 400], [5, 450], [5, 540], [6, 545], [6, 600]].every(function (p) { return p[1] >= C.LENGTHS[p[0]][0] && p[1] <= C.LENGTHS[p[0]][1]; }));
only('ingen fairway', 'look 1 fairway', null, { type: function (x, z) { return z < -155 ? 'GREEN' : x < -100 ? 'ROUGH' : 'FAIRWAY'; } });
only('par 3 behöver ingen', '', function (h) { h.forEach(function (o) { o.par = 3; o.aimPoint = null; o.flag.z = 30; }); }, { type: function () { return 'ROUGH'; } });
const carry = only('mycket vatten att slå över', 'look 2 carry', null, { water: box(-20, 20, -20, 150) });
check('... med längden', /^17[02] m vatten/.test(carry[0].sv), carry[0].sv);
only('en vanlig damm är inget att säga om', '', null, { water: box(-20, 20, 20, 100) });
only('siktpunkten i vatten', 'look 1 aim-water', null, { water: box(-160, -140, -50, -30) });
only('en annan green i spellinjen', 'look 2 crossing', function (h) { h[2].flag = { x: 10, z: -60 }; h[2].par = 3; h[2].aimPoint = null; h[2].tees = { yellow: { x: 120, z: 60 } }; });
only('nästa tee intill greenen är som det ska', '', function (h) { h[1] = { par: 4, tees: { yellow: { x: -130, z: -180 } }, flag: { x: 0, z: 170 }, aimPoint: { x: -60, z: 0 } }; h[2] = { tees: {} }; });

console.log('5. Ordning');
check('det viktigaste först', ids(run(function (h) { h[0].par = 3; h[2].tees = {}; }, { water: box(-5, 5, -177, -167) })) === 'stop 3 no-tee|bad 2 flag-water|look 1 length');

if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('All passed');
