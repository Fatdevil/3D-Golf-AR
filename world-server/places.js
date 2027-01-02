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

// "56.28, -3.74", "56.28 N 3.74 W" or 56°16'48"N 3°44'24"W, as maps give them: { lat, lon }, or null
function spot(q) {
    const one = '([-+\u2212]?\\d{1,3}(?:\\.\\d+)?)\\s*(?:°|º)?\\s*(?:(\\d{1,2}(?:\\.\\d+)?)\\s*[\'′’]\\s*(?:(\\d{1,2}(?:\\.\\d+)?)\\s*(?:"|″|”|\'\')\\s*)?)?', m = new RegExp('^\\s*' + one + '([NS])?\\s*[,; ]\\s*' + one + '([EWÖV])?\\s*$', 'i').exec(q); if (!m) return null;
    const v = function (a, b, c, side) { const neg = /^[-\u2212]/.test(a), d = Math.abs(+a.replace('\u2212', '-')) + (+b || 0) / 60 + (+c || 0) / 3600; return neg || /[SWV]/i.test(side || '') ? -d : d; }, lat = v(m[1], m[2], m[3], m[4]), lon = v(m[5], m[6], m[7], m[8]);
    return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat: +lat.toFixed(5), lon: +lon.toFixed(5) } : null;
}

function create(o) {
    o = o || {};
    const get = o.fetch || fetch, file = o.file || path.join(__dirname, '..', 'data', 'world', 'places.tsv.gz'), countries = new Map();
    let world = null, regions = null, towns = null, lands = null, parts = null;   // lands: a country's names -> its code; parts: a region's names -> [country.region]
    function load() {
        if (world) return world;
        const lines = zlib.gunzipSync(fs.readFileSync(file)).toString('utf8').split('\n').filter(Boolean);
        regions = new Map(); towns = []; lands = new Map(); parts = new Map();
        world = '\n' + lines.map(function (l) {
            const c = l.split('\t');
            if (c[6] === 'ADM1') { regions.set(c[4] + '.' + c[5], c[0]); new Set([c[0]].concat(c[1].split('|'), c[4] === 'US' ? c[5] : []).map(plain)).forEach(function (k) { if (k) parts.set(k, (parts.get(k) || []).concat(c[4] + '.' + c[5])); }); } else if (/^(PCL.|TERR)$/.test(c[6])) [c[0]].concat(c[1].split('|')).forEach(function (n) { const k = plain(n); if (k && !lands.has(k)) lands.set(k, c[4]); });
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
        load(); const at = spot(q); if (at) return { places: [{ name: at.lat + ', ' + at.lon, also: '', region: '', cc: countryAt([at.lat, at.lon]) || '', kind: 'spot', lat: at.lat, lon: at.lon }], more: false };
        // "Henningsvær, Norge" or "Henningsvær Norge": a place in that country, small ones too; "Gleneagles, Scotland" or "Augusta, GA": one in that
        // region. What stands after a comma and is neither is left out. The first way to read it that finds something is the one
        const key = plain(q), words = key.split(' '), comma = q.indexOf(','), ways = [], inLand = function (k, land) { const c = lands.get(land); if (k && c) ways.push([k, c, null]); }, inPart = function (k, part) { (k && parts.get(part) || []).slice(0, 3).forEach(function (r) { ways.push([k, r.slice(0, 2), r]); }); };
        if (comma > 0) { const k = plain(q.slice(0, comma)), rest = q.slice(comma + 1).split(',').map(plain).filter(Boolean); [rest.join(' ')].concat(rest).forEach(function (w) { inLand(k, w); }); rest.forEach(function (w) { inPart(k, w); }); ways.push([k, null, null]); }
        else {
            for (let n = 1; n < words.length; n++) inLand(words.slice(0, n).join(' '), words.slice(n).join(' '));
            ways.push([key, null, null]); for (let n = 1; n < words.length; n++) inPart(words.slice(0, n).join(' '), words.slice(n).join(' '));
        }
        // ("Augusta GA" is also how another name of Hamburg begins: a place that has just the name asked for, in the region asked for, comes before one that only begins so)
        const named = function (r, k) { return r.places.length && [r.places[0].name, r.places[0].also].some(function (n) { return n && plain(n) === k; }); };
        if (comma <= 0 && ways.some(function (w) { return w[2]; })) { const r = seek(key, null, null, near, cc); if (!named(r, key)) for (let i = 0; i < ways.length; i++) if (ways[i][2]) { const a = seek(ways[i][0], ways[i][1], ways[i][2], near, cc); if (named(a, ways[i][0])) return a; } }
        let first = null; for (let i = 0; i < ways.length; i++) { const r = seek(ways[i][0], ways[i][1], ways[i][2], near, cc); if (r.places.length || r.more) return r; first = first || r; }
        return first || { places: [], more: false };
    }
    // the places called key: only: a country, part: a region of it, to keep to
    function seek(key, only, part, near, cc) {
        const found = []; if (only) { cc = only; near = null; }
        if (!key) return { places: [], more: false };
        // every place of a list with a name that begins with what was asked, or has a word that does
        const look = function (list, mark, base) {
            for (let i = list.indexOf(mark + key), n = 0; i >= 0 && n < 4000; n++) {
                const a = list.lastIndexOf('\n', i) + 1, z = list.indexOf('\n', i), tab = list.indexOf('\t', a);
                const p = i < tab ? parse(list.slice(a, z)) : null;
                if (p && (!only || p.cc === only) && (!part || p.cc + '.' + p.region === part)) {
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
module.exports = { create: create, spot: spot, plain: plain, eachLine: eachLine, weightOf: weightOf, KIND: KIND };
