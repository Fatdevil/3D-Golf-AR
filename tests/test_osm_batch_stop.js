// osm-batch.js: Avbryt while a plate is being published. The publish cannot be called back, so the button reads "Stoppa efter det här hålet"
// and the bar says how it went once the server has answered (it used to say the plate stays unpublished while the publish went through).
// Also: a real course's plate opened on the phone goes to the shared player (arcade_mobile.html), where its roads and houses are.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
let fails = 0;
function check(name, ok, detail) { console.log((ok ? '✅ ' : '❌ ') + name + (ok ? '' : '  ' + (detail || ''))); if (!ok) fails++; }
const ROOT = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(ROOT, 'osm-batch.js'), 'utf8');

// a tiny page: elements with children, text, attributes and querySelector by #id / tag
function el(tag) {
  const e = { tagName: tag.toUpperCase(), children: [], style: {}, textContent: '', disabled: false, listeners: {}, attrs: {},
    setAttribute: function (k, v) { e.attrs[k] = v; }, appendChild: function (c) { c.parent = e; e.children.push(c); return c; },
    addEventListener: function (k, f) { e.listeners[k] = f; }, click: function () { if (e.listeners.click) e.listeners.click(); },
    remove: function () { if (e.parent) e.parent.children = e.parent.children.filter(function (c) { return c !== e; }); },
    querySelector: function (sel) {
      const walk = function (n) { for (const c of n.children) { if ((sel[0] === '#' && c.id === sel.slice(1)) || c.tagName === sel.toUpperCase()) return c; const r = walk(c); if (r) return r; } return null; };
      return walk(e);
    } };
  return e;
}

async function scenario(pressDuringPublish, publishOk) {
  const store = {};
  const body = el('body');
  let release;
  const publishGate = new Promise(function (r) { release = r; });
  const win = {
    location: { search: '?osm_batch=1&osm=123&collection=COL&slot=1', href: '' },
    sessionStorage: { getItem: function (k) { return k in store ? store[k] : null; }, setItem: function (k, v) { store[k] = String(v); }, removeItem: function (k) { delete store[k]; } },
    localStorage: { getItem: function () { return 'Golfer'; } },
    document: { readyState: 'complete', body: body, createElement: el, getElementById: function () { return null; }, addEventListener: function () {} },
    _osmImportSummary: { failed: [] },
    CollectionBuild: { get: function () { return { card: {}, slot: 1 }; }, navTargets: function () { return { next: { kind: 'build', url: 'arcade.html?next' } }; } },
    publishCourse: async function () { win._publishing = true; await publishGate; win.currentEditCode = 'P2'; return publishOk; },
    ArcadeAPI: { _headers: function () { return {}; } }
  };
  store.osm_batch = JSON.stringify({ osm: '123', col: 'COL', total: 18 });
  const fakeTimeout = function (f) { return setTimeout(f, 0); };   // the page's waits (1.5 s) at once
  const sandbox = { window: win, globalThis: win, URLSearchParams: URLSearchParams, setTimeout: fakeTimeout,
    fetch: async function () { return { ok: true, json: async function () { return { plates: [{ code: 'P1' }, { code: 'P2' }], filled: 2, room: 18 }; } }; } };
  vm.runInNewContext(src, sandbox);
  // wait until the publish is under way
  for (let i = 0; i < 200 && !win._publishing; i++) await new Promise(function (r) { setTimeout(r, 1); });
  const bar = body.children[0], btn = bar && bar.querySelector('#osm-batch-stop');
  const during = { label: btn && btn.textContent, text: bar && bar.children[0].textContent };
  if (pressDuringPublish && btn) btn.click();
  const afterClick = { text: bar.children[0].textContent, disabled: btn && btn.disabled };
  release();
  for (let i = 0; i < 200; i++) await new Promise(function (r) { setTimeout(r, 1); });
  return { during: during, afterClick: afterClick, end: bar.children[0].textContent, href: win.location.href, state: store.osm_batch };
}

(async function () {
  const a = await scenario(true, true);
  check('while a hole is being published the button reads "Stoppa efter det här hålet"', a.during.label === 'Stoppa efter det här hålet', JSON.stringify(a.during));
  check('pressed then, it does not claim the plate stays unpublished: it says the publish is finishing', /publiceringen pågår/.test(a.afterClick.text) && !/publiceras inte/.test(a.afterClick.text) && a.afterClick.disabled === true, JSON.stringify(a.afterClick));
  check('when the server has answered, the bar says the hole was published and is in its place, and the next hole is not opened', /publicerades och ligger på sin plats/.test(a.end) && a.href === '' && !a.state, JSON.stringify(a));
  const b = await scenario(true, false);
  check('if that publish failed, the bar says so (not that it was stopped cleanly)', /Publiceringen av hål 2 av 18 gick inte/.test(b.end), b.end);
  const c = await scenario(false, true);
  check('not pressed: the run goes on to the next hole', c.href === 'arcade.html?next&osm_batch=1', JSON.stringify(c));

  const mobile = fs.readFileSync(path.join(ROOT, 'arcade_mobile.html'), 'utf8');
  check('the phone player sends a real course (its theme_data.mapSource, or a collection of one-hole plates) to the shared player, with its collection and plate',
    /realCourse = !!\(collection && parseInt\(collection\.plate_holes, 10\) === 1\)/.test(mobile) && /td0 && td0\.mapSource\) realCourse = true/.test(mobile) &&
    /window\.location\.replace\('arcade\.html\?v=' \+ Date\.now\(\) \+ '&course=' \+ encodeURIComponent\(courseCode\) \+\s*\(collection \? '&collection=' \+ encodeURIComponent\(roundKey\) \+ '&plate=' \+ plateIndex : ''\) \+ '&autorun=setup' \+ \(chosen \? '&setup=phone' : ''\)\)/.test(mobile));
  console.log(fails ? '\n' + fails + ' batch stop check(s) failed' : '\nAll batch stop checks passed');
  process.exit(fails ? 1 : 0);
})();
