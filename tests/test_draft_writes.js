// The working copy's writes (arcade-storage-service.js): only the newest of those waiting is written, and "saved" means the transaction is done.
const fs = require('fs');
const path = require('path');
let failed = 0;
function check(name, ok, detail) { if (!ok) failed++; console.log((ok ? '✅ ' : '❌ ') + name + (detail ? '  ' + detail : '')); }

// an IndexedDB that takes 20 ms from a request's success to the transaction's end, and keeps what is written only then
const stored = {}, puts = [];
let abortNext = false;
const ok = function (r) { setTimeout(function () { if (r.onsuccess) r.onsuccess({}); }, 1); return r; };
const db = { transaction: function () {
  const tx = { error: null, objectStore: function () { return {
    put: function (v, k) { puts.push(v.name); end(function () { stored[k] = v; }); return ok({}); },
    delete: function (k) { puts.push(null); end(function () { delete stored[k]; }); return ok({}); },
    get: function (k) { const r = {}; setTimeout(function () { r.result = stored[k]; r.onsuccess(); }, 1); return r; }
  }; } };
  function end(write) { const abort = abortNext; abortNext = false; setTimeout(function () { if (abort) { tx.error = new Error('quota'); if (tx.onabort) tx.onabort(); } else { write(); if (tx.oncomplete) tx.oncomplete(); } }, 20); }
  return tx;
} };
global.indexedDB = { open: function () { const r = {}; setTimeout(function () { r.onsuccess({ target: { result: db } }); }, 1); return r; } };
const ls = {};
global.localStorage = { getItem: function (k) { return k in ls ? ls[k] : null; }, setItem: function (k, v) { ls[k] = String(v); }, removeItem: function (k) { delete ls[k]; } };
global.window = {};
const S = new Function('window', fs.readFileSync(path.join(__dirname, '..', 'arcade-storage-service.js'), 'utf8') + '\n;return typeof ArcadeStorage !== "undefined" ? ArcadeStorage : window.ArcadeStorage;')(window);

(async function () {
  const all = [];
  for (let i = 1; i <= 7; i++) all.push(S.saveFullDraft('quick_draft', { name: 'save ' + i, server_dirty: i < 7 }));
  await all[6];
  check('seven saves in a row: the first and the newest are written, not the queue between them', puts.join() === 'save 1,save 7', puts.join());
  check('saved means stored: the newest is there when its save is reported done', stored.quick_draft.name === 'save 7' && stored.quick_draft.server_dirty === false && stored.quick_draft._fullSave === true);
  check('every caller gets its answer', (await Promise.all(all)).every(function (r) { return r === true; }));
  S.saveFullDraft('quick_draft', { name: 'a' }); S.saveFullDraft('quick_draft', { name: 'b' });
  check('a load reads what this page is still writing', (await S.loadFullDraft('quick_draft')).name === 'b');
  S.saveFullDraft('quick_draft', { name: 'c' });
  await S.deleteFullDraft('quick_draft');
  check('a delete comes after the writes before it', !stored.quick_draft && (await S.loadFullDraft('quick_draft')) === null);
  S.saveFullDraft('quick_draft', { name: 'd' }); S.deleteFullDraft('quick_draft');
  await S.saveFullDraft('quick_draft', { name: 'e' });
  check('a save after a delete stays', stored.quick_draft && stored.quick_draft.name === 'e');
  abortNext = true;
  const lost = await S.saveFullDraft('quick_draft', { name: 'f' }).then(function () { return false; }, function () { return true; });
  await S.saveFullDraft('quick_draft', { name: 'g' });
  check('an aborted write is reported, and the next one goes through', lost && stored.quick_draft.name === 'g');
  console.log(failed ? '\n' + failed + ' check(s) failed' : '\nAll draft write checks passed');
  process.exit(failed ? 1 : 0);
})();
