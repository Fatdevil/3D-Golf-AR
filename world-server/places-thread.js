// The search in a thread of its own: reading the list takes a second or two and 200 MB, and the game's server must not stand still for it.
// The thread is ended when nobody has searched for ten minutes.
'use strict';
const { Worker, isMainThread, parentPort } = require('worker_threads');
if (!isMainThread) {
    const places = require('./places.js').create();
    parentPort.on('message', function (m) { let r; try { r = { id: m.id, found: places.search(m.q, m.near, m.cc) }; } catch (e) { r = { id: m.id, error: e.message }; } parentPort.postMessage(r); });
} else {
    const IDLE = 6e5, waiting = new Map(); let thread = null, id = 0, idle = null;
    const end = function (why) { const w = thread; thread = null; waiting.forEach(function (p) { p.no(new Error(why)); }); waiting.clear(); if (w) w.terminate(); };
    exports.search = function (q, near, cc) {
        if (!thread) {
            const w = thread = new Worker(__filename); w.unref();
            w.on('message', function (m) { const p = waiting.get(m.id); waiting.delete(m.id); if (p) { if (m.error) p.no(new Error(m.error)); else p.ok(m.found); } });
            w.on('error', function (e) { if (thread === w) end(e.message); });
        }
        clearTimeout(idle); idle = setTimeout(end, IDLE, 'closed'); idle.unref();
        return new Promise(function (ok, no) { waiting.set(++id, { ok: ok, no: no }); thread.postMessage({ id: id, q: q, near: near, cc: cc }); });
    };
}
