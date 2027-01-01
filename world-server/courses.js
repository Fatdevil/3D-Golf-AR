// The courses players have drawn on the map, built into plates (land-make.js plates) and kept: the builder reads each from the same address as the
// real courses (/data/osm-courses/<id>.json), one hole a plate, and so do the plates that see what was changed on the one beside (plate-neighbours.js).
'use strict';
const Make = require('./land-make'), Plan = require('./course-plan');
const MOST = 1e9;   // bytes kept in all: the ones not read for longest go first (a plate that is published already is kept with the courses and needs it no more, but to tell its neighbours)

function inMemory(most) {
    const all = new Map();
    return {
        find: async function (id) { const c = all.get(id); if (!c) return null; all.delete(id); all.set(id, c); return c; },
        put: async function (id, c) { all.delete(id); all.set(id, c); if (all.size > (most || 8)) all.delete(all.keys().next().value); }
    };
}
function inDatabase(pool) {
    return {
        find: async function (id, light) { const r = await pool.query('UPDATE world_courses SET used_at = now() WHERE id = $1 RETURNING entry' + (light ? '' : ', data AS course'), [id]); return r.rows[0] || null; },
        put: async function (id, c) {
            await pool.query('INSERT INTO world_courses (id, entry, bytes, data) VALUES ($1, $2, $3, $4) ON CONFLICT (id) DO UPDATE SET entry = $2, bytes = $3, data = $4, used_at = now()', [id, JSON.stringify(c.entry), c.course.length, c.course]);
            await pool.query('DELETE FROM world_courses WHERE id IN (SELECT id FROM (SELECT id, SUM(bytes) OVER (ORDER BY used_at DESC, id) AS so_far FROM world_courses) q WHERE so_far > $1)', [MOST]);
        }
    };
}

function create(o) {
    o = o || {};
    const work = o.work || require('./land-worker'), lands = o.lands || require('./land-store').inMemory(), store = o.store || inMemory(), jobs = new Map(); let last = Promise.resolve();
    const quiet = function (what) { return function (e) { console.warn('[world] ' + what + ':', e.message); return null; }; };
    async function run(job) {
        const c = job.c, f = Make.frame(c.ring), plan = Object.assign({ id: c.id, name: c.name }, c.plan), kept = await lands.find(f.box).catch(quiet('the kept land'));
        job.begun = true; let r = null;
        if (kept) r = await work.plates(f.ring, kept, plan, function () { }).catch(quiet('a course on a kept land'));
        if (!r) r = await work.plates(f.ring, null, plan, function () { });
        if (r.kept) await lands.put(r.box, r.kept).catch(quiet('keeping a land'));
        await store.put(c.id, { entry: r.entry, course: r.course });
    }
    // begins a course, or tells of the one there is: { id, entry } when it is built, { id, waiting } before. may(): is the one who asks allowed to begin another?
    async function begin(body, may) {
        const c = Plan.read(body), have = await look(c.id); if (have && !have.error) return have;
        if (may) may();
        if (have) jobs.delete(c.id); if (jobs.has(c.id)) return { id: c.id, waiting: !jobs.get(c.id).begun };   // (someone else asked while it was looked for)
        const job = { c: c, begun: false, error: null }; jobs.set(c.id, job);
        last = last.then(function () { return run(job); }).then(function () { jobs.delete(c.id); }, function (e) { quiet('a course')(e); job.error = e; setTimeout(function () { if (jobs.get(c.id) === job) jobs.delete(c.id); }, 6e5).unref(); });
        return { id: c.id, waiting: true };
    }
    // the same for one begun before; null when nobody has heard of it, { error } when it could not be built
    async function look(id) {
        if (!Plan.ID.test(id)) return null; const job = jobs.get(id);
        if (job) return job.error ? { id: id, error: job.error } : { id: id, waiting: !job.begun };
        const c = await store.find(id, true); return c ? { id: id, entry: c.entry } : null;
    }
    // the finished course (gzip), or null
    const file = async function (id) { const c = Plan.ID.test(id) ? await store.find(id) : null; return c && c.course; };
    return { begin: begin, look: look, file: file };
}
module.exports = { create: create, inMemory: inMemory, inDatabase: inDatabase, TABLE: `CREATE TABLE IF NOT EXISTS world_courses (
    id TEXT PRIMARY KEY, entry JSONB NOT NULL, bytes INT NOT NULL, data BYTEA NOT NULL, made_at TIMESTAMPTZ NOT NULL DEFAULT now(), used_at TIMESTAMPTZ NOT NULL DEFAULT now())` };
