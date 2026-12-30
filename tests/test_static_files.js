// The pages, scripts and styles as they are sent (static-files.js): marks of the contents in the pages, for good only under the right mark,
// "not modified" for a page the browser holds, and the packed copy doing the same as the file it was made from.
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), zlib = require('zlib'), vm = require('vm');
const S = require('../static-files');
let failed = 0;
function check(name, ok, detail) { if (!ok) failed++; console.log((ok ? '  ✅ ' : '  ❌ ') + name + (ok || detail === undefined ? '' : '  ' + JSON.stringify(detail))); }
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'static-')), put = function (n, t) { fs.mkdirSync(path.dirname(path.join(dir, n)), { recursive: true }); fs.writeFileSync(path.join(dir, n), t); };
put('a.js', '// a comment that is not sent\nvar kept = 1;\nfunction namedFunction(argument) { return argument + kept; }   // another\nvar tpl = `// not a comment ${kept}`, closing = "<\\/script>";\n');
put('b.js', 'var broken = ;\n');
put('sub/c.css', '.x { color: red; }\n');
put('sw.js', 'var worker = 1;\n');
put('.env', 'SECRET=1'); put('.hidden/x.js', 'var secret;');
const HTML = '<!DOCTYPE html>\n<!-- markup stays -->\n<link rel="stylesheet" href="sub/c.css?v=3"><script src="a.js?v=12"></script><script src="/b.js"></script>\n' +
  '<script src="https://cdn.example.com/a.js?v=1"></script><script src="gone.js?v=4"></script>\n<script>\n// inline comment\nvar inline = "$& $1";   // $&\n</script>\n' +
  '<script type="application/json">{ "keep":   "// this" }</script>\n<button onclick="namedFunction(1)">x</button>\n';
put('p.html', HTML);
const files = S.create(dir);
const srv = http.createServer(function (q, r) { if (!files.handle(q, r)) { r.statusCode = 404; r.end('no'); } });
const get = function (u, h) { return new Promise(function (ok) { http.get({ port: srv.address().port, path: u, headers: h || {} }, function (r) { const b = []; r.on('data', function (c) { b.push(c); }); r.on('end', function () { ok({ s: r.statusCode, h: r.headers, b: Buffer.concat(b) }); }); }); }); };
(async function () {
  await new Promise(function (r) { srv.listen(0, '127.0.0.1', r); });
  const page = files.page('/p.html'), a = files.markOf('/a.js');
  check('our scripts and styles are named by their marks, others are left', page.indexOf('src="a.js?v=' + a + '"') > 0 && page.indexOf('href="sub/c.css?v=' + files.markOf('/sub/c.css') + '"') > 0 && page.indexOf('src="/b.js?v=') > 0 &&
    page.indexOf('https://cdn.example.com/a.js?v=1') > 0 && page.indexOf('gone.js?v=4') > 0, page);
  let r = await get('/a.js?v=' + a);
  check('under its mark a script is kept for good', r.s === 200 && /immutable/.test(r.h['cache-control']) && /javascript/.test(r.h['content-type']));
  r = await get('/a.js?v=12'); const none = await get('/a.js');
  check('under any other address it is asked about each time', !/immutable/.test(r.h['cache-control']) && /max-age=0/.test(r.h['cache-control']) && /max-age=0/.test(none.h['cache-control']));
  r = await get('/p.html?v=1798'); const same = await get('/p.html?v=1799&plate=2', { 'If-None-Match': r.h.etag });
  check('a page is never kept by itself, and "not modified" sends nothing', /no-store/.test(r.h['cache-control']) && same.s === 304 && !same.b.length, [r.h, same.s]);
  r = await get('/sw.js?x=1'); check('the service worker is never kept', /no-store/.test(r.h['cache-control']));
  const no = await Promise.all(['/.env', '/.hidden/x.js', '/../a.js/..', '/%00a.js', '/%E0%A4%A.js', '/sub', '/none.js'].map(function (u) { return get(u); }));
  check('no dot files, nothing outside, no folders', no.every(function (x) { return x.s === 404; }), no.map(function (x) { return x.s; }));

  // packed
  const done = await files.packAll();
  check('packed in the thread, a script that cannot be read too', done.files === 4 && !done.error, done);
  const br = await get('/a.js?v=' + a, { 'Accept-Encoding': 'gzip, br' }), gz = await get('/a.js?v=' + a, { 'Accept-Encoding': 'gzip' }), plain = await get('/a.js?v=' + a), text = plain.b.toString();
  check('brotli, gzip or plain as asked, the same text', br.h['content-encoding'] === 'br' && gz.h['content-encoding'] === 'gzip' && !plain.h['content-encoding'] && zlib.brotliDecompressSync(br.b).equals(plain.b) && zlib.gunzipSync(gz.b).equals(plain.b) && /accept-encoding/i.test(br.h.vary));
  const as = {};
  for (const h of ['gzip, deflate, br, zstd', 'gzip, br;q=0', 'gzip;q=1.0, br;q=0.5', 'br;q=0, gzip;q=0', '*', '*;q=0', 'identity', 'BR ; Q=1', 'x-br']) as[h] = (await get('/a.js?v=' + a, { 'Accept-Encoding': h })).h['content-encoding'] || '-';
  check('a packing that is turned down is not sent, and a browser that takes both gets the smaller', Object.values(as).join() === 'br,gzip,gzip,-,br,-,-,br,-', as);
  check('comments out, names kept', text.indexOf('a comment that is not sent') < 0 && /function namedFunction\(argument\)/.test(text), text);
  const box = {}; vm.runInNewContext(text, box); check('the packed script does the same', box.namedFunction(2) === 3 && box.tpl === '// not a comment 1' && box.closing === '</script>', box);
  r = await get('/b.js'); check('a script that cannot be read is sent as written', r.b.toString() === 'var broken = ;\n');
  r = (await get('/p.html')).b.toString();
  check('a page: its own scripts shrink, the markup and other blocks are untouched', r.indexOf('inline comment') < 0 && r.indexOf('var inline="$& $1"') > 0 && r.indexOf('<!-- markup stays -->') > 0 && r.indexOf('{ "keep":   "// this" }') > 0 && r.indexOf('onclick="namedFunction(1)"') > 0, r);
  // changed while running
  put('a.js', 'var changed = 2;\n'); fs.utimesSync(path.join(dir, 'a.js'), 1e9, 1e9);
  const b = files.markOf('/a.js'), old = await get('/a.js?v=' + a), now = await get('/a.js?v=' + b);
  check('a changed file: a new mark, the new text, the old address no longer for good', b !== a && now.b.toString() === 'var changed = 2;\n' && /immutable/.test(now.h['cache-control']) && !/immutable/.test(old.h['cache-control']) && files.page('/p.html').indexOf('a.js?v=' + b) > 0);

  // the game's own pages: nothing but the marks differs
  const root = path.join(__dirname, '..'), G = S.create(root), bare = function (t) { return t.replace(/\?v=[^"']*/g, ''); };
  const bad = fs.readdirSync(root).filter(function (n) { return n.endsWith('.html'); }).filter(function (n) { return bare(G.page('/' + n)) !== bare(fs.readFileSync(path.join(root, n), 'utf8')); });
  check('the game\'s pages are the files but for the marks', !bad.length, bad);
  const unmarked = (G.page('/arcade.html').match(/<script[^>]+src="(?!https:)[^"]+"/g) || []).filter(function (t) { return !/\?v=[0-9a-f]{10}"$/.test(t); });
  check('every script of ours in arcade.html has a mark', !unmarked.length, unmarked);
  srv.close(); fs.rmSync(dir, { recursive: true });
  if (failed) { console.log('\n' + failed + ' failed'); process.exit(1); }
  console.log('\nStatic files: all checks passed'); process.exit(0);
})();
