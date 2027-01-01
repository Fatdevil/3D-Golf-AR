// Every page whose scripts send the device's id (x-user-id) to the server also loads device-token.js, before them: without the token the server
// refuses a device that has an account (server.js checkDevice), and a test with a new device does not notice.
// Run: node tests/test_device_token_pages.js
'use strict';
const fs = require('fs'), path = require('path'), ROOT = path.join(__dirname, '..');
let bad = 0, seen = 0;
fs.readdirSync(ROOT).filter(function (f) { return /\.html$/.test(f); }).forEach(function (page) {
    const html = fs.readFileSync(path.join(ROOT, page), 'utf8'), tags = [], re = /<script\b([^>]*)>([\s\S]*?)<\/script>/g; let m;
    while ((m = re.exec(html))) { const src = (/\bsrc="\/?([^"?]+)/.exec(m[1]) || [])[1]; tags.push({ src: src, code: src ? (/^https?:/.test(src) || !fs.existsSync(path.join(ROOT, src)) ? '' : fs.readFileSync(path.join(ROOT, src), 'utf8')) : m[2] }); }
    const sends = tags.findIndex(function (t) { return t.src !== 'device-token.js' && /['"]x-user-id['"]/i.test(t.code); }); if (sends < 0) return;
    seen++; const at = tags.findIndex(function (t) { return t.src === 'device-token.js'; }), ok = at >= 0 && at < sends;
    console.log((ok ? '  ✅ ' : '  ❌ ') + page + (ok ? '' : ': ' + (tags[sends].src || 'its own script') + ' sends x-user-id, ' + (at < 0 ? 'device-token.js is not loaded' : 'device-token.js comes after it'))); if (!ok) bad++;
});
if (seen < 5) { console.log('  ❌ only ' + seen + ' pages found that send the id'); bad++; }
console.log(bad ? bad + ' failed' : 'All checks passed'); process.exit(bad ? 1 : 0);
