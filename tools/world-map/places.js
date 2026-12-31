#!/usr/bin/env node
// The world's places for the map's search (world-server/places.js), from GeoNames (CC BY 4.0, https://www.geonames.org):
//   node tools/world-map/places.js <folder with allCountries.zip and countryInfo.txt from https://download.geonames.org/export/dump/>
// Writes data/world/places.tsv.gz: name, other names (|), lat, lon, country, region, kind, weight; the best known first.
const fs = require('fs'), path = require('path'), zlib = require('zlib'), { execFileSync, spawn } = require('child_process'), readline = require('readline');
const { plain, weightOf, KIND } = require('../../world-server/places.js');
const dir = process.argv[2], OUT = path.join(__dirname, '..', '..', 'data', 'world', 'places.tsv.gz');
if (!dir) { console.error('Give the folder with allCountries.zip'); process.exit(2); }
(async function () {
    // a country by its everyday name (Sweden, not Kingdom of Sweden)
    const short = new Map(fs.readFileSync(path.join(dir, 'countryInfo.txt'), 'utf8').split('\n').filter(function (l) { return l && l[0] !== '#'; }).map(function (l) { const c = l.split('\t'); return [c[0], [c[4], c[1] + ({ GB: ',UK', AE: ',UAE' }[c[0]] || '')]]; }));
    const rows = [], unzip = spawn('unzip', ['-p', path.join(dir, 'allCountries.zip'), 'allCountries.txt']);
    for await (const line of readline.createInterface({ input: unzip.stdout, crlfDelay: Infinity })) {
        const c = line.split('\t'); if (/^PCL/.test(c[7]) && short.has(c[8])) { const s = short.get(c[8]); c[3] += ',' + c[1]; c[1] = s[0]; c[19] = s[1]; }
        const town = c[6] === 'P', pop = +c[14] || 0, names = c[3] ? c[3].split(',') : [], n = names.length;
        if (town ? !(pop >= 500 || /^PPL(C|A|A2)$/.test(c[7])) || /^PPL[HQWX]$/.test(c[7]) : !KIND[c[7]] || c[6] === 'S') continue;
        const always = /^(ADM1|PCL.|TERR)$/.test(c[7]), least = /^(ISLS?|PEN|RGN|VLC|CST|AREA)$/.test(c[7]) ? 4 : 10;
        if (!town && !always && n < least && !(/^ISLS?$/.test(c[7]) && pop >= 500)) continue;
        // other names: of what is well known, those a search for the name itself would not find
        const weight = town ? weightOf(pop) : /^PCL/.test(c[7]) ? 8 : Math.min(7, Math.round(35 * Math.log10(n + 1)) / 10);
        const have = new Set([plain(c[1])]), other = [], latin = /^[\x00-\u024f\u1e00-\u1eff\u2018\u2019\u02bb]*$/;
        if (!town || pop >= 20000) names.forEach(function (a) { const k = plain(a); if (!k || k.length < 2 || have.has(k) || /^https?/.test(a) || a.length > 30 || /^[A-Z]{2,4}$/.test(a) || (weight < 5 && !latin.test(a))) return;   // (names in other scripts: of the large ones)
             have.add(k); other.push(a); });
        // of short forms only a country's own (USA is also an old one of South Africa)
        if (/^PCL/.test(c[7]) && c[19]) other.push.apply(other, c[19].trim().split(','));
        rows.push([c[1], other.join('|'), (+c[4]).toFixed(3), (+c[5]).toFixed(3), c[8], c[10], town ? 'P' : c[7], weight]);
    }
    rows.sort(function (a, b) { return b[7] - a[7] || (a[0] < b[0] ? -1 : 1); });
    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    fs.writeFileSync(OUT, zlib.gzipSync(rows.map(function (r) { return r.join('\t'); }).join('\n') + '\n', { level: 9 }));
    console.log(rows.length + ' places, ' + (fs.statSync(OUT).size / 1e6).toFixed(1) + ' MB');
})();
