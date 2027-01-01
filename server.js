require('dotenv').config();
const express = require('express');
const compression = require('compression');
const { Pool } = require('pg');
const cors = require('cors');
const RateLimit = require('./rate-limit');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const collectionsCore = require('./collections-core');
const ShotBank = require('./shot-bank-core');
const PlayerBag = require('./arcade-bag');
const TrainingStats = require('./training-stats');
const CombineCore = require('./combine-core');
const ServerPhysics = require('./server-physics');
const AimMath = require('./arcade-aim');   // where a hole is played (addPlayLines)
const ShotReference = require('./shot-reference');
const ShotDiagnostics = require('./shot-diagnostics');
// the ball flight's version of this build (physics.js VERSION, recorded with its fingerprint by tests/test_physics_version.js): Training Lab's
// distances come only from shots of this flight
const PHYSICS_VERSION = (function () { try { return JSON.parse(fs.readFileSync(path.join(__dirname, 'physics-validation', 'physics-version.json'), 'utf8')).version; } catch (e) { return null; } })();

const app = express();
const port = process.env.PORT || 8080;

app.use(cors());
// Answers are compressed (gzip) when the caller takes it: a course is mostly JSON and text (its heightmap, the builder's holes, the
// biome picture as a data URL) and shrinks several times; the pages and scripts too. Small answers (under 1 kB) go as they are.
app.use(compression({ threshold: 1024 }));
// Behind Railway's proxy: the caller's address is the one the proxy forwards
app.set('trust proxy', 1);
// Request limits: how often one address may change things (rate-limit.js; RATE_LIMIT_WRITES / RATE_LIMIT_REGISTER / RATE_LIMIT_LOGIN per minute override the defaults)
const limits = {
    write: RateLimit.limiter({ windowMs: 60000, max: parseInt(process.env.RATE_LIMIT_WRITES, 10) || 120 }),
    register: RateLimit.limiter({ windowMs: 60000, max: parseInt(process.env.RATE_LIMIT_REGISTER, 10) || 30 }),
    login: RateLimit.limiter({ windowMs: 60000, max: parseInt(process.env.RATE_LIMIT_LOGIN, 10) || 10 })
};
app.use((req, res, next) => {
    const kind = RateLimit.classify(req.method, req.path);
    if (!kind) return next();
    const r = limits[kind].hit(req.ip || 'unknown');
    if (r.ok) return next();
    res.set('Retry-After', String(r.retryAfter));
    res.status(429).json({ error: 'Too many requests, try again in ' + r.retryAfter + ' s' });
});
// A body is read only up to what its route needs (the maps, images and models of courses and assets are the large ones)
const jsonLimited = {};
app.use((req, res, next) => {
    const lim = RateLimit.bodyLimit(req.path);
    (jsonLimited[lim] || (jsonLimited[lim] = express.json({ limit: lim })))(req, res, next);
});

const landStore = require('./world-server/land-store'), courseStore = require('./world-server/courses');

// --- DATABAS ANSLUTNING ---
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL && process.env.DATABASE_URL.includes('railway') 
       ? { rejectUnauthorized: false } 
       : false
});

// --- SCHEMA INITIALIZERING (Kan köras en gång) ---
async function initDB() {
    try {
        await pool.query(`
            CREATE TABLE IF NOT EXISTS courses (
                id SERIAL PRIMARY KEY,
                share_code VARCHAR(20) UNIQUE NOT NULL,
                name VARCHAR(255) NOT NULL,
                author VARCHAR(255) DEFAULT 'Anonymous',
                holes JSONB NOT NULL,
                targets JSONB DEFAULT '[]',
                trees JSONB DEFAULT '[]',
                terrain_heightmap TEXT,
                terrain_biomemap TEXT,
                theme_data JSONB DEFAULT '{}',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        `);
        
        // Uppdatera existerande tabell om den saknar kolumnen
        try {
            await pool.query(`ALTER TABLE courses ADD COLUMN theme_data JSONB DEFAULT '{}';`);
            console.log("Database Migration: Added theme_data to courses");
        } catch (e) {
            // Kolumnen finns troligen redan
        }
        
        // Tabell för anpassade 3D-modeller (Assets)
        await pool.query(`
            CREATE TABLE IF NOT EXISTS custom_assets (
                id VARCHAR(50) PRIMARY KEY,
                name VARCHAR(255) NOT NULL,
                category VARCHAR(50) NOT NULL,
                subcategory VARCHAR(50) NOT NULL,
                icon VARCHAR(10),
                file_data TEXT NOT NULL,
                config JSONB NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        `);

        // Tabell för dynamiska miljöinställningar (Biomes)
        await pool.query(`
            CREATE TABLE IF NOT EXISTS biomes (
                id VARCHAR(50) PRIMARY KEY,
                name VARCHAR(255) NOT NULL,
                config JSONB NOT NULL,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        `);

        // Tabell för officiella startplattor (Starter Plates / Plattformar)
        await pool.query(`
            CREATE TABLE IF NOT EXISTS starter_plates (
                id VARCHAR(50) PRIMARY KEY,
                world VARCHAR(20) NOT NULL,
                name VARCHAR(255) NOT NULL,
                name_sv VARCHAR(255),
                description TEXT,
                description_sv TEXT,
                badge VARCHAR(50),
                badge_class VARCHAR(50) DEFAULT 'badge-green',
                features TEXT,
                features_sv TEXT,
                preview_image TEXT,
                course_data JSONB NOT NULL,
                sort_order INT DEFAULT 0,
                is_active BOOLEAN DEFAULT true,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        `);

        try {
            await pool.query(`CREATE INDEX IF NOT EXISTS idx_starter_plates_world ON starter_plates(world);`);
            await pool.query(`ALTER TABLE courses ADD COLUMN IF NOT EXISTS cover_image TEXT;`);
            await pool.query(`ALTER TABLE courses ADD COLUMN IF NOT EXISTS likes INT DEFAULT 0;`);
            await pool.query(`ALTER TABLE courses ADD COLUMN IF NOT EXISTS is_draft BOOLEAN DEFAULT false;`);
            await pool.query(`ALTER TABLE courses ADD COLUMN IF NOT EXISTS is_range BOOLEAN DEFAULT false;`);
        } catch(e) {}

        // --- Platform v2: Users & Ownership ---
        await pool.query(`
            CREATE TABLE IF NOT EXISTS users (
                id VARCHAR(50) PRIMARY KEY,
                display_name VARCHAR(255) DEFAULT 'Golfer',
                email VARCHAR(255),
                auth_provider VARCHAR(20) DEFAULT 'device',
                is_premium BOOLEAN DEFAULT false,
                premium_plan VARCHAR(20),
                premium_until TIMESTAMP,
                builder_score INT DEFAULT 0,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        `);

        try {
            await pool.query(`ALTER TABLE courses ADD COLUMN IF NOT EXISTS owner_id VARCHAR(50);`);
            await pool.query(`ALTER TABLE courses ADD COLUMN IF NOT EXISTS version INT DEFAULT 1;`);
            await pool.query(`ALTER TABLE courses ADD COLUMN IF NOT EXISTS play_count INT DEFAULT 0;`);
            await pool.query(`ALTER TABLE courses ADD COLUMN IF NOT EXISTS hole_count INT;`);
            await pool.query(`ALTER TABLE courses ADD COLUMN IF NOT EXISTS total_par INT;`);
            await pool.query(`ALTER TABLE courses ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP;`);
            await pool.query(`ALTER TABLE courses ADD COLUMN IF NOT EXISTS is_hidden BOOLEAN DEFAULT false;`);
        } catch(e) {}

        // Leaderboard table
        await pool.query(`
            CREATE TABLE IF NOT EXISTS course_records (
                id SERIAL PRIMARY KEY,
                course_code VARCHAR(20) NOT NULL,
                course_version INT DEFAULT 1,
                player_id VARCHAR(50),
                player_name VARCHAR(255),
                input_mode VARCHAR(20) NOT NULL DEFAULT 'SWING_METER',
                lm_device VARCHAR(50),
                total_score INT,
                score_vs_par INT,
                hole_scores JSONB,
                stats JSONB,
                flagged BOOLEAN DEFAULT false,
                tournament_id VARCHAR(20),
                played_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        `);
        // one record per player, course and round id: the database settles two requests of the same round that arrive together
        // (the client retries after 20 s while the first request may still be running)
        try {
            await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS course_records_round_uniq
                ON course_records (course_code, player_id, (stats->>'round_id')) WHERE stats->>'round_id' IS NOT NULL`);
        } catch (e) { console.warn('⚠️ Could not create the round id index:', e.message); }

        // Tournaments table
        await pool.query(`
            CREATE TABLE IF NOT EXISTS tournaments (
                id VARCHAR(20) PRIMARY KEY,
                name VARCHAR(255) NOT NULL,
                course_code VARCHAR(20) NOT NULL,
                created_by VARCHAR(50),
                input_mode VARCHAR(20) DEFAULT 'ANY',
                starts_at TIMESTAMP NOT NULL,
                ends_at TIMESTAMP NOT NULL,
                max_players INT DEFAULT 0,
                is_public BOOLEAN DEFAULT true,
                description TEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        `);

        // Course Collections table
        await pool.query(`
            CREATE TABLE IF NOT EXISTS course_collections (
                id VARCHAR(20) PRIMARY KEY,
                name VARCHAR(255) NOT NULL,
                author VARCHAR(255) DEFAULT 'Anonymous',
                type VARCHAR(2) NOT NULL,
                plates JSONB NOT NULL DEFAULT '[]',
                total_par INT,
                cover_image TEXT,
                owner_id VARCHAR(50),
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        `);

        // A collection has the stroke index and rating of all its holes together (worked out from its plates, kept up to date when one is published again)
        try {
            await pool.query(`ALTER TABLE course_collections ADD COLUMN IF NOT EXISTS stroke_index JSONB;`);
            await pool.query(`ALTER TABLE course_collections ADD COLUMN IF NOT EXISTS course_rating DECIMAL(4,1);`);
            await pool.query(`ALTER TABLE course_collections ADD COLUMN IF NOT EXISTS slope_rating INT;`);
            // the holes a plate of the collection has: NULL (3, as a player builds a plate) or 1 (a real course: one hole a plate, collections-core.js)
            await pool.query(`ALTER TABLE course_collections ADD COLUMN IF NOT EXISTS plate_holes SMALLINT;`);
        } catch(e) {}

        // Migration for existing course_records without tournament_id
        try {
            await pool.query(`ALTER TABLE course_records ADD COLUMN IF NOT EXISTS tournament_id VARCHAR(20);`);
        } catch(e) {}

        // Asset Presets (user favorite lists of 3D figures)
        await pool.query(`
            CREATE TABLE IF NOT EXISTS asset_presets (
                id VARCHAR(20) PRIMARY KEY,
                user_id VARCHAR(50) NOT NULL,
                name VARCHAR(255) NOT NULL,
                assets JSONB NOT NULL DEFAULT '[]',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        `);
        try {
            await pool.query(`CREATE INDEX IF NOT EXISTS idx_asset_presets_user ON asset_presets(user_id);`);
        } catch(e) {}

        // --- HCP System migrations ---
        try {
            await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS token_hash VARCHAR(64);`);
            await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS handicap_index DECIMAL(4,1);`);
            await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS handicap_rounds INT DEFAULT 0;`);
            await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS handicap_history JSONB DEFAULT '[]';`);
            await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS handicap_updated TIMESTAMP;`);
            await pool.query(`ALTER TABLE courses ADD COLUMN IF NOT EXISTS course_rating DECIMAL(4,1);`);
            await pool.query(`ALTER TABLE courses ADD COLUMN IF NOT EXISTS slope_rating INT DEFAULT 113;`);
            await pool.query(`ALTER TABLE courses ADD COLUMN IF NOT EXISTS stroke_index JSONB;`);
            // the builder's own definitions (greens, fairways, bunkers, tee boxes ...): lets the owner open a published course in the builder again
            await pool.query(`ALTER TABLE courses ADD COLUMN IF NOT EXISTS builder_holes JSONB;`);
            await pool.query(`ALTER TABLE course_records ADD COLUMN IF NOT EXISTS handicap_at_play DECIMAL(4,1);`);
            await pool.query(`ALTER TABLE course_records ADD COLUMN IF NOT EXISTS score_differential DECIMAL(5,1);`);
            await pool.query(`ALTER TABLE course_records ADD COLUMN IF NOT EXISTS net_score INT;`);
            await pool.query(`ALTER TABLE course_records ADD COLUMN IF NOT EXISTS stableford_points INT;`);
        } catch(e) { console.log('HCP migration note:', e.message); }

        // Ratings: one per player and course (or range), 1 to 5 stars, changeable
        try {
            await pool.query(`
                CREATE TABLE IF NOT EXISTS course_ratings (
                    share_code VARCHAR(20) NOT NULL,
                    user_id VARCHAR(80) NOT NULL,
                    stars SMALLINT NOT NULL CHECK (stars BETWEEN 1 AND 5),
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    PRIMARY KEY (share_code, user_id)
                );
            `);
        } catch(e) { console.log('Ratings migration note:', e.message); }

        // Approach tests on a range: one row per finished test (its score worked out here from its shots), for the range's leaderboard
        try {
            await pool.query(`
                CREATE TABLE IF NOT EXISTS approach_results (
                    id SERIAL PRIMARY KEY,
                    range_code VARCHAR(20) NOT NULL,
                    test_key VARCHAR(24) NOT NULL,
                    user_id VARCHAR(80) NOT NULL,
                    player_name VARCHAR(40),
                    score SMALLINT NOT NULL,
                    greens SMALLINT,
                    prox REAL,
                    shots JSONB,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                );
            `);
            await pool.query(`CREATE INDEX IF NOT EXISTS approach_results_board ON approach_results (range_code, test_key, user_id, score DESC)`);
        } catch(e) { console.log('Approach results migration note:', e.message); }

        // The shot bank: every range shot a player has hit, on every device they use (shot-bank-core.js). Never deleted: a new range session
        // on a device clears only the device's list. One row per player and shot (client_id, made on the device), so a shot sent twice is kept once.
        // player_id is the account (users.account_id of the device that sent it, or the device itself); device_id the device that sent it first.
        try {
            await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS account_id VARCHAR(80);`);
            await pool.query(`
                CREATE TABLE IF NOT EXISTS shots (
                    id BIGSERIAL PRIMARY KEY,
                    player_id VARCHAR(80) NOT NULL,
                    client_id VARCHAR(80) NOT NULL,
                    device_id VARCHAR(80),
                    shot_at TIMESTAMPTZ NOT NULL,
                    range_key VARCHAR(80),
                    source VARCHAR(4) NOT NULL,
                    club VARCHAR(4),
                    ball_speed REAL, club_speed REAL, launch REAL, hla REAL, spin REAL, spin_axis REAL,
                    club_path REAL, face_to_path REAL, aoa REAL,
                    carry REAL, total REAL, offline_m REAL, apex REAL, carry_std REAL, total_std REAL,
                    lm_device VARCHAR(64),
                    estimated JSONB, review JSONB, accepted BOOLEAN NOT NULL DEFAULT false, practice JSONB, raw JSONB,
                    edited_at BIGINT NOT NULL,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                    UNIQUE (player_id, client_id)
                );
            `);
            await pool.query(`CREATE INDEX IF NOT EXISTS shots_player_time ON shots (player_id, shot_at DESC, id DESC)`);
            // the training session a shot was hit in and the ball flight that worked out its distances (shot-bank-core.js); NULL for older shots
            await pool.query(`ALTER TABLE shots ADD COLUMN IF NOT EXISTS training_session_id VARCHAR(80);`);
            await pool.query(`ALTER TABLE shots ADD COLUMN IF NOT EXISTS physics_version VARCHAR(32);`);
            // across the target line where it came down in standard conditions (lm-shot-review.js standard): the side spread of Training Lab
            await pool.query(`ALTER TABLE shots ADD COLUMN IF NOT EXISTS offline_std REAL;`);
            // a shot of a Golf Combine 9 test (combine-core.js), and the finished tests: one row per player and test, written once
            await pool.query(`ALTER TABLE shots ADD COLUMN IF NOT EXISTS combine JSONB;`);
            await pool.query(`CREATE INDEX IF NOT EXISTS shots_player_combine ON shots (player_id, (combine->>'test'))`);
            await pool.query(`
                CREATE TABLE IF NOT EXISTS combine_results (
                    id BIGSERIAL PRIMARY KEY,
                    player_id VARCHAR(80) NOT NULL,
                    test_id VARCHAR(80) NOT NULL,
                    level VARCHAR(12) NOT NULL,
                    total REAL NOT NULL,
                    official BOOLEAN NOT NULL,
                    physics_version VARCHAR(32) NOT NULL,
                    shots JSONB NOT NULL,
                    started_at TIMESTAMPTZ NOT NULL,
                    finished_at TIMESTAMPTZ NOT NULL,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                    UNIQUE (player_id, test_id)
                );
            `);
            await pool.query(`CREATE INDEX IF NOT EXISTS shots_player_session ON shots (player_id, training_session_id)`);
            // What a launch monitor itself made of a shot (shot-reference.js): its own carry, total and side, kept apart from the game's ball
            // flight so the flight can be checked against it (shot-diagnostics.js). origin: live (with the shot, from the bridge) or import (a
            // file from the launch monitor's app, matched to the shot). Written once per shot, origin and source; it never changes a shot or a score.
            await pool.query(`
                CREATE TABLE IF NOT EXISTS shot_references (
                    id BIGSERIAL PRIMARY KEY,
                    player_id VARCHAR(80) NOT NULL,
                    shot_client_id VARCHAR(80) NOT NULL,
                    origin VARCHAR(8) NOT NULL,
                    source VARCHAR(64) NOT NULL,
                    quality VARCHAR(20) NOT NULL,
                    carry_m REAL, total_m REAL, side_m REAL,
                    orig JSONB NOT NULL,
                    import_id VARCHAR(40),
                    import_line INT,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                    UNIQUE (player_id, shot_client_id, origin, source)
                );
            `);
            await pool.query(`
                CREATE TABLE IF NOT EXISTS device_links (
                    code_hash VARCHAR(64) PRIMARY KEY,
                    account_id VARCHAR(80) NOT NULL,
                    expires_at TIMESTAMPTZ NOT NULL,
                    used_by VARCHAR(80),
                    used_at TIMESTAMPTZ
                );
            `);
        } catch(e) { console.log('Shot bank migration note:', e.message); }

        // the real land fetched for the world map (world-server/land-store.js)
        try {
            await pool.query(landStore.TABLE);
            await pool.query('CREATE INDEX IF NOT EXISTS world_lands_place ON world_lands (south, west)');
        } catch(e) { console.log('World lands migration note:', e.message); }
        // the courses drawn on that land (world-server/courses.js)
        try { await pool.query(courseStore.TABLE); } catch(e) { console.log('World courses migration note:', e.message); }

        console.log("✅ Database schema ready (v3 — HCP system)");
    } catch(err) {
        console.error("❌ Database schema error:", err);
    }
}

// Kör initDB om DATABASE_URL finns
// SCHEMA_READY: every table and column above exists (the e2e tests wait for it before they write rows of their own)
let SCHEMA_READY = !process.env.DATABASE_URL;
if(process.env.DATABASE_URL) {
    initDB().then(() => { SCHEMA_READY = true; });
}

// --- HEALTH & DB CHECK ---
let DB_AVAILABLE = false;

// Check DB connectivity once at startup
if (process.env.DATABASE_URL) {
    pool.query('SELECT 1').then(() => {
        DB_AVAILABLE = true;
        console.log('✅ Database connection confirmed');
    }).catch(err => {
        DB_AVAILABLE = false;
        console.warn('⚠️ Database not reachable, running in local dev mode (empty API responses)');
    });
}

app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', db_connected: DB_AVAILABLE, schema_ready: SCHEMA_READY });
});

// Middleware: If no database, return graceful empty responses
function requireDB(req, res, next) {
    if (!DB_AVAILABLE) {
        // Return empty arrays for GET, error for POST
        if (req.method === 'GET') return res.json([]);
        return res.status(503).json({ error: 'No database configured (local dev mode)' });
    }
    next();
}

// --- ADMIN AUTH & TOKENS ---
// The admin password comes from ADMIN_PASSWORD. The built-in one is for local development only: on a deployed server (NODE_ENV=production, or Railway)
// without the variable the admin login is off (503) rather than open to a password anyone can read in the code.
const IS_DEPLOYED = process.env.NODE_ENV === 'production' || !!process.env.RAILWAY_ENVIRONMENT || !!process.env.RAILWAY_PROJECT_ID;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || (IS_DEPLOYED ? null : 'golfadmin123');
if (!ADMIN_PASSWORD) console.warn('ADMIN_PASSWORD is not set: the admin login is off until it is');
function adminPasswordOk(pw) {   // constant time: the two sides are hashed to the same length first
    if (!ADMIN_PASSWORD || typeof pw !== 'string' || !pw) return false;
    const a = crypto.createHash('sha256').update(pw).digest(), b = crypto.createHash('sha256').update(ADMIN_PASSWORD).digest();
    return crypto.timingSafeEqual(a, b);
}
const activeAdminTokens = new Map(); // token -> { expiresAt: number }

function generateAdminToken() {
    const rand = crypto.randomBytes(24).toString('hex');
    const token = `adm_${Date.now()}_${rand}`;
    activeAdminTokens.set(token, { expiresAt: Date.now() + 24 * 60 * 60 * 1000 });
    return token;
}

function isValidAdminToken(token) {
    if (!token) return false;
    const session = activeAdminTokens.get(token);
    if (!session) return false;
    if (Date.now() > session.expiresAt) {
        activeAdminTokens.delete(token);
        return false;
    }
    return true;
}

function requireAdmin(req, res, next) {
    const token = req.headers['x-admin-token'] || req.query.admin_token || (req.body && req.body.admin_token);
    if (isValidAdminToken(token)) {
        return next();
    }
    // Backwards compatibility for direct password verification
    const pw = (req.body && (req.body.password || req.body.adminPassword)) || req.headers['x-admin-password'];
    if (adminPasswordOk(pw)) {
        return next();
    }
    return res.status(401).json({ error: 'Unauthorized: Admin authentication required' });
}

// --- LOCAL STARTER PLATES FALLBACK FILE ---
const STARTER_PLATES_FILE = path.join(__dirname, 'data', 'starter_plates.json');

function loadLocalStarterPlates() {
    try {
        if (!fs.existsSync(STARTER_PLATES_FILE)) {
            const dataDir = path.dirname(STARTER_PLATES_FILE);
            if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
            fs.writeFileSync(STARTER_PLATES_FILE, JSON.stringify([]));
            return [];
        }
        const raw = fs.readFileSync(STARTER_PLATES_FILE, 'utf8');
        return JSON.parse(raw);
    } catch(e) {
        console.error('Error loading local starter plates:', e);
        return [];
    }
}

function saveLocalStarterPlates(plates) {
    try {
        const dataDir = path.dirname(STARTER_PLATES_FILE);
        if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
        fs.writeFileSync(STARTER_PLATES_FILE, JSON.stringify(plates, null, 2), 'utf8');
        return true;
    } catch(e) {
        console.error('Error saving local starter plates:', e);
        return false;
    }
}

// --- ADMIN AUTH ENDPOINTS ---
app.post('/api/admin/login', (req, res) => {
    const { password } = req.body || {};
    if (!ADMIN_PASSWORD) return res.status(503).json({ error: 'Admin login is not configured on this server' });
    if (!adminPasswordOk(password)) {
        return res.status(401).json({ error: 'Incorrect admin password' });
    }
    const token = generateAdminToken();
    const session = activeAdminTokens.get(token);
    res.json({ success: true, token, expiresAt: session.expiresAt });
});

app.post('/api/admin/logout', (req, res) => {
    const token = req.headers['x-admin-token'] || (req.body && req.body.admin_token);
    if (token) {
        activeAdminTokens.delete(token);
    }
    res.json({ success: true });
});

app.get('/api/admin/verify', (req, res) => {
    const token = req.headers['x-admin-token'] || req.query.admin_token;
    res.json({ isAdmin: isValidAdminToken(token) });
});

// Hämta kurser för admin (inklusive drafts) för att kunna främja till platta
app.get('/api/admin/courses', requireAdmin, async (req, res) => {
    try {
        if (DB_AVAILABLE) {
            const result = await pool.query(`
                SELECT share_code, name, author, is_draft, cover_image, hole_count, total_par, created_at 
                FROM courses 
                ORDER BY created_at DESC 
                LIMIT 100
            `);
            res.json(result.rows);
        } else {
            res.json([]);
        }
    } catch(err) {
        console.error('GET /api/admin/courses error:', err);
        res.status(500).json({ error: 'Database error' });
    }
});

// The id in x-user-id is not a secret (it is the key to the account), so it is backed by a token the device keeps (x-user-token, see device-token.js).
// The server keeps only a hash of it. The first token it sees for an id is taken as that device's; from then on the id counts only with the same
// token. An id that has no token yet (an account whose device has not been online since this was added) still works without one, until it claims.
function withoutSecret(row) { const out = Object.assign({}, row); delete out.token_hash; return out; }
function tokenHash(t) { return crypto.createHash('sha256').update(String(t)).digest('hex'); }
function validToken(t) { return typeof t === 'string' && /^[0-9a-f]{64}$/.test(t); }
async function checkDevice(req, createRow) {
    const id = req.headers['x-user-id'];
    if (!id) return 'none';
    const token = req.headers['x-user-token'];
    if (!pool) return 'ok';
    try {
        const r = await pool.query('SELECT token_hash FROM users WHERE id = $1', [id]);
        if (r.rows.length === 0) {
            // an id with no account yet (courses and collections can be saved under one): the first token seen for it creates the account and binds it
            if (createRow === false || !validToken(token)) return 'ok';
            await pool.query(`INSERT INTO users (id, display_name, auth_provider, token_hash) VALUES ($1, 'Golfer', 'device', $2) ON CONFLICT (id) DO NOTHING`, [id, tokenHash(token)]);
            const made = await pool.query('SELECT token_hash FROM users WHERE id = $1', [id]);
            return made.rows.length && made.rows[0].token_hash === tokenHash(token) ? 'ok' : 'bad';
        }
        const stored = r.rows[0].token_hash;
        if (!stored) {
            if (!validToken(token)) return 'ok';
            const u = await pool.query('UPDATE users SET token_hash = $2 WHERE id = $1 AND token_hash IS NULL RETURNING id', [id, tokenHash(token)]);
            if (u.rows.length) return 'ok';
            const again = await pool.query('SELECT token_hash FROM users WHERE id = $1', [id]);
            return again.rows.length && again.rows[0].token_hash === tokenHash(token) ? 'ok' : 'bad';
        }
        if (!validToken(token)) return 'bad';
        const a = Buffer.from(stored), b = Buffer.from(tokenHash(token));
        return a.length === b.length && crypto.timingSafeEqual(a, b) ? 'ok' : 'bad';
    } catch (err) {
        console.error('checkDevice error:', err);
        return 'bad';
    }
}

// Auth middleware: extract user ID from header
async function authMiddleware(req, res, next) {
    const userId = req.headers['x-user-id'];
    if (!userId) {
        return res.status(401).json({ error: 'Missing x-user-id header' });
    }
    if (await checkDevice(req) === 'bad') return res.status(401).json({ error: 'This device is not the one this account belongs to' });
    req.userId = userId;
    next();
}

// Optional auth: sets req.userId if present but doesn't block (an id that comes without its device's token is treated as no one)
async function optionalAuth(req, res, next) {
    req.userId = req.headers['x-user-id'] || null;
    if (req.userId && await checkDevice(req) === 'bad') req.userId = null;
    next();
}

// A user's id is the key to their account (it is what x-user-id carries), so it never goes out in a public answer. What goes out instead is a
// reference made from it that cannot be turned back into the id and cannot be used as one, and a flag for "this is you" (the caller's own id is
// compared on the server).
const PUBLIC_REF_KEY = process.env.PUBLIC_REF_KEY || 'golf-os-public-ref-v1';
function publicRef(id) {
    return id ? crypto.createHmac('sha256', PUBLIC_REF_KEY).update(String(id)).digest('hex').slice(0, 20) : null;
}
function hideOwner(row, callerId) {
    if (!row) return row;
    const out = Object.assign({}, row), owner = out.owner_id;
    delete out.owner_id;
    out.owner_ref = publicRef(owner);
    out.is_mine = !!owner && !!callerId && owner === callerId;
    return out;
}
function hidePlayer(row, callerId) {
    if (!row) return row;
    const out = Object.assign({}, row), player = out.player_id;
    delete out.player_id;
    out.player_ref = publicRef(player);
    out.is_me = !!player && !!callerId && player === callerId;
    return out;
}

// --- AUTH ENDPOINTS ---

// Register or fetch user by device ID
app.post('/api/auth/register', requireDB, async (req, res) => {
    try {
        const { device_id, display_name } = req.body;
        if (!device_id) return res.status(400).json({ error: 'Missing device_id' });

        if (req.headers['x-user-id'] && req.headers['x-user-id'] !== device_id) return res.status(400).json({ error: 'device_id does not match x-user-id' });
        const asked = await checkDevice({ headers: { 'x-user-id': device_id, 'x-user-token': req.headers['x-user-token'] } }, false);
        if (asked === 'bad') return res.status(401).json({ error: 'This device is not the one this account belongs to' });

        // Try to find existing user
        let result = await pool.query('SELECT * FROM users WHERE id = $1', [device_id]);
        
        if (result.rows.length > 0) {
            // Existing user — return profile (never the token hash)
            return res.json(withoutSecret(result.rows[0]));
        }

        // New user — create, with the device's token if it sent one
        const token = req.headers['x-user-token'];
        result = await pool.query(
            `INSERT INTO users (id, display_name, auth_provider, token_hash) VALUES ($1, $2, 'device', $3) ON CONFLICT (id) DO UPDATE SET id = EXCLUDED.id RETURNING *`,
            [device_id, display_name || 'Golfer', validToken(token) ? tokenHash(token) : null]
        );
        console.log('👤 New user registered:', device_id.substring(0, 8) + '...');
        res.json(withoutSecret(result.rows[0]));
    } catch (err) {
        console.error('Auth register error:', err);
        res.status(500).json({ error: 'Server error' });
    }
});

// Get user profile
app.get('/api/users/:id', requireDB, async (req, res) => {
    try {
        const result = await pool.query('SELECT id, display_name, is_premium, builder_score, created_at FROM users WHERE id = $1', [req.params.id]);
        if (result.rows.length === 0) return res.status(404).json({ error: 'User not found' });
        res.json(result.rows[0]);
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});

// Update display name
app.put('/api/users/:id', requireDB, authMiddleware, async (req, res) => {
    try {
        if (req.userId !== req.params.id) return res.status(403).json({ error: 'Forbidden' });
        const { display_name } = req.body;
        if (!display_name) return res.status(400).json({ error: 'Missing display_name' });
        
        const name = display_name.trim().substring(0, 30);
        await pool.query('UPDATE users SET display_name = $1 WHERE id = $2', [name, req.params.id]);
        res.json({ success: true, display_name: name });
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});

// --- HCP API ---
app.get('/api/users/:id/handicap', requireDB, async (req, res) => {
    try {
        const user = await pool.query('SELECT handicap_index, handicap_rounds, handicap_updated FROM users WHERE id = $1', [req.params.id]);
        if (user.rows.length === 0) return res.status(404).json({ error: 'User not found' });
        const rounds = await pool.query(
            `SELECT score_differential, total_score, score_vs_par, course_code, played_at, player_name, stats FROM course_records WHERE player_id = $1 AND flagged = false AND score_differential IS NOT NULL ORDER BY played_at DESC LIMIT 20`,
            [req.params.id]
        );
        // A round through a whole collection sits on one plate's record, but its differential is for all the plates: it is shown as the whole go,
        // from the snapshot the server wrote when the go was completed (all its plates' strokes, the collection), so a row never pairs one plate's
        // strokes with the differential of the whole go, and a later change of the collection changes nothing here.
        const recent = rounds.rows.map(r => {
            const row = { score_differential: r.score_differential, total_score: r.total_score, score_vs_par: r.score_vs_par, course_code: r.course_code, played_at: r.played_at };
            const go = r.stats && r.stats.collection_go;
            if (go && typeof go === 'object') {
                row.total_score = go.total_score;
                row.score_vs_par = go.score_vs_par;
                row.course_code = null;
                row.collection_id = go.collection_id;
                row.collection_name = go.collection_name || null;
            }
            return row;
        });
        res.json({ handicap_index: user.rows[0].handicap_index, rounds_counted: user.rows[0].handicap_rounds, last_updated: user.rows[0].handicap_updated, recent_rounds: recent });
    } catch(err) { console.error('HCP fetch error:', err); res.status(500).json({ error: 'Server error' }); }
});

// The signed-in builder's own courses, drafts and published, newest first (the public list above only holds the newest 50 of everybody)
app.get('/api/my/courses', requireDB, authMiddleware, async (req, res) => {
    try {
        const result = await pool.query(`
            SELECT share_code, name, author, likes, hole_count, total_par, play_count, owner_id, version,
                   COALESCE(is_draft, false) AS is_draft, COALESCE(is_range, false) AS is_range, created_at, updated_at
            FROM courses
            WHERE owner_id = $1
              AND COALESCE(theme_data->>'_playCopy', '') <> 'true'
            ORDER BY COALESCE(updated_at, created_at) DESC
        `, [req.userId]); // no cap: the rows are small (no holes, no images) and the client treats this as the whole list
        res.json(result.rows.map(r => hideOwner(r, req.userId)));
    } catch(err) {
        console.error('GET /api/my/courses error:', err);
        res.status(500).json({ error: 'Database error' });
    }
});

// --- PUBLISHED COURSES AND RANGES: the lists everyone picks from ---
// ?q= a word in the name or author, or the share code, ?sort= new (default) | top (best rated) | popular (most played), ?offset= for the next page (50 a page),
// ?holes=18 or ?holes=1-3 the number of holes.
// real_course: built from OpenStreetMap, so a phone plays it in arcade.html too, and asks for the tee before the round.
// A course also says which tees it has, how many metres it is from each (tees, tee_lengths), and where its picture is (cover, a route of its own below:
// the picture itself is a few hundred kB). Its holes are not in the list.
// Each row carries its rating: the average stars, how many rated it, and the caller's own stars (my_rating) when they rated it.
// 'top' ranks by the average pulled towards 3 stars by 3 imagined votes, so a single 5 does not beat a 4.8 from a hundred players.
const LIST_PAGE = 50;
const HOLES_ASKED = /^(\d{1,2})(?:-(\d{1,2}))?$/;
function coverUrl(r) { return r && r.has_cover ? '/api/courses/' + encodeURIComponent(r.share_code) + '/cover?v=' + (r.cover_stamp || 0) : null; }   // another address when the course is saved again
// A small JPEG is no picture: until the covers were shown, a course published without a photo (the real courses, all 18 in one go) was saved with the
// builder's emptied canvas, which is black. A black picture of a 4K screen is 65 kB as text; the photos and the studio pictures are WebP.
const HAS_COVER = `(c.cover_image IS NOT NULL AND c.cover_image <> '' AND NOT (octet_length(c.cover_image) < 70000 AND c.cover_image LIKE 'data:image/jpeg%'))`;
const COVER_COLUMNS = `${HAS_COVER} AS has_cover, EXTRACT(EPOCH FROM COALESCE(c.updated_at, c.created_at))::bigint AS cover_stamp`;
function listQuery(isRange, q, sort, offset, userId, holes) {
    const params = [isRange, userId || ''];
    let where = `(c.is_draft = false OR c.is_draft IS NULL) AND (c.is_hidden = false OR c.is_hidden IS NULL)
                 AND COALESCE(c.is_range, false) = $1`;
    if (q) {
        params.push('%' + String(q).slice(0, 60).replace(/[\\%_]/g, ch => '\\' + ch) + '%');
        where += ` AND (c.name ILIKE $${params.length} OR c.author ILIKE $${params.length} OR c.share_code ILIKE $${params.length})`;
    }
    const asked = HOLES_ASKED.exec(String(holes || ''));
    if (asked) {
        params.push(+asked[1], +(asked[2] || asked[1]));
        where += ` AND COALESCE(NULLIF(c.hole_count, 0), 3) BETWEEN $${params.length - 1} AND $${params.length}`;   // an old row has no count: three holes, as the lists show it
    }
    const order = sort === 'top' ? `((COALESCE(rt.star_sum, 0) + 9) / (COALESCE(rt.rating_count, 0) + 3)) DESC, rt.rating_count DESC NULLS LAST, COALESCE(c.updated_at, c.created_at) DESC`
        : sort === 'popular' ? `COALESCE(c.play_count, 0) DESC, COALESCE(c.updated_at, c.created_at) DESC`
        : `COALESCE(c.updated_at, c.created_at) DESC`;
    params.push(LIST_PAGE, Math.max(0, Math.min(100000, parseInt(offset, 10) || 0)));
    const sql = `
        SELECT c.share_code, c.name, c.author, c.likes, c.hole_count, c.total_par, c.play_count, c.owner_id, c.version, c.created_at,
               COALESCE(c.theme_data->>'mapSource', '') <> '' AS real_course,
               CASE WHEN NOT COALESCE(c.is_range, false) AND jsonb_typeof(c.holes) = 'array'
                    THEN (SELECT jsonb_agg(jsonb_build_object('flag', h->'flag', 'tees', h->'tees') ORDER BY n) FROM jsonb_array_elements(c.holes) WITH ORDINALITY AS e(h, n)) END AS tee_holes,
               ${COVER_COLUMNS},
               rt.rating_avg, COALESCE(rt.rating_count, 0) AS rating_count, mr.stars AS my_rating
        FROM courses c
        LEFT JOIN (SELECT share_code, AVG(stars)::float AS rating_avg, SUM(stars)::float AS star_sum, COUNT(*)::int AS rating_count
                   FROM course_ratings GROUP BY share_code) rt ON rt.share_code = c.share_code
        LEFT JOIN course_ratings mr ON mr.share_code = c.share_code AND mr.user_id = $2
        WHERE ${where}
        ORDER BY ${order}
        LIMIT $${params.length - 1} OFFSET $${params.length}`;
    return { sql: sql, params: params };
}
function listRow(r, userId, isRange) {
    const out = hideOwner(r, userId);
    out.rating_avg = r.rating_avg === null || r.rating_avg === undefined ? null : Math.round(r.rating_avg * 10) / 10;
    out.rating_count = r.rating_count || 0;
    out.my_rating = r.my_rating || null;
    if (!isRange) {
        out.tees = collectionsCore.teesOf(r.tee_holes);
        out.tee_lengths = collectionsCore.teeLengths(r.tee_holes);
        out.cover = coverUrl(r);
    }
    delete out.tee_holes; delete out.has_cover; delete out.cover_stamp;
    return out;
}
async function listPublished(req, res, isRange) {
    try {
        const lq = listQuery(isRange, req.query.q, req.query.sort, req.query.offset, req.userId, req.query.holes);
        const result = await pool.query(lq.sql, lq.params);
        res.json(result.rows.map(r => listRow(r, req.userId, isRange)));
    } catch(err) {
        console.error(err);
        res.status(500).json({ error: 'Database error' });
    }
}
app.get('/api/courses', requireDB, optionalAuth, (req, res) => listPublished(req, res, false));

// A course's picture, as an image: it is saved as a data URL (the builder takes it when the course is published). Only the picture types a canvas
// writes are sent, whatever the row holds: the text comes from the page that saved it, and an SVG could carry a script.
app.get('/api/courses/:code/cover', requireDB, async (req, res) => {
    try {
        const row = (await pool.query(`SELECT cover_image FROM courses c WHERE share_code = $1 AND COALESCE(is_hidden, false) = false AND ${HAS_COVER}`, [req.params.code.toUpperCase()])).rows[0];
        const m = row && /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(row.cover_image || '');
        if (!m) return res.status(404).json({ error: 'No cover' });
        res.set({ 'Content-Type': 'image/' + m[1], 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'public, max-age=604800' });
        res.send(Buffer.from(m[2], 'base64'));
    } catch(err) {
        console.error('Cover error:', err);
        res.status(500).json({ error: 'Database error' });
    }
});

// A course's (or range's) rating: the average, how many, the caller's own stars, and whether it is the caller's own (which they cannot rate)
async function ratingOf(code, userId) {
    const agg = (await pool.query('SELECT AVG(stars)::float AS avg, COUNT(*)::int AS n FROM course_ratings WHERE share_code = $1', [code])).rows[0];
    const mine = userId ? (await pool.query('SELECT stars FROM course_ratings WHERE share_code = $1 AND user_id = $2', [code, userId])).rows[0] : null;
    return { rating_avg: agg.avg === null ? null : Math.round(agg.avg * 10) / 10, rating_count: agg.n || 0, my_rating: mine ? mine.stars : null };
}
app.get('/api/courses/:code/rating', requireDB, optionalAuth, async (req, res) => {
    try {
        const code = req.params.code.toUpperCase();
        const c = (await pool.query('SELECT owner_id FROM courses WHERE share_code = $1', [code])).rows[0];
        if (!c) return res.status(404).json({ error: 'Course not found' });
        res.json(Object.assign(await ratingOf(code, req.userId), { is_mine: !!c.owner_id && c.owner_id === req.userId }));
    } catch(err) {
        console.error(err);
        res.status(500).json({ error: 'Database error' });
    }
});
// Rate a published course or range, 1 to 5 stars: one rating per player, a new one replaces theirs. Not one's own, not a draft or a hidden one
app.post('/api/courses/:code/rating', requireDB, authMiddleware, async (req, res) => {
    try {
        const code = req.params.code.toUpperCase();
        const stars = Number(req.body && req.body.stars);
        if (!Number.isInteger(stars) || stars < 1 || stars > 5) return res.status(400).json({ error: 'stars must be a whole number from 1 to 5' });
        const c = (await pool.query('SELECT owner_id, is_draft, is_hidden FROM courses WHERE share_code = $1', [code])).rows[0];
        if (!c || c.is_draft || c.is_hidden) return res.status(404).json({ error: 'Course not found' });
        if (c.owner_id && c.owner_id === req.userId) return res.status(403).json({ error: 'You cannot rate your own course' });
        await pool.query(`INSERT INTO course_ratings (share_code, user_id, stars) VALUES ($1, $2, $3)
                          ON CONFLICT (share_code, user_id) DO UPDATE SET stars = EXCLUDED.stars, updated_at = CURRENT_TIMESTAMP`, [code, req.userId, stars]);
        res.json(Object.assign({ success: true }, await ratingOf(code, req.userId)));
    } catch(err) {
        console.error(err);
        res.status(500).json({ error: 'Database error' });
    }
});

app.post('/api/courses/:share_code/like', requireDB, async (req, res) => {
    try {
        const code = req.params.share_code.toUpperCase();
        const result = await pool.query(`
            UPDATE courses 
            SET likes = COALESCE(likes, 0) + 1 
            WHERE share_code = $1 
            RETURNING likes
        `, [code]);
        res.json({ success: true, likes: result.rows[0] ? result.rows[0].likes : 0 });
    } catch(err) {
        console.error(err);
        res.status(500).json({ error: 'Database error' });
    }
});

// --- LEADERBOARD API ---

// Submit round result
app.post('/api/courses/:code/results', requireDB, optionalAuth, async (req, res) => {
    try {
        const code = req.params.code.toUpperCase();
        const { total_score, score_vs_par, hole_scores, input_mode, lm_device, stats, player_name } = req.body;
        
        if (!total_score && total_score !== 0) return res.status(400).json({ error: 'Missing total_score' });
        // the physics lab (typed numbers, MANUAL) is for testing the ball physics: its rounds are never filed (arcade-swing-engine.js)
        if (input_mode === 'MANUAL') return res.status(400).json({ error: 'Physics lab rounds are not filed' });
        
        // Get current course version + hole_count for sanity check
        const courseResult = await pool.query(
            'SELECT version, hole_count, owner_id, is_draft FROM courses WHERE share_code = $1', [code]
        );
        if (courseResult.rows.length === 0) return res.status(404).json({ error: 'Course not found' });
        // an unpublished draft is a builder preview: its rounds never reach the leaderboard, handicap or play counts
        if (courseResult.rows[0].is_draft === true) return res.json({ success: true, skipped: 'draft' });
        
        const course = courseResult.rows[0];
        const courseVersion = course.version || 1;
        const holeCount = course.hole_count || 3;

        // A retry of a round that was already filed (the answer got lost on the way back) must not file it twice: the client names
        // the round in stats.round_id, and the same player's record with that id is answered again, without touching play count or handicap.
        const roundId = stats && typeof stats.round_id === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(stats.round_id) ? stats.round_id : null;
        const keyed = !!(roundId && req.userId && req.userId !== 'anonymous');
        // the answer for a round that is already filed: its record again, nothing counted twice
        const answerDuplicate = async () => {
            const dup = await pool.query(
                `SELECT id, total_score, flagged FROM course_records
                 WHERE course_code = $1 AND player_id = $2 AND stats->>'round_id' = $3 LIMIT 1`,
                [code, req.userId, roundId]
            );
            if (dup.rows.length === 0) return false;
            const d = dup.rows[0];
            const posDup = await pool.query(
                `SELECT COUNT(*) + 1 as position FROM course_records
                 WHERE course_code = $1 AND course_version = $2 AND total_score < $3 AND flagged = false`,
                [code, courseVersion, d.total_score]
            );
            // the go's differential is derived from the records too: redo it, in case the first request stopped before it
            if (coll && d.flagged !== true && collSeat === '0') await finalizeCollectionRound(pool, coll, collId, collRoundId, req.userId, collSeat);
            // the handicap is derived from the records: redo it, in case the first request stopped before it
            const hcpDup = d.flagged === true ? null : await updateHandicapIndex(req.userId, pool);
            res.json({ success: true, duplicate: true, record_id: d.id, position: parseInt(posDup.rows[0].position), flagged: d.flagged === true, handicap: { new: hcpDup } });
            return true;
        };
        // A plate of a collection is not a round of its own for the handicap: the whole go counts once, on the collection's rating
        // (filed when the last plate has come in). The collection must exist and list this plate, or the record is an ordinary one.
        let coll = null;
        const collId = stats && typeof stats.collection_id === 'string' && /^[A-Za-z0-9]{1,20}$/.test(stats.collection_id) ? stats.collection_id.toUpperCase() : null;
        const collRoundId = stats && typeof stats.collection_round_id === 'string' && stats.collection_round_id.length <= 64 ? stats.collection_round_id : null;
        if (collId && collRoundId) {
            const cr = await pool.query('SELECT id, name, type, plates, plate_holes, course_rating, slope_rating FROM course_collections WHERE id = $1', [collId]);
            if (cr.rows.length > 0) {
                const cp = (typeof cr.rows[0].plates === 'string' ? JSON.parse(cr.rows[0].plates) : cr.rows[0].plates) || [];
                if (cp.map(collectionsCore.plateCode).indexOf(code) >= 0) coll = await ensureCollectionRatings(pool, cr.rows[0]);
            }
        }
        // The signed-in account is the player in seat 0 (the game submits every local player under the same account: only the account holder's go counts
        // for the handicap, a guest's does not)
        const collSeat = String(stats && stats.player_slot !== undefined && stats.player_slot !== null ? stats.player_slot : (player_name || req.body.player_name || 'Anonymous'));
        if (keyed && await answerDuplicate()) return;
        
        // the stats are the client's own; the snapshot of a whole collection round (collection_go) is written by the server only
        const storedStats = (stats && typeof stats === 'object' && !Array.isArray(stats)) ? Object.assign({}, stats) : {};
        delete storedStats.collection_go;

        // Sanity check: flag suspicious scores
        let flagged = false;
        if (total_score < holeCount) flagged = true;          // Under 1 per hole = suspicious
        if (total_score > holeCount * 10) flagged = true;     // Over 10 per hole = suspicious
        
        // The game submits every local player's round under the one signed-in account. The account is the player in seat 0; a round from another seat
        // is a guest's: it is on the course's leaderboard under the guest's name, but it does not count for the account's handicap. A client that does not
        // say which seat it is (an older page, another app) is the account holder, as before.
        const guest = !!(stats && stats.player_slot !== undefined && stats.player_slot !== null && String(stats.player_slot) !== '0');

        // === HCP: Calculate differential ===
        let scoreDifferential = null, playerHcpAtPlay = null, netScore = null;
        if (req.userId && req.userId !== 'anonymous') {
            const hcpRes = await pool.query('SELECT handicap_index FROM users WHERE id = $1', [req.userId]);
            if (hcpRes.rows.length > 0) playerHcpAtPlay = hcpRes.rows[0].handicap_index;
            const ratRes = (coll || guest) ? { rows: [] } : await pool.query('SELECT course_rating, slope_rating FROM courses WHERE share_code = $1', [code]);
            if (ratRes.rows.length > 0 && ratRes.rows[0].course_rating) {
                const cr = parseFloat(ratRes.rows[0].course_rating), sr = parseInt(ratRes.rows[0].slope_rating) || 113;
                scoreDifferential = calculateScoreDifferential(total_score, cr, sr);
                if (playerHcpAtPlay !== null) netScore = total_score - Math.round(playerHcpAtPlay * (sr / 113));
            }
        }
        
        // Save result: the record and the counters that go with it are one unit, so a failure can never leave a filed round without its
        // play count (a retry of the same round would then be answered as a duplicate and the count would stay short).
        let result;
        const db = await pool.connect();
        try {
            await db.query('BEGIN');
            result = await db.query(
                `INSERT INTO course_records 
                (course_code, course_version, player_id, player_name, input_mode, lm_device, total_score, score_vs_par, hole_scores, stats, flagged, handicap_at_play, score_differential, net_score)
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
                RETURNING id`,
                [
                    code, courseVersion,
                    req.userId || 'anonymous',
                    player_name || req.body.player_name || 'Anonymous',
                    input_mode || 'SWING_METER',
                    lm_device || null,
                    total_score,
                    score_vs_par || 0,
                    JSON.stringify(hole_scores || []),
                    JSON.stringify(storedStats),
                    flagged,
                    playerHcpAtPlay, scoreDifferential, netScore
                ]
            );
            // Increment play_count on course
            await db.query('UPDATE courses SET play_count = COALESCE(play_count, 0) + 1 WHERE share_code = $1', [code]);
            // Increment builder_score for course owner
            if (course.owner_id) {
                await db.query('UPDATE users SET builder_score = builder_score + 1 WHERE id = $1', [course.owner_id]);
            }
            await db.query('COMMIT');
        } catch (e) {
            try { await db.query('ROLLBACK'); } catch (e2) { /* the connection is gone */ }
            // the same round arrived twice at once and the other request filed it first: answer with that record
            if (keyed && e.code === '23505' && await answerDuplicate()) return;
            throw e;
        } finally {
            db.release();
        }
        
        // The last plate of a collection round is in: the round's differential, on the collection's rating, goes on the record that completed it
        let collDifferential = null;
        if (coll && collSeat === '0' && req.userId && req.userId !== 'anonymous' && !flagged) {
            const fin = await finalizeCollectionRound(pool, coll, collId, collRoundId, req.userId, collSeat);
            if (fin && fin.recordId === result.rows[0].id) collDifferential = fin.differential;
        }

        // Update HCP (derived from the records, recomputed on every round: it can be redone at any time)
        let newHcp = null;
        if (req.userId && req.userId !== 'anonymous' && !flagged && !guest) {
            newHcp = await updateHandicapIndex(req.userId, pool);
        }
        
        // Return leaderboard position
        const posResult = await pool.query(
            `SELECT COUNT(*) + 1 as position FROM course_records 
             WHERE course_code = $1 AND course_version = $2 AND total_score < $3 AND flagged = false`,
            [code, courseVersion, total_score]
        );
        
        res.json({ 
            success: true, 
            record_id: result.rows[0].id,
            position: parseInt(posResult.rows[0].position),
            flagged: flagged,
            handicap: { previous: playerHcpAtPlay, new: newHcp, differential: coll ? collDifferential : scoreDifferential }
        });
    } catch(err) {
        console.error('Error saving result:', err);
        res.status(500).json({ error: 'Server error' });
    }
});

// Get leaderboard for a course
app.get('/api/courses/:code/leaderboard', requireDB, optionalAuth, async (req, res) => {
    try {
        const code = req.params.code.toUpperCase();
        const mode = req.query.mode;      // 'LAUNCH_MONITOR' | 'SWING_METER' | undefined (all)
        const period = req.query.period;  // 'month' | 'all' | undefined (all)
        
        let filters = ['course_code = $1', 'flagged = false'];
        let params = [code];
        let paramIdx = 2;
        
        // Filter by current version
        const vResult = await pool.query('SELECT version FROM courses WHERE share_code = $1', [code]);
        if (vResult.rows.length > 0) {
            filters.push(`course_version = $${paramIdx}`);
            params.push(vResult.rows[0].version || 1);
            paramIdx++;
        }
        
        // Filter by input mode
        if (mode && (mode === 'LAUNCH_MONITOR' || mode === 'SWING_METER')) {
            filters.push(`input_mode = $${paramIdx}`);
            params.push(mode);
            paramIdx++;
        }
        
        // Filter by time period
        if (period === 'month') {
            filters.push(`played_at > NOW() - INTERVAL '30 days'`);
        }
        
        const result = await pool.query(`
            SELECT player_name, total_score, score_vs_par, input_mode, lm_device, 
                   hole_scores, played_at, player_id
            FROM course_records 
            WHERE ${filters.join(' AND ')}
            ORDER BY total_score ASC
            LIMIT 50
        `, params);
        
        // Get total count of rounds played
        const countResult = await pool.query(
            'SELECT COUNT(*) as total FROM course_records WHERE course_code = $1 AND flagged = false', [code]
        );
        
        res.json({
            leaderboard: result.rows.map(r => hidePlayer(r, req.userId)),
            total_rounds: parseInt(countResult.rows[0].total)
        });
    } catch(err) {
        console.error('Leaderboard error:', err);
        res.status(500).json({ error: 'Server error' });
    }
});

// Generera en slumpmässig share_code
function generateShareCode() {
    return Math.random().toString(36).substring(2, 8).toUpperCase();
}

// === HCP SYSTEM: Helper Functions ===

function calculateCourseRating(holes, totalPar) {
    let totalLength = 0;
    let playableHoles = 0;
    const holesArr = typeof holes === 'string' ? JSON.parse(holes) : holes;
    holesArr.forEach(h => {
        if (h.flag && h.tees) {
            let tee = h.tees.yellow || h.tees.white || h.tees.red || h.tees.black;
            if (tee) {
                totalLength += Math.hypot(h.flag.x - tee.x, h.flag.z - tee.z);
                playableHoles++;
            }
        }
    });
    if (playableHoles === 0) return totalPar || 36;
    let expectedLength = playableHoles * 300;
    let lengthDiff = (totalLength - expectedLength) / 400;
    let cr = (totalPar || playableHoles * 4) + Math.max(-2, Math.min(4, lengthDiff));
    return Math.round(cr * 10) / 10;
}

function calculateSlopeRating(holes) {
    const holesArr = typeof holes === 'string' ? JSON.parse(holes) : holes;
    let totalLength = 0;
    let par5Count = 0;
    let playable = 0;
    holesArr.forEach(h => {
        if (h.flag && h.tees) {
            let tee = h.tees.yellow || h.tees.white || h.tees.red || h.tees.black;
            if (tee) {
                totalLength += Math.hypot(h.flag.x - tee.x, h.flag.z - tee.z);
                playable++;
                if (h.par >= 5) par5Count++;
            }
        }
    });
    if (playable === 0) return 113;
    let avgLength = totalLength / playable;
    let slope = 113 + Math.round((avgLength - 300) / 50 * 8) + (par5Count * 3);
    return Math.max(55, Math.min(155, slope));
}

function calculateStrokeIndex(holes) {
    const holesArr = typeof holes === 'string' ? JSON.parse(holes) : holes;
    let lengths = [];
    holesArr.forEach((h, i) => {
        let len = 0;
        if (h.flag && h.tees) {
            let tee = h.tees.yellow || h.tees.white || h.tees.red || h.tees.black;
            if (tee) len = Math.hypot(h.flag.x - tee.x, h.flag.z - tee.z);
        }
        lengths.push({ index: i, length: len });
    });
    lengths.sort((a, b) => b.length - a.length);
    let si = new Array(holesArr.length).fill(0);
    lengths.forEach((item, rank) => { si[item.index] = rank + 1; });
    return si;
}

// Stroke index and ratings of a collection: its plates' holes as one course (three per plate, one for a real course, in the order of the plates).
// `plateRows` are courses rows ({ holes, total_par, hole_count }) in plate order; `per` the collection (or its plate_holes).
function collectionRatings(plateRows, per) {
    const n = collectionsCore.perPlate(per);
    const holes = collectionsCore.combineHoles(plateRows.map(function (r) { return r.holes; }), n);
    const totalPar = plateRows.reduce(function (sum, r) { return sum + (r.total_par || (r.hole_count || n) * 4); }, 0);
    return {
        stroke_index: calculateStrokeIndex(holes),
        course_rating: calculateCourseRating(holes, totalPar),
        slope_rating: calculateSlopeRating(holes),
        total_par: totalPar
    };
}

// The differential of a go through a whole collection. It is worked out from the records alone and can be redone at any time (a retry of a plate
// whose first request stopped half way finishes it): the player's latest record on each of the collection's plates, in this go and on the plates as they
// are now, must be there for every plate the collection has room for. The differential then sits on the newest of those records and on no other
// record of the go. Records on other courses are never part of it, whatever their stats say.
// The player's latest record on each of the collection's plates in one go: only the collection's own plates (never other courses), on the plates as
// they are now.
async function collectionGoRecords(db, coll, collId, roundId, userId, seat) {
    const codes = (typeof coll.plates === 'string' ? JSON.parse(coll.plates) : coll.plates).map(collectionsCore.plateCode);
    const done = await db.query(
        `SELECT DISTINCT ON (r.course_code) r.id, r.total_score, r.score_vs_par, r.score_differential, r.stats->'collection_go' AS go
         FROM course_records r JOIN courses c ON c.share_code = r.course_code AND r.course_version = COALESCE(c.version, 1)
         WHERE r.stats->>'collection_id' = $1 AND r.stats->>'collection_round_id' = $2 AND r.player_id = $3
           AND COALESCE(r.stats->>'player_slot', r.player_name) = $4 AND r.course_code = ANY($5) AND r.flagged = false
         ORDER BY r.course_code, r.played_at DESC, r.id DESC`, [collId, roundId, userId, seat, codes]
    );
    return { codes: codes, rows: done.rows };
}

async function finalizeCollectionRound(db, coll, collId, roundId, userId, seat) {
    const need = collectionsCore.roomFor(coll.type, coll);
    const keys = [collId, roundId, userId, seat, null];
    const go = await collectionGoRecords(db, coll, collId, roundId, userId, seat);
    const codes = go.codes, done = { rows: go.rows };
    keys[4] = codes;
    if (!coll.course_rating || codes.length !== need) return null;
    if (done.rows.length !== need) return null;
    const total = done.rows.reduce((sum, r) => sum + r.total_score, 0);
    const carrier = done.rows.reduce((m, r) => Math.max(m, r.id), 0);
    // A go that is already finished on this record is left as it is (a retry must not rewrite what was captured when the go was completed,
    // such as the collection's name at that time); only a go that lacks its snapshot or its differential is finished here.
    const carrierRow = done.rows.find(r => r.id === carrier);
    if (carrierRow && carrierRow.go && carrierRow.score_differential !== null) return { differential: parseFloat(carrierRow.score_differential), recordId: carrier };
    const differential = calculateScoreDifferential(total, parseFloat(coll.course_rating), parseInt(coll.slope_rating) || 113);
    // The go is kept on the record that carries its differential, as it was when it was completed (the collection, its plates and the strokes):
    // the handicap history reads this and nothing else, so a later change of the collection, or a record that only claims to be part of a go, cannot
    // change what a past round shows.
    const snapshot = {
        collection_id: collId, collection_name: coll.name || null, plates: codes,
        total_score: total, score_vs_par: done.rows.reduce((sum, r) => sum + (r.score_vs_par || 0), 0)
    };
    await db.query(
        `UPDATE course_records SET score_differential = CASE WHEN id = $6 THEN $7::numeric ELSE NULL END,
                                   stats = CASE WHEN id = $6 THEN stats || jsonb_build_object('collection_go', $8::jsonb) ELSE stats - 'collection_go' END
         WHERE stats->>'collection_id' = $1 AND stats->>'collection_round_id' = $2 AND player_id = $3
           AND COALESCE(stats->>'player_slot', player_name) = $4 AND course_code = ANY($5)`, keys.concat([carrier, differential, JSON.stringify(snapshot)])
    );
    return { differential: differential, recordId: carrier };
}

// The plates of a collection, from the database, in the order the collection lists them (a plate that is gone is left out)
async function loadPlateRows(db, plateCodes) {
    if (!plateCodes.length) return [];
    const rows = await db.query('SELECT share_code, holes, total_par, hole_count FROM courses WHERE share_code = ANY($1)', [plateCodes]);
    const byCode = {};
    rows.rows.forEach(function (r) { byCode[r.share_code.toUpperCase()] = r; });
    return plateCodes.map(function (c) { return byCode[c]; }).filter(Boolean);
}

// A collection saved before stroke index and ratings existed has none: they are worked out from its plates the first time they are needed
// (the row is updated, so it happens once). A collection without plates has nothing to work out.
async function ensureCollectionRatings(db, coll) {
    if (coll.course_rating !== null && coll.course_rating !== undefined) return coll;
    const plates = (typeof coll.plates === 'string' ? JSON.parse(coll.plates) : coll.plates) || [];
    if (!Array.isArray(plates) || plates.length === 0) return coll;
    const rows = await loadPlateRows(db, plates.map(collectionsCore.plateCode));
    if (rows.length === 0) return coll;
    const r = collectionRatings(rows, coll);
    await db.query('UPDATE course_collections SET stroke_index=$1, course_rating=$2, slope_rating=$3 WHERE id=$4 AND course_rating IS NULL',
        [JSON.stringify(r.stroke_index), r.course_rating, r.slope_rating, coll.id]);
    coll.stroke_index = r.stroke_index; coll.course_rating = r.course_rating; coll.slope_rating = r.slope_rating;
    return coll;
}

// A plate was saved again: the collections it is in get their stroke index and ratings from the plates as they are now
async function refreshCollectionsOf(db, plateCode) {
    // a plate is listed as { plate_code } (older rows: the bare code, in any case)
    const cols = await db.query(
        `SELECT id, plates FROM course_collections
         WHERE CASE WHEN jsonb_typeof(plates) = 'array'
                    THEN EXISTS (SELECT 1 FROM jsonb_array_elements(plates) e
                                 WHERE upper(CASE WHEN jsonb_typeof(e) = 'string' THEN e #>> '{}' ELSE e->>'plate_code' END) = $1)
                    ELSE false END`, [plateCode.toUpperCase()]);
    for (const c of cols.rows) {
        // The collection's row is locked before its plates are read: two plates of it that are published at the same moment take turns, and the second
        // reads the first one's new holes (its transaction has committed by the time the lock is given), so the last write is never a mix of old and new.
        const locked = await db.query('SELECT id, plates, plate_holes FROM course_collections WHERE id = $1 FOR UPDATE', [c.id]);
        if (locked.rows.length === 0) continue;   // deleted while waiting
        const plates = (typeof locked.rows[0].plates === 'string' ? JSON.parse(locked.rows[0].plates) : locked.rows[0].plates) || [];
        const rows = await loadPlateRows(db, plates.map(collectionsCore.plateCode));
        const r = collectionRatings(rows, locked.rows[0]);
        await db.query('UPDATE course_collections SET stroke_index=$1, course_rating=$2, slope_rating=$3, total_par=$4 WHERE id=$5',
            [JSON.stringify(r.stroke_index), r.course_rating, r.slope_rating, r.total_par, c.id]);
    }
}

function calculateScoreDifferential(adjustedScore, courseRating, slopeRating) {
    if (!courseRating || !slopeRating || slopeRating === 0) return null;
    return Math.round(((113 / slopeRating) * (adjustedScore - courseRating)) * 10) / 10;
}

async function updateHandicapIndex(playerId, dbPool) {
    try {
        const result = await dbPool.query(
            `SELECT score_differential FROM course_records 
             WHERE player_id = $1 AND flagged = false AND score_differential IS NOT NULL
             ORDER BY played_at DESC LIMIT 20`,
            [playerId]
        );
        const rounds = result.rows.map(r => parseFloat(r.score_differential));
        if (rounds.length < 3) return null;
        
        let useCount;
        if (rounds.length <= 5) useCount = 1;
        else if (rounds.length <= 8) useCount = 2;
        else if (rounds.length <= 11) useCount = 3;
        else if (rounds.length <= 14) useCount = 5;
        else if (rounds.length <= 16) useCount = 6;
        else if (rounds.length <= 18) useCount = 7;
        else useCount = 8;
        
        rounds.sort((a, b) => a - b);
        const best = rounds.slice(0, useCount);
        const avg = best.reduce((s, v) => s + v, 0) / best.length;
        const handicapIndex = Math.round(avg * 0.96 * 10) / 10;
        const clampedHI = Math.max(0, Math.min(54.0, handicapIndex));
        
        await dbPool.query(
            `UPDATE users SET handicap_index = $1, handicap_rounds = $2, handicap_updated = NOW() WHERE id = $3`,
            [clampedHI, rounds.length, playerId]
        );
        return clampedHI;
    } catch(e) {
        console.error('HCP update error:', e.message);
        return null;
    }
}

app.post('/api/courses', requireDB, optionalAuth, async (req, res) => {
    try {
        // a course is saved by someone: without an id (or with an id whose token was refused) it would have no owner and anyone could change it
        if (!req.userId) return res.status(401).json({ error: 'Authentication required to save a course' });
        const { name, author, holes, builder_holes, targets, trees, terrain_heightmap, terrain_biomemap, terrain_watermask, is_draft, is_range, edit_code, theme_data, hole_count, total_par, new_version, cover_image } = req.body;
        
        // Validering
        if (!holes) return res.status(400).json({ error: 'Missing holes data' });

        const draftStatus = is_draft === true;
        const rangeStatus = is_range === true;
        const c_name = name || 'My Golf Course';
        const c_author = author || 'Anonymous';
        const c_theme_data = theme_data || {};
        const c_hole_count = hole_count || null;
        const c_total_par = total_par || null;

        if (edit_code) {
            // Check ownership before allowing edit
            const ownerCheck = await pool.query('SELECT owner_id, is_draft FROM courses WHERE share_code = $1', [edit_code.toUpperCase()]);
            if (ownerCheck.rows.length > 0 && ownerCheck.rows[0].owner_id) {
                // Course has an owner — require matching auth
                if (!req.userId) {
                    return res.status(401).json({ error: 'Authentication required to edit this course' });
                }
                if (ownerCheck.rows[0].owner_id !== req.userId) {
                    return res.status(403).json({ error: 'You are not the owner of this course' });
                }
            }

            // Version bump only when a course that is already published is published again; publishing a draft for the first time is version 1
            let versionBump = '';
            const wasPublished = ownerCheck.rows.length > 0 && ownerCheck.rows[0].is_draft !== true; // older courses have no flag (NULL): published, as the lists treat them
            // a published course is never taken back to a draft by a save (a second tab or device may still think it is a draft)
            if (wasPublished && draftStatus) {
                return res.status(409).json({ error: 'This course is already published. Use Publish to update it.', code: 'already_published' });
            }
            if (!draftStatus) {
                // decided from the row as the UPDATE sees it, so two overlapping first publications make the second one version 2
                versionBump = `, version = CASE WHEN is_draft IS DISTINCT FROM true THEN COALESCE(version, 1) + 1 ELSE COALESCE(version, 1) END,
                     play_count = CASE WHEN is_draft IS DISTINCT FROM true THEN 0 ELSE play_count END`;
            }

            // The course and the collections it is in are saved as one: a failure while the collections are brought up to date takes the
            // publish back too (the editor sees the error and publishes again), so no collection is left with the stroke index of the old holes.
            const txdb = await pool.connect();
            let updateResult;
            try {
                await txdb.query('BEGIN');
                updateResult = await txdb.query(
                `UPDATE courses 
                 SET name=$1, author=$2, holes=$3, targets=$4, trees=$5, terrain_heightmap=$6, terrain_biomemap=$7, 
                     is_draft=$8, theme_data=$10, is_range=$11, hole_count=$12, total_par=$13, cover_image=$14,
                     builder_holes=$15, owner_id=COALESCE(owner_id, $16),
                     course_rating=$17, slope_rating=$18, stroke_index=$19,
                     updated_at=CURRENT_TIMESTAMP ${versionBump}
                 WHERE share_code=$9 
                   AND ($8 = false OR is_draft = true) -- decided in the same statement: a request that overlaps a publish cannot take the course back to a draft
                 RETURNING share_code, version`,
                [
                    c_name, c_author, 
                    JSON.stringify(holes), JSON.stringify(targets || []), JSON.stringify(trees || []), 
                    terrain_heightmap, terrain_biomemap, draftStatus, 
                    edit_code.toUpperCase(), JSON.stringify(c_theme_data), rangeStatus,
                    c_hole_count, c_total_par, cover_image || null,
                    builder_holes ? JSON.stringify(builder_holes) : null, req.userId || null,
                    // the ratings follow the holes as they are now (a draft saved early has none worth keeping once the holes are built)
                    calculateCourseRating(holes, c_total_par), calculateSlopeRating(holes), JSON.stringify(calculateStrokeIndex(holes))
                ]
                );
                if (updateResult.rows.length > 0) await refreshCollectionsOf(txdb, updateResult.rows[0].share_code);
                await txdb.query('COMMIT');
            } catch (e) {
                try { await txdb.query('ROLLBACK'); } catch (e2) { /* the connection is gone */ }
                throw e;
            } finally {
                txdb.release();
            }
            
            if (updateResult.rows.length === 0 && draftStatus && ownerCheck.rows.length > 0) {
                // the course exists but was published between the check above and the update
                return res.status(409).json({ error: 'This course is already published. Use Publish to update it.', code: 'already_published' });
            }
            if (updateResult.rows.length > 0) {
                return res.json({ success: true, share_code: updateResult.rows[0].share_code, version: updateResult.rows[0].version });
            }
        }

        const share_code = generateShareCode();

        const result = await pool.query(
            `INSERT INTO courses 
            (share_code, name, author, holes, targets, trees, terrain_heightmap, terrain_biomemap, is_draft, theme_data, is_range, owner_id, hole_count, total_par, course_rating, slope_rating, stroke_index, cover_image, builder_holes, updated_at) 
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, CURRENT_TIMESTAMP) RETURNING share_code`,
            [
                share_code, c_name, c_author, 
                JSON.stringify(holes), JSON.stringify(targets || []), JSON.stringify(trees || []), 
                terrain_heightmap, terrain_biomemap, draftStatus, JSON.stringify(c_theme_data), rangeStatus,
                req.userId || null, c_hole_count, c_total_par,
                calculateCourseRating(holes, c_total_par), calculateSlopeRating(holes), JSON.stringify(calculateStrokeIndex(holes)), cover_image || null,
                builder_holes ? JSON.stringify(builder_holes) : null
            ]
        );

        res.json({ success: true, share_code: result.rows[0].share_code });
    } catch(err) {
        console.error("Error saving course:", err);
        res.status(500).json({ error: 'Internal Server Error' });
    }
});
// The played holes have only tees and flag: where a hole bends is taken from the builder's own definitions, so every course published with
// them is aimed right without being published again
function addPlayLines(row) {
    try {
        const parse = v => (typeof v === 'string' ? JSON.parse(v) : v);
        const built = parse(row.builder_holes), holes = parse(row.holes);
        if (!Array.isArray(built) || !Array.isArray(holes)) return;
        holes.forEach((h, i) => { if (h && h.flag && built[i]) h.playLine = AimMath.playLine(Object.assign({}, built[i], { par: h.par, tees: h.tees, flag: h.flag })); });
        row.holes = typeof row.holes === 'string' ? JSON.stringify(holes) : holes;
    } catch (e) { console.warn('Play lines:', e.message); }   // the course is played without them
}
app.get('/api/courses/:share_code', requireDB, optionalAuth, async (req, res) => {
    try {
        const result = await pool.query("SELECT * FROM courses WHERE share_code = $1", [req.params.share_code.toUpperCase()]);
        if(result.rows.length === 0) {
            return res.status(404).json({ error: 'Course not found' });
        }
        const row = result.rows[0];
        // only the builder may open the course in the builder (saving is checked against the owner again by POST /api/courses)
        row.can_edit = !!row.owner_id && !!req.userId && req.userId === row.owner_id;
        addPlayLines(row);
        if (!row.can_edit) delete row.builder_holes; // the builder's own definitions are for the builder only, players never download them
        res.json(hideOwner(row, req.userId));
    } catch(err) {
        console.error("Error fetching course:", err);
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

// Delete a course (owner only)
app.delete('/api/courses/:code', requireDB, authMiddleware, async (req, res) => {
    try {
        const code = req.params.code.toUpperCase();
        
        // Check ownership
        const course = await pool.query('SELECT owner_id FROM courses WHERE share_code = $1', [code]);
        if (course.rows.length === 0) {
            return res.status(404).json({ error: 'Course not found' });
        }
        if (course.rows[0].owner_id && course.rows[0].owner_id !== req.userId) {
            return res.status(403).json({ error: 'You are not the owner of this course' });
        }
        
        // A published course that was play-tested has a hidden draft copy of its own (Save & play); it goes with the course
        const copies = (await pool.query("SELECT share_code FROM courses WHERE theme_data->>'_playCopyOf' = $1 AND owner_id IS NOT DISTINCT FROM $2", [code, course.rows[0].owner_id])).rows.map(r => r.share_code);
        const doomed = [code].concat(copies);

        // Delete leaderboard records first (foreign key integrity), and the course's ratings
        await pool.query('DELETE FROM course_records WHERE course_code = ANY($1)', [doomed]);
        await pool.query('DELETE FROM course_ratings WHERE share_code = ANY($1)', [doomed]);
        await pool.query('DELETE FROM approach_results WHERE range_code = ANY($1)', [doomed]);
        
        // Delete the course
        await pool.query('DELETE FROM courses WHERE share_code = ANY($1)', [doomed]);
        
        console.log('🗑️ Course deleted:', code, 'by user:', req.userId.substring(0, 8) + '...');
        res.json({ success: true, deleted: code });
    } catch(err) {
        console.error('Error deleting course:', err);
        res.status(500).json({ error: 'Server error' });
    }
});

// --- COLLECTIONS API ---
app.get('/api/collections', requireDB, optionalAuth, async (req, res) => {
    try {
        const typeFilter = req.query.type; // '3','6','9','18' or undefined
        let query = `SELECT id, name, author, type, plates, plate_holes, total_par, cover_image, owner_id, created_at FROM course_collections`;
        let params = [];
        if (typeFilter) {
            query += ' WHERE type = $1';
            params.push(typeFilter);
        }
        query += ' ORDER BY created_at DESC LIMIT 50';
        const result = await pool.query(query, params);
        // cover: the picture of the first of its plates that has one (a collection takes none of its own)
        const codesOf = r => { let p = r.plates; if (typeof p === 'string') { try { p = JSON.parse(p); } catch (e) { p = []; } } return (Array.isArray(p) ? p : []).map(collectionsCore.plateCode).filter(Boolean); };
        const covers = {};
        const codes = Array.from(new Set(result.rows.flatMap(codesOf)));
        if (codes.length > 0) {
            const cr = await pool.query(`SELECT c.share_code, ${COVER_COLUMNS} FROM courses c WHERE c.share_code = ANY($1) AND COALESCE(c.is_hidden, false) = false`, [codes]);
            cr.rows.forEach(r => { covers[String(r.share_code).toUpperCase()] = coverUrl(r); });
        }
        res.json(result.rows.map(r => Object.assign(hideOwner(r, req.userId), { cover: codesOf(r).map(c => covers[c]).find(Boolean) || null })));
    } catch(err) {
        console.error('Collections list error:', err);
        res.status(500).json({ error: 'Database error' });
    }
});

app.get('/api/collections/:id', requireDB, optionalAuth, async (req, res) => {
    try {
        const result = await pool.query('SELECT * FROM course_collections WHERE id = $1', [req.params.id.toUpperCase()]);
        if (result.rows.length === 0) return res.status(404).json({ error: 'Collection not found' });
        const row = await ensureCollectionRatings(pool, result.rows[0]);
        // the version each plate has now: a round that is played over several pages checks that the plates it has played are still those versions
        let plates = row.plates;
        if (typeof plates === 'string') { try { plates = JSON.parse(plates); } catch (e) { plates = []; } }
        const codes = (Array.isArray(plates) ? plates : []).map(p => collectionsCore.plateCode(p)).filter(Boolean);
        const versions = {};
        if (codes.length > 0) {
            const vr = await pool.query('SELECT share_code, COALESCE(version, 1) AS version FROM courses WHERE share_code = ANY($1)', [codes]);
            vr.rows.forEach(r => { versions[String(r.share_code).toUpperCase()] = r.version; });
        }
        res.json(hideOwner(Object.assign({}, row, { plate_versions: versions }), req.userId));
    } catch(err) {
        console.error('Collection fetch error:', err);
        res.status(500).json({ error: 'Database error' });
    }
});

// The scorecard of a whole collection (par and metres of every hole, front / back nine, total) and the worlds of its plates, for the
// build page and for the builder that builds one of its plates (collections-core.js courseCard). Only published plates are in a collection.
app.get('/api/collections/:id/card', requireDB, optionalAuth, async (req, res) => {
    try {
        const result = await pool.query('SELECT id, name, type, plates, plate_holes FROM course_collections WHERE id = $1', [req.params.id.toUpperCase()]);
        if (result.rows.length === 0) return res.status(404).json({ error: 'Collection not found' });
        const col = result.rows[0];
        let plates = col.plates;
        if (typeof plates === 'string') { try { plates = JSON.parse(plates); } catch (e) { plates = []; } }
        const codes = (Array.isArray(plates) ? plates : []).map(p => collectionsCore.plateCode(p)).filter(Boolean);
        const byCode = {};
        if (codes.length > 0) {
            const rows = await pool.query('SELECT share_code, name, holes, theme_data FROM courses WHERE share_code = ANY($1)', [codes]);
            rows.rows.forEach(r => { byCode[String(r.share_code).toUpperCase()] = r; });
        }
        const ordered = codes.map(c => Object.assign({ plate_code: c }, byCode[c] || {}));
        res.json(Object.assign({ id: col.id, name: col.name }, collectionsCore.courseCard(col.type, ordered, col)));
    } catch (err) {
        console.error('Collection card error:', err);
        res.status(500).json({ error: 'Database error' });
    }
});

// Saving a collection reads its plates' holes (for the stroke index and ratings) and writes the result. A plate that is published again at the same
// moment must not slip in between: the plates are read with a share lock inside the transaction, so a publish that is under way is waited for (and its
// new holes are what get read), and a publish that comes after waits for this save, then finds the collection and brings it up to date.
async function saveCollection(db, req, shape) {
    const { id, name, author, type, cover_image } = req.body;
    const per = shape.per;   // the holes a plate has (the collection's own once it exists, see the route)
    let cleanPlates = shape.plates, totalPar = null, ratings = { stroke_index: null, course_rating: null, slope_rating: null };
    if (cleanPlates.length > 0) {
        const found = await db.query(
            `SELECT share_code, name, holes, total_par, hole_count, COALESCE(is_draft, false) AS is_draft, COALESCE(is_range, false) AS is_range
             FROM courses WHERE share_code = ANY($1) FOR SHARE`, [cleanPlates.map(p => p.plate_code)]
        );
        const exist = collectionsCore.checkPlatesExist(cleanPlates, found.rows, per);
        if (exist.error) return { status: 400, body: { error: exist.error } };
        cleanPlates = exist.plates;
        totalPar = exist.totalPar; // worked out from the plates themselves, not from what the page says
        const byCode = {};
        found.rows.forEach(r => { byCode[r.share_code.toUpperCase()] = r; });
        ratings = collectionRatings(cleanPlates.map(p => byCode[p.plate_code]), per);   // the stroke index and ratings of all its holes together
    }

    if (id) {
        // Update existing
        const ownerCheck = await db.query('SELECT owner_id FROM course_collections WHERE id = $1', [id.toUpperCase()]);
        if (ownerCheck.rows.length > 0 && ownerCheck.rows[0].owner_id) {
            // a collection with an owner is changed only by that owner (as for courses): no id, or an id whose token was refused, is no one
            if (!req.userId) return { status: 401, body: { error: 'Authentication required to edit this collection' } };
            if (ownerCheck.rows[0].owner_id !== req.userId) return { status: 403, body: { error: 'Not the owner' } };
        }
        const result = await db.query(
            `UPDATE course_collections SET name=$1, author=$2, type=$3, plates=$4, total_par=$5, cover_image=$6, stroke_index=$8, course_rating=$9, slope_rating=$10 WHERE id=$7 RETURNING id`,
            [name || 'My Course', author || 'Anonymous', type, JSON.stringify(cleanPlates), totalPar, cover_image || null, id.toUpperCase(),
             ratings.stroke_index ? JSON.stringify(ratings.stroke_index) : null, ratings.course_rating, ratings.slope_rating]
        );
        if (result.rows.length > 0) return { status: 200, body: { success: true, id: result.rows[0].id } };
        if (req.body.expect_existing === true) return { status: 404, body: { error: 'Collection not found' } };   // deleted before or meanwhile (also between the owner check and the update): do not bring it back as a new one
    }

    // Create new
    const newId = Math.random().toString(36).substring(2, 8).toUpperCase();
    await db.query(
        `INSERT INTO course_collections (id, name, author, type, plates, total_par, cover_image, owner_id, stroke_index, course_rating, slope_rating, plate_holes) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [newId, name || 'My Course', author || 'Anonymous', type, JSON.stringify(cleanPlates), totalPar, cover_image || null, req.userId || null,
         ratings.stroke_index ? JSON.stringify(ratings.stroke_index) : null, ratings.course_rating, ratings.slope_rating, per === 1 ? 1 : null]
    );
    return { status: 200, body: { success: true, id: newId } };
}

app.post('/api/collections', requireDB, optionalAuth, async (req, res) => {
    let db = null;
    try {
        // as for courses: a collection is saved by someone, so it always has an owner
        if (!req.userId) return res.status(401).json({ error: 'Authentication required to save a collection' });
        const { type, plates } = req.body;
        if (!type || !collectionsCore.TYPES.includes(type)) {
            return res.status(400).json({ error: 'type must be 3, 6, 9, or 18' });
        }

        // the holes a plate has: chosen when the collection is made (plate_holes 1 for a real course, else 3) and kept after that,
        // whatever a later save sends
        const asked = req.body.plate_holes;
        if (asked !== undefined && asked !== null && collectionsCore.PLATE_HOLES.indexOf(parseInt(asked, 10)) < 0) return res.status(400).json({ error: 'plate_holes must be 1 or 3' });
        db = await pool.connect();
        let per = collectionsCore.perPlate(asked);
        if (req.body.id) {
            const had = await db.query('SELECT plate_holes FROM course_collections WHERE id = $1', [String(req.body.id).toUpperCase()]);
            if (had.rows.length > 0) per = collectionsCore.perPlate(had.rows[0].plate_holes);
        }

        // the plates are checked here, not trusted from the page: how many fit, that none is used twice, that each is a published course
        const shape = collectionsCore.checkPlateList(type, plates, per);
        if (shape.error) return res.status(400).json({ error: shape.error });
        shape.per = per;

        await db.query('BEGIN');
        // a plate put in its place after a publish (collection-build.js afterPublish) says which list it read: if the collection changed
        // since (another tab published a plate meanwhile), the save is refused and the page reads it again, so two publishes cannot both
        // put a plate in the same place and push the rest along. The row is locked until the commit.
        if (req.body.id && Array.isArray(req.body.expect_plates)) {
            const cur = await db.query('SELECT plates FROM course_collections WHERE id = $1 FOR UPDATE', [String(req.body.id).toUpperCase()]);
            if (cur.rows.length > 0 && !collectionsCore.samePlateCodes(cur.rows[0].plates, req.body.expect_plates)) {
                await db.query('ROLLBACK');
                return res.status(409).json({ error: 'Collection changed', code: 'collection_changed' });
            }
        }
        const out = await saveCollection(db, req, shape);
        await db.query(out.status === 200 ? 'COMMIT' : 'ROLLBACK');
        res.status(out.status).json(out.body);
    } catch(err) {
        if (db) { try { await db.query('ROLLBACK'); } catch (e) { /* the connection is gone */ } }
        console.error('Collection save error:', err);
        res.status(500).json({ error: 'Server error' });
    } finally {
        if (db) db.release();
    }
});

// The leaderboard of a collection: a player's rounds on every plate of it, played in one go (stats.collection_round_id), added together.
// A round that stopped after two of three plates is not a result of the collection.
app.get('/api/collections/:id/leaderboard', requireDB, optionalAuth, async (req, res) => {
    try {
        const col = await pool.query('SELECT id, type, plates, plate_holes FROM course_collections WHERE id = $1', [req.params.id.toUpperCase()]);
        if (col.rows.length === 0) return res.status(404).json({ error: 'Collection not found' });
        const plates = (typeof col.rows[0].plates === 'string' ? JSON.parse(col.rows[0].plates) : col.rows[0].plates) || [];
        const codes = plates.map(collectionsCore.plateCode);
        const need = collectionsCore.roomFor(col.rows[0].type, col.rows[0]);
        // an unfinished collection (fewer plates than the type has room for) has no results yet
        if (codes.length === 0 || codes.length !== need) return res.json({ leaderboard: [], plates: codes.length, needed: need });
        // one record per plate and player in a round (a plate that was sent twice counts once: the latest). A player is the seat in the
        // roster (stats.player_slot), not the name: two players on one device may share both the name and the player id.
        const rows = await pool.query(
            `SELECT round_id, player_id, slot, MAX(player_name) AS player_name, MIN(input_mode) AS input_mode,
                    SUM(total_score)::int AS total_score, SUM(score_vs_par)::int AS score_vs_par, MAX(played_at) AS played_at
             FROM (
                 SELECT DISTINCT ON (r.stats->>'collection_round_id', r.player_id, COALESCE(r.stats->>'player_slot', r.player_name), r.course_code)
                        r.stats->>'collection_round_id' AS round_id, r.player_id, COALESCE(r.stats->>'player_slot', r.player_name) AS slot, r.player_name,
                        r.course_code, r.input_mode, r.total_score, r.score_vs_par, r.played_at
                 FROM course_records r
                 -- only rounds on the plate as it is now: a republished plate (a new version) starts its leaderboard over, as a course's own does
                 JOIN courses c ON c.share_code = r.course_code AND r.course_version = COALESCE(c.version, 1)
                 WHERE r.stats->>'collection_id' = $1 AND r.course_code = ANY($2) AND r.flagged = false AND r.stats->>'collection_round_id' IS NOT NULL
                 ORDER BY r.stats->>'collection_round_id', r.player_id, COALESCE(r.stats->>'player_slot', r.player_name), r.course_code, r.played_at DESC, r.id DESC
             ) per_plate
             GROUP BY round_id, player_id, slot
             HAVING COUNT(*) = $3
             ORDER BY SUM(total_score) ASC, MAX(played_at) ASC
             LIMIT 50`,
            [col.rows[0].id, codes, codes.length]
        );
        res.json({ leaderboard: rows.rows.map(r => hidePlayer(r, req.userId)), plates: codes.length, needed: need });
    } catch(err) {
        console.error('Collection leaderboard error:', err);
        res.status(500).json({ error: 'Server error' });
    }
});

app.delete('/api/collections/:id', requireDB, authMiddleware, async (req, res) => {
    try {
        const id = req.params.id.toUpperCase();
        const check = await pool.query('SELECT owner_id FROM course_collections WHERE id = $1', [id]);
        if (check.rows.length === 0) return res.status(404).json({ error: 'Not found' });
        if (check.rows[0].owner_id && check.rows[0].owner_id !== req.userId) return res.status(403).json({ error: 'Not the owner' });
        await pool.query('DELETE FROM course_collections WHERE id = $1', [id]);
        res.json({ success: true, deleted: id });
    } catch(err) {
        console.error('Collection delete error:', err);
        res.status(500).json({ error: 'Server error' });
    }
});

// --- RANGES API --- (the same list as the courses', of the published ranges: a hidden one is left out here too)
app.get('/api/ranges', requireDB, optionalAuth, (req, res) => listPublished(req, res, true));

// --- APPROACH TEST LEADERBOARDS (per range and test: shots, band, unit) ---
// The ready practice range (arcade-range-template.js) has no share code: its board is under this one
const PRACTICE_RANGE_CODE = 'GOLFOS-PRACTICE';
const APPROACH_SHOTS = [9, 18], APPROACH_BANDS = ['30-80', '50-150', '100-180'];
// A test as the game names it: "9|50-150|m". null when it is not one of the game's tests
function approachTest(key) {
    const m = /^(\d+)\|(\d+)-(\d+)\|(m|yd)$/.exec(String(key || ''));
    if (!m || APPROACH_SHOTS.indexOf(+m[1]) < 0 || APPROACH_BANDS.indexOf(m[2] + '-' + m[3]) < 0) return null;
    const k = m[4] === 'm' ? 1 : 0.9144;
    return { n: +m[1], lo: +m[2] * k, hi: +m[3] * k };
}
// The score of a test, worked out here from its shots (the same points as the game's: arcade-range-practice.js points()), or null when
// the shots do not make the test: the wrong number, a distance outside the band, a distance from the pin that is not one
function approachScore(test, shots) {
    if (!Array.isArray(shots) || shots.length !== test.n) return null;
    let sum = 0, greens = 0, prox = 0;
    for (const s of shots) {
        const dist = Number(s && s.dist), d = Number(s && s.prox), holed = !!(s && s.holed);
        if (!isFinite(dist) || dist < test.lo - 1.5 || dist > test.hi + 1.5) return null;
        if (!isFinite(d) || d < 0 || d > 1000) return null;
        sum += holed ? 100 : Math.round(100 * Math.max(0, 1 - d / (0.2 * dist)));
        if (holed || s.onGreen) greens++;
        prox += d;
    }
    return { score: Math.round(sum / shots.length), greens: greens, prox: Math.round(prox / shots.length * 10) / 10 };
}
async function approachRangeOk(code) {
    if (code === PRACTICE_RANGE_CODE) return true;
    const r = (await pool.query('SELECT 1 FROM courses WHERE share_code = $1 AND is_range = true AND (is_draft = false OR is_draft IS NULL) AND (is_hidden = false OR is_hidden IS NULL)', [code])).rows;
    return r.length > 0;
}
// The board: each player's best, the best first (the earlier of two equal scores first), and where the caller stands
async function approachBoard(code, key, userId, limit) {
    const best = `SELECT DISTINCT ON (user_id) user_id, player_name, score, created_at FROM approach_results
                  WHERE range_code = $1 AND test_key = $2 ORDER BY user_id, score DESC, created_at ASC`;
    const top = (await pool.query(`SELECT * FROM (${best}) b ORDER BY score DESC, created_at ASC LIMIT $3`, [code, key, limit])).rows;
    const players = (await pool.query(`SELECT COUNT(DISTINCT user_id)::int AS n FROM approach_results WHERE range_code = $1 AND test_key = $2`, [code, key])).rows[0].n;
    let me = null;
    if (userId) {
        const mine = (await pool.query(`SELECT score, created_at FROM approach_results WHERE range_code = $1 AND test_key = $2 AND user_id = $3 ORDER BY score DESC, created_at ASC LIMIT 1`, [code, key, userId])).rows[0];
        if (mine) {
            const ahead = (await pool.query(`SELECT COUNT(*)::int AS n FROM (${best}) b WHERE b.score > $3 OR (b.score = $3 AND b.created_at < $4)`, [code, key, mine.score, mine.created_at])).rows[0].n;
            me = { best: mine.score, rank: ahead + 1 };
        }
    }
    return {
        players: players, me: me,
        top: top.map((r, i) => Object.assign(hidePlayer({ player_id: r.user_id, player_name: r.player_name || 'Golfer', score: r.score }, userId), { rank: i + 1 }))
    };
}
app.get('/api/ranges/:code/approach', requireDB, optionalAuth, async (req, res) => {
    try {
        const code = req.params.code.toUpperCase(), key = String(req.query.test || '');
        if (!approachTest(key)) return res.status(400).json({ error: 'Unknown test' });
        res.json(await approachBoard(code, key, req.userId, Math.max(1, Math.min(50, parseInt(req.query.limit, 10) || 10))));
    } catch(err) {
        console.error(err);
        res.status(500).json({ error: 'Database error' });
    }
});
// A finished test: its shots (distance, distance from the pin, on the green, in the hole) go in, the score is worked out here
app.post('/api/ranges/:code/approach', requireDB, authMiddleware, async (req, res) => {
    try {
        const code = req.params.code.toUpperCase(), key = String(req.body && req.body.test_key || ''), test = approachTest(key);
        if (!test) return res.status(400).json({ error: 'Unknown test' });
        if (!(await approachRangeOk(code))) return res.status(404).json({ error: 'Range not found' });
        const result = approachScore(test, req.body.shots);
        if (!result) return res.status(400).json({ error: 'The shots do not make this test' });
        const name = String(req.body.player_name || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 40) || 'Golfer';
        const shots = req.body.shots.map(s => ({ dist: Math.round(Number(s.dist) * 10) / 10, prox: Math.round(Number(s.prox) * 10) / 10, onGreen: !!s.onGreen, holed: !!s.holed }));
        await pool.query(`INSERT INTO approach_results (range_code, test_key, user_id, player_name, score, greens, prox, shots) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
            [code, key, req.userId, name, result.score, result.greens, result.prox, JSON.stringify(shots)]);
        res.json(Object.assign({ success: true, score: result.score }, await approachBoard(code, key, req.userId, 10)));
    } catch(err) {
        console.error(err);
        res.status(500).json({ error: 'Database error' });
    }
});

// --- THE SHOT BANK (shot-bank-core.js) ---
// The account a device belongs to: the one it joined with a code (users.account_id), or its own
async function accountOf(userId) {
    const r = await pool.query('SELECT account_id FROM users WHERE id = $1', [userId]);
    return (r.rows.length && r.rows[0].account_id) || userId;
}
// a device that uses the shot bank has a row in users (it may be new, or one whose token is not bound yet)
async function ensureUser(db, id) {
    await db.query(`INSERT INTO users (id, display_name, auth_provider) VALUES ($1, 'Golfer', 'device') ON CONFLICT (id) DO NOTHING`, [id]);
}
// Shots from a device: each checked, then stored once per player and shot. What was measured is written once (a later copy fills in only
// what is missing); what the player decides (club, counted anyway, the review) follows the copy edited last. Nothing is ever deleted.
app.post('/api/shots/sync', requireDB, authMiddleware, async (req, res) => {
    try {
        const list = req.body && req.body.shots;
        if (!Array.isArray(list) || list.length > ShotBank.MAX_BATCH) return res.status(400).json({ error: 'shots: a list of at most ' + ShotBank.MAX_BATCH });
        await ensureUser(pool, req.userId);
        const account = await accountOf(req.userId), now = Date.now();
        const stored = [], refused = [];
        for (const input of list) {
            const n = ShotBank.normalize(input, now);
            if (!n.ok) { refused.push({ cid: input && typeof input.cid === 'string' ? input.cid.slice(0, 80) : null, reason: n.reason }); continue; }
            const s = n.shot, j = v => v === null ? null : JSON.stringify(v);
            await pool.query(`
                INSERT INTO shots (player_id, client_id, device_id, shot_at, range_key, source, club, ball_speed, club_speed, launch, hla, spin, spin_axis,
                    club_path, face_to_path, aoa, carry, total, offline_m, apex, carry_std, total_std, lm_device, estimated, review, accepted, practice, raw, edited_at,
                    training_session_id, physics_version, offline_std, combine)
                VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33)
                ON CONFLICT (player_id, client_id) DO UPDATE SET
                    range_key = COALESCE(shots.range_key, EXCLUDED.range_key), ball_speed = COALESCE(shots.ball_speed, EXCLUDED.ball_speed),
                    club_speed = COALESCE(shots.club_speed, EXCLUDED.club_speed), launch = COALESCE(shots.launch, EXCLUDED.launch), hla = COALESCE(shots.hla, EXCLUDED.hla),
                    spin = COALESCE(shots.spin, EXCLUDED.spin), spin_axis = COALESCE(shots.spin_axis, EXCLUDED.spin_axis), club_path = COALESCE(shots.club_path, EXCLUDED.club_path),
                    face_to_path = COALESCE(shots.face_to_path, EXCLUDED.face_to_path), aoa = COALESCE(shots.aoa, EXCLUDED.aoa), carry = COALESCE(shots.carry, EXCLUDED.carry),
                    total = COALESCE(shots.total, EXCLUDED.total), offline_m = COALESCE(shots.offline_m, EXCLUDED.offline_m), apex = COALESCE(shots.apex, EXCLUDED.apex),
                    carry_std = COALESCE(shots.carry_std, EXCLUDED.carry_std), total_std = COALESCE(shots.total_std, EXCLUDED.total_std),
                    lm_device = COALESCE(shots.lm_device, EXCLUDED.lm_device), estimated = COALESCE(shots.estimated, EXCLUDED.estimated),
                    practice = COALESCE(shots.practice, EXCLUDED.practice), raw = COALESCE(shots.raw, EXCLUDED.raw),
                    training_session_id = COALESCE(shots.training_session_id, EXCLUDED.training_session_id),
                    physics_version = COALESCE(shots.physics_version, EXCLUDED.physics_version),
                    offline_std = COALESCE(shots.offline_std, EXCLUDED.offline_std),
                    -- which test and target a shot was hit at never changes; a retake mark (void) follows the latest edit
                    combine = CASE WHEN shots.combine IS NULL THEN EXCLUDED.combine
                                   WHEN EXCLUDED.combine IS NOT NULL AND EXCLUDED.edited_at > shots.edited_at THEN jsonb_set(shots.combine, '{void}', COALESCE(EXCLUDED.combine->'void', 'null'::jsonb))
                                   ELSE shots.combine END,
                    club = CASE WHEN EXCLUDED.edited_at > shots.edited_at THEN EXCLUDED.club ELSE shots.club END,
                    accepted = CASE WHEN EXCLUDED.edited_at > shots.edited_at THEN EXCLUDED.accepted ELSE shots.accepted END,
                    review = CASE WHEN EXCLUDED.edited_at > shots.edited_at THEN COALESCE(EXCLUDED.review, shots.review) ELSE COALESCE(shots.review, EXCLUDED.review) END,
                    edited_at = GREATEST(shots.edited_at, EXCLUDED.edited_at),
                    updated_at = now()`,
                [account, s.client_id, req.userId, s.shot_at, s.range_key, s.source, s.club, s.ball_speed, s.club_speed, s.launch, s.hla, s.spin, s.spin_axis,
                 s.club_path, s.face_to_path, s.aoa, s.carry, s.total, s.offline_m, s.apex, s.carry_std, s.total_std, s.lm_device, j(s.estimated), j(s.review), s.accepted,
                 j(s.practice), j(s.raw), s.edited_at, s.training_session_id, s.physics_version, s.offline_std, j(s.combine)]);
            // the launch monitor's own values that came with the shot (the bridge's lmResult): a reference, written once; a malformed one is
            // left out without refusing the shot (the shot is the measurement, the reference only a comparison)
            if (input.ref !== undefined && input.ref !== null && s.source === 'LM') {
                const ref = ShotReference.normalizeRef(input.ref);
                if (ref.ok) await insertReference(pool, account, s.client_id, 'live', ref.ref, null, null);
            }
            stored.push(s.client_id);
        }
        res.json({ stored: stored, refused: refused });
    } catch(err) {
        console.error('POST /api/shots/sync error:', err);
        res.status(500).json({ error: 'Database error' });
    }
});
// The player's shots, newest first, a page at a time (before: the id of the last shot of the page before). Only the caller's own account.
app.get('/api/shots', requireDB, authMiddleware, async (req, res) => {
    try {
        const account = await accountOf(req.userId), limit = Math.max(1, Math.min(500, parseInt(req.query.limit, 10) || 200));
        const before = /^\d{1,18}$/.test(String(req.query.before || '')) ? String(req.query.before) : null;
        const r = await pool.query(`SELECT * FROM shots WHERE player_id = $1 AND ($2::bigint IS NULL OR id < $2::bigint) ORDER BY id DESC LIMIT $3`, [account, before, limit + 1]);
        const more = r.rows.length > limit, rows = r.rows.slice(0, limit);
        const total = await pool.query('SELECT count(*)::int AS n FROM shots WHERE player_id = $1', [account]);
        res.json({ shots: rows.map(ShotBank.toClient), next: more ? String(rows[rows.length - 1].id) : null, total: total.rows[0].n });
    } catch(err) {
        console.error('GET /api/shots error:', err);
        res.status(500).json({ error: 'Database error' });
    }
});
// The player's bag from the whole shot bank, by the same rule as the bag on a device (arcade-bag.js): each club's newest shots that count
app.get('/api/bag', requireDB, authMiddleware, async (req, res) => {
    try {
        const account = await accountOf(req.userId);
        // each club's newest shots that count: the rule of arcade-bag.js (entryOf) in SQL, before the per-club limit, so that flagged or
        // estimated shots never crowd the counted ones out; entryOf then checks each row again (the two must agree, tests/e2e/shots-e2e.js)
        const r = await pool.query(`
            SELECT * FROM (
                SELECT s.*, row_number() OVER (PARTITION BY club ORDER BY shot_at DESC, id DESC) AS k FROM shots s
                WHERE player_id = $1 AND source = 'LM' AND club IS NOT NULL AND practice IS NULL
                  AND COALESCE(carry_std, carry) > 0
                  AND (estimated IS NULL OR jsonb_array_length(estimated) = 0)
                  AND (review IS NULL OR accepted OR NOT (COALESCE((review->>'mishit')::boolean, false) OR COALESCE((review->>'misread')::boolean, false)
                       OR COALESCE(review->>'looksLike', '') <> ''))
            ) x WHERE k <= $2`, [account, PlayerBag.PER_CLUB]);
        const entries = r.rows.map(ShotBank.toClient).map(PlayerBag.entryOf).filter(Boolean);
        res.json({ shots: PlayerBag.trim(entries) });
    } catch(err) {
        console.error('GET /api/bag error:', err);
        res.status(500).json({ error: 'Database error' });
    }
});
// Training Lab · Club Intelligence: each club of the player's shot bank (every device), worked out here (training-stats.js), so every device
// shows the same numbers. period: session (the latest session with each club) | 30d | 90d | all
app.get('/api/training/clubs', requireDB, authMiddleware, async (req, res) => {
    try {
        const account = await accountOf(req.userId);
        const period = Object.prototype.hasOwnProperty.call(TrainingStats.PERIODS, req.query.period) ? req.query.period : '30d';
        const now = Date.now();
        // the period and the one before it (for the change); a session or all: every shot
        const since = (period === '30d' || period === '90d') ? new Date(now - 2 * TrainingStats.PERIODS[period]) : null;
        const r = await pool.query(`SELECT * FROM shots WHERE player_id = $1 AND ($2::timestamptz IS NULL OR shot_at > $2) ORDER BY shot_at`, [account, since]);
        const out = TrainingStats.compute(r.rows.map(ShotBank.toClient), { period: period, now: now, version: PHYSICS_VERSION });
        out.total = (await pool.query('SELECT count(*)::int AS n FROM shots WHERE player_id = $1', [account])).rows[0].n;
        res.json(out);
    } catch(err) {
        console.error('GET /api/training/clubs error:', err);
        res.status(500).json({ error: 'Database error' });
    }
});
// Golf Combine 9 (combine-core.js): a finished test is scored here from its shots in the shot bank. Where each shot came down is worked out
// by the server's own ball flight (server-physics.js) from the shot's launch values; a carry the device sent is never used. A test is
// stored once per player (asking again returns the stored result), and only when every target has its shot.
app.post('/api/combine/finish', requireDB, authMiddleware, async (req, res) => {
    try {
        const testId = String((req.body && req.body.test_id) || ''), level = String((req.body && req.body.level) || '');
        if (!/^[A-Za-z0-9_-]{8,80}$/.test(testId) || !CombineCore.LEVELS[level]) return res.status(400).json({ error: 'test_id and level (beginner, standard, advanced)' });
        const account = await accountOf(req.userId);
        const done = await pool.query('SELECT * FROM combine_results WHERE player_id = $1 AND test_id = $2', [account, testId]);
        if (done.rows.length) return res.json(combineRow(done.rows[0]));
        const r = await pool.query(`SELECT * FROM shots WHERE player_id = $1 AND combine->>'test' = $2 ORDER BY shot_at, id`, [account, testId]);
        const shots = r.rows.map(ShotBank.toClient).filter(function (s) { return s.combine && s.combine.level === level; });
        const result = CombineCore.score(shots, level, ServerPhysics.landing, { misread: ServerPhysics.misread });
        if (!result.complete) return res.status(409).json({ error: 'Not every target has its shot in the shot bank yet', missing: result.missing });
        const times = shots.map(function (s) { return s.t; });
        const ins = await pool.query(`INSERT INTO combine_results (player_id, test_id, level, total, official, physics_version, shots, started_at, finished_at)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (player_id, test_id) DO NOTHING RETURNING *`,
            [account, testId, level, result.total, result.official, ServerPhysics.version(), JSON.stringify({ shots: result.shots, worst: result.worst }),
             new Date(Math.min.apply(null, times)), new Date(Math.max.apply(null, times))]);
        const row = ins.rows[0] || (await pool.query('SELECT * FROM combine_results WHERE player_id = $1 AND test_id = $2', [account, testId])).rows[0];
        res.json(combineRow(row));
    } catch(err) {
        console.error('POST /api/combine/finish error:', err);
        res.status(500).json({ error: 'Database error' });
    }
});
function combineRow(r) {
    return { test_id: r.test_id, level: r.level, total: Number(r.total), official: r.official, physics: r.physics_version, shots: r.shots.shots, worst: r.shots.worst,
             started: new Date(r.started_at).getTime(), finished: new Date(r.finished_at).getTime() };
}
// The player's finished tests, newest first, and per level the latest, the best and the last five official ones
app.get('/api/combine/results', requireDB, authMiddleware, async (req, res) => {
    try {
        const account = await accountOf(req.userId);
        const r = await pool.query('SELECT * FROM combine_results WHERE player_id = $1 ORDER BY finished_at DESC, id DESC LIMIT 500', [account]);
        // the history is of this ball flight only; results of another flight are counted apart, never compared
        const results = r.rows.map(combineRow), levels = {}, now = ServerPhysics.version(), older = {};
        Object.keys(CombineCore.LEVELS).forEach(function (l) { levels[l] = CombineCore.history(results, l, now); });
        results.forEach(function (x) { if (x.physics !== now) older[x.physics] = (older[x.physics] || 0) + 1; });
        res.json({ results: results, levels: levels, physics: now, older: older });
    } catch(err) {
        console.error('GET /api/combine/results error:', err);
        res.status(500).json({ error: 'Database error' });
    }
});
// ---- Golf Combine validation: reference values and the diagnosis report (shot-reference.js, shot-diagnostics.js) ----
async function insertReference(db, account, cid, origin, ref, importId, line) {
    const r = await db.query(`INSERT INTO shot_references (player_id, shot_client_id, origin, source, quality, carry_m, total_m, side_m, orig, import_id, import_line)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT (player_id, shot_client_id, origin, source) DO NOTHING RETURNING id`,
        [account, cid, origin, ref.source, ref.quality, ref.carry_m, ref.total_m, ref.side_m, JSON.stringify(ref.orig), importId, line]);
    return r.rows.length > 0;
}
// a time span from the query or body: from / to as ISO dates or times; to a date alone means the whole day. Default: the last 90 days
function spanOf(q) {
    const t = function (v, end) {
        if (typeof v !== 'string' || !v) return null;
        const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(v) ? v + (end ? 'T23:59:59.999Z' : 'T00:00:00.000Z') : v);
        return isNaN(d.getTime()) ? false : d;
    };
    const to = t(q.to, true), from = t(q.from, false);
    if (to === false || from === false) return null;
    const end = to || new Date(), start = from || new Date(end.getTime() - 90 * 86400000);
    return start <= end && end - start <= 400 * 86400000 ? { from: start, to: end } : null;
}
// Reference values from a launch monitor app's export (CSV), matched to this player's launch monitor shots in a time span. Only a row that fits
// exactly one shot, and that shot no other row, is stored; the rest is returned with its reason. Nothing else is written: not a shot, not a score.
app.post('/api/references/import', requireDB, authMiddleware, async (req, res) => {
    try {
        const b = req.body || {};
        const source = ShotReference.cleanSource(b.source);
        if (!source) return res.status(400).json({ error: 'source: the launch monitor or app, 1-64 letters, digits, spaces or ._:()/-' });
        if (ShotReference.QUALITIES.indexOf(b.quality) < 0) return res.status(400).json({ error: 'quality: ' + ShotReference.QUALITIES.join(' or ') });
        if (typeof b.csv !== 'string' || b.csv.length > 900000) return res.status(400).json({ error: 'csv: the file as text, at most 900 kB' });
        const span = spanOf(b);
        if (!span) return res.status(400).json({ error: 'from / to: a time span of at most 400 days' });
        const parsed = ShotReference.parseImport(b.csv, { distanceUnit: b.distanceUnit, sideSign: b.sideSign });
        if (parsed.refused) return res.status(422).json({ error: 'The file cannot be read', refused: parsed.refused, units: parsed.units, skipped: parsed.skipped });
        const account = await accountOf(req.userId);
        const r = await pool.query(`SELECT * FROM shots WHERE player_id = $1 AND source = 'LM' AND shot_at >= $2 AND shot_at <= $3 ORDER BY shot_at`, [account, span.from, span.to]);
        const m = ShotReference.match(parsed.rows, r.rows.map(ShotBank.toClient));
        const importId = crypto.randomBytes(8).toString('hex');
        let stored = 0, already = 0;
        const refused = [];
        for (const x of m.matched) {
            const ref = ShotReference.normalizeRef({ source: source, quality: b.quality, carry: x.row.carry, total: x.row.total, side: x.row.side });
            if (!ref.ok) { refused.push({ line: x.row.line, reason: ref.reason }); continue; }
            if (await insertReference(pool, account, x.cid, 'import', ref.ref, importId, x.row.line)) stored++; else already++;
        }
        res.json({ import_id: importId, rows: parsed.rows.length, matched: m.matched.length - refused.length, stored: stored, already: already,
                   unmatched: m.unmatched.concat(refused), skipped: parsed.skipped, units: parsed.units, shots_in_span: r.rows.length,
                   from: span.from.toISOString(), to: span.to.toISOString() });
    } catch(err) {
        console.error('POST /api/references/import error:', err);
        res.status(500).json({ error: 'Database error' });
    }
});
// The validation report (shot-diagnostics.js): this player's launch monitor shots in a time span (or of one Golf Combine test), with the
// server's own ball flight, the references and the tests. format=csv: one row per shot and reference. It only reads.
const DIAG_MAX = 3000;
const diagFlight = { standard: ServerPhysics.standard, landing: ServerPhysics.landing, misread: ServerPhysics.misread, version: ServerPhysics.version };
app.get('/api/diagnostics', requireDB, authMiddleware, async (req, res) => {
    try {
        const account = await accountOf(req.userId);
        const test = typeof req.query.test === 'string' && /^[A-Za-z0-9_-]{8,80}$/.test(req.query.test) ? req.query.test : null;
        const span = test ? null : spanOf(req.query);
        if (!test && !span) return res.status(400).json({ error: 'from / to: a time span of at most 400 days, or test' });
        const r = test
            ? await pool.query(`SELECT * FROM shots WHERE player_id = $1 AND combine->>'test' = $2 ORDER BY shot_at, id`, [account, test])
            : await pool.query(`SELECT * FROM shots WHERE player_id = $1 AND source = 'LM' AND shot_at >= $2 AND shot_at <= $3 ORDER BY shot_at, id LIMIT $4`,
                               [account, span.from, span.to, DIAG_MAX + 1]);
        const rows = r.rows.slice(0, DIAG_MAX), shots = rows.map(ShotBank.toClient);
        const cids = shots.map(function (s) { return s.cid; });
        const refRows = cids.length ? (await pool.query('SELECT * FROM shot_references WHERE player_id = $1 AND shot_client_id = ANY($2) ORDER BY id', [account, cids])).rows : [];
        const refsBy = {};
        refRows.forEach(function (x) { (refsBy[x.shot_client_id] = refsBy[x.shot_client_id] || []).push(x); });
        const diags = shots.map(function (s) { return ShotDiagnostics.shotDiag(s, refsBy[s.cid], diagFlight); });
        if (req.query.format === 'csv') {
            res.set('Content-Type', 'text/csv; charset=utf-8');
            res.set('Content-Disposition', 'attachment; filename="golf-validation-' + new Date().toISOString().slice(0, 10) + '.csv"');
            return res.send(ShotDiagnostics.toCsv(diags));
        }
        // the Golf Combine tests among these shots, worked out again beside what was stored
        const byTest = {};
        shots.forEach(function (s) { if (s.combine && s.combine.test) (byTest[s.combine.test] = byTest[s.combine.test] || []).push(s); });
        const testIds = Object.keys(byTest);
        const stored = testIds.length ? (await pool.query('SELECT * FROM combine_results WHERE player_id = $1 AND test_id = ANY($2)', [account, testIds])).rows : [];
        const storedBy = {};
        stored.forEach(function (x) { storedBy[x.test_id] = combineRow(x); });
        const tests = testIds.map(function (id) {
            const list = byTest[id], level = list[0].combine.level;
            return ShotDiagnostics.testDiag(id, list.filter(function (s) { return s.combine.level === level; }), level, storedBy[id] || null, diagFlight);
        });
        const all = (await pool.query('SELECT * FROM combine_results WHERE player_id = $1 ORDER BY finished_at DESC LIMIT 500', [account])).rows.map(combineRow);
        const now = ServerPhysics.version();
        res.json({ generated: new Date().toISOString(), physics: now, conventions: ShotDiagnostics.CONVENTIONS,
                   span: span ? { from: span.from.toISOString(), to: span.to.toISOString() } : null, test: test, truncated: r.rows.length > DIAG_MAX,
                   summary: ShotDiagnostics.summary(diags, all, now), tests: tests, shots: diags });
    } catch(err) {
        console.error('GET /api/diagnostics error:', err);
        res.status(500).json({ error: 'Database error' });
    }
});
// Another device joins this player's shot bank: this device asks for a code (valid 10 minutes, once), the other types it in
app.post('/api/devices/link-code', requireDB, authMiddleware, async (req, res) => {
    try {
        await ensureUser(pool, req.userId);
        const account = await accountOf(req.userId);
        await pool.query(`DELETE FROM device_links WHERE expires_at < now() - interval '1 day'`);
        const code = ShotBank.makeCode(crypto.randomBytes(8)), expires = new Date(Date.now() + 10 * 60000);
        await pool.query('INSERT INTO device_links (code_hash, account_id, expires_at) VALUES ($1, $2, $3)', [tokenHash(code), account, expires]);
        res.json({ code: code, expires_at: expires.toISOString() });
    } catch(err) {
        console.error('POST /api/devices/link-code error:', err);
        res.status(500).json({ error: 'Database error' });
    }
});
app.post('/api/devices/link', requireDB, authMiddleware, async (req, res) => {
    const code = ShotBank.cleanCode(req.body && req.body.code);
    if (code.length !== 8) return res.status(400).json({ error: 'A code is 8 characters' });
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const l = await client.query(`SELECT * FROM device_links WHERE code_hash = $1 AND used_at IS NULL AND expires_at > now() FOR UPDATE`, [tokenHash(code)]);
        if (!l.rows.length) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'No such code, or it has been used or has run out' }); }
        // the account the code was made for, as it is now (a device that made a code and then joined another account: that one)
        const madeFor = l.rows[0].account_id;
        const now = await client.query('SELECT account_id FROM users WHERE id = $1', [madeFor]);
        const account = (now.rows.length && now.rows[0].account_id) || madeFor, me = req.userId;
        // a device others have joined cannot itself join another account (their shots would be left behind)
        const others = await client.query('SELECT 1 FROM users WHERE account_id = $1 AND id <> $1 LIMIT 1', [me]);
        if (others.rows.length && account !== me) { await client.query('ROLLBACK'); return res.status(409).json({ error: 'Other devices have joined this one: join from them instead' }); }
        await ensureUser(client, me);
        await client.query('UPDATE users SET account_id = $2 WHERE id = $1', [me, account === me ? null : account]);
        // the shots this device had in a bank of its own go with it; a shot already in the account (the same id) is kept as it is there
        if (account !== me) {
            await client.query(`UPDATE shots SET player_id = $2, updated_at = now() WHERE player_id = $1 AND client_id NOT IN (SELECT client_id FROM shots WHERE player_id = $2)`, [me, account]);
            await client.query(`DELETE FROM shots WHERE player_id = $1 AND client_id IN (SELECT client_id FROM shots WHERE player_id = $2)`, [me, account]);
            // and its finished Golf Combine tests (one per test: a test the account already has is kept as it is there)
            await client.query(`UPDATE combine_results SET player_id = $2 WHERE player_id = $1 AND test_id NOT IN (SELECT test_id FROM combine_results WHERE player_id = $2)`, [me, account]);
            await client.query(`DELETE FROM combine_results WHERE player_id = $1 AND test_id IN (SELECT test_id FROM combine_results WHERE player_id = $2)`, [me, account]);
            // and the references of its shots (one per shot, origin and source: one the account already has is kept as it is there)
            await client.query(`UPDATE shot_references r SET player_id = $2 WHERE r.player_id = $1 AND NOT EXISTS (SELECT 1 FROM shot_references a WHERE a.player_id = $2
                AND a.shot_client_id = r.shot_client_id AND a.origin = r.origin AND a.source = r.source)`, [me, account]);
            await client.query(`DELETE FROM shot_references WHERE player_id = $1`, [me]);
        }
        await client.query('UPDATE device_links SET used_by = $2, used_at = now() WHERE code_hash = $1', [tokenHash(code), me]);
        // the codes this device made for its own bank no longer lead there: it has joined another one
        if (account !== me) await client.query('UPDATE device_links SET used_at = now() WHERE account_id = $1 AND used_at IS NULL', [me]);
        await client.query('COMMIT');
        const n = await pool.query('SELECT count(*)::int AS n FROM shots WHERE player_id = $1', [account]);
        res.json({ success: true, linked: account !== me, shots: n.rows[0].n });
    } catch(err) {
        try { await client.query('ROLLBACK'); } catch (e) { /* none */ }
        console.error('POST /api/devices/link error:', err);
        res.status(500).json({ error: 'Database error' });
    } finally { client.release(); }
});
// This device leaves the account it joined: the shots it sent stay in that account's bank (they are the player's), new ones go to its own
app.post('/api/devices/unlink', requireDB, authMiddleware, async (req, res) => {
    try {
        await pool.query('UPDATE users SET account_id = NULL WHERE id = $1', [req.userId]);
        res.json({ success: true });
    } catch(err) {
        console.error('POST /api/devices/unlink error:', err);
        res.status(500).json({ error: 'Database error' });
    }
});

// --- ASSET MANAGER API ---

// Hämta alla custom assets (Mindre payload, exkluderar den tunga file_data vid lista)
app.get('/api/assets', requireDB, async (req, res) => {
    try {
        const result = await pool.query(`
            SELECT id, name, category, subcategory, icon, config, created_at 
            FROM custom_assets 
            ORDER BY created_at DESC
        `);
        res.json(result.rows);
    } catch(err) {
        console.error("Error fetching assets:", err);
        res.status(500).json({ error: 'Database error' });
    }
});

// Hämta en specifik custom asset INKLUSIVE base64-filen
app.get('/api/assets/:id/download', requireDB, async (req, res) => {
    try {
        const result = await pool.query("SELECT file_data FROM custom_assets WHERE id = $1", [req.params.id]);
        if(result.rows.length === 0) {
            return res.status(404).json({ error: 'Asset not found' });
        }
        res.json({ file_data: result.rows[0].file_data });
    } catch(err) {
        console.error("Error downloading asset:", err);
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

// --- STARTER PLATES API ---

// Hämta alla aktiva starter plates (lättviktig payload utan tung course_data för snabb gallerivisning)
app.get('/api/starter-plates', async (req, res) => {
    try {
        const { world, include_data } = req.query;
        const includeData = include_data === 'true';

        if (DB_AVAILABLE) {
            let sql = `
                SELECT id, world, name, name_sv, description, description_sv, 
                       badge, badge_class, features, features_sv, preview_image, 
                       sort_order, is_active, created_at, updated_at
                       ${includeData ? ', course_data' : ''}
                FROM starter_plates 
                WHERE is_active = true
            `;
            const params = [];
            if (world && world !== 'all') {
                params.push(world.toLowerCase());
                sql += ` AND LOWER(world) = $${params.length}`;
            }
            sql += ` ORDER BY sort_order ASC, created_at ASC`;

            const result = await pool.query(sql, params);
            return res.json(result.rows);
        } else {
            let plates = loadLocalStarterPlates();
            let filtered = plates.filter(p => p.is_active !== false);
            if (world && world !== 'all') {
                filtered = filtered.filter(p => (p.world || '').toLowerCase() === world.toLowerCase());
            }
            filtered.sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
            if (!includeData) {
                filtered = filtered.map(({ course_data, ...rest }) => rest);
            }
            return res.json(filtered);
        }
    } catch(err) {
        console.error('GET /api/starter-plates error:', err);
        res.status(500).json({ error: 'Failed to fetch starter plates' });
    }
});

// Hämta en specifik starter plate inklusive all 3D ban- och terrängdata
app.get('/api/starter-plates/:id', async (req, res) => {
    try {
        const id = req.params.id;
        if (DB_AVAILABLE) {
            const result = await pool.query('SELECT * FROM starter_plates WHERE id = $1', [id]);
            if (result.rows.length === 0) {
                return res.status(404).json({ error: 'Starter plate not found' });
            }
            return res.json(result.rows[0]);
        } else {
            const plates = loadLocalStarterPlates();
            const found = plates.find(p => p.id === id);
            if (!found) {
                return res.status(404).json({ error: 'Starter plate not found' });
            }
            return res.json(found);
        }
    } catch(err) {
        console.error('GET /api/starter-plates/:id error:', err);
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

// Skapa eller uppdatera en officiell startplatta (skyddat med requireAdmin)
app.post('/api/starter-plates', requireAdmin, async (req, res) => {
    try {
        let { 
            id, world, name, name_sv, description, description_sv, 
            badge, badge_class, features, features_sv, 
            preview_image, course_data, sort_order, is_active, 
            from_course_code 
        } = req.body;

        // Om skapad från en befintlig bana i systemet
        if (from_course_code && (!course_data || !preview_image)) {
            let course = null;
            if (DB_AVAILABLE) {
                const cRes = await pool.query('SELECT * FROM courses WHERE share_code = $1', [from_course_code.toUpperCase()]);
                if (cRes.rows.length > 0) course = cRes.rows[0];
            }
            if (course) {
                if (!course_data) {
                    // the sides and the forest round the course are kept on its holes, which the plate leaves out
                    let srcHoles = course.holes || [];
                    try { if (typeof srcHoles === 'string') srcHoles = JSON.parse(srcHoles); } catch (e) { srcHoles = []; }
                    const ofHoles = (key) => { const h = (Array.isArray(srcHoles) ? srcHoles : []).find((x) => x && x[key]); return h ? h[key] : null; };
                    course_data = {
                        surroundConfig: ofHoles('surroundConfig'),
                        surroundVeg: ofHoles('surroundVeg'),
                        terrain_heightmap: course.terrain_heightmap,
                        terrain_biomemap: course.terrain_biomemap,
                        terrain_watermask: course.terrain_watermask,
                        trees: course.trees,
                        theme_data: course.theme_data,
                        holes: []
                    };
                }
                if (!preview_image && course.cover_image) {
                    preview_image = course.cover_image;
                }
                if (!name && course.name) name = course.name;
            }
        }

        if (!id) {
            id = (name || 'plate').toLowerCase().replace(/[^a-z0-9]+/g, '_').substring(0, 40) + '_' + Date.now().toString().slice(-4);
        }
        world = (world || 'grass').toLowerCase();
        name = name || 'Custom Plate';
        course_data = course_data || {};
        sort_order = parseInt(sort_order) || 0;
        is_active = is_active !== false;

        const plateRecord = {
            id,
            world,
            name,
            name_sv: name_sv || name,
            description: description || '',
            description_sv: description_sv || description || '',
            badge: badge || 'STARTER',
            badge_class: badge_class || 'badge-green',
            features: features || '',
            features_sv: features_sv || features || '',
            preview_image: preview_image || '',
            course_data,
            sort_order,
            is_active,
            updated_at: new Date().toISOString()
        };

        if (DB_AVAILABLE) {
            const result = await pool.query(`
                INSERT INTO starter_plates 
                (id, world, name, name_sv, description, description_sv, badge, badge_class, features, features_sv, preview_image, course_data, sort_order, is_active, updated_at)
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, CURRENT_TIMESTAMP)
                ON CONFLICT (id) DO UPDATE SET
                    world = EXCLUDED.world,
                    name = EXCLUDED.name,
                    name_sv = EXCLUDED.name_sv,
                    description = EXCLUDED.description,
                    description_sv = EXCLUDED.description_sv,
                    badge = EXCLUDED.badge,
                    badge_class = EXCLUDED.badge_class,
                    features = EXCLUDED.features,
                    features_sv = EXCLUDED.features_sv,
                    preview_image = EXCLUDED.preview_image,
                    course_data = EXCLUDED.course_data,
                    sort_order = EXCLUDED.sort_order,
                    is_active = EXCLUDED.is_active,
                    updated_at = CURRENT_TIMESTAMP
                RETURNING *
            `, [
                id, world, name, plateRecord.name_sv, plateRecord.description, plateRecord.description_sv,
                plateRecord.badge, plateRecord.badge_class, plateRecord.features, plateRecord.features_sv,
                plateRecord.preview_image, JSON.stringify(course_data), sort_order, is_active
            ]);
            return res.json({ success: true, plate: result.rows[0] });
        } else {
            let plates = loadLocalStarterPlates();
            const idx = plates.findIndex(p => p.id === id);
            if (idx >= 0) {
                plates[idx] = { ...plates[idx], ...plateRecord };
            } else {
                plateRecord.created_at = new Date().toISOString();
                plates.push(plateRecord);
            }
            saveLocalStarterPlates(plates);
            return res.json({ success: true, plate: plateRecord });
        }
    } catch(err) {
        console.error('POST /api/starter-plates error:', err);
        res.status(500).json({ error: 'Failed to save starter plate: ' + err.message });
    }
});

// Ta bort en officiell startplatta (skyddat med requireAdmin)
app.delete('/api/starter-plates/:id', requireAdmin, async (req, res) => {
    try {
        const id = req.params.id;
        if (DB_AVAILABLE) {
            const result = await pool.query('DELETE FROM starter_plates WHERE id = $1 RETURNING id', [id]);
            if (result.rows.length === 0) return res.status(404).json({ error: 'Starter plate not found' });
            return res.json({ success: true, deleted_id: result.rows[0].id });
        } else {
            let plates = loadLocalStarterPlates();
            const initLen = plates.length;
            plates = plates.filter(p => p.id !== id);
            if (plates.length === initLen) return res.status(404).json({ error: 'Starter plate not found' });
            saveLocalStarterPlates(plates);
            return res.json({ success: true, deleted_id: id });
        }
    } catch(err) {
        console.error('DELETE /api/starter-plates/:id error:', err);
        res.status(500).json({ error: 'Failed to delete starter plate' });
    }
});

// --- ASSET MANAGER API ---
// (the list and the download are served by the routes further up)

// Spara/Uppdatera en custom asset (kräver admin)
app.post('/api/assets', requireDB, requireAdmin, async (req, res) => {
    try {
        const { id, name, category, subcategory, icon, file_data, config } = req.body;

        if (!id || !file_data) {
            return res.status(400).json({ error: 'Missing id or file_data' });
        }

        const result = await pool.query(
            `INSERT INTO custom_assets (id, name, category, subcategory, icon, file_data, config) 
             VALUES ($1, $2, $3, $4, $5, $6, $7)
             ON CONFLICT (id) DO UPDATE SET 
                name = EXCLUDED.name,
                category = EXCLUDED.category,
                subcategory = EXCLUDED.subcategory,
                icon = EXCLUDED.icon,
                file_data = EXCLUDED.file_data,
                config = EXCLUDED.config
             RETURNING id`,
            [id, name, category, subcategory, icon, file_data, config]
        );

        res.json({ success: true, id: result.rows[0].id });
    } catch(err) {
        console.error("Error saving asset:", err);
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

// Byt bara bilden (kräver admin): the admin page shrinks the large PNG thumbnails of older assets without sending the model again
app.patch('/api/assets/:id/thumbnail', requireDB, requireAdmin, async (req, res) => {
    try {
        const thumb = req.body && req.body.thumbnail;
        if (typeof thumb !== 'string' || !/^data:image\/(webp|png|jpeg);base64,/.test(thumb) || thumb.length > 200000) {
            return res.status(400).json({ error: 'thumbnail must be a data URL of an image' });
        }
        const result = await pool.query(
            "UPDATE custom_assets SET config = jsonb_set(config, '{thumbnail}', to_jsonb($2::text)) WHERE id = $1 RETURNING id",
            [req.params.id, thumb]
        );
        if (result.rows.length === 0) return res.status(404).json({ error: 'Asset not found' });
        res.json({ success: true, id: result.rows[0].id });
    } catch(err) {
        console.error("Error saving thumbnail:", err);
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

// Ta bort en custom asset (kräver admin)
app.delete('/api/assets/:id', requireDB, requireAdmin, async (req, res) => {
    try {
        const result = await pool.query("DELETE FROM custom_assets WHERE id = $1 RETURNING id", [req.params.id]);
        if(result.rows.length === 0) {
            return res.status(404).json({ error: 'Asset not found' });
        }
        res.json({ success: true, deleted_id: result.rows[0].id });
    } catch(err) {
        console.error("Error deleting asset:", err);
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

// --- BIOMES API ---
app.get('/api/biomes', requireDB, async (req, res) => {
    try {
        const result = await pool.query("SELECT id, name, config FROM biomes");
        res.json(result.rows);
    } catch(err) {
        console.error("GET /api/biomes Error:", err);
        res.status(500).json({ error: 'Database error' });
    }
});

app.post('/api/biomes', requireDB, requireAdmin, async (req, res) => {
    try {
        const { id, name, config } = req.body;
        if(!id || !config) return res.status(400).json({ error: 'Missing required fields' });
        
        await pool.query(`
            INSERT INTO biomes (id, name, config) 
            VALUES ($1, $2, $3)
            ON CONFLICT (id) DO UPDATE SET config = $3, name = $2, updated_at = CURRENT_TIMESTAMP
        `, [id, name || id, config]);
        
        res.json({ success: true, id: id });
    } catch(err) {
        console.error("POST /api/biomes Error:", err);
        res.status(500).json({ error: 'Database error' });
    }
});


// --- ASSET PRESETS API ---

// Get all presets for the authenticated user
app.get('/api/asset-presets', requireDB, authMiddleware, async (req, res) => {
    try {
        const result = await pool.query(
            'SELECT id, name, assets, created_at, updated_at FROM asset_presets WHERE user_id = $1 ORDER BY updated_at DESC',
            [req.userId]
        );
        res.json(result.rows);
    } catch(err) {
        console.error('GET /api/asset-presets error:', err);
        res.status(500).json({ error: 'Database error' });
    }
});

// Create or update a preset
app.post('/api/asset-presets', requireDB, authMiddleware, async (req, res) => {
    try {
        const { id, name, assets } = req.body;
        if (!name) return res.status(400).json({ error: 'Missing preset name' });

        if (id) {
            // Update existing — verify ownership
            const check = await pool.query('SELECT user_id FROM asset_presets WHERE id = $1', [id]);
            if (check.rows.length === 0) return res.status(404).json({ error: 'Preset not found' });
            if (check.rows[0].user_id !== req.userId) return res.status(403).json({ error: 'Not the owner' });

            await pool.query(
                'UPDATE asset_presets SET name = $1, assets = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $3',
                [name, JSON.stringify(assets || []), id]
            );
            console.log('📋 Preset updated:', name, 'by user:', req.userId.substring(0, 8) + '...');
            return res.json({ success: true, id: id });
        }

        // Create new
        const newId = 'P' + Math.random().toString(36).substring(2, 8).toUpperCase();
        await pool.query(
            'INSERT INTO asset_presets (id, user_id, name, assets) VALUES ($1, $2, $3, $4)',
            [newId, req.userId, name, JSON.stringify(assets || [])]
        );
        console.log('📋 Preset created:', name, '(' + newId + ') by user:', req.userId.substring(0, 8) + '...');
        res.json({ success: true, id: newId });
    } catch(err) {
        console.error('POST /api/asset-presets error:', err);
        res.status(500).json({ error: 'Server error' });
    }
});

// Delete a preset
app.delete('/api/asset-presets/:id', requireDB, authMiddleware, async (req, res) => {
    try {
        const id = req.params.id;
        const check = await pool.query('SELECT user_id FROM asset_presets WHERE id = $1', [id]);
        if (check.rows.length === 0) return res.status(404).json({ error: 'Preset not found' });
        if (check.rows[0].user_id !== req.userId) return res.status(403).json({ error: 'Not the owner' });

        await pool.query('DELETE FROM asset_presets WHERE id = $1', [id]);
        console.log('🗑️ Preset deleted:', id, 'by user:', req.userId.substring(0, 8) + '...');
        res.json({ success: true, deleted: id });
    } catch(err) {
        console.error('DELETE /api/asset-presets error:', err);
        res.status(500).json({ error: 'Server error' });
    }
});


// --- POLY.PIZZA API PROXY ---
// Skyddar API-nyckeln server-side, klienten ser aldrig den
const POLY_CACHE_PATH = process.env.POLY_CACHE_PATH || path.join(__dirname, 'poly-cache');

// Category name mapping for enriched responses
const POLY_CATEGORIES = {
    0: 'Food & Drink', 1: 'Clutter', 2: 'Weapons', 3: 'Transport',
    4: 'Furniture & Decor', 5: 'Objects', 6: 'Nature', 7: 'Animals',
    8: 'Buildings', 9: 'People & Characters', 10: 'Scenes & Levels', 11: 'Other'
};

// 1. Sök modeller (proxy till Poly.Pizza API)
//    GET /api/poly/search?q=tree&category=6&page=0
app.get('/api/poly/search', async (req, res) => {
    try {
        const apiKey = process.env.POLY_PIZZA_API_KEY;
        if (!apiKey) {
            return res.status(503).json({ error: 'Poly.Pizza API key not configured' });
        }

        const { q, category, page } = req.query;
        let baseUrl = 'https://api.poly.pizza/v1.1/search';
        if (q && q.trim()) {
            baseUrl += `/${encodeURIComponent(q.trim())}`;
        }

        let params = [];
        if (category !== undefined && category !== '' && category !== 'all') {
            params.push(`category=${category}`);
        } else if (!q || !q.trim()) {
            // API requires at least one of: Category, License, or Animated
            params.push('License=0');
        }
        params.push(`page=${page || 0}`);

        const url = `${baseUrl}?${params.join('&')}`;

        const response = await fetch(url, {
            headers: { 'x-auth-token': apiKey }
        });

        if (!response.ok) {
            console.error('Poly.Pizza API error:', response.status, response.statusText);
            return res.status(response.status).json({ error: 'Poly.Pizza API error' });
        }

        const data = await response.json();
        res.json(data);
    } catch (err) {
        console.error('Poly search proxy error:', err);
        res.status(500).json({ error: 'Proxy error' });
    }
});

// 2. Hämta enskild modell-metadata
//    GET /api/poly/model/:id
app.get('/api/poly/model/:id', async (req, res) => {
    try {
        const apiKey = process.env.POLY_PIZZA_API_KEY;
        if (!apiKey) {
            return res.status(503).json({ error: 'Poly.Pizza API key not configured' });
        }

        const response = await fetch(
            `https://api.poly.pizza/v1.1/model/${req.params.id}`,
            { headers: { 'x-auth-token': apiKey } }
        );

        if (!response.ok) {
            return res.status(response.status).json({ error: 'Poly.Pizza API error' });
        }

        const data = await response.json();
        res.json(data);
    } catch (err) {
        console.error('Poly model proxy error:', err);
        res.status(500).json({ error: 'Proxy error' });
    }
});

// 3. Ladda ned + cacha GLB-fil
//    GET /api/poly/glb/:id
app.get('/api/poly/glb/:id', async (req, res) => {
    try {
        const modelId = req.params.id;
        const cachePath = path.join(POLY_CACHE_PATH, `${modelId}.glb`);

        // Returnera cachad fil om den finns
        if (fs.existsSync(cachePath)) {
            res.set('Content-Type', 'model/gltf-binary');
            res.set('Cache-Control', 'public, max-age=31536000');
            return res.sendFile(path.resolve(cachePath));
        }

        // Annars: hämta metadata → ladda ned GLB → cacha → returnera
        const apiKey = process.env.POLY_PIZZA_API_KEY;
        if (!apiKey) {
            console.error('❌ POLY_PIZZA_API_KEY not set');
            return res.status(503).json({ error: 'Poly.Pizza API key not configured' });
        }

        console.log(`🍕 Fetching metadata for model: ${modelId}`);
        const meta = await fetch(
            `https://api.poly.pizza/v1.1/model/${modelId}`,
            { headers: { 'x-auth-token': apiKey } }
        );

        if (!meta.ok) {
            console.error(`❌ Poly.Pizza metadata error: ${meta.status} ${meta.statusText}`);
            return res.status(meta.status).json({ error: 'Model not found on Poly.Pizza' });
        }

        const data = await meta.json();
        const glbUrl = data.Download;

        if (!glbUrl) {
            console.error(`❌ No Download URL in model data:`, JSON.stringify(data).substring(0, 200));
            return res.status(404).json({ error: 'No GLB download URL found' });
        }

        console.log(`🍕 Downloading GLB: ${data.Title || modelId} from ${glbUrl.substring(0, 80)}...`);

        const glbResponse = await fetch(glbUrl, {
            headers: {
                'x-auth-token': apiKey,
                'User-Agent': '3D-Golf-AR/1.0'
            }
        });
        if (!glbResponse.ok) {
            console.error(`❌ GLB CDN download failed: ${glbResponse.status} ${glbResponse.statusText}`);
            return res.status(502).json({ error: 'Failed to download GLB from Poly.Pizza CDN' });
        }

        const arrayBuffer = await glbResponse.arrayBuffer();
        const buffer = Buffer.from(arrayBuffer);

        // Skapa cache-mapp om den inte finns
        try {
            fs.mkdirSync(POLY_CACHE_PATH, { recursive: true });
            fs.writeFileSync(cachePath, buffer);
            console.log(`✅ Cached: ${modelId}.glb (${(buffer.length / 1024).toFixed(1)} KB)`);
        } catch(cacheErr) {
            console.warn('⚠️ Cache write failed (non-fatal):', cacheErr.message);
        }

        res.set('Content-Type', 'model/gltf-binary');
        res.set('Cache-Control', 'public, max-age=31536000');
        res.send(buffer);
    } catch (err) {
        console.error('Poly GLB proxy error:', err.message, err.stack);
        res.status(500).json({ error: 'Proxy error: ' + err.message });
    }
});

// --- THE WORLD MAP (world_map.html): its tiles, the search for a place and the ground in an area ---
require('./world-server').mount(app, { store: process.env.DATABASE_URL ? landStore.inDatabase(pool) : null, courseStore: process.env.DATABASE_URL ? courseStore.inDatabase(pool) : null });   // (the land it fetches is kept in world_lands, the courses drawn on it in world_courses)

// --- SERVING STATIC FILES (För Railway Deploy) ---
// Disable cache for HTML files during development
app.use((req, res, next) => {
    // the service worker and manifest must always be fetched fresh, or an update would never reach the phones
    if (req.path.endsWith('.html') || req.path === '/' || req.path === '/sw.js' || req.path === '/manifest.json' || req.path === '/pwa.js') {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        res.setHeader('Pragma', 'no-cache');
    }
    next();
});
// The repo is the web root, but not all of it is for the browser: the server's own code (server.js, rate-limit.js), its local
// store of starter plates, the tests, the tools, the old backup, the docs, the bridge and the validation data, and the package files.
// They were all served as plain files (anyone could read /server.js and its built-in admin password). A private path is a 404, not the
// hub page. Files starting with a dot (.env, .git) are already never served (express.static's dotfiles: 'ignore').
const PRIVATE_DIRS = new Set(['tests', 'tools', '_golden_backup', 'docs', 'physics-validation', 'gspro-bridge', 'node_modules', 'world-server']);
const PRIVATE_FILES = new Set(['server.js', 'static-files.js', 'rate-limit.js', 'package.json', 'package-lock.json', 'data/starter_plates.json']);
const PRIVATE_EXT = /\.(md|bat|sh|py|sql|log)$/;
// the few files under tools/ that pages load: osm_courses.html draws its plates with the preview, and the reference holes are played
// from the page (arcade-api-service.js loadCourse REFHOLE, perf-tour.js)
const PUBLIC_FILES = new Set(['tools/osm-course/preview.js', 'tools/reference-hole/reference-hole.json.gz', 'tools/reference-hole/reference-hole-2.json.gz']);
function isPrivatePath(urlPath) {
    let p;
    try { p = decodeURIComponent(urlPath); } catch (e) { return true; }   // a broken escape is no file of ours
    p = path.posix.normalize(p.replace(/\\/g, '/')).replace(/^\/+/, '').toLowerCase();
    if (p.startsWith('..')) return true;
    if (PUBLIC_FILES.has(p)) return false;
    return PRIVATE_DIRS.has(p.split('/')[0]) || PRIVATE_FILES.has(p) || PRIVATE_EXT.test(p);
}
app.use((req, res, next) => {
    if (isPrivatePath(req.path)) return res.status(404).type('text/plain').send('Not found');
    next();
});
// The pages, scripts and styles: scripts named by a mark of their contents (kept by the browser, not asked about again), without comments
// and packed hard once the thread has been through them (static-files.js). The rest (pictures, models, data) as plain files.
const staticFiles = require('./static-files').create(__dirname);
app.use((req, res, next) => { if (!staticFiles.handle(req, res)) next(); });
app.use(express.static(__dirname));

// An address under /api that no route has is an error, not the hub page (a client would read a 200 with a page as an answer)
app.use('/api', (req, res) => {
    res.status(404).json({ error: 'No such API' });
});

// Fallback för allt annat (Catch-all)
app.use((req, res) => {
    res.sendFile(path.join(__dirname, 'hub.html'));
});

// A body that is too large, or not JSON, is answered as JSON like everything else under /api
app.use((err, req, res, next) => {
    if (err && err.type === 'entity.too.large') return res.status(413).json({ error: 'The request body is too large' });
    if (err && err.type === 'entity.parse.failed') return res.status(400).json({ error: 'The request body is not valid JSON' });
    next(err);
});

// --- START SERVER ---
app.listen(port, (err) => {
    // (express hands a port that is taken to this function: without the check the server said it ran, and answered nobody)
    if (err) { console.error(`❌ Could not listen on port ${port}: ${err.message}`); process.exit(1); }
    console.log(`🚀 Golf Backend running on port ${port}`);
    if (process.env.STATIC_PACK === '0' || process.env.npm_lifecycle_event === 'dev') return;
    const t0 = Date.now();
    setTimeout(() => staticFiles.packAll().then((x) => console.log(x.error ? `⚠️ Scripts packed: ${x.files}, then ${x.error} (the rest are sent as written)`
        : `📦 ${x.files} pages, scripts and styles packed: ${(x.bytes.from / 1e6).toFixed(1)} -> ${(x.bytes.to / 1e6).toFixed(1)} MB in ${((Date.now() - t0) / 1000).toFixed(0)} s`)), 500).unref();
});
