# Utredning: datorversion för launch monitor-spelare

*2026-12-10. Bygger på att jag läst koden och på mätningar i en server utan grafikkort (programvarurendering, SwiftShader). Ingenting här är mätt på en riktig dator eller ett riktigt grafikkort. Uppgifter om andra produkter kommer från deras egna webbsidor och anges med källa.*

## Sammanfattning

- **Det mesta för launch monitor-spel finns redan.** Bryggan (`gspro-bridge/`) tar emot slag i GSPro Open Connect-formatet, som många launch monitorer redan skickar. Webbsidan tar emot slagen över `ws://localhost:8081`. Det som saknas är ett program som en vanlig användare installerar med ett klick och som startar båda delarna.
- **Hur tungt spelet får bli går inte att säga utan mätning på riktig hårdvara.** Verktygen för att mäta finns redan (`?fps=1`, `?perftour=1` med två referenshål). Det som saknas är en referensdator och en budget som varje ny funktion mäts mot.
- **Den viktigaste tekniska bristen för simulatorer:** den automatiska grafiken kan inte rita färre pixlar än skärmen har. Den lägsta nivån har pixelkvot 1, så en projektor eller TV i 4K ritas alltid i full 4K, 8,3 miljoner pixlar per bildruta. Den kostnaden avgör mest i mätningarna. En renderingsskala under 1 (till exempel 0,67 eller 0,5 på stora skärmar) är den enskilt viktigaste förbättringen för simulatorspelare.
- **Rekommendation:**
  1. Minska minnet per platta.
  2. Lägg till en renderingsskala under 1 och mät på en referensdator med en budget.
  3. Bygg en Windows-version med Tauri (eller Electron) där bryggan är inbyggd.

  En ny spelmotor rekommenderas inte.

## 1. Läget i dag

### Launch monitor-kedjan

```
Launch monitor-programmet ──TCP 921 (GSPro Open Connect)──▶ bryggan (Node) ──WebSocket 8081──▶ arcade.html
```

- **`gspro-bridge/bridge.js` och `protocol.js`:**
  - Bryggan låtsas vara GSPro. Den lyssnar på TCP-port 921 på 127.0.0.1, som är GSPros standardport.
  - Den delar upp TCP-strömmen i meddelanden, skiljer slag från heartbeat och spärrar dubbletter per anslutning.
  - Den gör om varje slag till sidans format (mph, grader, rpm) och svarar med det kvitto som Open Connect kräver.
  - Den har tester i `tests/test_gspro_bridge.js`.
- **`Start-Bridge.bat`** startar bryggan på Windows. Användaren behöver då Node.js installerat, och `npm install` körs varje gång bryggan startar.
- **`arcade-lm-bridge.js`** ansluter till `ws://localhost:8081` och försöker igen var 5:e sekund (upp till 60 s mellan försöken). Sidan visar bryggans status och lämnar slagen till spelet när launch monitorn är vald som inmatning.
- **Slagens kvalitet** kontrolleras i `lm-shot-quality.js`: saknade värden, uppskattat spinn, slagnummer, och om slaget får räknas in i bagen.

**Enligt GSPro** fungerar Open Connect v1 så att GSPro Connect öppnar en socket och väntar på en klient, utan autentisering ([dokumentation](https://gsprogolf.com/GSProConnectV1.html)). GSPro räknar upp partner bland launch monitor-tillverkare, bland annat Uneekor, Foresight, Bushnell, FlightScope, Full Swing KIT, Garmin, Rapsodo MLM2PRO och ProTee VX ([gsprogolf.com](https://gsprogolf.com/)). Det finns också öppna projekt som kopplar enskilda launch monitorer till Open Connect, till exempel [MLM2PRO-GSPro-Connector](https://github.com/springbok/MLM2PRO-GSPro-Connector) och [en adapter för Garmin R10](https://github.com/matthew-johnston/gsp-r10-adapter/blob/main/README.md).

**Obs:** att en launch monitor fungerar med GSPro betyder inte automatiskt att den fungerar med vår brygga.
- En del kopplas in med GSPros egna inbyggda integrationer, inte via Open Connect.
- Vår brygga är bara testad mot de meddelanden som testerna innehåller.

Vilka launch monitorer som verkligen fungerar måste därför provas en i taget.

### Prestanda: vad vi vet

- **Kostnaden är pixlarna.** Uppmätt i programvarurendering, på en tom bana i byggläget i 1100 × 700:
  - full upplösning: cirka 550 ms per bildruta
  - pixelkvot 0,25: cirka 167 ms
  - utan uppdatering av skuggkartan: ingen tydlig skillnad
  - JavaScript: under 1 % av tiden

  På ett riktigt grafikkort är alla tider mycket kortare, men förhållandet säger åt vilket håll det lutar: fler pixlar kostar mest. Det behöver bekräftas på riktig hårdvara.
- **Den automatiska grafiken** (`arcade-auto-quality.js`) har fem nivåer. Den sänker efterbehandling, markdetalj, träd, grästuvor, avståndet där träd blir kort, vattenspegeln och pixelkvoten. Pixelkvoten går som lägst till 1.
  - Det hjälper på en telefon eller en Mac med pixelkvot 2–3.
  - Det hjälper inte alls på en vanlig Windows-skärm eller en projektor, där pixelkvoten redan är 1.
- **Mätverktyg som redan finns:**
  - **`?fps=1`** (`arcade-perf-hud.js`) visar bildtid, bildrutor per sekund, långsammaste bildrutan, ritanrop, trianglar och bildbuffertens storlek.
  - **`?perftour=1`** (`perf-tour.js`) flyger en fast kameratur över referenshål 1 (platt) och 2 (med terräng). Den mäter median, 95:e percentilen, andelen bildrutor över 33 och 50 ms, ritanrop och trianglar.
  - **`&perfq=1..5`** låser grafiknivån, och **`&perfseq=1`** kör hålen i följd så att man ser om enheten blir långsammare när den blir varm.
- **Minnet:** varje platta har flera bilder i 4096 × 4096, var och en ungefär 64 MB i datorns minne (rapporten om sammanslagna plattor, steg 0). Det kan sänkas.

### Vad sidan behöver från nätet

- **Bibliotek från CDN:**
  - three.js r128 och tillägg från `cdn.jsdelivr.net`
  - pako från `cdnjs.cloudflare.com`
  - Draco-avkodaren från `www.gstatic.com`
- **Servern** (`server.js`, 55 anrop): banor, samlingar, topplistor, slagbank, bag, konton, kopplade enheter och modellbiblioteket.
- **Service workern** (`sw.js`) sparar redan sidor, skript och CDN-bibliotek, så att spelet kan starta utan nät när det har installerats. API-anrop sparas aldrig.

## 2. Hur tungt kan det bli?

Svaret beror på tre saker: datorns grafik, skärmens upplösning och hur mycket som syns på hålet.

**Upplösningen** är den största faktorn och den lättaste att styra:

| Skärm | Pixlar per bildruta | Jämfört med 1080p |
|---|---|---|
| 1080p (1920 × 1080) | 2,1 miljoner | 1× |
| 1440p (2560 × 1440) | 3,7 miljoner | 1,8× |
| 4K (3840 × 2160) | 8,3 miljoner | 4× |
| 4K med renderingsskala 0,67 | 3,7 miljoner | 1,8× |
| 4K med renderingsskala 0,5 | 2,1 miljoner | 1× |

En projektor i 4K kräver alltså ungefär fyra gånger så mycket som en 1080p-skärm, om bilden ritas i full upplösning. Med en renderingsskala ritas bilden i lägre upplösning och skalas upp. Det ger samma kostnad som 1080p, med något mjukare bild.

**GSPro** anger i sin egen kunskapsbas grafikkort för olika nivåer. RTX 3080 nämns som det minsta de rekommenderar för 4K Ultra ([GSPro: PC-krav](https://gspro.document360.io/docs/what-pc-requirements-do-i-need-to-run-gspro), [GSPro knowledge base](https://gspro.gitbook.io/gspro-knowledge-base/pc-requirements/what-specs-can-run-gspro)). Simulatorspelare är alltså vana vid att behöva ett riktigt grafikkort för hög upplösning. Om vårt spel går mjukt på en enklare dator kan det bli en fördel. Det är dock inte mätt.

**Förslag på budget** (behöver bekräftas med mätning):

| Dator | Skärm | Mål |
|---|---|---|
| Referensdator A: laptop med inbyggd grafik (till exempel Intel Iris Xe eller AMD Radeon 680M) | 1080p | 60 bildrutor/s på referenshål 2 på grafiknivå 3, och 30/s på nivå 1 |
| Referensdator B: enkel stationär dator med eget grafikkort i lägre mellanklass | 1080p / 4K med skala 0,5 | 60/s på nivå 1 |

Budgeten mäts med `?perftour=1&perfseq=1`: 95:e percentilen och andelen bildrutor över 33 ms. Medianen räcker inte, eftersom hack syns i de långsamma bildrutorna. Siffrorna sparas i en tabell i repot. En ny grafisk funktion som tar mer än en del av marginalen kräver ett beslut.

**Det som måste byggas för att budgeten ska gå att hålla:**
1. **Renderingsskala under 1.** Den automatiska grafiken får gå ned till 0,75 eller 0,5 på stora skärmar, och spelaren kan välja den i grafikmenyn. Det är en liten ändring i `getCapPixelRatio` och `arcade-auto-quality.js`.
2. **Ett tak på bildfrekvensen** (60 eller skärmens frekvens), så att en snabb dator inte går varm i onödan.
3. **Mindre minne per platta**, enligt steg 0 i plattrapporten.

## 3. En nedladdningsbar version

### Alternativ

| | A. Installerad webbapp (PWA) + brygga | B. Tauri | C. Electron | D. Ny spelmotor (Unity/Godot) |
|---|---|---|---|---|
| **Vad det är** | Som i dag: spelet installeras i webbläsaren och bryggan körs för sig | Spelet i Windows egen webbmotor (WebView2), bryggan inbyggd | Spelet med en egen Chromium, bryggan inbyggd | Spelet byggs om |
| **Installation för spelaren** | Node.js + bryggan + webbläsaren: krångligt | Ett installationsprogram | Ett installationsprogram | Ett installationsprogram |
| **Storlek** | – | Liten (WebView2 finns redan i Windows 10/11) | Stor (Chromium följer med) | Stor |
| **Grafikprestanda** | Webbläsarens | Som Chrome, eftersom WebView2 är Chromium | Som Chrome | Bäst |
| **Bryggan** | Separat Node-process | Skrivs om i Rust, eller körs med som ett separat program | Körs i Electrons egen Node-process, nästan oförändrad | Skrivs om |
| **Delar kod med webb och mobil** | Ja | Ja | Ja | Nej |
| **Arbete** | Litet | Medel | Medel | Mycket stort |

Electrons team skriver att de väntar sig liten skillnad i prestanda mellan Electron, WebView2 och andra Chromium-baserade motorer när de ritar webbinnehåll ([electronjs.org](https://electronjs.org/blog/webview2)). På Windows bör WebGL alltså gå ungefär lika snabbt i Tauri och Electron. Skillnaden ligger i storlek, minne och starttid, och den måste mätas för vårt spel.

### Rekommendation: B (Tauri), med C (Electron) som reserv

- **Tauri ger ett litet program,** eftersom Windows 10 och 11 redan har WebView2.
- **Om bryggan skrivs om i Rust blir den en del av programmet.** Protokollet är litet: `protocol.js` är 116 rader med tester som kan följa med.
- **Om det är för mycket arbete i början väljer vi Electron.** Där kan bryggan köras nästan som den är, i samma program.

**Det här behöver lösas i båda fallen:**
1. **Biblioteken lokalt.** three.js, pako och Draco följer med i programmet i stället för att hämtas från CDN. Spelet fungerar då utan nät och får inte plötsligt en annan version.
2. **Servern.** Programmet laddar de lokala filerna men pratar med samma API som webbsidan, så konton, banor och topplistor är gemensamma.
3. **Spel utan nät** (om det behövs). Banor som redan har spelats sparas lokalt, och resultaten skickas upp när nätet kommer tillbaka. Slagbanken har redan synk (`shot-sync.js`).
4. **Uppdateringar.** Programmet måste kunna uppdatera sig själv (Tauri och Electron har stöd för det). Annars hamnar spelarna på gamla versioner som inte fungerar med servern.
5. **Kodsignering.** Ett osignerat Windows-program ger varningar från SmartScreen. Det behövs ett certifikat för kodsignering, och det kostar pengar varje år.
6. **Grafikkortet.** Programmet ska be om det kraftfulla grafikkortet på laptops som har två, och visa vilket kort som används. Det vanligaste skälet till dålig prestanda på laptops är att spelet hamnar på det inbyggda.
7. **Port 921.** Om GSPro eller ett annat simulatorprogram redan lyssnar på port 921 kan bryggan inte starta. Programmet ska då säga det tydligt.
8. **Säkerhet.** Bryggan lyssnar bara på 127.0.0.1. WebSocket-porten ska bara ta emot anslutningar från spelets egen sida.

### En sak som bör kontrolleras tidigt

I dag ansluter webbsidan, som ligger på https, till `ws://localhost:8081` utan kryptering. Chrome räknar i regel localhost som säkert och tillåter det, men nya regler för åtkomst till lokala nätverk kan ändra det. Ingen webbläsare har kontrollerats här. I ett installerat program försvinner frågan helt, och det är ett skäl till för alternativ B eller C.

## 4. Vad som gör spelet till ett eget alternativ

Det här är en bedömning, inte en mätning.

- **Bygga egna banor i samma program**, med molnsparning och delning.
- **Fungerar på telefon och dator**, med samma konto, samma bag och samma slagbank.
- **Minispel för hela familjen** (Ballongjakt, Färgkriget, Golf Combine).
- **Spelet startar i webbläsaren** för den som bara vill prova.

Grafiken kan sannolikt inte mäta sig med en inbyggd spelmotor på ett dyrt grafikkort, men den behöver inte det om spelet går mjukt på enklare datorer.

## 5. Plan i steg

| Steg | Vad | Storlek | Beror på |
|---|---|---|---|
| 0 | Mindre minne per platta (plattrapportens steg 0) | Medel | – |
| 1 | Renderingsskala under 1 (auto och manuell) och ett tak på bildfrekvensen | Liten | – |
| 2 | Mätning på referensdator A och B med `?perftour=1&perfseq=1`, och en budgettabell i repot | Liten (din tid med hårdvaran) | 1 |
| 3 | Prova bryggan med de launch monitorer som finns till hands och skriv en lista över vad som fungerar | Liten per enhet | – |
| 4 | Prototyp i Tauri: lokala bibliotek, bryggan inbyggd, samma API | Medel | – |
| 5 | Kodsignering, automatisk uppdatering, val av grafikkort, felmeddelande om port 921 | Medel | 4 |
| 6 | Spel utan nät med uppladdning i efterhand (om det behövs) | Medel–stor | 4 |

Steg 0–3 gör spelet bättre för alla, också på webben. Steg 4–6 är själva datorversionen.

## 6. Öppna frågor

1. **Vilka launch monitorer** är viktigast att stödja först? Det styr vad som provas i steg 3.
2. **Bara Windows,** eller också Mac? De flesta simulatorprogram körs på Windows, men Tauri och Electron fungerar på båda.
3. **Gratis eller betald** datorversion? Det påverkar kodsignering, uppdateringar och om det behövs en licens.
4. **Ska spelet gå utan nät?** I så fall behöver topplistor och resultat kunna laddas upp i efterhand.
5. **Ska GSPro Open Connect vara det enda protokollet,** eller ska det också finnas direkta kopplingar till launch monitorer via Bluetooth eller USB? Direkta kopplingar ger fler enheter men mycket mer arbete per enhet.

## Källor

- [GSPro Open Connect v1 Documentation](https://gsprogolf.com/GSProConnectV1.html)
- [GSPro (partner)](https://gsprogolf.com/)
- [GSPro: What PC requirements do I need to run GSPro?](https://gspro.document360.io/docs/what-pc-requirements-do-i-need-to-run-gspro)
- [GSPro knowledge base: what specs can run GSPro](https://gspro.gitbook.io/gspro-knowledge-base/pc-requirements/what-specs-can-run-gspro)
- [MLM2PRO GSPro Connector](https://github.com/springbok/MLM2PRO-GSPro-Connector)
- [Garmin R10 till GSPro-adapter](https://github.com/matthew-johnston/gsp-r10-adapter/blob/main/README.md)
- [Electron: WebView2 och Electron](https://electronjs.org/blog/webview2)
