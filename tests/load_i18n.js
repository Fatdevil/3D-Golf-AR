/**
 * i18n.js without a browser: returns its window, with t, tv, golfMeters ... Used by the tests of the game's words and of the distance unit.
 * @param {Object} [stored] what the device has saved, e.g. { golf_os_lang: 'en', golfos_units: 'm' }
 */
const fs = require('fs'), path = require('path');
module.exports = function (stored) {
  const store = Object.assign({}, stored);
  const localStorage = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } };
  const document = { addEventListener() {}, querySelectorAll: () => [], querySelector: () => null, getElementById: () => null, documentElement: {}, readyState: 'loading' };
  const window = { addEventListener() {}, dispatchEvent() {}, localStorage, document };
  window.window = window;
  const CustomEvent = function () {};
  new Function('window', 'document', 'localStorage', 'CustomEvent', fs.readFileSync(path.join(__dirname, '..', 'i18n.js'), 'utf8'))(window, document, localStorage, CustomEvent);
  return window;
};
