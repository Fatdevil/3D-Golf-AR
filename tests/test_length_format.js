// Lengths in the builder (window.fmtM in i18n.js): "6,1 m" in Swedish, "6.1 m" in English, a sign only where asked,
// and every call in the pages and scripts formats the length it means (a call inside a comma expression showed "1" for Kupering).
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
let failed = 0;
function check(name, ok, detail) { if (!ok) failed++; console.log((ok ? '  ✅ ' : '  ❌ ') + name + (detail ? '  ' + detail : '')); }

// fmtM itself, run from i18n.js with the language set
const src = fs.readFileSync(path.join(root, 'i18n.js'), 'utf8');
function fmtIn(lang) {
  const store = { golf_os_lang: lang };
  const win = { addEventListener: function () {}, dispatchEvent: function () {}, location: { search: '' } };
  const doc = { addEventListener: function () {}, querySelectorAll: function () { return []; }, documentElement: {}, readyState: 'loading' };
  const ls = { getItem: function (k) { return store[k] || null; }, setItem: function (k, v) { store[k] = String(v); } };
  try { new Function('window', 'document', 'localStorage', 'CustomEvent', src)(win, doc, ls, function () {}); } catch (e) { return null; }
  if (typeof win.fmtM !== 'function') return null;
  if (typeof win.setGolfLanguage === 'function') { try { win.setGolfLanguage(lang); } catch (e) { /* the DOM part is not here */ } }
  return win.fmtM;
}
const sv = fmtIn('sv'), en = fmtIn('en');
check('fmtM is there in both languages', !!sv && !!en);
if (sv && en) {
  check('Swedish: comma and a non-breaking space', sv(6.1, 1) === '6,1 m', JSON.stringify(sv(6.1, 1)));
  check('English: point and a non-breaking space', en(6.1, 1) === '6.1 m', JSON.stringify(en(6.1, 1)));
  check('a sign only when asked', sv(2, 1, true) === '+2,0 m' && sv(-2, 1, true) === '-2,0 m' && sv(2, 1) === '2,0 m');
  check('Kupering\'s slider value 25 shows 2,5 m (the slider is in tenths)', sv(25 / 10, 1) === '2,5 m', JSON.stringify(sv(25 / 10, 1)));
}

// every call site: no fmtM call that is only the right-hand side of a division or the first part of a comma expression
const files = ['arcade.html', 'smart-builder.js', 'arcade-load.js', 'arcade-library.js', 'green-studio.js', 'tee-studio.js', 'fairway-studio.js', 'bunker-studio.js']
  .filter(function (f) { return fs.existsSync(path.join(root, f)); });
const bad = [];
files.forEach(function (f) {
  fs.readFileSync(path.join(root, f), 'utf8').split('\n').forEach(function (l, i) {
    if (/[\/*]\s*window\.fmtM\(/.test(l) || /\(\s*[^()]*\/\s*window\.fmtM\(\d+\)\s*,/.test(l)) bad.push(f + ':' + (i + 1));
  });
});
check('no fmtM call is divided into or multiplied by (the Kupering value was "1")', bad.length === 0, bad.join(' '));
const html = fs.readFileSync(path.join(root, 'arcade.html'), 'utf8');
check('Kupering shows its amplitude in metres from the slider\'s tenths', /noise-amp-val'\)\.textContent = window\.fmtM\(this\.value \/ 10, 1\)/.test(html));

if (failed) { console.log('\n' + failed + ' check(s) failed'); process.exit(1); }
console.log('\nAll length format checks passed');
