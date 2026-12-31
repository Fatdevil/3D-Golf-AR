// Finds a place by its name, anywhere (GeoNames, CC BY 4.0). Two lists:
//  - the world (data/world/places.tsv.gz, made by tools/world-map/places.js): towns of 500 and more, countries, regions, islands, mountains
//  - every small place of one country, fetched from GeoNames when somebody looks there, and kept in memory
'use strict';
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const DUMP = 'https://download.geonames.org/export/dump/', BIG = 90e6, COUNTRIES = 3, MOST = 8;   // bytes of a country's file; countries kept when nobody asks for them, and at most

// a name as it is compared: small letters, no accents, only letters and digits
function plain(s) {
    return String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ø/g, 'o').replace(/æ/g, 'ae').replace(/ß/g, 'ss').replace(/ł/g, 'l').replace(/đ|ð/g, 'd').replace(/þ/g, 'th')
        .replace(/['’‘ʻ`´]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\b(saint|sankt|sankta|sainte)\b/g, 'st');
}
// A list is one long text, a place a line: |name|other name|..., as compared, then name, other names (|), lat, lon, country, region, kind,
// weight (how well known, 0-9). A country can have half a million of them: as objects they took a gigabyte, as text 40 MB.
function lineOf(c) { return '|' + plain(c[0]) + '|' + (c[1] ? c[1].split('|').map(plain).join('|') + '|' : '') + '\t' + c.join('\t'); }
function parse(line) {
    const c = line.split('\t');
    return { key: c[0], name: c[1], other: c[2], lat: +c[3], lon: +c[4], cc: c[5], region: c[6], kind: c[7], weight: +c[8] };
}
const KIND = { ISL: 'island', ISLS: 'island', MT: 'mountain', MTS: 'mountain', VLC: 'mountain', LK: 'lake', LKS: 'lake', FJD: 'coast', BAY: 'coast', PEN: 'coast', CAPE: 'coast', CST: 'coast', RECG: 'golf', PCLI: 'country', PCLD: 'country', PCLF: 'country', PCLS: 'country', TERR: 'country', ADM1: 'region', RGN: 'region', AREA: 'region', PLN: 'region', VAL: 'region', PRK: 'region' };
const weightOf = function (pop) { return Math.min(9, Math.round(13 * Math.log10(Math.max(1, pop) / 100 + 1)) / 10); };

// the text of <name> in a zip held in memory, a line at a time
function eachLine(zip, name, use) {
    let e = zip.length - 22; while (e >= 0 && zip.readUInt32LE(e) !== 0x06054b50) e--;
    if (e < 0) return Promise.reject(new Error('not a zip'));
    for (let i = zip.readUInt16LE(e + 10), p = zip.readUInt32LE(e + 16); i > 0; i--) {
        const n = zip.readUInt16LE(p + 28), at = zip.readUInt32LE(p + 42);
        if (zip.toString('utf8', p + 46, p + 46 + n) === name) {
            const from = at + 30 + zip.readUInt16LE(at + 26) + zip.readUInt16LE(at + 28), body = zip.subarray(from, from + zip.readUInt32LE(p + 20));
            return new Promise(function (ok, no) {
                const out = zlib.createInflateRaw(), text = new (require('string_decoder').StringDecoder)('utf8'); let rest = '';
                out.on('data', function (d) { const l = (rest + text.write(d)).split('\n'); rest = l.pop(); l.forEach(use); }).on('end', function () { if (rest) use(rest); ok(); }).on('error', no);
                out.end(body);
            });
        }
        p += 46 + n + zip.readUInt16LE(p + 30) + zip.readUInt16LE(p + 32);
    }
    return Promise.reject(new Error(name + ' is not in the zip'));
}
// a line of GeoNames' own table as one of ours, or null for what nobody looks for here
function small(line) {
    const c = line.split('\t'), kind = c[6] === 'P' ? 'P' : KIND[c[7]] ? c[7] : '';
    if (!kind || c[6] === 'A' || (c[6] === 'P' && /^PPL[HQW]$/.test(c[7]))) return null;
    return lineOf([c[1], '', c[4], c[5], c[8], c[10], kind, kind === 'P' ? weightOf(+c[14] || 0) : 0]);
}

function create(o) {
    o = o || {};
    const get = o.fetch || fetch, file = o.file || path.join(__dirname, '..', 'data', 'world', 'places.tsv.gz'), countries = new Map();
    let world = null, regions = null, towns = null, lands = null;
    function load() {
        if (world) return world;
        const lines = zlib.gunzipSync(fs.readFileSync(file)).toString('utf8').split('\n').filter(Boolean);
        regions = new Map(); towns = []; lands = new Map();
        world = '\n' + lines.map(function (l) {
            const c = l.split('\t');
            if (c[6] === 'ADM1') regions.set(c[4] + '.' + c[5], c[0]); else if (/^(PCL.|TERR)$/.test(c[6])) [c[0]].concat(c[1].split('|')).forEach(function (n) { const k = plain(n); if (k && !lands.has(k)) lands.set(k, c[4]); });
            else if (c[6] === 'P') towns.push({ lat: +c[2], lon: +c[3], cc: c[4] });
            return lineOf(c);
        }).join('\n') + '\n';
        return world;
    }
    // a country's own list, or null while it is on its way (or cannot be had: asked for again after ten minutes)
    function country(cc) {
        const have = countries.get(cc);
        if (have) { countries.delete(cc); countries.set(cc, have); have.used = Date.now(); if (have.list || !have.failed || Date.now() - have.failed < 6e5) return have; }
        const c = { list: null, failed: 0, used: Date.now() };
        countries.set(cc, c);
        // the one longest unused goes first; one somebody is waiting for stays, or two who search in different countries would throw out each other's
        for (const [k, v] of countries) { if (countries.size <= COUNTRIES) break; if (countries.size > MOST || (v.list || v.failed) && Date.now() - v.used > 6e4) countries.delete(k); }
        c.ready = (async function () {
            const r = await get(DUMP + cc + '.zip', { signal: AbortSignal.timeout(60000) });
            if (!r.ok || +r.headers.get('content-length') > BIG) throw new Error('GeoNames answered ' + r.status);
            const list = []; await eachLine(Buffer.from(await r.arrayBuffer()), cc + '.txt', function (l) { const p = small(l); if (p) list.push(p); });
            c.list = '\n' + list.join('\n') + '\n';
        })().catch(function (e) { c.failed = Date.now(); console.warn('[world] the places of ' + cc + ' could not be fetched:', e.message); });
        return c;
    }
    const far = function (p, n) { const k = Math.cos(n[0] * Math.PI / 180); let d = Math.abs(p.lon - n[1]); if (d > 180) d = 360 - d; return 111 * Math.hypot(p.lat - n[0], d * k); };
    // the country of the nearest town
    function countryAt(near) {
        let best = null, d = 500; load(); towns.forEach(function (p) { if (Math.abs(p.lat - near[0]) > 5) return; const q = far(p, near); if (q < d) { d = q; best = p; } });
        return best && best.cc;
    }
    // { places: [...], more: true while a country's small places are still on their way }
    // near: [lat, lon] of the map being looked at; cc: the player's own country
    function search(q, near, cc) {
        load();
        // "Henningsvær, Norge" or "Henningsvær Norge": a place in that country, small ones too. After a comma that is no country: only what is before it
        let key = plain(q), only = null; const found = [], words = key.split(' '), comma = q.indexOf(',');
        if (comma > 0) { only = lands.get(plain(q.slice(comma + 1))) || null; key = plain(q.slice(0, comma)); }
        else for (let n = 1; n < words.length && !only; n++) { only = lands.get(words.slice(n).join(' ')) || null; if (only) key = words.slice(0, n).join(' '); }
        if (only) { cc = only; near = null; }
        if (!key) return { places: [], more: false };
        // every place of a list with a name that begins with what was asked, or has a word that does
        const look = function (list, mark, base) {
            for (let i = list.indexOf(mark + key), n = 0; i >= 0 && n < 4000; n++) {
                const a = list.lastIndexOf('\n', i) + 1, z = list.indexOf('\n', i), tab = list.indexOf('\t', a);
                const p = i < tab ? parse(list.slice(a, z)) : null;
                if (p && (!only || p.cc === only)) {
                    const whole = list[i + 1 + key.length] === '|', own = i === a;   // own: the name itself, not another it has
                    found.push({ p: p, also: own || mark === ' ' ? '' : key, s: base + (whole && mark === '|' ? (own ? 7 : 6) : own ? 3 : 0) + p.weight + (p.cc === cc ? 1 : 0) + (near ? Math.max(0, 2.5 - far(p, near) / 200) : 0) });
                }
                i = list.indexOf(mark + key, z);
            }
        };
        const both = function (list) { look(list, '|', 0); if (key.length > 2) look(list, ' ', -1); };
        both(load());
        let more = false; const asked = [];
        [near && countryAt(near), cc].forEach(function (k) { if (k && /^[A-Z]{2}$/.test(k) && asked.indexOf(k) < 0) asked.push(k); });
        if (key.length > 2) asked.forEach(function (k) { const c = country(k); if (c.list) both(c.list); else if (!c.failed) more = true; });
        found.sort(function (a, b) { return b.s - a.s; });
        const out = [];
        for (let i = 0; i < found.length && out.length < 8; i++) {
            const p = found[i].p, name = p.name;
            if (out.some(function (r) { return plain(r.name) === plain(name) && far(p, [r.lat, r.lon]) < 25; })) continue;   // the same place from both lists, or an island and its town
            const also = found[i].also ? p.other.split('|').find(function (n) { return plain(n).indexOf(key) === 0; }) : '';
            out.push({ name: name, also: also || '', region: regions.get(p.cc + '.' + p.region) || '', cc: p.cc, kind: KIND[p.kind] || 'town', lat: p.lat, lon: p.lon });
        }
        return { places: out, more: more };
    }
    return { search: search, countryAt: countryAt, country: country, load: load };
}
module.exports = { create: create, plain: plain, eachLine: eachLine, weightOf: weightOf, KIND: KIND };
