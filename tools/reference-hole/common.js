// Shared by make.js and shoot.js: a local server for the repository, Chromium (swiftshader) with the CDN scripts from tests/node_modules,
// and the reference holes served from tools/reference-hole/: REFHOLE (reference-hole.json.gz, the flat control) and REFHOLE2
// (reference-hole-2.json.gz, shaped ground), as GET /api/courses/<code>.
const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.join(__dirname, '..', '..');
const NM = path.join(ROOT, 'tests', 'node_modules') + '/';
const HOLES = { REFHOLE: path.join(__dirname, 'reference-hole.json.gz'), REFHOLE2: path.join(__dirname, 'reference-hole-2.json.gz') };
const HOLE = HOLES.REFHOLE;
const CDN = {
  'three.min.js': NM + 'three/build/three.min.js',
  'OrbitControls.js': NM + 'three/examples/js/controls/OrbitControls.js',
  'GLTFLoader.js': NM + 'three/examples/js/loaders/GLTFLoader.js',
  'DRACOLoader.js': NM + 'three/examples/js/loaders/DRACOLoader.js',
  'pako.min.js': NM + 'pako/dist/pako.min.js'
};
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.glb': 'model/gltf-binary' };

function chromePath() {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
  const base = '/opt/pw-browsers';
  try {
    const d = fs.readdirSync(base).filter(function (n) { return /^chromium-\d+$/.test(n); }).sort().pop();
    if (d) return ['chrome-linux', 'chrome-linux64'].map(function (s) { return path.join(base, d, s, 'chrome'); }).filter(fs.existsSync)[0];
  } catch (e) { /* none */ }
  return undefined;
}

// STATIC_PACK=1: the pages and scripts as the real server sends them, without comments and packed (static-files.js)
function serve() {
  const files = process.env.STATIC_PACK === '1' ? require('../../static-files').create(ROOT) : null;
  return (files ? files.packAll() : Promise.resolve()).then(function () { return new Promise(function (resolve) {
    const srv = http.createServer(function (req, res) {
      if (files && files.handle(req, res)) return;
      const p = decodeURIComponent(req.url.split('?')[0]);
      const code = p.replace(/^\/api\/courses\//, '');
      if (code !== p && HOLES[code] && fs.existsSync(HOLES[code])) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(zlib.gunzipSync(fs.readFileSync(HOLES[code])));
      }
      const f = path.join(ROOT, p);
      if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
      fs.createReadStream(f).pipe(res);
    }).listen(0, '127.0.0.1', function () { resolve(srv); });
  }); });
}

// more: anything else for the context (a phone: hasTouch, isMobile, userAgent)
async function browserPage(viewport, more) {
  const { chromium } = require(NM + 'playwright-core');
  const browser = await chromium.launch({ executablePath: chromePath(), args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext(Object.assign({ viewport: viewport || { width: 1280, height: 720 }, deviceScaleFactor: 1, serviceWorkers: 'block' }, more));
  // locked: no automatic graphics level, light & colour LOW, no stored style
  await ctx.addInitScript(function () { try { localStorage.setItem('golf_auto_q_on', '0'); localStorage.setItem('golf_post_q', 'LOW'); localStorage.removeItem('golf_style'); } catch (e) { /* storage blocked */ } });
  await ctx.route(/^https:\/\/(cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com)\//, function (r) {
    const k = Object.keys(CDN).find(function (n) { return r.request().url().endsWith(n); });
    if (k) r.fulfill({ body: fs.readFileSync(CDN[k]), contentType: 'application/javascript' }); else r.abort();
  });
  await ctx.route(/^https:\/\/(?!cdn)/, function (r) { r.abort(); });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', function (e) { errors.push(e.message.slice(0, 200)); });
  return { browser: browser, ctx: ctx, page: page, errors: errors };
}

module.exports = { ROOT: ROOT, HOLE: HOLE, HOLES: HOLES, serve: serve, browserPage: browserPage };
