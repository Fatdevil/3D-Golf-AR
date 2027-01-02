// Browser smoke test for the builder's Objekt catalogue (buildNatureUI in arcade.html): with a mocked model library it checks
// the cards (picture, full name, height, "Ny" badge, no squeezed cards), the search field (only with a long list, case- and
// accent-blind, an empty result with "Rensa sökningen"), the environment filter (an empty list with "Visa alla miljöer" and
// the way back), an empty category, a failed download with "Försök igen", that a name is shown as text and never as HTML,
// selection with aria-pressed, the English wording, and no page errors.
//   npm run smoke:catalog
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const TESTS = path.join(__dirname, '..');

function need(mod) {
  try { return require(path.join(TESTS, 'node_modules', mod)); }
  catch (e) { console.error('Missing "' + mod + '". Run: npm --prefix tests install'); process.exit(2); }
}
const { chromium } = need('playwright-core');
const NM = path.join(TESTS, 'node_modules') + '/';
const CDN = {
  'three.min.js': NM + 'three/build/three.min.js',
  'OrbitControls.js': NM + 'three/examples/js/controls/OrbitControls.js',
  'GLTFLoader.js': NM + 'three/examples/js/loaders/GLTFLoader.js',
  'DRACOLoader.js': NM + 'three/examples/js/loaders/DRACOLoader.js',
  'pako.min.js': NM + 'pako/dist/pako.min.js',
};
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webp': 'image/webp', '.glb': 'model/gltf-binary' };

function chromePath() {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
  try {
    const base = '/opt/pw-browsers';
    const d = fs.readdirSync(base).filter(function (n) { return /^chromium-\d+$/.test(n); }).sort().pop();
    if (d) {
      const p = ['chrome-linux', 'chrome-linux64'].map(function (sub) { return path.join(base, d, sub, 'chrome'); }).filter(fs.existsSync)[0];
      if (p) return p;
    }
  } catch (e) { /* none */ }
  return undefined;
}

function serve() {
  return new Promise(function (resolve) {
    const srv = http.createServer(function (req, res) {
      const p = decodeURIComponent(req.url.split('?')[0]);
      const f = path.join(ROOT, p === '/' ? 'hub.html' : p);
      if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('not found'); }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
      fs.createReadStream(f).pipe(res);
    }).listen(0, '127.0.0.1', function () { resolve(srv); });
  });
}

// The colour of one screen pixel, from a 1x1 PNG screenshot (with no previous row or pixel every PNG filter leaves it as is)
const results = [];
function check(name, ok, detail) {
  results.push(!!ok);
  console.log((ok ? '  PASS  ' : '  FAIL  ') + name + (detail ? '  ' + detail : ''));
}

function svg(c) {
  return 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle cx="32" cy="28" r="20" fill="' + c + '"/></svg>');
}
const DAY = 86400000;
const NOW = Date.now();
const TREES = ['Palm', 'Ek', 'Björk', 'Gran', 'Tall', 'Lönn', 'Ask', 'Lind', 'Alm', 'Kastanj', 'Pil', 'Bok', 'Rönn', 'Hassel', 'Olivträd i full blom med lång krona'];
const ASSETS = TREES.map(function (n, i) {
  return { id: 'T' + i, name: n, category: 'nature', subcategory: 'TREES',
    config: { thumbnail: i === 3 ? null : svg('#22c55e'), targetHeight: [12, 8.5][i] || 10, biomes: ['GLOBAL'] },
    created_at: new Date(NOW - (i < 2 ? 2 : 40) * DAY).toISOString() };
});
ASSETS.push({ id: 'CACTUS_1', name: 'CACTUS_1', category: 'nature', subcategory: 'TREES', config: { thumbnail: svg('#65a30d'), targetHeight: 2, biomes: ['DESERT'] }, created_at: new Date(NOW - 90 * DAY).toISOString() });
ASSETS.push({ id: 'P1', name: 'Ökenbuske', category: 'nature', subcategory: 'PLANTS', config: { thumbnail: svg('#a3a35b'), targetHeight: 1.5, biomes: ['DESERT'] }, created_at: new Date(NOW - 90 * DAY).toISOString() });
ASSETS.push({ id: 'B1', name: '<img src=x onerror="window.__xss=1">Block', category: 'nature', subcategory: 'BLOCKS', config: { targetHeight: 3, biomes: ['GLOBAL'] }, created_at: new Date(NOW - 90 * DAY).toISOString() });

(async function () {
  const srv = await serve();
  const base = 'http://127.0.0.1:' + srv.address().port;
  let browser;
  try {
    const launchArgs = ['--no-sandbox', '--ignore-gpu-blocklist'];
    if (process.platform === 'linux') launchArgs.push('--use-gl=swiftshader', '--enable-unsafe-swiftshader');
    browser = await chromium.launch({ executablePath: chromePath(), args: launchArgs });
  } catch (e) {
    console.error('Could not start Chromium: ' + e.message.split('\n')[0]);
    srv.close();
    process.exit(2);
  }
  const errors = [];
  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
    await ctx.addInitScript(function () {
      try { localStorage.setItem('golf_auto_q_on', '0'); localStorage.setItem('golf_test_pixel_cap', '0.5'); localStorage.setItem('golf_os_lang', 'sv'); } catch (e) {}
    });
    await ctx.route(/^https:\/\/(cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com)\//, function (r) {
      const k = Object.keys(CDN).find(function (n) { return r.request().url().endsWith(n); });
      if (k) r.fulfill({ body: fs.readFileSync(CDN[k]), contentType: 'application/javascript' }); else r.abort();
    });
    await ctx.route(/^https:\/\/(?!cdn)/, function (r) { r.abort(); });
    // the first download fails (the error state and "Försök igen"), every later one answers with the library
    let assetCalls = 0;
    await ctx.route(/\/api\/assets$/, function (r) {
      assetCalls++;
      if (assetCalls === 1) return r.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"Database not available"}' });
      r.fulfill({ contentType: 'application/json', body: JSON.stringify(ASSETS) });
    });

    const page = await ctx.newPage();
    // a click waits for two drawn frames, and without a graphics card one takes 10-20 s on CI's machines once the trees are loaded. On a
    // machine half as fast "Försök igen" waited out Playwright's 30 s, so every click and field gets 120 s.
    page.setDefaultTimeout(120000);
    page.on('pageerror', function (e) { errors.push(e.message.slice(0, 160)); });
    await page.goto(base + '/arcade.html?autorun=new_build&template=blank&biome=GLOBAL', { waitUntil: 'load', timeout: 120000 });
    await page.waitForFunction(function () { return window._courseLoading === false; }, null, { timeout: 120000 });
    // this is about the panel, not the picture behind it: with the 3D view paused (as builder-ui-smoke.js does) a click no longer waits for
    // the software renderer. The first click below waited out its 60 s on CI on three branches in two days (2026-12, PR #330)
    await page.evaluate(function () { window._pause3D = true; });
    // (this first click comes while the page draws its first frames: 27 s on a machine with other work, on main too, and on CI's slowest
    // it has waited out 30 s twice and 60 s once, with the button free and pressed. It gets 180 s, and if it still cannot click it says
    // what covers the button or why it cannot be clicked)
    try {
      await page.click('#tool-objects-group', { timeout: 180000 });
    } catch (e) {
      const why = await page.evaluate(function () {
        const el = document.getElementById('tool-objects-group');
        if (!el) return 'no #tool-objects-group';
        const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
        const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return { rect: [r.left, r.top, r.width, r.height].map(Math.round), display: cs.display, visibility: cs.visibility, disabled: !!el.disabled,
          top: top ? top.tagName + '#' + top.id + '.' + String(top.className).slice(0, 60) : null, loading: window._courseLoading };
      });
      throw new Error('the Objects button could not be clicked: ' + JSON.stringify(why) + ' (' + e.message.split('\n')[0] + ')');
    }
    await page.waitForTimeout(200);

    const state = function () {
      return page.evaluate(function () {
        const cards = Array.prototype.slice.call(document.querySelectorAll('#nature-assets-grid .asset-card'));
        const empty = document.querySelector('#nature-assets-grid .nature-empty');
        return {
          load: window._cloudAssetsState,
          cards: cards.map(function (c) {
            const t = c.querySelector('.asset-card-title'), m = c.querySelector('.asset-card-meta'), th = c.querySelector('.asset-card-thumb');
            return { key: c.getAttribute('data-asset-key'), tag: c.tagName, name: t && t.textContent, meta: m && m.textContent,
              isNew: !!c.querySelector('.asset-card-new'), img: !!c.querySelector('img'), thumbH: th ? th.getBoundingClientRect().height : 0,
              pressed: c.getAttribute('aria-pressed'), other: c.classList.contains('is-other-biome') };
          }),
          empty: empty ? empty.querySelector('p').textContent : null,
          emptyBtn: empty && empty.querySelector('button') ? empty.querySelector('button').textContent : null,
          search: !document.getElementById('nature-search-wrap').hidden,
          note: document.getElementById('nature-biome-note').hidden ? null : document.getElementById('nature-biome-note').textContent
        };
      });
    };

    // 1. a failed download says so and offers to try again
    await page.waitForFunction(function () { return window._cloudAssetsState === 'error'; }, null, { timeout: 20000 });
    let s = await state();
    check('failed download: says the models could not be fetched', /kunde inte hämtas/.test(s.empty || ''), JSON.stringify(s.empty));
    check('failed download: offers "Försök igen"', s.emptyBtn === 'Försök igen', s.emptyBtn);
    // the built-in models (files in the repository: the hybrid oak, birch, pine and palm, the cartoon oak, birch, pine and spruce, the painted broadleaf tree, its dense form, the lush tree (A; B and C are its variants), the columnar, weeping, young and umbrella trees, the cherry, the dogwood, the maple, the tall pine, the cypress, the painted palm, the olive and the wind-bent pine) are listed anyway, under that line
    check('failed download: the built-in hybrid trees are still listed, under the message', s.cards.length === 39 && s.cards.every(function (c) { return /^(hybrid|toon)_/.test(c.key) && c.img; }), JSON.stringify(s.cards.map(function (c) { return c.key; })));
    // the spruce comes in three (A, B, C): only A has a card, and picking it places all three at random; another model places itself
    const vp = await page.evaluate(function () {
      const seen = {}, birch = {};
      for (let i = 0; i < 90; i++) { seen[window.getPlacementParams('toon_spruce').type] = 1; birch[window.getPlacementParams('toon_birch').type] = 1; }
      return { seen: Object.keys(seen).sort(), birch: Object.keys(birch) };
    });
    check('the spruce: one card, and it places A, B or C at random', !s.cards.some(function (c) { return /^toon_spruce_/.test(c.key); }) && vp.seen.join() === 'toon_spruce,toon_spruce_b,toon_spruce_c' && vp.birch.join() === 'toon_birch', JSON.stringify(vp));
    // the cartoon oak's crown gets its depth and per-card variation when it loads (crownShade); the spruce, without the flag, does not;
    // the birch has both flags (its cards face the camera too)
    const cs = await page.evaluate(async function () {
      const ld = function (t) { return new Promise(function (r) { window.loadAsset(t, r); setTimeout(r, 30000); }); };
      await ld('toon_oak'); await ld('toon_birch'); await ld('toon_spruce');
      const attrs = function (t) { const a = []; if (window.customModels[t] && window.customModels[t].traverse) window.customModels[t].traverse(function (o) { if (o.isMesh && o.geometry.attributes.crownShade) a.push(o.geometry.attributes.crownShade); }); return a; };
      const oak = attrs('toon_oak'), spruce = attrs('toon_spruce');
      let birchCards = 0; window.customModels.toon_birch.traverse(function (o) { if (o.isMesh && o.geometry.attributes.cardCorner && o.geometry.attributes.crownShade) birchCards++; });
      if (!oak.length) return { oak: 0, spruce: spruce.length, birchCards: birchCards };
      const d = oak[0].array; let lo = 9, hi = -9, vlo = 9, vhi = -9;
      for (let i = 0; i < d.length; i += 2) { lo = Math.min(lo, d[i]); hi = Math.max(hi, d[i]); vlo = Math.min(vlo, d[i + 1]); vhi = Math.max(vhi, d[i + 1]); }
      return { oak: oak.length, spruce: spruce.length, birchCards: birchCards, depth: [+lo.toFixed(2), +hi.toFixed(2)], vari: [+vlo.toFixed(2), +vhi.toFixed(2)] };
    });
    // the painted broadleaf tree: its leaf cards know their centre and corners (they face the camera), the bark does not, and the crown's
    // shadow pass turns them to the sun (a depth material of its own, drawn from both sides)
    const fc = await page.evaluate(async function () {
      await new Promise(function (r) { window.loadAsset('toon_leaf', r); setTimeout(r, 30000); });
      const r = { leaf: 0, bark: 0, depthMat: false, shadowSide: null, corner: 0 };
      window.customModels.toon_leaf.traverse(function (o) {
        if (!o.isMesh) return;
        if (o.geometry.attributes.cardCenter) { r.leaf++; r.depthMat = !!o.customDepthMaterial; r.shadowSide = o.material.shadowSide; r.corner = +Math.max.apply(null, Array.from(o.geometry.attributes.cardCorner.array).map(Math.abs)).toFixed(2); }
        else r.bark++;
      });
      return r;
    });
    // the cartoon oak faces its cards to the camera too (since 2026-12 a few big single-sided cards over big masses: nothing to fold);
    // the birch's cards (2026-12: single-sided leaf sprays, as the oak's) face the camera, none folded away (no back copies)
    const fo = await page.evaluate(function () {
      const r = {};
      ['toon_oak', 'toon_birch'].forEach(function (t) {
        window.customModels[t].traverse(function (o) {
          if (!o.isMesh || !o.geometry.attributes.cardCorner) return;
          const c = o.geometry.attributes.cardCorner.array; let zero = 0, all = 0;
          for (let i = 0; i < c.length; i += 8) { all++; if (Math.abs(c[i]) + Math.abs(c[i + 1]) < 1e-6) zero++; }
          r[t] = { cards: all, folded: zero, depthMat: !!o.customDepthMaterial };
        });
      });
      return r;
    });
    check('the cartoon oak: its few big cards face the camera, each once, and face the sun in the shadow pass', fo.toon_oak && fo.toon_oak.cards > 40 && fo.toon_oak.folded === 0 && fo.toon_oak.depthMat, JSON.stringify(fo.toon_oak));
    check('the cartoon birch: its cards face the camera, each once, and face the sun in the shadow pass', fo.toon_birch && fo.toon_birch.cards > 100 && fo.toon_birch.folded === 0 && fo.toon_birch.depthMat, JSON.stringify(fo.toon_birch));
    check('the painted broadleaf tree: its leaf cards face the camera (centre and corners), the bark does not, and they face the sun in the shadow pass', fc.leaf === 1 && fc.bark >= 1 && fc.depthMat && fc.shadowSide === 2 && fc.corner > 0.6 && fc.corner < 2, JSON.stringify(fc));
    check('the cartoon oak: depth in the crown (outer cards 0, deep ones dark) and a variation per card; on the birch (whose cards face the camera), not on the spruce', cs.oak === 1 && cs.spruce === 0 && cs.birchCards === 1 && cs.depth[0] < 0.05 && cs.depth[1] > 0.6 && cs.vari[0] < -0.8 && cs.vari[1] > 0.8, JSON.stringify(cs));
    // the rest of this test counts the mocked library: the built-in models are taken out
    await page.evaluate(function () { Object.keys(window.ASSET_REGISTRY).filter(function (k) { return /^(hybrid|toon|moon)_/.test(k); }).forEach(function (k) { delete window.ASSET_REGISTRY[k]; }); window.currentNatureType = null; window.selectedNatureTypes = []; });
    await page.click('#nature-assets-grid .nature-empty-btn');
    await page.waitForFunction(function () { return window._cloudAssetsState === 'ready'; }, null, { timeout: 60000 });

    // 2. the cards
    s = await state();
    check('Träd: the 15 trees of Sommar, the desert cactus left out', s.cards.length === 15 && !s.cards.some(function (c) { return c.key === 'CACTUS_1'; }), String(s.cards.length));
    check('cards are buttons', s.cards.every(function (c) { return c.tag === 'BUTTON'; }));
    const olive = s.cards.find(function (c) { return c.key === 'T14'; });
    check('the full name is shown, not cut or upper-cased', olive && olive.name === 'Olivträd i full blom med lång krona', olive && olive.name);
    const ek = s.cards.find(function (c) { return c.key === 'T1'; });
    check('the height with a Swedish decimal comma', ek && ek.meta === '8,5 m' && s.cards[0].meta === '12 m', (ek && ek.meta) + ' / ' + s.cards[0].meta);
    check('"Ny" on the two models published this fortnight, only them', s.cards.filter(function (c) { return c.isNew; }).map(function (c) { return c.key; }).join() === 'T0,T1');
    check('a model without picture gets a placeholder, the rest their picture', !s.cards[3].img && s.cards[0].img);
    check('no card is squeezed in the long list', s.cards.every(function (c) { return c.thumbH >= 90; }), String(Math.min.apply(null, s.cards.map(function (c) { return c.thumbH; }))));
    check('the first card is chosen (aria-pressed)', s.cards[0].pressed === 'true' && s.cards.filter(function (c) { return c.pressed === 'true'; }).length === 1);
    await page.click('#nature-assets-grid .asset-card[data-asset-key="T2"]');
    s = await state();
    check('a click chooses the card', s.cards.find(function (c) { return c.key === 'T2'; }).pressed === 'true' && await page.evaluate(function () { return window.currentNatureType; }) === 'T2');

    // 3. the search
    check('the search field shows with a long list', s.search);
    await page.fill('#nature-search', 'OLIVTRAD');
    s = await state();
    check('search ignores case and accents', s.cards.length === 1 && s.cards[0].key === 'T14', s.cards.map(function (c) { return c.key; }).join());
    await page.fill('#nature-search', 'zzz');
    s = await state();
    check('no hits: says so and offers "Rensa sökningen"', /Inga träd heter något med ”zzz”/.test(s.empty || '') && s.emptyBtn === 'Rensa sökningen', s.empty);
    await page.click('#nature-assets-grid .nature-empty-btn');
    s = await state();
    check('"Rensa sökningen" brings the list back and empties the field', s.cards.length === 15 && await page.inputValue('#nature-search') === '');
    await page.fill('#nature-search', 'pal');
    await page.press('#nature-search', 'Escape');
    s = await state();
    check('Esc in the search clears it', s.cards.length === 15 && await page.inputValue('#nature-search') === '');

    // 4. the environment filter
    await page.evaluate(function () { window.setPropsCategory('PLANTS'); });
    s = await state();
    check('a short list has no search field', !s.search);
    check('no plants for Sommar: says why and offers "Visa alla miljöer"', s.empty === 'Inga buskar eller växter passar miljön Sommar.' && s.emptyBtn === 'Visa alla miljöer', s.empty);
    await page.click('#nature-assets-grid .nature-empty-btn');
    s = await state();
    check('"Visa alla miljöer" shows the desert bush, dimmed, with a note', s.cards.length === 1 && s.cards[0].key === 'P1' && s.cards[0].other && /alla miljöer/.test(s.note || ''), s.note);
    check('the note offers the way back: "Bara Sommar"', /Bara Sommar/.test(s.note || ''));
    await page.click('#nature-biome-note button');
    s = await state();
    check('"Bara Sommar" filters again', s.cards.length === 0 && s.note === null);
    await page.click('#nature-assets-grid .nature-empty-btn');
    await page.evaluate(function () { window.changeBiome('DESERT'); });
    s = await state();
    check('a new environment starts filtered again', s.note === null && s.cards.length === 1 && !s.cards[0].other);

    // 5. an empty category, a name that looks like HTML
    await page.evaluate(function () { window.setPropsCategory('ROCKS'); });
    s = await state();
    check('no rocks at all: points to the admin page, no button', /Det finns inga stenar än/.test(s.empty || '') && s.emptyBtn === null, s.empty);
    await page.evaluate(function () { window.changeBiome('GLOBAL'); window.setPropsCategory('BLOCKS'); });
    await page.waitForTimeout(200);
    s = await state();
    check('a name is shown as text, never run as HTML', s.cards.length === 1 && /^<img/.test(s.cards[0].name) && !(await page.evaluate(function () { return window.__xss; })));

    // 6. English
    await page.evaluate(function () { window.setGolfLanguage('en'); window.setPropsCategory('TREES'); });
    s = await state();
    check('English: "New" and a decimal point', s.cards[0].isNew && await page.evaluate(function () { return document.querySelector('.asset-card-new').textContent; }) === 'New' && s.cards.find(function (c) { return c.key === 'T1'; }).meta === '8.5 m');
    await page.evaluate(function () { window.setPropsCategory('PLANTS'); });
    s = await state();
    check('English: the empty state', s.empty === 'No bushes or plants fit the Summer environment.' && s.emptyBtn === 'Show every environment', s.empty);
    await page.evaluate(function () { window.setGolfLanguage('sv'); });
  } catch (e) {
    check('ran without an exception', false, e.message.split('\n')[0]);
  }
  check('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  srv.close();
  const failed = results.filter(function (r) { return !r; }).length;
  console.log(failed ? '\n' + failed + ' FAILED of ' + results.length : '\nAll ' + results.length + ' checks passed.');
  process.exit(failed ? 1 : 0);
})();
