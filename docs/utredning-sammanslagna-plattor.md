# Utredning: sammanslagna plattor i stället för enskilda plattor

*Datum: 2026-12-09. Underlag: koden på grenen `claude/fervent-cori-ns5isb` och `SYSTEM_MAP.md`.*

## 1. Sammanfattning

- **I dag** är en platta en egen värld på 600 × 600 m med tre hål. En 18-hålsbana är en *samling* av sex plattor som laddas och spelas en i taget, en sida per platta. Det är beskrivet i `SYSTEM_MAP.md`: "Plattorna pusslas inte ihop: varje platta är en egen värld som laddas för sig."
- **Att ladda sex plattor samtidigt som en stor värld fungerar inte med dagens teknik.** En platta använder redan i storleksordningen 300–600 MB minne, främst fyra bilder på 4096 × 4096 pixlar. Sex plattor blir 2–3,5 GB. Det kraschar fliken på iPhone, iPad och de flesta Android-telefoner, och även på en dator blir det tungt och långsamt att ladda.
- **En sammanhängande värld går att bygga, men bara med strömning.** Plattan blir då en *ruta* i ett rutnät: den du står på laddas i full kvalitet, grannarna i låg kvalitet, och resten laddas inte alls. Minnet blir då ungefär 1,3–1,6 gånger dagens, inte 6 gånger. Det är dock den största ombyggnaden projektet kan göra: terrängens storlek (600 m, `TERRAIN_SIZE`) och bildupplösningen (4096) är hårdkodade på ungefär 400 ställen i ett 20-tal filer, och båda utgår från att världen är centrerad i origo.
- **Rekommendation:** gör det i steg. Steg 1 och 2 nedan ger det mesta av känslan av en hel bana (grannplattorna syns i horisonten, kanterna går ihop, rundan flyter utan sidladdningar) för en bråkdel av arbetet, och behåller plattan som enhet för sparning, publicering, versioner och topplistor. Steg 3, full strömning med fri spelyta över kanterna, är värt att ta först när steg 1–2 har visat att spelarna vill ha det.

## 2. Så fungerar det i dag

| Del | Hur det är byggt | Var |
|---|---|---|
| Terrängens storlek | 600 × 600 m, centrerad i origo (−300 till +300) | `arcade.html` (`const TERRAIN_SIZE = 600`) |
| Höjdnät | 600 × 600 rutor = 361 201 höjdpunkter, ett huvudnät plus 8 × 8 bitar med avståndsdetalj (LOD) | `arcade.html`, `terrain-chunks.js` |
| Målad mark (underlag) | Bild på 4096 × 4096 px (ca 15 cm per pixel) | `paintCanvas` i `arcade.html` |
| Greenmask, ruffmask, vatten | Tre bilder till på 4096 × 4096 px | `greenMaskCanvas`, `roughMaskCanvas`, `waterCanvas` |
| Underlag för fysiken | Pixel i 4096-bilden → GREEN/FAIRWAY/… Utanför ±300 m är allt OB | `localGetTerrainAt`, `arcade-surface.js` |
| Omgivning | Horisont, trädbälte (`SurroundVeg`, upp till 6 000 träd), bakgrundsfigurer runt plattan | `arcade-surround-veg.js`, `backdrop.js` |
| Sparning | Höjdnät som JSON + markbilden som JPEG (4096²) per platta, en rad i `courses` | `arcade-save.js`, `server.js` |
| 6/9/18 hål | En samling med 2/3/6 plattor. `HOLES_PER_PLATE = 3`. Hålnummer efter plats, parfördelning över hela banan, ny platta ärver omgivningen | `collections-core.js`, `collection-build.js` |
| Runda över flera plattor | En platta per sida. Ordningen och versionerna fryses vid start | `collection-round.js`, `server.js` |
| Mobilsidan | Egen kod med 400 × 400 rutor och 4096-bild | `arcade_mobile.html` |

Att plattan är en egen värld är alltså inte bara en detalj i renderingen. Den genomsyrar koordinater, fysik, byggverktyg, ångra, sparning, publicering, versioner och topplistor.

## 3. Vad kostar en platta i dag? (uppskattning)

Siffrorna är räknade ur koden, inte uppmätta på en enhet. Den exakta nivån beror på webbläsare och grafikdrivrutin, men storleksordningen håller.

| Resurs | Räkning | Ungefär |
|---|---|---|
| 4 bilder i webbläsarens minne | 4 × 4096 × 4096 × 4 byte | 256 MB |
| Samma 4 bilder som texturer på grafikkortet (med mipmaps) | 4 × 64 MB × 1,33 | 250–340 MB |
| Höjdnät: huvudnät + bitar (position, normal, uv) | 361 201 punkter × 32 byte × ~2 | 20–25 MB |
| Ett ångra-steg med hela markbilden | en kopia av 4096² | 64 MB per steg |
| Träd, figurer, gräskort, omgivning | beror på banan | 20–100 MB |
| **Summa per platta** | | **ca 300–600 MB** |
| Sparad platta (höjd-JSON + JPEG) | | ca 2–6 MB, beror på banan |

Några gränser att jämföra med:
- En flik i Safari på iPhone/iPad stängs ofta någonstans kring 1–1,5 GB. Mellanklass-Android ligger i samma trakt eller lägre.
- Största texturen många mobila grafikkretsar tar emot är 4096 × 4096. Dagens markbild ligger alltså redan på gränsen.
- Automatiska grafiknivån (`arcade-auto-quality.js`) sänker kvaliteten när bilden understiger 45 bilder/s, men den sparar inte minne för markbilderna. Den styr bara efterbehandling, pixeltäthet, gräs och träd.

## 4. Tre sätt att slå ihop plattor

### Alternativ A: en stor platta (6 plattor = 1 200 × 1 800 m i ett stycke)

Ändra `TERRAIN_SIZE` till en rektangel och ladda allt på en gång.

- **Med samma upplösning** krävs en markbild på ca 8 200 × 12 300 px. Den ryms inte i en mobil textur och skulle använda ca 400 MB per bild, alltså 1,6 GB för fyra bilder plus mipmaps. Höjdnätet blir 2,2 miljoner punkter. **Går inte på mobil, knappt på dator.**
- **Med samma bildstorlek (4096) över hela ytan** blir varje pixel ca 30–44 cm i stället för 15 cm. Greenkanter, bunkerkanter och klippmönster blir tydligt sämre, och fysikens underlag (som läses ur samma bild) blir grövre. Höjdnätet glesnar till 2–3 m mellan punkterna, vilket är för grovt för greener.
- **Slutsats:** avråds. Alla nackdelar med en stor värld utan fördelarna med strömning.

### Alternativ B: plattorna sitter ihop visuellt, men spelas var för sig (rekommenderat steg 1–2)

Plattan förblir den enhet som laddas, byggs, sparas och publiceras. Det som tillkommer:

1. **Layout för samlingen.** Varje platta får en plats i ett rutnät (t.ex. 2 × 3), och samlingen sparar var plattorna ligger. Det byggs ovanpå `collections-core.js`; befintliga samlingar får en standardlayout.
2. **Grannarna som kuliss.** När en platta laddas hämtas grannplattornas höjdnät nedsamplat (t.ex. 64 × 64) och deras markbild som en liten bild (512 × 512, några hundra kB). De ritas som en enkel mesh runt plattan, i stället för eller tillsammans med dagens horisont och trädbälte. Minnet ökar med kanske 10–30 MB, inte 300.
3. **Kanterna går ihop.** När man formar marken nära en kant låses höjden mot grannens kant (samma idé som dagens sänkning mot noll vid plattans kant, men mot grannens höjd i stället). Utan detta blir det trappsteg i skarven.
4. **Rundan flyter.** Byte mellan plattor sker i samma sida i stället för en ny sidladdning: den gamla plattans bilder släpps, den nya laddas medan spelaren ser en övergång. Sparar ett par sekunder och känns som en bana.

Spelytan är fortfarande en platta: en boll som flyger över kanten är OB som i dag. Det passar golf, där ett hål sällan behöver korsa 600 m.

**Fördelar**
- Ger intrycket av en sammanhängande 18-hålsbana: man ser nästa och förra hålens plattor runt sig.
- Minnet och prestandan blir i stort sett som i dag. Mobilen klarar det.
- Spar, publicering, versioner per platta, frysningen av rundor och topplistor fungerar oförändrat.
- Kan byggas och släppas i delar; varje del är användbar för sig.

**Nackdelar**
- Ett hål kan inte gå över en plattkant. Layouten av hål är fortfarande "tre och tre".
- Grannarna är bara kuliss: man ser dem i låg detalj och kan inte bygga på dem utan att byta platta.
- En granne som publiceras om ändrar kulissen och kanten. Det behövs en regel (t.ex. att kanten låses vid publicering, eller att byggaren varnar).

### Alternativ C: en strömmande värld av rutor (steg 3)

Plattan blir en ruta på 600 × 600 m i en världskoordinat. Den eller de rutor spelaren och kameran befinner sig i laddas i full upplösning; grannarna i låg; resten inte alls. Bollen och hålen kan gå över kanterna.

Vad som måste byggas om:

| Område | Vad som ändras | Storlek |
|---|---|---|
| Koordinater | Allt som räknar `(x + TERRAIN_SIZE/2) / TERRAIN_SIZE * 4096` måste först hitta rätt ruta och dess förskjutning. Det finns ca 240 ställen med `TERRAIN_SIZE` och ca 150 med `4096`, mest i `arcade.html` och `smart-builder.js` | Stor |
| Höjd och underlag | `localGetTerrainAt`, fysikens terränguppslag och höjdinterpolation måste läsa över rutkanter. OB blir "utanför världen" eller målad OB, inte ±300 m | Stor, känslig (fysiken är validerad mot launch monitor) |
| Rendering | Flera terrängmeshar och flera uppsättningar texturer, laddning och släpp i bakgrunden, kantband (skirts) mellan rutor med olika detalj | Stor |
| Byggverktyg | Pensel, formning, Smart Builder, studiorna, hålgeneratorn och ångra måste fungera över kanter. Ångra med 64 MB per steg och ruta måste göras om till rutor/lappar | Stor |
| Hålgenerator och Blueprint | Avståndsregler (`CLEARANCE` 55 m, `TEE_NEAR`) och kartan över flera rutor | Mellan |
| Omgivning | Trädbälte, horisont och bakgrundsfigurer runt hela världen i stället för runt varje platta | Mellan |
| Sparning och server | Antingen en rad per ruta (behåll plattan som sparenhet, rekommenderas) eller en ny världstabell. Publicering och versioner per ruta eller per värld | Mellan |
| Rundor och topplistor | `collection-round.js` och `finalizeCollectionRound` bygger på "en platta per sida" och versioner per platta | Mellan |
| Mobilsidan | `arcade_mobile.html` har egen terrängkod och måste byggas om separat eller ersättas | Mellan |
| Tester | ca 115 testfiler; många smoke-, e2e- och fysiktester förutsätter en platta i origo | Mellan–stor |

**Fördelar**
- En riktig bana: hål kan ligga fritt, korsa gamla plattkanter, och spelaren kan se hela banan.
- Inga sidladdningar mellan hål.
- Hål kan packas tätare. En riktig 18-hålsbana tar 50–80 ha; sex plattor är 216 ha. Med fri placering räcker kanske 4 rutor (1 200 × 1 200 m).

**Nackdelar**
- Mycket stor ombyggnad av spelets kärna (rendering, fysik, byggare, sparning). Uppskattningsvis flera månaders arbete, med hög risk för regressioner i sådant som i dag är finjusterat och testat.
- Mer avancerad laddning: rutor som laddas medan bollen flyger, hackningar vid byten, minnestoppar när två rutor i full kvalitet ligger inne samtidigt.
- Kräver ändå att minnet per ruta sänks för att två fulla rutor ska rymmas på mobil (se avsnitt 6).
- Byggaren blir mer komplicerad för användaren: var börjar och slutar det man bygger, vad händer med grannens hål.

## 5. Hur tungt och trögt blir det med 6 plattor?

| Scenario | Minne (uppskattat) | Laddning | Bilder/s | Mobil |
|---|---|---|---|---|
| I dag: en platta | 300–600 MB | 1× | som nu | Fungerar |
| A: allt laddat, samma upplösning | 2–3,5 GB | ca 6× | betydligt lägre (6× terräng, fler träd och figurer) | Kraschar |
| A: allt laddat, samma bildstorlek | 400–700 MB | ca 2–3× | något lägre | Fungerar, men greener, kanter och underlag blir märkbart sämre |
| B: platta + kuliss av grannar | 320–650 MB | ca 1,1× (grannarna är små) | nästan som nu | Fungerar |
| C: strömning, 1 full ruta + grannar låg | 350–700 MB | 1× vid start, sedan i bakgrunden | som nu, risk för hack vid rutbyte | Fungerar |
| C: strömning, 2 fulla rutor (kamera över kant) | 650 MB–1,2 GB | | lägre i övergången | På gränsen utan sänkt minne per ruta |

Det som gör det tungt är inte antalet hål eller trianglar utan **markbilderna**: fyra bilder på 64 MB vardera per platta. Höjdnätet och träden är små i jämförelse, och renderingen har redan avståndsdetalj och kort för avlägsna träd.

## 6. Förbättringar som behövs oavsett väg

Dessa sänker minnet per platta och gör alla alternativen lättare. De är värda att göra först:

1. **Masker i en kanal.** Greenmask, ruffmask och vatten innehåller ett värde per pixel men lagras som RGBA. Att lägga dem i en enda bild (en kanal var) eller i bilder med en kanal sparar ca 130–190 MB per platta.
2. **Släpp bildkopiorna i spelläge.** I spel- och testläge behövs inte de redigerbara bilderna i webbläsarens minne, bara texturerna på grafikkortet och en kompakt underlagskarta för fysiken (t.ex. 1 byte per 15 cm-pixel eller per halvmeter). Sparar ca 200 MB i spel.
3. **Ångra med lappar.** Ett helt ångra-steg kopierar 64 MB. Koden har redan lappar (`texPatch`, `strokeTiles`) för vissa verktyg; att använda dem överallt skulle göra byggaren lättare även i dag.
4. **Mät på riktiga enheter.** `arcade-perf-hud.js` och `perf-tour.js` finns. Lägg till minnesmätning (`performance.measureUserAgentSpecificMemory` där det finns, annars texturernas storlek räknad i koden) så att uppskattningarna här kan bytas mot mätvärden.

Med punkt 1–2 hamnar en platta i spel kring 150–250 MB, och då ryms två fulla rutor plus grannar på mobil, vilket är förutsättningen för alternativ C.

## 7. Rekommenderad plan

| Steg | Innehåll | Värde | Insats | Risk |
|---|---|---|---|---|
| 0 | Minnessänkning enligt avsnitt 6 + mätning | Snabbare och stabilare redan i dag, särskilt på mobil | Liten–mellan | Låg |
| 1 | Layout för samlingen + grannplattorna som kuliss (B1–B2) | Banan känns som en helhet; man ser nästa hål | Mellan | Låg |
| 2 | Kanter som går ihop + byte av platta utan sidladdning (B3–B4) | Inga skarvar, rundan flyter | Mellan | Mellan (laddning och minne måste släppas rätt) |
| 3 | Strömmande värld med fri spelyta över kanterna (C) | Fri banlayout, färre plattor för 18 hål | Mycket stor | Hög |

Steg 0–2 behåller plattan som sparenhet, publiceringsenhet och versionsenhet, så server, topplistor, handicap och samlingarnas regler kan stå kvar. Steg 3 bör bara påbörjas om steg 1–2 visar att begränsningen "tre hål per platta, inga hål över kanten" är det spelarna faktiskt saknar.

## 8. Öppna frågor

- Ska layouten vara fri (plattor var som helst i rutnätet) eller fast (2 × 3 för 18 hål, 1 × 2 för 6, 1 × 3 för 9)? Fast är enklare och räcker troligen.
- Vad händer med kulissen när en granne byts ut eller publiceras om? Förslag: kulissen följer den publicerade versionen, och byggaren varnar när en kant inte längre stämmer.
- Får plattor i samma samling ha olika miljöer (öken bredvid gräs)? Byggsidan varnar redan för det; med synliga grannar blir det tydligare, och en övergångszon vid kanten kan behövas.
- Ska mobilsidan (`arcade_mobile.html`) få samma funktion, eller fasas den ut till förmån för `arcade.html`?
