# Granskning: vattnet, strandkanterna och den målade stilen

*Datum: 2026-12-09. Granskningen bygger på att jag läst koden (`arcade-water.js`, `arcade.html`, `arcade-load.js`, `arcade-save.js`, `arcade-shore.js`, `arcade-surface.js`, `arcade-biomes.js`, `arcade_mobile.html`) och `SYSTEM_MAP.md`. Jag har inte jämfört med skärmbilder. Där en slutsats är räknad ur koden och inte sedd i spelet står det.*

## 1. Sammanfattning

- **Den målade stilen är genomförd nästan överallt:** marken, ruffen, tuvorna, träden, buskarna, stenarna, himlen, dimman och bergen. Systemkartan säger själv vad som saknas: *"Inte gjort: vattnet är oförändrat."* Vattnet är fortfarande realistiskt, med ett blankt Lambert-material, fysikalisk Fresnel-reflex och en skarp solglans. Det sticker ut mot allt annat.
- **Strandkanten är i praktiken nästan osynlig nära kameran.** Den syns bara på avstånd, där texturens mipmaps suddar ut den (räknat ur koden). Valet Sand/Lera/Sten sparas inte heller med banan.
- **Vattnets kant i bilden och i fysiken skiljer sig åt.** Den målade masken är förskjuten åt ett håll: vattnet syns ungefär 1 m längre ut åt två väderstreck än där bollen räknas som i vattnet.
- **Inställningarna är spridda och delvis trasiga:**
  - Strandkanten sparas inte.
  - Biomets sjöfärg skrivs över av ett hårdkodat blått.
  - Spegeln ligger på fel höjd för dammar som inte ligger på grundvattennivån.
  - En grafikinställning (spegel) ligger i byggverktyget i stället för bland grafikvalen.
- **Vattnet kostar onödigt mycket minne.** En bild på 4096 × 4096 (64 MB plus lika mycket på grafikkortet) bär en mask som egentligen bara har upplösningen 1024 × 1024. Masken sparas dessutom som JPEG fast den byggs om från höjderna vid laddning.
- **På mobilsidan (`arcade_mobile.html`) verkar ritat vatten saknas helt**, både i bilden och som hinder. Det bör kontrolleras först, eftersom det påverkar spelet och inte bara utseendet.

## 2. Hur vattnet hänger ihop i dag

```
Vattenverktyget (pensel)
   │  sätter vattenytans höjd per höjdpunkt (1 m-rutnät) i ett område = penselns radie + 12 m
   ▼
waterData / waterBaseZ  (Float32, 601 × 601, −99 = inget vatten)      ◄── sparas i terrain_heightmap.water
   │
   ├─► Fysik och läge: localGetTerrainAt → WATER om marken < vattenytan + 0,1 m (närmaste höjdpunkt)
   │
   ├─► rebuildWaterMask
   │       ├─ ritar en ruta per våt höjdpunkt i en bild på 1024² (ca 0,6 m per pixel)
   │       ├─ skalar upp till waterCanvas på 4096² (mjuk kant)          ◄── sparas också som JPEG (terrain_watermask)
   │       ├─► waterTex: vattenmeshens alfamask (alphaTest 0,05)
   │       ├─► waterTex: markshaderns strandkant (uWaterMap, uShoreColor)
   │       └─► ShorePlants.schedule → vass, näckrosor, stenar (arcade-shore.js)
   │
   └─► syncWaterVisual → vattenmesh 100 × 100 (6 m mellan punkterna) över hela plattan
           ├─ vågor av vinden: CPU flyttar alla punkter varje bild (±0,15 m)
           └─ material: MeshLambert, färg efter Insjö/Hav och biom, shader med krusningar, Fresnel, solglans,
              och vid HIGH en spegel som renderar hela scenen en gång till (512²)
```

Inställningar som påverkar vattnet:

| Inställning | Var | Vad den gör | Sparas |
|---|---|---|---|
| 🌊 Grundvatten (−10 till +2 m) | Vattenverktyget | Höjden på *nya* dammar. Fyller inte marken av sig själv, trots texten "water appears where terrain is below this height". Styr också spegelns höjd | Ja (`waterTableLevel`) |
| Vattentyp Insjö/Hav | Vattenverktyget | Färg (Hav: biomets `oceanColor`; Insjö: hårdkodat `#38bdf8`). Hav ger bara stenar vid stranden | Ja (`waterType`) |
| 🪞 Spegelyta & vågor Av/MED/HIGH | Vattenverktyget | Grafikkvalitet för vattnet | Nej. Startar alltid på MED |
| 🏖️ Strandkant Sand/Lera/Sten/Av | Vattenverktyget | Färgen på strandbandet i markshadern | **Nej. Startar alltid på Sand** |
| 🌾 Kantväxter Av/Lite/Mycket | Vattenverktyget | Vass, näckrosor, stenar | Ja (`theme_data.shorePlants`) |
| Biomets `waterColor` / `oceanColor` | Miljö / biom | Vattnets färg | Via biomet, men se 3.2 |
| Vind | Väder | Vågor (CPU) och krusningar (shader) | Ja, via vädret |

Kantväxterna är den del som är bäst gjord: de sparas med banan, placeras deterministiskt och respekterar greener, tees och bunkrar. De är ett bra mönster för resten.

## 3. Fel och svagheter

### 3.1 Strandkanten

- **Den syns nästan inte nära kameran (räknat ur koden).** Markshadern blandar in strandfärgen där masken har värdet 0,003–0,035, och vattnet ritas där masken är över 0,05 (`alphaTest`). Det synliga strandbandet är alltså den yttersta svansen av en enda uppskalad pixel på 0,6 m, några centimeter bred. På avstånd medelvärdesbildar mipmaps masken, och då blir bandet bredare. Resultatet blir en kant som syns långt bort men försvinner när man närmar sig. Det är tvärtom mot vad man vill ha.
- **Bredden går inte att ställa in.** Den följer av bildens upplösning, inte av något mått i meter.
- **Färgen följer inte biomet.** Sand är alltid `#c2b082`, Lera `#5a4833` och Sten `#737068`, oavsett om banan är en vintersjö, en ökenoas eller på månen. Paletten har redan en sandfärg (`bunkerColor`) och en waste-färg som passar varje biom.
- **Strandkanten är inte målad.** Den är en jämn blandning, utan platta steg, kontur eller skugga. Bunkerkanten fick 2026-12 en målad jordkant med skugga som följer solen. Stranden saknar motsvarande.
- **Valet sparas inte.** `setShoreStyle` ändrar bara en uniform, och `setTimeout(... setShoreStyle('SAND'), 100)` återställer den vid varje start. En byggare som väljer Lera ser Sand nästa gång, och spelarna ser alltid Sand.

### 3.2 Vattnets färg

- **Biomets sjöfärg skrivs över.** `arcade-load.js` sätter först `waterMat` till biomets `waterColor`. 100 ms senare anropas `setWaterType(mapData.waterType)`, och för `LAKE` sätts färgen till ett hårdkodat `0x38bdf8`. Höstens dova `#4a8aaa`, vinterns kalla `#5a9ab8` och månens `#6366f1` syns därför aldrig på en sparad bana med insjö. Samma sak händer när man trycker på Insjö i verktyget.
- **Ingen skillnad mellan grunt och djupt.** Hela sjön har en färg med opacitet 1. Djupet finns redan i datan (vattenytan minus markens höjd i varje punkt) men används inte.
- `waterColor` är också nyckeln för underlaget WATER i `arcade-surface.js`. Det är rätt, men det betyder att en ändring av sjöns visningsfärg måste göras i shadern och inte i paletten. Det följer regeln "Färgerna styr underlaget, looken gör det inte".

### 3.3 Kanten i bilden mot kanten i fysiken

- **Fysiken** räknar en punkt som vatten om närmaste höjdpunkt (1 m-rutnät) är våt och marken där ligger under vattenytan + 0,1 m. Vattnet sträcker sig alltså ungefär 0,5 m från sista våta punkten åt alla håll.
- **Bilden** ritar varje våt punkt som en ruta från −0,5 till +1,5 rutsteg (`startX = px − halfPPS`, `endX = px − halfPPS + 2·lrPPS`). Rutan är förskjuten: vattnet ritas ca 0,5 m ut åt två håll men ca 1,5 m ut åt de andra två. Uppskalningen och `alphaTest 0,05` lägger till lite till.
- **Följd (räknat ur koden):** längs två av fyra stränder kan en boll som tydligt ligger i det synliga vattnet spelas som ruff, upp till ungefär en meter från kanten. Det är litet men märks på en launch monitor-bana, där spelaren ser exakt var bollen landar.
- **Vågorna rör ytan ±0,15 m** genom att flytta hela vattenmeshen. På en flack strand flyttar det skärningslinjen mellan vatten och mark fram och tillbaka, så kanten "pumpar". Fysiken följer inte vågorna, vilket är rätt, men det gör den visuella kanten mindre stabil.

### 3.4 Flera dammar på olika höjd

- Spegeln (HIGH) speglar i ett plan på `waterTableLevel`, det nuvarande värdet på grundvattenreglaget. En damm som ritats på en annan nivå (reglaget flyttat, eller en damm uppe på en höjd) får en spegelbild som är förskjuten.
- `syncWaterVisual` fyller alla torra punkter i vattenmeshen med *första* våta höjden den hittar. Mellan två dammar på olika nivå interpoleras ytan över 6 m-rutor. Det döljs mest av alfamasken, men vid en kant nära en annan damm kan ytan luta.

### 3.5 Inställningarna

- **Spegelyta & vågor är en grafikinställning**, inte en del av bandesignen, men den ligger i byggarens vattenverktyg. En spelare kommer inte åt den i spel, den sparas inte, och den automatiska grafiknivån (`arcade-auto-quality.js`) känner inte till den. HIGH ritar hela scenen en gång till i varje bild, och det kan halvera bildtakten utan att auto-nivån förstår varför. Det finns rester av en tänkt kopia i miljömenyn (`env-refl-btn-*`, `env-shore-btn-*`) som inte längre finns i sidan.
- **Grundvattnets text lovar för mycket.** Den säger att vatten visas där marken ligger under nivån, men reglaget sätter bara höjden för nästa penseldrag.
- **Strandkant** är en designinställning som inte sparas (se 3.1).

### 3.6 Prestanda och minne

| Sak | I dag | Bättre |
|---|---|---|
| Vattenmask | Bild på 4096² (64 MB i minnet + ca 85 MB på grafikkortet) med en uppskalad 1024²-mask | Använd 1024²-bilden direkt som textur med linjär filtrering. Samma utseende, ca 140 MB mindre |
| Omritning av masken | Loop över 361 000 punkter, 1024²-bild, uppskalning till 4096² och uppladdning av 64 MB, vid varje omritning, också under vattendrag | Utan uppskalningen blir uppladdningen 16 gånger mindre |
| Sparad mask | `terrain_watermask` som JPEG 4096², fast masken byggs om från höjderna vid laddning. Om JPEG:en laddas klart efter ombyggnaden skriver den över den rena masken med en JPEG-komprimerad version | Sluta spara och läsa den. Mindre sparfiler och inget kapplopp |
| Vågor | CPU flyttar 10 201 punkter och laddar upp bufferten varje bild när det blåser | Gör vågorna i vertexshadern med en uniform för tid och vind. Ingen CPU-kostnad |
| Vattenmesh | 20 000 trianglar över hela plattan, även där det inte finns vatten | Godtagbart. Kan beskäras till dammarnas område om det behövs |
| Spegel (HIGH) | Hela scenen en gång till | Låt auto-nivån stänga av den på nivå 3 och neråt |

### 3.7 Mobilsidan

`arcade_mobile.html` läser bara `ground` ur höjdkartan och klassar underlaget enbart på den målade färgen. Det ritade vattnet ligger i ett eget lager (`waterData`) och målas inte in i markbilden. Av koden att döma visas alltså inga sjöar på mobilsidan, och en boll som landar där vattnet borde vara spelas på sjöbottnen som ruff, utan straff. Det bör kontrolleras med en bana med vatten innan något annat görs, eftersom det ändrar resultatet på topplistan.

## 4. Den målade stilen i övrigt

| Del | Status |
|---|---|
| Mark (färgfält, penseldrag, relief, ljus i steg) | Klar |
| Ruff (matta, prickighet, tuvor vid kanten) | Klar |
| Bunkerkant (jordkant, skugga mot solen) | Klar |
| Träd, buskar, palmer, kaktusar, stenar, klippor | Klara |
| Skog runt banan, berg, mesor, himmel, dimma | Klara |
| Kantväxter vid vatten | Klara |
| **Vattnets yta** | **Inte gjord, realistisk** |
| **Strandkanten** | **Inte gjord, jämn färgblandning, nästan osynlig nära** |
| OB-markering i byggläget | Röd ton, ett verktyg, inte en del av stilen. Rimligt |

Stilen har en tydlig regel (`SYSTEM_MAP.md`): nytt utseende görs i shadern, aldrig genom att måla om kartan eller ändra en palettfärg. Den ska vattnet också följa.

## 5. Förslag

### Steg 1: rätta fel (litet arbete, låg risk)

1. **Spara strandkanten med banan** i `theme_data.shoreStyle`, på samma sätt som `shorePlants`. Ta bort återställningen till Sand vid start. Gamla banor får Sand.
2. **Låt Insjö använda biomets `waterColor`** i stället för `0x38bdf8`.
3. **Spegeln på dammens höjd:** använd vattenhöjden under kameran eller den vanligaste vattenhöjden i bild, inte grundvattenreglaget.
4. **Rätta den förskjutna rutan** i `rebuildWaterMask`: centrera den på höjdpunkten (−1 till +1 rutsteg), så att kanten blir lika bred åt alla håll.
5. **Kontrollera mobilsidan** med en bana med vatten. Om vattnet saknas: läs `water` ur höjdkartan och lägg till samma WATER-regel som i `localGetTerrainAt`, även om inget vatten ritas.
6. **Rätta grundvattnets hjälptext** så att den säger vad reglaget gör: "Höjden på nytt vatten".

### Steg 2: samma kant i bild och fysik

7. **Gör masken till sanningen för båda:** rita masken så att värdet 0,5 ligger exakt på fysikens gräns (mitt emellan en våt och en torr höjdpunkt), och sätt `alphaTest` till 0,5. Då sammanfaller kanten man ser med kanten bollen känner, inom ca 0,3 m.
8. **Vågorna i shadern** och med lägre höjd nära stranden, så att kanten inte pumpar.

### Steg 3: målat vatten och målad strand

9. **Djupet i masken:** masken använder i dag bara en kanal (R, G och B är lika). Lägg djupet (vattenyta minus mark, 0–3 m) i G. Det kostar inget extra minne och ger shadern det den behöver.
10. **Målad vattenyta**, på i den tecknade världen och av med `?style=real`:
    - två eller tre platta färgband efter djupet: ljus turkos vid stranden, biomets vattenfärg i mitten, mörkare i djupet,
    - en ljus kantlinje (skum eller ljus vattenlinje) på en fast bredd i meter längs stranden,
    - stiliserad glans: korta ljusa streck i solens riktning i stället för en fysikalisk punkt,
    - himmelsreflexen i platta steg, som marken,
    - långsamma, målade krusningar i stället för normalstörning.
11. **Målad strandkant** i markshadern, som bunkerkanten:
    - bredd i meter (t.ex. 0,6 / 1,2 / 2 m), inte i pixlar, och lika bred nära som långt bort (läs masken i en ring som bunkerkanten gör),
    - färg från biomet: Sand = `bunkerColor`, Lera = en mörk ton av `roughColor`, Sten = en grå ton av waste,
    - en smal mörk våt rand närmast vattnet och en ljus torr rand utanför.
12. **Sätt ihop vattnet och kantväxterna:** vassen och näckrosorna kan få samma färgband som vattnet ger, så att de ser ut att stå i samma värld.

### Steg 4: ordning i inställningarna

13. **Bandesign i vattenverktyget:** grundvatten (höjd på nytt vatten), Insjö/Hav, strandkant (typ och bredd), kantväxter. Allt sparas med banan.
14. **Grafik i grafikmenyn:** vattenkvalitet (Enkel / Målad / Spegel) bland spelarens grafikval, sparad i localStorage, och styrd av auto-nivån (spegel av på nivå 3 och neråt).
15. **Minne:** byt 4096-masken mot 1024 och sluta spara `terrain_watermask` (se 3.6).

### Prioritet

| # | Vad | Värde | Insats |
|---|---|---|---|
| 5 | Vatten på mobilsidan | Spelet räknar rätt | Liten–mellan |
| 1, 2, 6 | Strandkant sparas, biomets sjöfärg, rätt text | Det byggaren väljer syns | Liten |
| 4, 7 | Samma kant i bild och fysik | Rättvisa landningar vid vatten | Liten–mellan |
| 15 | 1024-mask, ingen JPEG | Ca 140 MB mindre per platta, mindre sparfiler | Liten |
| 3, 14 | Spegel på rätt höjd och i grafikmenyn | Stabil bildtakt, rätt spegelbild | Liten–mellan |
| 9–11 | Målat vatten och målad strand | Stilen blir hel | Mellan |
| 8, 12, 13 | Vågor i shadern, sammanhållna växter, ordnade menyer | Finish | Liten–mellan |

## 6. Så kan det testas

- **Referenshål med vatten:** bygg ett tredje referenshål (`tools/reference-hole/make.js`) med en damm framför greenen och en bäck längs fairwayn, och fotografera det med `shoot.js` från tee, inspel och putt. Ta också en bild nära stranden, där bandet i dag försvinner.
- **Kanttest:** ett test som går längs en damms kant och jämför `localGetTerrainAt().type` med masken i samma punkt. Kravet: samma svar utom inom 0,3 m från kanten.
- **Sparningstest:** spara en bana med Lera och biomet höst, ladda den, och kräv att strandkanten och sjöfärgen är desamma.
- **Mobiltest:** samma bana i `arcade_mobile.html`. En boll som landar i dammen ska ge WATER och ett straffslag.
