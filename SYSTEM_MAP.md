# Golf OS — Komplett Systemkarta (2026-05-02)

## Projekt
- **Namn:** 3D-Golf-AR / Golf OS
- **Sökväg:** `c:\Antigravety projekt\3D-Golf-AR\`
- **Deploy:** Railway (auto-deploy från GitHub `main`)
- **Repo:** `https://github.com/Fatdevil/3D-Golf-AR.git`
- **Stack:** Express + PostgreSQL + Vanilla JS (zero-toolchain, inga bundlers)
- **Entrypoint:** `server.js` → serverar statiska filer + API

---

## Arkitektur

```
arcade_hub.html          ← HUBBEN: välj aktivitet (Range/Courses/Build/Games)
    ↓ navigerar till
arcade.html              ← SINGLE SOURCE OF TRUTH: Builder + Play + Test
    ├── ?autorun=new_build              → Ny tom bana (BUILD mode)
    ├── ?autorun=edit_build&edit=CODE   → Ladda draft för redigering (BUILD)
    ├── ?autorun=setup&course=CODE      → Ladda publicerad bana (PLAY)
    ├── ?course=CODE&mode=range         → Driving range (TEST)
    └── (default, ingen param)          → TEST mode
```

### Moduler (alla som `<script src>` i arcade.html)
| Fil | Syfte |
|-----|-------|
| `arcade-auth.js` | Device ID auth (UUID i localStorage) |
| `arcade-aim.js` | Sikte: bäring, vridning, tap vs drag (ren matte, `window.AimMath`) |
| `arcade-flight-cam.js` | Flygkamera: tee-kamera med zoom, bana till landningsvy från apex, slow motion (ren, `window.FlightCam`) |
| `arcade-shot-plan.js` | Slagplan: klubb och kraft till siktpunkten, vind- och terrängeffekt (sökning, `window.ShotPlan`) |
| `arcade-feature-flags.js` | Free/Premium feature gating |
| `arcade-api-service.js` | Centraliserat HTTP API-lager med auth headers |
| `arcade-storage-service.js` | localStorage-abstraktion (drafts, compressed levels) |
| `arcade-surface.js` | Underlagsklassificering (pixel → GREEN/FAIRWAY/…), delas av `localGetTerrainAt` (lie) och `physicsTerrainAt` (bollfysik); snö ändrar aldrig underlaget |
| `water-core.js` | Det ritade vattnets regler utan webbläsare (`window.WaterCore`): vilken punkt som är vatten, vattenbildens celler, dammarnas nivåer för spegeln; delas av `arcade-water.js` och `arcade_mobile.html` |
| `gspro-bridge/protocol.js` | GSPro Open Connect-protokollet utan nätverk: ramning av TCP-strömmen, normalisering av slag (BackSpin/SideSpin, heartbeat), kvitton; används av `gspro-bridge/bridge.js` |
| `arcade-swing-engine.js` | Swing meter UI + timing-logik |
| `arcade-scene-engine.js` | Three.js scen-setup (ljus, skybox, fog) |
| `arcade-tracer-engine.js` | Bollspår-rendering (Classic, Phantom, Pro Dot + premium) |
| `arcade-terrain-overlays.js` | Contour maps, heatmaps, pro grid |
| `arcade-perlin.js` | Perlin noise för terränggeneration |
| `arcade-bag.js` | Spelarens bag: snitt per klubba från rangens launch monitor-slag, klubbförslag på banan (`window.PlayerBag`) |
| `arcade-range-markers.js` | Rangens markeringar: avståndsbågar, mål med flagga per 50, streckad mittlinje och skyltar, i spelarens enhet (`window.RangeMarkers`) |
| `arcade-range-template.js` | Den färdiga övningsrangen: Range Tee och tre riktiga greener med flagga (60, 100, 140 m) (`window.RangeTemplate`) |
| `ratings.js` | Stjärnor för publicerade banor och ranger: på kort och för att betygsätta (`window.GolfRatings`) |
| `arcade-range-practice.js` | Inspel på rangen: utslagsplats på valt avstånd från en greens pinne, resultat mot pinnen, statistik per avstånd, inspeltest med poäng och rekord, spridning runt pinnen (`window.RangePractice`) |
| `arcade-range-session.js` | Range-session: slaglista, klubbsnitt (gapping), landningsprickar och spridningsellips, CSV (`window.RangeSession`) |
| `arcade-lm-bridge.js` | WebSocket till Launch Monitor (SkyTrak/GSPro) på ws://localhost:8081 |
| `lm-shot-quality.js` | Vad ett launch monitor-slag verkligen mätte (`window.LMShotQuality.check`): avvisat, uppmätt, uppskattat, saknat. Ett saknat värde blir aldrig 0 |
| `lm-shot-review.js` | Ett rangeslag från launch monitorn före bagen (`window.LMShotReview`): rådata som det kom, carry i standardförhållanden, felträffar, felmätningar och fel klubba |
| `shot-sync.js` | Slagbanken på enheten (`window.ShotSync`): utkorg per slag i localStorage, offline, gamla lokala slag en gång, bagen från servern, koppla en enhet med kod |
| `shot-bank-core.js` | Slagbanken på servern: vad ett slag får innehålla innan `server.js` sparar det (`normalize`), raden tillbaka till enheten, koderna för en ny enhet |
| `training-stats.js` | Training Lab: statistiken per klubba ur slagbanken (carry, spridning, felträffar, bollfart, spinn, perioder, pass, trend), räknad på servern |
| `combine-core.js` | Golf Combine 9: nivåer, mål, poäng, regler för officiellt och omslag, historik (delas av server och sida) |
| `combine-play.js` | Golf Combine 9 på rangen: nivåval, mål för mål, omslag, resultatkortet |
| `minigame-shell.js` | Det minispelen delar (`?game=...`): startkort, turrad, ord efter slaget, resultatkort, väntan på rangen, lämningen av varje range-slag till spelet (`window.MiniGameShell`) |
| `balloon-core.js` | Ballongjakt: arenan (tre nivåer), träffregeln, turer och stjärnor (ren, `window.BalloonCore`) |
| `balloon-play.js` | Ballongjakt på övningsrangen (`?game=balloons`): startkort, ballonger i 3D, turrad, resultatkort, mätlogg för LM-slag (`window.BalloonPlay`) |
| `balloon-editor.js` | Ballongjakt: karteditorn, där barnet flyttar de tre ballongerna på en karta ovanifrån (`window.BalloonEditor`) |
| `balloon-validate.js` | Ballongjakt: hur ofta spelet skulle poppa fel ballong jämfört med launch monitorns egen landning; mätloggen som CSV (ren, `window.BalloonValidate`) |
| `paint-core.js` | Färgkriget: planerna (tre nivåer), klickarna i rutor om 1 m, turer, täckning och stjärnor (ren, `window.PaintCore`) |
| `paint-play.js` | Färgkriget på övningsrangen (`?game=paint`): planen på marken som en bild av rutorna, klickringen, resultatkort (`window.PaintPlay`) |
| `server-physics.js` | Bollflykten på servern (physics.js i en sandlåda): var ett slag landar i standardförhållanden, för Combine-poängen |
| `shot-reference.js` | Referensvärden: launch monitorns egen carry, total och sidled, med slaget från bryggan eller importerade ur en CSV från launch monitorns app, och säker matchning mot slagbanken |
| `shot-diagnostics.js` | Valideringsrapporten: per slag, per Combine-test och över många test, spelets bollflykt mot launch monitorns egna värden (läser bara) |
| `training-lab.js` | Training Lab-sidan (`training.html`): visar statistiken med antal slag, varningar och vad som är uppmätt |
| `physics.js` | Ballistisk fysikmotor (drag, spin, bounce, roll) |
| `arcade.css` | Extraherad CSS |

### Viktiga globaler (window namespace)
| Variabel | Syfte |
|----------|-------|
| `window.G` | Game context: `{ scene, inputMode }` |
| `window.GolfAuth` | Auth state: `{ userId, user, isPremium }` |
| `window.FEATURE_FLAGS` | Feature gating config |
| `window.canUseFeature(key)` | Premium-check |
| `window.ArcadeAPI` | HTTP API methods |
| `window.ArcadeStorage` | localStorage helpers |
| `window.MAX_HOLES` | Konstant = 18 (max hål per terrain) |
| `window.players` | Array av spelare med `.scores[]`, `.name`, `.color` |
| `window.courseHoles` | Array[MAX_HOLES] med `.par`, `.tees`, `.flag`, etc. |
| `window.playingHoleIndex` | Aktuellt hål (0-indexed) |
| `currentEditCode` | share_code för bana under redigering |
| `window.lmConnected` | true om Launch Monitor är ansluten |

---

## Databas (PostgreSQL på Railway)

### Tabeller

```sql
-- ANVÄNDARE
users (
    id VARCHAR(50) PK,              -- Device UUID
    display_name VARCHAR(255),
    email VARCHAR(255),              -- NULL för device-only
    auth_provider VARCHAR(20),       -- 'device' | 'google' (framtida)
    is_premium BOOLEAN DEFAULT false,
    premium_plan VARCHAR(20),
    premium_until TIMESTAMP,
    builder_score INT DEFAULT 0,     -- +1 per spelad runda på dina banor
    created_at TIMESTAMP
)

-- BANOR
courses (
    id SERIAL PK,
    share_code VARCHAR(20) UNIQUE,   -- "ABC123" — publikt ID
    name VARCHAR(255),
    author VARCHAR(255),
    owner_id VARCHAR(50),            -- → users.id (vem byggde)
    holes JSONB,                     -- Array[18] med tees/flag/par per hål
    targets JSONB,
    trees JSONB,
    terrain_heightmap TEXT,          -- JSON: {ground: [...], water: [...]}
    terrain_biomemap TEXT,           -- Base64 JPEG
    theme_data JSONB,               -- {biomeId, config}
    hole_count INT,                  -- Dynamiskt räknat vid publicering
    total_par INT,                   -- Dynamiskt räknat vid publicering
    version INT DEFAULT 1,           -- Bumpar vid re-publish
    play_count INT DEFAULT 0,        -- Ökar per spelad runda
    likes INT DEFAULT 0,
    is_draft BOOLEAN,
    is_range BOOLEAN,
    is_hidden BOOLEAN DEFAULT false, -- Admin-moderering
    created_at TIMESTAMP,
    updated_at TIMESTAMP
)

-- RUNDRESULTAT / LEADERBOARD
course_records (
    id SERIAL PK,
    course_code VARCHAR(20),
    course_version INT,
    player_id VARCHAR(50),
    player_name VARCHAR(255),
    input_mode VARCHAR(20),          -- 'SWING_METER' | 'LAUNCH_MONITOR'
    lm_device VARCHAR(50),           -- 'SkyTrak' | 'Trackman' | NULL
    total_score INT,
    score_vs_par INT,
    hole_scores JSONB,
    stats JSONB,
    flagged BOOLEAN DEFAULT false,   -- Rimlighetskontroll
    tournament_id VARCHAR(20),       -- NULL = normal runda, annars turnerings-ID
    played_at TIMESTAMP
)

-- TURNERINGAR (grund lagd, ej UI ännu)
tournaments (
    id VARCHAR(20) PK,
    name VARCHAR(255),
    course_code VARCHAR(20),
    created_by VARCHAR(50),
    input_mode VARCHAR(20) DEFAULT 'ANY',
    starts_at TIMESTAMP,
    ends_at TIMESTAMP,
    max_players INT DEFAULT 0,
    is_public BOOLEAN DEFAULT true,
    description TEXT,
    created_at TIMESTAMP
)

-- ASSETS (admin-hanterade 3D-modeller)
custom_assets (id, name, category, subcategory, icon, file_data, config)

-- BIOMES (admin-hanterade miljöteman)
biomes (id, name, config)
```

---

## API-ytor

### Auth
| Endpoint | Metod | Syfte |
|----------|-------|-------|
| `POST /api/auth/register` | POST | Skapa/hämta user via device_id (kräver enhetens token om kontot har en; svaret har aldrig `token_hash`) |
| `GET /api/users/:id` | GET | Hämta profil |
| `PUT /api/users/:id` | PUT | Uppdatera display_name (kräver auth) |
| `GET /api/users/:id/handicap` | GET | Handicapindex och senaste rundor |

### Courses
| Endpoint | Metod | Syfte |
|----------|-------|-------|
| `GET /api/courses` | GET | Lista publicerade banor (exkl. draft, range, hidden). `?q=` söker i namn, skapare och kod, `?sort=new\|top\|popular`, `?offset=` nästa sida (50 per sida). Varje rad har `rating_avg`, `rating_count` och spelarens `my_rating` |
| `GET /api/ranges` | GET | Samma lista för publicerade ranger (exkl. draft och hidden) |
| `GET /api/ranges/:code/approach?test=` | GET | Inspeltestets topplista på rangen: varje spelares bästa (bäst först), antal spelare och spelarens egen placering (`me`) |
| `POST /api/ranges/:code/approach` | POST | Ett avslutat inspeltest (kräver id): servern räknar resultatet från slagen själv. Bara publicerade ranger och övningsrangen (`GOLFOS-PRACTICE`), bara spelets tester (9/18 slag, banden 30–80, 50–150, 100–180, m/yd), slag som stämmer med testet |
| `GET /api/courses/:code/rating` | GET | Banans eller rangens betyg: snitt, antal, spelarens egna och `is_mine` |
| `POST /api/courses/:code/rating` | POST | Betygsätt 1–5 stjärnor (kräver id; ett betyg per spelare som ersätts; inte egen bana, utkast eller dold: 403/404; fel antal: 400) |
| `POST /api/courses` | POST | Spara/uppdatera bana (kräver id, 401 annars; med ownership-check) |
| `GET /api/courses/:code` | GET | Ladda en bana |
| `POST /api/courses/:code/like` | POST | Gilla en bana (äldre; listorna visar nu betyg) |

### Collections (banor av flera 3-hålsplattor)
| Endpoint | Metod | Syfte |
|----------|-------|-------|
| `GET /api/collections` | GET | Lista samlingar (`is_mine`, aldrig `owner_id`) |
| `GET /api/collections/:id` | GET | En samling; `plate_versions` ger varje plattas nuvarande `version` |
| `POST /api/collections` | POST | Spara/uppdatera (en samling med ägare ändras bara av ägaren: utan id 401, annat id 403; utan id 401 också för en ny samling; äldre ägarlösa samlingar kan ändras av vem som helst; plattlistan kontrolleras; `expect_existing: true` ger 404 om samlingen raderats) |
| `GET /api/collections/:id/leaderboard` | GET | Ett varv över alla plattor räknas ihop |
| `DELETE /api/collections/:id` | DELETE | Radera (ägaren; en äldre samling utan ägare, sparad innan id krävdes, kan raderas av vem som helst som skickar ett id) |

### Leaderboard
| Endpoint | Metod | Syfte |
|----------|-------|-------|
| `POST /api/courses/:code/results` | POST | Spara rundresultat + sanity check + builder score |
| `GET /api/courses/:code/leaderboard` | GET | Hämta topplista (?mode=LAUNCH_MONITOR&period=month) |

### Ranges
| Endpoint | Metod | Syfte |
|----------|-------|-------|
| `GET /api/ranges` | GET | Lista publicerade ranges |

### Assets & Biomes (admin, lösenord från ADMIN_PASSWORD)
| Endpoint | Metod |
|----------|-------|
| `GET /api/assets` | Lista assets (utan file_data) |
| `GET /api/assets/:id/download` | Hämta asset med file_data |
| `POST /api/assets` | Spara/uppdatera (kräver password) |
| `DELETE /api/assets/:id` | Radera (kräver password) |
| `GET /api/biomes` | Lista biomes |
| `POST /api/biomes` | Spara/uppdatera (kräver adminPassword) |

---

## Bekräftade Designbeslut

| Beslut | Val |
|--------|-----|
| Auth | Device ID (auto-UUID) + valfri Google (framtida) |
| Betalmodell | Månad 49 kr + År 399 kr (Stripe, ej byggt ännu) |
| Free/Premium | Gameplay free, LM + premium-tracers + analytics bakom paywall |
| Leaderboard | Separerat LM vs Swing Meter, all-time + månad |
| Anti-fusk | Rimlighetskontroll (flagga, ej blockera) |
| Versionshantering | Ny version vid re-publish, leaderboard nollställs per version |
| Gamla versioner | Ej spelbara, leaderboard arkiveras |
| Builder Rewards | Badge + status (builder_score) |
| Edit-skydd | owner_id kontrolleras server-side, 403 om ej ägare |
| Moderering | Admin-flagga is_hidden |
| MAX_HOLES per terrain | 9 (obligatoriskt) |
| 18-hålsbana | "Make the Turn" = två 9-hålsbanor länkade (ej byggt ännu) |
| Per-hål-scener | Framtida uppgradering — dropar in i samma playlist-arkitektur |
| Feature Flags | Per game mode × input source, konfigurerbar runtime |
| Turnerings-grund | Tabell finns, UI ej byggt |

---

## Spelflöde (PLAY mode)

```
1. Ladda bana via ?course=CODE
2. startRound() → teleportToHole(0)
3. Swing Meter ELLER Launch Monitor → triggerRealShot(data)
4. physics.js beräknar bana → tracer ritar
5. Boll landar → nextShot() eller holeComplete()
6. holeComplete() → spara score → startNextHole()
7. startNextHole() → letar nästa hål med tee+flag
8. Inga fler hål → ROUND_COMPLETE
9. submitRoundResult() → POST /api/courses/:code/results
10. Leaderboard position visas på scorecard
```

---

## Kända Begränsningar / TODO

| Vad | Status |
|-----|--------|
| Stripe Premium (checkout + webhook) | ❌ Ej byggt (Fas 6) |
| Google OAuth | ❌ Ej byggt |
| "Make the Turn" (linked 9+9) | ❌ Ej byggt |
| Turnerings-UI | ❌ Ej byggt (tabell finns) |
| Builder Dashboard (analytics) | ❌ Ej byggt |
| Course Rating (1-5 stjärnor) | ❌ Ej byggt |
| Hub: Edit-knapp på egna publicerade banor | ❌ Ej byggt |
| Hub: Leaderboard-knapp på course-kort | ❌ Ej byggt |
| Premium upsell modal | ✅ Byggt (arcade-feature-flags.js) |
| Scorecard dynamiskt hålantal | ✅ Fixat (3, 5, 7, 9 hål fungerar) |
| Admin-lösenord hårdkodat | ⚠️ Bör bytas i produktion |

---

## Filstorlekar (referens)
- `arcade.html` — ~460 KB (monolith, gradvis modulariseras)
- `server.js` — ~25 KB
- `physics.js` — ~54 KB
- Moduler — 2-20 KB var

## Nyckelteknologi
- Three.js (3D-rendering, importerat via CDN)
- PostgreSQL (Railway-hostad)
- Express.js (backend)
- WebSocket (Launch Monitor-brygga)
- Vanilla JS (inga frameworks i frontend)

## Städning (2026-10)
Borttaget ur roten, finns kvar i git-historiken: gamla sidor (`arcade_clean`, `arcade_golden_backup_*`, `live_*`, `minigolf_backup`), engångsskript (`patch_*`, `fix_*`, `debug*`, `find*`, `check*`, `temp*`, `test_script_*`), `animate.js`, `count_lines.ps1` samt oanvända sprites/texturer/panoramabilder. `arcade.html` är fortfarande enda källan för bygg- och spelläget.

### Uppdelning av arcade.html (pågår)
Det stora inbyggda skriptet i `arcade.html` delas upp i egna filer, ett område i taget. Koden flyttas oförändrad och körs på exakt samma plats i ordningen (vanliga `<script src>`, så toppnivå-`let`/`const` delas fortfarande mellan filerna). Delfiler hittills: `arcade-biomes.js` (biom-data), `arcade-biome-tints.js` (trädtoner), `arcade-putt-odds.js` (Tour Pro-odds), `arcade-green-viz.js` (greenens rutnät/heatmap och breaklinje), `arcade-water.js` (vatten), `arcade-library.js` (3D-bibliotek, förinställningar, Poly.pizza), `arcade-rules.js` (mulligan, dropp, straffdropp), `arcade-save.js` (serialisera, spara, publicera, exportera), `arcade-load.js` (ladda bana, startmallar, import), `arcade-round-result.js` (rundresultat), `arcade-leaderboard.js` (topplista). Kvar i `arcade.html`: animate-loopen, spelflödet, skott, indatahanteringen, ångra/gör om och startblocket.
- Verktyg: `python3 tools/split-script.py cut NAMN.js --start ... --end ...` flyttar ett radintervall; `python3 tools/split-script.py verify origin/main` bevisar att allt lagt tillbaka är byte-identiskt med förra versionen.
- Skydd: `npm run smoke` (se `tests/README.md`) fångar saknade filer, nya sidfel och förlorade globaler.


## Green och tee följer marken efter sculpt (2026-10)
`studio-reanchor.js` (`window.reanchorStudiosAfterSculpt(preHeights)`), anropas från `finalizeSculptStroke` när ett höjdpenseldrag släpps.
- Green och tee lagras som "orörd mark (`origHeights`) + utplaning". Ett sculpt-drag ändrar den färdiga ytan, så att bara köra om pipelinen hade återställt gamla `origHeights` och raderat draget.
- Efter draget läggs höjdskillnaden (marken före draget sparas i `window._strokePreHeights` vid pointerdown) in i `origHeights`, `baseElevation` flyttas med medelskillnaden under ytan, och `applyGreenPipeline` / `applyTeePipeline(..., heightsOnly)` körs om. Resultat: platt yta på den nya marknivån, kullen finns kvar runt omkring.
- `origHeights` ersätts alltid med en NY array (undo-tillstånden pekar på den gamla), så ångra/gör om stämmer.
- Fairways: sculpt-draget bakas alltid in i fairwayns `origHeights`; pipelinen körs om bara om fairwayn redigerar höjder (vågor eller lutningstak). Bunkrar berörs inte än.
- **Bunkrar (2026-10):** bunkrar är också "orörd mark + urgrävning". Draget bakas in i `bunker.origHeights` (ny array, gamla lämnas för undo) och `applyBunkerPipeline` körs om för bunkrar nära draget, samt för alla bunkrar med ändrad bbox på ett hål där green/tee/fairway kördes om (de nollställer marken runt sig, inklusive bunkerns grop). Utan detta fick en kulle runt green gamla markhöjder tillbaka vid nästa bunkerredigering. Bake-only-läget (vatten, berg, stamp) bakar in i fairway och bunker utan omkörning.

## Fairway: lutningstak (2026-10)
`fd.maxSlopePct` (0/saknas = av, 1–20 %, reglage "Max lutning" i Fairway Studio, flik Bredd & Terräng). `applyFairwayPipeline` kör efter vågorna `window.limitHeightSlope` ("thermal relaxation": grannhöjder får skilja högst tak × rutnätsavstånd, överskottet flyttas mellan dem, massan bevaras). Fri inne i fairwayn, tonar ut över rough-ringen, låst i greenzonen och utanför. En kulle blir alltså mjukare, inte bortgrävd. `window.fairwayEditsHeights(fd)` avgör om en fairway rör höjder (vågor eller tak). Sparas som `maxSlopePct`. Kostnad: ~80 ms för en normal fairway, ~0,4 s för en mycket stor (400 m).

## Fairway-reglage bygger först vid släpp (2026-10)
Reglagen Semi-rough, Rough och Max lutning (`sf-semirough-width`, `sf-rough-width`, `sf-max-slope`) flyttar under dragning bara knoppen och siffran (`oninput`). Själva ombygget (`updateLiveFairway`) och sparningen körs i `onchange`, alltså när man släpper. Tidigare byggdes hela pipelinen vid varje pixel och knoppen släpade. `window._sfDrag` (id på reglaget som dras) hindrar `FairwayStudio.syncUIValues` från att flytta tillbaka knoppen eller siffran under dragningen. Rough-reglaget har två lyssnare (inline-attribut i `arcade.html` och `addEventListener` längre ned); bara det inbyggda `onchange` bygger.

## Fairway: lutningstak längs och tvärs (2026-10)
Två tak: `fd.maxSlopePct` = tvärs (sidolutning; på banor sparade före uppdelningen det enda taket) och `fd.maxSlopeAlongPct` = längs spelriktningen (uppför/nedför, 0 = samma som tvärs). Reglagen "Max lutning tvärs (sidled)" (`sf-max-slope`) och "Max lutning längs" (`sf-max-along`) i Fairway Studio, flik Bredd & Terräng; tips 6 % tvärs / 15 % längs. `limitHeightSlope(..., aniso)` begränsar gradienten till en ellips `(längs/taklängs)² + (tvärs/taktvärs)² ≤ 1` med en spelriktning per vertex (`aniso.tx/tz`); utan `aniso` (eller med lika tak) är det exakt det gamla enkla taket. Spelriktningen kommer från `window.fairwayAxisField(hole, fd)`: linjen tee → målpunkt → green (en dogleg följer svängen, 15 m mjuk övergång vid knäcken), annars konturens huvudaxel; riktningen är utan tecken (uppför och nedför behandlas lika). Begränsning: taket kan bara släta en lokal kulle. En jämn lutning över hela fairwayn går inte att ändra, eftersom konturen är låst mot marken runt den. Planerarens gula läge bygger fortfarande med ett enda tak (`SHAPE.fairway.cap`), `_fairwayMaxSlopeAlongPct` nollställs under bygget som `_fairwayMaxSlopePct`.

En ny fairway som byggs för hand startar alltid med båda taken av (0), oavsett vad reglagen höll från förra fairwayn; bygget rör bara marken om byggaren själv drar upp ett tak. Den orange varningen när taket inte nås säger att marken är för brant och pekar på Platta till/Ramp, att flytta fairwayn eller att stänga av taket.

## Berg-spline: öppen linje, magnet, ingen korsning (2026-10)
Kulle (MTN → Hill) ritas som green/fairway: bollarna är stora (0,85 m, växer med formens storlek, första 1,4×) och linjen är öppen (ljusare) tills formen stängs. En stängning sker genom att klicka nära första bollen eller på den (`window.closeMountainShape`, flaggan `window._mtnClosed`); en stängd form tar inga fler punkter, en boll som tas bort med högerklick (på bollen eller sista punkten) öppnar formen igen. Bygg fungerar även utan stängning (bygget stänger själv, förhandsvisningen av yta och höjdstav räknas alltid på den stängda formen). Korsning stoppas för kulle och bergsrygg: ny punkt (`polylineSelfIntersects` på öppen kedja), drag av boll (`moveWouldCross`) och byggknapparna (`validateSmartShape` / öppen kontroll för ryggen). Rund kulle som dras ut (`hillDrag`) är direkt stängd. Byggknapparna och magneten kontrollerar även den utjämnade kurvan (`window.mtnOutlineCrosses`, samma provtagning som bygget), eftersom kontrollbollarna kan vara korsningsfria medan Catmull-Rom-kurvan mellan skarpa svängar slingrar sig över sig själv. Smoke-testet klickar i `MTN` med kameran rakt uppifrån.

## Exakt förhandsvisning av berget (2026-10)
Kullens höjder räknas av en ren funktion, `window.mtnHillField(points, height, jagMul, {stride})` (`smart-builder.js`), som inte skriver till terrängen. `executeSplineMountain` skriver dess `newH` till marken, och förhandsvisningen (`buildHillMesh` i `arcade.html`) ritar samma värden som en genomskinlig 3D-yta 0,15 m över marken, färgad efter lutning över cirka 4 m (grönt ≤ ~30°, gult till 45°, rött över). Bara celler där marken faktiskt höjs (> 3 cm) ritas, så ytan visar var berget börjar. Under ritning/reglage ritas ett glest nät (~6 000 celler) direkt och fullt nät (≤ 90 000) 180 ms efter sista ändringen. Rutan "Visa som nät" (`window._mtnPreviewWire`) visar trådnät. Smoke-testet jämför varje vertex mellan förhandsvisning och bygge.

## Berg: ett enda läge och en bergsform (2026-12)
- **Ett läge.** MTN har bara den slutna formen. Stämpel (dess panel fanns inte längre i sidan, och ett klick gav ett fel) och Bergsrygg är borttagna, med sina funktioner (`captureTerrainStamp`, `applyTerrainStamp`, `executeRidgeMountain`, `mtnRidge*`). `setMtnMode` finns kvar för de som öppnar verktyget, och varje läge blir formen. Sökningen "bergsrygg" öppnar Berg; "ås" öppnar fortfarande Terrass.
- **Rita:** klicka ut punkter, eller håll ner och dra för att rita formen fritt (`_freeStroke`, förenklad med `mtnSimplifyStroke`, högst 24 punkter). Släpper man stängs formen om stängningen inte korsar linjen. Den gamla "dra ut en rund kulle" är borta. En lång smal form blir en ås, eftersom höjden följer avståndet till kanten.
- **Formen** (`mtnHillField`): höjden är vald höjd men högst 0,8 × avståndet från toppen till närmaste kant (`window.mtnHeightFor`), så en smal form ger ett lägre berg i stället för en vägg; förhandsvisningen säger det (`mtn_narrow`). Profilen är konkav (t^1,6): flack fot, brantare uppåt, en topp och ingen platå. En långsam brusterm sänker delar av kammen upp till 15 % (toppar och sadlar, `_mtnSummit`), och revben och raviner löper nerför sidorna (brus utlagt längs kanten och långsamt inåt, runt en cirkel så att det inte blir någon söm). Höjdknapparna är 10, 30 och 60 m, reglaget går till 100 m. Den gula stolpen räknas med samma uttryck (`window.mtnPeakHeight`).
- **Gräsberg** (knappen 🌿 i panelen, `window._mtnGrass`, `window.mtnIsGrass`): en mjuk, rundad kulle (smoothstep) utan revben och fint brus, högst 0,28 × avståndet till kanten hög, så att ingen sida blir brantare än cirka 23°. Skuggningen målar sten först från cirka 27° (normalens y 0,89 i det mildaste fallet), så ett gräsberg blir alltid gräs. Det kräver en bredare form för samma höjd (30 m behöver ungefär 210 m bredd).
- Vakter: `tests/smoke/arcade-smoke.js` (formen: aldrig över vald höjd, ingen platå, flack fot, revben; gräsbergets lutning; fri ritning stängs; ett läge).

## Kontaktskuggor (2026-12)
- `arcade-contact-shadows.js` (`window.ContactShadows`): en mjuk, sval skugga där saker möter marken, oberoende av solens skuggkarta (som bara täcker 80 m runt bollen). Under varje placerat föremål (`placedTrees`): mörkt runt foten (trädets stam, hela stenen) och svagt under ett träds krona. Vid foten av en sluttning (berg, kullar, vallar): marken mörknar där den böjer uppåt (kaviteten: den utjämnade höjden över markens egen höjd). Under bollen: en liten mörk fläck som bleknar när bollen lyfter.
- Föremålen och kaviteten målas i en bild över hela plattan (1536 × 1536, luminans = föremålen, alfa = kaviteten) och ritas om bara när föremålen eller marken ändras (kontrolleras ungefär en gång i sekunden, signaturer över föremålen och höjderna). Bollen är en uniform (`uBallC`), ingen bild.
- GLSL: `CONTACT_GLSL` i `terrain-shells.js` (`uContactMap`, `uContactOn`, `contactShade(uv, kavitet)`, `CONTACT_TINT`), delad av marken (`arcade.html`, efter molnskuggorna) och grästuvorna, så en tuva i skuggan är lika mörk som marken under. Bunkrar och greener får ingen kavitetsskugga (deras gropar är deras form). Av i minikartan.
- Fotavtryck (`footprint`): profilträd stam/rotfot och `reach` för kronan, stenar och andra `physics.radius`, annars en del av höjden. Moln och bakgrundens berg får ingen; ett föremål som flyter (näckros, lyft med offset) får ingen.
- `?contact=0` stänger av (sparas som `golf_contact`), `?contact=1` på igen. Av på AutoQualitys lägsta nivå. Inga extra trianglar eller ritanrop.
- Tester: `tests/test_contact_shadows.js` och en kontroll i smoke-testet.

## Ultra: den målade världen med max detalj (2026-12)
- En nivå ovanför nivå 1 i den automatiska grafiken (`arcade-auto-quality.js`, `ULTRA`, internt nivå -1, `AutoQuality.level()` ger 0). Bara på dator. Nås som vilket steg upp som helst (tre mjuka fönster på nivå 1) och lämnas när det går trögt (då spärras Ultra en stund, som andra nivåer). En dator börjar aldrig i Ultra första gången.
- Reglagen (`applyUltra`): skuggkartan 4096 texlar över 260 m (`window.setShadowUltra`, i stället för 2048 över 160 m), träden i 3D till 240 m (`far: 1.6`), grästuvorna till 80 m och blommorna till 100 m (`terrain-shells.js` `setUltra`, nivån `ULTRA` som bara lyfter HIGH) och konturerna på (`setInk(true, false)`, utom när spelaren valt själv i `golf_ink`).
- Grafikkortet (2026-12-12): spelet ber om det starka kortet på dator (`powerPreference: 'high-performance'` när `WebGLRenderer` skapas, `window.gpuPowerPreference()` i `arcade.html`), så en bärbar dator med två kort ritar med grafikkortet och inte det inbyggda. Webbläsaren får välja själv på telefon och surfplatta (`isTouchDevice()`), för batteriets skull. `?gpu=default` stänger av önskemålet (sparas i `golf_gpu_pref`), `?gpu=high` slår på det igen. Det är en vädjan som webbläsaren kan strunta i; effekten syns bara på en riktig dator med två kort. Test: `tests/test_gpu_pref.js`.
- Andra omgången: markens bild med full anisotropisk filtrering (`window.setGroundAniso`, upp till 16), FXAA i graderingspassagen för kanter som skärs ut ur bilder, som tuvor, lövkort och konturer (`PostFX.setSmooth`, bara när ljus & färg är på), vattnets riktiga spegling i 1024 (`setWaterUltra`, utom när spelaren valt vattnet själv i `golf_water_q`; ritas bara när plattan har vatten) och vind i gräset: varje tuva fladdrar i egen takt och vindbyar ger en ljus glans över ruffen (`uGrassUltra` i `terrain-shells.js`, delad uniform `window.grassUltraUniform`).
- Klumpar och vindvågor i gräset (2026-12, alla nivåer): tuvorna i `terrain-shells.js` (CARD_VERT) växer i klumpar på 2–4 m. Varje tuva hittar sin klump som närmaste av 3×3 skakade cellmitter (cell 2,8 m); klumpen ger tuvorna en gemensam höjd (0,72–1,3), lägre i kanten, en lutning in mot mitten plus en egen riktning, och en egen färgton. Inga extra trianglar. Vindbyarnas ljusa glans syns nu på alla nivåer (70 % av Ultras), och vindens lutning svänger mer mellan by och stiltje (`windLean`, aldrig mot vinden). Fladdret per tuva är kvar bara i Ultra. Test: `tests/test_grass_clumps.js`.
- Av/på: knappen *Ultra (dator)* under Automatisk grafik (dold på telefon), `?ultra=0` / `?ultra=1`, sparat som `golf_ultra = '0'` när den är av. Prestandamätaren visar "Ultra".
- Fler saker läggs till som en rad i `ULTRA` och i `applyUltra()`.
- Mätt i testwebbläsaren på referenshål 2: 3–15 % fler trianglar och upp till 22 fler ritanrop. Inte mätt på riktig hårdvara.
- Test: avsnitt 5 i `tests/test_auto_quality.js`.
- Tredje omgången (2026-12-12): målat djup och tak på bildfrekvensen.
  - Målat djup (`arcade-painted-depth.js`, laddas direkt efter three.js): fog-chunken byts en gång vid start. Positiv `fogFar` ger vanlig linjär dimma exakt som förut; negativ ger samma dimma med målat djup före: från 60 m tappar färgen styrka, går mot en kall variant av luftens färg och skuggorna lyfts (upp till 75 % vid 0,7 × fogFar). `PaintedDepth.begin/end(scene)` vänder tecknet bara runt huvudbilden, så minikartan, vattenspegeln och koden som läser `scene.fog` aldrig ser det. Av på månen, utan målad luft och i tjock dimma. Ultra slår på (`applyUltra`, `_depthUltraPending`); `?depth=1/0` tvingar.
  - Tak på bildfrekvensen (`arcade-fps-cap.js`): ritar var k:e skärmuppdatering, k = floor(skärmfrekvens / tak + 0,1), minst 1, så bilderna kommer jämnt (144 Hz → var 2:a = 72/s, 120 → 60, 240 → 60; 60–90 Hz som förut). Skärmfrekvensen mäts ur de korta (överhoppade) intervallen. Val `golf_fps` '60' (standard), '30', '0' (skärmens); `?fps=` för besöket. Knappar `fps-cap-30/60/0` i grafikpanelen. AutoQuality väger intervallen mellan ritade bilder (`_renderAt`) när k > 1, så en långsam bild inte döljs av de billiga överhoppade.
  - Tester: `tests/test_fps_depth.js`.

## Omgivningen i målad stil (2026-12)
- Marken utanför den 600 m stora plattan (`window.surroundMat` i arcade.html) belyses nu som plattan: `TOON_GROUND` + `TOON_PARS_GLSL` och `TOON_LIGHT_GLSL` i stället för vanlig Lambert. Förut blev den ljusare och gulare än plattans ruff, med en synlig kant.
- Gräsidor (`roughColor`, `fescueColor`) får plattans målade mark ovanpå: färgdrift, stora fält, torra och frodiga fläckar, penseldrag nära kameran, swardens -0,03 och mättnad ×1,15. Uniformen `grassSides` (E, S, W, N: 1 ruff, 0,6 djup ruff) sätts i `applySurroundColors`. Hav och andra sidor är som förut.
- En gräsida tar det gräs plattans kant är målad med: `window.surroundEdgeGrass()` läser markkartans yttersta två pixlar per sida och svarar `roughColor`, `fescueColor` eller `null` (mest annan yta: inställningen gäller). Banorna kantar plattan med djup ruff, så omgivningen blir oftast djup ruff även när inställningen säger ruff.
- `updateSurroundColors` läser valen och sparar, och anropar sedan `applySurroundColors` (färgerna, sparar inget). En koll en gång i sekunden kör `applySurroundColors` igen när markkartan har ändrats (`mapTex.version`) och kantens gräs har bytt.
- Test: `tests/test_surround_toon.js`.

## Prestandamätaren och effektväxlarna (2026-12)
- Grafikpanelen (Meny → Grafik) har sektionen **Miljö och effekter** (`#fx-section`) med en av/på-knapp var för moln och molnskuggor (`Clouds.setEnabled`, `golf_clouds`), kontaktskuggor, örnar, fjärilar, stänk när bollen landar, morgondis och prestandamätaren. `window.FX_SWITCHES` (namn → get/set), `window.setFx(namn, på)`, `window.syncFx()` (knapparnas läge när panelen öppnas). Varje modul sparar sitt eget val i `localStorage`; adressväxlarna (`?contact=0` med flera) fungerar som förut.
- `arcade-perf-hud.js` (`window.PerfHud`, finns alltid, dold tills den slås på): på från panelen eller med `?perf=1` / `?fps=1` (sparas som `golf_fps`). Visar bildtid, bilder per sekund, värsta bilden och andelen bilder över 33 ms; huvudbildens ritanrop och trianglar (`mainPass`) och minikartans (`extraPass('map')`); buffertstorlek och skriptminne (där webbläsaren anger det); den automatiska grafiknivån och vad som körs (moln, örnar, fjärilar, stänk, kontaktskuggor, dis, konturer); gräset. Läser bara.
- Mobilsidan `arcade_mobile.html` har ingen grafikpanel; där gäller adressväxlarna.
- Tester: `tests/test_perf_hud.js` och en kontroll i smoke-testet.

## Fjärilar och dimma (2026-12)
- `arcade-butterflies.js` (`window.Butterflies`): upp till 24 målade fjärilar (vit, citronfjäril, orange, blå) över de målade blommorna (`window.flowerMask`) nära kamerans mål. De flyger från blomma till blomma med en vinglig bana, sätter sig några sekunder med långsamt öppnande vingar och flyger efter en stund upp och bleknar bort. En bana utan målade blommor har inga. Ren dekor: ett ritanrop för alla (två vingar per instans, vingslaget i vertexskuggningen), ingen skugga. Inga på månen, i vinter-, snö- och kalla ökenvärldar, före 7 och efter 20, i regn, duggregn, storm eller tät dimma; hälften på AutoQuality 4, inga på 5; inga med reducerad rörelse. `?butterflies=0` stänger av (`golf_butterflies`).
- Dimma (`arcade-scene-engine.js`, `window.mistLevel`, steg 2c i `setTimeOfDay`): ett blekt morgondis som kommer före soluppgången, ligger kvar tidigt på morgonen och lättar till ungefär halv tio (dimman dras in till 8–260 m och tar en blek färg; kupolens horisont följer med). Vädret Tät dimma (FOG) blev förut nästan osynligt i den målade stilen, eftersom dimman hölls bortom bakgrundens berg; nu dras den in till 0–90 m. Inget på månen och inget morgondis i den heta öknen. `?mist=0` stänger av morgondiset (`golf_mist`); vädrets dimma är spelarens eget val och ligger kvar.
- Tester: `tests/test_butterflies_mist.js` och en kontroll i smoke-testet.

## Minikartan (2026-12)
- **Siktet:** siktet är flaggan tills spelaren siktar (`window.aimTarget || flaggan`), så linjen, avstånden och texterna syns direkt från tee (förut var kartan tom på linjer tills man siktat). Siktar man på flaggan (inom 1,5 m) visas en linje och ett avstånd, så etiketterna inte hamnar på varandra.
- **Markeringar:** bollen (vit), siktet (gult), flaggan (röd vimpel) och linjerna boll → sikte (streckad) → flagga, ritade i `#minimap-svg`. Avstånden i små mörka etiketter (`.mm-dist` i `arcade.css`) bredvid linjerna; bredden uppskattas från texten (att mäta den skulle lägga ut sidan varje bild).
- **Ord:** `window.mmText(nyckel, {värden})`, `window.mmNum` (decimalkomma på svenska), `window.surfaceLabel(typ)` och `window.surfaceColour(typ)`; nycklarna `mm_*` och `surf_*` i `i18n.js` (engelska och svenska). Vinden i m/s med meter, mph med yards.
- **Ram och rubrik:** rundade hörn (12 px) och mörkt glas. Kopian av kartbilden har egna rundade hörn (en egen shader i minimap-passet), och rutan rensas inte längre till mörkblått, så spelet syns i hörnen. Rubriken: "Hål 1 · Par 4 · 375 m" (spelarens tee till flaggan). Siktets underlag i en liten etikett under rubriken. Telefonens lilla ruta visar avståndet till flaggan (`#mm-mini-dist`).
- **Kartläge (MAP MODE):** medan kartan ritas sätts `terrainShaderUniforms.uMapMode` = 1, bläck-uniformen på (bunker- och vattenkonturer) och molnskuggorna av; allt återställs direkt efter. I markens skuggning: inga molnskuggor, ingen målad ruff, de målade fälten bara svagt, lite klarare färger, och en mörk kontur runt den kortklippta ytan (fairway, forgreen, green mot ruffen; tonas bort inzoomat under cirka 0,3 m per pixel, där den målade kartans penseldrag annars blir prickar) och runt greenen. Konturerna läses från fem punkter 1,2 m isär, var och en efter närmaste markfärg (`mapShort`, `mapGreen`).
- Tester: `tests/test_minimap.js` (och `tests/test_render_budget.js` för kopian).

## Effekter när bollen landar (2026-12)
- `arcade-landing-fx.js` (`window.LandingFx`): där bollen slår ner svarar marken i den målade stilen. Bunker: sandstänk och ett sandmoln. Waste: grus och damm. Fairway/tee/forgreen: gräsflisor och en liten puff. Green: några små flisor. Ruff (alla sorter): fler och högre flisor med lite strå. Vatten: en pelare av droppar och två ringar som breder ut sig. Snö på marken: puder. Månen: grått damm som flyger i långsamma bågar (en sjättedel av tyngden, ingen luft).
- Ren dekor: `arcade.html` lämnar flygbanan till `LandingFx.scan(path, från, till, uppspelningshastighet)` i flyguppspelningen; modulen läser bara banan och ändrar aldrig boll, fysik eller servern. Ett slag blir detsamma med eller utan.
- Nedslagen hittas i banan (`findImpacts`): där fallhastigheten plötsligt minskar nära marken (första landningen, varje studs, stoppet i vatten). Mjuka nedslag (under 1,5 m/s nedåt) och träff i ett träd (mer än 35 cm över marken) ger inget. Styrkan följer fallhastigheten, och sprayen följer bollens riktning. Färgerna tas från världens markfärger (`CURRENT_BIOME_CONFIG`).
- Utseende: platta runda prickar med mörkare kant (bläcket), dammoln som platta skivor som sväller och bleknar. Ett ritanrop för alla prickar (pool på 640) och upp till fyra för ringarna; inget byggs under spel. Följer flygningens slowmotion.
- Halva mängden på automatisk grafiknivå 4, inget på nivå 5. Av med `?landfx=0` eller `golf_landfx = '0'` (`?landfx=1` slår på igen). `LandingFx.test(kind, x, y, z, vz)` skjuter upp en effekt för hand (konsolen, testerna).
- Tester: `tests/test_landing_fx.js`, och en kontroll i `tests/smoke/arcade-smoke.js`.

## Molnskuggor och målad ruff (2026-12)
- **Molnskuggor:** mjuka skuggfläckar (60–200 m) driver över banan med vinden (3 m/s + 0,9 per mph, som de målade molnen). En GLSL-funktion, `CLOUD_SHADOW_GLSL` / `cloudShade(xz)` i `terrain-shells.js`, delas av markens skuggning, grästuvorna och omgivningen (`surroundMat`), så en skugga ligger lika över mark och tuvor och fortsätter förbi plattans kant. En enda uniform, `window.cloudShadowUniform` (= `terrainShaderUniforms.uCloudSh`: xy drift, z styrka, w täckning). `window.syncCloudShadows()` körs varje bildruta: styrkan är 0 när molnen är av (`?clouds=0`, `Clouds.count() === 0`), på månen (0 moln) och när solen står lågt; täckningen följer världens molnmängd (`Clouds.PER_WORLD`). Två platta steg med cirka 15 m mjuk kant, sval blå ton. Vatten, träd och stenar skuggas inte. Inga extra trianglar.
- **Målad ruff:** i markens skuggning (`// PAINTED ROUGH`), bara rough och deep rough (semi till hälften, aldrig links-fescue, aldrig månen): torra, varma och ljusare fläckar och frodiga, svalare och mörkare (25–60 m, två platta steg), plus långa penseldrag (cirka 3 × 0,8 m) vars riktning vrider sig långsamt över banan, borttonade på avstånd så att de inte flimrar. Bollens läge påverkas inte (kartan ändras inte).
- Tester: `tests/test_cloud_shadows.js`.

## Planerarens "gula läge" (2026-10)
`HoleGenerator.scoreSite/evaluateSite` har `env.allowShaping` (satt av kartplaneraren `blueprint.js`; slumpa hål är fortsatt strikt). En plats som den strikta kontrollen (`SLOPE`) avvisar men som ryms inom `HoleGenerator.SHAPE` blir **gul**: `ev.ok === true`, `ev.shaped` (['green','tee','fairway']) och `ev.work` (green/tee: största höjdändring i m = `cutDepth`, fairway: lutningstak i %). Gränser: green ≤ 3 m, tee ≤ 2,5 m, fairway ≤ 30 % lutning (soft 18 %). Därutöver förblir platsen röd.

**Hålformer och banflöde (blueprint / slumpa hål):**
- **Tee-layout:** `HoleGenerator.teeSlots(plan)` ger var bakre / mellersta / främre box står (`{ f, l }` i m från bakre tee). Par 4–6 sprider boxarna ~13 % av längden (56–80 m); par 3 kliver boxarna i sidled så att främre tee spelar minst 85 m och 70 % av hålet. Boxarna är alltid minst `TEE_PITCH` = 28 m isär (byggarens terrängräckvidd). `buildStandardTeeLayout(x, z, slots)` tar planen som tredje argument; utan den står boxarna 28 m isär som förut.
- **Doglegs och bunkrar:** kurvan ligger där driven landar (`DRIVE` 210–255 m från bakre tee), på par 5/6 ibland vid lay-up (`LAYUP` 95–135 m före greenen) eller i två kurvor (par 5 35 %, par 6 60 %). `plan.path.bends` listar kurvorna. Första fairwaybunkern vaktar landningszonen (insidan av kurvan på en dogleg), den andra lay-up-zonen (par 5/6) eller andra sidan av landningszonen (par 4). Varje par 4–6 har minst en fairwaybunker.
- **Spel över vatten:** bara det som byggs (tees, fairway, green, bunkrar) måste vara torrt. Spellinjen får korsa vatten om carryn från främre tee till bortre stranden är högst `MAX_CARRY` = 110 m (annars `reasons: ['carry']`). Ett godkänt resultat har då `ev.carry = { front, back, segs }`; kartan ritar sträckan ljusblå och skriver carryn i detaljraden.
- **Grannhål:** alla delar av ett hål håller `CLEARANCE` = 55 m till andra hål, utom förra hålets green (med bunkrarna, flaggan och siktpunkten vid den) mot nästa håls tee-boxar: där räcker `TEE_NEAR` = 30 m. Grannar räknas efter hålnummer (`HoleGenerator.neighbourOthers(others, idx)` för byggda hål, `obstaclesSplit(wp, 'green'|'tee')` för skisser; fairwayns och mittlinjens ände vid greenen / tee klipps bort). Bygget kontrollerar platsen igen med 5 m marginal (`BUILD_SLACK`), eftersom ett byggt hål är lite större än sin plan.
- **Hålets form i kartan:** knapparna ↰ Vänster / ⬆ Rak / ↱ Höger och Kort / Mellan / Lång styr det valda hålet (`sketch.shape = { dogleg, len }`, null = slump; tryck igen för slump). `HoleGenerator.planFor(par, seed, shape)` drar slumptalen likadant oavsett val, så resten av formen följer fröet. Höger/vänster är sett från tee: +l är till höger om spellinjen (x framåt, y upp, z höger). Längden väljer en tredjedel av parets intervall. Par 3 svänger aldrig (riktningsknapparna döljs). På smala skärmar (kartan < 440 px) visar riktningsknapparna bara pilar. Bygget får formen med jobbet (`generate({ shape })`).
- **Bygga 6, 9 eller 18 hål (2026-11):** en platta har alltid 3 hål. Längre banor är samlingar av plattor, och det här är nytt:
  - **Byggsidan:** varje samlingskort visar ett scorekort för hela banan med par och meter per hål, Ut/In för 18 hål och total. Det varnar när plattorna har olika miljöer. Data kommer från `GET /api/collections/:id/card`, som räknas ut av `collections-core.js` `courseCard` (längd från bakersta tee till flaggan).
  - **🛠️ Bygg ny:** knappen på nästa tomma plats öppnar `new_course.html?collection=<id>&slot=<n>` i samma miljö som den första plattan. Sidan skickar vidare till buildern med `&collection=…&slot=…`.
  - **I buildern** (`collection-build.js`, `window.CollectionBuild`; bara vid `autorun=new_build`/`edit_build`):
    - Hålen numreras efter plats (`_holeNumberOffset`, plattan på plats 4 har hål 10–12).
    - Blueprints scorekort visar de andra plattorna som en grå kolumn per sida och hela banan i kolumnen "Bana".
    - Parförslaget siktar på en vanlig fördelning för hela banan (`parTargets`: ungefär 4 par 3, 10 par 4 och 4 par 5 på 18 hål), med de andra plattornas par medräknade.
    - Platsen sparas som `theme_data.collectionSlot` och kommer tillbaka när plattan öppnas igen. Den stäms av mot samlingen som den är: en platta som redan finns behåller sin plats, en ny hamnar direkt efter de befintliga eftersom listan inte har luckor, och i en full samling tas kopplingen bort.
  - **Mellan plattorna** (`#cb-bar`, `navTargets`): en rad under toppfältet visar till exempel "🧩 Sjöbanan · platta 4 av 6 (hål 10–12)". På telefon (under 700 px) ligger raden under knappen Placera hålen och visar "4/6 · hål 10–12".
    - **← Platta 3** och **Platta 5 →** öppnar grannplattan i buildern med samlingen och platsen i adressen.
    - På den sista byggda plattan blir knappen **🛠️ Bygg platta 5 →** och går via `new_course.html` i den första plattans miljö.
    - En ny platta som inte är publicerad har → avstängt ("Publicera först"), annars skulle nästa platta ta samma plats.
    - Byte med ändringar som inte finns på servern frågar först, eftersom buildern har en enda arbetskopia på enheten. Flaggan är `window._serverDirty`:
      - Den sätts av varje ändring (`debounceSaveCourse`, `saveUndoState`, ångra och gör om). Dessutom sätter varje uppräkning av `_editRev` den, eftersom `_editRev` är en egenskap med setter i `arcade.html`. Därmed räknas också ändringar som sparas lokalt direkt, som horisontens rullistor, bakgrundskartan, träden runt banan och par.
      - Den nollställs när banan sparas på servern (Publicera eller Spara utkast, men inte av en spelkopia) och när en bana öppnas från servern (`_loadedServerCopy`).
      - Den automatiska lokala sparningen nollställer `hasUnsavedChanges` men inte den här flaggan.
    - Raden döljs i spel- och testläge.
  - **En ny platta ärver omgivningen** (`inheritFrom`, `inheritFromPlate`). Från plats 2 hämtar Bygg ny och → Bygg platta föregående platta (`GET /api/courses/:code`) när buildern har laddat klart (`window._levelLoadedAt`). Vad som tas över:
    - Biomet (årstiden), men bara om den valda världen är densamma. En ökenplatta som valts med flit efter en gräsplatta förblir öken.
    - Horisontens markfärger och 2D-trädbältet (`surroundConfig`, `surroundVeg` på hålen), men inte om en stämning valdes på sidan Skapa ny bana.
    - Vädret.

    Ett kort ("🧩 Omgivningen från platta 3 följer med: …") erbjuder **Ta med bakgrundsfigurerna (n)**, alltså föregående plattas objekt utanför plattan, och **Börja från startvalen**, som återställer biom, horisont, träd och väder. Byggsidans Bygg ny och → skickar med föregående plattas värld. Att plattan öppnades som ny läses in när skriptet startar (`OPENED_NEW`), eftersom den första lokala sparningen byter adressen till `edit_build`. Plattorna pusslas inte ihop: varje platta är en egen värld som laddas för sig.
  - **Publicering** lägger in plattan på sin plats (`afterPublish`, och servern kontrollerar listan igen). Det sker en gång, även om plattan publiceras på nytt. En annans samling ändras inte.
  - **Tester:** `tests/test_collection_card.js`, `collections-e2e` (kortet, platsen, publiceringen och en främmande samling) och smoke:builder (hålnummer, gråa kolumner, Bana, parbalans).
- **Ångra efter ett genererat hål (2026-11):** `HoleGenerator.generate` sparar sitt ångra-steg med `window.saveUndoStateWithPatch` (arcade.html: `captureEditorState(..., { patch: true })`). Steget innehåller då den målade marken under hålets fotavtryck oavsett vilket verktyg som är aktivt. Förut sparades marken bara när Smart Builder var valt, så ett hål byggt från Blueprint försvann vid Ångra medan fairway och green låg kvar målade. Ctrl+Z hanteras av en enda tangentlyssnare. Byggläget hade en egen lyssnare till som också ångrade, så ett tryck tog två steg tillbaka.
- **Blueprint är banans karta (2026-11):**
  - **Öppna:** kartan öppnas från vilket hål som helst, via 🗺️ i toppfältet (`#topbar-btn-map`) eller fliken Hål, som nu alltid går att öppna. Tomma hål planeras: från det aktuella hålet om det är tomt, annars alla tomma hål. Är alla hål byggda visas en översikt utan planeringsknappar.
  - **Byggda hål:** ett tryck på ett byggt hål markerar det i blått och visar ett kort med "Hål 2 · Par 3 · 151 m" och knappen ✏️ Ändra i buildern (`CourseMap.builtHoleAt`, `CourseMap.holeSummary`). Knappen stänger kartan, gör hålet aktuellt och flyger kameran dit (`HoleGenerator.focusCamera`).
  - **Planen sparas:** när kartan stängs med ✕/Esc, ett byte till Omgivning, Ändra i buildern eller ⛰️ Forma marken här sparas planen (`window._bpKeep`). Ett meddelande visas och kartknappen får en gul prick. Hålmenyns knapp blir "Fortsätt planen (n hål)".
  - **Återställning:** nästa öppning återställer planen (`restorePlan`). Ett planerat hål som har byggts i buildern under tiden försvinner ur planen, och kartan skriver det på detaljraden. Bara Bygg och ↺ Börja om tar bort planen.
  - **Forma marken här:** stänger kartan på det planerade hålet och flyger dit. Medan planen är sparad visar 3D-vyn de planerade hålen som himmelsblå konturer på marken (green, fairway, tee-lådor, spellinje; `planMarkers`, marken avläses igen var 1,5 s). Konturerna visas inte i spel- och testläge, inte på en range och inte medan kartan är öppen.
- **Kartorna följer banans biom och den målade marken (2026-11):** `course-map.js` tar färgerna från `CURRENT_BIOME_CONFIG`, alltså samma palett som 3D-vyn. `TURF` läses via getters: fairway, green, fringe, sand och fairwaykant är palettfärger, något justerade för den lilla kartan. Sommarpaletten ger ungefär de gamla handvalda färgerna. Terrängbilden färgar varje ruta efter den målade ytan (`localGetTerrainAt().type`). Rough, semi och deep rough visas som rough, waste som waste (en ökenplatta målas waste från kant till kant, `arcade-load.js`) och OB som rough med röd ton. Konturlinjerna är en mörk nyans av marken. **Generatorn undviker målad OB** (`siteEnv().isOB`, skälet `'ob'`, "Målad OB-mark i vägen"): inget byggs på den, och spellinjen går inte över den. Vatten kan däremot vara en carry. Waste spärras inte, eftersom det är ökenplattans vanliga mark. Vatten och OB delar ett minne per kvadratmeter. **En regel för vilka figurer som hör till en miljö:** `window.assetFitsBiome(biomes, ACTIVE_BIOME)` (`arcade-biomes.js`) används av byggarens bibliotek, 2D-träden (`arcade-surround-veg.js`, där `DESERT_SUNSET` nu också får ökenväxter) och hyllan i Omgivning. GLOBAL-taggade figurer passar överallt, och `ALL` visar allt. Hyllan visar bara figurer för banans miljö. Övriga ligger bakom ett chip i slutet ("+n andra miljöer" / "Bara öknen"). En tom hylla säger varför: inga figurer för miljön (med chipet), eller inga figurer alls (Target Height 20 m, förut stod det fel: 80 m).
- **Zoom och panorering i kartorna** (`CourseMap.makeZoom`, `CourseMap.zoomButtons`): båda kartorna har en vy med `zoom` (1–5 i Blueprint, 1–8 i bakgrundskartan) och mittpunkt `ox/oz`, som hålls inom kartan. Nyp och dra med två fingrar (pekskärm), mushjulet, och knapparna +, − och ⤢ (visa hela kartan) i kartans övre vänstra hörn. Ett finger eller en musknapp gör som förut (flyttar hål och figurer); börjar ett nyp efter att första fingret flyttat ett hål återställs hålet. All ritning och alla träffytor går via vyn (`cx/cz`, `pxPerM`), och skalstocken väljer en rund längd som blir 60–150 px.
- **Kartflikar Hål | Omgivning:** Blueprint och bakgrundskartan har samma flikrad överst (`CourseMap.mapTabs`, `CourseMap.openTab`). Hål öppnar kartplaneraren på första tomma hålet (avstängd när alla hål är byggda); Omgivning öppnar bakgrundskartan. Byter man från Hål med en plan som inte är byggd sparas den (`window._bpKeep`) och kommer tillbaka när man byter tillbaka, om hålen fortfarande är tomma; ✕ och Bygg kastar den. Efter ett bygge där alla hål lyckades visas ett kort "✓ n hål byggda · Fortsätt: Omgivning →" (`#bp-next`, försvinner efter 15 s). Bakgrundskartan pausar också 3D-scenen (`window._pause3D`) medan den är öppen.
- **Gemensam kartmodul (`course-map.js`, `window.CourseMap`):** det som Blueprint och bakgrundskartan (`backdrop.js`) båda ritar: terrängbilden (`renderTerrain`), bankartans färger (`TURF`, `TEE_COLORS`), klippmönster (`paintMow`), sand, flagga, tee-markör, byggda hål från hålens data (`drawBuiltHoles`: varje hål i sitt eget klippmönster och sin spelriktning, numrerat med `window.holeNumber`; `small` för en karta långt ut) och skalstock med nordpil (`drawFurniture`). Ritningen går via en projektion `P = { x(worldX), z(worldZ), m: px per meter }`, så varje karta behåller sin skala. Laddas före `blueprint.js` och `backdrop.js` i `arcade.html`. Bakgrundskartan visar nu banans terräng och de byggda hålen i plattan (förut vita ytor och texten "Banan" i mitten).
- **Kartans utseende (bankarta):** terrängen ritas en gång (`renderTerrain`, 900 px) med skuggning, höjdkurvor (marching squares, var femte kraftigare, avstånd efter höjdskillnaden) och vatten med ljus strandlinje. Hålen ritas som på en bankarta (`drawSketch`): ruffkant, fairway och green med klippmönster längs spellinjen (`paintMow`), förgreenring, sand med kant, tee-boxar i tee-färgerna, flagga. Status syns som kontur (gul/röd) och röd ton när hålet inte får plats. Vridhandtaget är flaggan, tee-markören bär hålnumret. Byggda hål ritas i samma färger från hålens data. Skalstock och nordpil i hörnen.
- **Scorekortet** ersätter hålknapparna och summeringsraden: en kolumn per planerat hål (tryck för att välja) med par, meter och promenad till tee, och totaler. ⛔/⚠️ i rubriken, lång promenad i rött. `S.dom.card`.
- **Banstil (klippning):** Slät / Ränder / Rutor / Romber gäller alla fairways och greener som kartan bygger (`S.mow`, minns i `window._bpMow`, standard Ränder). Bygget skickar `generate({ mow })`, som sätter `window._smartMowPattern` medan fairway och green byggs och sedan återställer det. Enskilda hål ändras i Studiorna.
- **Byggfel per hål:** `HoleGenerator.lastFailure()` säger varför senaste `generate()` gav null (`code`: `site` med `reasons`, `error` med `message`, `not_empty`, `no_spot`, `steep` …) och loggas med `console.warn`. Kartans bygge listar varje hål som inte kunde byggas med orsak i meddelandet och sparar resultatet i `window._bpLastBuild`.
- **Banflöde i kartan:** ett nytt hål söker först tee-plats i ringar 35–220 m från förra hålets green (skiss eller byggt hål, efter hålnummer); ett första hål på en tom bana startar vid en kartkant, som från ett klubbhus. Från första ringen med plats och ringen efter vinner kortast promenad, ingen markbearbetning och en green som slutar en bit från kartkanten. Får formen inte plats provas upp till 5 andra former av samma par innan sökningen tar hela kartan. **Look-ahead:** är nästa hål ännu inte planerat bestäms dess form redan nu (`S.pending`, används sedan av ➕ Hål), och en plats räknas bara som bra om den formen får plats med tee nära den här greenen (ringar 35–110 m); annars får platsen ett stort straff. Är nästa hål byggt räknas promenaden till dess tee in. Platsen där nästa håls form fick plats sparas (`S.pending[..].spot`) och provas först när nästa hål läggs till (`sketch.hint`), eftersom ringsökningen provar andra punkter. Lämnar ingen plats rum åt nästa hål dras upp till tre nya former för nästa hål (bara under sökningens första ~4 s). Medan kartan är öppen pausas 3D-scenen (`window._pause3D`, läses i `animate()`). Promenaden green → tee visas med längd och blir röd över 150 m. Raden under hålknapparna visar total par, total längd och längsta promenad.
Vid bygge (`generate` med `placement`) formas marken: fairwayn skapas med `maxSlopePct` = `SHAPE.fairway.cap` (10 %), greenens `blendDistance` blir max(8, 4 × cut) (högst 15 m), tee-boxarnas `blendRadius` på samma sätt. Kartan visar gult (⚠️ i hålchippen, gul status med vad som sker), Bygg-knappen är aktiv.

## Sparade och publicerade banor (2026-10)
Tre sorters sparad bana, alla med samma post på servern (`courses`) när de väl finns där:
- **Snabbutkast** (på enheten): `saveLevel` skriver hela banan till IndexedDB (`ArcadeStorage.saveFullDraft('quick_draft')`) och en liten metapost till `localStorage.arcade_custom_level`. Posten kommer ihåg vilken serverbana den hör till (`edit_code`, `edit_is_published`), banans namn och författare, så Publicera uppdaterar den banan i stället för att göra en kopia. **Start-sparningar hålls tillbaka:** `saveLevel` gör ingenting medan `window._courseLoading` är satt (sätts av `arcade-save.js`, släpps av `loadLevel` när den är klar; `loadLevel` startas av `arcade.html` när enhets-id:t är klart, senast efter 8 s, och ingen timer släpper flaggan). Annars skrev start-koden (`updateSurroundColors`, `removePanorama`) över utkastet med en tom bana innan `loadLevel` hunnit läsa det.
- **Utkast på servern**: `publishCourse({isDraft:true})` (`smartSaveDraft`). Sparar du igen uppdateras samma post. Listan "Mina utkast" hämtas från `GET /api/my/courses` och lagras även i `localStorage.golf_os_my_drafts` (som hubben och banlistan läser).
- **Publicerad bana**: `publishCourse({isDraft:false})` uppdaterar posten banan redan har (utkast blir publicerat, redan publicerad får ny `version`, servern bumpar bara när den var publicerad). `holes` har bara det som spelas; byggarens egna definitioner (green, fairway, bunkrar, tee-boxar) ligger i `builder_holes` och skickas bara till ägaren (`can_edit`). "Spara utkast" döljs för en publicerad bana (`smartSaveDraft` stoppar den också) så att den aldrig tas offline; "Spara och spela" arbetar mot en separat spelkopia (`theme_data._playCopy`) som inte syns i listorna.
Adressen i byggaren förblir `?autorun=edit_build&edit=KOD` efter sparning. Test: `npm run e2e` (`tests/e2e/courses-e2e.js`).

## Röstkommandon i buildern (2026-10)
`voice-commands.js` (laddas efter `smart-builder.js`). Mikrofonknappen (nere till höger, syns bara i byggläget) startar webbläsarens taligenkänning (`SpeechRecognition`, sv-SE eller en-US, chippet SV/EN byter och minns valet i `golf_voice_lang`). Texten blir ett kommando med `parse()` (ren funktion, testad i `tests/test_voice_commands.js`; båda språken förstås oavsett igenkänningsspråk) och kör det som knappen gör: `selectHoleComponent` (green, fairway, bunker, tee), `setTool` (markera, forma, måla, vatten, objekt, miljö, hålverktyg), `performUndo`/`performRedo`, `changeHole` (nästa/föregående hål), `saveQuickDraft` (spara) och `saveAndPlay` (bara hela frasen "spara och spela" / "save and play"). Lyssnandet startar om när webbläsaren avslutar en session, stängs av efter 90 s utan kommando, vid blockerad mikrofon och när man lämnar byggläget. Nya kommandon läggs i `RULES` (mest specifika först). Webbläsare utan `SpeechRecognition` (Firefox) får ingen knapp.
- **På rangen** (inspelsläget uppe, `RangePractice.voiceReady`): mikrofonknappen sitter i inspelsbaren (🎙️, `VoiceCommands.toggle`) i stället för nere till höger, och texten tolkas med `parseRange()`: ett avstånd som hela frasen ("75 meter", "120 yards", "avstånd 90", "sjuttiofem", "etthundrafemtio", "a hundred and fifty"; utan enhet i spelarens enhet; 10–400), "green två", "matta" / "som marken", "starta test", "avbryt", "kör igen", "stäng", "inspel". Ett tal mitt i en mening räknas inte. `RangePractice.voice(cmd)` kör kommandot och svarar med vad som hände; under ett test är avstånd, green och läge låsta. Svaret visas i chippet nere i mitten (en toast skulle täcka baren).

## Gräset: målade tuvor (2026-12, allt tecknat)
Det lagrade 3D-gräset (skalen ovanpå terrängen, kantlager, kantstrån, gräsmönstret `grass-tile*.jpg`, borttaget ur repot men kvar i git-historiken) är borttaget. Spelet satsar helt på den tecknade stilen. Gräset är nu de målade tuvorna och blommorna i `terrain-shells.js`. `TerrainShellManager` heter likadant så att anroparna fungerar, men `shells` är alltid tom, `quality` alltid `'OFF'`, och `setQuality`/`window.setGrassQuality` gör ingenting (gamla sparade val, `golf_grass_quality`, ignoreras). Gräsmenyn (Miljö → "Gräs & Partiklar", förut "3D-Gräs & Partiklar") har bara tuvorna, blommorna, partiklarna och grafikinställningarna. Tuvornas nivå Auto (förut "Som 3D") är HIGH på dator och MED på telefon. Sparade nycklar för de borttagna lägena (`golf_grass_edge`, `golf_grass_blades`, `golf_grass_tex*`) läses inte längre.

Klasskartan (1024 × 1024, `setClassMap`) byggs av `rebuildRoughMask` direkt ur den målade marken: mitten av varje cell (var fjärde pixel i 4096-bilden) klassas efter närmaste biomfärg, 1 rough, 2 deep rough, 3 semi-rough, 4 waste, 5 fescue (linksfescue), 0 allt annat (fairway, green, foregreen, sand, vatten). Den byggs bara medan tuvorna eller blommorna är på, annars när någon av dem slås på (`_ensureClassMap`). Fram till 2026-12 målades också en ruffmask i 4096 × 4096 (`roughMaskCanvas`/`roughMaskTex`, ca 64 MB, under penseln och polygonmålningen) och en kantkarta (`setEdgeMapFromMask`) för det lagrade gräset. Inget läste dem längre; de är borttagna. Samma tuvor placeras (34 146 i ett test före och efter), och kartan byggs på 15 ms i stället för 159. Höjderna (m) är semi-rough 0,14, rough 0,32 och deep rough 0,62.

**Lien syns i gräset:** tätheten per klass är `CARD_CLASS_DENSITY`: rough 0,8, deep rough 1,35 och semi-rough 0,3 av nivåns täthet. Fairway och green har inga tuvor. Klasserna visar olika tuvor (`CARD_CLASS_CELLS`): semi-rough bara den låga tuvan, deep rough den höga med strå. Tuvorna döljer delvis en boll som ligger i rough.

**Tuvbilden** renderas i Blender av `tools/grass/build_tuft_atlas.py` (`python tools/grass/build_tuft_atlas.py grass`, ca 20 s på CPU) till `grass/tuft-atlas.webp`: 1024×256, fyra tuvor, förlustfri webp. Bilden är data, inte färg:
- R är tonsteget,
- G är strå/fröax (accent),
- B är tuschkontur,
- A är täckning.

Varje strå är en platt form i hårda band: mörk rot, sedan en skuggad och en ljus halva längs strået och ljus spets. Bakom strået ligger en lite större tuschkopia, så att konturen syns även där strån korsar varandra. Bilden renderas oupplyst med emission i Cycles, eftersom Workbench och Eevee kräver GPU. Utanför stråna är pixlarna "tusch", så att filtreringen vid kanten mörknar mot konturen.

Cellerna i atlasen:
- 0: rough-tuva
- 1: hög deep-rough-tuva med strå
- 2: låg klump
- 3: tuva med fröax

Shadern färgar med biomens gräston (rough, deep eller semi), så tuvorna passar alla årstider. Tonsteget ger 0,72–1,32 × tonen. Strå drar mot torrt halmgult. Tuschet blir tonens mörka skugga, inte svart, och tonas bort mellan 35 och 80 % av räckvidden. Färgen glider långsamt mellan varmare och kallare grönt över banan, med samma funktion som den målade marken, så tuvor och mark matchar. Tills bilden har laddats (eller om den inte kan laddas) används `makeCardAtlas`, som koden ritar själv. Den har bara R och A.

**Ruffen som matta** (`roughStyle`, standard `'sward'`; `?rough=tufts` ger det gamla och minns i `golf_rough_style`, `setRoughStyle(st)` i `terrain-shells.js`): en riktig banas ruff är en jämn matta av längre gräs, inte tuvor på en slät mark. Därför inga tuvor på semi-rough (första klippningen). I ruffen bara den låga breda tuvan (cell 2 i tuvbilden, `build_tuft_atlas.py`: nio breda, enkla strån, 30–56 % av cellens höjd), på två sätt: en tät rad längs ruffens kant mot allt som inte är rough eller deep rough (fairway, semi-rough, green, sand), inom `LIP_REACH` = 2 celler (ca 1,2 m), `LIP_DENSITY` 4,5 × nivåns täthet; och grupper inne i ruffen där ett mjukt brus (`clusterNoise`, ca 5 och 2,3 m) går över `CLUSTER_THR` 0,53 (ca 36 % av ytan, mjuk kant), `CLUSTER_DENSITY` 2,6, med lugna mellanrum. Båda är låga (`LIP_HEIGHT` / `CLUSTER_HEIGHT` 60 % av ruffens höjd, stråna ca 10 cm). Själva ruffmarken får en fin målad prickighet i markens shader (`uRoughSward`, delad uniform `window.roughSwardUniform`): mörka och ljusa prickar i två platta steg, en fin nära kameran och en grövre längre bort, båda tonar ut innan de kan flimra; deep rough får hälften. Djupruffens tuvor är kvar (naturområden är tuviga). Bara utseendet: underlaget läses ur färgen som förut.

**Tuvans fot är marken** (den målade stilen, `uToonWorld`): tuvans nedre del har markens egen färg på platsen, räknad som markens shader gör (samma varma/kalla drift, samma stora färgfält `pStep`, mattans mörkare prickar i snitt, samma extra mättnad; `vGround` i kortens vertexshader) och tänd som marken (samma ljussteg och svala skugga som `TOON_LIGHT_GLSL` med `TOON_GROUND`, samma sluttningsljus som `GROUND_RELIEF_GLSL` med markens normal vid roten, `iNorm`), och trädens skuggor: kortens shader läser solens skuggkarta (`uShadowMap` = `G.dirLight.shadow.map.texture`, `uShadowMatrix`, en avläsning vid roten 0,2 m upp, utanför kartan tänt). Uppåt kommer de målade tonstegen in, lite ljusare, och konturen och halmen bara på övre delen: man ser främst topparna, inte var tuvan börjar. Förut var foten mörkare överallt och tuvorna lyste i full sol mitt i en ekskugga. Den realistiska stilen har det gamla ljuset kvar.

**Bolltestet** (fast bild för ruffen): en boll som spelet ritar den (radie 0,0427 m, sjunken 0,6 × 0,0213 m i ruff) 0,8 m innanför ruffkanten på referenshål 2, från spelets slagkamera (5 m bakom, 2 m upp, blicken på bollen + 0,5 m) och nära. Målet: några strån över bollens nederkant, ovansidan tydlig. Med den första mattan (raden 75 % hög, med rufftuvor) dolde raden halva bollen; nu syns ovansidan och ett par strån korsar nederkanten. Smoke-testet "the rough as a sward …" kollar en bandkarta: inga på semi-rough, i ruffen bara cell 2 och lägre än 0,25 m, raden tätare än grupperna inne (kvot < 0,5), deep rough som förut, och att korten läser skuggkartan; kontrollen per klass körs med `tufts`.

**På som standard:** tuvorna är på (`golf_grass_cards_v2`; den gamla nyckeln `golf_grass_cards` var "av" för många och läses inte). `?grasscards=0` stänger av. AUTO-nivån är HIGH på dator och MED på telefon.

Placering: tuvorna är två korsade kort i 16 m-bitar runt kameran, högst två nya bitar per bild. Slumpen är deterministisk per bit. När marken, masken eller tuvornas höjd ändras släpps bitarna och byggs om, 300 ms efter den sista ändringen (`syncHeights`, `queueRegionSync`, `queueRegionBounds`). Bitarna delar mallens `position`/`uv`, och `_dropCardChunk` tar bort dem före `dispose()`. Ingen tuva står i vatten. Det testas en gång per hörn när grafikkortet kan läsa texturer i vertexshadern (`CARD_WATER_VERTEX`), annars per pixel.

Räckvidd och täthet per nivå:

| Nivå | Räckvidd | Kort per m² |
|---|---|---|
| LOW | 20 m | 1,2 |
| MED | 32 m | 2,0 |
| HIGH | 50 m | 3,5 |

Telefon och iPad får 70 % av räckvidden. Den automatiska grafiknivån sätter tak på nivån (`setCardCap`).

Egna reglage (gräsmenyn, 2D-gräsets del, syns medan 2D-gräset är på), per klass: **rough** och **deep rough** har var sin **mängd** 0-600 % av nivåns täthet (`cardTune.rough/deep.amount`, 0 = inga tuvor där; ändras när reglaget släpps: bitarna släpps och byggs om runt kameran, två per bild) och **höjd** 25-300 % av grundhöjderna (`cardTune.*.height`, uniformen `uCardH` (vec3: rough, deep, semi) i kortens vertexshader, ändras direkt utan ombygge; bitarnas bounding sphere räknar med högsta höjden). **Semi-rough** är på eller av (`cardSemi`) och tar då roughens mängd och höjd. Placeringen gör så många försök som den tätaste klassen behöver och behåller varje klass andel (`rnd < mängd / största mängden`). `setCardTuning(klass, 'amount'|'height', v)` och `setCardSemi(på)` i `terrain-shells.js`, `window.setGrassCardTuning(klass, typ, v, verkställ)` och `window.setGrassCardSemi` i arcade.html; minns i `golf_grass_cards_{rough,deep}_{amount,height}` och `golf_grass_cards_semi` (de gamla `golf_grass_cards_amount/height` blir startvärden för båda klasserna).

Mobil och iPad: iPadOS 13+ säger att den är en Mac ("Macintosh") i user agent. Alla mobilkontroller som gäller gräs och upplösning räknar därför också "Macintosh med pekskärm" (`navigator.maxTouchPoints > 1`) som mobil: `window.isTouchDevice()` i arcade.html (används av `getCapPixelRatio` och `initAutoPerformanceLOD`), `_isMobile` i `terrain-shells.js` och vid `TERRAIN_SEGS`. Förut fick en iPad datorns upplösningsfaktor 2,0 och 9999 m ritavstånd på HIGH.

Vind: tuvorna och blommorna följer spelets vind (`currentWindMph`, `currentWindDir`; medvind är (sin, -cos), som för träd och löv). `WIND_GLSL` (`windLean`) ger vindbyar som rullar över gräset i vågor på 35 och 90 m, plus en grundlutning. Tuvan böjs kvadratiskt från roten. Styrkan är `0,12 + 0,68 × min(1, mph/35)`. Wind Sway-reglaget och `prefers-reduced-motion` stänger av den.

Kostnad (mätt 2026-11, kameran i roughen, kort i synfältet / trianglar / ritanrop): LOW 1 000-1 800 / 4 000-7 400 / 6, MED 2 000-2 600 / 8 000-10 000 / 4-5, HIGH 3 600-5 400 / 14 000-21 500 / 4-6 vid mängd 100 %; ett kort är 4 trianglar och 8 hörn, 32 byte per kort, atlasen 1 MB. Huvudbilden är 210 000-1 000 000 trianglar (mest terräng; skalen fanns då). En bit tar 0,3-0,5 ms att bygga. Det dyra på en telefon är troligen pixlarna (tvåsidiga, alfaklippta kort nära kameran), inte trianglarna.

## Blommor: målas ut av banbyggaren (2026-12)
`terrain-shells.js`, `_updateFlowers` / `_buildFlowerChunk`: vallmo, blåklint, prästkrage och smörblomma, två varianter av varje. Bilderna modelleras och renderas i Blender av `tools/flowers/build_flower_atlas.py` (kör med `pip install bpy` och `python tools/flowers/build_flower_atlas.py`, ca 1 min på CPU) till `flowers/flower-atlas.webp` (2048×1024, 170 kB; `-sm` 1024×512 för telefon) och `flowers/flower-atlas.json`. Varje kolumn (256 px) har blomman från sidan överst (256×768, sedd 15° uppifrån, roten i mitten nertill) och huvudet ovanifrån nederst (256×256). Genomskinliga pixlar har grannarnas färg, så kanterna inte blir mörka med mipmaps. Siffrorna per kolumn (kortets höjd, huvudets höjd, huvudbildens storlek, huvudets förskjutning) står i `FLOWER_CELLS` och måste skrivas om från JSON-filen när atlasen renderas om.
**Målad stil (2026-12):** atlasen renderas nu i samma målade stil som grästuvorna (standard; `FLOWER_STYLE=photo` ger de gamla mjuka renderingarna). Varje vy renderas tre gånger: platt färg (emission av vertexfärgen), ljus (vita ytor under samma sol) och en id-färg per bit (kronblad, blad, stjälk; `Builder.add` ger varje bit sin egen). I numpy delas ljuset i tre platta steg (kall skugga ×0,66, färgen, varmt ljus ×1,22), och en mörk tuschkontur (`INK_PX` 4 px i renderingen, 2 i atlasen; närmaste färg ×0,28) läggs runt siluetten. Mellan bitarna går en ljusare linje (färgens egen skugga), annars blev små prästkragar grå. Huvudena är 1,5 gånger större (`PAINT_HEAD`) och stjälkarna 1,7 gånger tjockare (`PAINT_STEM`), och stjälkhåren är borta, så att blommorna syns bland tuvorna. Shadern dämpar inte längre bilden med 0,9, eftersom ljuset redan är inmålat (`flower-atlas.webp?v=2`).
En blomma är tre stående kort i 60° (sidobilden) och ett liggande kort vid huvudet (bilden ovanifrån, så blommorna syns från golfkamerans höjd): 8 trianglar, ett ritanrop per 16 m-bit. **Var de växer bestämmer banbyggaren.** Banor utan målade blommor har inga, vilket är det vanliga på riktiga banor. Blommorna målas med blompenseln (Objekt → 🌼 Blommor, `setPropsMode('FLOWERS')`).
- Sorterna är 💐 blandat, vallmo, blåklint, prästkrage och smörblomma.
- Måla eller Sudda. Högerklick suddar också.
- Penselns storlek är densamma som för de andra penslarna, och dess cirkel visas på marken.
- "Ta bort alla blommor" tar bort allt i ett steg som går att ångra.

`arcade-flowers.js` har masken `window.flowerMask`. Den är 1024×1024, samma rutnät som klasskartan (ca 0,6 m per ruta), och har värdena 0 ingen, 1 blandat och 2–5 en sort. Masken har också `window.FlowerPaint` med `paint`, `encode`, `decode`, `clear` och `count`. `applySculpting` målar skivor längs draget. Bara de 16 m-bitar som penseln rörde byggs om (`flowersChanged`).

Masken sparas som körlängder (`{ n: 1024, rle: [värde, längd, …] }`) på första hålet (`hole.flowers`), både i utkast och publicerad bana, och i ångra-tillstånden (`flowers`). `arcade-load.js` läser den. En ny bana (`executeClear`) börjar utan blommor.

Blommorna växer bara på gräs (rough, deep rough, semi-rough), aldrig på fairway, green, sand eller tee, även om penseln målar där. Masken läses upp till 0,7 m bredvid platsen, så kanten blir ojämn. Med blandat har varje fläck mest en sort (14 m-rutnät). Inte i AUTUMN, WINTER, SNOW, DESERT*, MOON eller VOLCANO (`window.ACTIVE_BIOME`). Ljuset skalar bilden som gräset bredvid; vinden böjer stjälken (halva gräsets böj).
Nivå: HIGH på dator, MED på telefon (räckvidd 65/42/28 m, telefon 70 %), högst den automatiska grafiknivåns 2D-gräs-tak (`cardCap`). Ingenting ritas förrän bilden har laddats. På som standard: `?flowers=0` stänger av och minns (`golf_flowers`), `?flowers=1` slår på. Gräsmenyn har en egen del (`#flowers-section`): av/på, **mängd** 0-300 % och **storlek** 50-200 % (`setFlowerTuning`, minns i `golf_flowers_amount` / `golf_flowers_size`). Spelarens av/på (`golf_flowers`) gäller bara visningen, till exempel för en svag telefon. Smoke-testet "flowers: …" kollar att blommorna växer bara där det är målat, inte på fairway och inte i vinter, och `tests/test_flower_paint.js` kollar masken och hur den sparas. Bildtiden på riktig telefon är inte mätt. När hela ruffen hade blommor gav swiftshader ca 6 500 blommor (52 000 trianglar) på en ny tom bana med HIGH; nu blir det bara så många som det målade.

## Målad örn (`animals/toon-eagle.glb`, `arcade-eagles.js`, 2026-12)
En havsörn i samma målade stil som stenarna och träden, tänkt att cirkla högt över banan. Den byggs i Blender av `tools/animals/build_toon_eagle.py` (`pip install bpy pillow`, ca 20 s på CPU) till `animals/toon-eagle.glb` (0,24 MB) och `animals/toon-eagle-thumb.webp`.
- **Formen:** kropp och huvud är en loft av ringar med 10 sidor, med en krokig gul näbb och mörka ögon. Varje vinge är en loft av tunna vingprofiler längs spannet. Bakkanten är tandad, varannan station 2 cm längre bak, som ändarna på armpennorna. Vid handen sitter sex spretande "fingrar" (handpennor) som böjer sig uppåt. Stjärten är en kort vit kil och fötterna ligger indragna under den.
- **Färgerna:** en målad palett (5 × 5 rutor à 128 px) med mjuka penseldrag och korta fjäderstreck i varje ruta. Varje yta får en ruta efter kroppsdel och riktning, så ljuset är inmålat som på stenarna: ljus framkant och täckfjädrar ovanpå armen, mörka vingpennor, mörkbruna täckfjädrar under vingen med gråbruna pennor (undersidans toner är ljusare än en riktig örns, eftersom spelet läser texturen linjärt och bara har sitt omgivningsljus där; med verklighetens toner blev den svart), ljust gulbeige huvud, vit stjärt, gula näbb och fötter. Ett material, ett ritanrop, 1 004 trianglar, spann 2,48 m.
- **Läget:** +y upp, näbben mot +z, kroppens mitt i origo, i glidläge.
- **Flaxet:** två formnycklar (morph targets), `wingsUp` (+38° i axeln, handen böjer 45 % mer) och `wingsDown` (−26°), plus animationen `flap` (1 s, upp–ned–upp, nedslaget snabbare). Spelet kan spela den med `AnimationMixer`, sätta de två vikterna själv eller låta örnen glida. Provat i three.js r128: modellen laddas och båda nycklarna och animationen fungerar. Spelet använder inte animationen själv (se nedan).
- `tools/check-glb.js` varnar för animationen och formen, eftersom verktyget räknar modellen som ett träd. Det är väntat.

**I spelet** (`arcade-eagles.js`, `window.Eagles`, laddas i arcade.html efter molnen):
- **Bara dekor:** örnarna ligger aldrig i `placedTrees`, och varken `physics.js` eller servern känner till dem. Ett slag blir detsamma med eller utan örnar. `tests/test_eagles.js` kollar att filen inte rör props eller fysik.
- **Var:** varje örn cirklar (radie 45–85 m, 75–140 m över marken, 10–13 m/s) runt en egen punkt nära en gemensam mittpunkt. Mittpunkten följer bollen (`window.ballPos`) långsamt, med ungefär en minuts eftersläpning, så örnarna håller sig över hålet som spelas utan att jaga flygkameran. Örnen bankar in i svängen (inre vingen nedåt, 15–24°) och stiger och sjunker ±6 m.
- **Flax:** var 7–21:e sekund kommer 2–4 vingslag, annars glider den. Vikterna `wingsUp`/`wingsDown` sätts av koden från samma kurva som modellens `flap` (`flapWeights`). Ett skov börjar och slutar i glidläget, så inget hoppar. Med `prefers-reduced-motion` glider örnen bara.
- **Antal per värld:** ingen på månen (MOON), två i AUTUMN, WINTER, SNOW och DESERT_COLD, annars en (`PER_WORLD`). Modellen laddas först när en värld vill ha örnar. Ett världsbyte läses av en gång i sekunden, som molnen gör.
- **Ljus:** örnen lyser med 55 % av sin egen målade färg (`emissiveMap` = bilden, `EMISSIVE`), som de målade träden har ljuset i färgen. Annars blev undersidan svart, eftersom spelet bara har omgivningsljus 0,4 där. Den kastar ingen skugga.
- **Kostnad:** ett ritanrop och ca 1 000 trianglar per örn, uppdaterad i `onBeforeRender` (ingen ändring i `animate()`). Örnarna döljs på den automatiska grafiknivån 5.
- **Av och på:** `?eagles=0` stänger av och minns det (`golf_eagles`), `?eagles=1` slår på igen. Från kod: `Eagles.setEnabled(bool)`.
- **Test:** smoke-kontrollen "eagles: …" kollar att örnen är över 50 m upp, inte är en prop, lutar med den inre vingen nedåt, slår med vingarna, och att av/på tar bort och lägger tillbaka den.

## Hybridek: 3D-stam och lövkort, inbyggd i katalogen (2026-12)
`trees/hybrid-oak.glb` görs i Blender av `tools/trees/build_hybrid_tree.py` (`pip install bpy pillow numpy`, ca 1 min): stam, rotfötter, grova grenar och grenar som riktiga avsmalnande rör med barktextur (numpy, sömlös), och en krona av 372 lövkort. Varje kort visar en lövklase (ekblad på en kvist) som skriptet modellerar och renderar ovanifrån till en 1024×1024-atlas (2×2 klasar). Korten sitter vid grenarnas och kvistarnas spetsar, vända utåt med slumpad lutning, och finns två gånger (fram och bak, enkelsidigt material) med normaler som pekar ut ur kronan, så kronan skuggas som en boll och inte kort för kort (three.js vänder normalen på baksidan av ett dubbelsidigt material, och då blev baksidorna mörka). Löven är `alphaMode: MASK` (skriptet skriver in det i filen efter exporten). Kvistarna är ingen geometri: de finns i klasbilderna.
3 230 trianglar (stam 1 742, krona 1 488), 0,8 MB, två ritanrop. Adminsidans uppladdningskontroll (`glb-check.js`) varnar över 2 000 och underkänner över 5 000 trianglar per träd (300 exemplar); den första versionen hade 7 700 och bantades. `Oaktree.glb` har ca 31 000. Eftersom kronan har riktig volym håller trädet även när bollen ligger vid stammen och kameran tittar upp. Långt bort blir det ett kort som alla andra träd (`PROP_CARD_NEAR`).
Spelet färgar gröna pixlar med biomens kronfärg och bruna/grå med stamfärgen (`PROP_TINT_GLSL`), så eken blir röd i AUTUMN utan egen bild. Spelet ställer en modell på dess lägsta punkt: inget får gå under marken (rotfötterna slutar på markytan, annars stod trädet på "ben").
Registrerad som inbyggd modell direkt i arcade.html (`ASSET_REGISTRY.hybrid_oak`, `file: 'trees/hybrid-oak.glb'`, miniatyr `trees/hybrid-oak-thumb.webp`), inte i molnet; `fetchCloudAssets` tar bara bort molnmodeller. Träffytan (`physics`) är profilen `hitbox-fit.js` gör av filen vid `targetHeight` 11 m. `tests/test_hybrid_tree.js` kollar att den stämmer med filen, så när trädet renderas om med ny form måste profilen skrivas om. Katalogen visar nu "Hämtar modellerna…" respektive felraden med "Försök igen" ovanför korten när det bara finns inbyggda modeller i listan (`nature-status`), annars såg en lista med bara eken ut som hela biblioteket.

### Björk, tall och palm (samma skript, `--species=birch|pine|palm` eller `TREE_SPECIES`)
Utan flagga byggs eken precis som förut (dess träffyta är anpassad efter den filen). Varje art har en egen bladbild, bark, tillväxt och kortplacering, och materialen heter `<art>_bark` / `<art>_leaves`:
- **Björk** (`hybrid-birch.glb`, 13 m, ca 2 000 tris): smal stam och 28 grenar som böjer nedåt i spetsen. Hängande kort med kvisten uppåt, två korsade kort vid större spetsar. Barken är varmvit med svarta streck. Tinten lämnar nästan vitt neutralt i fred (alla kanaler > 0,85 och inom 0,04, alltså "snö"). Mörkt och mellangrått/brunt får stamfärgen. Ljusgrått *neutralt* däremot får kronfärgen och blir grönt, så barken får inte ha sådana toner.
- **Tall** (`hybrid-pine.glb`, 16 m, ca 2 800 tris): bar stam med torra grenstumpar nedtill och 11 grenvarv högt upp. Korten ligger nästan plant längs grenen som "kuddar" (barrtofsar sedda ovanifrån).
- **Palm** (`hybrid-palm.glb`, 9,5 m, ca 1 700 tris): böjd ringad stam utan grenar och 16 blad plus 4 döda, hängande. Varje palmblad är en remsa i 8 led längs en nedåtböjd mittnerv, vikt i ett V. Atlasen har 4 kolumner (1×4) med ett helt blad i varje, och den fjärde är brun (får stamfärgen).
Atlasbilderna får ett "grönhetsgolv" (`green_floor`, gäller allt som inte är tydligt brunt). Skuggade barr blev annars så mörka att tinten tog dem för grå och målade dem i stamfärgen, och tallen såg rödbrun ut på avstånd. Ny form kräver ny `physics` (HF.fit). `tests/test_hybrid_tree.js` går igenom alla fyra och kollar också att inget ligger under marken.

### Tecknad ek (`--species=toonoak` → `trees/toon-oak.glb`, första provet av en målad stil)
Ekens stam och grenar (samma `grow()`). Kronan har ca 200 stora kort (2,5–3,3 m). Varje kort är en målad klump: en kupol av ca 1 100 penseldrag i tre platta toner med ljuset ovanifrån (`TOON_TONES`), och dragen vid kanten pekar utåt så att siluetten blir taggig. Klumparna renderas oupplysta (emission), så tonerna blir exakt de som står i koden. Korten behåller bildens "upp" uppåt så att det målade ljuset stämmer. De lutar mot himlen ju högre de sitter (22–67°), så att inget kort syns från kanten från en hög kamera. Ovanpå dragen ligger målade ekblad med mörk kontur: de sticker ut ur silhuetten (bara där cirkelns kant är yttersta konturen) och ligger på den ljusa ovansidan. På avstånd bär klumpens form stilen, eftersom enskilda blad blir brus där. På nära håll ger bladen klumpen riktiga löv. Varje blad ritas som en mörk, något större kopia bakom bladet, plus en mittnerv. Barken är platt brun med några streck. Trädet har ca 2 600 trianglar och väger 0,5 MB. Förhandsbilderna i Blender låter löven lysa själva, eftersom Cycles skuggar korten var för sig. Spelets tint färgar om efter luminans, så de tre tonstegen finns kvar men färgen dras mot biomens kronfärg (lite olivgrön i SUMMER). Toon-ljuset och den målade marken finns nu, se nästa avsnitt.

### Den tecknade ekens färger och djup i kronan (2026-12)
Eken såg lime och nästan självlysande ut. Två ändringar:
- **Nya toner** (`TOON_TONES` i `build_hybrid_tree.py`, atlasen omrenderad, `toon-oak.glb?v=3`): djupare saftgrönt i stället för lime. Skuggtonen är kallare (blågrön), ljustonen varmare och gråare (oliv), som en målare gör. Var `#2c5a26 #4a8634 #78b447 #a4d462`, nu `#24463a #3f6e36 #68954a #93b062`. Konturen är `#1d3a24`.
- **Djup i kronan** (efter ett målat höstträd i Unreal, där kronans djup kommer från bakad AO med skiftad nyans): `window.addCrownShade(model)` räknar ut två värden per kort när modellen laddas. Korten är de sammanhängande bitarna i lövnätet (materialet med `alphaTest`), och värdena läggs i attributet `crownShade`:
  - **djup 0–1:** hur långt in i kronan kortet sitter (en ellipsoid runt kronans box) och hur lågt;
  - **variation −1..1:** från kortets läge; fram- och baksidan får samma värde.

  `CROWN_SHADE_GLSL` (efter `PROP_TINT_GLSL`, före ljusstegen, så att stegen behålls) multiplicerar in dem: djupa kort blir mörkare och kallare, upp till ×(0,56; 0,66; 0,74), och varje kort skiftas lite mot oliv eller blågrönt (±7–9 %). Det gäller bara modeller med `crownShade: true` i registret, i dag bara den tecknade eken. `uCrownShade` är en uniform, så alla props behåller ett program. Utan attributet läses värdet som 0, alltså ingen ändring. Ingen extra geometri.

### Målat lövträd med kort som vänder sig mot kameran (`--species=toonleaf` → `trees/toon-leaf.glb`, `toon_leaf`, 2026-12)
Det "fluffiga" trädet från stiliserade spel.

**Byggaren** (`grow_leaftree`; korten och klumpbilden nedan är ersatta, se *Eken och lövträdet ombyggda*):
- En kort stam (2,7 m) som grenar sig i ett lem per massa.
- Kronan är 5 stora runda massor som aldrig ritas: en överst (r 3,0) och fyra i en ring (r 2,7–3,1). Förut var de 8 och mindre; kronan såg då ut som många små bollar (ändrat 2026-12, som buskarna).
- Massornas yta täcks av få, stora enkelsidiga målade kort (ca 65, 2,9–3,4 m, nästan massans storlek), fördelade som en Fibonacci-sfär med lite slump. En massa läser då som en mjuk boll.
  - Färre kort undertill.
  - Kort som ligger djupt inne i en annan massa hoppas över.
- Kortets normal är 40 % massans och 60 % hela kronans. Massorna blir då bulor på en boll, och ljuset faller över kronan som helhet.
- Klumpbilden är buskarnas: en stor lob med låga utbuktningar och små löv som sticker ut i kanten (`bush_rim_leaves`), i trädets nära toner (`TOON_LEAF_TONES`). Ljusgången över kronan ska komma från spelets ljus, inte från kortet. Ett kort med egen mörk halva fick kronan att se ut som en vindruvsklase.
- Ca 1 060 trianglar (förut ca 1 570).

**I spelet** (`faceCards: true`):
- `window.addFaceCards(model)` räknar ut två attribut per kort när modellen laddas, i lövnätet (materialet med `alphaTest`):
  - `cardCenter`: kortets mittpunkt;
  - `cardCorner`: hörnen i meter i bildens egen ram (x längs bredden, y uppåt).
- Trianglar som skulle vara vända bort från kameran vänds om.
- `FACE_CARDS_GLSL` (efter `begin_vertex`) lägger hörnen i kamerans plan runt mitten, i modellens eget rum. Instansens vridning och skala tas först bort (R⁻¹ = S⁻²Rᵀ). Belysning, mottagen skugga och dimma ser därför det vända kortet.
- Inget kort syns från kanten, varken från utslaget, i bollflykten eller rakt ovanifrån.
- Bildens topp är alltid uppåt på skärmen.
- Bara lövmaterialet påverkas, inte barken (`uFaceCards`).

**Skuggan:**
- Ett eget djupmaterial (`customDepthMaterial`, följer med till chunkens InstancedMesh) vänder korten mot solen. Kronan kastar då en hel, rund skugga som inte ändras när kameran rör sig.
- `shadowSide = DoubleSide` behövs, eftersom three.js annars ritar ett ensidigt materials baksidor i skuggkartan.

**Skuggpasset** skjuter också korten 1,3 m bort från solen. Annars delar ett kameravänt kort mittpunkt med sin solvända kopia, så halva kortet låg bakom sin egen skugga, med en rak skuggkant tvärs över varje kort. Skuggan på marken flyttas därför ungefär en meter längs solens riktning.

**Den tecknade eken** har också `faceCards: true` (2026-12). Det tog bort "tallrikarna", de lutande korten högst upp som syntes från kanten. Ett kort som finns två gånger i filen (fram och bak, som björkens) viks ihop: det andra kortet med samma mitt och samma bildruta får hörnen i mitten, så att varje kort ritas en gång.

**Eken som få stora massor med lövkant** (2026-12, som lövträdet och buskarna; ersatt, se *Eken och lövträdet ombyggda* nedan): grenspetsarna grupperas i sju massor (`toon_oak_masses`, k-medel med fast start, radie 2,1–2,8 m efter gruppens spridning, flyttade 15 % utåt från kronans mitt så att det blir luckor där grenarna syns) och täcks av lövträdets få stora kort (`toon_leaf_cards`, täthet 2,2·r², ca 70, enkelsidiga). Klumpbilden är buskarnas stora lob med små löv i kanten, i ekens toner (`TOON_TONES`). Stammen och grenarna är ekens som förut. Ca 1 880 trianglar.

### Tätt målat lövträd (`--species=toonleafdense` → `trees/toon-leaf-dense.glb`, `toon_leaf_dense`, 2026-12)

En variant av det målade lövträdet, byggd som "fylliga" träd i stiliserade spel: många små kort i stället för några få stora målade bollar. Det gamla `toon_leaf` finns kvar så att de kan jämföras.

- **Massor**: lövträdets stam och fem massor (samma frö), plus fyra mindre kullar på massornas övre utsida så att konturen blir knölig (`grow_leaftree_dense`).
- **Kort**: ca 560 enkelsidiga kort (1,3–1,75 m) genom det yttre skalet av varje massa, mellan 0,55 och 0,98 av radien och flest nära ytan (`toon_dense_cards`). Kort djupt inne i en annan massa hoppas över. Normalen är massans blandad med kronans (70/30), så ljuset faller över varje massa som över en knöl. Korten vänder sig mot kameran (`faceCards`) och kronan får djup (`crownShade`) som lövträdets.
- **Atlasen**: fyra lövkvastar (`render_toon_dense_spray`), var och en med en liten solid kärna av penseldrag och ca 95 enskilda blad med mörk kontur och mittnerv. Bladen pekar utåt vid kanten och lite nedåt, så kanten blir taggig och har luckor. De fyra rutorna är fyra ljusnivåer (`TOON_DENSE_LEVELS`: skugga, mellan, ljus, sol), var och en med fyra toner nära varandra.
- **Ljuset i korten**: ett kort tar ljusnivån från var det sitter på sin massa. Massans normal mot ljus ovanifrån (`SKY`) ger nivån, och den sänks djupare in i skalet och lägre i kronan, med lite slump (±0,06). Varje massa blir då en knöl som är ljus upptill och mörk under, som i referensbilderna, oavsett vad spelets ljus gör ovanpå.
- Ca 2 040 trianglar (stam 923, krona 1 120) och 0,6 MB. Bygg med `python tools/trees/build_hybrid_tree.py --species=toonleafdense` (ca 1 min på CPU). Träffytan är profilen från filen; kör om anpassningen om trädet byggs om.

### Frodigt målat lövträd A/B/C (`--species=toonlush|toonlushb|toonlushc` → `trees/toon-lush*.glb`, `toon_lush`, 2026-12)

Efter ett stiliserat träd sett ovanifrån i en målad ö-scen: stora enskilda löv utan kontur, en krona som ett moln av knölar i olika storlekar, ljust gulgrön upptill och nästan svart under.

- **Atlasen** (`render_toon_lush_spray`): fyra ljusnivåer (`TOON_LUSH_LEVELS`). Varje ruta är en rund kvast med ca 72 löv som fyller bilden, så att grannkorten går ihop till en massa. Varje löv skuggas från skaft (mörkt) till spets (ljust), med en ljus mittnerv och en mörkare halva. Bladen längre bak ritas först och är mörkare.
- **Kronan** (`grow_lushtree`): lövträdets stam och massor med ett eget frö per variant, plus 5–8 knölar på 1,3–2,2 m runt om, även låga. Korten är 1,55–1,95 m (`toon_lush_cards`, ca 620 kort), och ljusnivån väljs som för det täta trädet, med starkare mörker inåt och nedåt.
- **Stammen** är förenklad (`grow_leaftree(..., lite=True)`): samma former med tre sidor färre per rör. Den ger 543 trianglar i stället för 923, eftersom veden knappt syns i en så tät krona. Hela trädet har ca 1 800 trianglar och väger 0,56 MB.
- **Varianter**: A i katalogen. Att välja trädet placerar A, B eller C slumpvis (`variants`/`variantOf`), så en skog inte ser kopierad ut.
- **Vridning per kort** (`cardSpin: true` i registret): `addFaceCards(root, { spin })` vrider varje korts hörn i bildens plan med en vinkel från kortets mitt (samma vid varje laddning). Korten vänds fortfarande helt mot kameran, men knippena pekar inte längre åt samma håll på skärmen. Det gäller bara träd vars ljus ligger i korten som helhet (en nivå per kort), eftersom en vriden bild annars får sitt målade ljus från fel håll.
- **Kostnad** (swiftshader, bara relativt, 144 träd i ett skogsparti): `toon_leaf` +383 ms per bildruta jämfört med inga träd, det täta +533 ms och det frodiga +633 ms (mätt med den gamla stammen på 923 trianglar). Längre bort än 150 m ritas träden ändå som bildkort (`makePropImpostor`).

### Fyra växtformer i det frodiga trädets stil (`FORM_DEF`: `toonpoplar`, `toonwillow`, `toonyoung`, `toonumbrella`, 2026-12)

Det frodiga trädets löv (utan kontur, skuggade från skaft till spets, fyra ljusnivåer i korten) på egna stommar, så att en skog inte bara blir stora runda ekar. Varje form har en egen atlas och en egen stomme:

| Registret | Form | Höjd | Stomme | Löv (atlas) | Trianglar |
|---|---|---|---|---|---|
| `toon_poplar` | pelarträd (poppel) | 14 m | rak stam nästan till toppen, korta grenar snett uppåt, massor staplade (bredast under mitten) | små trekantiga löv (`render_poplar_spray`) | ca 840 |
| `toon_willow` | hängträd (pil) | 11 m | kort, grov stam, fem grenar som välver sig upp och ut, en kupol av punkter som skotten hänger från | hängande skott med smala blad (`render_willow_strands`), ritade ihoptryckta på höjden (`WILLOW_ASPECT` 3) och utsträckta igen av de höga korten | ca 760 |
| `toon_young` | ungt träd | 5 m | tunn stam, fem tunna grenar, små massor | glesa, luftiga knippen (`render_young_spray`) | ca 390 |
| `toon_umbrella` | paraplyträd (akacia/pinje) | 9 m | hög bar stam som delar sig vid ca 5 m i fyra grenar som gaffelgrenar sig ut mot kanten | fjäderlika blad: mittnerv med par av småblad (`render_acacia_spray`) | ca 1 260 |

- **Hängträdet** har inga knippen på massor. Kronan är höga kort (`willow_cards`, `push_card_rect_single`) vars bildöverkant sitter i punkten de hänger från. Korten är korta på kupolen och långa på kanten, och gardinen vidgar sig lite nedåt och slutar 1–3 m över marken. Under kanten finns ett mörkare inre kort. Därför har trädet ingen `cardSpin`, eftersom ett skott måste hänga nedåt på skärmen. Bildens topp hålls uppåt av `faceCards`.
- **Paraplyträdets** massor är tillplattade (`toon_dense_cards(..., squash=0.42)`: kortens läge och normal följer en ellipsoid). Undersidan har färre kort (`under`) och är mörkare (`low_k`).
- Stammarna har färre sidor per rör, eftersom de är tunna eller dolda. Allt byggs med `python tools/trees/build_hybrid_tree.py --species=<art>` (ca 1 min styck).

### Eken, lövträdet och buskarna ombyggda i det frodiga trädets stil (2026-12)
De två första målade träden hade få stora målade klumpar: eken såg ut som kålhuvuden med ringar och lövträdet som suddiga bollar, och de passade inte ihop med de nyare träden. Nu fylls båda som det frodiga trädet: många små kort med löv utan kontur, fyra ljusnivåer inbakade (ljust ovanpå, mörkt under och inne i kronan), och varje kort vrids för sig (`cardSpin`).
- **Eken** (`toonoak`): ekens stam, grenar och sju massor som förut (`toon_oak_masses`), plus fem mindre klumpar utanpå för en knölig kontur (`toon_oak_cards2`). Flikiga eklöv (`leaf_spray` med `shape='oak'`, `render_oak_spray`) i varm olivgrön ton (`OAK_LEVELS`). 2 984 trianglar, 310 kort. Krockformen från veden: stam 0,38 m upp till förgreningen på 3,3 m.
- **Lövträdet** (`toonleaf`): samma stam och massor (`grow_leaftree`), ovala löv (`render_leaf_spray`) i sval saftgrön ton (`LEAF_LEVELS`), `toon_leaf_cards2`. 1 913 trianglar, 247 kort. Stam 0,25 m upp till 2,8 m.
- **Det frodiga trädet** fick en mindre limegrön toppnivå och **pelarträdet** ett steg ljusare toner (på avstånd läste det som en svart siluett).
- De gamla klumpfunktionerna (`render_toon_clump`, `toon_cards`, `render_toon_leaf_clump`, `toon_leaf_cards`, `TOON_TONES`, `TOON_LEAF_TONES`) är borttagna.
- **Buskarna** (`toonbush`, `toonbushflower`, `toonbushlow`) på samma sätt: samma massor (`grow_bush`), många små kort med ovala löv i en djupare, svalare grön (`BUSH_LEVELS`, `render_bush_spray`, `toon_bush_cards2`: inga kortmitter under 0,45 m, kort som når marken slutar vid den), `cardSpin`. Den blommande har två till tre stora ljusrosa blommor ovanpå lövkorten i de ljusa nivåerna och inga i skuggan (`render_flower_bush_spray`, `FLOWER_BUSH_LEVELS`, `blossom_shape`); fler och mindre blommor blev rosa prickar från tee. 626–647 trianglar, 93–102 kort. De gamla klumpfunktionerna (`bush_clump_circles`, `bush_rim_leaves`, `render_toon_bush_clump`, `render_toon_flower_bush_clump`, `toon_bush_cards`) är borttagna.

### Björken och granarna ombyggda (2026-12)
- **Björken** (`toonbirch`): grenspetsarna grupperas i elva smala klumpar (`birch_masses`, k-medel, 1,3–1,9 m, lite högre än breda: `squash` 1,25) som fylls som det frodiga trädet (`toon_birch_cards2`): små tandade björklöv utan kontur som hänger nedåt i kortet (`leaf_spray` med `shape='birch'`, `droop`), fyra ljusnivåer i ljust gulgrönt (`BIRCH_LEVELS`). Ingen `cardSpin`, så att löven fortsätter hänga. Förut såg kronan ut som vindruvsklasar. 2 373 trianglar. Krockformen från veden: stam 0,15 m upp till 3,0 m (förut 0,27 m till 1,1 m, gissad från hela modellen).
- **Granarna** (`toonspruce`, B, C): samma grenar och barrmålning, men atlasens fyra rutor är fyra ljusnivåer (`SPRUCE_LEVELS`), varje gren mörk vid stammen och ljus i spetsen, och grenen tar nivå efter höjd (ljusare högre upp, mörkare nertill och på det andra, lägre kortet på långa grenar; `spruce_level`). Från sidan syns ljusa våningar över en mörk insida. Förut var hela granen en jämn mellangrön.
- De gamla klumpfunktionerna (`render_toon_birch_clump`, `birch_leaf_shape`, `toon_birch_cards`, `TOON_BIRCH_TONES`, `TOON_SPRUCE_TONES`) är borttagna.


### Kontur på stammarna (eken, björken, granarna, 2026-12)
- Samma teknik som stenarnas kontur: ett tunt skal runt stammen och de grova grenarna, utskjutet längs normalerna med vända ytor (`Tubes._ink` i `build_hybrid_tree.py`), i ett eget enkelsidigt material `<art>_ink` (objektet `trunk_ink`). Spelet låter material som slutar på `_ink` bli utan skugga (`makeChunkMesh`), så konturen kastar ingen skugga.
- Bara rör med radie minst `INK_MIN_R` 0,06 m får kontur (tunna kvistar blev mörkt brus). Skalets radie är `r*(1+INK_GROW)+INK_ADD` med `INK_GROW` 0,14 och `INK_ADD` 0,008 m, alltså en andel av rörets egen tjocklek. Konturfärgen är en mörk barkton per art (`INK_COLOR`: ek `#7a5f48`, björk `#77736a`, granar `#6e5a49`), inte svart.
- Bara `INK_TREES` (`toonoak`, `toonbirch`, `toonspruce`, `toonspruceb`, `toonsprucec`). Trianglar: ek 4 366, björk 2 826, gran 3 660, gran B 2 468, gran C 3 560 (glb-check varnar, underkänner först över 5 000). Registret: `toon-oak.glb?v=8`, `toon-birch?v=3`, `toon-spruce?v=4`, `-b?v=3`, `-c?v=3`.
- **Av som standard, en knapp slår på den.** Konturen kostar ca 1 000–1 400 trianglar per träd, så den ritas bara när spelaren har valt det: Grafik → *Konturer på träd och stenar (fler trianglar)* (`setInk`, `inkOn`), `?ink=1` / `?ink=0` i adressen, sparas i `golf_ink`. Samma knapp styr stenarnas kontur (alla delar med `_ink`-material). Konturdelen döljs bara (`userData.ink` i `makeChunkMesh`; `updatePropImpostors` och `withFullProps` respekterar valet), så inget laddas om. Långt bort (2D-korten) syns konturen ändå något, eftersom korten fotograferas från hela modellen.
- **Bunkerkanten och vattenkanten** följer samma knapp (knappens text: *Konturer: träd, stenar, bunkrar, vatten*). De ritas i markens och vattnets skuggning, så de kostar inga trianglar: `setInk` sätter `window.inkUniform` (`uInk` i markens och vattnets shader). Bunkern: en mörk linje där sanden möter gräset, ca 7 cm nära och minst drygt en pixel (`bkDist` från bunkerns lip-beräkning). Vattnet: en mörk linje på marken där slänten kommer upp ur vattnet, ca 15 cm nära och minst 2,5 pixlar. Vattnets kant (alfasnittet) ligger oftast under slänten, så linjen hittas med djupet: vattenbildens blå kanal är nu ytan minus marken från −2 till 3 m (`(dep + 2) / 5`), och de torra punkterna närmast vattnet får grannens yta minus sin egen mark, så djupet går genom noll vid vattenlinjen. Linjen ritas efter strandbandet (annars målar bandet över den). Vattnets shader har en motsvarande linje på vattenytan (`wBankM`), som syns där ytan når ända fram.
- **Krockformen påverkas inte:** `tools/glb-mesh.js` hoppar över primitiver med `_ink`-material (de räknas bara i bboxen, som skalningen använder), så stammens krockradie mäts på barken. `tests/test_hybrid_tree.js` kollar materialet och att glb-mesh hoppar över det.

### Målad tall (`--species=toonpine` → `trees/toon-pine.glb`, `toon_pine`, 2026-12)
- Byggd som den ombyggda björken: den realistiska tallens skelett (`grow_pine`: hög kal stam med döda grenstumpar, kransar av nästan vågräta grenar högt upp). Grentopparna grupperas i 9 platta kuddar (`birch_masses` k=9, `squash` 0.62) som fylls med kort av barrtofsar (`leaf_spray` med formen `'needle'`: långa smala barr i en stjärna), fyra ljusnivåer inbakade, sval blågrön (`PINE_LEVELS`). Orangebrun bark med gråbruna plattor (`make_toon_pine_bark`).
- Registret: `cardSpin` (tofsarna är runda), `faceCards`, `crownShade`, krockform med stammen ur veden. 2 071 trianglar, 0,43 MB.

### Skogen runt banan i målad stil (`arcade-surround-veg.js`, 2026-12)
- **Bältet följer stilen.** I målad stil (`toonWorldUniform`, standard) sås skogen runt banan (`FOREST`, `SPARSE`) ur en fast blandning målade träd när banan inte har egna träd: `toon_lush` 3, `toon_lush_b` 2, `toon_leaf_dense` 2, `toon_spruce` 1 (`TOON_FOREST`). I `SNOW`/`WINTER` granar A/B/C och en björk (`TOON_FOREST_WINTER`). Biomets palett färgar dem som de placerade träden, så hösten blir röd. I realistisk stil gäller det gamla: bibliotekets träd utom de med `autoVeg: false`.
- **Palmer och öken** tar typer av stilen i bruk (`styled`), annars alla: målad palm och målade kaktusar i målad stil. Öknen tar kaktusarna först och aldrig den blommande busken (förut kom de tre första buskarna med och kaktusarna aldrig).
- **Träd på banan går före** stilen: skogen är banans egna trädtyper i samma proportioner. **Har banan bara en eller två typer** blir de 70 % av skogen och resten deras närmaste släktingar (`KIN`, vikter 3:2:1, upp till 4 typer): björk → gran, tall, gran B; tall → gran, björk, gran C; gran → gran B/C, tall, björk; frodigt → frodigt B/C, tätt; tätt och ek → de frodiga och varandra; en variant tar först sin egen familj. Typer utan egen lista (pelare, häng, ungt, paraply) får stilens lövträd. Tre eller fler typer på banan: exakt som förut. Utan släkting i biblioteket blir det bara banans typ.
- **Stilbytet** (`setToonStyle`) bygger om bältet (`SurroundVeg.schedule`).
- **Tätare där det syns (2026-12).** Kantbandet, de första 60 m (`EDGE_BAND`), får extra kandidater (`EDGE_K` 7, egen slumpström, tunnas ut med `exp(-d/EDGE)`, minst 0,55 av dungen), eftersom de första raderna skymmer allt bakom sig från banan. Längre bak glesas skogen ut (`FAR_THIN` 0.45 från 90 till 260 m) och träden blir större (`FAR_GROW` 0.5 från 60 till 240 m): där syns bara kronorna. Kostnaden är överritningen av genomskinliga kort, inte geometrin.
- **Breda träd längst bak (bakre raden).** Förut var marken platt och grön bakom bältet. Nu står två förskjutna rader stora breda träd längs bältets yttre kant på sidor med skog: 8 och 22 m innanför, ungefär 13 m mellan träden, skala 2,4–3,2. Raden glesas ut av den automatiska grafiknivån. Träden är samma kort som resten av skogen, med samma ljus och biomfärger. Trädet väljs av `backRowType`: i målad stil eken (`toon_oak`, annars paraplyträdet), i en mest vintergrön skog granen C, och i realistisk stil `hybrid_oak` om den finns. Från banan syns bara kronorna, som en sluten trädlinje. Referenshålet fick 692 sådana träd. (En målad vägg med canvastextur provades först men såg ut som en teaterkuliss, och togs bort.)
- **Hösten färgar bara lövträd (2026-12).** Höstpaletterna (`AUTUMN`, `DESERT_AUTUMN` i `arcade-biome-tints.js`) har `deciduous: true`, och `propColors` hoppar över dem för en typ med `evergreen: true` i registret: granarna A/B/C, tallarna (`toon_pine`, `hybrid_pine`) och palmerna (`toon_palm`, `hybrid_palm`). Förut blev granarna röda och gula på hösten. Vinterns och snöns paletter gäller fortfarande alla träd (frost). Bältet skickar typen till `propColors`.
- **Skogens form (2026-12).** Förut stod träden jämnt utspridda och såg ut som en fruktodling uppifrån. Nu avgör ett mjukt brus över marken (`grove`: 150 m och 45 m, `smooth(0.42, 0.62)`) var det blir dungar och gläntor. Ett träd behålls med `KEEP` gånger dungens styrka, som är 0 i en glänta och 1 i en dunge. Närmast plattan sluter sig skogen till en vägg (`EDGE` 45 m, bara `FOREST` och `CUSTOM`). Träden är större inne i en dunge (skala 0,66–1,32 gånger 0,82–1,12). Varje trädtyp har ett eget brus (`clumpPick`, 60 m, `CLUMP` 2.4) som höjer dess vikt där bruset är högt, så att granarna står i grupper bland björkarna. Fler kandidater (`CAND_K` 3.6) gör att dungarna blir täta. Referenshålet fick 2 230 träd mot 1 079 förut, med samma antal ritanrop (en `InstancedMesh` per typ och sida). Den automatiska grafiknivån glesar ut som förut (`setAutoScale`).
- Test: `tests/test_surround_veg.js` del 6.
### De målade trädens krockform, vind och årstid (2026-12)

- **Stammen ur veden** (`hitbox-fit.js`, `fit(mesh, { wood: true })`, `woodTrunk`). Profilen hittar stammen där hela modellen är smal. När kronan hänger ner under förgreningen (hängträdet, det frodiga trädets låga knölar) slutade stammen därför där löven började. Bollen gick då genom veden inne i kronan som om det vore löv, till exempel i 0,9 m på hängträdet, vars stam är 3 m hög. En låg gren eller låga löv kunde också göra stammen för tjock (pelarträdet fick 0,72 m i radie mot verkliga 0,34 m). Med `wood: true` skivas bara veden, i band om 0,25 m:
  - **Radien** är mitten av vedens band från 0,5 m (ovanför rotfoten) upp till förgreningen.
  - **Höjden** går upp till förgreningen, det första band där veden breder ut sig mer än dubbla radien (och 0,3 m till), även inne i kronan. Den är som mest 0,7 av höjden, eftersom en stam genom hela kronan (pelarträdet) är tunn upptill och bollen ändå möter löv där.
  - **Veden** kommer från `tools/glb-mesh.js` (`woodIndices`): trianglarna i ogenomskinliga material, men bara i en modell som också har alfamaskade lövkort.
  - **Utan veden** eller utan `wood` blir profilen som förut. Profilen säger `trunk.fromWood: true`, och `tests/test_hybrid_tree.js` anpassar på samma sätt.
  - Används av `toon_leaf_dense`, `toon_lush` A/B/C, pelar-, häng-, ungt och paraplyträd.
- **Vinden på kort som vänds mot kameran** (`FACE_CARDS_GLSL`). Vindsvajet (`arcade-wind-sway.js`) och kortvändningen läggs båda in direkt efter `#include <begin_vertex>`, och vinden hamnar före. Kortvändningen satte `transformed = …`, så vinden skrevs över: kronan på alla `faceCards`-träd (lövträdet, eken, björken, buskarna och de nya) stod still i vinden medan stammen svajade under den. Nu flyttar kortvändningen hörnet från dess egen position (`transformed += cardCenter - position + …`), så det som flyttat det förut, vinden, finns kvar. Uppmätt i 35 mph: kronan ändrar lika många bildpunkter mellan två bilder som hybridekens.
- **Årstid**: de målade träden färgas om av biomens kronfärger (`BIOME_TREE_TINTS` via `propColors`) som andra träd. Tinten färgar efter luminans, så de fyra ljusnivåerna finns kvar: höst rött, orange och gult, vinter frostblått. Bara träd med `keepColors` (kaktusarna, den blommande busken) behåller sina färger. Avlövade vinterträd eller vårblom finns inte, eftersom spelets vinter färgar löven och inte tar bort dem.
- **Korten på långt håll** (`makePropImpostor`, `TOON_CARD_SUN_GLSL`, `TOON_CARD` i `TOON_LIGHT_GLSL`). Bortom 150 m ritas ett målat träd som ett kort. Kortet lystes som om det vände sig mot kameran, och det stegade ljuset gjorde hela kortet till ett enda steg. Vid middag (solen högt över ett upprätt kort) och med solen bakom trädet blev det skuggsteget (0,6), medan modellens löv, utåtvända som på en boll, behöll sin ljusa topp. Korten var därför 30–40 % mörkare än modellerna, och trädet bytte ton när kameran passerade 150 m. Det gällde också eken och lövträdet. Nu lyses ett målat träds kort (stående och liggande) som om det vände sig mot solen, med ljuset begränsat till mittsteget. Den målade kronan bär redan sitt ljus och sin skugga i lövbilderna. Uppmätt på 165 m, referenshålet, 8 målade träd, kortets ljusstyrka delat med modellens kl 8 / 12 / 17 / 20 / 23: förut 0,57–0,65 / 0,59–1,16 / 0,89–1,17 / 0,83–0,91 / 0,97–1,01, nu 1,12–1,29 / 0,99–1,17 / 1,02–1,17 / som förut / som förut. Realistiska träd (`uPropToon` 0) är orörda.
- **Realistisk stil** (`?style=real`): de målade träden behåller sin målade tint (`uPropToon`) och passar in mot den realistiska marken; inget ändrat (kontrollerat med skärmbilder, även i AUTUMN).

### Målad buske och björken med kameravända kort (`--species=toonbush` → `trees/toon-bush.glb`, `toon_bush`, 2026-12)
- **Busken** är lövträdets recept nära marken: en massa i mitten och en ring av fem till sex runda massor runt den, några korta stammar och inga kort på undersidan. Kort som skulle gå under marken slutar vid marken. Den är byggd i trädets skala (massor på ca 2 m), så att korten får trädets proportioner, och spelet skalar den till 1,8 m. Grönt som är djupare och kallare än trädets (`TOON_BUSH_TONES`), så att en buske framför ett träd syns som en egen form. `subcat: 'PLANTS'`, `faceCards` och `crownShade`. Hitboxen är profilen från filen (mjuk, bollen går igenom som genom en krona). Ca 510 trianglar.
- **Få stora bollar med lövkant** (2026-12, efter en målad skogsbild): en rund buske är en stor massa överst och tre runt den, och den låga busken är två rader med tre plus två massor. Varje massa har få men stora kort (2,4·r² per massa, 2,9–3,4 m, nästan massans storlek), så att den läser som en mjuk boll. Klumpbilden är en stor lob med två eller tre låga utbuktningar. Runt den yttre konturen sitter ca 110 små löv som sticker ut utåt (`bush_rim_leaves`), och var fjärde ligger löst en bit utanför kanten. Det ger illusionen av små löv utan att bollen blir pärlig. Med kameravända kort (`faceCards`) syns lövkanten från alla håll.
- **Blommande buske** (`toon_bush_flower`, `--species=toonbushflower`): samma buske med ljust rosa blommor, fem rundade kronblad runt ett gult öga, målade på klumparnas ljusa översida. Blommorna är stora nog att synas på ett par tiotal meter. Den är vintergrön och har `keepColors`, så blommorna och bladen behåller sina färger i alla biomer.
- **Azalea** (`toon_azalea`, `--species=toonazalea`, 2026-12-12): en låg, bred kulle (en mittmassa och en ring av sex) täckt av rosa azaleablommor, femflikiga med ljusare läpp och mörkt svalg, över några blanka blad. Mörkt magenta inne i kullen och ljust rosa ovanpå, i fyra ljusnivåer i atlasen. Tänkt för vårprakt kring tee och green. 875 trianglar, 0,58 MB, 2 m hög och cirka 5 m bred i spelet (höjd från 1,6 m: på 1,6 m blev de små prickar från golfkameran). Den har `keepColors` (rosa i alla biomer) och samma kollisionsprofil som de andra buskarna (`tools/fit-hitbox.js --height 2`).
  - Färgvarianter för en blandad rabatt (2026-12-12): **vit** (`toon_azalea_white`, `--species=toonazaleaw`, kall lila-grå i skuggan och ljusgrönt svalg), **ljusrosa** (`toon_azalea_blush`, `toonazaleap`, varm med en aning lax så att den inte blir lila i skuggan) och **röd** (`toon_azalea_red`, `toonazalear`, scharlakan). Samma blommor och regler för kullen, men var sin slumpkärna så att formerna skiljer sig. 837–897 trianglar och cirka 0,6 MB var. Paletterna heter `AZALEA_WHITE`, `AZALEA_BLUSH` och `AZALEA_RED` i byggskriptet.
- **Färgglada träd** (2026-12-12), i det frodiga trädets familj (kort med målade buketter i fyra ljusnivåer, `faceCards` och `cardSpin`) och med `keepColors`, så färgen är kvar i alla världar:
  - **Körsbärsträd** (`toon_cherry`, `--species=tooncherry`, 7 m): kort stam som delar sig lågt i utåtgående grenar, en bred rundad krona full av ljusrosa femflikiga blommor med några unga bronsgröna blad emellan. Mörkt rödbrun bark med körsbärets tvärband. 949 trianglar.
  - **Blomsterkornell** (`toon_dogwood`, `toondogwood`, 6 m): smal stam med grenarna i tre platta våningar (våningarna glesa så att himlen syns emellan), vita fyrbladiga blommor med hack i spetsen och grönt öga över gröna blad. 984 trianglar.
  - **Japansk lönn** (`toon_maple`, `toonmaple`, 5 m): tre stammar som lutar ut, en bred kupol i lager av röda handflikiga blad med sju spetsiga flikar, vinrött inuti och scharlakan i solen. 1 275 trianglar.
  - Byggs med `grow_cherry`, `grow_dogwood`, `grow_maple` och atlaserna `render_cherry_spray`, `render_dogwood_spray` (blommans form `bract_shape`) och `render_maple_spray`. Blommorna ritas av `render_blossom_spray`, samma recept som azaleans.
- **Hög tall** (`toon_tall_pine`, `--species=toontallpine`, 2026-12-12): parkbanans höga tall, 28 m. Rak, lätt lutande stam som är kal upp till cirka 15 m (några döda grenstumpar), och en öppen, oregelbunden krona av platta kuddar högst upp. Tallens målade barr (`render_pine_spray`) och orangebruna bark. Tanken är spelet: en boll nära trädet kommer inte över, utan får slå runt eller lågt under kronan. Krockprofilen har en smal stam och kronan först från cirka 14 m (kontrollerat i spelet: fritt 2 m från stammen på 6 m höjd, krona på 20 m). 2 170 trianglar (lite över varningsgränsen 2 000, som eken och palmen).
- **Cypress** (`toon_cypress`, `--species=tooncypress`, 2026-12-12): en smal, mörkgrön låga, 22 m hög och cirka 3 m bred, grön nästan ända ner. Massorna staplade tätt längs en dold stam, bredast en tredjedel upp och spetsig i toppen. Korten är täta buketter av små trubbiga fjäll i en djup, lite blå grön (tunna barr lämnade korten nästan tomma). I rad stänger den en dogleg som en vägg. Krockprofilen är lövverk hela vägen från marken (ingen hård stam att studsa mot). 1 091 trianglar.
- **Låg kantbuske** (`toon_bush_low`, `--species=toonbushlow`, 0,9 m): en kort rad låga massor med en andra rad lite bakom, för kanter och rabatter.
- **Den tecknade björken** har också `faceCards` och `crownShade`. Ovanifrån blir den fylligare och mer målad; utan dem syntes de hängande korten från kanten och kronan såg tunn och spretig ut.
- **Granen** fick dem inte. Med kameravända kort blev den en klumpig kon och tappade sina spretiga grenvarv från sidan.

### Målad palm och målade kaktusar (`--species=toonpalm|tooncactus|tooncactusb` → `trees/toon-palm.glb`, `trees/toon-cactus*.glb`, 2026-12)
- **Palmen** (`toon_palm`, 9 m, TREES): den detaljerade palmens böjda stam, lite grövre, med mjuka målade band (gamla bladfästen i två platta toner, formade som vinklar, med en mörk linje vid varje bands fot). Kronan har 16 breda gröna blad och 3 döda som hänger mot stammen, och 3–4 kokosnötter sitter under kronan. Varje blad är en remsa vikt längs mittnerven (som den detaljerade palmens) med ett målat palmblad. Småbladen är stora och överlappar, så bladet blir en sammanhängande form med fransig kant. Alla konturer ritas först och under fyllningen, så den mörka konturen syns bara runt hela bladet. Bladet har två platta toner (ljus sida och skuggsida) och några långa ljusa drag. Bladen vänds inte mot kameran, eftersom ett vikt palmblad läser som ett blad från alla håll. Hitboxen är profilen från filen. Ca 2 100 trianglar.
- **Kaktusen** (`toon_cactus`, 4,4 m, PLANTS) är en hög pelare med två armar som böjer uppåt. **Tunnkaktusarna** (`toon_cactus_b`, 1,5 m, PLANTS) är fyra runda tunnor, och de två största har rosa blommor ovanpå. Båda är solida kroppar utan kort, med åtta rundade åsar i formen (`ribbed_tube`, mjuk skuggning) och i den målade huden (`make_toon_cactus_skin`: ljus kam, mörk fåra med en mörk linje, små gräddvita taggprickar längs kammen). Kaktusarna har `keepColors`, så de förblir kaktusgröna i alla biomer (öknens färgning skulle göra dem bruna), och de är hårda för bollen med en cylinder runt pelaren eller de största tunnorna, som stenarna. Ca 3 700 och 3 000 trianglar.

### Kantväxter vid vatten (`arcade-shore.js`, `--species=toonreed|toonlily` → `trees/toon-reed.glb`, `trees/toon-lily.glb`, 2026-12)
Spelet lägger själv ut vass, näckrosblad och stenar längs varje strand. Ingen fråga ställs innan man ritar vatten.
- **Modellerna** är små solida 3D-växter med en målad palett (ingen kortbild, ett tvåsidigt material):
  - **Vass** (`toon_reed`, 1,6 m): en tuva av långa blad i platta steg, mörk fot och ljus spets, med några kavelduner. Den är mjuk för bollen, med profilen från filen, som en buske.
  - **Näckrosblad** (`toon_lily`): fem runda blad med ett hack, i två gröna toner med mörk kant, och en rosa blomma. De ligger på vattnet och har ingen hitbox. Ett blad som placeras för hand flyter också (`floatsOnWater: true`, `window.propFootY`): foten läggs på vattenytan över botten, både när det placeras (`createTree`) och när föremålen ställs om mot marken efter en terrängändring eller laddning (`snapObjectsToGround`). Förut hamnade det på sjöbotten, osynligt.
  - Båda finns i katalogen under växter och kan placeras för hand.
- **Placeringen** (`ShorePlants.compute`) räknas fram ur vattnet (`waterData`) och marken (`planeGeo`) var 1,5–2 m. Den är deterministisk: samma vatten ger alltid samma växter, när banan laddas, sparas eller ändras någon annanstans.
  - **Vass** står i grupper på ett band ±1,5 m runt strandlinjen. Ett grovt brus (14 m) bestämmer var en grupp står. Med "Mycket" når vassen upp till ca 4 m ut i vattnet.
  - **Näckrosblad** ligger 3–12 m ut, bara på stillastående vatten (inte på hav).
  - **Stenar** ligger på landkanten, främst där landet sticker ut i vattnet (många våta punkter runt).
  - **Aldrig på:** fairway, förgreen, green, tee eller i bunker (enligt ytan, `localGetTerrainAt`), och inte heller inom 22 m från en flagga eller 10 m från en tee.
  - Vid hav läggs bara stenar.
  - Varje växt flyttas slumpvis upp till 0,6 m från sin punkt, och foten hamnar på markens höjd där den står (bilinjärt mellan hörnen). Utan det svävade vass och stenar upp till 40 cm över en brant strand eller sjönk ner i den.
  - Tak: 1 600 vassar, 500 näckrosblad och 400 stenar.
- **Ritas som egna typer** (`shore_reed`, `shore_lily`, `shore_stone`, `shore_stone_b`, `shore_stone_c`), som är kopior av modellerna med `shoreDecor: true` och ingen hitbox. `rebuildInstancePool` hämtar dem från `window.shoreDecor` i stället för `placedTrees`. Därför sparas de aldrig, bollen går igenom dem, redigeraren väljer dem inte (de läggs inte i `_propMeshes`) och katalogen visar dem inte. Gräset håller sig undan strandstenarna, eftersom `_rockDiscs` räknar med `shoreDecor` och `rockRadius`.
- **Uppdatering:** varje gång vattenbilden ritas om (`rebuildWaterMask`, också de visuella omritningarna när ett vattendrag är klart, vid ångra/gör om och efter splineverktygen) när vattentypen byts mellan sjö och hav (`setWaterType`) och när en bana laddas, räknas växterna om 0,3 s efter det sista anropet (`ShorePlants.schedule`). Under ett pågående drag sker det alltså först när draget vilar eller är klart.
- **Reglaget "Kantväxter"** i vattenverktyget har tre lägen: Av, Lite (standard) och Mycket. Det sparas med banan i `theme_data.shorePlants`. En bana som sparades innan reglaget fanns får "Lite".

### Bunkerns kant (markshadern i `arcade.html`, 2026-12)
Bunkern ser grävd ut i gräset: innanför kanten ligger en smal jordkant och en skugga som följer solen. Gräs som lutade ut över sanden (tuvor från `terrain-shells.js`) provades men togs bort, eftersom tuvorna uppifrån såg ut att sväva i luften.
- **Kantens läge:** toon-markshadern läser den filtrerade målade kartan i 16 punkter på en ring med 0,9 m radie runt varje sandpixel nära kameran. Varje punkt ger en mjuk "hur mycket gräs". Gräsandelen ger avståndet till en rak kant (d = R·cos(π·andel)), och punkternas tyngdpunkt ger riktningen mot gräset. Konturen följer därför bunkerns kurva och inte kartans rutor på 15 cm, så den blir inte trappstegad.
- **Målningen:** platta steg, som fasas ut mellan 0,35 och 0,7 m per pixel.
  - En jordkant på ca 17 cm, mörk på skuggsidan och varmare och ljusare där solen lyser på den. Sömmen mellan sand och gräs räknas till jordkanten, så det blir ingen ljus gloria.
  - En sval skugga på 30 cm runt hela kanten.
  - En starkare skugga på sidan där solen står bakom kanten. Den är så bred som en 30 cm hög kant kastar vid solens höjd, upp till 0,9 m. Solens riktning kommer från `updateShadowFocus` via `uBkSun`.
- **Sandens form** (djup, kanthöjd) styrs av bunkerverktyget (`applyBunkerPipeline`, `lipHeight`). Det här är bara målningen.
- Testas av `tests/test_bunker_lip.js`.

### Målad sand i bunkern (markshadern i `arcade.html`, PAINTED SAND, 2026-12)
Sanden var en platt, citrongul yta som nästan lyste från tee. Markens extra mättnad (×1,15) och solljuset drog palettens ljusbeige `#e0d8a4` mot gult, och inget var målat i den. Nu ändras bara hur sanden ritas, i toon-världen. Kartans sandfärg, som underlaget läses ur, är orörd.
- **Tonen:** sanden får ingen extra mättnad. En varm sand blir lite mindre gul (86 % mättnad) och lite mörkare (×0,93). Grå och vita sander (snövärldarna, `#cbd5e1`/`#e2e8f0`) och månen behåller sin ton (`sWarm` från palettens rött minus blått).
- **Målade fält:** mjuka partier på 4–10 m i två platta steg, ett varmt ljust (+3 %) och ett svalt skuggat.
- **Krattspår:** rader med ca 28 cm mellanrum som böjer sig långsamt över bunkern (riktningen varierar över ca 40 m och slingrar ±0,5 m). En mörk fåra och en ljus kam i platta steg. Raderna bryts här och där, där krattan lyfts. De syns bara nära kameran och tonas ut innan de kan flimra (pixelstorlek 1,2–4,5 cm). Inga på månen.
- **Korn:** fina ljusa och mörka prickar på nära håll.
- **Skålens relief i platta steg:** `gSandLook` (deklarerad före `map_fragment`) säger åt `GROUND_RELIEF_GLSL` att dela sandens lutning mot solen i steg i stället för en mjuk gradient: ett ljust band (+10 %), en mellanskugga (−10 %) och en djup skugga (−20 %), den svala skuggan blåaktig. Skålen läses som målad, inte som en suddig fläck.
- **Bedömt på referenshål 2** (`VIEWS=bunker,bunkerclose,bunkerhigh,approach REF=REFHOLE2 node tools/reference-hole/shoot.js <mapp> <etikett>`; vyerna `bunker` 14 m från fairwaysidan, `bunkerclose` 5 m och `bunkerhigh` snett uppifrån är nya i `shoot.js`, liksom `VIEWS` för att bara ta vissa vyer). Från inspelet syns bunkrarna fortfarande tydligt, som varm sand i stället för gula fläckar.

### Greenen är underlag för bunkrar och tees (`smart-builder.js` `holdUpperLayersForGreen`, 2026-12)
Bunkrar och tee-rutor sparar marken under sig (`origHeights`) och lägger sin grävning eller sitt plan ovanpå. När greenen görs om skriver `restoreGreenBase` tillbaka sin sparade mark ända ut till 11 m från greenkanten (blandning + 3 m). En bunker inom det avståndet tappade då sin grävning på greenens sida av linjen men behöll den på andra sidan, och det blev en klippa tvärs över sanden.

Nu gör greenen som fairwayn redan gjorde. Varje ändring av greenens höjder (`restoreGreenBase`, `captureGreenSnapshot`, `applyGreenPipeline`) lyfter först av bunkrar och tees (`beginUpperLayerEdit(hole, true)`) och lägger tillbaka dem innan funktionen returnerar (`releaseUpperLayersForGreen`, try/finally i ett omslag runt de tre funktionerna): underlaget fångas från den nya marken och de görs om (`attachUpperLayers`). Inbäddade anrop, som pipelinens egen återställning, delar det yttersta lyftet. Först lades de tillbaka i en mikrouppgift, men då sparade `saveLevel` i samma körning marken utan dem. När en green tas bort gör återställningen själv om bunkrarna (sanden målas igen). Inom lyftet lyfts de då av en gång till, bara höjderna, annars grävdes de två gånger när lyftet släpptes. Det görs bara när en bunker eller tee ligger inom 30 m från greenens ytterpunkter. Under en omankring efter skulptering (`reanchorStudiosAfterSculpt`, `window._studioReanchorDepth`) lyfts inget, för omankringen lyfter och gräver bunkrarna själv. Annars fångade mikrouppgiften den nygrävda marken som underlag och grävde en gång till, så bunkern blev djupare för varje drag. Testas av `tests/test_green_layers.js` (kopplingen och referenshålets mark) och `arcade-smoke` (en bunker 8–16 m från greenen behåller sin grävning utan klippa när greenen får ny lutning, och behåller sitt djup efter tre skulpteringsdrag på greenen).

### Målade stenar och klippa (`tools/rocks/build_toon_rocks.py` → `rocks/toon-*.glb`, 2026-12)
Fyra stenar i den målade stilen, byggda i Blender (`python tools/rocks/build_toon_rocks.py [utmapp] [--kind=stone|boulder|slab|cliff|all]`):

| Nyckel | Vad | Höjd i spelet | Trianglar |
|---|---|---|---|
| `toon_stone` | liten sten med en mindre bredvid | 0,6 m | ca 370 |
| `toon_boulder` | stenblock med två mindre stenar intill, mossa på toppen | 1,5 m | ca 660 |
| `toon_slab` | flat häll med en mindre häll lutad mot sig | 0,85 m | ca 380 |
| `toon_cliff` | klippa: en båge av höga kantiga pelare med nedfallna block vid foten | 7,5 m | ca 1 700 |

**Varianter** (som granens A/B/C): `toon_stone_b` (avlång), `toon_stone_c` (tre i en hög), `toon_boulder_b` (upprätt), `toon_boulder_c` (kluvet), `toon_slab_b` (trappsteg) och `toon_cliff_b` (låg avsats, 13 m lång). Varje variant har en egen form, inte bara andra ytor. När en sten placeras slumpas den eller en av dess varianter fram (`variants` / `variantOf`, `getPlacementParams`), och katalogen visar bara den första.

**Så byggs en sten:**
- Slumpade punkter på en tillplattad boll (pelare för klippan) slås in i sitt konvexa hölje, vilket ger de stora plana ytorna.
- Nästan plana trianglar slås ihop till en yta, och varje kant får en fas (`bevel`, 9 %). Fasen fångar ljuset som en målad kant.
- Varje yta får en ton efter hur den vetter och hur högt den sitter: ljus varm topp, sidor som mörknar nedåt, kall blågrå undersida, ljus kant på faserna, mossa på en del toppar (block och klippa) och en rostvarm yta här och där.
- Tonerna ligger i en liten målad palettbild (4 × 4 rutor, mjuka penseldabbar). Varje yta får en uv-ruta i sin tons ruta, så att färgerna ligger i en textur och inte i vertexfärger (vertexfärger skulle blandas med instansfärgen i `vColor`).
- Platta ytor (`flat shading`), ett material, inget alfa.

**Tuschkontur (2026-12):** som gräset och blommorna har varje sten en mörk kontur. Den är ett skal runt stenen (inverted hull, `add_ink_shell`): varje hörn kopieras och skjuts ut längs sin normal med 1,6 % av stenens största mått (`ROCK_INK`), ytorna vänds inåt, och materialet är enkelsidigt (glTF `doubleSided: false`), så bara skalets bortre sida ritas, som en kant runt siluetten. Skalet går aldrig under stenens fot. Det har ett eget material, `toon_<sort>_ink`, med samma palettbild (tonen `ink`, `#6b685c`: stenens egen gråoliv skugga; spelet skuggar skalet till ca 0,6, så den läses som en mjuk mörk kant. Den var först nästan svart, `#2c2a2e`, och hårdare än trädens kanter; månen `#62636a`). Spelet låter det inte kasta skugga (`makeChunkMesh`: `castShadow` av för material som slutar på `_ink`), annars lade skalets skugga hela stenen i skugga. Det kostar ett ritanrop till per stensort. Klipporna får skalet från höljet före fasningen (`PRE_BEVEL`), annars hade de passerat 3 000 trianglar som glb-check underkänner, så konturen blir lite bredare i de avfasade hörnen där. Stenarna har nu 480–1 312 trianglar (klipporna ca 2 030). Katalogbilderna visar konturen (Cycles döljer baksidor och skalets skugga i shadern). Månens stenar har samma kontur (`--palette=moon`). `?v=4` på filerna.

**I spelet:**
- `keepColors: true` gör att tinten (`PROP_TINT_GLSL`, uniformen `uKeepColors`) lämnar stenens egna färger. Bara stenens egen lilla ton (`propVariation`, nära vit) multipliceras in, så att stenar bredvid varandra skiljer sig lite. Utan flaggan blev mossan höströd och de ljusa ytorna fick kronfärgen.
- `brightness: 0`: den vanliga emissiva extraljusen gjorde stenarna nästan lysande.
- `shadowSide = BackSide`: en sten är en sluten kropp, så baksidorna ritas i skuggkartan. Annars fick de stora plana ytorna ett fint randmönster av egen skugga (shadow acne).
- Bollen studsar på en hård cylinder (`physics: { type: 'cylinder', solid: true }`) som ligger lite innanför stenens fotavtryck. En sten är ingen krona som bollen passerar igenom. `solid: true` gör att träffen från `propHitAt` (prop-collision.js) säger `solid`, och det är så physics.js känner igen ett hårt hinder. Utan flaggan rullade bollen igenom stenen och kaktusarna, och en boll i luften fick ingen studs alls (rättat 2026-12-08).
- Inga grästuvor eller blommor växer inne i en placerad sten (`_rockDiscs` i terrain-shells.js, stenens hårda fotavtryck gånger skalan). Gräset stack annars upp genom en platt häll. När en sten placeras, flyttas eller tas bort byggs gräset om (`rocksChanged`, från `rebuildInstancePool`).
- `tests/test_toon_rocks.js` kontrollerar filerna, registret, cylindern mot fotavtrycket, glb-check som sten och shaderflaggan.

### Toon-stil: mättad tint och ljus i steg
En modell med `style: 'toon'` i registret (den tecknade eken) får alltid två saker:
- **Egen tint:** mellantonen i bilden blir biomens kronfärg, ljusare och mörkare toner skalas därifrån, och färgen dras lite bort från grått (×1,35). Den vanliga tinten (luminans ×1,8) gjorde den målade kronan olivgrå.
- **Ljus i steg:** den upplysta färgen delas i tredjedelar av ytans egen färg (`TOON_LIGHT_GLSL`, före `tonemapping_fragment`, eftersom r128 inte har någon `output_fragment`). Det ger platta band av ljus och skugga. Stegen är hårda, eftersom `fwidth` kräver ett WebGL1-tillägg som bara marken har påslaget.

**Toon är standard** (sedan 2026-12). Hela den upplysta världen får samma steg: marken (`planeMat`) och alla modeller, kort och liggande kort. Undantaget är när spelaren valt realistiskt ljus: `?style=real` eller `window.setToonStyle(false)`, sparas i `golf_style`, och `?style=toon` slår på igen. Tinten ändras bara för modeller märkta toon. Båda styrs av uniforms (`uPropToon` per material, `uToonWorld` delad), så inget kompileras om och kortens gemensamma program (`propCard`) förblir gemensamt.
**Målad mark** (`planeMat`, i markdetaljens block, bara när `uToonWorld` är på): i stället för det fotografiska kornet får marken
- stora mjuka färgfält, skurna i två platta steg (brus i ca 10–25 m skala),
- en långsam glidning mellan varmare och kallare grönt (samma som tuvorna),
- penseldrag på 0,6–1 m i rough nära kameran,
- lite mer mättnad (×1,15).

Hur starkt det blir beror på ytan: mest i rough, mindre i semi-rough, minst på foregreen och sand. Greenen hålls ren och får bara en antydan av fälten. Med markdetaljen av (automatiska nivån 4) blir marken platt. Med `?style=real` kommer det gamla kornet tillbaka.

Vattnet fick den målade stilen i december 2026, se avsnittet "Vattnet" (steg 3).

### Referenshålet och stiljusteringarna (2026-12)
Stilen bedöms på ett fast hål, inte på känsla. `tools/reference-hole/make.js [frö]` bygger ett par 4 (343 m, 4 bunkrar) med byggarens ritningskarta och fast frö (20261206). En tecknad ek står 55 % längs linjen, 16 m från den. Hålet sparas som `reference-hole.json.gz` och serveras lokalt som bana `REFHOLE`. `tools/reference-hole/shoot.js <mapp> [etikett] [extra query]` låser kl. 12, CLEAR, vind 0, grafiknivå (ingen auto, efterbehandling LOW, ingen sparad stil) och spelets markutseende. Den fotograferar från tee, inspel (95 m från flaggan), putt (boll 6 m från hålet), eken från spellinjen och eken från sidan. Den mäter trianglar och ritanrop (snitt per bild över tio bilder: `renderer.info` nollställs annars vid varje render, och sista passet är efterbehandlingen), antal tuvor och blommor, samt bildtid när kameran glider 40 m längs ruffen. Swiftshader: tiderna går bara att jämföra mellan körningar på samma maskin. Nollmätning: tee ca 660 000 trianglar / 91 anrop / 40 000 tuvor, inspel 275 000 / 54, putt 215 000 / 52.
Godkännande: från tee ska fairwaykanten gå att läsa direkt, från inspel ska bunker och flagga framträda, och i puttvyn ska bollen synas tydligt mot greenen. Dis som gör flaggan svårare att se är för starkt.
- **Tecknad luft** (`arcade-scene-engine.js`, `paintedAirOn()`): en himmelskupol (`paintedSkyDome`, r 14 000, följer kameran, ritas först utan djup) går från djupblått överst till ett ljust, svagt varmt band vid horisonten (himlens nedre färg halvvägs mot 236/238/226). Under horisonten har den samma färg som dimman, så marken långt bort smälter in i himlen. Dimman börjar närmare (högst 150 m, slutar vid högst 1 100 m, men aldrig före 1,1 × landskapets radie, så berg syns). Flaggan på 95 m är orörd. Kostar 1 ritanrop. På i den tecknade världen. Av med `?air=0`, `localStorage golf_air = '0'` och i den realistiska stilen. `setToonStyle` kör om `setTimeOfDay`.
- **Lugnare kort gräs** (målad mark): fairway och green får målade klippmönster med drygt halv kontrast (bara ljusheten, mot ytans egen grundfärg), mindre gult (×0,9/0,97/1,06), och fairwayn ingen extra mättnad (×0,95 i stället för ×1,15). Fairwayn hittas med en mjuk vikt mot fairwayfärgen, eftersom de ljusa ränderna annars klassas som foregreen och blir fläckar. Penseldragen i ruffen har halva styrkan.
- **Lugnare tuvor**: tonsteg 0,8–1,22 (var 0,72–1,32), halm 0,45 (var 0,7), kontur ljusare (0,6/0,64/0,52 av färgen), 70 % styrka och kortare räckvidd. Fröställningar (ruta 3) bara i var åttonde tuva i djupruffen och inga i ruffen.
- **Referenshål 2 med terräng** (`make.js 20261206 shaped` → `reference-hole-2.json.gz`, bana `REFHOLE2`; fotograferas med `REF=REFHOLE2 node tools/reference-hole/shoot.js ...`). Samma plan som kontrollhålet (343 m, par 4). Marken formas efter att byggaren valt plats men före bygget, som en mjuk höjd ovanpå den som finns: tee på en höjd (+5,8 m) som ser ner i landningsområdet (≈0 m), fairwayn i en grund dal med högre bank på ena sidan och en ås som buktar in vid landningszonen, greenen upphöjd (+2,8 m) med en kulle bakom (+5 m), mjuka kullar mot kanterna. Efter bygget får greenen en riktig tvärlutning (`greenData.tiltToFlag = false`, `tiltAngle`, 2,5 %, kontur MED och `applyGreenPipeline`; blåkopians bygge läser inte Green Studios reglage, och lutningen följer annars flaggan). Varje bunkers bortre halva i spelriktningen lyfts upp till 1,3 m, så att sanden syns som en vägg från fairwayn och inte som ett streck. Lyftet görs med bunkrar och tees avlyfta (`beginUpperLayerEdit` / `endUpperLayerEdit`). Hålet byggdes om 2026-12-07 med samma frö och samma layout, eftersom det första bygget lyfte marken med bunkrarna kvar. Då saknade deras sparade underlag banken, och när greenen gjordes om blev det en 0,7 m klippa tvärs över bunkern närmast greenen. `tests/test_green_layers.js` kontrollerar att höjdkartan inte har någon klippa. 28 ekar i grupper på olika avstånd med luckor, två grupper bakom greenen med flaggan i luckan. Byggarens plats beror på timing trots fast frö: kör om tills teen hamnar på (37, 206), samma som hål 1. Sparad bana: 3,9 MB, eftersom höjdkartan inte är platt.
- **Markens relief i toonljuset** (`planeMat`, `GROUND_RELIEF_GLSL` efter ljusstegen): stegen rundar bort svaga lutningar, så en green på 2–3 % såg plan ut. Efter steget ljusas eller mörkas marken efter hur mycket mer eller mindre den vetter mot solen än plan mark (världsnormal `vTerrN` från vertexshadern, solens riktning omräknad från vy till värld), ×6,5, −25 % till +14 %. Greenens lutning och fairwayns kullar går att ana. Prövad med solen från motsatt sida på båda referenshålen: kullarna får form, och den platta fairwayn blir varken fläckig eller självlysande.
- **Ljushierarki** (`TOON_LIGHT_GLSL`, A/B på hål 2): marken (`#define TOON_GROUND` i `planeMat`) har inget topsteg, eftersom en sluttning mot solen annars blev självlysande. Reliefen formar den, med −25 % till +14 % (mindre ljus än skugga). Objekt har topsteget 1,2 (var 1,33), så att en krona i full sol blir grön och inte lime. Mellan 120 och 380 m från kameran försvinner topsteget, och färgen blir lite gråare, svalare och mörkare mot horisonten (`tFar`). Trädraden slutar då lysa, och greenen och flaggan drar blicken först. Kronorna nära greenen (under 120 m) är orörda. Den målade markens stora färgfält har halv styrka på fairwayn, eftersom ett ljust fält på en ljus klipprand såg ut som en lysande fläck.
- **Spelkamerorna i `shoot.js`**: `teegame` är spelets utslagskamera (5 m bakom bollen på gul tee, 2 m över den, mot hålets siktpunkt, `CAM.AIM_*`). Den visar tee-rutan och landningszonen bättre än den gamla `tee`-vyn, som stod nere i ruffen bakom rutan. `puttgame` är spelets puttkamera (2,5 m bakom, 0,4 m upp). `puttcross` och `puttcross_grid` visar en 6 m putt tvärs över lutningen utan och med rutnätet (`cycleGreenSlopeMode`). `SUN=flip` speglar solens riktning för att pröva reliefen från andra hållet.
- **Puttrutnätets pärlor** är 2,8 cm och ljust himmelsblå (var 4 cm och vita). Nära kameran var de större än bollen och hade samma färg, så bollen försvann bland dem.
- **Blåkopians green lutar nu**: greenen byggs före tees och flagga, så lutningen (Green Studios reglage, 2 % som standard) hade ingen riktning, och greenen blev plan trots `tiltPct` 0,02. `hole-generator.js` ger den byggarens egen reserv (uppåt bort från tee, `tiltAngle`) och bygger om den innan bunkrarna skärs. Reglaget i det vanliga flödet fungerade redan (0,5 % → 0,5 %, 4 % → 4,0 %). Röktestet `smoke:builder` mäter lutningen på varje byggd green.
- **Greener genom spara och ladda om** (`tools/reference-hole/greens-reload.js`): Blåkopia och Slumpa hål byggs, sparas som utkast och laddas om både för redigering och för spel. Greenen lutar 2 %, helt uppåt bort från tee, före och efter, och höjderna är desamma. En 5 m putt tvärs lutningen (`puttBreakPath`) går i och buktar ut åt den högre sidan, alltså bryter bollen nedåt. REFHOLE, sparad före lagningen med `tiltPct` 2 % men plan mark, förblir plan vid vanlig laddning (höjdkartan sparas, inget byggs om). REFHOLE2 behåller sina 1,7 %. `tiltAngle` sparas inte: redigeras greenen efter omladdning används Green Studios vanliga riktning (mot flaggan, eller mot siktpunkten när flaggan står i mitten). Den lutar också uppåt bort från tee, provat på en blåkopiegreen.
- **Färgerna styr underlaget, looken gör det inte**: läget, klubbvalet, hindren och bollfysiken läser målarkartans pixel (4096², `pCtx`) och tar närmaste palettfärg (`arcade-surface.js`, med banans sparade palett `theme_data.config`). Markens shader och tuvorna gissar underlaget på samma sätt, men bara för att rita. Den målade stilen ändrar enbart hur kartan ritas: ljus, ton, fält, relief, tuvor och träd. Regel: ett nytt utseende görs i shadern, tuvorna eller träden, aldrig genom att måla in det i kartan (blandpixlar flyttar spelgränsen) och aldrig genom att ändra en palettfärg (befintliga banor är målade med den gamla). Ska ytorna se helt annorlunda ut får shadern en egen visningsfärg per underlag, medan kartans färger ligger fast som nycklar. Vakter: röktestet läser underlaget över ett byggt hål med stilen på och av och kräver samma underlag i varje punkt. `test_biome_palettes.js` kräver att varje palettfärg läses tillbaka som sitt eget underlag och att inga två ligger inom målarfärgens tolerans. MOON hade fairwayn i waste-färgen, så hela fairwayn spelades som waste; fairwayn är nu ljusare (`#7c8798`). Redan sparade MOON-banor har sin gamla palett och sina pixlar kvar och spelar som förut, och en databasrad för MOON går före den inbyggda paletten. DESERT_SUNSET och DESERT_AUTUMN hade waste i ruffens färg, så ruffen spelades som waste. Waste är nu brun sten (`#8a5a3c`), och ruffen behåller sin färg, eftersom `recolorTerrain` känner igen världen på ruffens färg. Sparade banor med de gamla färgerna spelar som förut.
- **Tecknad björk och gran** (`build_hybrid_tree.py --species=toonbirch|toonspruce` → `trees/toon-birch.glb`, `trees/toon-spruce.glb`, `ASSET_REGISTRY.toon_birch` / `toon_spruce`, `style: 'toon'`, `autoVeg: false`): samma recept som den tecknade eken (`painted_clump`: penseldrag i tre platta toner med ljus uppifrån, renderade utan ljus, taggig kant, några konturerade blad). Björken: björkens stam och grenar med hängande klumpar, lite olivgröna (inte lime mot ruffen), vit bark med kraftiga svarta streck. Granen: rak stam med 32 kransar av hängande grenar (40° nertill, 26° upptill, så att ingen gren ses från kanten), varje gren ett mörkt blågrönt kort, brett vid stammen och spetsigt ute, nålarna som fiskbensmönster. Stammen slutar på 8 m: högre upp är grenarna korta, och den syntes som en rödbrun pinne och prickar mellan dem. Toppen är tre korsade, upprätta grenkort. 1 900 respektive 3 100 trianglar. De står bara där man placerar dem, inte i den automatiska skogen.
- **Tre granar** (`--species=toonspruce|toonspruceb|toonsprucec` → `trees/toon-spruce.glb`, `toon-spruce-b.glb`, `toon-spruce-c.glb`; formerna i `SPRUCE_VAR` i byggskriptet): A tät och jämn (15 m), B högre och smal (16,5 m), glesare, med fyra saknade kransar i mitten (aldrig två intill varandra, och inte högt upp där en lucka lämnade toppen svävande) och längre grenar åt ena sidan, C äldre och bred (13,5 m), tunnare upptill, med böjd och kluven topp. Samma målade grenbild och bark. B och C har `variantOf: 'toon_spruce'` och syns inte i katalogen; A har `variants: ['toon_spruce_b', 'toon_spruce_c']`, och `getPlacementParams` (arcade-library.js) slumpar en av de tre när granen placeras. Det sparade trädet behåller sin variant, så banan ser likadan ut nästa gång. Varje variant ritas för sig per ruta, så en granskog med alla tre kan få upp till tre ritningar i stället för en. Kontroll: catalog-smoke ("the spruce: one card …") och `tests/test_hybrid_tree.js` (hitbox, under marken, storlek).
- **Variation mellan målade träd** (`propVariation(t)` i arcade.html, bara registerposter med `style: 'toon'`): varje träd får utifrån sin plats (samma varje gång) höjd ±11 %, bredd ±9 %, en lutning på 1–3° åt något håll och en egen ton: ljushet 0,93–1,03 och en lätt dragning mot oliv eller blågrönt. Gäller modellen och korten på avstånd (korten får samma höjd och bredd). Tonen läggs i `instanceColor` och multipliceras in i shadern (`PROP_TINT_GLSL`, grenen för toon med nästan vit färg), så att kronans målade toner finns kvar; den vanliga färgningen (färg ur luminans) skulle göra dem grå. En egen färg på trädet eller biomens palett går före. Bara utseendet: platsen, fysiken och underlaget är orörda, och det kostar inga fler ritningar. `window.propVariationOff = true` och `PlacedObjects.rebuild(typ)` stänger av för jämförelse.
- **Låst referens inför telefonmätningen**: ljushierarki B (ovan) och spelets utslagskamera (`teegame`) är referensen. Inga breda grafikändringar förrän telefonen mätts.
- **Kameratur för telefon** (`perf-tour.js`, `?perftour=1`): `arcade.html?autorun=setup&course=REFHOLE2&perftour=1&perfq=2`. Referenshålen läses från filerna i `tools/reference-hole/` (`ArcadeAPI.loadCourse`, aldrig sparade tillbaka). Efter 8 s står kameran 3 s på tee och glider sedan tre varv längs ruffen (40 m på 6 s, 22 m från linjen). Under turen är gränssnittet dolt och den automatiska grafiknivån stilla. `perfq` väljer nivå, och båda hålen bör mätas på samma. Ett kort visar median, p95, värsta och andel bilder över 33 och 50 ms, trianglar och anrop, tuvor, pixelratio och canvas, med en kopieringsknapp. `&perfseq=1` kör hål 1 → hål 2 → hål 1 i ett svep (sidan laddar nästa hål själv, resultaten sparas i `localStorage golf_perf_seq`, sista kortet listar alla tre), så att det syns om telefonen blir långsammare när den blivit varm (kortets grafiknivå, pixelratio, canvas och tuvor läses innan den tidigare nivån läggs tillbaka, så de är de som bildtiderna mättes med): `arcade.html?autorun=setup&course=REFHOLE&perftour=1&perfq=2&perfseq=1`.
- **Skugga och kronljus** (`TOON_LIGHT_GLSL`): skuggsteget är 0,6 av färgen med en svag himmelsblå ton (var 0,34 och neutralt, nästan svartgrönt under eken). Tecknade modeller (`uPropToon`) får lite omslutande ljus (×1,15 + 0,12), så att en krona av många bladkort delas i stora ljusa ytor. Ekens form är oförändrad: kronan skiljer sig från marken från tee, inspel och sidan.

## Dialoger i #ui-layer tar emot klick själva
`#ui-layer` har `pointer-events: none`, och barn ärver det. En helskärmsdialog som ligger i den måste ha `pointer-events: auto` på sig själv, annars faller klicken igenom till canvasen och knapparna är döda. Det drabbade vattenhindrets dialog (`#penalty-decision-modal`, REHIT / LATERAL DROP) och publiceringsgalleriet (`#gallery-modal`). Röktestet kontrollerar att knapparna i båda nås av `elementFromPoint`.

## Säsong och väder (new_course.html -> bygget) (2026-10)
Steg 3 på nysidan ("Säsong & atmosfär") väljer **biom**, inte väder: `GLOBAL`, `AUTUMN`, `WINTER`, `DESERT`, `DESERT_AUTUMN`, `DESERT_WINTER` skickas som `season`/`biome`, bygget läser `season` som biom (`arcade-load.js`) och `changeBiome` byter palett, trädfärg, partiklar (`ParticleEngine.activateBiome`), 3D-löv (bara `AUTUMN`) och ljudmiljö. Väder är ett eget lager (`ParticleEngine.setWeather`: CLEAR, OVERCAST, DRIZZLE, RAIN, STORM, FOG) som väljs i byggaren och sparas som `theme_data.weatherMode`; det börjar alltid som CLEAR. Winter ritar inga regnstrimmor (bara dimman och mörkret).
`activateBiome` letar först exakt träff, sedan `DESERT*` -> sanddamm (ökenhöst och ökenvinter fick förut löv respektive snö av namnmatchningen), sedan delsträng. `OVERCAST` har ett eget preset (dimma x1,1, ljus x0,85, inga partiklar) i stället för `null`, som var samma sak som CLEAR. Smoke-testet "seasons and weather" kontrollerar båda.
Känt och inte åtgärdat: `changeBiome` anropar `window.applySnowLayer`, men funktionen finns bara som `terrainAutoPaint.applySnowLayer`, så snölagret på marken läggs aldrig på i Winter. Det är med flit inte kopplat: `removeSnowLayer` återställer hela canvasen från en ögonblicksbild och skulle radera målning som gjorts efter snön. Väderljusets dämpning börjar från ljuset för aktuell timme (`_applyWeatherAtmosphere` kör `setTimeOfDay` först), men skrivs över när tiden på dygnet ändras efteråt (dimman består), och tiden på dygnet sparas inte i banan.

## Varmt solljus (2026-10)
Dagsljuset har en svag gul ton i sommarvärldarna så att samma palett läses som friskare och mer lime (bildreferens: ytorna är 15-25° gulare än paletten). Paletten och därmed ytdetekteringen och gräsmaskerna är orörda; det är ljusets färg som ändras. `arcade-scene-engine.js`: `SUN_TINT` (sol 255/238/200, omgivningsljus 255/249/232) multipliceras in i `setTimeOfDay`, viktat med `getSunWarmth()` (biomen: GLOBAL 1, AUTUMN och DESERT 0,5, DESERT_AUTUMN och det gamla namnet DESERT_SUNSET 0,3, allt annat 0, alltså Vinter och Månen vita) och med solens styrka (1 vid middagssolens `dirInt`, 0 vid nattens: nattpresetens ljus är inte 0, så styrkan mäts från den golvnivån och nattens blå månljus blir exakt oförändrat). `refreshSunLight()` flyttar bara ljusfärgerna (inte himmel, dimma eller styrka) och körs av `changeBiome` och när en sparad bana läser sin biom. Mätt i en render: fairway går från nyans 95° till 88° (`#85C557` till `#85BB49`), himlen (en gradient) påverkas inte. Vill man ha mer eller mindre: ändra `SUN_TINT`. Smoke-testet "warm sun" kontrollerar sommar, vinter, byte av biom och natt.

## Sommarpaletten (GLOBAL) (2026-10)
Green `#8ACF72`, Foregreen `#9ACB67`, Fairway `#79B84F`, Semi-rough `#659A3F`, Rough `#4C7D32`, Deep rough `#315B2B` (tee oförändrad `#7cb54c`). Avstånden mellan grannfärgerna är 20, 45, 39, 40 och 44 (förut 20, 21, 39, 53, 55) och ljusstegen är jämnare. Palettens enda riktiga källa är `arcade-biomes.js` (`CLOUD_BIOMES.GLOBAL`) och startvärdet `CURRENT_BIOME_CONFIG` i `arcade.html`; resten (reservvärden efter `||`, swatcharna i menyerna, adminsidans färgväljare) har samma värden. **Databasens `biomes`-tabell skriver över de inbyggda paletterna** (`fetchCloudBiomes`): finns en GLOBAL-rad där gäller den, och den måste uppdateras på adminsidan. Sparade banor bär sin egen palett i `theme_data.config` och behåller sina färger. Smoke-testets fasta green-färg byttes mot banans egen (`CURRENT_BIOME_CONFIG.greenColor`).

## Adminsidans teman och databasrader (2026-10)
`window.BUILTIN_BIOMES` (`arcade-biomes.js`) är en kopia av de inbyggda paletterna. En rad i databasens `biomes`-tabell ersätter hela paletten (`fetchCloudBiomes`), och adminsidan sparade förut bara 12 av de 14 färgerna (inte `oceanColor` och `horizonColor`), så `changeBiome` tog de saknade från biomen som var aktiv innan: horisonten och havet från Höst låg kvar efter ett byte tillbaka till Sommar. Nu fyller `changeBiome` i det raden saknar från den inbyggda paletten med samma namn. Adminsidan (`admin_assets.html`) laddar `arcade-biomes.js`, visar den inbyggda paletten för en biom som inte har någon rad (förut sommarens färger, som en Spara kunde skriva över t.ex. Höst med), har väljare för hav och horisont, sparar nycklar den inte redigerar oförändrade, och temalistan har `WINTER`, `DESERT_AUTUMN` och `DESERT_WINTER` (spelet och nysidan använder dem; `SNOW` är kvar som gammalt namn). `tests/test_biome_palettes.js` (körs av `npm test`) låser att adminsidan har en väljare per färg som börjar på GLOBAL och att listan har spelets id; smoke-testet "biome rows" kontrollerar läckan.

## GLB-kontroll (glb-check.js)

Läser en `.glb` utan beroenden och säger vad modellen kostar i spelet. Samma modul används på två ställen:
- **Kommandorad:** `node tools/check-glb.js [--kind tree|plant|rock|landscape|prop] [--instances N] [--json] fil.glb|mapp ...` (exitkod 1 om någon modell får FEL, så den kan stå i ett batch-skript efter Meshy-exporten).
- **Texturminne per biom:** `GlbCheck.check(...).facts.gpuMB` är de utpackade texturerna (bredd x höjd x 4 byte x 1,34 för mipmaps) som spelet faktiskt laddar upp. Admin sparar värdet i tillgångens `config.gpuMB`, och biomstapeln i biblioteket summerar Global + vald biom mot `GlbCheck.TOTAL_GPU_BUDGET_MB` (128 MB, ett förslag som inte är uppmätt på en telefon). Modeller sparade före ändringen saknar värdet och räknas som okända (en rad under stapeln säger hur många).
- **Admin (`admin_assets.html`):** rapportpanelen under filväljaren. Underkategorin (`KIND_OF_SUBCAT`: TREES→tree, PLANTS→plant, ROCKS→rock, LANDSCAPE→landscape, BLOCKS→prop) väljer budget; vid FEL frågar "Publicera"-knappen först. Webbläsaren avkodar texturerna (`sampleImage`) så färgkontrollen också körs; i Node hoppas den över.

Måtten följer `arcade.html`: spelet skalar på höjd, centrerar i x/z och sätter basen på marken (så pivot och skala är inga fel), varje mesh blir en `InstancedMesh` utan frustum-culling (trianglar x utplacerade exemplar är den verkliga kostnaden), metall/råhets-kartor kastas bort, Meshopt och KTX2 finns inte (FEL om de krävs), och färgskuggaren delar texlarna i lövverk/stam/snö. Budgetarna i `PROFILES` är förslag, justera dem där. Trianglar, hörn och mått är verifierade mot three.js GLTFLoader för de fyra modellerna i repot. Test: `tests/test_glb_check.js`.

## Träffyta anpassad efter modellen (hitbox-fit.js, prop-collision.js)

Förut hade ett träd en stamradie och en kronradie, för hand i admin. Nu kan en tillgång ha fysiken `type: "profile"`: modellen delas i 12 höjdskikt och varje skikt är den minsta cirkel som rymmer modellen i skiktet (radie `r` runt `cx, cz`), så en kon, ett paraply eller en krona som hänger åt ena hållet följs. Dessutom en stam (`trunk`: radie, mitt, höjd): en hård cylinder som bollen studsar mot. Alla mått är i meter för modellen i skala 1, i samma ram som spelet placerar modellen i (skalad till `targetHeight`, centrerad i x och z på boxens mitt, basen på marken); ett utplacerat objekt är den ramen gånger sin skala, vriden runt y med sin rotation (lutning och roll följs inte).

- **`hitbox-fit.js`** (Node och webbläsare): `fit(mesh, {targetHeight, bbox})` klipper varje triangel mot varje skikt den går genom (så en stor plan facett räknas i alla skikt), tar minsta omslutande cirkel per skikt (Welzl på konvexa höljet) och hittar stammen: de smala skikten (under 40 % av det bredaste, aldrig högre än 60 % av höjden) från marken, med medianen av deras radier. Utan tydlig stam (kon, buske) blir stammen en gissad stav (12 % av största radien, 40 % av höjden, `guessed: true`). `hit(profil, skala, rot, ox, oz, bx, bz, z)` ger `null`, `TRUNK` (med normal och säker plats) eller `CANOPY` (kronan: ovanför stammens topp, inom skiktets cirkel). `scale(profil, k)` skalar alla mått.
- **`prop-collision.js`**: `window.propHitAt(obj, x, z, höjd)`, testet som skottfysiken (`checkCollisionCallback` i arcade.html) ropar för varje utplacerat objekt. Sfär, cylinder och träd (en stam + en krona) är oförändrade; `profile` använder hitbox-fit.js och ger samma svar (`part: 'TRUNK'` med `n` och `safePos`, eller `part: 'CANOPY'`).
- **Adminsidan:** formen "Profile (fitted to the model)", knappen "Fit collision shape to the model" och en automatisk anpassning när en ny GLB laddas upp som TREES. Trådramen visar skikten (röda) och stammen (gula). Profilen sparas i unit-höjd i minnet och skalas till `targetHeight` vid ritning och vid publicering; en sparad profil läses tillbaka när tillgången öppnas. Spelet skalar profilen vid "Spara som standard" (`savePropAsDefault`). `hole-generator.js` räknar profilens stam som fotavtrycket, som för ett träd.
- **Kommandorad:** `node tools/fit-hitbox.js [--height 15] [--json] fil.glb` skriver ut profilen (`tools/glb-mesh.js` läser trianglarna ur GLB:n; inte för Draco).
- **Test:** `tests/test_hitbox_fit.js` (syntetiska träd, rotation mot three.js, skala, modellerna i repot, propHitAt) och en rökkontroll i `tests/smoke/arcade-smoke.js` som skjuter in i en profilstam med den riktiga skottfysiken.

Begränsningar: en cirkel per skikt, så en lång ensidig krona blir en stor cirkel (nästa steg vore en ellips eller kontur per skikt); kronan saktar ner bollen via den befintliga `CANOPY`-grenen i `physics.js`, som reagerar på delen (`part`) och alltså gäller alla träd, även egna tillgångar.

## Putt-fysiken (physics.js)

- **Rullmotstånd:** på green en konstant retardation från stimp (Werner & Greig, `greenMu`: 0,056 vid stimp 10 = 0,55 m/s²). En putt med 1,83 m/s rullar stimp fot. Greenen har ingen grain (borttagen 2026-11: en osynlig kraft ur bollens läge, 0,03 m/s² vid stimp 10, som inte gick att läsa av).
- **Lutning:** en rullande boll får `ROLLING_SLOPE_FACTOR` = 5/7 av tyngden längs lutningen (en del av energin går åt till att snurra bollen); en glidande boll (skid) får full tyngd. Bollen blir liggande på lutningar under mu / (5/7), ca 7,8 % på green vid stimp 10. Bryt, brytlinje och sikteslinje går alla genom samma fysik, så de ändras tillsammans.
- **Hålet:** radie 54 mm. En boll fångas om farten är högst `1,63 - 0,7 * (linjens avstånd från mitten / radien)` m/s. En boll som går över gränsen men högst 2,2 m/s och mer än 30 % av radien från mitten kantar hålet: den böjer av 10 + 35 * (avstånd/radie) grader bort från mitten, behåller 75 % av farten och läggs direkt över hålet så att den inte fångas igen. Snabbare bollar går över.
- Testerna: `tests/test_putt.js` (sträckor), `tests/test_putt_break.js` (bryt mot en oberoende integration av en rullande boll, kantning och fångst).

## Bollens spårlinje (tracer)

- `arcade.html` (flygloopen) skriver en punkt per fysiktick (5 ms) till `tracerPositions`/`tracerColors` (högst 6 000 punkter; simuleringen stannar efter 25 s, alltså 5 000). Färgbufferten är rgba (4 per punkt) så att en stil kan tona ut svansen med vertex-alfa.
- Bollen interpoleras mellan två tick, de skrivna punkterna är hela tick: därför ritas en extra punkt på bollens exakta plats i varje bild (aldrig sparad), annars släpar linjen upp till farten x 5 ms efter (37 cm vid 75 m/s).
- `arcade-tracer-engine.js`: fade efter landning följer klocktid (`TRACER_FADE_DURATION_MS` = 3 000 ms, oberoende av bildhastighet), och Phantom tonar ut mot svansen (`applyTracerTailFade`: alfa 1 vid bollen, 0,08 vid 3 s ålder).
- `tests/test_tracer.js` testar fade-tiden och svansen.

## Sikte i game mode (2026-10)
- Siktet är `window.aimTarget`; slaget går längs boll → aimTarget (`executeArcadeShot`, `atan2(dX, -dZ)`). Matten (bäring, vridning, när ett handsatt sikte behålls, tap vs drag) ligger i `arcade-aim.js` (`window.AimMath`, testad i `tests/test_aim.js`).
- Man siktar genom att **trycka på marken i 3D-vyn** (kort tryck utan drag; drag är kamera), på minimapen, med **piltangenter** (±1°, Shift ±5°) eller AIM-knapparna ◀ ▶ till vänster. **F** / ⚑ Flag sätter siktet på flaggan (på rangen rakt fram).
- Ett handsatt sikte (`window.aimManual`) ligger kvar efter slaget så länge det är minst 10 m bort och på flaggans sida om bollen (`resetAimTarget(true)`); ny spelare, nytt hål, mulligan och drop nollställer det alltid.
- Målmarkör (ring + stolpe) och streckad siktlinje ritas varje bildruta; minimapens "x° RIGHT/LEFT" och AIM-panelen visar vridningen bort från flaggan.
- **Puttläsning i siktskylten** (puttläge, `arcade-green-viz.js`): `puttRead(boll, hål)` läser den raka linjen boll → hål med bollens lutning (`terrainSlopeAt`): snittlutning tvärs (åt vilket håll putten bryter, "höger" sett från bollen mot hålet), lutning längs (uppför/nedför), höjdskillnad och var sidlutningen är störst. `puttReadLines` gör skyltens rader: "Bryter höger → 2.9 %", "Uppför 0.8 %" / "Plant", och "Mest bryt 1.5 m före hålet (3.0 %)" (bara när det är minst 0,5 procentenheter brantare än snittet) och på putthjälp Full "Sikta 83 cm vänster" (`puttAimOffsetM`: fysiklinjens sikte, bara när `_breakLineInfo` gäller samma boll och hål; + är höger). Skyltens höjdrad visar i puttläge höjden mark till mark boll → hål i cm (samma tal som läsningen). Putthjälp Ingen: ingen läsning. Ingen bagklubba i puttläge. Test: `tests/test_putt_read.js`.
- **Flaggplacering** (`arcade-green-viz.js`): `pinSlopeCheck(hole)` mäter lutningen (bollens, `terrainSlopeAt`) vid flaggan och på två ringar runt den (0,5 och 1 m, 8 riktningar): OK upp till 3 %, brant över 3 %, "bollen stannar inte" från gränsen vid aktuell stimp (`restSlopeLimits`). Green Studio visar raden överst (`gs-pin-check`, fylls i `syncUIValues`, alltså efter varje ändring), och `warnPinSlope` ger en varning när en flagga sätts med hålverktyget eller flyttas i Smart Builder till en brant plats. Obs: svårighetsgraderna lägger vågor ovanpå lutningen (Svår: upp till ca 6 % extra), så "Svår (4 %)" kan ge 7–8 % vid flaggan.
- **Putt-sikte på greenen:** i puttläge (`isPuttingMode`) kan siktmarkören **dras** direkt längs greenen (tryck på markören, dra; trycket startar bara på markören så drag annars är kamera, `window._aimDragging` stänger av orbit). Tap fungerar också (minsta avstånd 0,25 m mot 1,5 m i vanligt slag). Break-linjen (`puttPathForAim`, assist FULL) räknas om live mot siktet; SLOPE/OFF visar ingen linje. Siktet är bara **riktning** – puttens tempo är alltid mot hålet (`aimDistanceM` i puttläge), samma tempo som linjen ritas med, så man kan sikta på höga sidan av en breaking-putt.

## Slagplan i siktbrickan (2026-10)
- Brickan vid siktpunkten visar klubb och kraft som når siktet, carry/total, vindens och terrängens effekt (+ hjälper, − stjälper) och "plays X" (den platta, vindstilla distans slaget är värt). `updateShotPlan` i `arcade.html` kör samma fysik som slaget (`simulateFlight`, riktig terräng och vind, perfekt träff, utan träd) och söker kraften i `arcade-shot-plan.js` (`powerFor`, `pickClub`, `describe`). Ca 8–23 korta flygningar, 40–90 ms, körs först när siktet legat stilla 220 ms (vinddrift räknas om högst var 2:a sekund).
- Klubbval: den kortaste klubb som klarar slaget på högst 97 % kraft; den klubb som föreslogs sist behålls medan den behöver 60–97 %. Förslaget utgår från siktpunkten, inte flaggan. Putt/greenen och ≤ 9 m har egen hjälp och ingen plan.
- Spelarens eget klubbval (klubbknapparna) står kvar till nästa slag (`SwingEngine.newShot`); förut ångrades det direkt av förslaget (`selectClub` → `updateSwingInfoBar`). Förhandsvisningen är approximativ: vinden som blåser nu, inga träd, ingen slumpad flyer.

## Flygkamera (2026-10)
- Efter ett slag regisseras kameran av `arcade-flight-cam.js` (`FlightCam`) i stället för att jaga bollen: hela flygbanan är känd i förväg, så kameran får en plan. **Tee-kamera** (positionen står still, bara panorering/tiltning/zoom, en snabb inzoomning vid träffen, synfältet 60° → ca 18°) tills apex; **överlämning** längs en båge från apex till en **landningsvy** (bakom, ovanför och lite vid sidan av landningspunkten) som nås före landningen; efter landning följer kameran bollen med samma förskjutning. Allt går på tid (bildruteoberoende, kritiskt dämpade fjädrar), inte på per-bildruta-lerp.
- **Slow motion** (0,4×) runt landningen av fulla slag (`speedAt`, ca 0,5 s extra), via uppspelningshastigheten i flygloopen. Putt och rullande slag (`profile` = ground) behåller den gamla jaktkameran; chip/korta slag får en närmare landningsvy utan slow motion.
- En **glödande punkt** (`_ballBeacon`, fast storlek på skärmen) visar bollen från tee där den riktiga bollen är under en pixel; den tonas bort när bollen är stor nog.
- Efter flygningen: en resultatpaus (600 ms), siktblicken glider till siktpunkten (förut hopp) och linsen går tillbaka till 60°. Gäller bara AUTO-kameran; FREE-kameran är orörd.
- `tests/test_flight_cam.js` mäter bl.a. att bollen är i bild ≥ 98 % av bildrutorna, vinkelhastighet ≤ 3 rad/s, samma resultat vid 30/60/144 fps, kamerahöjd över marken.
- **Etapp 2:** fyra slagtyper (`profile`): ground (putt/rollare, gamla kameran), short (chip/pitch, närmare vy, lätt zoom, ingen slow motion), approach (35–140 m, slow motion 0,35×) och long (drivar, 0,45×, bredare båge, zoom ner mot 17°). Kameran håller sig över träd längs flygningen (`buildCameraObstacles` ger upprätta cylindrar `{x, z, r, top}`; bågen får en mjuk lyftning och kameran ligger minst 1,8 m över toppen). Vid approach hålls pinnen i bild efter landning (blicken delvis mot pinnen, något vidare lins). **Hoppa över:** tryck på bilden eller Space/Enter/Esc (`skipFlight`, inte de första 500 ms) lägger bollen i slutet av banan; en liten "TAP TO SKIP"-text visas under flygningen.

## Valideringsbanken för bollfysiken (2026-11)
Steg 2 av datakvaliteten för träning: ett sätt att mäta hur långt `physics.js` ligger från verkliga slag, per klubba och bollfart, innan fysiken byggs om. Detta är något annat än "Fysiklabbet" (inmatning med siffror).
- **`physics-validation/references/`:**
  - `trackman-pga-2024.json`: TrackMans PGA-tabell, alla tolv klubbor (driver till PW), kontrollerad.
  - `trackman-lpga.json`: TrackMans LPGA-tabell, elva klubbor, i meter som tryckt (`carryM`, `apexM`); `loadBank` räknar om till yards. Kontrollerad (skärmdump från användaren). Den ersätter `lpga-2014.json`, en driverrad ur minnet som tabellen inte bekräftar. Förhållandena står inte i tabellen och antas vara PGA-tabellens (25 °C, havsnivå).
  - `shots/*.csv`: slagpar från launch monitorernas egna appar (utgångsvärden och deras egen carry). Mappen är tom tills riktiga exporter finns.
- **`physics-validation/validate.js`:**
  - **CSV-import:** rubriker känns igen i flera former, med enheter i rubriken eller på en egen rad, semikolon och decimalkomma, backspinn och sidospinn räknas om till totalspinn, och en sidofil `<fil>.json` kan ange `columns`, `units` och `conditions`.
  - **Vad som avvisas eller hoppas över:** spelets egen export (`carry_from` = `physics`) avvisas, och slag utan spinn hoppas över.
  - **Fysiken:** varje rad körs i vindstilla på plan fairway i radens förhållanden.
  - **Mätningen:** felmått per klubbgrupp och fartband (medianfel, bias, p90), och en uppdelning i kalibrering och test (cirka 70/30, FNV-hash av radens id).
- **Målen** gäller bara kontrollerade slagpar i testmängden: fullslag 1,5 m, wedgar 20–100 m 1 m, landning 1,5°. Tour-snitt räknas inte, eftersom snittslagets carry inte är snittets carry.
- **Spärren:** `physics-validation/baseline.json` innehåller dagens fel för tabellraderna. `tests/test_physics_validation.js` misslyckas om en rad blir mer än 0,5 yd eller 0,5° sämre, eller om `docs/physics-validation-report.md` inte är aktuell. Efter en avsiktlig ändring av fysiken körs `node tools/physics-validation.js --update-baseline --write` (eller `npm run physics:validate`).
- **Det banken saknar:** slagpar. PGA-tabellen har alla tolv klubbor, driver till PW (TrackMans egen tabell, skärmdump från användaren). Se `physics-validation/README.md`.

## Flight V2: inpassning med korsvalidering (2026-11)
- **Verktyget:** `tools/physics-fit.js` byter ut luftkoefficienterna i en kopia av `physics.js` i minnet och skriver aldrig filen. Form A med dagens värden ger exakt samma flykt som spelet, vilket `tests/test_physics_fit.js` kontrollerar.
- **Former:**
  - A är dagens form.
  - B har ett lyft som planar ut mjukt, och luftmotstånd med en S- och en S²-term.
  - C är som B, med ett spinnavtagande som växer med farten.
- **Kommandon:** `show` visar felen per rad. `fit` passar in en form. `cv` kör korsvalidering med 6 vikningar, där 2 rader hålls utanför i varje. `sweep` jämför dagens fysik med en inpassning, från chippar på 20 mph till drivers på 185 mph, och kontrollerar att carry alltid växer med bollfarten.
- **Den första analysen** finns i `docs/flight-v2-analysis.md`. De nya formerna är bättre inne i TrackMan-tabellen (medianfelet på carry går från 4,5 till cirka 3 yd för utanförhållna rader) men sämre vid kanten (en utanförhållen driver hamnar 16–26 yd för kort). Varje vikning startar från formens egna startvärden, och en form vars luftmotstånd faller med spinn avvisas. Med LPGA-tabellen (23 rader) är form B bäst i median (2,5 yd mot 3,4 i dag), men en utanförhållen PGA-driver hamnar 17 yd för kort. Dagens fysik behålls. Därför är `physics.js` inte ändrad. Analysen listar också kriterierna för en ändring och vilka data som behövs.

## Launch monitor-data: saknat är aldrig noll (2026-11)
Steg 1 av datakvaliteten för träning. Förut blev ett värde som launch monitorn inte skickade 0 i bryggan (`|| 0`): saknat spinn blev 0 rpm, alltså en boll utan lyft och helt fel slag, utan varning, och det hamnade i bagen.
- **Bryggan** (`gspro-bridge/protocol.js` `normalizeShot`): saknade värden blir `null`. `measured` listar vad meddelandet faktiskt hade, och `deviceId` (`DeviceID`) och `shotNumber` följer med.
- **Spelet** (`lm-shot-quality.js`, anropas i `triggerRealShot` för slag från launch monitorn):
  - **Avvisas:** slag utan bollfart eller utgångsvinkel, och slag med orimliga värden (gränser i `LIMITS`, till exempel bollfart över 0 och högst 235 mph, eftersom en kort putt kan gå under 3 mph, och spinn högst 15 000 rpm). Ett meddelande säger vilket fält det gällde.
  - **Uppskattas:** saknat spinn uppskattas ur utgångsvinkeln (`spinFromLaunch`, TrackMans tour-snitt: 10° ger 2 600, 16° ger 7 000 och 24° ger 9 300 rpm). Saknad spinnaxel och startriktning blir raka. Värdena listas i `estimated`, och ett meddelande per sida säger att spinnet uppskattas.
  - **Saknas:** klubbdata som inte skickades förblir `null` och blir inte 0. En orimlig klubbvinkel räknas som saknad men flyger bollen ändå.
  - **Äldre bryggor** skickar ingen `measured`-lista och 0 där värden saknades. Spinn 0 vid 25 mph eller mer räknas då som saknat (en långsam chip kan verkligen ha nästan inget spinn), och klubbfart 0 betyder ingen klubbdata.
- **Följder:**
  - Rangesessionen sparar `estimated`, klubbdata (`clubPath`, `faceToPath`, `aoa`) och `device`. Carry för ett uppskattat slag visas med ≈ och förklaras i en tooltip.
  - CSV-exporten får nya kolumner efter de gamla: `club_path_deg`, `face_to_path_deg`, `attack_angle_deg`, `device`, `estimated` och `carry_from` (alltid `physics`, eftersom GSPro Open Connect inte skickar någon carry).
  - Bagen (`arcade-bag.js`) tar inte med slag som har uppskattade värden.
  - Panelen säger att carry räknas fram av bollfysiken.
- **Test:** `tests/test_lm_shot_quality.js`, `tests/test_gspro_bridge.js`, `tests/test_bag.js` och `tests/test_range_session.js`. I smoke-testet avvisas ett slag utan bollfart, och en äldre brygga med spinn 0 ger ett ≈-slag utanför bagen.

## Slagbanken: alla rangeslag på servern (2026-11)
Slagbanken är den långsiktiga lagringen av spelarens rangeslag, från alla enheter. Den är grunden för träningsanalysen och är något annat än sessionen och bagen.
- **Ett slag raderas aldrig.** "Ny session" tömmer bara listan på enheten. Det finns ingen väg i API:t som raderar slag, och ett okänt `/api`-anrop ger nu 404 i stället för hubbsidan.
- **Servern** (`server.js`, `shot-bank-core.js`):
  - Tabellen `shots` har en rad per spelare och slag, med `UNIQUE (player_id, client_id)`. `client_id` görs på enheten, så ett slag som skickas två gånger sparas en gång.
  - Mätvärden skrivs en gång. En senare kopia av samma slag fyller bara i det som saknas, med `COALESCE`.
  - Spelarens beslut (klubba, räkna ändå och granskningen) följer den senast gjorda ändringen enligt enhetens `edited`, inte den som kom fram sist.
  - `normalize` avvisar slag med omöjliga värden, okända flaggor eller för lång rådata, med en orsak per slag. Resten av sändningen sparas.
- **API** (alla anrop kräver enhetens id och nyckel, `authMiddleware`):
  - `POST /api/shots/sync` tar högst 200 slag per anrop och svarar med `stored` och `refused`.
  - `GET /api/shots` ger kontots slag, nyast först, en sida i taget (`before`), med `total`. Det ger aldrig spelar- eller enhets-id, och adressen kan inte peka ut någon annan spelare.
  - `GET /api/bag` ger bagen ur hela slagbanken enligt samma regel som enheten, `PlayerBag.entryOf` och `trim` från `arcade-bag.js`.
  - Kroppar på över 1 MB avvisas.
- **Två enheter:**
  - `POST /api/devices/link-code` ger en kod på 8 tecken (utan 0/O/1/I/L) som gäller i 10 minuter och bara en gång. Bara en hash av koden sparas, i `device_links`.
  - `POST /api/devices/link` kopplar enheten till kontot (`users.account_id`). Enhetens egna slag följer med, och ett slag som redan finns i kontot behålls som det är där.
  - En enhet som andra enheter har kopplat sig till kan inte själv gå med i ett annat konto (409).
  - `POST /api/devices/unlink`: slagen som skickats stannar i kontot.
  - `accountOf(id)` avgör vilket konto ett anrop gäller.
- **Enheten** (`shot-sync.js`, `window.ShotSync`):
  - Varje rangeslag får ett `cid` (`RangeSession.record`) och läggs i en utkorg i localStorage, en nyckel per slag (`golf_shot_out_<cid>`). Två flikar ser varandras localStorage-skrivningar sent, så en gemensam lista kunde tappa en fliks slag, vilket webbläsartestet visade.
  - Ett slag lämnar utkorgen först när servern har sparat eller avvisat det. Vid fel försöker enheten igen, med 30 s upp till 5 min mellan försöken, och vid händelsen `online`.
  - En ändrad klubba eller ett "räkna ändå" skickas igen med ändringens tid.
  - **Gamla lokala slag** skickas en gång (`migrate`): alla `golf_range_session_*` och bagposter vars session rensats (`range` = `bag`). Deras id räknas fram ur enheten och slagets tid (`legacyCid`), så en andra gång lägger inte till något. Sessionens gamla slag får samma id när de laddas.
  - Bagen är serverns bag plus de slag som väntar i utkorgen (`mergeBag`, `PlayerBag.replace`).
- **Panelen:** knappen "☁ Slagbank" i rangesessionen visar antal slag i banken och antal som väntar. Där finns "Visa kod för en annan enhet" och ett fält för att skriva in koden från den andra enheten.
- **Tester:**
  - `tests/test_shot_bank.js`: kontrollen, gamla slag, utkorgen och bagregeln.
  - `tests/e2e/shots-e2e.js` (API mot Postgres): åtkomst, dubbletter, mätvärden mot ändringar, koppling, att inget raderas, bagen och storlek.
  - `tests/e2e/shots-browser-e2e.js` (två webbläsarkontexter mot server och Postgres): gamla slag, offline, ny session, två flikar, koppling i panelen, och någon annans id utan nyckel.

## Golf Combine 9 (2026-11)
Ett standardiserat träningstest med nio fasta mål och poäng 0–100. Resultat går att jämföra över tid inom samma nivå.
- **Nivåer** (`combine-core.js`, `LEVELS`, i meter):
  - nybörjare 20–100 m
  - standard 30–190 m
  - avancerad 50–250 m
  Ett slag per mål, kortast först.
- **Poäng:**
  - e = avståndet från målet där bollen landar i standardförhållanden (längd och sidled)
  - R = max(6, 0,20·D)
  - slagets poäng = round(100·max(0, 1 − e/R))
  - testets poäng är medelvärdet av de nio slagen
- **Regler:**
  - **Inga gratis omslag.** Det första slaget vid ett mål räknas, även en toppning. Ett slag får bara slås om när det inte var en mätning: en felmätning (`misread`) eller ett värde som launch monitorn inte skickade (`missing_value`). Orsaken sparas på det ogiltiga slaget (`combine.void`). En omslagsmärkning på ett slag som var en riktig mätning gäller inte (`voided`/`voidReason`).
  - **Officiellt** kräver att bryggans egen lista över uppmätta värden (`raw.measured`) innehåller bollfart, utgångsvinkel, spinn, spinnaxel och startriktning, och att inget av dem är uppskattat (`measured`). Utan listan, som från en äldre brygga, bevisar inget att värdena mättes. Ett test med ett uppskattat eller obevisat värde räknas som ett träningsresultat, aldrig som officiellt.
  - **Servern avgör själv om ett slag var en felmätning** (`ServerPhysics.misread`: smash factor ur boll- och klubbfart, med granskningens gränser). Enhetens egen `review.misread` används aldrig för omslagsregeln.
  - **Fysikversioner blandas inte.** Historik och personbästa räknas bara inom serverns aktuella bollflykt (`history(results, level, physics)`). Resultat från en äldre version sparas och räknas för sig (`older`).
  - **Ett sent serversvar** skrivs bara in i det test det gällde. Test och nivå låses när verifieringen startar.
  - **Poängen utgår från landningspunkten längs mållinjen** (`along`, `alongStd`) och i sidled, inte från den raka carryn. I den raka carryn ingår sidledet, så ett slag åt sidan fick annars fel längdfel.
  - **Ett nionde slag som får slås om** avslutar inte testet av sig självt, varken vid synk eller när nätet kommer tillbaka (`canFinish`). Spelaren väljer "Slå om" eller "Behåll slaget och avsluta" (`keepLast`).
  - **Koppling av enheter:** en enhets färdiga Combine-resultat följer med när den kopplas till ett annat konto. Ett test som redan finns i kontot behålls som det är där.
  - **Startpanelen** säger innan testet vilka fem värden som krävs. Om senaste launch monitor-slaget saknade något av dem varnar panelen redan där för att bara ett träningsresultat är möjligt.
- **Servern:**
  - `server-physics.js` kör `physics.js` och `lm-shot-review.js` i en egen sandlåda och räknar själv var varje slag landar ur dess utgångsvärden. Den carry som enheten skickade används aldrig.
  - `POST /api/combine/finish` räknar ett test ur slagbanken. Testet sparas en gång per spelare i `combine_results`, och samma fråga igen ger samma resultat. Om något slag saknas svarar servern 409 med de mål som saknas.
  - `GET /api/combine/results` ger resultaten och, per nivå, senaste, personbästa och de fem senaste officiella testen.
  - Slagen får `combine` (test, nivå, index, void). Vilket test och mål ett slag hör till ändras aldrig, men en omslagsmärkning följer den senaste ändringen.
- **På rangen** (`combine-play.js`, fliken 🏆 Combine i rangepanelen):
  - Spelaren väljer nivå, och siktet ställs på målets avstånd (`_combineAimDist` i `placeRangeBall`).
  - Varje slag får en preliminär poäng, och knappen "Slå om" visas bara efter en felmätning eller ett saknat värde. En varning visas när testet inte kan bli officiellt.
  - Efter nionde slaget visas resultatkortet över rangen: total, poäng per mål med längd- och sidledsfel, de tre mål som kostade mest och fysikversionen.
  - Kortet är preliminärt tills servern har räknat. Utan anslutning frågar sidan igen när slagen har skickats (`shotsync`, `online`).
  - Testet som pågår sparas i `golf_combine_active`.
  - För mål under 60 m står det att bollflykten där inte är kontrollerad mot uppmätta slag.
- **Training Lab** visar per nivå senaste, personbästa och de fem senaste officiella testen, och de mål som kostade mest senast. Träningsresultat räknas för sig.
- **Tester:**
  - `tests/test_combine.js`: kända poäng, regler och historik.
  - `tests/e2e/combine-e2e.js`: servern räknar själv, ett test sparas en gång, omslag, uppskattade värden, åtkomst, två enheter, rangen med offline och resultatkort, och Training Lab.

## Golf Combine – validering mot verkliga slag (2026-11)
Svarar på frågan hur många meter fel spelets bollflykt räknar vid till exempel 30, 50, 100 och 150 m, med riktiga slag. Bollfysiken, poängmodellen och Combine-reglerna ändras inte. Konventioner och regler i detalj: `docs/combine-validation.md`.
- **Två delar.** Teknisk validering visar att mätdata kommer fram, att poängen följer reglerna och att inget försvinner. Fysikalisk validering jämför bollflykten med launch monitorns egna värden.
- **Referensvärden** (`shot-reference.js`, tabellen `shot_references`), sparade för sig och aldrig blandade med spelets egna beräkningar:
  - **Från bryggan** (`origin = live`): GSPro Open Connect skickar bara utgångsvärden, men har ett valfritt fält `BallData.CarryDistance` (yards). Bryggan (`gspro-bridge/protocol.js`) lägger det i `lmResult`, utanför `measured`. Slaget skickar det som `ref`. Total och sidled finns inte i Open Connect. Vilka launch monitorer som fyller i fältet är inte kontrollerat än.
  - **Import** (`origin = import`, `POST /api/references/import`): en CSV från launch monitorns app, läst med samma tolk som fysikvalideringen (`physics-validation/validate.js`, utökad med total, sidled och slagnummer). En rad kopplas till ett slag bara när bollfart, utgångsvinkel och spinn (startriktning och slagnummer när båda har dem) passar exakt ett slag, och inget annat slag i filen passar samma slag. Andra rader returneras med skäl: `no_candidate`, `ambiguous` eller `shared`. En avståndsenhet gissas aldrig: filen avvisas om varken rubrik eller spelare anger den. Sidled skrivet som tal utan L/R följer konventionen spelaren väljer.
  - Varje värde sparas som det kom (värde och enhet) och i meter. Sidled är höger positiv. En referens skrivs en gång per slag, ursprung och källa. En felaktig referens från bryggan hoppas över, men slaget sparas ändå.
  - **Två kvaliteter**, som aldrig blandas: `lm_calculated` är launch monitorns egen modell av flykten, inte var bollen landade. `measured_landing` är en uppmätt landningspunkt.
  - Vid koppling av enheter följer referenserna med slagen.
- **Diagnosen** (`shot-diagnostics.js`, `GET /api/diagnostics?from&to` eller `?test=`, `&format=csv`) läser bara:
  - **Per slag:** utgångsvärden och bryggans mätlista, vad som inte var uppmätt, felmätning (smash factor), fysikversion (slagets och serverns), serverns egen landning (radiell carry, längs mållinjen, sidled, total) och enhetens egna värden bredvid, som aldrig används. Referenserna visas med skillnad: spelet minus referensen.
  - **Vad jämförs:** radiell carry mot radiell carry och sidled vid landning mot sidled. Längs mållinjen är Combine-poängens storhet och jämförs inte. Total visas för sig. Bara slag med alla fem utgångsvärden uppmätta och utan felmätning jämförs. Uppskattade värden, slag utan mätlista och felmätningar räknas upp för sig.
  - **Per Combine-test:** testet räknas om med serverns bollflykt och jämförs med det sparade (total, officiellt, fysikversion). Varje mål visar slagen med roll (räknat, giltigt omslag, extra slag som inte räknas), omslagsmärkningar som inte gäller, saknade mål och vilka värden som gör testet till träning.
  - **Över många test:** fel per kvalitet och band av referensens carry (0–40, 40–60, 60–80, 80–120, 120–180, 180–250, 250+ m): antal, medel, median, spridning och medel av absolutfelet för carry och sidled. Upprepbarhet per nivå: spridningen av totalen och av varje måls fel över officiella test med dagens fysikversion.
  - **Export:** JSON (hela rapporten) och CSV (en rad per slag och referens, enheter i rubrikerna). En textcell som börjar med `=`, `+`, `-` eller `@` får en apostrof, så den aldrig blir en formel.
- **Training Lab** visar kortet Validering av bollflykten med felen per band, det som inte jämförs, upprepbarheten, nedladdning och import (`training-lab.js`, `validationHtml`).
- **Tester:**
  - `tests/test_shot_reference.js`: referensen från bryggan, blandade enheter, L/R, okänd enhet och matchningens regler.
  - `tests/test_shot_diagnostics.js`: rätt storheter jämförs, vad som inte jämförs, banden, ett Combine-test räknat igen, upprepbarhet och CSV.
  - `tests/test_gspro_bridge.js`: `CarryDistance` blir `lmResult`.
  - `tests/test_training_lab.js`: kortet.
  - `tests/e2e/validation-e2e.js`: hela kedjan mot riktig server och Postgres och i `training.html`, inklusive att importen och diagnosen inte ändrar något slag eller resultat.
  - `arcade-smoke`: referensen följer med ett slag i spelet, skild från rådata.

## Training Lab · Club Intelligence (2026-11)
Spelarens klubbor ur slagbanken, från alla enheter, och hur de utvecklas. Sidan `training.html` nås från rangemenyn i `arcade_hub.html` och från rangepanelen (📈 Training Lab).
- **Statistiken** (`training-stats.js`, `TrainingStats.compute`) räknas på servern (`GET /api/training/clubs?period=session|30d|90d|all`), så alla enheter visar samma siffror. Fysikversionen läses ur `physics-validation/physics-version.json`.
- **Vilka slag som räknas:**
  - Bara launch monitor-slag med klubba utanför inspel räknas. Svingmätarslag, inspelsslag och slag utan klubba räknas för sig och visas i förklaringen.
  - Slag som ser ut som en annan klubba (`looksLike`) och felmätningar räknas inte alls.
  - Felträffar räknas i felträffsandelen (felträffar delat med granskade slag) men inte i carry, spridning eller bollfart, om inte spelaren valt att räkna dem ändå.
  - Uppskattat spinn räknas inte i spinnet, och slaget räknas inte i carry.
  - Carry (standardcarry) och sidledsspridning tas bara från slag med dagens fysikversion. Sidledsspridningen är standardavvikelsen av `offlineStd`: var bollen landar i sidled i standardförhållanden (`LMShotReview.standard`, kolumnen `offline_std`). Den räknas inte på var bollen stannade på rangen, eftersom vind, rull och mark inte säger något om spelaren. Äldre slag saknar värdet och ingår därför inte i spridningen. Slag med en annan eller okänd version räknas för sig (`otherFlight`) och medelvärdesbildas aldrig in.
  - Bollfart, utgångsvinkel och spinn är launch monitorns egna värden och tas från alla giltiga slag.
- **Tillförlitlighet:** varje siffra har sitt antal slag. Under 5 slag får siffran en varning och ingen förändring visas. Under 20 slag märks den som osäker.
- **Perioder:**
  - Senaste passet (klubbans senaste `session` jämfört med passet före; slag utan pass bildar inget pass), 30 dagar och 90 dagar (jämfört med lika lång period före), och hela historiken (ingen jämförelse).
  - Trenden visar medianen av carry vecka för vecka (måndag UTC, ISO-veckonummer på sidan).
- **Sidan** (`training-lab.js`, `TrainingLab.view`, ingen DOM):
  - Innehåll: nyckeltalen för den valda klubban (carry, spridning, felträffar, bollfart, spinn, slag), trenden, en tabell över alla klubbor och en förklaring av vad som är uppmätt och vad som kommer från bollflykten.
  - Spelarens enhet och decimalkomma på svenska. Ett svar för en period som spelaren redan har lämnat kastas (`seq`).
  - Innan siffrorna hämtas skickas det som väntar i utkorgen (`ShotSync.flush`), och sidan säger hur många slag som ännu inte är med.
  - Utan anslutning, eller på en enhet som tillhör ett annat konto, visas ett tydligt meddelande i stället för siffror.
- **Tester:**
  - `tests/test_training_stats.js`: kända värden, vilka slag som räknas var, perioder, förändring, pass, trend och klubbornas ordning.
  - `tests/test_training_lab.js`: vad sidan visar.
  - `tests/e2e/training-e2e.js`: två enheter mot server och Postgres med offline, dubbletter, för få slag, perioder, samma statistik på båda enheterna och åtkomst.

## Slagbanken: träningspass, fysikversion och en kö som aldrig kastar slag (2026-11)
Det här är grunden för träningsstatistiken (Training Lab). Statistiken ska bara bygga på slag som säkert hör ihop.
- **Träningspass:** varje rangeslag får passets id (`session`, kolumnen `training_session_id`).
  - Ett pass är en rangesession på en enhet, från första slaget tills spelaren trycker "Ny session" eller gör uppehåll i mer än 4 timmar (`SESSION_GAP_MS`, `RangeSession.sessionFor`). Ett slag med en klocka som gått bakåt mer än en minut börjar också ett nytt pass.
  - Passet sparas med sessionen i localStorage.
  - Två flikar på samma range kan få var sitt pass.
  - Äldre slag har inget pass (NULL), och inget gissas i efterhand.
- **Fysikens version:**
  - `physics.js` har `VERSION` (i dag `flight-2024.1`), och varje rangeslag sparar versionen som räknade ut dess carry, total och standardcarry (`physics`, kolumnen `physics_version`). Äldre slag har ingen version.
  - `tests/test_physics_version.js` flyger fasta slag och jämför med `physics-validation/physics-version.json`. Ändras flykten misslyckas testet tills `VERSION` höjs och fingeravtrycket skrivs om med `--update`.
  - Pass och version skrivs en gång på servern, med `COALESCE`.
- **Utkorgen kastar aldrig slag** (`shot-sync.js`):
  - Kön har ingen gräns.
  - Ett slag som servern avvisar flyttas till en felkö (`golf_shot_failed_<cid>`) med orsaken. Det syns som en varning i rangepanelen även när "☁ Slagbank" är stängd, kan skickas igen ("Försök igen") och tas aldrig bort av spelet.
  - Är enhetens lagring full väntar slaget i sidans minne, och panelen varnar och erbjuder export.
  - "Exportera väntande slag" sparar alla väntande och avvisade slag som en JSON-fil (`exportFile`).
  - Panelen uppdateras på händelsen `shotsync`.
- **Tester:**
  - `tests/test_shot_bank.js`: pass och version i kontrollen, passregeln, felkön, kön utan gräns och exportfilen.
  - `tests/e2e/shots-e2e.js`: pass och version sparas och skrivs inte över, äldre slag har NULL och felaktiga värden avvisas.
  - `tests/e2e/shots-browser-e2e.js`:
    - Gamla slag saknar pass. Slagen före "Ny session" hör till ett pass, och slagen efter till ett annat.
    - Ett avvisat slag hamnar i felkön, syns i panelen och finns i exporten. "Försök igen" behåller det i felkön.
    - Full lagring ger en varning, och slaget skickas sedan.

## Launch monitor-slag före bagen: standarddistans, felträffar och fel klubba (2026-11)
Steg 3 av datakvaliteten för träning. Förut kom varje launch monitor-slag på rangen in i bagen med carry från rangens egna förhållanden: ett toppat slag eller ett slag med fel klubba vald drog ner snittet, och ett slag i motvind fick klubban att se kort ut.
- **Modulen:** `lm-shot-review.js` (`window.LMShotReview`) har ingen DOM. Fysiken skickas in, i sidan `window.GolfPhysics`. Rangesessionen kör `RangeSession.prepare` på varje launch monitor-slag innan det bokas.
- **Rådata:** `rawOf` sparar meddelandet som det kom, innan `triggerRealShot` räknar om eller fyller i något. `null` förblir `null`, och `measured`, `deviceId` och `shotNumber` följer med. Det sparas på slaget som `raw`, så gamla slag kan flygas om när fysiken blir bättre.
- **Standardförhållanden:** `standard` flyger slaget igen i vindstilla, 15 °C, vid havsnivå och på plan fairway, och ger `carryStd` och `totalStd`. Det är de bagen sparar. Banans skottplan lägger till vind och lutning ovanpå, så de räknas inte två gånger.
- **Felträffar** (`review`, flaggor). Gränserna i `LIMITS` är bedömningar, satta brett per klubbtyp:
  - `topped`: för låg utgångsvinkel, till exempel under 2° med driver, 5° med 7-järn och 10° med wedge.
  - `thin`: smash factor under klubbtypens gräns.
  - `short`: bollfart under 80 % av spelarens egen median med klubban, när det finns minst 5 egna slag.
  - `offline_start`: startriktning mer än 15° ut, alltså shank eller tå.
- **Felmätning:** `smash_impossible` betyder en smash factor som ingen klubba ger.
- **Fel klubba:** `wrong_club` med `looksLike` sätts när bollfarten ligger långt från den valda klubbans median (mer än 10 mph eller 3 spridningar) och nära en annan klubba i spelarens bag (inom 4 mph eller 2 spridningar). Spridningen är robust (MAD). En toast säger "Slaget ser ut som ditt 5i, inte 7i".
- **Vad som inte granskas:** slag under 25 mph (puttar och chippar) och slag från svingmätaren.
- **Följder:**
  - Ett flaggat slag listas med ⚠ (förklaring i tooltip) och hålls utanför klubbsnitten, ellipsen, siktskylten och bagen (`counts`, `RangeSession.counted`). Panelen säger hur många slag som inte räknas.
  - Trycker spelaren på ⚠ räknas slaget ändå (`accepted`, ✓). Byter spelaren klubba i listan granskas slaget igen mot den nya klubban.
  - Bagen sparar `ballSpeed` per slag, som underlag för kontrollen av fel klubba, och har `PlayerBag.entries()`.
  - CSV-exporten får fler kolumner efter de gamla: `carry_std_*`, `total_std_*`, `flags` (till exempel `wrong_club:5i`), `counted` och `raw` (som JSON).
- **Test:** `tests/test_lm_shot_review.js` och `tests/test_range_session.js`. I smoke-testet sparas en äldre bryggas spinn 0 som 0 i rådatan, och ett toppat 7-järn får ⚠, hålls utanför bagen och räknas efter ett tryck.

## Driving range (2026-10)
- En range är en bana med `is_range` och en Range Tee (`hole.tees.range`, `rot` = riktning i radianer, slaget går längs `(sin rot, cos rot)` i scenens x/z). `window._isRangeMode` sätts av `loadLevelBody` när adressen har `mode=range` **eller** den sparade banan/snabbutkastet har `is_range` (snabbutkastet sparar `is_range`); `mode=range` läggs då till i adressen. Så förblir en range en range när den öppnas från byggkortet, ett utkast eller efter omladdning.
- **Range-byggaren:** alla byggverktyg fungerar (Smart Builder för green, fairway, bunker och tee, forma, måla, vatten, objekt och miljö). Range Tee har en egen knapp i verktygsraden (`tool-hole`, bara på ranges) och kan läggas på all torr mark utom vatten och OB. Den har en egen utslagsmatta (ritas av `RangeMarkers.build`), så varje range-slag är ett utslag oavsett underlaget. Hålpanelen på en range visar Range Tee, flagga, hålbyte och enhet, men inte par och färgade tees. Spärren för hålbyte (vanlig tee, flagga och siktpunkt krävs) gäller inte ranges, så rangens övriga hål kan bära flera greener.
- **Spel på rangen:** banans steg efter landning, alltså vatten- och OB-straff, gimme, auto-putt och hålbyte, körs inte; bollen läggs bara tillbaka på teet. En boll i hål ger "🎯 I hål!" utan poäng och utan hålbyte.
- **Inspel mot green** (`arcade-range-practice.js`): har rangen greener med flagga visas "🎯 Inspel mot green" överst. Där väljer spelaren green, avstånd till pinnen (snabbval 50–150, ±1/±5 eller ett skrivet tal, i spelarens enhet) och läge (Matta eller Som marken).
  - **Utslagsplatsen** ligger på linjen från pinnen tillbaka mot Range Tee. Hamnar den i vatten eller OB vrids den runt pinnen i steg om 3°, på samma avstånd, vid behov hela varvet. Finns ingen plats alls ligger bollen kvar på Range Tee och baren säger till.
  - **Under flygningen** väntar ändringar (green, avstånd, läge, stäng) tills slaget är räknat (`rangeShotBusy`, `RangePractice.settle()`), så slaget räknas mot pinnen och avståndet det slogs från.
  - **Spelet** (`onRangePracticeChange` i `arcade.html`): `playingHoleIndex` sätts till greenens hål så att dess kopp räknas, avståndsmarkeringarna göms (`RangeMarkers.setDistanceMarks`, mattan finns kvar) och `placeRangeBall` lägger bollen på platsen, siktet på pinnen och kameran bakom bollen. Efter varje slag läggs bollen tillbaka där.
  - **Resultat:** varje slag får ett resultat mot pinnen ("På green", "Miss", "I hål", meter från pinnen, kort/långt och vänster/höger). Det sparas på slaget (`practice`) och visas i sessionspanelens flik **Inspel** per övat avstånd: andel träffade greener, snitt och bästa avstånd till pinnen.
  - **Klubbförslag:** baren visar klubban i spelarens bag vars snitt-total ligger närmast avståndet till pinnen, med vind och lutning när slagplanen för platsen är klar (`🎒 SW · snitt 77 m · spelar 82 m`). Bara den biten ritas om när planen blir klar (`RangePractice.planReady`), så ett tal som skrivs störs inte. Utan känd klubba i bagen visas inget.
  - **Inspeltest** (🏆 Test): spelaren väljer 9 eller 18 slag och ett avståndsband (30–80, 50–150 eller 100–180 i spelarens enhet). Avstånden dras jämnt över bandet i blandad ordning (`testPlan`), ett per slag, och reglagen låses under testet. Varje slag ger upp till 100 poäng (`points`): 100 i hål, annars mindre ju längre från pinnen, 0 från en femtedel av avståndet. Resultatet är snittet. Bästa resultat sparas per range, antal slag, band och enhet (`golf_range_practice_best_<kod>`). Ett avstånd utan spelbar plats byts mot närmaste i bandet som har en; finns inget avbryts testet utan rekord. Testslag bokförs med `practice.test` och `practice.points`.
  - **Röst:** se Röstkommandon; på rangen styr rösten inspelet (avstånd, green, läge, test).
  - **Testhistorik:** varje avslutat test sparas per range (`golf_range_practice_tests_<kod>`, de senaste 200, avbrutna test räknas inte). Sessionspanelens flik **Inspel** visar per test (antal slag, band, enhet; de tre senast spelade) en liten kurva med de senaste 20 resultaten (`sparkSVG`, skalan zoomad runt resultaten, rekordet streckat, resultatet som tooltip per prick) och senast, bäst och snitt av de 5 senaste (`trend`). Testets resultatkort visar förra gångens resultat och skillnaden. "Ny session" tömmer inte historiken.
  - **Spridning:** där slagen mot greenen stannade ritas som prickar runt pinnen (guld i hål, grön på green, röd utanför) med en ellips (1,5 standardavvikelser) från tre slag (`spread`). Under ett test visas testets slag, annars slagen från samma avstånd mot samma green. Testets resultat visar samma bild i liten skala (`plotSVG`). Sessionspanelens landningsprickar göms medan inspelsläget är på (`RangeSession.setMarksVisible`).
  - **Sparas** per range på enheten (`golf_range_practice_<kod>`). Test: `tests/test_range_practice.js` och smoke.
- Range Tee vrids genom att dra; riktningen räknas direkt ur draget (`atan2`). Läs aldrig tillbaka `rotation.y` efter `lookAt`: förbi 90° ger three.js x = z = 180° och ett speglat y.
- Efter varje slag läggs bollen tillbaka på teet. Banans eftersteg (gimme, auto-putt, vems tur) körs inte på rangen. Ett handsatt sikte ligger kvar mellan slagen; ⚑/F sätter siktet rakt fram igen.
- Launch monitor: ett LM-slag som kommer medan bollen flyger hoppar över flygningen på rangen och spelas sedan (`window._pendingLMShot`). På en bana räknas det inte, och spelaren får ett meddelande. Ett LM-slag när inmatningen inte är LM ger också ett meddelande.
- **Avståndsenhet:** `window.useMeters` gäller överallt (HUD, siktbricka, lie-panel, minimap, range-skyltar, sessionspanel). `setDistanceUnit(meter)` sparar valet (`localStorage` `golfos_units`), synkar knapparna (byggarens meny, range-panelens knapp, "Avstånd" i spelmenyn) och ritar om range-markeringarna.
- **Markeringarna** (`arcade-range-markers.js`) ritas varje 25 ut till 300 i spelarens enhet. Avståndet är en båge runt teet, inte en rak tvärlinje (en boll 40 m vid sidan av "150" är längre än 150). Var 50:e får ett mål på mittlinjen (färgad ring och flagga, en färg per avstånd) och en skylt på stolpe i var ände av bågen; längre bort är skyltarna större så de läses lika bra från teet. Linjerna ligger på marken och följer terrängen. De ritas om när enheten byts, när teet vridits och när rangen startas i testläge (`rebuildRangeMarkers`). Före varje bildruta döljer `RangeMarkers.declutter` skyltar som inte ryms helt i bild eller skulle överlappa en närmare skylt; döljs en skylt göms även de längre bort på samma sida, så de som syns följer i ordning utan lucka. Minimapen visar alltid alla (`withAllSigns`). Test: `tests/test_range_markers.js`.
- **Sessionspanelen** (`arcade-range-session.js`, uppe till höger ovanför minimapen) visar varje slag (klubba, carry, total, offline) och per klubba snitt, ± på carry och spridning i sidled. Klubban för ett LM-slag väljs i panelen eftersom LM inte skickar den. Ett sving- eller sifferslag får swingmotorns klubba om ingen är vald, och klubban kan ändras på varje rad. En prick ritas där bollen landade (carry), och en ellips (1,5 standardavvikelser, ungefär 2 av 3 slag) visas för vald klubba från tre slag. Sessionen sparas per range på enheten (`localStorage` `golf_range_session_<kod>`, högst 500 slag). "Ny session" tömmer den, och Exportera CSV ger slagen i spelarens enhet. `arcade.html` sparar slagets indata i `executeArcadeShot` (`_rangeShotInput`) och utfallet när bollen stannar (`_lastShotResult`), och bokför slaget innan bollen läggs tillbaka på teet. Matten testas i `tests/test_range_session.js`.
- **Siktbrickan på rangen** visar klubban som är vald i sessionspanelen och spelarens snitt med den (carry ± spridning, total, hur långt kort eller förbi siktet), i stället för slagplanens förslag (`RangeSession.aimPlan`). Med LM och ingen klubba vald ber den spelaren välja klubba; utan LM och utan vald klubba visas slagplanen som vanligt.
- **Spelarens bag** (`arcade-bag.js`, `localStorage` `golf_bag_v1`): varje launch monitor-slag med klubba på rangen bokförs även här, och en ändrad klubba i panelen flyttar slaget. Sving- och sifferslag räknas inte, eftersom de mäter spelets klubbor. Inspelsslag (mot en pinne, ofta halvsving) räknas inte heller (inte heller i sessionspanelens klubbsnitt, siktbrickans snitt och ellipsen, `RangeSession.fullSwings`), så de drar inte ner klubbans snitt; byts klubban på ett inspelsslag i panelen hamnar det ändå inte i bagen. De senaste 40 slagen per klubba sparas, och en klubba blir känd från 3 slag. "Ny session" tömmer inte bagen.
- **Klubbförslag på banan med launch monitor:** siktbrickan visar `🎒 <klubba> · din bag`, alltså den kända klubba vars snitt-total ligger närmast vad slaget spelas som (avståndet till siktet minus slagplanens vind- och terrängeffekt, eller det platta avståndet tills planen är klar), samt hur långt kort eller långt den går i snitt. Utan LM, eller utan känd klubba, visas slagplanens förslag som förut. Test: `tests/test_bag.js` och smoke.
- HUD-rutan **Offline** mäter avvikelsen vinkelrätt mot slagets siktlinje (`window.shotAimDir`) med R/L. Rutan **Start Line (HLA)** är startriktningen från LM.

## Banor av flera plattor (collections) (2026-10)
- En samling har en `type` (3, 6, 9 eller 18) som är en kapacitet: antal hål, alltså antal plattor × 3, som den har plats för. Den kan sparas med färre plattor (ofärdig) och spelas då bara med de plattor den har; först när varje plats är fylld får den topplista och handicapdifferential (`GET /api/collections/:id/leaderboard` ger inga resultat för en ofärdig samling). Plattorna är publicerade 3-hålsplattor (en platta per sida i spelet). Reglerna för plattlistan (antal som ryms, ingen platta två gånger, varje platta finns och är publicerad) ligger i `collections-core.js` och kontrolleras av servern; serverns egen totalpar och slagindex räknas om när en platta publiceras igen.
- Spelet sparar per samling i `sessionStorage` (`collection_*_<NYCKEL>`, nyckeln är samlingens id i versaler): poäng, rundtoken, deltagare, plattor och plattversioner. `collection-round.js` (`CollectionRound.continueRound`) fryser plattornas ordning vid start och avgör om rundan ändrats: en platta har tagits bort eller bytts ut, eller en redan spelad platta (före den aktuella) har publicerats på nytt. Då spelas det som återstår som vanliga rundor ("COURSE CHANGED"). En platta som ännu inte spelats och publiceras på nytt ändrar inte rundan; dess sparade version uppdateras bara. Servern (`finalizeCollectionRound`) kräver att varje plattas `course_version` är aktuell och skriver ögonblicksbilden `collection_go` på resultatet.
- Laddningen försöker 3 gånger; misslyckas den visas "COULD NOT LOAD" med Try again (`#collection-load-error` på desktop, motsvarande på mobil). Mobil (`arcade_mobile.html`, `arcade_mobile_hub.html`) spelar samlingar med nytt försök vid misslyckad sparning och ett lie-chip (`#lie-chip`).
- Handikapp: bara plats 0 (kontoinnehavaren) får differential; gäster (`stats.player_slot` ≠ 0) räknas inte. Test: `tests/test_collections.js`, `tests/e2e/collections-e2e.js`.

## Underlag, avdrag och lägen (2026-10)
- Underlagets multiplikatorer (`lieMultipliers`, `lieRange`, `lieEffectText` i `physics.js`) gäller också riktiga tal från en launch monitor: LM ger boll- och klubbdata, systemet omvandlar utfallet efter underlaget. Utslag (`isTeeShot`) tvingas till FAIRWAY.
- `arcade-relief.js` (`ReliefRules.checkDrop`): avdrag i sidled inom 2,5 m, i "line"-läge högst 60 m bakåt längs linjen, tolerans 1,5 m, och i samma bunker kontrolleras vägen var 0,25 m. `takePenaltyDrop` i `arcade-rules.js` frågar i bunker: +1 slag och droppa kvar i bunkern, eller +2 slag och droppa utanför. Putt i bunker följer sandreglerna. Test: `tests/test_relief.js`, `tests/test_sand.js`.

## Identitet och skydd (2026-10)
- **Id är inte hemligt.** `x-user-id` är enhetens UUID (`golf_os_device_id`). Ingen publik lista får därför innehålla ett användar-id: `publicRef()` (HMAC-SHA256 av id:t, nyckel `PUBLIC_REF_KEY`) ger `owner_ref`/`player_ref`, och `hideOwner`/`hidePlayer` byter ut `owner_id`/`player_id` mot dem plus `is_mine`/`is_me`. Klienterna använder `is_mine`, `is_me` och `can_edit`; enda undantaget är att `arcade-load.js` sparar `owner_ref` och bara kontrollerar att den finns ("banan har en ägare") innan en icke-ägare skickas bort från byggaren. Ta alltså inte bort `owner_ref` ur svaren utan att ändra den kontrollen.
- **Enhetens token.** `device-token.js` skapar en slumpad token (`golf_os_device_token`, 64 hex) och en `fetch`-omslag lägger den som `x-user-token` på varje anrop med `x-user-id`. Servern sparar bara SHA-256-hashen (`users.token_hash`). Första token ett id visar upp blir enhetens (`checkDevice`); därefter ger saknad eller fel token 401 i `authMiddleware`, och i `optionalAuth` behandlas anroparen som ingen. Ett id utan konto får ett konto bundet till första token. **Övergång:** ett id utan token som ingen enhet gjort anspråk på släpps fortfarande igenom, så att gamla klienter inte låses ute; den regeln kan skärpas när aktiva enheter hunnit göra anspråk.
- **Gränser** (`rate-limit.js`): skrivande anrop under `/api` 120/min och adress (`RATE_LIMIT_WRITES`), skapa konto 30/min (`RATE_LIMIT_REGISTER`), admininloggning 10/min (`RATE_LIMIT_LOGIN`); över gränsen 429 med `Retry-After`. JSON-kroppar: 100 kB för konto och admin, 1 MB för resultat, gilla och samlingar, 50 MB för banor, modeller och bilder; för stor kropp ger 413. `trust proxy` är 1 (Railway). Test: `tests/test_rate_limit.js` och `collections-e2e.js`.
- **Adminlösenordet** kommer från `ADMIN_PASSWORD`; saknas den används ett standardvärde i koden. Sätt alltid variabeln i produktion.

## Övningsrangen (2026-11)
`arcade-range-template.js` bygger en färdig range med byggarens egna delar: Range Tee med matta och tre greener (`applyGreenPipeline`, med klippmönster och flagga) 60, 100 och 140 m ner, lite åt sidorna. En bana har högst tre hål, så det blir tre greener; inspelet flyttar bollen till valfritt avstånd ändå. Två ingångar:
- **Spela direkt** (hubbens range-dialog, kortet överst): `?autorun=new_build&mode=range&template=flat&practice=1&play=1`. Rangen byggs och spelas i testläge. `window._practiceOnly` gör att inget sparas på enheten (`saveLevel` gör ingenting), så spelarens eget utkast lämnas orört. Byggläget spärras med ett meddelande, och sessionen och inspelets inställningar sparas under nyckeln `golfos-practice`.
- **Bygg från övningsrangen** (hubbens byggdialog, byggsidan): samma adress utan `play=1` ger en vanlig ny range som börjar som övningsrangen, att ändra och publicera.
Test: `tests/test_range_template.js` och smoke (steget *practice range*).

## Topplista för inspeltestet (2026-11)
Varje avslutat inspeltest på en publicerad range (eller övningsrangen, under koden `GOLFOS-PRACTICE`) skickas till servern (`approach_results`). Servern räknar resultatet från slagen med samma poäng som spelet (`approachScore` i `server.js`, `points` i `arcade-range-practice.js`) och tar bara emot slag som stämmer med testet (antal, avstånd inom bandet). Det spelaren skriver om sitt resultat används inte. Topplistan är varje spelares bästa per range och test. Resultatkortet visar placeringen ("🏅 Plats 2 av 3 på rangen"), och fliken Inspel visar de fem bästa och spelarens egen placering under testets kurva. Ett utkast har ingen topplista. En raderad range tar sina resultat med sig. Test: `tests/e2e/approach-e2e.js` (mot Postgres).

## Publicerade banor och ranger: listor och betyg (2026-11)
- **Alla kan välja alla publicerade:** `GET /api/courses` och `GET /api/ranges` delar samma fråga (`listQuery` i `server.js`): publicerade, inte dolda (`is_hidden`, även för ranger nu), sökning i namn, skapare och kod, ordning nyast / bäst betyg / mest spelade, 50 per sida med `offset`. Galleriet (`courses.html`, Community-banor) och hubbens range-dialog (`arcade_hub.html`) har sökfält, ordning och "Visa fler". Mobilhubben visar banornas betyg (den har inget range-läge).
- **Betyg** (`course_ratings`: `share_code`, `user_id`, `stars` 1–5, en rad per spelare): samma för banor och ranger. Egen bana, utkast och dolda kan inte betygsättas. "Bäst betyg" sorterar på snittet draget mot 3 med tre tänkta röster, så att en ensam femma inte slår 4,8 från hundra spelare. En raderad bana tar sina betyg med sig.
- **`ratings.js`** (`window.GolfRatings`): `summary(rad)` ritar stjärnorna på kort, `widget(kod)` ritar stjärnor att betygsätta med. Cachen gör att en panel som ritar om sig visar samma sak. Ett klick på en stjärna når aldrig kortet under (fångas på vägen ner). Betyg sätts i galleriets detaljruta, på range-korten i hubben, på scorekortet efter en runda på en publicerad bana (inte en platta i en samling) och i rangens sessionspanel. Test: `tests/test_ratings.js`, `tests/e2e/ratings-e2e.js` (mot Postgres).

## Greenens lutningsvy (2026-11)
`arcade-green-viz.js` (rutnät, heatmap, brytlinje) och lutningsbollarna i animate-loopen i `arcade.html`.
- **Vilket hål:** `window.slopeVizHoleIndex()` ger hålet som spelas i en runda (`appMode` PLAY/TEST → `playingHoleIndex`), annars byggarens hål (`currentHoleIndex`). `currentHoleIndex` står kvar på byggarens hål under en runda, så lutningsknappen i rundan (`cycleGreenSlopeMode`) och den globala lutningsvyn i animate måste gå via hjälparen. Green Studio (fliken Lutning) använder alltid byggarens hål.
- **Ombyggnad:** när rutnät eller heatmap visas anropar animate `buildGreenGrid` / `buildGreenHeatmapMesh` varje bildruta; de returnerar direkt när cache-nyckeln (hål, `_terrainRevision`, täckning, ...) stämmer och bygger om annars. `_terrainRevision` räknas upp av `applyGreenPipeline`, efter ett sculpt-drag och vid ångra/gör om. Förut byggdes heatmapen bara när den saknades, så den visade gammal lutning efter en lutningsändring och förra hålets green efter hålbyte.
- **En gemensam lutning (`window.terrainSlopeAt`):** bollen (`physicsTerrainAt`, normalen), läget (`localGetTerrainAt`) och lutningsvyn (`sampleGreenGradient`: rutnät, heatmap, bollar) läser samma lutning. I varje terränghörn är den centraldifferensen ±1 ruta (det bollen förut kände vid närmaste hörn), mellan hörnen blandas de fyra omgivande hörnen bilinjärt, så lutningen ändras mjukt i stället för stegvis vid varje ruta. Förut räknade vyn lutning över ±0,25 m på den bilinjära höjden: finare detaljer än bollen kände, och ränder vid varje rutkant. Höjden i fysiken (`physicsTerrainAt`) och läget (`localGetTerrainAt`) är den ritade marken, `getTerrainSurfaceHeight` (cellens två trianglar); förut närmaste hörn, steg på lutning × halv ruta (1,5 cm på en 3 % green, 7 cm vid greenens kant på övningsrangen) som bollen hoppade upp och ner för och svävade över eller sjönk ner i den ritade marken mellan. Vattnet läses fortfarande per hörn. Jämfört i spelet med fast slump: samma slag, chip och puttar hamnar på samma ställe (inom 1,4 cm), en putt som slank ur på ett höjdsteg går nu i.
- **Snabba brytlinjen:** ritas direkt och ersätts av fysiklinjen (`puttBreakPath`) en stund senare. Uppskattningen speglas över den raka linjen boll → kopp så att den går ut på den höga sidan (förut hängde den på den låga sidan och hoppade över när fysiklinjen kom).
- **Heatmapens kant:** ett hörn utanför greenen flyttas till närmaste punkt på konturen (`nearestOnPolygon`), så heatmapen slutar vid greenens kant. Förut togs hela 50 cm-celler med så fort något hörn låg innanför, och de stack ut trappigt över kanten (där marken lutar brant och blev röd).
- **Rutnätet på marken:** linjerna ligger 8 mm över den ritade marken, `window.getTerrainSurfaceHeight` (de två trianglarna per ruta som PlaneGeometry och terrängbitarna ritar), inte den bilinjära höjden som kan ligga under trianglarna. `polygonOffset` verkar inte på linjer i WebGL, så linjematerialet får i stället en djupförskjutning i vertex-shadern (`addLineDepthBias`, `gl_Position.z -= 3e-6 * w` efter `#include <project_vertex>`): ungefär 3 mm vid 10 m, 7 cm vid 50 m, 0,7 m vid 150 m. Det täcker djupbuffertens upplösning och de grövre terrängbitarna längre bort än 120 m. Linjerna är fortfarande 1 px breda.
- **Färger:** en tabell, `SLOPE_BANDS` i `arcade-green-viz.js` (gränserna 1 / 2,2 / 3,8 % som förklaringen; linjärt inom ett band, sista bandet hålls över 6,3 %). `slopePercentToColor` (rutnätet) och heatmapens fragment-shader (`slopeColor`, utskriven från samma tabell) använder den. Heatmapen bär lutningen och foregreenens tecknade avstånd per hörn (`aSlope`; `aFg` = avstånd i m till puttytans kant, negativt innanför, så att gränsen följer konturen i stället för 50 cm-trappsteg som en 0/1-flagga gav) och färgen räknas per pixel, så den visar bara förklaringens färger (förut blandades hörnens färger till nyanser som inte finns i förklaringen, t.ex. grönvitt mellan cyan och guld). Foregreenen dämpas till 0,65.
- **"Stannar inte" (magenta):** `GolfPhysics.restSlopeLimitPct(underlag, stimp)` i `physics.js` = mu / (5/7) i procent, samma villkor som rullningens stopp (green: mu ur stimp, 7,8 % vid stimp 10, 6,0 % vid 13; foregreen: rullbromsen, 12,6 %). Lutningsvyn färgar det som är brantare magenta (`NO_REST_COLOR`): rutnätet via `slopePercentToColor(p, fg, gräns)`, heatmapen via uniformerna `uNoRest` / `uNoRestFg`. Stimp (`window.slopeViewStimp()`: rundans, annars `GREEN_STIMP`, annars 10) ingår i cache-nycklarna, så vyn byggs om när stimp ändras. Förklaringen: röda bandet blir "3,8–X %" och en femte rad "Stannar inte ≥ X %" (`slopeLegendTexts`); den radbryts på telefon (hela bredden, `left/right: 12px`, `width: fit-content`) och `updateBottomHUDLayout` lägger den ovanför spelets kontroller längst ner i mitten (`play-controls`; på telefon `club-selector`, `shape-selector`, `swing-launch-btn`; förut ritades den ovanpå SHOOT/SWING), placerar om den två gånger i sekunden medan den syns, och lägger verktygstipsen ovanför dess verkliga höjd. Test: `tests/test_rest_slope.js` (bl.a. en putt uppför strax under och strax över gränsen).
- **Cache-nycklar:** `window.greenShapeKey(gd)` (punkternas lägen, tension, foregreen-bredd) ingår i nyckeln för rutnät, heatmap och lutningsbollar, inte bara antalet punkter. Lutningsbollarna tar lutningen en gång när de läggs ut, inte varje bildruta.
- `_breakLineInfo.speedMph` är den visade linjens tempo (förut den sista provputtens).
- `greenData.stimp` sätts av Green Studio men läses inte: spelet använder rundans stimp (`matchSettings.greenStimp`). Det finns inget reglage för den per green.
- Test: `tests/test_green_slope_viz.js`.

## Telefonlayout under en runda (2026-11)
`arcade.css`, blocket "PHONE PLAY LAYOUT" (skärmar upp till 520 px, och en telefon på sidan: högst 500 px hög i liggande läge). `setMode` sätter `body.play-ui` i spel och test och `body.range-ui` på rangen (även `arcade-load.js` när rangen laddas). Steg 1 gällde en runda på en bana; steg 2 tar med rangen (allt utom flyover/lutning gäller `play-ui`, och `window.isPhonePlayLayout()` gäller båda); steg 3 liggande läge (samma fråga i CSS, `isPhonePlayLayout` och sessionspanelens standard).
- **Liggande läge** (blocket "PHONE LANDSCAPE", ovanpå telefonblocket): bredden finns men inte höjden. Slaget längs nederkanten: SWING nere till höger, slagformen till vänster om den, klubban i handen med ◀ ▶ i mitten (hela raden öppen till vänster om SWING). Lägesraden strax ovanför till vänster, slagrutorna och klubbpillret upptill. Liten karta 100 × 112 uppe till höger under menyknappen, flyover/lutning under den; öppen karta till vänster om menyknappen och ner till strax ovanför slaget, utan höjdprofil (ingen plats). Rangen: inspel mot green uppe till vänster, sessionspanelen till vänster om kartan (under inspelsraden när den är öppen).
- Nederkanten tillhör slaget: klubbraden, slagformen och SWING. Lägespanelen (`lie-conditions-hud`) är en rad ovanför slagformen, etiketterna (`.lie-lbl`) dolda.
- Slagrutorna (`dynamic-hud`) är en kort rad uppe till vänster (de två första), syns först när ett slag har värden (`.has-data`), och ett tryck visar alla (`.dh-open`).
- Minikartan är en ruta på 88 × 136 uppe till höger; ett tryck på den eller på ⤢ (`window.toggleMinimap`, `body.mm-open`) visar den i full storlek. Kartan ritas i 3D-ytan i containerns ruta (`window.minimapBox()`: innanför ramen, y nerifrån), inte i fasta 220 × 340; på en dator är rutan densamma. Medan den är öppen döljs slagrutorna och flyover/lutning (de skulle täcka den, eftersom rutan är genomskinlig) och höjdprofilen visas under den.
- Flyover/lutning ligger under den lilla kartan; LM-status visas bara med launch monitor som inmatning.
- **Slagraden:** klubbraden visar bara klubban i handen med ◀ (längre) och ▶ (kortare) bredvid (`SwingEngine.stepClub`, som piltangenterna, bara mellan sving). Ett tryck på klubban fäller ut hela raden (`.clubs-open`), ett val fäller ihop den. Slagformen är en knapp till höger ("Form · Rak" grå, Draw/Fade lyser); ett tryck öppnar de tre ovanför (`.shapes-open`, lägesraden viker undan), ett val fäller ihop dem. Lägesbyte fäller ihop båda. Lägesraden ligger 172 px upp.
- **Klubbraden på alla skärmar:** knapparna ligger i `.club-row`, centrerad med auto-marginaler i rullrutan. Förut var rullrutan själv centrerad, och då klipptes drivern bort till vänster utan att gå att rulla fram på en smal skärm. Klubbpillret överst (`swing-info`) visas bara med avståndet till flaggan (siktet bredvid flaggan); klubban står i raden.
- **Rangen:** "Inspel mot green" (`range-practice`) ligger uppe till vänster (menyknappen till höger), och klubbpillret döljs medan den är öppen (samma plats). Sessionspanelen (`range-session`) ligger under den till vänster om kartan (top 156, med inspel öppet 236 och kartan flyttas ner dit), slutar 260 px ovanför nederkanten, och är ihopfälld som standard på telefon (`arcade-range-session.js`; spelarens senaste val i `golf_range_session_open` vinner). Medan den är öppen döljs siktet (`aim-controls`, `aim-billboard`). På en kort telefon rullar hela panelen (inte bara resultaten). Med kartan öppen (`mm-open`) döljs session och inspel. Kartrutan döljs aldrig: en dold container ger `minimapBox` datorns 220 × 340 nere till höger.
- Test: `tests/test_phone_layout.js`.

## Spellägen: en kontroll syns bara när den kan användas (2026-11)
Renderloopen sätter `body.phase-aim` / `phase-putt` / `phase-flight` ur `playState`, `isFlying` och `isPuttingMode` (bara i spel och test, och klassen byts bara när läget byts). `arcade.css`, blocket "PLAY PHASES" (alla skärmar, bana och range):
- **Flygning** (bollen i luften eller rullande, tills nästa slag kan slås): klubbrad, slagform, SWING, klubbpiller (`swing-info`), sifferinmatning (`manual-tools`), lägespanel, flyover/lutning och sikte döljs. Slagdata, karta och meny står kvar.
- **Putt**: klubbraden visar bara klubban i handen (puttern väljs själv på green). Slagformen döljs när puttern är klubban i handen (`body.club-putt`, satt av `SwingEngine` när klubban byts), inte efter läget: en wedge från greenen tar formen, så raden syns då. Ett tryck på den fäller ut raden (`.clubs-open`, för en chip från kanten), ett val fäller ihop den, och nästa lägesbyte fäller ihop den.
- Test: `tests/test_play_phases.js`.

## Städning av spelläget: varje siffra på ett ställe (2026-11)
`arcade.css`, blocket "PLAY CLEAN-UP" (alla skärmar):
- Avståndet till siktet står på siktskylten. Lägespanelens mål och höjd (`.lie-dup`) är dolda; klubbpillret (`si-dist-label`, satt av renderloopen) visar avståndet till flaggan i spelarens enhet bara när siktet ligger mer än 3 m från flaggan ("⛳ 33 yds").
- Lägespanelens kraft och spinn bara när läget kostar (`.lie-costs`, från `GolfPhysics.lieEffectText`: nivå warn/bad); på tee och fairway är panelen bara läget.
- Flyover på skärmen bara på hålets första slag (`body.on-tee`), och i menyn (`#hb-flyover`, flyger från bollen till flaggan) under en runda på en bana utom medan bollen flyger; lutning inom 50 m från flaggan eller när lutningsvyn är på (`body.show-slope-btn`); panelen döljs när ingen av knapparna syns.
- LM-status bara med launch monitor; slagdata först när ett slag har värden.
- Test: `tests/test_play_phases.js` (1b och 4).

## Siktet: dra markören, Flag bara när den gör något (2026-11)
- Siktmarkören kan dras vid fulla slag också, inte bara vid putt (`arcade.html`, "TAP THE GROUND TO AIM"). Trycket måste börja på markören (48 px med touch, 28 px med mus), annars vrids kameran som förut. Kameran står still medan man drar (`_aimDragging`, holdBeat i siktkameran), så markören stannar under fingret. Ett fullt slag tar inte en punkt närmare bollen än 1,5 m eller längre bort än 300 m (på ett långt hål: flaggan + 30 m); vid horisonten är en fingerbredd hundratals meter. Ett tryck på marken flyttar också siktet, som förut.
- "Flag" vid siktpilarna syns bara med siktet bredvid flaggan (mer än 0,5 m; på rangen rakt ut längs rangen): `#aim-controls.on-flag` sätts av renderloopen, knappen behåller sin plats (`visibility`), så pilarna inte hoppar.
- Test: `tests/test_play_phases.js` (del 5).

## Vattnet: samma kant för bild och boll, sparad strandkant, mobilsidan (2026-12)
Steg 1 och 2 i `docs/granskning-vatten-och-malad-stil.md`. Reglerna ligger i `water-core.js` (`window.WaterCore`), som laddas före `arcade-water.js` och av `arcade_mobile.html`.
- **En höjdpunkt är våt** när den har en vattenyta och marken där ligger under ytan + 0,1 m.
- **En plats är vatten** när vattenandelen där, de fyra omgivande höjdpunkternas våt/torr interpolerad bilinjärt, är minst hälften och marken på platsen ligger under ytan + 0,1 m (`WaterCore.sample` + `isWaterAt`, via `window.waterSampleAt` i både `localGetTerrainAt` och bollfysikens terränguppslag). Längs rutnätet är det samma gräns som förut (närmaste höjdpunkt); i hörnen skärs högst ca 0,35 m av.
- **Vattenbilden** (`rebuildWaterMask`) är samma interpolation: en pixel per höjdpunkt (`_waterFlagCanvas`, 601²) ritas på vattenbilden (1024², `WATER_MASK_PX`) med varje pixels mitt på sin punkt (`WaterCore.maskPlacement`) och bilinjär utjämning (`imageSmoothingQuality = 'low'`; de högre filtrerar bredare). Vattenmeshen skärs vid hälften (`alphaTest` 0,5). Uppmätt i webbläsaren runt en damm: bild och boll skiljer högst 0,12 m (en pixel är 0,15 m). Förut skars bilden vid 0,05 av en suddig mask vars rutor gick från −0,5 till +1,5 steg: vattnet syntes upp till 1,8 m utanför bollens gräns åt +x och +z.
- **Strandbandet:** se steg 3 nedan. Förut var det några centimeter brett nära kameran och bredare på avstånd.
- **Vågorna** dör ut mot stranden: `WaterCore.waveDamp` ger vattenmeshens punkter 0 vid stranden och 1 från 6 m ut (`window._waterWaveDamp`, räknas i `rebuildWaterMask`), och renderloopen multiplicerar vågen med den. Förut flyttade vågen (±0,15 m) linjen där vatten möter en flack strand.
- **Sparad JPEG-vattenbild** (`terrain_watermask`) läses bara för en bana utan vattenhöjder; annars kunde den, om den laddades sist, ersätta bilden som ritats ur höjderna.
- **Spegeln** (HIGH) speglar i nivån för dammen man tittar mot (`window._waterLevels` från `WaterCore.levels`, valt med `levelNear` längs kamerans siktlinje), inte i vattennivåreglagets värde. En damm på en annan höjd fick förut en förskjuten spegelbild.
- **Färgen:** `window.applyWaterColor()` ger insjön biomets `waterColor` och havet `oceanColor`. Den anropas av `setWaterType` och vid biombyte (`arcade.html`, `arcade-load.js`). Förut satte Insjö alltid `#38bdf8`, så höstens, vinterns och månens sjöfärg syntes aldrig, och ett biombyte gjorde havet till sjöfärg.
- **Strandkanten** (Sand/Lera/Sten/Av) sparas med banan i `theme_data.shoreStyle` (båda sparningarna) och laddas med den (Sand för äldre banor). Starten återställer den inte längre. Ett val i verktyget sparar banan (`debounceSaveCourse`), en laddning gör det inte (`setShoreStyle(style, true)`).
- **Vattennivå** (förut "Grundvatten"): reglaget sätter bara höjden på vatten som ritas härnäst; texten under säger det. Det fyller inte marken av sig själv.
- **Mobilsidan** läser `terrain_heightmap.water`: `_terrainTypeAt` ger WATER med samma regel, bollen möter ytan (`getTerrainAt`, `window._waterLevelAt`), och en enkel vattenyta i biomets färg ritas (`addWaterSurface`, samma bild och samma skärning vid hälften). Förut fanns inget vatten där: en boll i en sjö spelades från sjöbottnen som ruff, utan straff.
- **Steg 3: målat vatten och målad strandkant.**
  - *Vattenbildens kanaler* (`rebuildWaterMask`, en pixel per höjdpunkt): grönt = våt (vattenmeshens `alphaMap` läser `.g`), blått = djup (yta − mark, 0–3 m delat med 3), rött = strandfält: 1 i vattnet, på torra punkter 0,5 vid kanten och linjärt ned till 0 vid `WaterCore.SHORE_REACH` (3,5 m). Avståndet räknas med `WaterCore.distanceToWet` (två svep, steg 1 och √2) och kodas med `shoreField`; skuggaren läser tillbaka det i meter (samma formel som `shoreDistance`, test inom 1 cm). Avståndet, strandfältet och djupet räknas bara i rutan runt de våta punkterna plus strandbandets räckvidd (`WaterCore.wetBounds`, en ruta till `distanceToWet`); utan vatten blir bilden svart direkt. Vattenverktyget bygger om bilden vid varje drag, så det håller ett drag på ~5 ms (uppmätt; utan rutan ~21 ms, vilket gjorde CI:s byggtester trögare).
  - *Vattnet* (skuggaren i `arcade-water.js`) i den målade stilen (`uToonWorld`): platta färgband efter djupet (grunt ljusare, djupt mörkare), en ljus vattenlinje längs stranden där våtheten är låg, trappstegad fresnel, himlen i två steg, målade glansstreck och vindstreck i stället för normalkartans krusningar. `?style=real` ger det gamla vattnet.
  - *Strandkanten* i markskuggaren: ett band med bredden `uShoreWidth` (m, lite brus i kanten), två toner, en mörkare våt rand närmast vattnet (0,22 m) och en svag skugga i ytterkanten. Färgen kommer från biomet (`applyShoreColor`: Sand ur bunker/waste, Lera ur rough, Sten ur waste), inga fasta färger. Uniforms: `uShoreWidth`, `uShoreReach`, `uShoreStep` (rutnätets steg i m).
  - *Bredd:* Smal 0,5 / Mellan 1 / Bred 2 m (`setShoreWidth`, knapparna `water-shorew-btn-*`), sparas i `theme_data.shoreWidth` (Mellan för äldre banor).
  - *Gräsets tuvor* (`terrain-shells.js`) håller sig utanför bandet: gränsen är `uShoreCut` (`window.shoreCutUniform` = `WaterCore.shoreCut(bredd)`) i stället för fasta 0,05.
  - Inte gjort: mobilsidan har fortfarande en enfärgad vattenyta, och strandväxterna följer inte vattnets färgband.
  - *Målade färgband efter avstånd till stranden* (2026-12, `arcade-water.js`): djupbanden syntes inte i en damm med jämnt djup (vattenverktyget gräver en sådan), så ytan var en enda ljus cyan. Nu läser skuggaren våtheten i två ringar (1,8 och 4,5 m, åtta punkter var) runt pixeln. Ringarnas radie slingrar med platsen, så bandens kant följer en målad linje och inte rutnätets steg på 1 m. Det ger tre platta band: grunt, varmt turkos närmast stranden, ett mellanband och djupt, mörkare blått i mitten. Djupet styr fortfarande också, och det grundaste av de två vinner.
  - *Den bortre stranden speglas*: inom ca 4 m från stranden, på sidan bort från kameran, blir vattnet mörkare och grönare i två platta steg, som om gräsbanken speglas. Riktningen mot stranden kommer från ringarnas torra punkter.
  - *Målade himmelsstrimmor*: korta ljusa streck (1–2 m) i rader tvärs över synfältet där vattnet speglar himlen. Raderna följer kamerans egen framåtriktning (`viewMatrix`), inte riktningen till varje pixel, som gav strålar ut från kameran. De driver långsamt.
  - Bara i den målade stilen och inte på månens is (`uIce`). Vattnets gräns för bollen är orörd. Bedömt på referenshål 1 med en damm grävd av vattenverktyget.
  - Dammens form: vattenverktyget gräver branta väggar med en platt botten, och det ska vara så. Flacka slänter (1:5) provades (2a8b11c) och togs bort (acf1a85): dammen tog för stor plats och gav en lång, avlång yta där bollen rullar ner i vattnet, vilket ställer till det i spelet och när man bygger. Gör inte dammarna bredare än penseln.
- **Steg 4: inställningar och minne.**
  - *Vattenbilden* är 1024 × 1024 (`WATER_MASK_PX` i `arcade.html`), inte 4096. Den bär bara 601² höjdpunkter, så 4096 gav inget mer men tog 16 gånger minnet (ca 140 MB med kopian på grafikkortet och mipmaps). Uppmätt runt en damm: bild och boll skiljer på 16 av 3 720 punkter, högst 0,04 m. Allt som ritar på `wCtx` läser storleken från `wCtx.canvas.width`.
  - *Ingen JPEG-kopia vid sparning:* `terrain_watermask` skickades med varje sparning men servern lade den aldrig i databasen (den finns inte i INSERT/UPDATE). Bilden ritas alltid ur vattenhöjderna. En gammal kopia som ändå finns i en bana läses fortfarande, nedskalad, men bara för en bana utan vattenhöjder.
  - *Vattenkvaliteten* (Av / Himmel & glans / Äkta spegel) är en grafikinställning för enheten, inte för banan: `localStorage` `golf_water_q`, Himmel & glans från början. Knapparna ligger i grafikmenyn (Miljö → 3D-Gräs & Partiklar, under ground detail, `env-refl-btn-*`). Vattenverktyget har bara en rad som pekar dit.
  - *Automatisk grafik* (`arcade-auto-quality.js`, `water` i `LEVELS`) sänker Äkta spegel till Himmel & glans från nivå 3 med `setWaterAutoCap`. Det är ett tak som för tuvorna: spelarens val (`window.waterQuality`) ligger kvar och kommer tillbaka när nivån går upp. Det som ritas är `window.waterQualityShown`, och etiketten säger "sänkt av automatisk grafik" när de skiljer sig. Spegeln slås aldrig på av den automatiska grafiken.
  - *Spegeln* ritar ingenting på en platta utan vatten (`_waterLevels` tom).
- Test: `tests/test_water.js`.

## Terrängens rutnät: samma på alla enheter (2026-11)
`arcade.html` bygger terrängen med 600 × 600 rutor på alla enheter (`window.TERRAIN_SEGS`). Förut byggde en telefon eller en iPad (iPadOS räknas som mobil i `arcade.html`, och hubben skickar den inte till mobilsidan) 400 × 400, varefter `initAutoPerformanceLOD` satte `TERRAIN_SEGS = 600` utan att ändra geometrin. Alla höjduppslag, fysiken och terrängbitarna indexerar geometrin med `TERRAIN_SEGS`, så bitarna läste förbi slutet (NaN-höjder: hål där himlen syntes, de blå ränderna) och uppslagen läste fel hörn (0 eller NaN i stället för markens höjd). `initAutoPerformanceLOD` sätter nu bara värdet innan terrängen finns; en terräng med annan storlek samplas om med `updateTerrainResolution` (geometri, bitar, gräs och värde tillsammans). En telefon ritar marken med lägre detalj via terrängbitarna (350). `arcade_mobile.html` (dit hubben skickar telefoner) har sin egen konsekventa 400 × 400. Test: `tests/test_terrain_size.js`.

## Fysiklabbet: siffror bara för att testa bollfysiken (2026-11)
Slagsättet NUMBERS i `arcade-swing-engine.js` (exakta inskrivna slag, utan brus) är ett verktyg för att testa fysiken, inte ett sätt att spela.
- **Brytare:** `?lab=1` i adressen slår på den och sparar `golfos_lab` i localStorage, `?lab=0` slår av den (`SwingEngine.isLabEnabled()`). Utan brytaren syns knappen "Fysiklabb" inte i menyn (`body.lab-allowed`, satt av SwingEngine), och `setInputMode('NUMBERS')` gör ingenting.
- **Bara i labbet:** i testläget och på rangen (`applyInputMode({ lab: true })`), aldrig i en runda på en bana. Labbvalet sparas för sig (`golfos_lab_input`) och följer aldrig med in i en runda; `golfos_input_mode` håller bara SWING / LM, och ett gammalt sparat NUMBERS gäller inte. Swing är standard överallt (förut var siffror standard på dator i testläget och på rangen).
- **Topplistan:** en labbrunda (`G.inputMode` MANUAL) skickas aldrig (`arcade-round-result.js`, scorekortet säger det; `arcade_mobile.html` likadant), och `server.js` avvisar `input_mode` MANUAL med 400.
- Rutorna (`#manual-tools`) har etiketter (Fart mph, Utgång °, Riktning °, Backspinn rpm, Sidospinn rpm) och en LABB-märkning.
- Test: `tests/test_physics_lab.js`, `tests/smoke/shot-shape-smoke.js` (input modes).

## Granskning av bollfysiken (2026-11)
Rättat i `physics.js` och `arcade-swing-engine.js`:
- **Vinden över marken:** vindprofilen (logaritmisk, 10 m referenshöjd) räknar bollens höjd över marken under den (`state.groundZ`, terränghöjden i varje steg), inte över z = 0. Förut satte banans höjd vinden: samma 7-järn i 10 m/s motvind gick 108 m med marken på z = +30 och 158 m på z = -30 (118 m på z = 0, som nu överallt).
- **Topphöjden** (`metrics.apexMeters`, visas i rangesessionen och CSV:n) är höjden över starten, inte över z = 0.
- **Lutningen vid utslaget:** uppför tar fart och nedför ger (±0,2 % per grad, högst ±3 %); tecknet var omvänt.
- **Sand** tar farten längs marken vid alla landningsvinklar (`e_t` = sandens bas). Förut behöll en flack landning nästan all fart och en låg boll rullade 14-23 m genom bunkern; nu under 0,5 m. En putt från sanden rullar som förut.
- **Klubbornas längder:** `SwingEngine.fullCarryM()` räknar varje klubbas fulla carry (100 %, rak arm, klubbens egen fart, utgångsvinkel och spinn) med fysiken i standardläge (15 °C, havsnivå, stiltje, plan fairway) första gången den behövs. Klubbradens siffror (`updateClubLabels`, i spelarens enhet, vid start och när enheten byts) och gränserna i `autoSelectClub` (halvvägs mellan två klubbors carry) kommer därifrån. Förut fasta: drivern sa 220 y men flög 282, och 180 m föreslog 3-trä (234 m). Utan fysiken (enhetstester) gäller den gamla fasta regeln.
- **Omvänd Magnus** blandas in mjukt (`getLiftCoefficient`: vikt (22 - v) / 4 mellan 22 och 18 m/s gånger 1 - rpm / 2 250, mot -0,10) i stället för att slå om tvärt vid 20 m/s och 2 250 rpm (en chip på 45 mph flög 24,2 m med 2 200 rpm och 26,2 m med 2 300).
- **Studsen:** COR ur farten rakt in i marken, Penners modell för en green (`pennerCor`: e = 0,510 - 0,0375 v + 0,000903 v^2, v upp till 20 m/s), skalad per underlag med baseCor / 0,62 (fairway 0,94, rough 0,69, sand 0,48, mjuk/hård green 0,84/1,16). Förut baseCor - 0,004 x infallsvinkeln (0,40-0,44 för ett fullt slag): första studsen blev 1,8-4,2 m hög, nu 0,1-0,4 m. En boll som går över till marken (rull eller greenens glid) med kvar glid tappar 2/7 av glidet (samma impuls som spin-bite, utan taket), annars rullade en låg boll vidare med hela glidfarten. Spin-bitens friktionstak `BITE_FRICTION_MU` är 0,55 (var 0,40: lägre studs ger mindre tak). Fulla slag ändras högst ±6 m totalt; låga slag med halv kraft på green rullar längre än förut (PW 50 %: 35 m carry, 28 m rull; närmare tumregeln för chippar). Testerna för kortspelet är anpassade: sidokicken är mindre (> 0,2 m i stället för 0,3), SW på normal green checkar nära landningen i stället för att spinna tillbaka, drivern rullar 31 yd.
- **Halvslag med driver:** gräset bromsar en snabb rullande boll hårdare utanför greenen (`TURF_ROLL_DRAG`: a = mu g + 0,007 v^2; 2 m/s: +0,03 m/s^2, 20 m/s: +2,8 m/s^2), och driver och 3-trä behåller det mesta av spinnet på ett kortare slag (`spinAtZeroPower: 0.7` i `CLUB_PROFILES`, de andra klubborna 0,2 som förut). Driver på 50 %: 75 m carry och 64 m rull, 51 % av full längd (var 66 m carry och 116 m rull, 66 %). Fulla slag högst -1,5 m, chippar och puttar oförändrade.
- **Lyftet mot TrackMan:** luftmodellen (`AERO` i `physics.js`) är inpassad mot TrackMans tour-snitt: PGA Tour 2024 med full vikt (carry, topphöjd och landningsvinkel, driver till PW) och LPGA Tour 2014 med halv vikt (ur minnet, inte kontrollerad mot källan). Cd = 0,238 + 0,1722 S (något lägre vid högre fart, 0,40 under 20 m/s), Cl = 0,6045 S^0,5344 (högst 0,319) och spinnet avtar 4 %/s (var 5-7 %). Klubbprofilerna har 2024-snittens bollfart, utgångsvinkel och spinn; 3-träet behåller 2014-raden, så att det inte bär lika långt som drivern. Vid 25 °C bär drivern 272 yd (TrackMan 282, förut 288 med 50 yd topp), 7-järnet 174 (176, förut 158) och PW 133 (142). Följder:
  - Fade och draw har nya axlar och ny startlinje (`SHAPE_AXIS_DEG`, `SHAPE_START_DEG`). Wedgen får minst axel.
  - Lie-reglernas vinkelgränser ligger 4° lägre (`LIE_VLA_BASE`; flyer från 11,5° i rough och 17° i deep rough).
  - Driver och 3-trä går högre på en kortare sving (`launchGainAtZeroPower: 3`, i stället för järnens -1,5°).
  - Kamerans lyft över träd stiger och sjunker högst 0,5 m per meter båge (`LIFT_SLOPE` i `arcade-flight-cam.js`).

  Se `docs/ball-flight-reference-report.md`, avsnitt 0.
- **Grain borttagen:** greenen hade en osynlig kraft ur bollens läge (0,03 m/s² vid stimp 10, åt olika håll på olika ställen) som spelaren inte kunde läsa av och som puttlinjen och lutningsvyn inte visade; den flyttade en lång putt eller en LW som spinner tillbaka upp till ett par decimeter. GSPro och TrackMan visar ingen grain heller. Fade och draw på green är nu exakta spegelbilder (test inom 2 cm).
- **Glid till rull:** skid-fasen övergår till rull när kontaktpunktens glid (v - R (spinn x N), samma som i studsen) är under underlagets gräns, inte när farten och spinnets storlek är lika (en boll med lika mycket backspinn som fart räknades förut som rullande). Mätt: ingen skillnad i något slag i dag, eftersom övergången till marken redan tar bort glidet helt (2/7-impulsen) och skid-fasen därför slutar direkt.
Test: `tests/test_physics_review.js`.

## Det som ritas varje bild (2026-11)
Mätt på ett genererat hål (kameran i roughen, 3D-gräs MED): minikartan ritade hela scenen varje bild, lika mycket som huvudbilden (telefon ca 305 000 trianglar, dator ca 490 000).
- **Minikartan** (`arcade.html`, "THE GSPRO MINIMAP PASS") ritas in i en egen bild (`window._mmCache.rt`, en render target 1,5 gånger rutans storlek) bara när dess nyckel ändras: storlek, inramning (boll, flagga), sikte, boll, hål, putt, lutningsvy; annars minst en gång per sekund, och var 50:e ms medan bollen är i luften (spåret). Varje bild kopieras bilden in i rutan (en fyrkant, 1 ritanrop). Bilden ser likadan ut (medelskillnad under 0,3 av 255, bara i kantutjämningen).
- **`window.minimapBox()`** mäts en gång per bild (`window._frameNo`), i början av renderloopen innan den skriver till sidan: förut läste den layouten efter skrivningarna och tvingade webbläsaren att lägga om sidan varje bild (3-4 ms i profilen).
- **Skuggan** (`window.updateShadowFocus`, före huvudbilden): skuggkameran täcker ±80 m runt en mitt på bollen (i byggläget kamerans blickpunkt), flyttad i 5 m-steg när punkten är 25 m bort. Ljuset och dess mål (`dirLight.target`, i scenen) följer mitten; solens riktning är `dirLight.userData.sunDir` (sätts av tiden på dygnet i `arcade-scene-engine.js`, läses av gräset och vattnet). Förut stod skuggan still i banans mitt (±100 m): bollen och träden hade ingen skugga ute på det mesta av ett hål. Skuggkartan ritas inte automatiskt (`shadowMap.autoUpdate = false`): bara när mitten eller solen flyttats, bollen rört sig, bollen är i luften, i byggläget, och minst två gånger per sekund.
- **Föremålen (träd m.m.)** ritas per ruta om 128 m (`PROP_CHUNK` i arcade.html): varje ruta har en egen `InstancedMesh` per del av modellen, med en sfär runt sina egna föremål, så three.js hoppar över en ruta utanför kamerans bild och utanför skuggkamerans (±80 m runt bollen). Rutorna delar modellens vertexbuffertar. `mesh.userData.propIds` gör en rutas instanceId till föremålets index bland föremålen av samma typ, och `getGlobalPropIndex(typ, instanceId, mesh)` till ett index i `placedTrees`. Mätt med 600 träd över kartan: 174 000-231 000 trianglar mot 778 000 förut, 52-68 ritanrop mot 4 (64 m rutor: 114 000-156 000 och 110-146 anrop).
- **Ljus & färg (efterbehandling, `arcade-post.js`, `window.PostFX`):** ett grafikval med tre nivåer i miljöpanelen under gräset (`#post-quality-section`, `setPostQuality`, sparas i `golf_post_q`). Av: bilden som den ritas. Färg: scenen ritas in i en egen bild (multisamplad på WebGL2, så kanterna förblir mjuka) och ett helskärmspass lägger på färgkorrigeringen: lite varmare (rött ×1,035, blått ×0,955), mättnad ×1,12, kontrast ×1,05, svag vinjett (0,2). Färg + glöd: dessutom bloom (ljusa delar över luminans 0,78 i halv storlek, oskärpa i kvarts storlek två gånger). Spelets färger räknas inte om; korrigeringen läggs ovanpå. Standard: Färg på dator, Av på telefon. Huvudbildens ritanrop lämnas till bildtidsmätaren direkt efter scenen. Kostnaden gick inte att mäta i en headless webbläsare (mjukvarurendering); bildtidsmätaren (`?fps=1`) visar den på en riktig enhet. Smoke: varje nivå ritar en bild.
- **Automatisk grafik (`arcade-auto-quality.js`, `window.AutoQuality`):** mäter bildtiden i spel och test och stegar mellan fem nivåer, där 1 är högst:
  1. Ljus & färg Färg, markdetalj på, full pixeltäthet och alla 2D-träd.
  2. Som 1 men utan Ljus & färg.
  3. Som 2 men med pixeltak 1,25.
  4. Som 3 men utan markdetalj och med 2D-träden glesade till 60 % (`SurroundVeg.setAutoScale`; täthetsinställningen som sparas på hålen rörs inte). Tuvorna högst LOW, och träden på banan blir kort från 105 m i stället för 150 m.
  5. Som 4 men med pixeltak 1, 2D-träden på 40 % och träden som kort från 75 m.

  **Gräset och korten:** nivån sätter tak, inga egna val. `window.setGrassAutoCap(kort)` (i arcade.html) skickar tuvornas tak till `setCardCap` i `terrain-shells.js` (`cardLevel()` tar det minsta). Nivån slår aldrig på tuvorna. Kortavståndet går via `window._autoCardFar` (andel av `PROP_IMPOSTOR_FAR`/`NEAR` i `updatePropLod`).

  Pixeltaket går via `window._autoPixelCap` i `getCapPixelRatio`. Från nivå 4 finns också en pixelbudget (`maxPx`, `window._autoMaxPx`): 2560 × 1440 pixlar på nivå 4 och 1920 × 1080 på nivå 5. Se *Renderingsskala* nedan.

- **Renderingsskala (`arcade-render-scale.js`, `window.RenderScale`, 2026-12):** hur många pixlar 3D-bilden ritas i. Webbläsaren skalar upp den till fönstret. En bildrutas kostnad är mest dess pixlar, och förut stannade den automatiska grafiken vid pixelkvot 1, så en projektor i 4K ritades alltid i 8,3 miljoner pixlar.
  - `getScreenPixelRatio()` (arcade.html): skärmens egen kvot, högst 2 på dator och 1,5 på telefon (och testernas `golf_test_pixel_cap`).
  - `getCapPixelRatio()` frågar `RenderScale.ratio({ dpr, choice, autoCap, maxPx, w, h })`:
    - *Auto* (inget sparat): nivåns pixeltak, och från nivå 4 budgeten. Ett fönster med fler pixlar än budgeten ritas i `sqrt(budget / pixlar)`, aldrig under halva skärmens upplösning åt varje håll (`MIN` 0,5). Ett 4K-fönster ritas i 2560 × 1440 på nivå 4 och 1920 × 1080 på nivå 5. En telefon eller en vanlig skärm ligger under budgeten och påverkas inte.
    - *Spelarens val* (`localStorage` `golf_render_scale`: 1, 0,75 eller 0,5): den andelen av skärmens egen kvot, oavsett nivå. Det räknas som "ditt val: upplösning" i statusraden och glöms när automatisk grafik slås på, som ljus & färg och markdetalj.
  - Grafikmenyn: Upplösning med Auto / 100 % / 75 % / 50 % (`setRenderScale`), och en etikett med den ritade upplösningen och andelen.
  - Minikartan ritas i skärmens egen kvot, så den förblir skarp vid lägre skala (den ritas sällan).
  - Uppmätt med ett fönster i 4K och programvarurendering: nivå 1 3840 × 2160, 2 333 ms per bild; nivå 4 2560 × 1440, 1 067 ms; nivå 5 1920 × 1080, 617 ms. Test: `tests/test_render_scale.js`.
- **Minne per platta (2026-12, plattrapportens steg 0):**
  - *Greenmasken* (`greenMaskCanvas`, minikartans lutningsfärger på greenerna) är 1024² i stället för 4096²: en pixel per 4 × 4 av den målade marken (0,59 m), läst i mitten av blocket. Bilden för ombyggnaden återanvänds. Förut 64 MB canvas, ~85 MB på grafikkortet och en ny bild på 64 MB vid varje ombyggnad. Uppmätt: webbläsarens renderingsprocess 780 → 720 MB med referenshål 2 i spelläge.
  - *Mobilsidan* ritar marken från kopian som underlaget läses ur (`biomeDataCache`, en `DataTexture` vänd med `repeat (1, -1)`), och släpper canvasen. Sidan målar aldrig på marken efter laddningen, så den höll bilden två gånger (64 MB vardera). Uppmätt: renderingsprocessen 527 → 464 MB. Bilden ovanifrån är pixel för pixel som förut, och underlaget läses som förut.
  - *Ångra* får använda 192 MB på dator och 96 MB på pekskärm (en iPad bygger också här). Ett formningssteg är ~1,4 MB, så båda räcker till 100 steg.
  - Kvar: i arcade.html finns den målade marken både som canvas (som byggverktyget målar på) och som kopia (`terrainBiomeData`, som underlaget läses ur), 64 MB vardera, även i spelläge. Test: `tests/test_memory.js`.

  **Beslutsregler (`decide`, ren funktion):**
  - Fönster om 3 s. Hack över 250 ms räknas inte, utom när de är minst en fjärdedel av bilderna, för då är de bildtakten. Ett fönster räknas från 5 bilder, så att en mycket trög enhet också stegar ner.
  - Snitt över 22,2 ms (under 45 fps) ger direkt ett steg ner.
  - Tre fönster i rad med snitt högst 17,5 ms och 90:e percentilen högst 21 ms ger ett steg upp.
  - Ett steg upp som blir trögt i något av de två första fönstren på den nya nivån spärrar den nivån i 1, 2, 4 … minuter. Det räknas i fönster, inte i tid. Med vsync syns aldrig marginalen, så ett steg upp är ett försök.
  - De första 1,5 s efter en ändring räknas inte.

  **Start och inställningar:**
  - Startnivån är den sparade (`golf_auto_q`), annars 1 på dator och 2 på telefon.
  - Glöd (PostFX HIGH) väljs aldrig automatiskt.
  - Ett val spelaren har sparat (`golf_post_q`, `golf_ground_detail`) rörs inte.
  - Panelen (överst i `#post-quality-section`) har knapparna Av/På (`setAutoQuality`, sparas som `golf_auto_q_on`) och en statusrad med nivå, fps och "ditt val".
  - På ger spakarna tillbaka: spelarens egna val glöms.
  - Startas i `initAutoPerformanceLOD` efter `PostFX.initLevel`.

  **Tester:**
  - Smoke stänger av den (den långsamma mjukvarurenderingen skulle annars sänka bilden under de andra kontrollerna).
  - En egen smoke-kontroll matar fram långsamma och jämna bilder.
  - Enhetstest: `tests/test_auto_quality.js`.
- **Liggande kort ovanifrån:** `makePropImpostor` fotograferar varje träd- och växttyp också rakt ovanifrån (`topRt`). Varje stående kort får ett liggande kort med kronan i 80 % av trädets höjd, vridet som trädet (`t.rot`; i omgivningen slumpat), normal uppåt. Det tonas in med ett prickmönster (ingen sortering) när kameran tittar ner: inget under 25°, helt från 50° (`PROP_TOP_FADE`). Gäller korten för avlägsna träd på plattan (`ch.topMesh`, följer `ch.impostorMesh`) och omgivningens 2D-träd. **Kamerans position i korten** räknas ur vymatrisen (`CARD_CAM_GLSL`): three.js r128 skickar `cameraPosition` bara till Phong-, Standard-, Toon- och shadermaterial, så i Lambertkorten var den (0, 0, 0) och de stående korten vände sig mot plattans mitt i stället för mot kameran (sett utifrån bältet syntes de inte alls). Smoke: korten syns utifrån och kronorna läggs till ovanifrån. **De liggande korten ritas bara där något av dem kan synas** (`lyingCardsCanShow` i arcade.html): en grupp (en ruta på plattan, `ch.topBox`; en mesh i bältet, `userData.surroundVeg.box`) döljs när kameran inte ser ner på något av dess kort brantare än 25°. Provet tar gruppens närmaste punkt minus kortets halva bredd och svaj, och fötterna i stället för kronorna, så en grupp döljs bara när inget kort hade synts. Från ögonhöjd är alla dolda (ett ritanrop sparat per grupp). Bältets sköts av `SurroundVeg.updateLying` (anropas från `updatePropLod`); minikartan, uppifrån, visar dem ändå (`withFullProps` med `SurroundVeg.lyingHidden()`).
- **Korten från 8 sidor:** `makePropImpostor` fotograferar modellen från 8 håll (45° isär, vy 0 från +z) i en bild med 4 × 2 rutor à 256 px (`PROP_IMPOSTOR_VIEWS`, `PROP_IMPOSTOR_COLS`). Ramen rymmer modellen från alla håll (fotavtryckets diagonal). Det stående kortet visar vyn närmast kamerans riktning i trädets egna axlar, så ett skevt träd behåller sin form runt om och varje träd visar sin egen vridning: korten får trädets vridning i instansmatrisen (`t.rot`, i omgivningen och OB slumpad) och kortets mitt flyttas till modellens mitt, vriden med trädet. Ingen övertoning mellan vyer (ett prickmönster mellan två vyer gav glesa, genomskinliga träd). Vinkeln räknas med `atan(x, z)` där x hålls skilt från 0: på en GPU (SwiftShader) gav `atan(0, z)` ett halvt varv. **Korten löses upp nära kameran** (prickmönster, 35 → 20 m, `PROP_CARD_NEAR`), stående som liggande: bara OB-träden kommer så nära. Smoke: ett skevt träd vridet 0,6 rad, sett från 4 sidor, har den röda bollen på samma sida om stammen på kortet som på modellen. **Ett shaderprogram för alla trädtyper:** modellens mitt är en uniform per typs material (`uCardMid`), nyckeln `propCard` är densamma för alla. three.js kör `onBeforeCompile` per material och har uniformerna per material, så ett delat program ritar ändå varje typ vid sin mitt. Förut fick varje typ ett eget program (mitten var inskriven), med en kompilering per typ vid start. Smoke: två typer med olika mitt delar program och den andra ritas 4 m bredvid.
- **Vind i 2D-träden:** korten gungar med samma uniformer som 3D-trädens vindgungning (`WindSway.uniforms`, som nu exponeras i `arcade-wind-sway.js`). Formeln är densamma: kronan flyttas längs vinden med upp till 3 m vid full vind, och höjdfaktorn är `smoothstep(0, 0.8)` på modellens höjd. Fasen kommer från trädets position, så ett träd som blir kort vid 150 m fortsätter röra sig på samma sätt. Det liggande kortet följer kronan. `cardWindUniforms` och `cardWindGLSL` används av både det stående och det liggande kortets shader, och utan `WindSway` står korten still. Skuggan gungar inte, och det gör inte heller 3D-trädens skuggor i skuggkartan. **3D-trädens gungning går i världens vindriktning:** vinden räknas in i trädets egen ram (`dir * mat3(instanceMatrix) / s²`). Förut lades den i modellens ram och vreds med trädet, så ett träd vridet 180° gungade mot vinden och hoppade när det blev kort. Smoke: ett ovridet och ett 180° vridet träd, både som modell och som kort, gungar åt samma håll. Smoke: kronans mitt flyttar sig mellan två tidpunkter med vind och står still när gungningen är av.
- **Skuggor under 2D-träden:** korten kastar inget i skuggkartan, så varje kort får en mjuk skugga på marken (`shadowGeometry` från `propShadowGeometry`, `shadowMaterial` från `propShadowMaterial`). Den består av två rutor. **Slagskuggan** är kronans bredd × `PROP_SHADOW_SIZE` (1,25). Den flyttas bort från solen med kronans höjd (0,65 × modellens höjd) × cot(solhöjden) och dras ut längs den linjen med 1 / sin(solhöjden), båda med tak 3 (`PROP_SHADOW_MAXK`). Den blir lite ljusare ju längre den är. **Kontaktfläcken** är 0,6 × kronans bredd med 0,55 av svärtan, rakt under kronan. Solen är scenens (`dirLight.userData.sunDir`, tid på dygnet) och läses varje bildruta i `updatePropLod` (`syncPropShadowSun`, uniform `uShadowSun`). Attributet `shInfo` per hörn (kronans mitt x, z, höjd, slag/kontakt) gör att alla typer delar ett material (cachenyckel `propShadow2`). Skuggan är obelyst, skriver inget djup, har polygon offset och ligger `PROP_SHADOW_LIFT` (0,12 m) över foten. Högst `PROP_SHADOW_ALPHA` (0,42) svärta, och den löses upp nära kameran som kortet. Avgränsningssfären växer med `shadowReach`. Den gäller avlägsna träd på plattan (`ch.shadowMesh`, följer `ch.impostorMesh` i `updatePropLod` och `withFullProps`), omgivningen och OB-skogen (`userData.surroundVeg.shadow`; räknas inte i `count()`). **Skuggmaterialet delas** av banans och bältets skuggor, och three.js r128 har ett program per material och märker inte om nästa mesh saknar `instanceColor`. Därför har bältets skuggor också en färg per träd (vit, oanvänd): utan den kastade bältets skugga ett fel i varje bild när en skugga på banan hade ritats först, och resten av bilden ritades inte. Alla meshar som delar ett material ska ha samma uppsättning instansattribut. Smoke: marken under bältets träd är mörkare med skuggorna, och skuggan ligger längre västerut med låg sol i öster än i väster.
- **2D-träd i OB-områdena (`SurroundVeg`, `cfg.ob`):** Miljö → Horisont & Hav → "OB-områden på banan": `NONE` (standard), `AUTO` (skog, ökenväxter i ökenbiom), `FOREST`, `PALMS`, `DESERT`, `CUSTOM`. Träd slumpas över plattan (1 per 300 m² × täthet, högst 4 000, eget frö ur `seed`) och står bara på OB-mark (`localGetTerrainAt`) där marken 10 m ut åt 8 håll också är OB (`OB_INSET`), på terrängens höjd. Syns bara i spel och test (`setMode` → `SurroundVeg.modeChanged`, som också bygger om); i bygget är OB-färgen det man arbetar med. Ingen kollision: en boll där är redan OB. Sparas i `hole.surroundVeg.ob`.
- **Vegetation i omgivningen (`arcade-surround-veg.js`, `window.SurroundVeg`):** 2D-träd i ett bälte utanför plattan (20 m från kanten och `depth` m ut, 40-700, standard 250), per väderstreck som horisontens markfärger. Varje sida har en vegetation: `AUTO` (efter marken: deep rough/rough skog, i ett ökenbiom gles ökenväxtlighet; waste/sand palmer; bergshorisont gles skog; vatten och himmel inget), `NONE`, `FOREST` (banans egna trädtyper i samma proportioner, annars bibliotekets som passar biomet, högst 4), `PALMS` (träd med "palm" i namnet), `DESERT` (kaktus/buskar, lite palm), `CUSTOM` (valda i panelen, högst 8). Saknas något i biblioteket säger statusraden det. Ett träd hör till sidan med störst vikt där det står (samma vikter som horisontplanets shader), så vegetationen följer markfärgen. Träden är samma kort som de avlägsna träden på plattan (`makePropImpostor`, färg ur `propColors`), högst 6 000, en `InstancedMesh` per typ och sida; inga skuggor, inga klick, ingen kollision. Sparas som inställningar på hålen (`hole.surroundVeg`: sidor, täthet, djup, egna typer, frö), inte som objekt; byggs om vid laddning (`restoreSurrounding`) och när markfärgen eller biomet ändras. Panelen: Miljö → Horisont & Hav.
- **Markdetalj (`window.setGroundDetail`, terrängens shader):** den målade kartan har en färg per 15 cm och inget under det. Två lager brus på världspositionen läggs på färgen: fint korn (5-15 cm) som tonas ut där en pixel täcker mer än cirka 0,2 m (inget flimmer på avstånd), och stora fläckar (10-40 m), lite ljusare och torrare, som bryter upp jämna ytor även långt bort. Starkast i rough och deep rough, mindre i semi och sand, svagast på fairway, foregreen och green. Underlaget avgörs i shadern från den målade färgen med samma färgavstånd som gräsets klasskarta (`rebuildRoughMask`); biomets färger förs in med `syncGroundDetailColors` (varje bild, bara när de ändrats). Av/på i panelen Ljus & färg, sparas i `golf_ground_detail`, på som standard. Smoke: marken nära kameran varierar mer med detaljen på.
- **Färgerna i modellerna:** spelet ritar färgerna som de är skrivna (ingen färgrymdsomvandling: `renderer.outputEncoding` är linjär och spelets egna färger och canvastexturer används som de är). GLTF-laddaren märker en modells färgtexturer som sRGB, så three.js avkodade dem till linjärt utan att koda tillbaka: modellerna blev mycket mörkare än de är gjorda (en eks krona nästan svart mot gräset). `window.useAuthoredColors(model)` (vid laddning i `loadAsset`) gör att färg- och emissionstexturerna används som de är skrivna, som resten av spelet. Adminsidans förhandsvisning skickar redan ut sRGB och visar modellerna rätt; spelet visar dem nu likadant. Tonmappning (ACES) prövades: mjukare men blekare, inte påslagen.
- **Träd på avstånd som kort (impostors):** varje träd- och växttyp fotograferas en gång från sidan till en textur (`makePropImpostor`, 256 px, ortografiskt, vit omgivningsljus). En ruta vars närmaste punkt ligger mer än 150 m från kameran ritar ett kort per träd i stället för modellen (tillbaka till modeller inom 130 m): två trianglar som vrider sig runt lodaxeln mot kameran, färgade som modellen (`PROP_TINT_GLSL`, delad med modellernas shader) och belysta som om de vette mot kameran. Bara i spel- och testläget (`window.updatePropLod`, före huvudbilden); byggläget och minikartan (`window.withFullProps`) ritar alltid modellerna. Modellerna ligger kvar dolda, så ett klick väljer fortfarande trädet; korten tar inga klick och kastar inga skuggor. Mätt från marken med 600 enkla syntetiska träd: 48 000 trianglar mot 99 000 och 38 ritanrop mot 52; trädens medelfärg i bandet på avstånd 7 % ljusare än modellernas, samma yta. Riktiga trädmodeller har oftast fler trianglar, så vinsten blir större.
- **Shaderprogrammen kompileras i förväg** (`window.precompileShaders`, `renderer.compile(scene, camera)`, som också tar dolda objekt): efter starten (1,5 s), vid rundstart, hålbyte och när föremålens grupper byggs om (`schedulePrecompile`, 400 ms efter sista anropet). Förut kompilerades ett program första gången något ritades, vilket ger ett ryck i den bilden: på en tom range 6 program vid start och ett nytt (bollens glödpunkt, `SpriteMaterial`) i första slaget; nu 17 vid start och inget nytt i slaget. Glödpunkten görs av `window.ensureBallBeacon()` (dold tills en flykt visar den). Skuggpassets djupprogram täcks inte (three.js gör dem när skuggkartan ritas).
- Test: `tests/test_render_budget.js`, smoke "render budget" i `tests/smoke/arcade-smoke.js`.

## Bildtidsmätaren (2026-11)
`arcade-perf-hud.js`: `?fps=1` i adressen slår på och minns (`golf_fps`), `?fps=0` stänger av. En liten ruta överst i mitten (`#fps-meter`, tar inga tryck; byggets "Perf. Budget" är `#perf-hud`, något annat) visar bildtiden (medel senaste sekunden, bilder per sekund, värsta bilden senaste 2 s), huvudbildens ritanrop och trianglar (`PerfHud.mainPass(renderer)` direkt efter huvudrenderingen i arcade.html), ritbuffertens storlek och pixelkvot, och gräset (3D-nivå, 2D av/på med nivå, mängd, höjd och antal tuvor). Bildtiden är tiden mellan två animationsbilder, så den rymmer allt sidan gör i en bild. Test: `tests/test_perf_hud.js`.

## Byggarens ångra-lista (2026-11)
`captureEditorState` / `applyEditorState` i `arcade.html`. Listan rymmer 20 steg. Varje steg har markens höjder, vattnets höjder, föremål, block och hålens data.
- **Målning med pensel:** steget har bara de rutor om 256 px som penseln rörde (`texTiles`, lästa i `notePaintTiles` precis innan penseln ritar på dem). Förut kopierades hela bilden (4096 × 4096, 64 MiB) för varje penseldrag. Ångra/gör om tar samma rutor som de är nu (`opts.like`), så det stämmer också när ett annat verktyg är valt.
- **Vatten:** ingen kopia av vattnets bild. Den ritas om från de återställda höjderna (`rebuildWaterMask(true)`), som efter ett drag och efter laddning.
- **Hela bilden** kopieras fortfarande när målarverktyget fyller en polygon (`executeSmartPaint`) och före Rensa (`saveUndoState(true)`); hålbyggaren sparar rutan runt hålet (`texPatch`).
- **Inga tomma steg:** sudd, färga, enstaka föremål och block sparar ett steg först när klicket ändrade något (`saveUndoState(false, tillståndFöreKlicket)`). Färga ger ett steg per tryck, första gången ett föremål byter färg (`commitColorizeUndo`).
- Föremålspenseln (`_propsToolMode` BRUSH) är inte nåbar: knappen är dold och `applySculpting` släpper inte igenom verktyget PROPS.
- Test: kontrollerna "undo: …" i `tests/smoke/arcade-smoke.js`.

## Hjälptexter på pekskärm (2026-11)
En telefon eller surfplatta har inga musknappar. Texter som nämner vänster- och högerklick har därför en egen lydelse där.
- **Översatta texter:** nyckeln `<nyckel>_touch` i `i18n.js` (båda språken). `t()` väljer den när `isTouchUI()` är sann (samma prov som `window.isTouchDevice` i `arcade.html`: mobil user agent, eller Macintosh med pekpunkter, alltså iPad). Tee-studions texter ligger i `TRANSLATIONS` i `arcade.html`, men deras pekskärmslydelse ligger i `i18n.js` och hittas först.
- **Tipsraden under 3D-vyn** (`setTool` i `arcade.html`) och studiornas tips (`green-studio.js`, `fairway-studio.js`, `bunker-studio.js`, `tee-studio.js`) väljer lydelse i koden med `window.isTouchDevice()`.
- Texterna pekar på knappen som gör högerklickets jobb: Ångra punkt, Höj/Sänk, Radera i toppfältet, Rensa, UNDO LAST / CLEAR ALL.
- **Det som saknar knapp** sägs rakt ut ("kräver mus"): ta bort en enskild punkt i en färdig form, ta bort en enskild prick på en bergsrygg, gröpa ur med kuperingsverktyget.
- Test: `tests/test_touch_help.js`.

## Rundkonfigurationen (2026-11)
`arcade-round-config.js` (`window.RoundConfig`): ett kontrollerat objekt för hur en runda spelas, första steget mot inställningssidan och turneringar. Version 1:
`{ v: 1, mode: 'local', format: 'stroke', ruleset: 'standard'|'tournament', course: { code, collection: { id, plates: [{ code, version }] } | null }, players: [{ name, tee, hcp, slot }], rules: { gimmeDist, autoPutt, puttAssist, mulligans, autoConcede }, conditions: { windStrength, greenStimp, greenFirmness, altitude, temperatureC } }`.
- **`normalize()` är enda vägen in:** annan version eller inget objekt ger `null`, okända nycklar tas bort, tal kläms till sitt spann (gimme 4-20, stimp 6-14 i halvsteg, vind 0-4, temperatur −5 till 40, altitud −500 till 5000), okända värden blir standard, högst fyra spelare med hcp 0-54 i tiondelar. **Turneringens gränser kommer sist** (gimme högst 12 ft, inga mulligans), så varken popupen eller en sparad konfiguration kan lyfta dem.
- **Vid start** (`commitSettingsAndStart`): fälten läses som förut, blir en konfiguration (`fromMatchSettings`), och de kontrollerade värdena skrivs tillbaka till `window.matchSettings` (`toMatchSettings`). Den ligger i `window._roundConfig`.
- **Samlingar:** konfigurationen sparas i `sessionStorage` under `collection_config_<NYCKEL>` (`collectionKey`, samma stil som spelarna och poängen). Platta 2 och framåt läser den i `arcade-load.js` (`window._pendingRoundConfig`); `startRound` fyller då popupens fält (`window.fillSetupForm`) och startar utan popup, samma väg som en start från popupen. Förut fick man ställa in rundan på nytt för varje platta. Nyckeln rensas vid platta 1 och när rundan är slut.
- Test: `tests/test_round_config.js` och smoke "round configuration".

## Tester och CI (2026-10)
`.github/workflows/ci.yml` kör på varje PR och push till main: `unit` (`node tests/run.js`, alla `tests/test_*.js`), `api` (`tests/e2e/collections-e2e.js`, `tests/e2e/ratings-e2e.js` och `tests/e2e/approach-e2e.js` mot Postgres) och `browser` (smoke, shape och courses-e2e i Chromium). Smokeprovet jämför mot `tests/smoke/baseline.json` (nya sidfel, förlorade `window`-globaler); webbläsarens egna globaler tas från en sida på samma origin så baslinjen inte beror på Chromium-version. Se `tests/README.md`.
- **Webbläsartesterna** (`browser`-matrisen) körs bara med PR-etiketten `browser-tests` eller när flödet startas för hand (`workflow_dispatch`), för att spara Actions-minuter.
- **Halv upplösning i de tunga webbläsartesterna:** CI ritar 3D-vyn i mjukvara (SwiftShader), där en bildrutas kostnad är dess pixlar. Vid 1280 × 800 tog en bildruta sekunder, och en klickning direkt efter laddning kunde vänta över 30 s (dock-1, dock-3, courses-e2e, trust, shots-e2e föll på det). `localStorage` `golf_test_pixel_cap` (t.ex. 0,5) sänker taket i `getCapPixelRatio`; sidan sätter det aldrig själv. Dock-, trust-, shape-, catalog-, paint-, balloons-, courses- och shots-testerna sätter 0,5 (inte röktestet, blueprint och combine, som läser pixlar ur bilden). Uppmätt lokalt: en bildruta 683 → 267 ms, första klickningen efter laddning 12 → 7 s.

## Ballongjakt (minispel för barn) (2026-11)
- **Start:** hubbens Games-kort öppnar en dialog (`#modal-games`) med Ballongjakt: `arcade.html?autorun=new_build&mode=range&template=flat&practice=1&play=1&game=balloons`, alltså övningsrangen i testläge med spelet ovanpå. Inget sparas på enheten. Rangens egna paneler (sessionen och inspel) läggs undan medan spelet är uppe (`body.balloon-game`).
- **Regler** (`balloon-core.js`, testade i `tests/test_balloon_hunt.js`): en eller två spelare med var sin nivå (`near` 12-36 m, `middle` 30-70 m, `far` 60-120 m). Varje nivå har tre ballonger med en träffzon på marken (radie 4-12 m). Zonerna ligger glest, minst 3 m mellan två zoners kanter (`wellApart`), så att det aldrig är oklart vilken ballong som skulle ha poppat. En boll vars första markträff ligger inom en zon poppar ballongen och ger 1, 2 eller 3 stjärnor (nära till långt). När alla tre har poppats kommer en ny våg. Fem slag per spelare, och spelarna slår växelvis.
- **Exakt ett resultat per slag:** när slaget startar sparar `arcade.html` turens token (rundans id och slagnumret) från `minigame-shell.js` i `_rangeShotInput.minigame`. När bollen har stannat lämnas slaget till spelet (`MiniGameShell.landed`) i stället för till `RangeSession.record`. Ett slag utan landning, med en annan turs eller rundas token, eller efter rundan ger inget resultat, och turen står kvar. Ett spelbart slag förbrukar turen oavsett om det var toppat, tunt eller hade uppskattat spinn. Spelets slag bokförs inte i rangesessionen, slagbanken eller bagen, eftersom ett barns slag annars skulle flytta kontoinnehavarens klubbsnitt.
- **Landningen** är spelets egen bollflykt (första punkten som inte längre är i luften, `landX`/`landZ`) i rangens ram (`RangeSession.rangeFrame`). Svingmätaren och launch monitorn bedöms därför på samma sätt. Obs: bollflykten under 60 m är inte kontrollerad mot uppmätta slag (se Golf Combine). Hur ofta fel ballong poppar för korta och låga LM-slag är ännu inte mätt.
- Siktet går till spelarens närmaste ballong som fortfarande är uppe, vid start och vid varje turbyte. Ljudet är `AudioEngine.playPop`.
- **Launch monitor:** startkortet har "Slå med": Svingen eller Launch monitor (`SwingEngine.setInputMode`), med bryggans status (ansluten / inte ansluten), som följer bryggan medan kortet är uppe. Raden visar 📡 när LM är inmatningen. Ett LM-slag medan startkortet är uppe ger inget resultat, bara "Tryck Starta först". `arcade.html` lämnar alla range-slag till spelet när `?game=balloons` (`BalloonPlay.landed(token, utfall, indata)`).
- **Mätlogg** (`localStorage` `golf_balloon_lm_log`, högst 1 000 slag, bara LM-slag): launchvärden som de kom (och bryggans lista över uppmätta, uppskattade värden, LM:ns slagnummer), slagets sikte (`shotAimDir` i rangens ram), spelets landning, nivå, vilka ballonger som var uppe, beskedet, och LM:ns egen carry när bryggan skickade den. Resultatkortet har "⬇ Mätdata (n LM-slag)" (CSV, `BalloonValidate.toCSV`) och "Töm mätdata".
- **Jämförelsen** (`balloon-validate.js`, `npm run balloon:validate -- logg.csv [lm-export.csv] [--unit yd|m] [--side right_positive|left_positive]`): LM-appens export matchas mot loggen med `shot-reference.js` (samma launchvärden och slagnummer, aldrig gissat). LM:ns carry (radiell) och sidled läggs ut längs slagets sikte, och spelets och LM:ns landning bedöms mot samma ballonger: samma ballong, båda missar, olika ballonger, spelet poppar men inte LM, LM poppar men inte spelet. Sammanställt för alla, per nivå, per LM-carry (0–20, 20–40, 40–60, 60+ m) och för låga slag (under 12°) för sig, med spelets fel längs siktet och i sidled. Utan sidled (bara bryggans carry) jämförs bara längden. LM:ns carry är dess egen modell, ingen uppmätt landning. Test: `tests/test_balloon_validation.js`.
- **Toppade slag poppar sällan:** med regeln om första markträff landar ett slag med 3° utgångsvinkel efter 1–11 m vid 20–60 mph (spelets bollflykt), så en rullande boll poppar inte ens den närmaste ballongen på 12 m.
- Test: `npm run smoke:balloons` (`tests/smoke/balloon-smoke.js`): hubbens länk, startkortet, två spelare, ett svingmätarslag och ett LM-slag (ett resultat och ett turbyte var, inte bokförda), en popp, slutkortet och slag efter rundan.

## Minispelens gemensamma del och Färgkriget (2026-12)
- **`minigame-shell.js`** (`window.MiniGameShell`) har det spelen delar: startkortet (en eller två spelare, en nivå var eller med `shared` en för alla, sving eller launch monitor med bryggans status), turraden (`#mg-bar`, 📡 när LM är inmatningen), ordet efter ett slag (`#mg-word`), resultatkortet (`#mg-card`), väntan tills övningsrangen går att slå från, och att rangens egna paneler läggs undan (`body.minigame`). Ett spel registrerar sig (`register(id, { start, token, landed, icon })`), och bara spelet i adressen (`?game=balloons` eller `?game=paint`) är på. `arcade.html` frågar skalet efter turens token när ett slag startar (`_rangeShotInput.minigame`) och lämnar slaget till det när bollen har stannat (`MiniGameShell.landed(token, utfall, indata)`). Ett slag medan startkortet är uppe ger bara "Tryck Starta först".
- **Färgkriget** (`paint-core.js`, testat i `tests/test_paint_war.js`): en plan på marken som spelarna delar, i rutor om 1 m: nära 5–35 m ut och 24 m bred (klick med radie 5 m), mellan 15–65 m och 32 m (7 m), långt 40–120 m och 44 m (10 m). Ett slag målar rutorna vars mitt ligger inom klickens radie från första markträffen, och bara på planen. En klick som landar strax utanför kanten målar den del som når in. Klicken målar över den andras färg. Fem slag var, växelvis, och flest rutor vinner. Ensam ges stjärnor vid 15, 28 och 40 % av planen. Turerna och token fungerar som i Ballongjakt: exakt ett resultat per slag, och ett slag utanför planen förbrukar turen. Nivån väljs för hela rundan, eftersom planen delas. På nära landar ett för långt slag bortom planen, så kontroll räknas och inte längd. Ett toppat slag som landar några meter ut målar.
- **`paint-play.js`**: planen är en canvasbild av rutorna (8 px per ruta, varje målad ruta en rund klick i spelarens färg) på ett rutnät som följer marken, med en vit kant. Bilden ritas om efter varje slag. En ring i spelarens färg växer ut där bollen landade. Siktet går till planens mitt.
- Test: `npm run smoke:paint` (`tests/smoke/paint-smoke.js`): hubbens länk, startkortet med en plan för alla, planens läge, att spelare 1 målar där bollen landade, att spelare 2 med samma slag tar alla rutor, att ett slag bortom planen inte målar, resultatkortet och stjärnor ensam. Spelets slag bokförs inte i rangesessionen, slagbanken eller bagen.

## Ballongjakt: karteditorn (2026-12)
- **Egen arena** (`balloon-core.js`): tre ballonger var som helst inom `ARENA` (10–140 m ut, ±30 m i sidled). Zonens radie följer avståndet (`radiusAt`: 3 + 0,08 × avståndet, avrundat till 0,5 m, mellan 4 och 12 m). En zon når aldrig närmare utslaget än 5 m (`TEE_CLEAR`), och två zoners kanter står minst 3 m isär (`MIN_GAP`). `checkPlacement(punkter, i, plats)` ger skälet (`outside`, `tee`, `close`) eller null. `normalizeArena` läser `{ v: 1, targets: [{ along, across } ×3] }` och kasserar en kopia som bryter mot en regel. `arenaTargets` sorterar efter avstånd (närmast röd 1 stjärna, längst bort blå 3), och `presetArena(nivå)` ger en färdig nivå att bygga vidare på. En spelare i en runda bär sina ballonger (`players[i].targets`), så en ändrad arena flyttar aldrig ballongerna mitt i en runda. `newRound` tar `{ level: 'custom', arena }`.
- **Editorn** (`balloon-editor.js`, `BalloonEditor.open(arena, { onChange, onPlay, onClose })`): en karta i helskärm över rangen från utslaget till 150 m, med zonerna Nära, Mellan och Långt, en linje var 10:e meter eller yard (spelarens enhet), utslaget och ballongerna med sina zoner. Kartan står upp på en hög skärm och ligger ner (utslaget till vänster) på en bred, beroende på vilket som ger störst karta. Man drar en ballong, eller trycker på kartan för att flytta den valda. Medan en ballong dras blir zonen röd och streckad där den inte får stå, och skälet visas. Släpps den där går den tillbaka. Knapparna är Ångra (stegar tillbaka genom ändringarna), Börja om (de färdiga nära ballongerna), Spela och ✕.
- **I spelet** (`balloon-play.js`): startkortet har "🛠️ Bygg egna ballonger" ("Ändra mina ballonger" när något är byggt), och nivån "Mina 🛠️" att välja per spelare när en arena finns. Varje ändring sparas på enheten (`localStorage` `golf_balloon_arena_v1`). Spela i editorn startar en runda för en spelare på de egna ballongerna. Resultatkortet har "🛠️ Tillbaka till kartan", och ✕ under den rundan leder också tillbaka till kartan. Mätloggen har kolumnen `targets` (`along:across;...`) för rundor på egen arena, och `balloon-validate.js` läser äldre loggar utan den.
- **Från Build:** hubbens Build-dialog har "+ BALLOON HUNT" (`buildBalloonHunt()`), som öppnar `?game=balloons&build=1`, alltså karteditorn direkt. ✕ i editorn visar startkortet.
- Test: `tests/test_balloon_hunt.js` (avsnitt 6) och `balloon-smoke.js` med riktiga pekarhändelser: ogiltigt släpp går tillbaka, en ledig plats sparas, tryck flyttar den valda, tryck vid utslaget avvisas, Ångra, Spela på egna ballonger, tillbaka till kartan med bygget kvar, "Mina" efter omladdning, och kartan stående i telefonbredd.

## Målade bergskedjor bakom banan (2026-12)
Tre bergskedjor finns som färdiga modeller: Alperna (`toon_range_alps`, 444 m), Högland (`toon_range_highland`, 215 m) och Fjordväggar (`toon_range_fjord`, 324 m). De byggs av `tools/mountains/build_toon_mountains.py` (Blender) till `mountains/toon-range-<sort>.glb` med en katalogbild.
- **Form:** ett 1,5–1,7 km långt höjdfält med lågpolygonytor. Alperna är spetsiga koner i två rader, Högland rundade kullar i två rader, och Fjorden en platå med lodrät framvägg och U-dalar som öppnar sig mot vattnet. Alla kanter tonar ner till marken, och platt mark tas bort.
- **Färger:** varje yta får en färg från en palett efter höjd och lutning (snö, sten, gräs, skog, ljung, våt klippa), som de målade stenarna. Registret har `keepColors`, så snön förblir vit.
- **Framsida:** modellens +z är framsidan, och den ska vända mot banan.
- **Registret:** de har `backdropRange: true` och inga fysikformer. De visas inte i naturkatalogen utan bara på bakgrundskartans hylla, eftersom de är högre än 20 m. De skjuter ut dimman som andra bakgrundsfigurer (`backdrop.js` sceneryMaxRadius).
- **Bakgrundskartan:**
  - En kedja som ställs ut vänds mot banans mitt (`faceIn`).
  - En kedja som dras runt fortsätter vända sig mot banan, om den inte har vridits för hand.
  - "Runt om hela" ställer en kedja på varje sida (N/Ö/S/V), med foten strax bortom skogen (20 m + skogens djup + 10 m). Kontrollen mot banan går längs hela konturen, i steg om högst 20 m.
- **Över vatten:** står kedjan på en sida med hav eller sjö (Omgivning), syns vattnet framför den.
- **Skidorten** (`toon_range_skiresort`, 397 m, ⛷️) är en fjällsida mot banan. Den har tre backar som slingrar sig ner genom skogen till en by, en kabinbana och barrträd som koner (cirka 1 700 stycken) under trädgränsen.
  - **Kabinbanan:** stolpar ungefär var 75:e meter, två kablar, röda kabiner, en dalstation och en toppstation.
  - **Byn:** 16 hus och hotell med branta tak. Den står en bit upp på foten, eftersom skogen runt banan annars döljer den.
  - **Storlek:** detaljerna är lite överdrivna (kablarna 0,7 m tjocka, träden 15 m) så att de syns på 850 m avstånd, där en pixel är ungefär 1,5 m.
  - **Geometrin:** backar, lift och by delas mellan höjdfältet, färgerna och byggnaderna (`CTX`). Husen och träden målas med sin egen färg (ytlagret `tone`), resten efter höjd och lutning. Bakom krönet är rutnätet glesare (`back`), eftersom den sidan aldrig syns från banan.
  - **Filen** är 3,0 MB och har cirka 27 000 trianglar.
- **Test:** `npm run smoke:backdrop`.
- **Storlek:** filerna är 0,7–1,4 MB, eftersom ytorna är platta och varje triangel har egna hörn. De laddas bara när en bana använder dem.

## Waste area: eget utseende och vildgräs (2026-12)

Waste ser likadan ut på alla banor; biomets `wasteColor` ger färgen (ockra i öknen, beige på en sommarbana, grå på månen). En ökenplatta är helt waste (arcade-load.js fyller den med `wasteColor`), och Ritningen bygger fairway, ruff, tee och green ovanpå.

- **Marken** (arcade.html, terrängshadern, `WASTE AREA`): `uGdCols[7]` är waste-färgen; en pixel närmast den (inom 0,04, inte närmare green/fairway) är typ 5. Den får inga fyrkantiga färgfält (`pAmp *= 1 - gWaste`) utan egna: mjuka fält av packad (mörkare) och lös (ljusare) sand, svaga vindstråk i vissa fält, fint grus nära kameran, småstenar (cell 0,45 m, var fjärde, med skugga bort från solen) och större stenar längre bort (cell 2,6 m). Ytan blekas lite (mindre mättad, ×1,16). Kanten mot gräset: 12 prov på en ring om 1,1 m (först 4 snabba på 1,6 m, så insidan av en stor waste slipper dem); gräs är "inte waste och inte sand"; nära gräset fransar gräset ut i sanden efter en brusgräns, med en svag skugga. Ingen bunkerkant.
- **Klasskartan** (`rebuildRoughMask`): waste är klass 4.
- **Vildgräset** (terrain-shells.js): klass 4, inga blommor på den. Tuvor (atlasceller 1 och 3, 0,6 m) i fläckar (`clusterNoise` på grövre skala över `WASTE_PATCH` 0,6) och enstaka mellan dem; täthet `WASTE_DENSITY` × ruffens mängd, i öknen ×0,35. Färg `wasteGrassColor`: torr oliv (sommar), salvia (öken), halm (höst), blek (vinter), ingen på månen; ett biom kan ange `wasteGrassColor`. Tuvans fot smälter in i den blekta waste-färgen (`uWasteGround`).
- **Test:** `tests/test_waste_area.js`.

## Öknens färger och föremål på waste (2026-12)

- **Öknens paletter** (arcade-biomes.js, DESERT / DESERT_SUNSET / DESERT_COLD): ruffen och semiruffen är torrt gräs (oliv, blekt, vilande på vintern) i stället för röd lera och senap, fairway, green och tee är bevattnat grönt (inte neonlime), bunkersanden är ljus. En sparad bana har sin egen palett (`theme_data.config`) och behåller den; `recolorTerrain` känner fortfarande igen de gamla ökenruffarna (`#b45309`, `#9a3412`). Alla ytor ligger minst ~1800 (RGB i kvadrat) från varandra, tee nära fairway som på sommarbanan.
- **Föremål på waste** (arcade-waste-decor.js, `WasteDecor.compute`): kaktusar (saguaro), tunnkaktusar, låga buskar, stenar och stenblock, bara på WASTE och med fri mark runt (inget inom 12 / 6 / 4 / 2,5 / 8 m från fairway, foregreen, green, tee eller bunker, och inget nära ett håls green eller tees). Grupper från ett grovt brus (~40 m); över maxantalet tunnas de jämnt (lägsta lottning behålls). Öknen får alla sorter, andra världar stenar, några stenblock och lite buskar, månen bara sten. Ritas som strandens växter: typerna `waste_*` (kopior av toon_cactus, toon_cactus_b, toon_bush_low, toon_stone*, toon_boulder*) med `shoreDecor: true` ligger i `window.shoreDecor` (arcade-shore.js `rebuild` lägger till dem), sparas aldrig och väljs inte i editorn. Byggs om när strandväxterna gör det och efter varje ändring av målningen (`rebuildRoughMask` → `ShorePlants.schedule`).
- **Test:** `tests/test_waste_decor.js` (placering, världar, paletter).
- **Kaktusarna stoppar bollen** (2026-12-09): `waste_cactus` och `waste_cactus_b` behåller kaktusens hårda cylinder (`solid: true`); buskar, stenar och stenblock på waste har ingen (`physics: {}`), så småsten aldrig ger orättvisa studsar. arcade-shore.js lägger de hårda i `window._decorColliders`, och `checkCollisionCallback` provar dem med `propHitAt` efter `placedTrees` (bara inom 3 m). Palmer som ställs ut på banan har redan sin profil: stammen (TRUNK) är hård, kronan (CANOPY) mjuk som andra träd. Vakt: `test_waste_decor.js`.

- **Vinteröknens mark** (2026-12-09): en ny platta fylldes med waste bara i `DESERT`; i alla andra ökenvärldar (solnedgång, kall, vinter, höst) fylldes den med fescue, så vinteröknen blev en nästan svart marinblå yta av högt gräs (`#1e293b`) och fick inga föremål. Nu fylls varje ökenvärld med sin waste (`String(biome).indexOf('DESERT') === 0`, arcade-load.js). Den kalla öknens och vinteröknens waste är frostig ljus sand (`#c4bfb0`) i stället för skiffer (`#64748b`). Sparade banor behåller sina pixlar och sin palett. Vakt: `test_waste_decor.js`.
## Bergskedjor: årstider, sommarfilter, egna berg och stämningen Berg (2026-12)

- **Årstidspaletter.** Kedjorna målas från en 4×4-palettbild. `seasonPalettes: { winter, autumn }` i registret pekar på `mountains/toon-range-palette-{winter,autumn}.png` (byggs av `build_toon_mountains.py`, tabellen `SEASONS`). `window.applySeasonPalette(type)` byter `material.map` (sommarkartan sparas i `userData.summerMap`); anropas i `changeBiome` och när modellen laddas. Materialet delas av alla kopior, så bytet målar om alla. Vinter: snö på sluttningar och vita backar; höst: gul gräsmark, rödbrun ljung, guldiga backar.
- **`keepColors`.** `propColors` hoppar över biomtoningen (krona och stam) för modeller med `keepColors`, annars blev kedjorna orange på hösten.
- **Biomtaggen `SUMMER`.** `assetFitsBiome` låter `SUMMER` passa bara det aktiva sommarbiomet (GLOBAL), inte öknen. Kedjorna har `['SUMMER','AUTUMN','WINTER']`.
- **Egna berg från Admin.** Under Landskap finns kryssrutorna "⛰️ Bakgrundsberg" (`config.backdropRange`, bara LANDSCAPE) och "🎨 Behåll egna färger" (`config.keepColors`). Molnmodeller får flaggorna vid registreringen. Ett bakgrundsberg vänder sig mot banan, ställs ut en per sida av "Runt om hela" och visas inte i naturkatalogen. Modellens framsida ska peka mot +Z.
- **Stämningen Berg.** `MOOD_EDGES.mountain` ger grov mark (`roughColor`) på alla sidor, så skogen växer som vanligt. Efter att banan skapats (inte övningsläge) väntar `arcade-load.js` på molnmodellerna och anropar `Backdrop.surroundWithRanges({N,E,W,S})`: egna bakgrundsberg som passar biomet först, sedan Alperna (N), Skidorten (Ö), Högland (V, S). Fjordväggar ställs inte ut automatiskt (gjord för vattensidor).
- **Test:** `tests/test_biome_palettes.js` (SUMMER), `tests/test_surround_veg.js` (`keepColors`), `npm run smoke:backdrop`.


## Mesa: målade platåberg för öknen (2026-12)
- **Två modeller** från `tools/mountains/build_toon_mountains.py`: `--kind=mesa` (`toon_range_mesa`, 1,8 km lång, 228 m hög: sex stora bord med raka klippor, några buttes och spiror) och `--kind=mesa-b` (`toon_range_mesa-b`, 1,5 km, 164 m: kanjonland med tre små bord och många buttes). Formen (`mesa_height`): varje bord är en ellips med trasig kant (bruset efter vinkeln ger sidokanjoner), platt topp, en nästan lodrät klippa (~14 m i plan), ibland en avsats halvvägs ner, och en konkav talus ut mot marken. Den öppna marken mellan borden är 0 och tas bort, så banans egen öken syns där.
- **Bergarterna i lager**: alla branta ytor skärs med horisontella plan (`bmesh.ops.bisect_plane`, `MESA_LAYERS` 16, lätt lutning `MESA_DIP`), så en klippa målas i vågräta band (`MESA_STRATA`: tjocka röda lager, ett mörkt band, ett ljust lågt och ljus caprock överst) och inte som en enda hög trekant i en färg. Mörka strimmor av ökenlack (`varnish`) rinner nedför klipporna. Topparna är torr tan med salviafläckar.
- **Egen palett** (`MESA_TONES`, 16 celler som de andra kedjorna) och en egen vinterbild (`mountains/toon-range-mesa-palette-winter.png`: snö på topparna, talusen och marken). Hösten använder sommarbilden.
- **Registret**: `biomes: ['DESERT']`, så de passar alla ökenvärldar (prefixregeln i `assetFitsBiome`) och visas inte på hyllan på gröna banor. ~34 000 och ~29 000 trianglar, 3,0 och 2,6 MB; laddas bara när en bana använder dem.
- **Stämningen Öken** (arcade-load.js): en ny ökenbana får den stora mesan i norr och Mesa B i öster och väster (`surroundWithRanges`), bortom ökenväxterna; söder (bakom tee) lämnas öppen. Egna bakgrundsberg från Admin som passar öknen går först.
- Vakter: `tests/test_mesa.js` och `tests/smoke/backdrop-range-smoke.js` (sex kedjor i registret, mesorna inte på hyllan på en grön bana).
## Bergen målar sig själva (2026-12)
- **Ingen Färga-flik längre.** Byggarens MTN har bara Spline, Ridge och Stamp. Man bygger formen och trycker Bygg; resten sköter markens skuggning.
- **Skuggningen** (arcade.html, blocket `THE MOUNTAINS` före `THE SHORE`): på mark vars färg ligger närmast en ruffton (rough, deep, semi, links) och inte en spelyta, som är brant (`normal.y < 0.86`) och högre än 1,5 m, målas sten i världens bergfärg (`uMtnRock`) med vågräta band i två toner, sprickor nära kameran och trappsteg i ljuset (`gRockLook` i `GROUND_RELIEF_GLSL`). Gränsen är taggig (brus), foten och flackare fläckar blir gräs, och flackare höga avsatser får snö i vintervärldar (`uMtnSnow`). Fairway, green, tee och bunkrar målas aldrig om.
- **Färgerna** (`MTN_ROCK` och `MTN_SNOW`, `window.syncMountainLook()` varje bildruta): en bergfärg per värld, snö i WINTER, SNOW och DESERT_WINTER, av på månen. En världs config kan ge en egen `mtnRockColor`. Biombyte byter berget direkt eftersom inget ligger i kartan.
- **Bollen** ligger i den ruff som kartan har, alltså samma läge som på annan ruff. Grästuvor och blommor ställs inte på stenen (`mtnRockAt` i terrain-shells.js, samma gräns som skuggningen).
- **Gamla banor** (`terrainAutoPaint.convertOldMountains`, anropad i båda laddvägarna i arcade-load.js innan `terrainBiomeData` läses): pixlar på mark över 1,5 m som ligger närmare en av de gamla förinställningarnas toner än varje yta blir det gräs som omger dem mest (räknat på kantpixlarna strax utanför), annars världens rough. Förut gav den gamla färgen slumpläge: waste eller deep rough på NORDIC, bunker på ALPINE- och DESERT-toppar, forgreen på FOREST.
- Vakt: `tests/test_mountain_paint.js`.
## Ljusstyrka när man ställer ut modeller (2026-12)
Registrets `brightness` är en ljusförstärkning på materialet. För inbyggda modeller används den i `loadAsset` (0 eller 0,15), och för molnmodeller är det Admins "Brightness Boost". Det är aldrig en multiplikator.

**Felet:** katalogen (`getPlacementParams`) och bakgrundskartan (`backdrop.js` create) använde ändå värdet som multiplikator för inbyggda modeller. Målade träd ställdes därför ut med 15 % ljusstyrka och blev nästan svarta, och målade stenar och bergskedjor blev svarta (0).

**Rättningen:**
- Båda frågar `placeBrightnessOf` (`arcade-library.js`).
- Har redigeringspanelen sparat ett värde (`placeBrightness`), används det.
- Annars används registrets värde bara om modellen inte kommer från molnet och värdet är över 0,15, till exempel en Poly-modells 1,0 eller ett standardvärde sparat i en förinställning.
- I övriga fall blir ljusstyrkan 1.
- När en bana laddas (`savedPropBrightness` i `arcade-library.js`, anropad från `arcade-load.js`) ritas en inbyggd modell med full ljusstyrka (1) om den sparats med exakt registrets värde och det värdet är högst 0,15. Ett värde som satts för hand behålls.

## Himmel och moln (2026-12)
- **Himlens egna färger** (`SKY_PRESETS` i arcade-scene-engine.js, samma timmar som ljusets `TIME_PRESETS`): `zenith` rakt upp, `horizon` bandet vid horisonten bort från solen, `glow` färgen runt solen och horisonten under den, `glowAmt` hur långt glöden når, och molnens ljusa och skuggade toner (`cLit`, `cShade`, `cOp`). Förut färgade tidens förinställning hela himlen (citron kl. 7, orange kl. 17, knallrosa kl. 19). Nu är himlen blå uppåt och bara horisonten och området runt solen blir varma. Ljusets intensitet och färg är oförändrade (`TIME_PRESETS`).
- **Kupolen** (`paintedSkyDome`): horisontbandet blir varmare och når högre på solsidan, med en bred mjuk glöd och en tät gloria runt solen. Precis vid horisonten och under den är den dimmans färg (`uFog`), så den dimmiga marken långt bort möter himlen utan kant (kl. 19 syntes förut en hård linje ovanifrån). Dimman tar horisontens färg, lite mot glöden. Den realistiska stilens bakgrund (`skyTexture`) får samma zenit och horisont.
- **Stjärnorna** tänds först efter 19.30 och släcks 5–6.30. Kl. 19 syntes de förut som rosa prickar i solnedgången.
- **Moln** (arcade-clouds.js, `window.Clouds`): målade cumulus i en ring 1,3–4,6 km ut och 380–900 m upp. Det är en `InstancedMesh` med kort som står upprätt mot kameran, från en 2×2-atlas som målas på en canvas vid start, så inga filer behövs. Atlasens röda kanal är skuggningen (ljus topp, skuggad platt botten, en ljus kapsel per större bula) och alfa är formen. Shadern färgar i tre mjuka toner med tidens `cLit`/`cShade`, så gryning och skymning ger guld och rosa moln utan ny målning. Hälften är spegelvända. De driver med vinden (`currentWindMph`/`currentWindDir`, minst 3 m/s), runt en kvadrat på 9,2 km, och tonas ut vid kanten. Låga moln smälter in i horisontens färg. Djuptest utan djupskrivning gör att de hamnar bakom bergen. Antal, platthet, mörkare bas och opacitet per värld (`PER_WORLD`): sommar 22, höst 30, vinter 25 platta, öknarna 5–10, månen inga. Materialet är dubbelsidigt, annars syns inte de spegelvända. De byggs om när världen byts (koll varje sekund). Av med `?clouds=0` eller `localStorage golf_clouds = '0'`.
  - **Moln efter vädret (2026-12):** atlasen är nu 4×2 former (512×384 per ruta): två stackmoln, ett torn, en lång bank, ett åskmoln med städ, ett grått mulet täcke, en liten tuss och ett regnmoln med målade regnstråk. `WEATHER` (läser `window.ACTIVE_WEATHER`) väljer formerna, antalet (gånger världens), storleken, höjden, gråheten (`uGrey` drar ljustonen mot en sval grå, fortfarande tre toner), mörkare bas, molnskuggornas täckning (`Clouds.shadowCover()`, används i `syncCloudShadows`) och himlens grå (`Clouds.skyGrey()`): klart några stora moln med torn; mulet dubbelt så många, grå himmel; duggregn och regn lägre, tyngre, regnstråk; storm mörkast med tre åskmoln jämnt runt himlen; dimma bara några svaga. `setTimeOfDay` gör kupolen och dimman grå efter vädret, dämpar solens glöd och döljer solen (och kupolens solskiva) vid duggregn, regn och storm. `ParticleEngine.setWeather` bygger om molnen och sätter tiden igen innan vädrets ljusdämpning, så himlen blir blå igen vid klart. Långt bort och lågt på himlen tonas molnen mer mot horisonten (per hörn, så ett torns fot är disigare än toppen). Fortfarande ett ritanrop. Test: `tests/test_weather_clouds.js`.
- Vakt: `tests/test_sky_clouds.js`.
- Inte ändrat här: ljuset vid gyllene timmen (marken blir mörk kl. 8–19, i den realistiska stilen nästan svart kl. 18), himlen per värld (månen har blå jordhimmel) och de svävande partiklarna.

## Fescue: eget underlag (2026-12)

Fescue är ett eget underlag, skilt från djup rough, och mildare än den.
- **Palett:** nyckeln `links`, färgen `linksColor` i varje värld (`arcade-biomes.js`), knapparna `pal-links` och `sp-links` ("Fescue"), en egen färgväljare i adminens temaredigerare. `fescueColor` är fortfarande djup rough (namnet är historiskt). En bana sparad utan `linksColor` får världens färg när den laddas (`arcade-load.js`).
- **Underlaget:** `arcade-surface.js` ger `FESCUE` för färgen. Lie (`physics.js` `lieMultipliers`): 82-92 % av farten (djup rough 75-90 %), 50-85 % av spinnet (djup rough 40-80 %), ingen flyer. Rullbroms 4,50 (djup rough 5,89), studs som förut, bollen sjunker 45 % (djup rough 60 %). Lie-rutan visar FESCUE med egen gul ikon.
- **Gräset:** gräsets klasskarta har fescue som klass 5 (`rebuildRoughMask`, närmaste färg `linksColor`); `terrain-shells.js` ger den iClass 4 med egna tuvor (cell 4 och 5) och djup roughs reglage. Djup rough har kvar sina täta tuvor (cell 1, 0, 3).

## Linksfescue, utseendet (2026-12)

Fescue (eget underlag, se ovan: klass 5 i klasskartan, iClass 4 i 2D-gräset) ser ut som på en gammal torr brittisk linksbana.
- **Tuvbilder:** `tools/grass/build_tuft_atlas.py` ritar två nya celler i `grass/tuft-atlas.webp` (nu 1536 x 256, sex celler): 4 en luftig tuva av hårfina strån där en del faller över, gröna och halmfärgade om vartannat (G-kanalen är ett steg, hur torrt ett strå är), och 5 en tuva som gått i frö med fina stjälkar och öppna fröax. Fescue visar bara cell 4 och 5 (`CARD_CLASS_CELLS[5]`).
- **Färg:** `FESCUE_LINKS` i `terrain-shells.js` ger halmfärg och torrhet per värld. Uniformen `window.fescueLinksUniform` delas av 2D-gräset och markshadern i `arcade.html` (LINKS FESCUE). Strået går från tuvans grönt vid foten till halmguld upptill, och torra tuvor och gröna tuvor står om vartannat (samma brus i tuva och mark). Markshadern känner igen fescue som nionde detaljfärg (`uGdCols[8]`, gType 6). Test: `tests/test_links_fescue.js`.

- **Ljuset i gyllene timmen (2026-12).** Det målade ljuset (`TOON_LIGHT_GLSL` i arcade.html och gräskorten i terrain-shells.js) får två toner och en förstärkning per tid på dygnet via `window.toonLightUniforms` (`uToonLit` = ljusa stegets ton + förstärkning i w, `uToonShade` = skuggans ton). Tabellen är `TONE_PRESETS` i arcade-scene-engine.js och sätts i `setTimeOfDay`. Morgon och kväll har också starkare himmels- och solljus i `TIME_PRESETS`. Mitt på dagen är oförändrat.
- **Realistiska kvällen och ökenroughen (2026-12).** I realistisk stil lyser den låga solen knappt på marken, så `TONE_PRESETS.realAmb` lägger till himmelsljus (ambient) morgon och kväll, bara när `toonWorldUniform` är 0: marken är ~90 % av middagens ljusstyrka kl. 17 och ~70 % kl. 19. Ökenvärldarnas djupa rough (`fescueColor`) är torrt mörkt buskgräs i stället för rödbrunt (DESERT) och marinblått (DESERT_COLD/WINTER).
- **Miljöernas karaktär (2026-12).** Månen (`ACTIVE_BIOME === 'MOON'`, `window._skyMoon`) får i `setTimeOfDay` svart himmel, stjärnor även på dagen, ingen dis vid horisonten (dimman 900–4 200 m), vit sol, inget varmt ljus och svagt himmelsljus, så skuggorna blir mörka. `refreshSunLight` gör om hela himlen vid byte till eller från månen. Månens djupa rough är grå regolit (`#3c414d`). Partiklarna (arcade-particle-engine.js, `_baseSize`) är små korn: damm och pollen 0,28 m, eldflugor 0,45, löv och snö 0,9 (förut 2 m stora suddiga klot).
- **Varje miljös luft (2026-12).** `WORLD_AIR` / `worldAir()` i arcade-scene-engine.js: öknen får blekt varmt dis vid horisonten, blekare himmel, vitguldigt solljus och dis närmare (dimman ×0,8); vintern blek kall himmel, kallt ljus och lägre sol (solhöjden ×0,6, längre skuggor); den kalla öknen ett mellanting. Allt gånger solens styrka, så gryning och skymning behåller sin glöd. `refreshSunLight` gör om hela himlen för dessa världar. Inget gräs växer på månen (terrain-shells.js, alla klassers mängd 0 när `ACTIVE_BIOME` är MOON).
- **Jorden på månhimlen (2026-12).** arcade-scene-engine.js, `earthMesh` (`window.getEarthMesh`): ett målat klot (canvas-textur vid start, ingen fil: hav, kontinenter, öknar i torrbältena, polarisar, molnvirvlar, sömlöst runt klotet) med radie 680 m på 11 km avstånd (~7°, större än verklighetens 2°). Solen belyser det (`uSun` = solskivans riktning), så fasen följer tiden på dygnet, och kanten har en blå atmosfär. Det står lågt (~15°) över första hålets bortre ände, lite åt sidan, så det syns från tee. Följer kameran och snurrar sakta (i `animateStars`). Bara i månvärlden (`window._skyMoon`).
- **Mångrus (2026-12).** På månen (`terrainShaderUniforms.uMoonGround`, satt i `setTimeOfDay`) ritas semirough, rough, djup rough och fescue som regolit i markshadern (`MOON REGOLITH` i arcade.html): gråare dammfält, grus, småstenar och stenar med hårda skuggor bort från solen och kratrar (celler på 7 och 26 m, skål mörk mot solen och ljus kant), allt tätare ju djupare läget är. Lägena spelar som förut. arcade-waste-decor.js lägger på månen stenar även i rough och djup rough, och block i djup rough och waste.
- **Månens stenlandskap, raket och landare (2026-12).** På månen växer ingen skog: arcade-surround-veg.js `poolFor` ger varje sida som annars skulle få träd månklippor och månblock (`MOON_POOL`: `moon_crag`, `moon_crag_b`, `moon_block`, `moon_block_b`, större än katalogens, `shoreDecor` så att byggaren inte listar dem), och bakre raden blir kraterkanter (`moon_rim`). Träd som banan själv har placerat står kvar. Stenarna är `build_toon_rocks.py --palette=moon` (grå, ingen mossa), i katalogen som `moon_stone`, `moon_boulder` (+B, C) och `moon_cliff` (+B), bara i månvärlden. `tools/props/build_moon_props.py` bygger en kraschad raket (`moon_rocket`, nosen 2,4 m ner i marken via `yOffset`) och en gammal landare med flagga (`moon_lander`). arcade-waste-decor.js lägger på en månbana en raket och en landare (`wreck`, högst 2, minst 34 m från spelytor); de är hårda för bollen (`_decorColliders`), stenarna inte. Raketens kollision följer den lutande kroppen och fenorna: `physics.type: 'segments'` i prop-collision.js (hårda stavar längs linjer i modellens ram, vrids med raketen). Jordklotet skriver djup, så stjärnorna bakom det syns inte genom det.
- **Skapa ny bana: plattor, stämningar och årstid (2026-12).** `new_course.html` `CATALOG` har nu ett urval inbyggda plattor per värld med en bild ovanifrån (`plates/*.webp`, renderade i spelet, 480×270): gräsmark 11 (plan, kullar, dal, sjö, två sjöar, ö, bäck, kust, högland, skål, sanddyner/links), öken 7, månen 5. Varje kort är en mall i `applyStarterTemplate`; Admins plattor (`/api/starter-plates`) läggs in efter den plana. Månkortet visas (det var dolt). Stämningarna är sju: Skog, Vid havet, Berg, Öken, Links (gräsmarkens dyner, start på links-fescue, havet i norr och links-mark med glest med träd runtom: ny omgivningsfärg `linksColor` → `SPARSE`), Vinter (kullar i `WINTER`) och Månen (nedslagsbassäng). En stämnings platta är ett av korten och tänds när stämningen väljs. En ny platta startar på vanlig rough (förut djup rough över allt); Links på links-fescue, vintern på snö (vinterns djupa rough), öknen på waste. `fetchCloudBiomes` sätter inte längre `changeBiome('ALL')` när svaret kommer: den använder den redan valda biomen, så en vald vinter blir inte sommar när databasen svarar sent. Byggaren har årstidsknappar överst i Miljö → Horisont (`renderSeasonButtons`, `setSeason`; inte på månen). Sidan tar språket från i18n.js (`getGolfLanguage`), inte från en `GolfI18n` som inte finns. Test: `tests/test_new_course_flow.js`.
- **Designade startplattor (2026-12).** De gamla plattorna var en sinusvåg eller en perfekt cirkel var (runda sjöar, en ring som ö, en kanjon som en stege, en ås som en rad cirklar). `arcade-plates.js` (`window.PlateKit`) beskriver nu varje platta som rena funktioner över plattans koordinater (x öster, y norr, −300..300 m): `height(x, y)`, `water(x, y)` och `paint(x, y)` (en palettnyckel eller null). Verktyg: seedat gradientbrus (`fbm`, `ridged`), organiska klumpar (radie som varierar med brus runt en cirkel: vikar och uddar), slingrande linjer (`meander`), terrasser och kratrar. `applyStarterTemplate` (arcade-load.js) använder PlateKit först (`PlateKit.apply`: höjder per hörn, vatten per hörn där marken ligger under vattenytan, färg ritad i 1024 px och uppskalad utan utjämning så varje pixel är en exakt palettfärg); platta plattor och äldre id som inget kort visar går genom de gamla generatorerna. Gräsmark: Parkland (`hills`), Slingrande dal, Höglandsbrant, Rullstensås (`esker`, med dödisgropar), Sjö med vikar, Sjökedja (`lake_chain`), Ö-green (greenen målad på ön), Slingrande bäck, Kust med udde (strand som tunnas ut under klipporna), Linksdyner (`dunes` på gräs). Öken: Sanddyner (`dunes` i öknen: tvärdyner med flack lovartsida och brant läsida), Röd kanjon (väggar i tre avsatser), Mesor (`mesas`), Badlands, Torr flodfåra (sandbotten, flätad), Oas. Månen: Nedslagsbassäng (centraltopp, avsatser, kant, ejekta), Kraterfält (`crater_field`), Rynkås (`wrinkle_ridge`), Lavaränna. Kortens bilder renderas direkt från PlateKit: `node tools/plates/render_plate_previews.js <mapp>` (strålföljd snedvy med sol, skuggor, vatten och världens palett, höjden ×2), sedan webp i `plates/`. Spelets egen byggvy visar marken som kamouflage på avstånd och reliefen försvinner i diset, därför inte skärmbilder. `recolorTerrain` mappar nu även vattnets färg (förut blev målat vatten närmaste gräsfärg vid ett palettbyte och lästes som GREEN i smala kanter). Test: `tests/test_plates.js`.
- **Målade fält i ruffen utan kamouflage (2026-12).** Shaderns målade fält (PAINTED GROUND, uToonWorld) byggde på ett rutnätsbrus med 9 m celler och två hårda steg, vilket ovanifrån blev ett fyrkantigt kamouflage. Nu vrids bruset bort från rutnätets axlar och böjs av en långsam förskjutning, så fälten blir runda fläckar på 15–40 m med mjukare kanter och lägre kontrast. Målningen på duken är oförändrad.
- **Fjordväggar, is på månen och palmer vid vatten (2026-12).** Stämningen "Vid havet" ställer automatiskt ut Fjordväggar på båda havssidorna (Ö och V, `arcade-load.js`). På månen är vattnet is (`arcade-water.js` MOON ICE, `uIce`): blekt blågrått, oregelbundna flak med sprickor, frostprickar och vit kant, utan vågor, spegling eller solglitter; isfärgerna finns i månpaletten (`arcade-biomes.js`). Vid isen läggs grå månstenar i stället för vass och näckrosor, och i öknen växer palmdungar 4,5–10 m från vattnet, minst 8 m från spel (`arcade-shore.js`, `shore_palm` med palmens träffyta). Stranden byggs om när världen byter mellan jord, måne och öken. Landaren är nu 11 m hög.
- **Havet utan skarv och grå bunkerkant på månen (2026-12).** Kustplattan markerar sitt vatten som hav (`ocean: true` i `arcade-plates.js`), så den startar med vattentypen OCEAN (`oceanColor`). Havssidorna runt plattan (`surroundMat`, `oceanSides`) får samma djupton och himmelsspegling som plattans vatten, så de möts utan skarv. Med hav på någon sida ligger marken runt plattan på -0,6, strax under plattans vatten (-0,5); på -0,1 syntes trappsteget som en ljus hårfin linje över havet. Landkanterna är låsta på 0 och täcker den. På månen är bunkerkantens jordskärning grå i stället för brun (`uMoonGround`); isen tolkas som sand där, och utan detta fick den en orange ring.

