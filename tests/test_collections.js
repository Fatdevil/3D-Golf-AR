/**
 * Banor av flera plattor (6, 9 eller 18 hål): reglerna för plattlistan och de ställen i sidorna som måste hålla ihop med dem.
 *   - collections-core.js: hur många plattor som ryms, att ingen används två gånger, att varje platta finns, är publicerad och är en bana
 *   - hålnumren: på platta 2 visas första hålet som hål 4 (inte hål 1)
 *   - resultatet: varje platta skickas när den är spelad och knyts till samlingen, också innan sidan går vidare till nästa platta
 * Run: node tests/test_collections.js
 */
const fs = require('fs');
const path = require('path');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const core = require('../collections-core');

let failed = 0;
function check(name, ok, detail) {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (detail ? '  ' + detail : ''));
  if (!ok) failed++;
}

// --- plattlistan ---
let r = core.checkPlateList('6', [{ plate_code: 'abc123', plate_name: 'A' }, 'def456']);
check('två plattor ryms i en 6-hålsbana (kod i versaler, äldre rader med bara koden går an)', !r.error && r.plates.length === 2 && r.plates[0].plate_code === 'ABC123' && r.plates[1].plate_code === 'DEF456', JSON.stringify(r));
check('en tom lista är en samling som inte är färdig, inget fel', !core.checkPlateList('9', []).error && !core.checkPlateList('9', undefined).error);
r = core.checkPlateList('6', [{ plate_code: 'A1' }, { plate_code: 'B2' }, { plate_code: 'C3' }]);
check('tre plattor ryms inte i en 6-hålsbana', !!r.error, r.error);
check('nio plattor ryms inte i en 18-hålsbana, sex gör det', !!core.checkPlateList('18', new Array(7).fill(0).map((_, i) => ({ plate_code: 'P' + i }))).error && !core.checkPlateList('18', new Array(6).fill(0).map((_, i) => ({ plate_code: 'P' + i }))).error);
r = core.checkPlateList('9', [{ plate_code: 'A1' }, { plate_code: 'a1' }]);
check('samma platta två gånger avvisas (även med olika versaler)', !!r.error && /twice/.test(r.error), r.error);
check('en post utan kod, med konstig kod eller utan innehåll avvisas', !!core.checkPlateList('9', [{ plate_name: 'x' }]).error && !!core.checkPlateList('9', [{ plate_code: 'A B;' }]).error && !!core.checkPlateList('9', [null]).error && !!core.checkPlateList('9', [42]).error);
check('plates som inte är en lista avvisas', !!core.checkPlateList('9', 'ABC').error && !!core.checkPlateList('9', { plate_code: 'A1' }).error);

// --- plattorna finns i databasen ---
const plates = [{ plate_code: 'A1', plate_name: 'x' }, { plate_code: 'B2', plate_name: '' }];
const row = (code, o) => Object.assign({ share_code: code, name: 'Bana ' + code, total_par: 11, hole_count: 3, is_draft: false, is_range: false }, o || {});
r = core.checkPlatesExist(plates, [row('A1'), row('B2', { total_par: null, hole_count: 3 })]);
check('publicerade banor godtas, totalpar räknas från banorna (total_par, annars 4 per hål)', !r.error && r.totalPar === 11 + 12, JSON.stringify(r));
check('namnet kommer från banan, inte från sidan', r.plates[0].plate_name === 'Bana A1');
check('en platta som inte finns avvisas', /does not exist/.test(core.checkPlatesExist(plates, [row('A1')]).error || ''));
check('ett utkast avvisas', /not published/.test(core.checkPlatesExist(plates, [row('A1'), row('B2', { is_draft: true })]).error || ''));


check('en bana med 1 eller 2 hål är ingen platta (4 hål inte heller)', [1, 2, 4].every(n => /holes, a plate has 3/.test(core.checkPlatesExist(plates, [row('A1'), row('B2', { hole_count: n })]).error || '')));
check('en bana utan hole_count (gammal rad) räknas som 3 hål', !core.checkPlatesExist(plates, [row('A1'), row('B2', { hole_count: null })]).error);

// --- samlingens hål som en bana (slagindex och betyg) ---
const six = core.combineHoles([[{ n: 1 }, { n: 2 }, { n: 3 }], JSON.stringify([{ n: 4 }, { n: 5 }, { n: 6 }])]);
check('plattornas hål blir en lista, tre per platta i plattornas ordning (text eller lista)', six.length === 6 && six.map(h => h.n).join('') === '123456');
const padded = core.combineHoles([[{ n: 1 }], [{ n: 2 }, { n: 3 }, { n: 4 }, { n: 5 }], 'trasig text', null]);
check('en platta med färre hål fylls ut till tre, en med fler kapas, trasiga data blir tomma hål (hål n i samlingen är alltid hål n % 3 på platta n / 3)', padded.length === 12 && padded[0].n === 1 && padded[1].n === undefined && padded[3].n === 2 && padded[5].n === 4 && padded[6].n === undefined && padded[11].n === undefined);

// --- hålnumren ---
const arcade = read('arcade.html'), builder = read('smart-builder.js'), load = read('arcade-load.js');
check('arcade.html har holeNumber() som lägger till plattans förskjutning', /window\.holeNumber\s*=\s*function\s*\(index\)\s*\{\s*return \(window\._holeNumberOffset \|\| 0\) \+ index \+ 1;/.test(arcade));
check('förskjutningen sätts när samlingen laddas (plattnummer × hål per platta)', /_holeNumberOffset\s*=\s*plateIndex\s*\*\s*\(parseInt\(colRes\.plate_holes, 10\) === 1 \? 1 : MAX_HOLES\)/.test(load));
check('rubriken, toppraden och flygningens stora hålnummer använder holeNumber()', /hNum\.innerText = builderSay\('Hål ', 'Hole '\) \+ window\.holeNumber\(currentHoleIndex\)/.test(arcade) && /tbNum\.innerText = builderSay\('HÅL ', 'HOLE '\) \+ window\.holeNumber\(currentHoleIndex\)/.test(arcade) && /flyover-hole-big'\)\.innerText = window\.holeNumber\(playingHoleIndex\)/.test(arcade));
check('byggarens sidopanel och topprad använder holeNumber() också', (builder.match(/window\.holeNumber \? window\.holeNumber\(window\.currentHoleIndex\)/g) || []).length === 3);
check('samlingens slagliste och "hål spelade" räknar med MAX_HOLES, inte ett hårdkodat 3', !/pIdx\s*\*\s*3|plateIndex\s*\*\s*3|i<3 && \(offset/.test(arcade));

// --- resultatet ---
const result = read('arcade-round-result.js');
check('resultatet knyts till samlingen: collection_id, collection_round_id och plate_index', /collection_id:\s*col\.id/.test(result) && /collection_round_id:\s*collRound/.test(result) && /plate_index:/.test(result));
check('varje spelare och platta får ett eget round_id (ett nytt försök fördubblar inget)', /round_id:\s*collStats\.collection_round_id \+ '-p' \+ collStats\.plate_index \+ '-' \+ seat/.test(result));
check('alla spelare skickas samtidigt, med keepalive så att sidbytet inte avbryter, och med platsen i listan (player_slot)', /Promise\.all\(players\.map/.test(result) && /keepalive: true/.test(result) && /player_slot: seat/.test(result) && /keepalive: !!\(opts && opts\.keepalive\)/.test(read('arcade-api-service.js')));
check('en bana utan samling skickar ingen stats (som förut)', /stats:\s*collStats\s*\?/.test(result) && /let collStats = null/.test(result));
const nonFinal = arcade.slice(arcade.indexOf('if (hasNextPlate) {'), arcade.indexOf('// === COLLECTION: Final plate'));
check('en platta som inte är sista skickas innan sidan går vidare (och sidan väntar högst 3 s på svaret)', /submitRoundResult\(\{ silent: true \}\)/.test(nonFinal) && /Promise\.race\(\[plateSent, new Promise\(r => setTimeout\(r, 3000\)\)\]\)/.test(nonFinal));
check('samlingens runda-id rensas när sista plattan är skickad och när en ny omgång startas', /removeItem\('collection_round_' \+ col\.id\)/.test(arcade) && /removeItem\('collection_round_' \+ collectionId\)/.test(read('build.html')));

// --- spelarna följer med mellan plattorna ---
check('spelarna sparas när sidan går vidare och läggs tillbaka på nästa platta (namn, tee, hcp och plats)', /collection_roster_' \+ col\.id, JSON\.stringify\(players\.map/.test(arcade) && /getItem\('collection_roster_' \+ roundKey\)/.test(load) && /plateIndex > 0 && Array\.isArray\(roster\)/.test(load));
check('varje spelare har en plats (slot) som följer hela rundan, och resultatet använder den', /slot: sp\.slot/.test(arcade) && /let seat = pl\.slot !== undefined \? pl\.slot : pi/.test(result) && /player_slot: seat/.test(result));
check('samlingens slaglista summerar per plats, inte per plats i den här sidans lista', /slotOf\(/.test(arcade) && (arcade.match(/slotOf\(/g) || []).length >= 4);
check('spelarlistan rensas när sista plattan är klar och när en ny omgång startas', /removeItem\('collection_roster_' \+ col\.id\)/.test(arcade) && /removeItem\('collection_roster_' \+ collectionId\)/.test(read('build.html')));

check('platta 1 av en samling börjar alltid om: gamla poäng, rundtoken, spelare och inställningar rensas, vilken sida man än startade från', /if \(plateIndex === 0\) \{\s*try \{ \['collection_scores_', 'collection_round_', 'collection_roster_', 'collection_plates_', 'collection_versions_', 'collection_config_'\]\.forEach/.test(load) && load.indexOf("if (plateIndex === 0) {") < load.indexOf("window._collectionScores = JSON.parse"));

check('plattföljden fryses när en runda startar (platta 1) och plattorna 2 och framåt följer den, så en ändring av samlingen under rundan flyttar inte på vägen',
  /setItem\('collection_plates_' \+ roundKey/.test(load) && /getItem\('collection_plates_' \+ roundKey\)/.test(load) && /CollectionRound\.continueRound\(/.test(load) && /colRes\.plates = r\.plates/.test(load));
check('rundans nycklar i sessionStorage bygger på samlingens eget id i versaler, så en länk med gemener hittar samma tillstånd som nästa platta och poängkortet', /const roundKey = String\(colRes\.id \|\| collectionId\)\.toUpperCase\(\)/.test(load) && !/sessionStorage\.\w+Item\('collection_\w+_' \+ collectionId/.test(load));
check('och den fryser bara om sidan själv finns i den frusna följden, annars gäller samlingen som den är (regeln finns på ett ställe, collection-round.js, som båda skärmarna använder)', /codeOf\(frozen\[o\.plateIndex\]\) !== String\(o\.courseCode\)\.toUpperCase\(\)/.test(read('collection-round.js')) && /collection-round\.js/.test(arcade) && /collection-round\.js/.test(read('arcade_mobile.html')));
check('den frusna följden rensas när rundan är slut och när en ny startas från byggsidan', /removeItem\('collection_plates_' \+ col\.id\)/.test(arcade) && /removeItem\('collection_plates_' \+ collectionId\)/.test(read('build.html')));

check('en samling som inte går att läsa in stoppar stora skärmen med ett felmeddelande och Försök igen (tre försök), i stället för att spela plattan som vanlig bana', /attempt < 3/.test(load) && /collection-load-error/.test(load) && /COULD NOT LOAD/.test(load) && /window\.location\.reload\(\)/.test(load) && /z-index:1000000/.test(load) && /getElementById\('global-loader'\);\s*if \(loadingScreen\) loadingScreen\.classList\.add\('hidden'\)/.test(load));

// --- en runda över flera sidor: samma plattor och samma versioner ---
const CR = require('../collection-round.js');
const P = c => ({ plate_code: c });
const colNow = (codes, versions) => ({ plates: codes.map(P), plate_versions: versions });
const started = ['A', 'B', 'C'].map(P);
let cr = CR.continueRound({ frozen: started, versions: { A: 1, B: 1, C: 1 }, collection: colNow(['A', 'C', 'B'], { A: 1, B: 1, C: 1 }), plateIndex: 1, courseCode: 'b' });
check('samma plattor i annan ordning: rundan går vidare i den ordning den startade med', !cr.changed && cr.plates.map(CR.codeOf).join() === 'A,B,C', JSON.stringify(cr));
cr = CR.continueRound({ frozen: started, versions: null, collection: colNow(['A', 'B', 'D'], {}), plateIndex: 1, courseCode: 'B' });
check('en platta utbytt: banan är inte längre den som startades (changed)', cr.changed === true);
cr = CR.continueRound({ frozen: started, versions: null, collection: colNow(['A', 'B'], {}), plateIndex: 1, courseCode: 'B' });
check('en platta borttagen: changed', cr.changed === true);
cr = CR.continueRound({ frozen: started, versions: { A: 1, B: 1, C: 1 }, collection: colNow(['A', 'B', 'C'], { A: 2, B: 1, C: 1 }), plateIndex: 1, courseCode: 'B' });
check('en redan spelad platta (A) publicerad igen sedan start: changed (dess resultat räknas inte längre)', cr.changed === true);
cr = CR.continueRound({ frozen: started, versions: { A: 1, B: 1, C: 1 }, collection: colNow(['A', 'B', 'C'], { A: 1, B: 1, C: 3 }), plateIndex: 1, courseCode: 'B' });
check('en platta som inte spelats än (C) publicerad igen är inget problem: dess resultat får den nya versionen', !cr.changed);
cr = CR.continueRound({ frozen: started, versions: { A: 1, B: 1, C: 1 }, collection: colNow(['A', 'B', 'C'], { A: 1, B: 2, C: 1 }), plateIndex: 1, courseCode: 'B' });
check('och inte heller plattan som spelas nu (B): den spelas in på sin nya version', !cr.changed);
// C was published again before it was reached; at plate 3 it is played in that version, and plate 3 must not count it as a change
cr = CR.continueRound({ frozen: started, versions: { A: 1, B: 1, C: 1 }, collection: colNow(['A', 'B', 'C'], { A: 1, B: 1, C: 3 }), plateIndex: 2, courseCode: 'C' });
const kept = cr.versions;
check('plattan som spelas nu sparas i den version den har nu (så nästa sida inte räknar den som omgjord)', !cr.changed && kept.C === 3 && kept.A === 1, JSON.stringify(cr));
cr = CR.continueRound({ frozen: started, versions: kept, collection: colNow(['A', 'B', 'C'], { A: 1, B: 1, C: 3 }), plateIndex: 2, courseCode: 'C' });
check('och en sida efter den (här samma sida igen) godkänner den versionen', !cr.changed);
cr = CR.continueRound({ frozen: ['A', 'B', 'C', 'D'].map(P), versions: { A: 1, B: 1, C: 1, D: 1 }, collection: colNow(['A', 'B', 'C', 'D'], { A: 1, B: 1, C: 3, D: 1 }), plateIndex: 3, courseCode: 'D' });
check('utan att ha uppdaterat versionen på sidan för C (gammal sparad version 1) skulle C räknas som omgjord: det är det som förhindras', cr.changed === true);
cr = CR.continueRound({ frozen: started, versions: null, collection: colNow(['A', 'B', 'C'], { A: 9 }), plateIndex: 1, courseCode: 'B' });
check('utan sparade versioner (äldre sida eller server) bedöms bara plattorna', !cr.changed);
cr = CR.continueRound({ frozen: null, versions: null, collection: colNow(['B', 'A'], {}), plateIndex: 1, courseCode: 'A' });
check('inget sparat från start: samlingen som den är', !cr.changed && cr.plates.map(CR.codeOf).join() === 'B,A');

// --- katalogen ---
const catalog = read('courses.html');
check('katalogens samlingskort hämtar samlingens topplista (/api/collections/<id>/leaderboard), vanliga banor sin egen', /course\._isCollection\s*\?\s*`\$\{API_BASE\}\/api\/collections\/\$\{encodeURIComponent\(course\._collectionId\)\}\/leaderboard`/.test(catalog) && /api\/courses\/\$\{encodeURIComponent\(course\.share_code\)\}\/leaderboard/.test(catalog));
check('katalogen läser svaret { leaderboard: [...] } (inte en lista) och skriver spelarnamn escapade', /data\.leaderboard/.test(catalog) && /name: esc\(r\.player_name/.test(catalog));

// --- servern ---
// --- en riktig bana: ett hål per platta (plate_holes 1); allt annat har 3 som förut ---
check('hål per platta: 3 som standard (inget värde, gammal samling, skräp), 1 bara för en riktig bana', core.perPlate(undefined) === 3 && core.perPlate({}) === 3 && core.perPlate({ plate_holes: null }) === 3 && core.perPlate('x') === 3 && core.perPlate(3) === 3 && core.perPlate(1) === 1 && core.perPlate({ plate_holes: 1 }) === 1 && core.perPlate('1') === 1);
check('plats för plattor: 18 hål är 6 plattor med 3 hål, 18 med 1 hål', core.roomFor('18') === 6 && core.roomFor('18', null) === 6 && core.roomFor('18', 1) === 18 && core.roomFor('9', { plate_holes: 1 }) === 9 && core.roomFor('3', 1) === 3);
check('en riktig 18-hålsbana rymmer 18 plattor men inte 19; en vanlig fortfarande bara 6', !core.checkPlateList('18', new Array(18).fill(0).map((_, i) => ({ plate_code: 'P' + i })), 1).error && !!core.checkPlateList('18', new Array(19).fill(0).map((_, i) => ({ plate_code: 'P' + i })), 1).error && !!core.checkPlateList('18', new Array(7).fill(0).map((_, i) => ({ plate_code: 'P' + i }))).error);
{
  const one = [{ plate_code: 'A1' }, { plate_code: 'B2' }];
  const r1 = (code, extra) => Object.assign({ share_code: code, is_draft: false, hole_count: 1, total_par: 4 }, extra || {});
  check('i en riktig bana är en platta med 1 hål rätt och en med 3 hål fel', !core.checkPlatesExist(one, [r1('A1'), r1('B2')], 1).error && /holes, a plate has 1/.test(core.checkPlatesExist(one, [r1('A1'), r1('B2', { hole_count: 3 })], 1).error || ''));
  check('och i en vanlig samling är en platta med 1 hål fortfarande fel', /holes, a plate has 3/.test(core.checkPlatesExist(one, [r1('A1', { hole_count: 3 }), r1('B2')]).error || ''));
  const comb = core.combineHoles([[{ n: 1 }, { n: 'x' }, { n: 'y' }], [{ n: 2 }]], 1);
  check('hålen i en riktig bana: ett per platta, i plattornas ordning', comb.length === 2 && comb[0].n === 1 && comb[1].n === 2, JSON.stringify(comb));
  const card = core.courseCard('18', [{ plate_code: 'A', name: 'Hål 1', holes: [{ par: 4 }] }, { plate_code: 'B', name: 'Hål 2', holes: [{ par: 5 }] }], { plate_holes: 1 });
  check('scorekortet för en riktig bana: hål 1 och 2 från platta 1 och 2, plats för 18 plattor', card.plateHoles === 1 && card.room === 18 && card.filled === 2 && card.holes.length === 2 && card.holes[1].no === 2 && card.holes[1].plate === 1, JSON.stringify(card));
  check('en vanlig samlings scorekort säger 3 hål per platta', core.courseCard('9', [{ plate_code: 'A', holes: [] }]).plateHoles === 3);
}

const server = read('server.js');
check('plattväljaren erbjuder bara banor med 3 hål', /!c\.hole_count \|\| c\.hole_count === 3/.test(read('build.html')));
check('topplistan räknar bara rundor på plattornas nuvarande version', /JOIN courses c ON c\.share_code = r\.course_code AND r\.course_version = COALESCE\(c\.version, 1\)/.test(server));
check('topplistan skiljer spelare på plats (player_slot), inte på namn', /COALESCE\(r\.stats->>'player_slot', r\.player_name\)/.test(server));
check('servern kontrollerar plattorna vid sparande och räknar totalpar själv', /checkPlateList\(type, plates, per\)/.test(server) && /checkPlatesExist\(cleanPlates, found\.rows, per\)/.test(server) && !/total_par\s*\}\s*=\s*req\.body/.test(server.slice(server.indexOf("app.post('/api/collections'"), server.indexOf("app.get('/api/collections/:id/leaderboard'"))));
check('servern lagrar samlingens slagindex och betyg, räknar om dem i samma transaktion som banan när en platta publiceras igen och låter en samlingsrunda ge en differential', /ADD COLUMN IF NOT EXISTS stroke_index JSONB/.test(server) && /await txdb\.query\('BEGIN'\);[\s\S]{0,2500}refreshCollectionsOf\(txdb, updateResult\.rows\[0\]\.share_code\);\s*await txdb\.query\('COMMIT'\)/.test(server) && /collDifferential/.test(server));
check('handikapphistoriken visar en samlingsrunda ur den ögonblicksbild servern skrev när rundan slutfördes (collection_go), inte ur föränderliga data, och en klient kan inte skicka in en egen', /stats \|\| jsonb_build_object\('collection_go'/.test(server) && /const go = r\.stats && r\.stats\.collection_go/.test(server) && /delete storedStats\.collection_go/.test(server));
check('betyg som saknas på en äldre samling räknas fram när de behövs (när samlingen läses och när ett resultat kommer in)', /async function ensureCollectionRatings/.test(server) && /coll = await ensureCollectionRatings\(pool, cr\.rows\[0\]\)/.test(server) && /const row = await ensureCollectionRatings\(pool, result\.rows\[0\]\)/.test(server));
check('en samling sparas i en transaktion som läser plattorna med delat lås, så en publicering som pågår inte kan smita förbi', /async function saveCollection\(db, req, shape\)/.test(server) && /FROM courses WHERE share_code = ANY\(\$1\) FOR SHARE/.test(server) && /await db\.query\('BEGIN'\);[\s\S]{0,1400}?const out = await saveCollection\(db, req, shape\)/.test(server));
check('en sparning som säger vilken lista den läste (expect_plates) låser samlingens rad och avvisas med 409 om listan ändrats under tiden', /SELECT plates FROM course_collections WHERE id = \$1 FOR UPDATE/.test(server) && /samePlateCodes\(cur\.rows\[0\]\.plates, req\.body\.expect_plates\)/.test(server) && /status\(409\)\.json\(\{ error: 'Collection changed', code: 'collection_changed' \}\)/.test(server));
check('omräkningen när en platta publiceras låser samlingens rad innan plattorna läses', /SELECT id, plates, plate_holes FROM course_collections WHERE id = \$1 FOR UPDATE/.test(server));
check('klienten skickar platsen (player_slot) med varje resultat, också på vanliga banor, och servern räknar bara plats 0 (eller ingen angiven plats) för handicapet', /: \{ player_slot: seat \},/.test(result) && /const guest = !!\(stats && stats\.player_slot !== undefined/.test(server) && /!flagged && !guest\) \{\s*newHcp = await updateHandicapIndex/.test(server));
check('servern lagrar hål per platta, väljer det när samlingen skapas och behåller det sedan, och räknar platser och hål med det', /ADD COLUMN IF NOT EXISTS plate_holes SMALLINT/.test(server) && /SELECT plate_holes FROM course_collections WHERE id = \$1/.test(server) && /collectionsCore\.roomFor\(coll\.type, coll\)/.test(server) && /collectionsCore\.roomFor\(col\.rows\[0\]\.type, col\.rows\[0\]\)/.test(server) && /courseCard\(col\.type, ordered, col\)/.test(server) && !/HOLES_PER_PLATE/.test(server));
check('spelet räknar hålnummer och scorekort med samlingens hål per platta', /plateIndex \* \(parseInt\(colRes\.plate_holes, 10\) === 1 \? 1 : MAX_HOLES\)/.test(read('arcade-load.js')) && /let offset = acc\.plateIndex \* per;/.test(read('arcade.html')) && /let offset = pIdx \* per;/.test(read('arcade.html')) && /const holeOffset = collection \? plateIndex \* perPlate : 0;/.test(read('arcade_mobile.html')) && /Math\.floor\(parseInt\(col\.type\) \/ perPlate\)/.test(read('build.html')));
check('servern har en topplista för samlingen', /app\.get\('\/api\/collections\/:id\/leaderboard'/.test(server));

console.log(failed ? '\n' + failed + ' failed' : '\nall passed');
process.exit(failed ? 1 : 0);
