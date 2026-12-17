// The scorecard of a whole collection (collections-core.js courseCard, GET /api/collections/:id/card) and the builder side of a plate built
// for a place in a collection (collection-build.js): the par mix it aims at and the place it gets.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const C = require('../collections-core.js');

let failed = 0;
function check(name, ok, detail) { console.log((ok ? '✅ ' : '❌ ') + name + (ok ? '' : '  ' + JSON.stringify(detail))); if (!ok) failed++; }

const hole = function (par, len, tee) { const t = {}; t[tee || 'yellow'] = { x: 0, z: 0 }; return { par: par, tees: t, flag: { x: len, z: 0 } }; };

console.log('1. Scorekortet');
{
  const card = C.courseCard('18', [
    { plate_code: 'a', name: 'Första', holes: [hole(4, 350), hole(3, 150), hole(5, 480)], theme_data: { biomeId: 'GLOBAL' } },
    { plate_code: 'B', name: 'Andra', holes: JSON.stringify([hole(4, 300), hole(4, 320, 'black'), {}]), theme_data: JSON.stringify({ biomeId: 'DESERT_SUNSET' }) }
  ]);
  check('hål i plattornas ordning, tre per platta, numrerade 1..6', card.holes.map(function (h) { return h.no + ':' + h.plate; }).join() === '1:0,2:0,3:0,4:1,5:1,6:1', card.holes);
  check('par och längd per hål; ett hål utan tee eller flagga har par 4 och längd 0', card.holes.map(function (h) { return h.par + '/' + h.length; }).join() === '4/350,3/150,5/480,4/300,4/320,4/0', card.holes);
  check('18 hål: ut (1-9) och in (10-18) och total över de hål som finns', card.front.holes === 6 && card.back.holes === 0 && card.total.par === 24 && card.total.length === 1600, [card.front, card.back, card.total]);
  check('plats och fyllnad: 6 platser, 2 fyllda', card.room === 6 && card.filled === 2);
  check('plattornas koder i versaler och deras miljöer (öken av alla slag är öken)', card.plates.map(function (p) { return p.code + ':' + p.world; }).join() === 'A:grass,B:desert' && card.worlds.join() === 'grass,desert', card.plates);
  const nine = C.courseCard('9', [{ plate_code: 'A', holes: [hole(4, 300), hole(4, 300), hole(4, 300)] }]);
  check('9 hål: inget ut/in, bara total; utan tema är det gräs', nine.front === null && nine.back === null && nine.total.par === 12 && nine.worlds.join() === 'grass', nine);
  const over = C.courseCard('6', [{ plate_code: 'A' }, { plate_code: 'B' }, { plate_code: 'C' }]);
  check('fler plattor än det finns plats för: de som får plats', over.filled === 2 && over.holes.length === 6, over.filled);
  check('månen är en egen miljö', C.worldOf({ biomeId: 'MOON' }) === 'moon' && C.worldOf(null) === 'grass' && C.worldOf('{"biome":"desert"}') === 'desert');
}

console.log('\n2. Parmixen för hela banan');
{
  const t18 = C.parTargets(18), t9 = C.parTargets(9), t6 = C.parTargets(6), t3 = C.parTargets(3);
  check('18 hål: 4 par 3, 10 par 4, 4 par 5 (par 72)', t18[3] === 4 && t18[4] === 10 && t18[5] === 4 && 3 * t18[3] + 4 * t18[4] + 5 * t18[5] === 72, t18);
  check('9 hål: 2, 5, 2 (par 36); 6 hål: 1, 4, 1 (par 24)', t9[3] === 2 && t9[4] === 5 && t9[5] === 2 && t6[3] === 1 && t6[4] === 4 && t6[5] === 1, [t9, t6]);
  check('målen räknar alltid till antalet hål', [3, 6, 9, 12, 15, 18].every(function (n) { const t = C.parTargets(n); return t[3] + t[4] + t[5] === n; }) && t3[3] + t3[4] + t3[5] === 3);
}

console.log('\n4. Mellan plattorna (navTargets)');
{
  const card = { name: 'Sex', type: '18', room: 6, filled: 4, plates: [{ code: 'A', world: 'desert' }, { code: 'B' }, { code: 'C' }, { code: 'D', world: 'grass' }], holes: [] };
  const load = function (search) {
    const w = { location: { search: search } };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'collection-build.js'), 'utf8'), { window: w, globalThis: w, URLSearchParams: URLSearchParams, setTimeout: function () {} });
    return w.CollectionBuild;
  };
  global.navChecks = Promise.resolve().then(function () {
    const CB1 = load('?autorun=edit_build&edit=C');
    return CB1.start('S1', 0, { card: card, quiet: true }).then(function () {
      const n = CB1.navTargets();
      check('platta 3 (C) i samlingen: ← öppnar B på plats 2 och → öppnar D på plats 4, med samlingen i adressen', n.inCollection && n.prev.kind === 'edit' && /edit=B&collection=S1&slot=1$/.test(n.prev.url) && n.next.kind === 'edit' && /edit=D&collection=S1&slot=3$/.test(n.next.url), n);
      const CB2 = load('?autorun=edit_build&edit=D');
      return CB2.start('S1', 0, { card: card, quiet: true }).then(function () {
        const m = CB2.navTargets();
        check('den sista byggda plattan (D): → bygger platta 5 via sidan Skapa ny bana, i D:s miljö (den nya tar över dess omgivning)', m.next.kind === 'build' && /^new_course\.html\?collection=S1&slot=4&world=grass$/.test(m.next.url), m.next);
        const CB3 = load('?autorun=new_build');
        return CB3.start('S1', 1, { card: card, quiet: true }).then(function () {
          const k = CB3.navTargets();
          check('en ny platta som inte är publicerad (plats 5): ← öppnar D, → kräver att den publiceras först', !k.inCollection && k.prev.slot === 3 && k.next.kind === 'publish_first', k);
          const CB4 = load('?autorun=edit_build&edit=A');
          return CB4.start('S1', 0, { card: card, quiet: true }).then(function () {
            const f = CB4.navTargets();
            check('den första plattan: inget ←', f.prev === null && f.next.slot === 1, f);
          });
        });
      });
    });
  });
}

console.log('\n3. Buildern (collection-build.js)');
{
  const win = { location: { search: '' } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'collection-build.js'), 'utf8'), { window: win, globalThis: win, URLSearchParams: URLSearchParams, setTimeout: setTimeout });
  const CB = win.CollectionBuild;
  const P = CB.parPlan, str = function (a) { return a.join(''); }, mix = function (a) { const m = { 3: 0, 4: 0, 5: 0 }; a.forEach(function (x) { m[x]++; }); return m; };
  const adj = function (a) { for (let i = 1; i < a.length; i++) if (a[i] !== 4 && a[i] === a[i - 1]) return true; return false; };
  check('parplanen för 18 hål: 434 543 454 434 543 454 (par 72), ingen platta 3+4+5 och par 4:orna inte samlade i början', str(P(18)) === '434543454434543454', str(P(18)));
  check('parplanen för 6, 9 och 18 hål har parmålens blandning och aldrig två par 3 eller två par 5 i rad', [6, 9, 12, 15, 18].every(function (n) { const a = P(n), m = mix(a), t = CB.parTargets(n); return a.length === n && m[3] === t[3] && m[4] === t[4] && m[5] === t[5] && !adj(a); }));
  const base = P(18);
  check('följer man planen får varje platta samma plan tillbaka', base.every(function (x, k) { const f = {}; for (let i = 0; i < k; i++) f[i + 1] = base[i]; return str(P(18, f)) === str(base); }));
  const dev = P(18, { 1: 3, 2: 4, 3: 5 });
  check('en platta som avviker (3, 4, 5) behåller sina par, och resten anpassas så att banan ändå får 4/10/4 utan dubbla par 3 eller 5 i rad', str(dev).slice(0, 3) === '345' && JSON.stringify(mix(dev)) === JSON.stringify(mix(base)) && !adj(dev), str(dev));
  const nine4 = {}; for (let i = 1; i <= 9; i++) nine4[i] = 4;
  check('nio par 4:or på de första plattorna: de nio sista hålen får par 3:orna och par 5:orna', str(P(18, nine4)).slice(0, 9) === '444444444' && mix(P(18, nine4))[3] === 4 && mix(P(18, nine4))[5] === 4, str(P(18, nine4)));
  check('ett hål utan par räknas inte som fast', str(P(18, { 1: 'x', 2: null })) === str(base));
  check('samma parmål som servern för 3..18 hål', [3, 6, 9, 12, 15, 18].every(function (n) { return JSON.stringify(CB.parTargets(n)) === JSON.stringify(C.parTargets(n)); }));
  const card = { room: 6, filled: 3, plates: [{ code: 'A' }, { code: 'B' }, { code: 'C' }] };
  check('en platta som redan ligger i samlingen behåller sin plats', CB.placeIn(card, 5, 'B') === 1);
  check('en ny platta hamnar direkt efter de plattor som finns (listan har inga luckor), vilken plats den än bad om', CB.placeIn(card, 1, 'X') === 3 && CB.placeIn(card, 5, '') === 3);
  // a working copy continued without ?edit= in the address: the code arcade-load.js restored into currentEditCode finds the plate's own place
  const win2 = { location: { search: '?autorun=edit_build' } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'collection-build.js'), 'utf8'), { window: win2, globalThis: win2, URLSearchParams: URLSearchParams, setTimeout: function () {}, currentEditCode: 'b' });
  global.resumed = win2.CollectionBuild.start('col9', 0, { card: { name: 'Full', type: '9', room: 3, filled: 3, plates: card.plates, holes: [] }, quiet: true })
    .then(function (ctx) { return { slot: ctx && ctx.slot, offset: win2._holeNumberOffset }; });
  check('full samling: ingen plats', CB.placeIn({ room: 2, filled: 2, plates: [{ code: 'A' }, { code: 'B' }] }, 0, 'X') === -1);
}
{
  // a context with a given card (no builder page): the numbers and what the other plates bring
  const win = { location: { search: '' } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'collection-build.js'), 'utf8'), { window: win, globalThis: win, URLSearchParams: URLSearchParams, setTimeout: setTimeout });
  const CB = win.CollectionBuild;
  const card = Object.assign({ name: 'Sjöbanan' }, C.courseCard('18', [
    { plate_code: 'A', holes: [hole(4, 350), hole(3, 150), hole(5, 480)] },
    { plate_code: 'B', holes: [hole(4, 300), hole(4, 320), hole(4, 400)] },
    { plate_code: 'C', holes: [hole(4, 360), hole(3, 160), hole(4, 380)] },
    { plate_code: 'D', holes: [hole(5, 500), hole(4, 340), hole(3, 170)] }
  ]));
  global.navChecks.then(function () { return global.resumed; }).then(function (r) {
    check('en fortsatt arbetskopia (koden bara i currentEditCode, inte i adressen) behåller sin plats, även i en full samling', r.slot === 1 && r.offset === 3, r);
    return CB.start('col1', 2, { card: card, quiet: true });
  }).then(function (ctx) {
    const o = CB.others();
    check('en ny platta som ber om plats 3 när 4 plattor redan finns får plats 5 (hål 13–15)', ctx.slot === 4 && win._holeNumberOffset === 12, [ctx.slot, win._holeNumberOffset]);
    check('de andra plattorna: alla 12 hål före, inga efter', o.before.holes === 12 && o.before.from === 1 && o.before.to === 12 && o.after.holes === 0 && o.size === 18 && o.name === 'Sjöbanan', o);
    check('och deras par räknas med i parmixen', o.pars.length === 12 && o.pars.filter(function (p) { return p === 3; }).length === 3, o.pars);
    check('det som sparas med plattan', JSON.stringify(CB.themeData()) === JSON.stringify({ id: 'COL1', slot: 4 }), CB.themeData());
    // a real course: one hole a plate, so place 5 is hole 5 and the other plates' holes are all but that one
    const real = Object.assign({ name: 'Old Course' }, C.courseCard('18', [
      { plate_code: 'A', holes: [hole(4, 340)] }, { plate_code: 'B', holes: [hole(4, 400)] }, { plate_code: 'C', holes: [hole(4, 360)] }, { plate_code: 'D', holes: [hole(4, 430)] }
    ], { plate_holes: 1 }));
    return CB.start('col2', 4, { card: real, quiet: true });
  }).then(function (ctx) {
    const o = CB.others();
    check('en riktig bana (1 hål per platta): plats 5 är hål 5 och de 4 plattorna före är hål 1–4', ctx.slot === 4 && win._holeNumberOffset === 4 && o.before.holes === 4 && o.before.to === 4 && o.after.holes === 0, [ctx.slot, win._holeNumberOffset, o.before]);
    CB.clear();
    check('utan samling: inga nummer, inget sparat', win._holeNumberOffset === 0 && CB.others() === null && CB.themeData() === undefined);
    console.log(failed ? '\n' + failed + ' check(s) failed' : '\nAll collection card checks passed');
    process.exit(failed ? 1 : 0);
  });
}
