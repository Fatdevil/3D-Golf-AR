// ================================================================
//  THE PAGES, SCRIPTS AND STYLES AS THEY ARE SENT (server.js)
//
//  - A page names each of our scripts and styles by a mark of its contents (arcade-aim.js?v=3f2a90c1d4): a script asked for by its mark
//    may be kept by the browser for good and never asked about again. Before, every one of the ~145 was checked with the server at each
//    page and each plate. The numbers written in the pages (?v=12) are replaced here; they need no keeping up any more.
//  - Comments and white space are taken out (terser; names are kept, so an error on a phone still says which function) and the result is
//    packed hard once (brotli 11, gzip 9) in a thread of its own after the start. Until then, and for any file that fails, the file goes
//    as it is written. Nothing is written to disk: the files in the repo stay the source.
//  - A file that changes while the server runs is noticed (its time and size): new mark, sent as written.
//  STATIC_PACK=0 (or npm run dev): no packing.
// ================================================================
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto'), zlib = require('zlib');
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');

const TYPE = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
const FRESH = new Set(['/sw.js', '/pwa.js']);   // asked for without a mark: never kept, or an update would not reach the phones
const mark = function (text) { return crypto.createHash('sha256').update(text).digest('hex').slice(0, 10); };

// ---- packing (in the worker, or awaited by a test) ----
async function shrink(text, ext) {
    if (ext === '.css') return text;
    const terser = require('terser'), opts = { compress: false, mangle: false };
    if (ext === '.js') return (await terser.minify(text, opts)).code;
    // a page: its own scripts only; the markup is left as it is
    const parts = [], re = /(<script\b([^>]*)>)([\s\S]*?)(<\/script>)/gi;
    let at = 0, m;
    while ((m = re.exec(text))) {
        const type = /\btype\s*=\s*["']?([^"'\s>]+)/i.exec(m[2]);
        let code = m[3];
        if (!/\bsrc\s*=/i.test(m[2]) && code.trim() && (!type || /^(text|application)\/javascript$/i.test(type[1]))) {
            try { code = (await terser.minify(code, opts)).code; } catch (e) { /* as it is */ }
        }
        parts.push(text.slice(at, m.index), m[1], code, m[4]);
        at = re.lastIndex;
    }
    return parts.join('') + text.slice(at);
}
async function pack(text, ext) {
    let out = text;
    try { out = (await shrink(text, ext)) || text; } catch (e) { out = text; }
    const plain = Buffer.from(out), c = zlib.constants;
    return {
        plain: plain, gzip: zlib.gzipSync(plain, { level: 9 }),
        br: zlib.brotliCompressSync(plain, { params: { [c.BROTLI_PARAM_QUALITY]: 11, [c.BROTLI_PARAM_MODE]: c.BROTLI_MODE_TEXT, [c.BROTLI_PARAM_SIZE_HINT]: plain.length } })
    };
}

// Which packed copy a request may have: 'br', 'gzip' or null. The smaller one when both are as welcome (a browser lists gzip first without
// meaning it; Express's acceptsEncodings would send that one), and never one that is turned down (br;q=0)
function packingFor(header) {
    const q = {};
    String(header || '').toLowerCase().split(',').forEach(function (part) {
        const bits = part.split(';'), w = /^\s*q\s*=\s*([\d.]+)\s*$/.exec(bits.slice(1).find(function (b) { return /^\s*q\s*=/.test(b); }) || '');
        if (bits[0].trim()) q[bits[0].trim()] = w ? +w[1] || 0 : 1;
    });
    const want = function (n) { return n in q ? q[n] : q['*'] || 0; }, br = want('br'), gzip = want('gzip');
    return br > 0 && br >= gzip ? 'br' : gzip > 0 ? 'gzip' : null;
}

function create(root) {
    const files = new Map();    // '/arcade-aim.js' -> { stamp, mark }
    const packed = new Map();   // the mark of what is sent -> { plain, gzip, br }

    // the file of an address, or null: a page, script or style that lies under root and is no dot file
    function fileOf(url) {
        const ext = path.posix.extname(url);
        if (!TYPE[ext] || url.indexOf('\0') >= 0 || url.split('/').some(function (s) { return s[0] === '.'; })) return null;
        const full = path.join(root, url);
        if (!full.startsWith(root + path.sep)) return null;
        let st;
        try { st = fs.statSync(full); } catch (e) { return null; }
        return st.isFile() ? { full: full, ext: ext, stamp: st.mtimeMs + ':' + st.size } : null;
    }
    // the mark of a script or a style as it is now, or null
    function markOf(url) {
        const f = fileOf(url);
        if (!f) return null;
        const have = files.get(url);
        if (have && have.stamp === f.stamp) return have.mark;
        const now = { stamp: f.stamp, mark: mark(fs.readFileSync(f.full)) };
        files.set(url, now);
        return now.mark;
    }
    // a page's text with every script and style of ours named by its mark
    function page(url) {
        const f = fileOf(url);
        return fs.readFileSync(f.full, 'utf8').replace(/(<(?:script|link)\b[^>]*?\b(?:src|href)=)(["'])([^"'?:<>]+\.(?:js|css))(\?[^"']*)?\2/gi, function (all, head, q, name) {
            if (name.slice(0, 2) === '//') return all;
            const m = markOf(path.posix.normalize(name[0] === '/' ? name : path.posix.join(path.posix.dirname(url), name)));
            return m ? head + q + name + '?v=' + m + q : all;
        });
    }

    // Answers a request for a page, a script or a style; false when it is for something else. (What is private is decided before this.)
    function handle(req, res) {
        if (req.method !== 'GET' && req.method !== 'HEAD') return false;
        const cut = req.url.split('?');
        let url;
        try { url = decodeURIComponent(cut[0]); } catch (e) { return false; }
        if (url === '/') url = '/index.html';
        url = path.posix.normalize(url);
        const f = fileOf(url);
        if (!f) return false;
        const isPage = f.ext === '.html';
        const text = isPage ? page(url) : null, m = isPage ? mark(text) : markOf(url), tag = 'W/"' + m + '"';
        const asked = /(?:^|&)v=([^&]*)/.exec(cut.slice(1).join('?'));
        res.setHeader('ETag', tag);
        res.setHeader('Vary', 'Accept-Encoding');
        res.setHeader('Content-Type', TYPE[f.ext]);
        if (!isPage && asked && asked[1] === m) { res.setHeader('Cache-Control', 'public, max-age=31536000, immutable'); if (res.removeHeader) res.removeHeader('Pragma'); }
        else if (isPage || FRESH.has(url)) res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        else res.setHeader('Cache-Control', 'public, max-age=0');
        if (String(req.headers['if-none-match'] || '').split(/\s*,\s*/).indexOf(tag) >= 0) { res.statusCode = 304; res.end(); return true; }
        const p = packed.get(m), as = p && packingFor(req.headers['accept-encoding']);
        let body = p ? p.plain : isPage ? Buffer.from(text) : fs.readFileSync(f.full);
        // (not packed yet: compression() in server.js does it on the way)
        if (as) { body = p[as]; res.setHeader('Content-Encoding', as); }
        res.setHeader('Content-Length', body.length);
        res.statusCode = 200;
        res.end(req.method === 'HEAD' ? undefined : body);
        return true;
    }

    // every page in the root and what it names, the game's page first
    function work() {
        const pages = fs.readdirSync(root).filter(function (n) { return n.endsWith('.html'); }).sort(function (a, b) { return (b === 'arcade.html') - (a === 'arcade.html'); });
        const list = [], seen = new Set();
        const add = function (m, ext, text) { if (!seen.has(m)) { seen.add(m); list.push({ mark: m, ext: ext, text: text }); } };
        pages.forEach(function (n) {
            const text = page('/' + n), re = /<(?:script|link)\b[^>]*?\b(?:src|href)=["']([^"'?:<>]+\.(?:js|css))\?v=([0-9a-f]{10})["']/gi;
            add(mark(text), '.html', text);
            let r;
            while ((r = re.exec(text))) add(r[2], path.extname(r[1]), fs.readFileSync(path.join(root, r[1]), 'utf8'));
        });
        return list;
    }
    // packs everything in a thread of its own; resolves with how many files are packed. A failure leaves the files as they are.
    function packAll() {
        return new Promise(function (resolve) {
            let w, n = 0;
            const bytes = { from: 0, to: 0 };
            try { w = new Worker(__filename, { workerData: { staticFiles: true, list: work() }, resourceLimits: { maxOldGenerationSizeMb: 384 } }); } catch (e) { return resolve({ files: 0, error: e.message }); }
            w.on('message', function (x) {
                const b = function (u) { return Buffer.from(u.buffer, u.byteOffset, u.byteLength); };
                packed.set(x.mark, { plain: b(x.plain), gzip: b(x.gzip), br: b(x.br) });
                n++; bytes.from += x.size; bytes.to += x.br.byteLength;
            });
            w.on('error', function (e) { resolve({ files: n, error: e.message, bytes: bytes }); });
            w.on('exit', function () { resolve({ files: n, bytes: bytes }); });
        });
    }
    return { handle: handle, page: page, markOf: markOf, packAll: packAll };
}

if (!isMainThread && workerData && workerData.staticFiles) {
    (async function () {
        for (const x of workerData.list) {
            const p = await pack(x.text, x.ext);
            parentPort.postMessage({ mark: x.mark, size: Buffer.byteLength(x.text), plain: p.plain, gzip: p.gzip, br: p.br });
        }
    })();
}

module.exports = { create: create, pack: pack, mark: mark };
