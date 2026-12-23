# Plan: underlaget som ett eget nummer

*Skriven 2026-12-23. Status: förslag, ingen spelkod är ändrad.*

## Kort

I dag finns bara en bild av marken. Spelet tittar på färgen under bollen och gissar vilket underlag det är. Planen är att spara en **underlagskarta** bredvid bilden: ett nummer per bildpunkt (1 = ruff, 4 = green, 9 = fairway och så vidare). Bollen läser numret. Bilden är bara utseende.

- Kartan får samma rutnät som marken, 4096 × 4096 punkter om 15 cm. Då går gränsen mellan underlagen där man ser den.
- Den sparas exakt, till skillnad från bilden som sparas som JPEG.
- Ingen ändring i databasen behövs.
- Arbetet delas i fyra leveranser. Efter den andra är bollens underlag helt frikopplat från färgen. Efter den tredje är även markens utseende det.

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
| Byte av säsong (`recolorPixels`) | `arcade.html` |
| Markens skuggning (vad som ritas som ruff, sand, waste) | `arcade.html`, shadern (`uGdCols`) |

## Lösningen

### 1. En underlagskarta: ny fil `surface-map.js`

- `Uint8Array` med 4096 × 4096 nummer, 16,8 MB. Dagens färgkopia (`terrainBiomeData`) tar 67 MB och kan tas bort när ingen läser den längre.
- Numren är de som redan finns i `arcade-surface.js`: 1 ROUGH, 2 SAND, 3 WASTE, 4 GREEN, 5 TEE, 6 FOREGREEN, 7 OB, 8 WATER, 9 FAIRWAY, 10 SEMI-ROUGH, 11 DEEP ROUGH, 12 FESCUE. 0 betyder "inte satt" och läses som ruff. **Ett nummer byter aldrig betydelse**; nya underlag får nästa lediga.
- Fysiken får samma namn som i dag (`'FAIRWAY'` …). `physics.js` ändras inte.
- Vägar (`Roads.typeAt`), vatten (`WaterCore`) och OB utanför plattan läggs ovanpå precis som nu.

### 2. En enda väg in: `Ground`

Det här är planens viktigaste del. I dag ritar sju filer direkt på markens bild. Om en enda av dem glömmer numret ser marken rätt ut men spelas fel. Därför ska all målning gå genom ett litet lager som alltid gör båda sakerna:

| Anrop | Ersätter |
|---|---|
| `Ground.fill(form, 'FAIRWAY', färg, {mjuk kant})` | fairway, tee, bunker, green, Smart Paint, damm |
| `Ground.stroke(form, bredd, 'ROUGH', färg)` | ringarna av ruff och semi-ruff, penseln |
| `Ground.decorate(...)` | klippränder: **bara färg, aldrig nummer** |
| `Ground.capture(ruta)` / `Ground.restore(...)` | marken under en form (`origCanvasPixels`), Ångra och Gör om |
| `Ground.fillAll('ROUGH')` | ny platta, mallarna, "rensa allt" |

**Hur numret sätts:** formen ritas en gång till, osynligt, på en liten hjälpyta. Där den täcker minst hälften av bildpunkten sätts numret. Då följer numret exakt samma form som färgen, även för runda hörn och mjuka kanter. Provat: 14 målningar för ett helt hål tog 53 ms.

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

Varje bildpunkt vet sitt nummer. Färgen flyttas från underlagets gamla färg till dess nya, och klippränderna följer med. Dagens gissning av närmaste färg behövs inte. Bilderna som Ångra och formerna sparar bär fortfarande med sig vilken palett de togs i, men omfärgningen blir säker.

### 5. Markens skuggning

Shadern gissar också ur färgen när den väljer hur ruff, sand och waste ska ritas. Så länge den gör det kan en ny färg fortfarande ge fel *utseende*, även om bollen har rätt. Shadern får därför underlagskartan som en egen textur, plus en förenklad version i 1024 punkter för långt håll så att det inte flimrar.

### Gamla banor

De kan bortses från, och ingen gammal bana i databasen behöver räknas om. Men startplattorna och de publicerade banorna är också "gamla" den dag detta släpps. Förslag: saknas `surface` körs dagens färggissning **en gång** vid laddning och resultatet blir banans karta (cirka 0,4 s i mätningen, utan filtret). Koden finns redan, så det kostar nästan inget, och inget slutar fungera.

## Leveranser

| # | Innehåll | Storlek | Märks av spelaren |
|---|---|---|---|
| 1 | `surface-map.js`, `Ground`, all målning och Ångra genom `Ground`. **Skuggläge:** numren skrivs men spelet läser fortfarande färgen, och ett webbläsartest jämför de två. | Störst | Nej |
| 2 | Spara och ladda, dator och mobil. Läget, fysiken, gräset, trädpenseln och de andra läsarna går över till numret. | Medel | **Ja: rätt underlag alltid, samma på mobil och dator** |
| 3 | Säsongsbyte per nummer, och shadern läser kartan. | Medel, mest att granska med ögonen | Färger kan ändras fritt |
| 4 | Städning: färggissningen blir kvar bara för gamla banor. `healTee…`, `healGreen…` och `terrainBiomeData` tas bort. Uppdatera `SYSTEM_MAP.md`. | Liten | Mindre minne |

Skuggläget i leverans 1 är skyddet: om en målning har missats syns det i testet innan något har bytts ut.

**Kan göras direkt:** snölagret, `paintNaturalTerrain` och `paintNoisyBrush` i `terrain-auto-paint.js` anropas aldrig (`window.applySnowLayer` finns inte). De och snödelen i `arcade-surface.js` kan tas bort först, så att de inte behöver byggas om.

## Tester

- **Ren kod:** packning fram och tillbaka på tom, enfärgad, fläckig och slumpad karta; numren är låsta; ingen ritar utanför `Ground`.
- **I webbläsaren:** bygg ett hål i varje säsong med varje klippmönster och kontrollera att varje punkt har rätt nummer. Spara, ladda, byt säsong, ångra och gör om: kartan ska vara **exakt** densamma, inte bara nästan.
- **Det avgörande testet:** måla om hela paletten i slumpade färger. Inget läge och inget slag får ändras.
- **Mobil mot dator:** samma läge i samma punkter.
- **Fysiken:** samma slag på plan fairway, green och sand ger samma resultat som före bytet.

## Risker

| Risk | Hantering |
|---|---|
| En målning missas och marken ser rätt ut men spelas fel | `Ground` som enda väg, testet som förbjuder annat, skuggläget |
| Ångra eller en borttagen form lägger tillbaka bilden men inte numret | `capture` och `restore` hanterar alltid båda tillsammans |
| Mjuk pensel: flera svaga drag blir tillsammans en synlig yta | Täckningen räknas ihop under hela draget, inte per stämpel. Ska provas först i leverans 1 |
| Flimmer på långt håll när shadern läser nummer | Den förenklade kartan på avstånd; jämförs med dagens bild |
| Mobilens minne: 17 MB till | Färgkopian på 64 MB behövs då bara för att rita och kan släppas när den är uppladdad |

## Beslut som behövs

**Fri färg i Smart Paint.** I dag gissas underlaget ur färgen man väljer. Med nummer måste man säga vad det är. Förslag: färgväljaren ändrar bara färgen, och underlaget är det som var valt innan. Då blir det också möjligt att till exempel måla en mörkare ruff som fortfarande är ruff.
