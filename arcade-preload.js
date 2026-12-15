/**
 * arcade-preload.js: the next plate of a collection fetched while this one is played (CoursePreload).
 *
 * Every plate of a collection is a page of its own, and the next page starts by fetching its course from the server: several MB (the
 * heightmap above all) and the time it takes. While a plate is played, arcade-load.js asks for the next plate's course here
 * (prefetchNext): it is fetched in the background, once the plate has loaded, and kept in IndexedDB. ArcadeAPI.loadCourse on the next
 * page takes it from there (take) instead of the network.
 *
 * Kept for MAX_AGE only, used once, and at most KEEP courses at a time (the newest). A course that cannot be kept (no IndexedDB, private
 * mode, too large) is simply fetched again as before. It is the same answer the server gives this device (its own headers), so what
 * the server says about it (can_edit, owner_ref) is right on this device.
 */
(function (root) {
    'use strict';
    const DB = 'golf_preload', STORE = 'courses';
    const MAX_AGE = 30 * 60 * 1000;   // a round's next plate is played within minutes; a course republished since is fetched anew after this
    const KEEP = 2;
    let dbp = null;

    function open() {
        if (dbp) return dbp;
        dbp = new Promise(function (resolve) {
            try {
                if (!root.indexedDB) return resolve(null);
                const req = root.indexedDB.open(DB, 1);
                req.onupgradeneeded = function () { req.result.createObjectStore(STORE, { keyPath: 'code' }); };
                req.onsuccess = function () { resolve(req.result); };
                req.onerror = function () { resolve(null); };
                req.onblocked = function () { resolve(null); };
            } catch (e) { resolve(null); }
        });
        return dbp;
    }
    function tx(db, mode, fn) {
        return new Promise(function (resolve) {
            try {
                const t = db.transaction(STORE, mode), st = t.objectStore(STORE);
                let out = null;
                fn(st, function (v) { out = v; });
                t.oncomplete = function () { resolve(out); };
                t.onerror = t.onabort = function () { resolve(null); };
            } catch (e) { resolve(null); }
        });
    }
    function norm(code) { return String(code || '').toUpperCase(); }

    // the course `code` from the server, kept for the next page; resolves true when it is kept
    const pending = {};
    async function prefetch(code) {
        code = norm(code);
        if (!/^[A-Z0-9_-]{1,40}$/.test(code)) return false;
        if (pending[code]) return pending[code];
        pending[code] = (async function () {
            const db = await open();
            if (!db) return false;
            const have = await tx(db, 'readonly', function (st, set) { const r = st.get(code); r.onsuccess = function () { set(r.result || null); }; });
            if (have && Date.now() - have.at < MAX_AGE) return true;
            let data = null;
            try {
                const headers = root.ArcadeAPI && root.ArcadeAPI._headers ? root.ArcadeAPI._headers() : {};
                const res = await fetch('/api/courses/' + encodeURIComponent(code), { headers: headers });
                if (!res.ok) return false;
                data = await res.json();
            } catch (e) { return false; }
            if (!data || norm(data.share_code) !== code) return false;
            // the newest KEEP courses only
            const ok = await tx(db, 'readwrite', function (st, set) {
                st.put({ code: code, at: Date.now(), data: data });
                const all = st.getAll();
                all.onsuccess = function () {
                    (all.result || []).sort(function (a, b) { return b.at - a.at; }).slice(KEEP).forEach(function (x) { st.delete(x.code); });
                    set(true);
                };
            });
            return ok === true;
        })().finally(function () { delete pending[code]; });
        return pending[code];
    }

    // the kept course `code` (once: it is taken out), or null
    async function take(code) {
        code = norm(code);
        const db = await open();
        if (!db) return null;
        const row = await tx(db, 'readwrite', function (st, set) {
            const r = st.get(code);
            r.onsuccess = function () { set(r.result || null); if (r.result) st.delete(code); };
        });
        if (!row || Date.now() - row.at >= MAX_AGE || !row.data || norm(row.data.share_code) !== code) return null;
        root._coursePreloaded = code;   // for the page (and the tests): this course came from the preload
        return row.data;
    }

    // While a plate of a collection is played: the next plate's course, once this plate has loaded (so the two do not compete)
    function prefetchNext(collection, plateIndex) {
        const plates = collection && Array.isArray(collection.plates) ? collection.plates : [];
        const next = plates[plateIndex + 1];
        const code = next && (typeof next === 'string' ? next : next.plate_code);
        if (!code) return;
        let tries = 0;
        const wait = function () {
            if (root._courseLoading === false || ++tries > 240) { setTimeout(function () { root._nextPlatePreload = prefetch(code); }, 1500); return; }
            setTimeout(wait, 500);
        };
        wait();
    }

    root.CoursePreload = { prefetch: prefetch, take: take, prefetchNext: prefetchNext, MAX_AGE: MAX_AGE };
})(typeof window !== 'undefined' ? window : globalThis);
