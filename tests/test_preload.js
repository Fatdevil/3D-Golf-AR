/**
 * The next plate of a collection fetched while one is played (arcade-preload.js), with a small IndexedDB in memory:
 *   - prefetch fetches the course with this device's headers and keeps it; take gives it once, then it is gone
 *   - a kept course is not fetched again; one older than MAX_AGE is not given; at most two are kept (the newest)
 *   - a failed fetch, or an answer for another course, keeps nothing; without IndexedDB nothing breaks
 *   - prefetchNext waits for the plate to load and fetches the next plate's code
 *   - the pages: only a played plate of a collection takes from the preload (never the builder), arcade.html loads the file
 * Run: node tests/test_preload.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const read = function (f) { return fs.readFileSync(path.join(__dirname, '..', f), 'utf8'); };

let failed = 0;
function check(name, ok, detail) { console.log((ok ? '  ✅ ' : '  ❌ ') + name + (detail ? '  ' + detail : '')); if (!ok) failed++; }

// ---- IndexedDB, just what the file uses: one database, one store with a keyPath, get / put / delete / getAll, async callbacks ----
function fakeIDB() {
  const dbs = {};
  const later = function (f) { setTimeout(f, 0); };
  return {
    open: function (name) {
      const req = {};
      later(function () {
        let fresh = false;
        if (!dbs[name]) { dbs[name] = { stores: {} }; fresh = true; }
        const db = {
          createObjectStore: function (s, o) { dbs[name].stores[s] = { key: o.keyPath, rows: new Map() }; },
          transaction: function (s) {
            const t = {}, store = dbs[name].stores[s];
            let open = 0;
            const done = function () { if (--open === 0) later(function () { if (open === 0 && t.oncomplete) t.oncomplete(); }); };
            const op = function (fn) { const r = {}; open++; later(function () { r.result = fn(); if (r.onsuccess) r.onsuccess(); done(); }); return r; };
            t.objectStore = function () {
              return {
                get: function (k) { return op(function () { return store.rows.get(k); }); },
                put: function (v) { return op(function () { store.rows.set(v[store.key], JSON.parse(JSON.stringify(v))); }); },
                delete: function (k) { return op(function () { store.rows.delete(k); }); },
                getAll: function () { return op(function () { return Array.from(store.rows.values()); }); }
              };
            };
            open++; later(done);   // a transaction with no request still completes
            return t;
          }
        };
        req.result = db;
        if (fresh && req.onupgradeneeded) req.onupgradeneeded();
        if (req.onsuccess) req.onsuccess();
      });
      return req;
    },
    _dbs: dbs
  };
}

function page(opts) {
  opts = opts || {};
  const calls = [];
  const win = {
    indexedDB: opts.noIdb ? undefined : fakeIDB(),
    ArcadeAPI: { _headers: function () { return { 'x-user-id': 'dev1' }; } },
    fetch: async function (url, o) {
      calls.push({ url: url, headers: o && o.headers });
      const code = decodeURIComponent(url.split('/').pop());
      if (opts.down) return { ok: false, json: async function () { return {}; } };
      return { ok: true, json: async function () { return { share_code: opts.wrong ? 'OTHER' : code, name: 'Plate ' + code, holes: [1] }; } };
    }
  };
  win.window = win;
  vm.runInNewContext(read('arcade-preload.js'), { window: win, globalThis: win, setTimeout: setTimeout, fetch: win.fetch, Date: opts.Date || Date, Promise: Promise });
  return { win: win, P: win.CoursePreload, calls: calls };
}

(async function () {
  {
    const t = page();
    check('the next plate is fetched with this device\'s headers and kept', (await t.P.prefetch('abc123')) === true && t.calls.length === 1 && t.calls[0].url === '/api/courses/ABC123' && t.calls[0].headers['x-user-id'] === 'dev1');
    check('kept already: not fetched again', (await t.P.prefetch('ABC123')) === true && t.calls.length === 1);
    const got = await t.P.take('abc123');
    check('the next page takes it (once) and knows it did', got && got.share_code === 'ABC123' && t.win._coursePreloaded === 'ABC123' && (await t.P.take('ABC123')) === null);
    check('a course that was never fetched is not there', (await t.P.take('NOPE')) === null);
    await t.P.prefetch('A1'); await new Promise(function (r) { setTimeout(r, 5); }); await t.P.prefetch('B2'); await new Promise(function (r) { setTimeout(r, 5); }); await t.P.prefetch('C3');
    const rows = Array.from(t.win.indexedDB._dbs.golf_preload.stores.courses.rows.keys()).sort();
    check('at most two are kept, the newest', JSON.stringify(rows) === '["B2","C3"]', JSON.stringify(rows));
    check('a code that is not a code is not fetched', (await t.P.prefetch('../x')) === false);
  }
  {
    let now = 1000000;
    const FakeDate = { now: function () { return now; } };
    const t = page({ Date: FakeDate });
    await t.P.prefetch('OLD1');
    now += t.P.MAX_AGE + 1;
    check('a course kept longer than MAX_AGE (30 min) is not given (it may have been published again)', (await t.P.take('OLD1')) === null);
  }
  {
    const t = page({ down: true });
    check('a fetch that fails keeps nothing', (await t.P.prefetch('X1')) === false && (await t.P.take('X1')) === null);
    const w = page({ wrong: true });
    check('an answer for another course keeps nothing', (await w.P.prefetch('X2')) === false && (await w.P.take('X2')) === null);
    const n = page({ noIdb: true });
    check('without IndexedDB nothing is kept and nothing breaks', (await n.P.prefetch('X3')) === false && (await n.P.take('X3')) === null);
  }
  {
    const t = page();
    t.win._courseLoading = true;
    t.P.prefetchNext({ plates: [{ plate_code: 'P1' }, { plate_code: 'P2' }] }, 0);
    await new Promise(function (r) { setTimeout(r, 700); });
    check('prefetchNext waits while the plate loads', t.calls.length === 0);
    t.win._courseLoading = false;
    await new Promise(function (r) { setTimeout(r, 2300); });
    check('then fetches the next plate', t.calls.length === 1 && /P2$/.test(t.calls[0].url) && (await t.win._nextPlatePreload) === true);
    t.P.prefetchNext({ plates: [{ plate_code: 'P1' }] }, 0);
    await new Promise(function (r) { setTimeout(r, 2100); });
    check('the last plate has no next one', t.calls.length === 1);
  }
  // the pages
  const load = read('arcade-load.js'), api = read('arcade-api-service.js'), html = read('arcade.html');
  check('only a played plate of a collection takes from the preload (not the builder, not a single course)', /loadCourse\(targetCode, \{ preloaded: !!\(courseCode && !editCode && collectionId\) \}\)/.test(load) && /opts && opts\.preloaded && window\.CoursePreload/.test(api));
  check('a played plate fetches the next one', /if \(courseCode && !editCode && window\.CoursePreload\) window\.CoursePreload\.prefetchNext\(colRes, plateIndex\);/.test(load));
  check('arcade.html loads the preload after the API and the batch run after collection-build.js', html.indexOf('arcade-api-service.js') < html.indexOf('arcade-preload.js') && html.indexOf('collection-build.js') < html.indexOf('osm-batch.js'));
  console.log(failed ? '\n' + failed + ' failed' : '\nAll preload checks passed');
  process.exit(failed ? 1 : 0);
})();
