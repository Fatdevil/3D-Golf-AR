# Plan: underlaget som ett eget nummer

*Skriven 2026-12-23. Uppdaterad samma dag med nyanser och tuvornas färg. Status: **leverans 1, 2 och 3a är klara** (numren sparas med banan, spelet läser dem, och säsongsbytet och markens shader går på dem). Leverans 3b är klar för deep rough, ruff och fescue; leverans 4 återstår.*

## Kort

I dag finns bara en bild av marken. Spelet tittar på färgen under bollen och gissar vilket underlag det är. Planen är att spara en **underlagskarta** bredvid bilden: ett nummer per bildpunkt (1 = ruff, 4 = green, 9 = fairway och så vidare). Bollen läser numret. Bilden är bara utseende.

- Kartan får samma rutnät som marken, 4096 × 4096 punkter om 15 cm. Då går gränsen mellan underlagen där man ser den.
- Den sparas exakt, till skillnad från bilden som sparas som JPEG.
- Varje underlag kan ha flera **nyanser**, till exempel fem sorters deep rough. De ser olika ut men spelas exakt lika.
- Ingen ändring i databasen behövs.
- Arbetet delas i fyra leveranser. Efter den andra är bollens underlag helt frikopplat från färgen. Efter den tredje (3a och 3b) är även utseendet det, och nyanserna finns.

## Vad som är fel i dag

Uppmätt i det riktiga spelet i Chromium: ett genererat par 4-hål, där varje målad form jämfördes med vad spelet sedan läste. Hålets målade yta är cirka 13 000 m².

| Läge | Fel underlag | Var |
|---|---|---|
| Sommar, osparad | 41 m² (0,3 %) | bara i kanterna |
| Sommar, sparad och öppnad igen | 157 m² (1,2 %) | nästan bara i kanterna |
| Höst, sparad | 95 m² | kanterna |
| Vinter, sparad | 113 m² | kanterna |
| **Vinter, klippränder målade på vintern** | **5 212 m² (40 %)** | **mitt i fairwayen** |

Det vanliga felet är alltså litet, tack vare filtret i `arcade-surface.js`. Men två saker är värre:

1. **En ny färg kan förstöra spelet utan att någon ser det.** Vinterfairwayens ljusa rand ligger närmare foregreen än fairway. Längs en 60 m lång linje på fairwayen läste spelet 56 punkter som fairway och 65 som foregreen. Snöpaletten har samma fel enligt uträkning på färgerna.
2. **Färgerna är låsta till varandra.** Tee och fairway skiljer bara 5 färgsteg på sommaren. Varje ny palett, nytt klippmönster eller nytt underlag måste passas in bland de andra. Barr/bark i `plan-bantyper.md` skulle behöva en egen färg i alla tio paletter.

Gissningen görs dessutom på **19 ställen med olika regler**, inte ett:

| Vad | Fil |
|---|---|
| Läget och bollens fysik (gemensam regel, med filter) | `arcade.html` `localGetTerrainAt`, `physicsTerrainAt` |
| Mobilsidan (samma färger men **utan** filter, så läget kan skilja från datorn) | `arcade_mobile.html` |
| Höjdmätarens text, greenmasken, gräsets karta | `arcade.html` |
| Trädpenseln och skogsytan, "undvik fairway och green" (fast regel för sommarfärger: **skyddar inte fairwayen på hösten och vintern**) | `arcade.html`, `smart-builder.js` |
| Löven, markens detaljnivå, omgivningens gräs vid plattans kant | `arcade-leaves.js`, `terrain-chunks.js`, `arcade.html` |
| Byggarens lagningar: `groundAround`, `healTeeSurroundings`, `healGreenSurroundings`, `cleanGhostFairways`, `adoptExistingGreen` | `smart-builder.js` |
| Linksbanans fescue | `arcade-osm-import.js` |
| Byte av säsong (`recolorPixels`, borta sedan leverans 3a) | `arcade.html` |
| Markens skuggning (vad som ritas som ruff, sand, waste) | `arcade.html`, shadern (`uGdCols`) |

## Lösningen

### 1. En underlagskarta: ny fil `surface-map.js`

- `Uint8Array` med 4096 × 4096 nummer, 16,8 MB. Dagens färgkopia (`terrainBiomeData`) tar 67 MB och kan tas bort när ingen läser den längre.
- Numren är de som redan finns i `arcade-surface.js`: 1 ROUGH, 2 SAND, 3 WASTE, 4 GREEN, 5 TEE, 6 FOREGREEN, 7 OB, 8 WATER, 9 FAIRWAY, 10 SEMI-ROUGH, 11 DEEP ROUGH, 12 FESCUE. 0 betyder "inte satt" och läses som ruff. **Ett nummer byter aldrig betydelse**; nya underlag får nästa lediga (upp till 31).
- Samma byte bär också **nyansen**: fem bitar för underlaget och tre för nyansen (avsnitt 6). Det kostar inget extra minne, och nyansen kan aldrig hamna i otakt med underlaget. Formatet ska ha nyansen med **från början i leverans 1**, så att sparade banor inte behöver ändras senare.
- Ingen läser byten direkt. `SurfaceMap.typeAt` ger underlaget och `SurfaceMap.toneAt` nyansen. Bollen, läget och reglerna använder bara den första.
- Fysiken får samma namn som i dag (`'FAIRWAY'` …). `physics.js` ändras inte.
- Vägar (`Roads.typeAt`), vatten (`WaterCore`) och OB utanför plattan läggs ovanpå precis som nu.

### 2. En enda väg in: `Ground`

Det här är planens viktigaste del. I dag ritar sju filer direkt på markens bild. Om en enda av dem glömmer numret ser marken rätt ut men spelas fel. Därför ska all målning gå genom ett litet lager som alltid gör båda sakerna:

| Anrop | Ersätter |
|---|---|
| `Ground.fill(form, 'FAIRWAY', färg, {nyans, mjuk kant})` | fairway, tee, bunker, green, Smart Paint, damm |
| `Ground.stroke(form, bredd, 'ROUGH', färg)` | ringarna av ruff och semi-ruff, penseln |
| `Ground.decorate(...)` | klippränder: **bara färg, aldrig nummer** |
| `Ground.capture(ruta)` / `Ground.restore(...)` | marken under en form (`origCanvasPixels`), Ångra och Gör om |
| `Ground.fillAll('ROUGH')` | ny platta, mallarna, "rensa allt" |

**Hur numret sätts:** formens kant räknas ut rad för rad, och en bildpunkt får numret när dess mitt ligger innanför. En suddad kant följer formens egen linje. (Planen var först att rita formen en gång till på en hjälpyta, men penseln kan ha 250 m radie och det blev för tungt.) Den mjuka penseln räknar ihop hur mycket färg varje punkt har fått under draget och byter nummer vid hälften.

Ett test i `npm test` ska slå larm om någon fil ritar på markens bild utanför `Ground`.

### 3. Sparning och laddning

- Läggs i `terrain_heightmap` som ett nytt fält, `surface`, bredvid `ground` och `water`. Det fältet skickas redan orört genom servern, startplattorna, utkasten och mobilsidan. Därför behövs **varken ny kolumn eller ändrad server**, och kartan kan inte hamna i otakt med höjderna.
- Packning: varje rad jämförs med raden ovanför och lika värden i följd slås ihop. Uppmätt, och exakt lika efter uppackning:

| Bana | Underlagskartan | JPEG-bilden (som jämförelse) |
|---|---|---|
| Ett hål | 18 kB | 187 kB |
| En platta från Old Course (28 % fläckig fescue, svår att packa) | 276 kB | 613 kB |

- Uppackning cirka 25 ms. Extra komprimering (deflate) halverade storleken men gjorde uppackningen betydligt långsammare i testmiljön, så den utelämnas.

### 4. Byte av säsong

Varje bildpunkt vet sitt nummer. Färgen flyttas från underlagets (och nyansens) gamla färg till dess nya, och klippränderna följer med. Dagens gissning av närmaste färg behövs inte. Bilderna som Ångra och formerna sparar bär fortfarande med sig vilken palett de togs i, men omfärgningen blir säker.

### 5. Markens skuggning

Shadern gissar också ur färgen när den väljer hur ruff, sand och waste ska ritas. Så länge den gör det kan en ny färg fortfarande ge fel *utseende*, även om bollen har rätt. Shadern får därför underlagskartan som en egen textur, plus en förenklad version i 1024 punkter för långt håll så att det inte flimrar.

### 6. Nyanser

Ett underlag kan se ut på flera sätt utan att spelas annorlunda.

| Värde | Betyder | Vid byte av säsong |
|---|---|---|
| 0 | Standard, färgen som i dag | Säsongens vanliga färg |
| 1–5 | Färdig nyans | Nyansens egen färg för den säsongen |
| 6 | Ledig | |
| 7 | Fri färg | Flyttas lika mycket som underlagets standardfärg |

- **Först: deep rough, ruff och fescue.** Deep rough får Mörk, Frodig, Torr, Gyllene och Brun. Ruff och fescue får sina när deep rough ser bra ut. Tekniken är densamma för alla underlag, så fler kan läggas till senare.
- **Färgerna** läggs i `arcade-biomes.js` bredvid paletterna. Varje nyans räknas först fram ur säsongens vanliga färg och justeras sedan för hand där det behövs. Vinter, snö och måne behöver säkert egna färger: vinterns deep rough är nästan vit, och en brun nyans går inte att räkna fram ur vitt. En palett från adminsidan som saknar nyanser får de inbyggda.
- **I Smart Paint** visas en rad med färgrutor under det valda underlaget, i den säsong som gäller. Standard är förvald, så den som inte bryr sig märker ingenting. Fri färg ligger kvar sist på raden: den ändrar bara färgen, och underlaget är det som är valt.

**Begränsningar att känna till:**

- En fairway målar sin ring av ruff och semi-ruff i standardnyansen varje gång den ändras. Det som är handmålat i ringen skrivs över, precis som i dag.
- Omgivningen utanför plattan följer kantens underlag men använder standardnyansen. En brun deep rough ända ut i kanten får alltså en synlig gräns.

### 7. Tuvornas färg

I dag får alla tuvor av samma sort en enda färg ur säsongens palett (`base` i `terrain-shells.js`: `uRoughCol`, `uDeepCol` …). Målas marken i fem nyanser blir tuvorna ändå lika.

- `base` läses i stället ur markens bild vid tuvans rot. Bilden (`biomeTex`) skickas redan till gräset, och vattenkartan läses redan på samma sätt.
- Allt annat räknas redan ur `base`: tuvans fot, strånas ton, driften mellan varmare och kallare grönt och hur tuvorna smälter in i marken på håll. Därför räcker det att ändra på ett ställe, och både färdiga nyanser och fri färg fungerar.
- Vilken *sorts* tuva som växer (ruff, deep rough, fescue) och hur hög och tät den är kommer från underlagets nummer. Nyansen ändrar bara färgen.
- Ligger roten i kanten mellan två underlag kan färgen vara en blandning av båda. Där används palettens färg.
- Ett grafikkort som inte kan läsa texturer i vertex-steget behåller palettens färg.

### Gamla banor

De kan bortses från, och ingen gammal bana i databasen behöver räknas om. Men startplattorna och de publicerade banorna är också "gamla" den dag detta släpps. Förslag: saknas `surface` körs dagens färggissning **en gång** vid laddning och resultatet blir banans karta (cirka 0,4 s i mätningen, utan filtret). Koden finns redan, så det kostar nästan inget, och inget slutar fungera.

## Leveranser

| # | Innehåll | Storlek | Märks av spelaren |
|---|---|---|---|
| 1 | `surface-map.js` (med plats för nyans), `Ground`, all målning och Ångra genom `Ground`. **Skuggläge:** numren skrivs men spelet läser fortfarande färgen, och ett webbläsartest jämför de två. | Störst | Nej |
| 2 | Spara och ladda, dator och mobil. Läget, fysiken, gräset, trädpenseln och de andra läsarna går över till numret. | Medel | **Ja: rätt underlag alltid, samma på mobil och dator** |
| 3a | Säsongsbyte per nummer, och shadern läser kartan. | Medel, mest att granska med ögonen | Färger kan ändras fritt |
| 3b | Nyanser: färgerna, rutorna i Smart Paint, fri färg och tuvornas färg. Först deep rough, sedan ruff och fescue. | Medel, mest att välja färger | **Ja: flera sorters deep rough, med tuvor i samma färg** |
| 4 | Städning: färggissningen blir kvar bara för gamla banor. `terrainBiomeData` tas bort (`healTee…` och `healGreen…` togs bort redan i leverans 2). Uppdatera `SYSTEM_MAP.md`. | Liten | Mindre minne |

Skuggläget i leverans 1 är skyddet: om en målning har missats syns det i testet innan något har bytts ut.

**Gjort i leverans 1:** snölagret, `paintNaturalTerrain` och `paintNoisyBrush` i `terrain-auto-paint.js` anropades aldrig (`window.applySnowLayer` finns inte). De togs bort i stället för att byggas om. Snödelen i `arcade-surface.js` är kvar till leverans 4.

### Leverans 1: hur det gick (2026-12-23)

- 106 rader i sju filer ritade direkt på marken. Alla går nu genom `Ground`, och ett test i `npm test` stoppar nya.
- **Bilden är oförändrad:** marken jämfördes med den gamla koden efter varje steg (bygga, flytta, ta bort, ångra, byta säsong, Smart Paint, penseln, startplattorna) och var identisk i varje bildpunkt.
- **Numren stämmer med färgerna** i allt utom kanterna: 33 m² skiljer på ett helt hål, 0 m² mer än 0,7 m från en kant. Undantagen är färgens fel: vinterns klippränder (fairway läses som foregreen), rutnätet i Grid Studio (66 m² ruff läses som green) och mitten av en mycket mjuk pensels kant.
- Ångra, gör om och säsongsbyten ger tillbaka exakt samma nummer.
- **Minne och tid:** spel tar inget extra minne. I byggaren 17 MB när något målats, och cirka 0,6 s en gång första gången en sparad bana ändras (mätt i testmiljön).
- Snölagret och de oanvända målarverktygen i `terrain-auto-paint.js` är borttagna. Snödelen i `arcade-surface.js` ligger kvar till leverans 4.

### Leverans 2: hur det gick (2026-12-23)

- **Sparning:** `terrain_heightmap.surface`, exakt och utan ändring på servern. Ett hål tar 16 kB (bilden 179 kB) och packas på cirka 20 ms.
- **Alla läsare** går på numret: läget, bollfysiken, gräset, greenmasken, trädpenseln och skogsytan, byggarens markval och borttagning, linksfescuen från OpenStreetMap och mobilsidan. Ett test i `npm test` stoppar kod som läser underlaget ur färgen.
- **Det avgörande testet håller:** varje palettfärg och varje bildpunkt byttes mot en annan färg. Inget av 66 049 lägen ändrades, inte heller gräset eller greenen.
- **Mobil och dator** ger samma underlag i alla 66 049 punkter, också för en bana utan nummer (mobilen har fått datorns regel).
- **Så fel var färgen:** samma vinterhål med klippränder och en brunmålad deep rough läst ur färgen gav fel underlag i 2 % av punkterna, mest fairway som foregreen och deep rough som semi-rough.
- **Minne:** en bana med nummer tar 17 MB mer när den spelas. En bana utan nummer spelas som förut och får sina nummer när den byggs på eller sparas.
- `healTeeSurroundings` och `healGreenSurroundings` anropades aldrig och är borttagna.
- **Ett gammalt fel rättat på vägen:** en borttagen green målades tillbaka när fairwayn lades om, så den låg kvar på marken utan flagga. Kvar är ett ovanligt läge: har en bunker flyttats in över greenen innan greenen tas bort, blir en kant av green kvar runt bunkern (bunkerns sparade bild av marken).
- **Kvar till 3a:** markens shader gissar fortfarande ur färgen när den ritar. En brun deep rough spelas och får tuvor som deep rough, men markens mönster kan bli ett annat underlags.

### Leverans 3a: hur det gick (2026-12-23)

- **Säsongsbytet** (`surface-look.js` `recolour`): varje punkt går från sitt underlags gamla färg till den nya. Avvikelsen följer med, så klippränder, brus och en egen färg behålls. En kantpunkt som är en blandning av två underlag blir samma blandning i de nya färgerna. Tar 0,26 s mot 2,6 s förut (uppmätt på samma maskin). Fram och tillbaka genom höst, vinter, öken och måne skiljer högst 0,003 % av punkterna mer än två färgsteg, och numren ändras aldrig. Borttaget: gissningen, det särskilda skyddet för bergfärger och brusberäkningen.
- **Shadern** läser en egen textur av numren (`uSurfMap`, 2048², fyra bitar per kanal). Ett nummer kan inte filtreras (mellan 4 och 6 ligger 5), så varje underlag har en kod som kan det. Bara två underlag vars koder ligger mitt emot varandra kan få ett tredje mellan sig, högst 4 cm brett (intill målad OB 14 cm).
- **Samma utseende:** ett helt hål och sex målade ytor i sommar, höst, vinter, öken och måne, gammal mot ny bild. 0–3,5 % av bildpunkterna skiljer sig synligt, nästan alla i kanter: bunkerkanten är jämnare och den röda ringen runt OB i spelläge är nästan borta.
- **Färgen är fri:** med hela marken i en enda grå färg ritas bunkern ändå som bunker (`SURF_PART=look`).
- **Banor utan nummer** gissas nu när de först ritas (~0,2 s, 17 MB), även i spel, eftersom shadern behöver numren. Mobilsidan gör som förut.
- **Kostnad:** nummertexturen tar 8 MB och ~11 MB på grafikkortet. Shadern gör lika många läsningar som förut. I programvarugrafik tar en bild ~15 % längre, men det beror på formatet (med åtta bitar per kanal är det 3 %); riktiga grafikkort läser det direkt. **Inte uppmätt på en riktig telefon.**
- **Kvar:** en inbyggd palettfärg måste fortfarande gå att skilja från de andra (`test_biome_palettes.js`), för banor utan nummer och startplattorna. Tuvorna tar fortfarande färgen från paletten (3b).

### Leverans 3b, deep rough: hur det gick (2026-12-25)

- **Färgerna** ligger i en egen fil, `surface-tones.js`, inte i `arcade-biomes.js`: de räknas fram ur säsongens färg så som den *visas* (färgplanen), så adminsidans paletter får också nyanser. Snö och måne har egna.
- **Säsongsbytet** räknar varje nyans som en egen färg: fram och tillbaka ger exakt samma färg.
- **Tuvorna** får nyansen som ett färgsteg när de placeras, ur nyansens nummer och inte ur markens bild, så en kant mellan två nyanser blandas aldrig. Bara den fria färgen läses ur kartan. Ett uppslag i grafikkortet för varje hörn provades först och gjorde tjockruffen 9 % långsammare.
- **Ruff och fescue** (samma dag): samma fem nyanser med egna färger. Fescuens mark och tuvor dras mot halmfärg efteråt, så halmen tar samma färgsteg som nyansen. Omålad fescue är oförändrad.

## Tester

- **Ren kod:** packning fram och tillbaka på tom, enfärgad, fläckig och slumpad karta; numren är låsta; ingen ritar utanför `Ground`.
- **I webbläsaren:** bygg ett hål i varje säsong med varje klippmönster och kontrollera att varje punkt har rätt nummer. Spara, ladda, byt säsong, ångra och gör om: kartan ska vara **exakt** densamma, inte bara nästan.
- **Det avgörande testet:** måla om hela paletten i slumpade färger. Inget läge och inget slag får ändras.
- **Nyanser:** samma slag och samma läge i alla nyanser av ett underlag. Byt säsong fram och tillbaka: underlag och nyans är oförändrade.
- **Tuvorna:** skärmbilder av varje nyans i varje säsong, nära och på håll. Tuvor och mark ska höra ihop.
- **Mobil mot dator:** samma läge i samma punkter.
- **Fysiken:** samma slag på plan fairway, green och sand ger samma resultat som före bytet.

## Risker

| Risk | Hantering |
|---|---|
| En målning missas och marken ser rätt ut men spelas fel | `Ground` som enda väg, testet som förbjuder annat, skuggläget |
| Ångra eller en borttagen form lägger tillbaka bilden men inte numret | `capture` och `restore` hanterar alltid båda tillsammans |
| Mjuk pensel: flera svaga drag blir tillsammans en synlig yta | Täckningen räknas ihop under hela draget, inte per stämpel. Ska provas först i leverans 1 |
| Flimmer på långt håll när shadern läser nummer | Den förenklade kartan på avstånd; jämförs med dagens bild |
| Tuvorna läser markens bild och kostar mer på mobilen | Läses en gång per hörn, som vattenkartan. Mäts i 3b |
| Många nyanser gånger många säsonger blir mycket färgarbete | Räknas fram först, justeras för hand bara där det behövs |
| Mobilens minne: 17 MB till | Färgkopian på 64 MB behövs då bara för att rita och kan släppas när den är uppladdad |

## Beslut

- **Nyanser:** färdiga nyanser är huvudvalet och fri färg finns som extra. *Bestämt 2026-12-23.*
- **Tuvorna** får markens färg. *Bestämt 2026-12-23.*
- **Fri färg** ändrar bara färgen. Underlaget är det som var valt innan. *Följer av nyanserna.*
- **Leverans 1** godkänd och byggd 2026-12-23.
- **Leverans 2** godkänd och byggd 2026-12-23.
- **Leverans 3a** godkänd och byggd 2026-12-23.
- **Kvar:** när leverans 3a ska börja.
