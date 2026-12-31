// The land that has been fetched, kept so that no place is fetched twice: in the database (table world_lands, server.js), or, without one, the last
// few in memory. A piece is found by its box: it is enough for every boundary that lies inside it.
'use strict';
const FORMAT = 1, MOST = 4e8, DAYS = 365;   // FORMAT: raise it when land-make.js keeps something else; MOST: bytes in all, the ones not asked for longest go first; DAYS: then the map is read again

function inMemory(most) {
    const list = [];
    return {
        find: async function (b) { const i = list.findIndex(function (e) { return e.box.south <= b.south && e.box.north >= b.north && e.box.west <= b.west && e.box.east >= b.east; }); if (i < 0) return null; const e = list.splice(i, 1)[0]; list.unshift(e); return e.data; },
        put: async function (box, data) { list.unshift({ box: box, data: data }); if (list.length > (most || 8)) list.pop(); }
    };
}
function inDatabase(pool) {
    return {
        find: async function (b) {
            const r = await pool.query(`UPDATE world_lands SET used_at = now() WHERE id = (SELECT id FROM world_lands WHERE format = $1 AND south <= $2 AND north >= $3 AND west <= $4 AND east >= $5
                AND made_at > now() - make_interval(days => $6) ORDER BY made_at DESC LIMIT 1) RETURNING data`, [FORMAT, b.south, b.north, b.west, b.east, DAYS]);
            return r.rows.length ? r.rows[0].data : null;
        },
        put: async function (box, data) {
            await pool.query('INSERT INTO world_lands (format, south, north, west, east, bytes, data) VALUES ($1, $2, $3, $4, $5, $6, $7)', [FORMAT, box.south, box.north, box.west, box.east, data.length, data]);
            await pool.query(`DELETE FROM world_lands WHERE id IN (SELECT id FROM (SELECT id, format, made_at, SUM(bytes) OVER (ORDER BY used_at DESC, id DESC) AS so_far FROM world_lands) q
                WHERE so_far > $1 OR format <> $2 OR made_at <= now() - make_interval(days => $3))`, [MOST, FORMAT, DAYS]);
        }
    };
}
module.exports = { inMemory: inMemory, inDatabase: inDatabase, TABLE: `CREATE TABLE IF NOT EXISTS world_lands (
    id BIGSERIAL PRIMARY KEY, format INT NOT NULL, south DOUBLE PRECISION NOT NULL, north DOUBLE PRECISION NOT NULL, west DOUBLE PRECISION NOT NULL, east DOUBLE PRECISION NOT NULL,
    bytes INT NOT NULL, data BYTEA NOT NULL, made_at TIMESTAMPTZ NOT NULL DEFAULT now(), used_at TIMESTAMPTZ NOT NULL DEFAULT now())` };
