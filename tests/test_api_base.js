// A site asks its own server for the courses (api-base.js): the real game's address in a page made a test site list and delete the real game's courses.
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..'), PROD = 'https://3d-golf-ar-production.up.railway.app';
let failed = 0;
function check(name, ok, detail) { if (!ok) failed++; console.log((ok ? '  ✅ ' : '  ❌ ') + name + (ok || detail === undefined ? '' : '  ' + JSON.stringify(detail))); }
const code = fs.readFileSync(path.join(ROOT, 'api-base.js'), 'utf8');
const at = function (protocol, hostname) { const w = {}; vm.runInNewContext(code, { window: w, location: { protocol: protocol, hostname: hostname } }); return w.GOLF_API; };
check('a published site asks its own server', at('https:', 'golf-test.up.railway.app') === '' && at('https:', '3d-golf-ar-production.up.railway.app') === '' && at('http:', '192.168.1.20') === '');
check('a page on one\'s own computer shows the real game\'s courses, as before', at('http:', 'localhost') === PROD && at('http:', '127.0.0.1') === PROD && at('file:', '') === PROD);
const files = fs.readdirSync(ROOT).filter(function (f) { return /\.(html|js)$/.test(f); });
const named = files.filter(function (f) { return f !== 'api-base.js' && fs.readFileSync(path.join(ROOT, f), 'utf8').indexOf(PROD.slice(8)) >= 0; });
check('no other file names the real game\'s address', named.length === 0, named);
const late = files.filter(function (f) { const s = fs.readFileSync(path.join(ROOT, f), 'utf8'), use = s.indexOf('window.GOLF_API'), inc = s.indexOf('src="api-base.js'); return f !== 'api-base.js' && use >= 0 && (inc < 0 || inc > use); });
check('the pages that use it load it first', late.length === 0, late);
process.exit(failed ? 1 : 0);
