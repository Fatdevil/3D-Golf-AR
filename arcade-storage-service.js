// ================================================================
//  ARCADE STORAGE SERVICE — Centralized localStorage layer
//  All localStorage reads/writes go through these functions.
//
//  Extracted from arcade.html — Compatibility contract:
//  - window.ArcadeStorage namespace
//  - Handles JSON parse/stringify internally
//  - Pako decompression for compressed course data
// ================================================================
window.ArcadeStorage = {

    // ----- KEYS -----
    KEYS: {
        HUD_PREFS:      'golf_os_hud_prefs',
        CUSTOM_LEVEL:   'arcade_custom_level',
        CUSTOM_LEVEL_Z: 'arcade_custom_level_z',
        MY_DRAFTS:      'golf_os_my_drafts',
    },

    // ----- HUD PREFERENCES -----
    getHudPrefs() {
        const raw = localStorage.getItem(this.KEYS.HUD_PREFS);
        return JSON.parse(raw || '["TOTAL_LENGTH", "CARRY", "BALL_SPEED", "CLUB_SPEED"]');
    },
    setHudPrefs(prefs) {
        localStorage.setItem(this.KEYS.HUD_PREFS, JSON.stringify(prefs));
    },

    // ----- CUSTOM LEVEL (targets + holes snapshot) -----
    saveCustomLevel(data) {
        localStorage.setItem(this.KEYS.CUSTOM_LEVEL, JSON.stringify(data));
    },
    loadCustomLevel() {
        const raw = localStorage.getItem(this.KEYS.CUSTOM_LEVEL);
        return raw ? JSON.parse(raw) : null;
    },
    removeCustomLevel() {
        localStorage.removeItem(this.KEYS.CUSTOM_LEVEL);
    },

    // ----- COMPRESSED LEVEL (pako) -----
    loadCompressedLevel() {
        const lsZ = localStorage.getItem(this.KEYS.CUSTOM_LEVEL_Z);
        if (!lsZ || typeof pako === 'undefined') return null;
        try {
            const binaryStr = atob(lsZ);
            const bytes = new Uint8Array(binaryStr.length);
            for (let i = 0; i < binaryStr.length; i++) bytes[i] = binaryStr.charCodeAt(i);
            const jsonStr = pako.inflate(bytes, { to: 'string' });
            const parsed = JSON.parse(jsonStr);
            console.log('✅ Loaded COMPRESSED course (' + (lsZ.length / 1024).toFixed(1) + 'KB)');
            return parsed;
        } catch (e) {
            console.error('Decompression failed:', e);
            return null;
        }
    },

    // ----- DRAFTS -----
    getDrafts() {
        return JSON.parse(localStorage.getItem(this.KEYS.MY_DRAFTS) || '[]');
    },
    saveDrafts(drafts) {
        localStorage.setItem(this.KEYS.MY_DRAFTS, JSON.stringify(drafts));
    },
    addOrUpdateDraft(code, name) {
        const drafts = this.getDrafts();
        const existing = drafts.find(d => d.code === code);
        if (existing) {
            existing.name = name;
            existing.date = new Date().toISOString();
        } else {
            drafts.push({ code, name, date: new Date().toISOString() });
        }
        this.saveDrafts(drafts);
    },

    removeDraft(code) {
        this.saveDrafts(this.getDrafts().filter(d => d.code !== code));
    },

    // ----- INDEXEDDB: FULL COURSE PERSISTENCE (Heightmap + Textures + Holes + Trees) -----
    _db: null,
    _openDB() {
        if (this._db) return Promise.resolve(this._db);
        return new Promise((resolve, reject) => {
            if (typeof indexedDB === 'undefined') {
                return reject(new Error('IndexedDB not supported'));
            }
            const req = indexedDB.open('GolfOS_Storage', 1);
            req.onupgradeneeded = (e) => {
                const db = e.target.result;
                if (!db.objectStoreNames.contains('course_drafts')) {
                    db.createObjectStore('course_drafts');
                }
            };
            req.onsuccess = (e) => {
                this._db = e.target.result;
                resolve(this._db);
            };
            req.onerror = (e) => reject(e.target.error);
        });
    },

    // One write at a time for each key, and only the newest of those waiting: building a hole saves the whole course several times within a
    // second, and each write takes a second or more on a slow device. Queued one by one, the last (e.g. "it is on the server now", after a
    // publish) was lost when the page was left before its turn, and an old copy stayed. Every caller's promise waits for what is written.
    _writes: {},
    saveFullDraft(key = 'quick_draft', data) {
        const q = this._writes[key] || (this._writes[key] = { running: null, next: null });
        const payload = data ? Object.assign({}, data, { _fullSave: true, savedAt: Date.now() }) : null;   // null: the copy is deleted
        if (!q.running && !q.next) return this._startWrite(q, key, payload);
        if (q.next) { q.next.payload = payload; return q.next.promise; }
        const next = q.next = { payload: payload, promise: null };
        const go = () => { q.next = null; return this._startWrite(q, key, next.payload); };
        next.promise = q.running.then(go, go);
        return next.promise;
    },
    _startWrite(q, key, payload) {
        const p = q.running = this._writeFullDraft(key, payload), done = () => { if (q.running === p) q.running = null; };
        p.then(done, done);
        return p;
    },
    async _writeFullDraft(key, payload) {
        let db;
        try {
            db = await this._openDB();
        } catch(e) {
            console.warn('[STORAGE] IndexedDB save fallback:', e);
            if (payload) this.saveCustomLevel(payload); else this.removeCustomLevel();
            return false;
        }
        return new Promise((resolve, reject) => {
            const tx = db.transaction('course_drafts', 'readwrite');
            const store = tx.objectStore('course_drafts');
            if (payload) store.put(payload, key); else store.delete(key);
            // done when the transaction is: a page left between the request's success and that loses the write
            tx.oncomplete = () => {
                if (!payload) { this.removeCustomLevel(); resolve(true); return; }
                // Also save light metadata snapshot to localStorage for synchronous checks
                try {
                    const meta = {
                        hasFullDraft: true,
                        savedAt: payload.savedAt,
                        name: payload.name || 'Quick Draft',
                        holeCount: (payload.holes && payload.holes.length) || 1,
                        totalPar: payload.total_par || 4
                    };
                    localStorage.setItem(this.KEYS.CUSTOM_LEVEL, JSON.stringify(meta));
                } catch(err) {}
                resolve(true);
            };
            tx.onabort = () => reject(tx.error || new Error('IndexedDB write aborted'));
        });
    },

    async loadFullDraft(key = 'quick_draft') {
        // what this page is still writing is read too
        for (let q = this._writes[key]; q && (q.next || q.running);) { try { await (q.next ? q.next.promise : q.running); } catch (e) { /* the stored copy is read */ } }
        try {
            const db = await this._openDB();
            return new Promise((resolve, reject) => {
                const tx = db.transaction('course_drafts', 'readonly');
                const store = tx.objectStore('course_drafts');
                const req = store.get(key);
                req.onsuccess = () => resolve(req.result || null);
                req.onerror = (e) => reject(e.target.error);
            });
        } catch(e) {
            console.warn('[STORAGE] IndexedDB load fallback:', e);
            return null;
        }
    },

    deleteFullDraft(key = 'quick_draft') { return this.saveFullDraft(key, null); }
};
