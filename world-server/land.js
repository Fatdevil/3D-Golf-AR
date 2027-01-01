// The land inside a boundary, ready to plan on: begun by the first question, told step by step to the ones after it, and then handed out.
// Two at a time are made; the others wait their turn. What was fetched is kept (land-store.js).
'use strict';
const Make = require('./land-make'), AT_ONCE = 2, READY = 24;   // READY: finished answers held in memory

function create(o) {
    o = o || {};
    const work = o.work || require('./land-worker'), store = o.store || require('./land-store').inMemory(), jobs = new Map(), ready = new Map(), queue = []; let going = 0;
    const quiet = function (what) { return function (e) { console.warn('[world] ' + what + ':', e.message); return null; }; };
    async function run(job) {
        const kept = await store.find(job.f.box).catch(quiet('the kept land')); let r = null;
        // (a kept piece that cannot be read is fetched again)
        if (kept) r = await work.make(job.f.ring, kept, function () { }).catch(quiet('a kept land'));
        if (!r) r = await work.make(job.f.ring, null, function (s) { if (job.done.indexOf(s) < 0) job.done.push(s); });
        if (r.kept) await store.put(r.box, r.kept).catch(quiet('keeping a land'));
        return r.land;
    }
    function next() {
        while (going < AT_ONCE && queue.length) {
            const job = queue.shift(); going++; job.begun = true;
            run(job).then(function (land) { jobs.delete(job.key); ready.set(job.key, land); if (ready.size > READY) ready.delete(ready.keys().next().value); }, function (e) { job.error = e; setTimeout(function () { if (jobs.get(job.key) === job) jobs.delete(job.key); }, 6e4).unref(); })
                .finally(function () { going--; next(); });
        }
    }
    // -> { land } (gzip), or { done: [the steps that are finished] }. may(): is the one who asks allowed to begin another?
    // A failure is told once; the question after that tries again.
    function ask(ring, may) {
        const key = ring.map(function (p) { return p[0].toFixed(5) + ',' + p[1].toFixed(5); }).join(';'), have = ready.get(key);
        if (have) { ready.delete(key); ready.set(key, have); return { land: have }; }
        let job = jobs.get(key);
        if (job && job.error) { jobs.delete(key); throw job.error; }
        if (!job) { if (may) may(); job = { key: key, f: Make.frame(ring), done: [], begun: false, error: null }; jobs.set(key, job); queue.push(job); next(); }
        return { done: job.done.slice(), waiting: !job.begun };
    }
    return { ask: ask };
}
module.exports = { create: create };
