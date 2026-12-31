// server.js: the repo is the web root, but the server's own code, tests, tools, docs, backups and package files are not served
// (isPrivatePath). Starts the server without a database and asks for files that must be served and files that must not.
const { spawn } = require('child_process');
const path = require('path');
const root = path.join(__dirname, '..');

let failed = 0;
function check(name, ok, detail) { console.log((ok ? 'PASS  ' : '❌ FAIL  ') + name + (ok ? '' : '  ' + detail)); if (!ok) failed++; }
const wait = ms => new Promise(r => setTimeout(r, ms));

(async function () {
  const port = 20000 + Math.floor(Math.random() * 12000), base = 'http://127.0.0.1:' + port;
  const env = Object.assign({}, process.env, { PORT: String(port) });
  delete env.DATABASE_URL;
  const server = spawn(process.execPath, ['server.js'], { cwd: root, env: env, stdio: 'ignore' });
  try {
    let up = false;
    for (let i = 0; i < 60 && !up; i++) { try { up = (await fetch(base + '/api/health')).ok; } catch (e) { /* not yet */ } if (!up) await wait(250); }
    check('the server started (no database)', up);
    if (!up) return;
    // a second one on the same port stops and says why, instead of running without answering
    const second = spawn(process.execPath, ['server.js'], { cwd: root, env: env, stdio: ['ignore', 'ignore', 'pipe'] }); let said = '';
    second.stderr.on('data', d => { said += d; });
    const code = await Promise.race([new Promise(r => second.on('close', r)), wait(15000).then(() => 'still running')]); second.kill();
    check('a port that is taken: the server stops and says so', code === 1 && said.includes(String(port)), code + ' ' + said.slice(0, 200));
    const status = async p => (await fetch(base + p, { redirect: 'manual' })).status;
    // the game's own files are still served
    for (const p of ['/arcade.html', '/hub.html', '/physics.js', '/arcade-bag.js', '/combine-core.js', '/hitbox-fit.js', '/tree-stems.js',
                     '/trees/toon-oak.glb', '/vendor/rapier/rapier3d-compat-0.19.3.mjs', '/data/osm-courses/index.json', '/data/valderrama.js', '/manifest.json', '/sw.js', '/world_map.html', '/lib/maplibre-gl.js',
                     // the few files under tools/ that pages load (osm_courses.html, the reference holes)
                     '/tools/osm-course/preview.js', '/tools/reference-hole/reference-hole.json.gz', '/tools/reference-hole/reference-hole-2.json.gz']) {
      check('served: ' + p, (await status(p)) === 200, String(await status(p)));
    }
    // a browser only runs a module that is sent as JavaScript
    const mjs = (await fetch(base + '/vendor/rapier/rapier3d-compat-0.19.3.mjs')).headers.get('content-type');
    check('Rapier (.mjs) is sent as JavaScript', /javascript/.test(mjs || ''), mjs);
    // the server's own code, its local store, the tests, tools, docs, backup, bridge, validation data and package files are not
    for (const p of ['/server.js', '/rate-limit.js', '/package.json', '/package-lock.json', '/data/starter_plates.json', '/SYSTEM_MAP.md',
                     '/CREDITS.md', '/Start-Bridge.bat', '/tests/run.js', '/tools/glb-mesh.js', '/tools/osm-course/import.js', '/tools/reference-hole/shoot.js', '/_GOLDEN_BACKUP/server.js', '/docs/plan-bantyper.md',
                     '/physics-validation/validate.js', '/gspro-bridge/protocol.js', '/node_modules/express/package.json', '/world-server/index.js',
                     // the same, spelled another way
                     '/Server.js', '/SERVER.JS', '/%73erver.js', '/./server.js', '/trees/../server.js', '/%2e%2e/server.js', '/TESTS/run.js',
                     '/tests%2frun.js', '/_golden_backup/server.js', '/%E0%A4%A']) {
      const s = await status(p), body = s === 200 ? await (await fetch(base + p)).text() : '';
      check('not served: ' + p, s !== 200 || /^<!DOCTYPE html>/i.test(body), s + ' ' + body.slice(0, 40));
    }
    const priv = await fetch(base + '/server.js');
    check('a private path is a plain 404, not the hub page', priv.status === 404 && !/<html/i.test(await priv.text()));
  } finally { server.kill(); }
  if (failed) { console.log('\n❌ ' + failed + ' failed'); process.exit(1); }
  console.log('\n✅ private files are not served');
})();
