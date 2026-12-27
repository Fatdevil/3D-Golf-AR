/**
 * The server compresses its answers (compression in server.js): started here without a database, on a free port.
 *   - a page asked for with Accept-Encoding: gzip comes gzipped, and unpacks to the same bytes as the file
 *   - without Accept-Encoding it comes as it is
 *   - a small answer (under 1 kB) is not compressed
 * Run: node tests/test_compression.js
 */
const http = require('http');
const zlib = require('zlib');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
let failed = 0;
function check(name, ok, detail) { console.log((ok ? '  ✅ ' : '  ❌ ') + name + (detail ? '  ' + detail : '')); if (!ok) failed++; }
function get(port, p, headers) {
  return new Promise(function (resolve, reject) {
    http.get({ host: '127.0.0.1', port: port, path: p, headers: headers || {} }, function (res) {
      const parts = [];
      res.on('data', function (c) { parts.push(c); });
      res.on('end', function () { resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(parts) }); });
    }).on('error', reject);
  });
}

(async function () {
  const port = 30000 + Math.floor(Math.random() * 20000);
  const env = Object.assign({}, process.env, { PORT: String(port), STATIC_PACK: '0' });   // as before the packing thread is done
  delete env.DATABASE_URL;
  const server = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: env, stdio: 'ignore' });
  try {
    let up = false;
    for (let i = 0; i < 60 && !up; i++) { try { await get(port, '/api/health'); up = true; } catch (e) { await new Promise(function (r) { setTimeout(r, 250); }); } }
    check('the server started (no database)', up);
    const file = Buffer.from(require('../static-files').create(ROOT).page('/arcade.html'));   // the file, its scripts named by their marks
    const gz = await get(port, '/arcade.html', { 'Accept-Encoding': 'gzip' });
    const unpacked = gz.headers['content-encoding'] === 'gzip' ? zlib.gunzipSync(gz.body) : null;
    check('a page asked for with gzip comes gzipped, several times smaller, and unpacks to the file', gz.status === 200 && !!unpacked && unpacked.equals(file) && gz.body.length < file.length / 3,
      Math.round(gz.body.length / 1024) + ' kB of ' + Math.round(file.length / 1024) + ' kB');
    const plain = await get(port, '/arcade.html', { 'Accept-Encoding': 'identity' });
    check('without gzip it comes as it is', plain.status === 200 && !plain.headers['content-encoding'] && plain.body.equals(file));
    const small = await get(port, '/api/health', { 'Accept-Encoding': 'gzip' });
    check('a small answer (under 1 kB) is not compressed', small.status === 200 && !small.headers['content-encoding'] && small.body.length < 1024, small.body.length + ' bytes');
    const vary = gz.headers.vary || '';
    check('a compressed answer says it depends on Accept-Encoding (caches keep both)', /accept-encoding/i.test(vary), vary);
  } catch (e) {
    check('ran', false, String(e && e.stack || e));
  } finally {
    server.kill();
  }
  console.log(failed ? '\n' + failed + ' failed' : '\nAll compression checks passed');
  process.exit(failed ? 1 : 0);
})();
