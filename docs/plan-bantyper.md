# Plan: bantyper och underlaget Barr/bark

*Skriven 2026-12-12. Status: väntar. Görs när det som finns fungerar som det ska.*

## Bakgrund

I dag väljer man en platta när man börjar bygga: gräsplatta (ruff), ökenplatta (waste) eller månen. Sedan väljer man en säsong: sommar, höst, vinter, snö, öken eller kall öken. Plattans namn beskriver vad marken är gjord av, inte vilken sorts bana man vill bygga.

Idén är att byggaren i stället väljer **bantyp**: vilken sorts bana det ska bli. Bantypen bestämmer markens färger, sanden, vilka träd och växter som står runt banan och vilken platta det blir. Säsongen finns kvar som ett eget val, så att till exempel en nordisk skogsbana på hösten går att göra.

## Principer

- **Ett lager ovanpå det som finns, inte separata världar.** En bantyp är ett förval av saker som redan finns: markfärger per värld och säsong, sandfärg, en blandning av träd och växter till omgivningen och den automatiska vegetationen, och plattans underlag.
- **Säsong och bantyp är två olika val.** Bantypen säger vilken sorts bana, säsongen vilken årstid.
- **Ett enda tydligt val med bilder:** "Vilken sorts bana?". Plattans underlag (ruff eller waste) följer av bantypen och är ingen egen fråga.
- **Börja med få.** Varje bantyp behöver egna färger, egen växtblandning, bilder och tester, och ska se bra ut i varje säsong. Fem bantyper gånger sex säsonger är för mycket på en gång.
- **Månen ligger kvar som ett eget val**, utanför bantyperna.

## Bantyperna

| Bantyp | Mark och sand | Träd och växter | Det som är nytt |
|---|---|---|---|
| **Parkbana** (amerikansk parkbana) | Frodigt grönt gräs, vita bunkrar | Hög tall, cypress, azaleor (rosa, vit, ljusrosa, röd), körsbärsträd, blomsterkornell, japansk lönn, ek | Nästan klart: förval och växtblandning. Barr/bark under träden (se nedan). |
| **Nordisk skogsbana** | Mörkare grönt, granitstenar | Tall, gran, björk; blåbärsris och mossa i skogsbrynet | Blåbärsris och mossa som markvegetation |
| **Links** | Gyllene fescue, ljusbrun fairway, ljus sand | Nästan inga träd; gorse (gula buskar), dyner | Pot bunkers (små, djupa, med branta väggar av staplad torv): ett nytt sätt att forma bunkrar, inte bara en färg. Gorse. |
| **Öken** | Finns redan (ökenplattan) | Finns redan (kaktus, palm) | Inget: blir en bantyp direkt |

### Att se upp med

- **Brun fairway (links) kan se död ut** i den målade stilen. Torrt gräs ska målas varmt och guldigt, inte grått, och behöver provas.
- **Pot bunkers är det svåraste.** Utan dem blir links bara en bana med brunt gräs.

## Ordning

1. **Valet "Vilken sorts bana?"** med Parkbana och Öken, som bara knyter ihop det som redan finns. Litet arbete.
2. **Underlaget Barr/bark** (hör till Parkbana och Nordisk skogsbana).
3. **Nordisk skogsbana**, med blåbärsris och mossa.
4. **Links**, sist, eftersom pot bunkers kräver mest.

## Gamla banor

Banor som är byggda före bantyperna får en bantyp automatiskt när de laddas:

- gräsplatta (ruff) blir **Parkbana**,
- ökenplatta (waste) blir **Öken**,
- månen förblir månen.

Inget i en befintlig bana ändras; regeln sätter bara vilken bantyp den räknas till.

## Underlaget Barr/bark

Tallbarr och barkflis i varma bruna toner, under träd och i rabatter (under azaleor, körsbärsträd och höga tallar ser grön ruff fel ut). Spelmässigt ungefär som waste men bollen stannar fortare: ett slag från barr är svårare än från ruff och lättare än från bunker.

Ungefär en dags arbete. Det följer samma mönster som när waste lades till och berör:

1. **En egen färg i banans karta**, till exempel mörkt rödbrun, som färgigenkänningen i `arcade-surface.js` känner igen. Ett test ska visa att den inte förväxlas med OB, waste eller ruff. Det är den känsligaste delen.
2. **Bollfysik i `physics.js`** (fyra ställen, som för `WASTE`): bolläget, studsen (låg), bromsningen och rullningen (kort).
3. **Utseendet i markens skuggning** i `arcade.html`: målade barr och barkflis, som sanden och waste fick.
4. **Penseln i byggaren**, namn på svenska och engelska, färg i minikartan och ikon för bolläget (samma ställen som `WASTE` i `arcade.html`, `course-map.js` och `editor.html`).
5. **Landningseffekt** i `arcade-landing-fx.js`: lite barkflis som stänker upp.
6. **Tester** för färgigenkänning, fysik och penseln.

Gamla banor påverkas inte, eftersom ingen bana har den nya färgen.
