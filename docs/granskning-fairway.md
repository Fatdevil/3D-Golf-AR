# Granskning: fairwayn i byggaren och i den målade världen

*Datum: 2026-12-21. Underlag: koden (`smart-builder.js`, `fairway-studio.js`, `hole-generator.js`, `arcade-surface.js`, markens shader i `arcade.html`, `terrain-shells.js`), `SYSTEM_MAP.md` och bilder av referenshål 2 (`REF=REFHOLE2 VIEWS=tee,teegame,approach,bunker SHOTS_ONLY=1 LOCK_SKY=1 node tools/reference-hole/shoot.js …`, även med `&grasscards=0`). Allt som bara är räknat ur koden och inte sett i bild är märkt så.*

## 1. Sammanfattning

- **Bygget är robust men platt.** Fairwayn är en sluten Catmull-Rom-kontur som målas som tre fasta lager på målarkartan: rough-ring, semi-ring och fairwayfärg, med ett klippmönster ovanpå. Lagerordningen, ångra och höjdlagren (bunker och tee lyfts av och läggs tillbaka) är genomarbetade och väldokumenterade.
- **I den målade världen är fairwayn den minst "målade" ytan.** Ruffen har tre toner, penseldrag, prickighet, skuggrand och tuvor. Sanden har räfsning och målade fält. Fairwayn har bara klippränder i halv kontrast, mindre gult och halva färgfält. Resultatet syns i bilderna: en slät, airbrushad remsa med mjuka ränder. Den ser mer ut som en vektorbild än som en målning.
- **Kanterna ser ritade ut, inte målade.** Semi- och rough-ringen har exakt samma bredd hela vägen runt (en offset av konturen). Från tee ser hålet ut som en kapsel med koncentriska ringar ("racerbana"), inte som en klippt yta i ett landskap.
- **Ett synligt fel:** små limegröna streck längs klippränderna mitt på fairwayn (inspelsbilden). De är kvar med 2D-gräset avstängt, så de kommer från markens shader. Den troliga orsaken är räknad ur koden (avsnitt 3.1).
- **Klippmönstret följer inte hålet.** Ränderna läggs längs konturens huvudaxel (PCA), med fast bredd 3 m, och målas in i kartan. På en dogleg går de rakt genom svängen. Det strider också mot husets egen regel: *"ett nytt utseende görs i shadern … aldrig genom att måla in det i kartan"*.
- **Vågorna (EASY/MED/HARD) är ett äggkartongsmönster** av sin·cos längs världens x- och z-axel, inte längs spelriktningen.

De flesta förslagen nedan (avsnitt 4) görs i shadern. Där påverkar de varken underlaget, fysiken eller redan sparade banor.

## 2. Hur fairwayn byggs i dag

```
Rita (Fairway Studio, läge 1)        Blåkopia / Slumpa hål (hole-generator.js)
  punkter, dra, högerklick bort         kontur av spellinjen: bredd 30–44 m, +6 m vid landningen,
          │                             ±2,5 m slump per ~25 m-prov, smalare i ändarna
          ▼                                         │
executeSmartFairway ──────────────────────────────┘
  captureFairwaySnapshot: origHeights (höjder, 30 m marginal) + origCanvasPixels (målarkartans pixlar)
          ▼
applyFairwayPipeline(hole, …)
  ├─ beginUpperLayerEdit: tee- och bunkerhöjder lyfts av
  ├─ restoreFairwayBase: höjderna tillbaka till snapshot (bara om fairwayn rör höjder)
  ├─ MÅLNING
  │    restoreFairwayFootprint: originalpixlarna under förra avtrycket (kontur + ringar)
  │    paintFairwayTexture, för varje fairway i ordning:
  │       rough-ring  = stroke((semi + rough) × 2) + fill, roughColor    (standard 5 m)
  │       semi-ring   = stroke(semi × 2) + fill, semiColor               (standard 2 m)
  │       fairway     = fill, fairwayColor
  │       klippmönster (paintMowingPattern): ljusa band 3 m (schack/diamant 2,5 m), vinkel = PCA-axeln
  ├─ FORMNING (bara om vågor eller lutningstak)
  │    vågor: sin·cos-summor på världskoordinater, 0,4 / 0,65+0,3 / 0,85+0,45+0,25 m, tonas ut över ringarna
  │    lutningstak: limitHeightSlope (tvärs/längs med fairwayAxisField), greenzonen låst
  ├─ repaintUpperTextures: tee, bunkrar, green ovanpå
  └─ endUpperLayerEdit: tee och bunkrar fångas om och läggs tillbaka
          ▼
Målarkartan (4096², 0,15 m/px) ─► SurfaceClassifier (lien, fysiken, gräsets klasskarta)
                                └► markens shader (utseendet, se nedan)
```

**Markens shader för fairwayn** (`arcade.html`, målad mark, `uToonWorld`):

| Steg | Vad det gör på fairwayn |
|---|---|
| `gFair` | Mjuk vikt mot fairwayfärgen: full inom ca 28 färgsteg, noll bortom ca 57 (0–255) |
| Ränder | Ljusheten dras 40 % mot fairwayns grundton, så ränderna får ca 60 % kontrast |
| Färg | ×(0,94, 0,95, 1,13): mindre lime |
| Målade fält | Halv styrka (`pAmp *= 1 − 0,5·gFair`) |
| Mättnad | ×0,95 (ruffen ×1,15), gradering 0,90 |
| Relief | `GROUND_RELIEF_GLSL`: −25 % till +14 % efter solvinkeln |
| Inget annat | Inga penseldrag, ingen kant, inga tuvor |

**Inställningar per fairway** (`fd`): `points`, `semiRoughWidth` (2), `roughWidth` (5), `roughEnabled`, `mowPattern` (SOLID/STRIPES/CHECKERBOARD/DIAMOND, och DIAGONAL i den gamla väljaren), `difficulty` (FLAT/EASY/MED/HARD), `maxSlopePct`, `maxSlopeAlongPct`, `seedOffsetX/Z`.

## 3. Fel och svagheter

### 3.1 Limegröna streck längs ränderna (syns i bild)

I inspelsbilden (95 m från flaggan) ligger korta, klart limegröna streck längs gränserna mellan de ljusa och mörka banden. De är kvar med `&grasscards=0`, så de kommer från markens shader och inte från tuvorna.

Trolig orsak (räknad ur koden, inte bevisad pixel för pixel):
- Ränderna är hårda `fillRect` på målarkartan, och kartan sparas som JPEG (kvalitet 0,8). Längs varje randkant blir det ringning: pixlar som ligger en bit från både fairwayfärgen och den ljusa randfärgen.
- `gFair` är en ren avståndsvikt mot fairwayfärgen. En sådan pixel faller ur fairwayvikten och får då ruffens behandling: mättnad ×1,15 och ingen avgulning. Därför blir den lime.
- Underlaget påverkas inte. Klassaren har ljusaxeln och 3 × 3-majoriteten.

Mätt på referenshål 2: 2,7 % av fairwayns pixlar ligger utanför full fairwayvikt. En del av dem är fairwaybunkrarna, så andelen randpixlar är mindre.

**Åtgärd:** låt `gFair` mäta avståndet längs ljusaxeln, som `SurfaceClassifier.lightDist2` gör, eller läs fairwayn ur klasskartan. Det är en liten ändring med tydlig effekt.

### 3.2 Klippmönstret

- **Riktningen är PCA-axeln** för hela konturen. På en dogleg går ränderna snett genom båda benen. `fairwayAxisField` (tee → siktpunkt → green, mjuk övergång vid knäcken) finns redan och används för lutningstaket, men inte för ränderna.
- **Ränderna är inmålade i kartan.** De ärver kartans upplösning (0,15 m), JPEG-ringningen (3.1) och biomets färg vid byggtillfället. Shadern måste sedan tona ner dem igen. I bild blir de mjuka och suddiga, inte "två platta toner" som resten av den målade världen.
- **Bredden är fast** (3 m / 2,5 m) och mönstret börjar mitt i konturens ruta, inte vid tee.
- `paintMowingPattern` skapar en canvas vid varje anrop, bara för att tolka en färg. Det kostar lite, men är onödigt.

### 3.3 Ringarna runt fairwayn

- **Samma bredd hela vägen.** Semi (2 m) och rough (5 m) är en stroke runt konturen. Från tee ger det en kapsel med koncentriska band (`teegame`-bilden). På riktiga banor och i målade banillustrationer varierar första klippningen och ruffens kant: den buktar in mot bunkrar och vidgas där spelet sällan går.
- **Kanterna är hårda och raka.** Stroken har ingen fjädring (`ctx.filter = 'none'`). I shadern får ruffen en sval skuggrand mot fairwayn. Det är bra, men på fairwaysidan finns ingen motsvarighet: ingen ljusare klippkant och ingen målad kontur.
- **Rough-ringen syns som en ljus gloria** när marken runt omkring är djup ruff (referenshålets bas är `fescueColor`). Det är banlogiskt riktigt, men en jämnbred ljus ring på 5 m drar blicken mer än fairwayn själv.

### 3.4 Formen

- **Generatorns kontur är en korv:** jämn bredd, ±2,5 m slump per ca 25 m, utjämnad. Det saknas inbuktningar vid bunkrar, en midja före greenen, asymmetri i svängen och "öar" av ruff.
- **Vågorna är ett rutmönster.** `sin(x·0,08)·cos(z·0,09)` ger kullar i ett regelbundet gitter längs världens axlar. Med reliefen i toonljuset syns de som äggkartong, inte som böljande mark. Riktningen har inget med spellinjen att göra.

### 3.5 Övrigt i byggaren

- Utan snapshot (banan laddad från fil) återställer `restoreFairwayFootprint` och `eraseFairwayTexture` med en platt grundfärg. Det som var målat under fairwayn (stigar, blommor, handmålad ruff) försvinner vid första redigeringen efter omladdning.
- Fairway Studio-handtagen är realistiska golfbollar (`MeshStandardMaterial`). De syns bara i byggläget, men passar inte den målade stilen.
- `DIAGONAL` finns i den gamla väljaren men inte bland Studions fyra kort.
- Tee och fairway ligger 5 färgsteg isär. Det är redan hanterat med 9 × 9-regeln i klasskartan och nämns bara som ett skäl till att inte röra fairwayfärgen.

## 4. Förslag: en finare fairway som passar den målade världen

Grundregeln från `SYSTEM_MAP.md` gäller: **kartans färger är nycklar, utseendet görs i shadern.** Förslag A–E ändrar bara hur fairwayn ritas. F–H ändrar vad som byggs.

### A. Laga strecken (liten, gör först)
`gFair` längs ljusaxeln (se 3.1). Kontroll: inspelsbilden utan limegröna streck, och röktestets underlagskontroll oförändrad.

### B. Målade klippränder i shadern i stället för i kartan (störst effekt)
- **Riktning från spellinjen:** baka en liten riktningskarta (t.ex. 256² RG, ca 2,3 m/px) ur `fairwayAxisField` för varje fairway, när fairwayn byggs eller laddas. Doglegs får ränder som svänger med hålet.
- **Två platta toner med en målad kant:** randens position = projektionen på riktningen, en `smoothstep` med en smal övergång och en svag brusvåg i kanten (±15–25 cm), så att kanten ser penseldragen ut och inte linjalritad. Samma tonsteg som ruffens fält.
- **Ljuset beror på blickriktningen, som på riktigt:** randens ljushet = `sign(dot(blickriktning, klippriktning))`. Från tee blir varannan rand ljus, och från sidan tonar de ut. Det kostar nästan inget och är det som gör att klippränder "lever" när kameran rör sig.
- **Bredd i meter:** en inställning per fairway (t.ex. 4–8 m; dagens 3 m ser smal ut från tee), och mönstret börjar vid tee-änden.
- **Tona ut på avstånd** som penseldragen (`pxm`), men med större ränder långt bort, så att hålet läses från tee.
- Med SOLID ritas inga ränder. De gamla inmålade ränderna på sparade banor ligger kvar i kartan; shadern kan jämna ut dem (redan i dag med 60 %) och lägga de nya ovanpå när `mowPattern` ≠ SOLID.

### C. En målad kant mellan fairway och ruff
- **Klippkanten:** en smal, ljusare rand (ca 0,3–0,5 m) på fairwaysidan och ruffens befintliga svala skugga på andra sidan. Tillsammans läses höjdskillnaden mellan kort och långt gräs som ett målat steg.
- **Penselkant:** förskjut uppslaget i kartan med ett lågfrekvent brus (0,3–0,6 m) bara när kanten ritas, så att konturen blir lätt oregelbunden som en målad kant. Underlaget läses fortfarande från den exakta kartan.
- **Konturen som bläck** (valfritt, `uInk` finns redan för bunkrar och vatten): en tunn mörk linje mellan semi och rough, i tonens egen mörka nyans och aldrig svart. Den tonas bort på avstånd som bunkerkonturen. Prövas A/B på referenshål 2; för mycket bläck kan göra banan "serieaktig".

### D. Fairwayns egen yta
- **Korta penseldrag i klippriktningen** nära kameran (0,6–1,2 m långa, låg kontrast, två toner), så att fairwayn har en struktur som hör ihop med ruffens drag, fast lugnare. De tonas ut med `pxm` som ruffens.
- **Avlånga färgfält längs spellinjen** i stället för de runda fälten i halv styrka: svagt ljusare "solstråk" på 20–40 m längs hålet. Det ger djup från tee utan att bli fläckar.
- **Landningszonen:** ett svagt, varmare och lite slitet fält där driven landar (`DRIVE` 210–255 m finns i generatorn). Det är en liten berättande detalj, som divot-fläckar i en målad bild. Bara utseende.

### E. Ringarna (utseende)
- **Rough-ringens ytterkant tonas in i djupruffen** med samma brus som B/C, i stället för en skarp ljus kant. Bredden i spelet är oförändrad, bara kanten ser mjukare ut.
- **Semi-ringen får lite struktur** (ruffens prickighet i halv styrka finns, men syns inte i bild) så att den inte ser ut som en asfaltkant.

### F. Naturlig form (bygget)
- **Generatorn:** bredden moduleras längs hålet med seedat brus (±15–25 %), en midja 30–60 m före greenen, en inbuktning mitt emot varje fairwaybunker, och yttersidan av en dogleg bredare än innersidan. Allt ryms i dagens `samples`-slinga.
- **Ringarna i bygget:** en reglage "Naturlig kant" (0–100 %) som låter semi- och rough-bredden variera längs konturen med seedat brus (t.ex. semi 1,2–3 m, rough 3–8 m). Det ändrar spelgränsen, men bara för nya byggen och bara om byggaren väljer det.

### G. Mjukare, riktade vågor
Byt sin·cos-gittret mot seedat brus (samma `gdNoise`-typ som shadern) **sträckt längs spellinjen** (`fairwayAxisField`): långa svackor och ryggar på 30–60 m längs och 15–25 m tvärs, med samma amplituder som i dag. Med toonreliefen ger det böljande linksmark i stället för äggkartong. Gamla banor behåller sina höjder, eftersom höjdkartan sparas.

### H. Småsaker i byggaren
- Handtagen i Fairway Studio i den målade stilen: platta toner och mörk kontur, som de andra studiornas.
- `paintMowingPattern`: tolka färgen utan ny canvas.
- Spara en kompakt bild av marken under fairwayn (eller bygg om den ur terrängautomålningen) så att redigering efter omladdning inte lämnar en platt fläck (3.5).

## 5. Förslag på ordning

| # | Vad | Storlek | Risk | Påverkar spelet |
|---|---|---|---|---|
| 1 | A. Laga limestrecken | Liten | Låg | Nej |
| 2 | B. Ränder i shadern, längs spellinjen, ljus efter blickriktning | Medel | Medel (en ny liten karta, prestanda på telefon) | Nej |
| 3 | C. Klippkant + penselkant | Liten–medel | Låg | Nej |
| 4 | E. Mjukare ytterkant på rough-ringen | Liten | Låg | Nej |
| 5 | D. Drag och stråk på fairwayn | Liten | Låg (kan bli brus: A/B) | Nej |
| 6 | G. Riktade vågor | Medel | Medel (nya byggen får annan mark) | Ja, för nya byggen |
| 7 | F. Naturlig form i generatorn och reglaget | Medel | Medel (gränser och test i `test_*` för generatorn) | Ja, för nya byggen |
| 8 | H. Småsaker | Liten | Låg | Nej |

Varje steg bedöms som tidigare på referenshål 2 (`teegame`, `approach`, `bunker`) och med röktestets underlagskontroll (samma underlag med stilen på och av). Godkännande för fairwayn: från tee läses fairwayns form och riktning direkt; inga ljusa fläckar eller streck; ränderna svänger med en dogleg; kanten mot ruffen ser målad ut, inte ritad.
