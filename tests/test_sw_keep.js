// sw.js keep: two versions of one file that arrive together. Each write takes the other versions away, so side by side they took each
// other's and nothing was left to start from offline. Run here against a store that answers late, as a real one does.
const fs = require('fs'), path = require('path'), vm = require('vm');
let failed = 0;
function check(name, ok, detail) { if (!ok) failed++; console.log((ok ? '  ✅ ' : '  ❌ ') + name + (ok || detail === undefined ? '' : '  ' + JSON.stringify(detail))); }
const ORIGIN = 'https://golf.test', late = function () { return new Promise(function (r) { setTimeout(r, 2); }); };
function store() {
  const all = new Map(), url = function (k) { return new URL(k.url || k, ORIGIN).href; };
  return {
    all: all,
    put: async function (k, res) { await late(); if (res === 'full') throw new Error('QuotaExceeded'); all.set(url(k), res); },
    delete: async function (k) { await late(); return all.delete(url(k)); },
    keys: async function (k) { await late(); const p = k && new URL(url(k)).pathname; return Array.from(all.keys()).filter(function (u) { return !p || new URL(u).pathname === p; }).map(function (u) { return { url: u }; }); }
  };
}
const box = { URL: URL, Map: Map, Set: Set, Promise: Promise, Date: Date, console: console, self: { location: { origin: ORIGIN, href: ORIGIN + '/sw.js' }, addEventListener: function () {} } };
vm.createContext(box);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8') + '\nself.keep = keep; self.sweep = sweep; self.waiting = waiting;', box);
const keep = box.self.keep, sweep = box.self.sweep, req = function (p) { return { url: ORIGIN + p, mode: 'no-cors' }; };
const left = function (c, p) { return Array.from(c.all.keys()).map(function (u) { return u.replace(ORIGIN, ''); }).filter(function (u) { return u.split('?')[0] === p; }).join(); };
(async function () {
  let c = store();
  await Promise.all([keep(c, req('/a.js?v=1'), 'one'), keep(c, req('/a.js?v=2'), 'two')]);
  check('two versions at once leave one, the last', left(c, '/a.js') === '/a.js?v=2', left(c, '/a.js'));
  c = store();
  await Promise.all([1, 2, 3, 4, 5].map(function (i) { return keep(c, req('/a.js?v=' + i), i); }).concat(keep(c, req('/b.js?v=1'), 'b'), keep(c, req('/arcade.html?v=1'), 'p1'), keep(c, req('/arcade.html?v=2'), 'p2')));
  check('five at once too, and another file is let be', left(c, '/a.js') === '/a.js?v=5' && left(c, '/b.js') === '/b.js?v=1' && left(c, '/arcade.html') === '/arcade.html', Array.from(c.all.keys()));
  c = store();
  const r = await Promise.allSettled([keep(c, req('/a.js?v=1'), 'one'), keep(c, req('/a.js?v=2'), 'full'), keep(c, req('/a.js?v=3'), 'three')]);
  check('one that finds no room fails alone: the next is kept', r.map(function (x) { return x.status[0]; }).join('') === 'frf' && left(c, '/a.js') === '/a.js?v=3', [r, left(c, '/a.js')]);
  c = store(); c.all.set(ORIGIN + '/a.js?v=1', 1); c.all.set(ORIGIN + '/a.js?v=2', 2);
  await Promise.all([sweep(c), keep(c, req('/a.js?v=1'), 'one')]);
  check('the sweep of older copies and a write at the same time leave one', left(c, '/a.js').split(',').filter(Boolean).length === 1, left(c, '/a.js'));
  await late();
  check('nothing is left waiting', box.self.waiting.size === 0, box.self.waiting.size);
  if (failed) { console.log('\n' + failed + ' failed'); process.exit(1); }
  console.log('\nService worker store: all checks passed');
})();
