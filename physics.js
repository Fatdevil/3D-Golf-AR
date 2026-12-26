/**
 * GolfBallPhysicsEngine V1
 * En hög-presterande, SI-baserad aerodynamisk simulator
 * Använder numerisk Runge-Kutta 4 (RK4) integration i lokala 3D-kordinater.
 */

window.GolfPhysics = (function() {
    
    // Konstanter (SI Enheter: kg, m, s, rad)
    const GRAVITY = -9.81; // m/s^2
    const MASS = 0.04593; // 45.93 gram (Golfboll standard)
    const RADIUS = 0.021335; // 42.67mm diameter
    const AREA = Math.PI * RADIUS * RADIUS;

    const GROUND = {
        restitution: 0.20,
        bounceFriction: 0.30,
        rollingDecel: 1.18, // Default FAIRWAY (mu=0.12 × 9.81)
        spinDampingPerBounce: 0.85, // Ändrad från 0.75. Mindre direkt spin-död, gör att wedgar spinner mer på greenen (GSPro-stil)
        minBounceVerticalSpeed: 1.0,
        stopSpeed: 0.05 // Sänkt från 0.50. 0.50 kapade av rullningen alldeles för tidigt (~1.1 mph). 0.05 låter bollen rulla ut naturligt.
    };

    // Rullbroms (m/s^2, mu * g) per underlag. Gäller från nedslaget och byts när bollen rullar över på ett annat underlag.
    // GREEN styrs i stället av stimp (greenMu); värdet här är bara ett reservvärde.
    const ROLL_DECEL = {
        'GREEN': 0.5, 'TEE': 1.18, 'FAIRWAY': 1.18, 'FOREGREEN': 0.88, 'SEMI-ROUGH': 2.16, 'ROUGH': 3.92,
        'FESCUE': 4.50, 'DEEP ROUGH': 5.89, 'SAND': 6.38, 'WASTE': 2.16,
        'ROAD': 0.62, 'PATH': 1.6   // a road or cart path (asphalt) rolls on and on; gravel holds it a little more than the fairway (arcade-roads.js)
    };
    // En boll som landar i sand gräver ner sig och stannar (SAND ovan). En putt som STARTAR i sand ligger på ytan och rullar: den bromsas som i
    // rough i stället. Med sandens 6,38 gick en putt med full kraft 0,29 m mot 2,71 m på fairway, och även med den fart puttern kan ge
    // (22 mph) nådde den bara 5,0 m. Nu når den 8,5 m, nära rough (9,6 m): lite kortare, eftersom sandens lie-straff är något större.
    const SAND_PUTT_DECEL = ROLL_DECEL['ROUGH'];

    // Rullfriktion på green ur stimp (Werner & Greig): en boll som släpps med 1,83 m/s rullar stimp fot, a = v^2/(2d) => mu = 0,056 vid stimp 10.
    // Delas med swing-motorn så att puttkraften och rullningen räknar på samma sätt. Stimp begränsas till 6-14.
    function greenMu(stimp) {
        let s = Math.max(6, Math.min(14, stimp || 10));
        return 0.056 * (10.0 / s);
    }

    // Rullfriktionens mu för underlaget bollen rullar på: stimp-formeln på green, annars den inkodade rullbromsen (rollingDecel / g).
    function rollMu(state) {
        if (state.terrainType === 'GREEN' && typeof window !== 'undefined' && window.GREEN_STIMP) return greenMu(window.GREEN_STIMP);
        let currentDecel = state.rollingDecel !== undefined ? state.rollingDecel : GROUND.rollingDecel;
        return currentDecel / 9.81;
    }

    // En nästan horisontell markträff är en putt (eller en boll som redan rullar): putterns loft och slagets friktion ger bollen
    // framåtrullande spinn direkt, så den börjar rulla utan studs, spin-bite och glidfas. Annars förlorar en putt ca hälften av sin sträcka.
    // Måttet är farten rakt in i marken, inte infallsvinkeln: en långsam putt faller någon centimeter och får en brant vinkel ändå.
    const ROLL_START_MAX_VERTICAL = 1.0;  // m/s rakt in i marken
    const ROLL_START_MAX_SPEED = 12.0;    // m/s totalt (ca 27 mph)
    // Bara slag som lanseras som putt: nästan ingen loft, nästan ingen spinn och låg fart. En lågt flygande chip med backspin behåller
    // vanlig studs- och spinnfysik.
    const PUTT_MAX_LAUNCH_DEG = 4;
    const PUTT_MAX_SPIN_RPM = 800;

    // Penners studs på en green: COR ur farten rakt in i marken (m/s). Kurvans minimum ligger vid ca 20,8 m/s (0,12); över 20 m/s hålls den.
    const PENNER_GREEN_BASE = 0.62;   // greenens baseCor (NORMAL) som kurvan står för; andra underlag skalas med sin baseCor / den
    function pennerCor(vn) {
        const v = Math.min(Math.max(0, vn), 20);
        return 0.510 - 0.0375 * v + 0.000903 * v * v;
    }

    // Spin-bite (se markstudsen) kan aldrig ta mer fart av bollen än friktionen hinner under själva nedslaget: farten längs marken ändras högst
    // BITE_FRICTION_MU * (1 + studskoefficient) * farten rakt in i marken (Coulomb, glidande kontakt). Utan taket vänder en lågfartschip med
    // fullt wedgespinn (t.ex. 10-20 % kraft med lobwedge) och rullar flera meter bakåt förbi startpunkten. Ett fullslag glider inte på
    // samma sätt (farten in i marken är så hög att taket aldrig nås), så det är orört.
    const BITE_FRICTION_MU = 0.55;

    // Gräsets fartberoende broms för en rullande boll (1/m): a = mu g + k v^2. En snabb boll rullar inte rent över gräset utan
    // hoppar över grästopparna och bromsas hårdare; en långsam (chip, utrullningens slut) märker nästan inget (2 m/s: +0,03 m/s^2). Förut var
    // bromsen densamma i alla farter: en låg driver på halv kraft landade i 27 m/s och rullade 116 m på fairway efter 66 m carry.
    // På greenen växer den in mellan 5 och 8 m/s: under 5 m/s gäller bara stimp (en putt på upp till 23 m vid stimp 10), över 8 m/s bromsas en
    // hård låg boll som på annat gräs. Utan den hade ett lågt slag på 90 mph mer fart kvar efter 30 m green (11 m/s) än på fairway (8 m/s).
    const TURF_ROLL_DRAG = 0.007;
    const GREEN_DRAG_FROM = 5.0, GREEN_DRAG_FULL = 8.0;   // m/s
    function turfRollDrag(terrainType, v) {
        const share = terrainType === 'GREEN' ? Math.max(0, Math.min(1, (v - GREEN_DRAG_FROM) / (GREEN_DRAG_FULL - GREEN_DRAG_FROM))) : 1;
        return TURF_ROLL_DRAG * share * v * v;
    }

    // En rullande boll (inte en glidande) får bara 5/7 av tyngdkraften längs lutningen: en del av energin går åt till att få bollen att snurra
    // (solid klot, I = 2/5 m r^2, a = g sin(v) / (1 + 2/5)). Rullmotståndet (stimp) är redan en uppmätt retardation och rörs inte. Glidfasen
    // (skid) är en glidande boll och får full tyngd.
    const ROLLING_SLOPE_FACTOR = 5 / 7;

    // Brantaste lutning (i %) där en rullande boll blir liggande på underlaget, samma villkor som stoppet i rullningen nedan:
    // g sin(v) * 5/7 <= mu g cos(v)  =>  tan(v) <= mu / (5/7). Green: mu ur stimp (7,8 % vid stimp 10, 6,0 % vid 13); övriga underlag: rullbromsen.
    // Lutningsvyn färgar det som är brantare som "bollen stannar inte".
    function restSlopeLimitPct(surface, stimp) {
        const mu = surface === 'GREEN' ? greenMu(stimp) : (ROLL_DECEL[surface] !== undefined ? ROLL_DECEL[surface] : GROUND.rollingDecel) / 9.81;
        return 100 * mu / ROLLING_SLOPE_FACTOR;
    }

    // Flyer-lie från rough: chans per slag, lägsta utgångsvinkel (en driver/trä flyger inte), och hur mycket fart/spinn som blir kvar.
    // Farten behålls, spinnet minskar; resten gör bollens egen aerodynamik (mindre spinn = mindre luftmotstånd = längre carry).
    // Kalibrerat över hela kraftskalan (10-100 %, alla klubbor som kan få flyer): rough ger +1 till +8 % carry mot fairway, deep rough
    // +7 till +9 % (med TrackMan-kurvorna, där spinnet betyder mindre för carryn). Farten höjs 3 % (deep 3,5 %) eftersom en minskad spinn annars låter ett lågfartsslag korsa gränsen för omvänd Magnus (negativt lyft
    // under 2250 rpm) och bli kortare än fairway. Gäller stiltje till måttlig vind: i motvind över ca 10 mph tappar flyern sin fördel (i
    // 11 mph ca -1 % mot fairway för 7-järn på låg kraft, i 20 mph ca -4 %, i 30 mph upp till ca -8 % för långa järn), medan medvind och
    // sidvind inte ändrar bilden. Slaget är fortfarande oftast bättre än ett vanligt rough-slag.
    // Utgångsvinklarna är TrackMans (ca 4° lägre än spelets gamla, t.ex. 5-järn 12,1° mot 16°), så vinkelgränserna nedan ligger 4° lägre än förut:
    // samma klubba får samma straff och samma flyer-chans som innan (5-järnet kan få flyer, inte drivern eller 3-träet).
    const LIE_VLA_BASE = 6;
    const FLYER_CHANCE_ROUGH = 0.15, FLYER_MIN_LAUNCH_ROUGH = 11.5, FLYER_ROUGH = { speed: 1.03, spin: 0.80 };
    const FLYER_CHANCE_DEEP = 0.25, FLYER_MIN_LAUNCH_DEEP = 17, FLYER_DEEP = { speed: 1.035, spin: 0.75 };

    // Underlaget bollen ligger på tar fart och spinn från slaget (inte från launch monitor: den mäter en riktig boll).
    // Rough och djup rough kan ge en flyer (slumpen avgörs av rand; utan rand blir det aldrig en flyer).
    // Samma funktion räknar slaget och ger lie-rutan i spelet sina siffror (lieRange), så texten kan inte glida isär från fysiken.
    function lieMultipliers(lieType, vla, rand) {
        let speed = 1.0, spin = 1.0, flyer = false;
        if (lieType === 'ROUGH') {
            let vlaFactor = Math.max(0, Math.min(1, (vla - LIE_VLA_BASE) / 35));
            if (rand && rand() < FLYER_CHANCE_ROUGH && vla > FLYER_MIN_LAUNCH_ROUGH) {
                // Flyer: gräs mellan klubba och boll tar bort en del spinn, bollen flyger längre och landar varmare.
                // Kalibrerat: carry blir +2 till +15 % mot fairway över hela kraftskalan (var +14 till +37 % vid hög kraft).
                speed = FLYER_ROUGH.speed; spin = FLYER_ROUGH.spin; flyer = true;
            } else {
                // Milder penalty for Arcade: max 15% speed loss for Driver, 5% for Wedge
                speed = 1.0 - (0.15 - (0.10 * vlaFactor));
                spin = 1.0 - (0.40 - (0.30 * vlaFactor));
            }
        } else if (lieType === 'SEMI-ROUGH') {
            speed = 0.98; spin = 0.95;
        } else if (lieType === 'FESCUE') {
            // Fescue (links, 2026-12): thin, wiry grass on a firm ground: the ball can be found and struck, so it costs less than the deep
            // rough (82-92 % of the speed against 75-90 %), but the wiry blades between club and ball take spin (50-85 % left), so the ball
            // is hard to stop. No flyer: the lie is thin, not lush.
            let vlaFactor = Math.max(0, Math.min(1, (vla - LIE_VLA_BASE) / 35));
            speed = 1.0 - (0.18 - (0.10 * vlaFactor)); // 18% loss driver, 8% wedge
            spin = 1.0 - (0.50 - (0.35 * vlaFactor));  // 50% spin loss driver, 15% wedge
        } else if (lieType === 'DEEP ROUGH') {
            let vlaFactor = Math.max(0, Math.min(1, (vla - LIE_VLA_BASE) / 35));
            if (rand && rand() < FLYER_CHANCE_DEEP && vla > FLYER_MIN_LAUNCH_DEEP) {
                // Tyngre gräs ger en kraftigare flyer än rough: +4 till +18 % mot fairway (var +27 till +41 % vid hög kraft).
                speed = FLYER_DEEP.speed; spin = FLYER_DEEP.spin; flyer = true;
            } else {
                speed = 1.0 - (0.25 - (0.15 * vlaFactor));
                spin = 1.0 - (0.60 - (0.40 * vlaFactor));
            }
        } else if (lieType === 'SAND') {
            let vlaFactor = Math.max(0, Math.min(1, (vla - LIE_VLA_BASE - 10) / 30));
            speed = 1.0 - (0.20 - (0.15 * vlaFactor));
            spin = 1.0 - (0.30 - (0.20 * vlaFactor));
        }
        return { speed: speed, spin: spin, flyer: flyer };
    }

    // Lägsta och högsta fart och spinn (andel av slaget) för ett underlag över alla utgångsvinklar, utan flyer. Det lie-rutan visar.
    function lieRange(lieType) {
        const a = lieMultipliers(lieType, -90, null), b = lieMultipliers(lieType, 90, null);
        return {
            speed: [Math.min(a.speed, b.speed), Math.max(a.speed, b.speed)],
            spin: [Math.min(a.spin, b.spin), Math.max(a.spin, b.spin)]
        };
    }

    // Texten och färgen i lie-rutan: hur mycket av farten och spinnet som blir kvar från det här underlaget (level: ok / warn / bad)
    function lieEffectText(lieType) {
        const r = lieRange(lieType);
        const pct = function (a) { const lo = Math.round(a[0] * 100), hi = Math.round(a[1] * 100); return lo === hi ? lo + '%' : lo + ' - ' + hi + '%'; };
        const worst = r.speed[0];
        return { power: pct(r.speed), spin: pct(r.spin), level: worst >= 0.95 ? 'ok' : (worst >= 0.78 ? 'warn' : 'bad') };
    }

    // Hjälpfunktioner för miljö och vektorer
    function calculateAirDensity(altFeet, tempC) {
        // Trackman gillar Referens: 0 fot, 25°C -> RHO ≈ 1.184
        let hMeters = altFeet * 0.3048;
        let tempK = tempC + 273.15;
        let p = 101325 * Math.pow(1 - 2.25577e-5 * hMeters, 5.25588);
        return p / (287.05 * tempK);
    }
    
    function vecAdd(a, b) { return [a[0]+b[0], a[1]+b[1], a[2]+b[2]]; }
    function vecSub(a, b) { return [a[0]-b[0], a[1]-b[1], a[2]-b[2]]; }
    function vecScale(a, s) { return [a[0]*s, a[1]*s, a[2]*s]; }
    function vecCross(a, b) {
        return [
            a[1]*b[2] - a[2]*b[1],
            a[2]*b[0] - a[0]*b[2],
            a[0]*b[1] - a[1]*b[0]
        ];
    }
    function vecMag(v) { return Math.sqrt(v[0]*v[0] + v[1]*v[1] + v[2]*v[2]); }
    function vecNorm(v) {
        let m = vecMag(v);
        return m === 0 ? [0,0,0] : [v[0]/m, v[1]/m, v[2]/m];
    }

    // Helper för linjär interpolering
    function lerp(a, b, t) {
        return a + (b - a) * Math.max(0, Math.min(1, t));
    }

    // Aerodynamiska koefficienter, inpassade mot TrackMans tour-snitt: PGA Tour 2024 (TrackMans egen tabell: bollfart, utgångsvinkel, spinn ->
    // carry, topphöjd och landningsvinkel, driver till PW; carry för 3- och 5-trä saknas och de passas bara på topp och landning) med full vikt,
    // och LPGA Tour 2014 (ur minnet, inte kontrollerad mot källan) med halv vikt så att modellen håller vid lägre fart. 25 °C och havsnivå.
    // Felet på carry +-3 yd, topp +-2 yd och landning +-2° per klubba, Nelder-Mead över formen nedan. Förut flög drivern 288 yd med 50 yd topp
    // och 7-järnet 158 yd med 24 yd topp. Kvar efter passningen: drivern bär 272 yd (TrackMan 282), PW 133 (142), och 3-träet går för högt (40 yd
    // topp mot 32): formen nedan (lyft bara ur spinnfaktorn) räcker inte för alla tre samtidigt.
    //   Cd = 0,238 + 0,1722 S vid 50 m/s, något lägre för en snabbare boll (Reynolds-talet: -0,048 per 25 m/s, mellan 30 och 75 m/s),
    //        stigande mot 0,40 under 20 m/s (chippar; bollen före sin dragkris)
    //   Cl = 0,6045 S^0,5344, högst 0,319 (S = spinnfaktorn R w / v)
    //   spinnet avtar 4 % per sekund (ett fritt värde gick mot 1 % men gav inte bättre passning, och 4 % ligger nära det uppmätta)
    const AERO = { cd0: 0.2380, cdV: 0.0478, cdSpin: 0.1722, cdLow: 0.40, clA: 0.6045, clB: 0.5344, clMax: 0.3187, spinDecay: 0.040 };
    function getDragCoefficient(vMag, spinRateRpm) {
        const S = (spinRateRpm * 2 * Math.PI / 60) * RADIUS / Math.max(vMag, 0.1);
        const cdHigh = AERO.cd0 + AERO.cdV * (50 - Math.max(30, Math.min(75, vMag))) / 25;
        const cd = vMag > 30 ? cdHigh : (vMag > 20 ? lerp(AERO.cdLow, AERO.cd0 + AERO.cdV * 0.8, (vMag - 20) / 10) : AERO.cdLow);
        return Math.min(cd + AERO.cdSpin * S, 0.65);
    }

    // Omvänd Magnus (negativt lyft) för en långsam boll med lite spinn: upp till -0,10 under 18 m/s och nära 0 rpm. Den blandas in mjukt,
    // mellan 22 och 18 m/s och avtagande mot 2 250 rpm. Förut bytte lyftet tvärt vid exakt 20 m/s och 2 250 rpm (från ca +0,25 till negativt):
    // en chip på 45 mph flög 8 % längre med 2 300 rpm än med 2 200.
    function getLiftCoefficient(vMag, spinParam, spinRateRpm) {
        const cl = liftCurve(spinParam);
        if (!(spinRateRpm > 0)) return cl;
        const wSpeed = Math.max(0, Math.min(1, (22.0 - vMag) / 4.0));
        const wSpin = Math.max(0, 1 - spinRateRpm / 2250.0);
        const w = wSpeed * wSpin;
        return w > 0 ? cl + (-0.10 - cl) * w : cl;
    }

    function liftCurve(spinParam) {
        return Math.min(AERO.clMax, AERO.clA * Math.pow(Math.max(0, spinParam), AERO.clB));
    }

    function evaluateState(state, dt, dv) {
        let currentV = vecAdd(state.vel, vecScale(dv, dt));
        
        // Stäng av aerodynamik under glid/rullfasen (drivs bara av markens rullmotstånd & lutning)
        if (state.phase === "roll" || state.phase === "skid") {
            let N = state.terrainNormal || [0,0,1];
            let G = [0, 0, GRAVITY];
            let gDotN = G[0]*N[0] + G[1]*N[1] + G[2]*N[2]; // Negativt värde typiskt (-9.81)
            
            // Acceleration down the slope due to gravity component
            let gParallel = [
                G[0] - gDotN * N[0],
                G[1] - gDotN * N[1],
                G[2] - gDotN * N[2]
            ];
            if (state.phase === "roll") gParallel = vecScale(gParallel, ROLLING_SLOPE_FACTOR);   // rullande boll, se ROLLING_SLOPE_FACTOR
            
            let vSpeed = vecMag(currentV);
            let normalForceMag = Math.abs(gDotN); // m/s^2 trycket mot marken
            
            // Rullfriktion härleds antingen från statisk kod (Fairway/Rough) eller dynamisk Stimp (Green)
            // Werner & Greig på green (stimp 10 kräver acceleration på ~0.55 m/s^2, mu = 0.056), annars den inkodade rullbromsen.
            let mu = rollMu(state);

            let spinTractionMag = 0;

            // Fix 2: Spin-induced roll braking (applies in both roll and skid phases)
            // Determine if spin is backspin or topspin relative to travel direction
            // Kontaktpunktens spinnhastighet: -R * (spin x N). På lutande green drar även sidospinn (lodrät axel) i bollen.
            let v_spin = [
                -RADIUS * (state.spin[1] * N[2] - state.spin[2] * N[1]),
                -RADIUS * (state.spin[2] * N[0] - state.spin[0] * N[2]),
                -RADIUS * (state.spin[0] * N[1] - state.spin[1] * N[0])
            ];
            let dirXY = vSpeed > 0.001 ? [currentV[0]/vSpeed, currentV[1]/vSpeed] : [0,0];
            let spinDotDir = v_spin[0] * dirXY[0] + v_spin[1] * dirXY[1] + v_spin[2] * (vSpeed > 0.001 ? currentV[2]/vSpeed : 0);
            
            // If spinDotDir > 0, the contact point is moving forward faster than pure sliding -> BACKSPIN
            if (spinDotDir > 0.5) { // Only apply aggressive braking for noticeable backspin
                let spinBrake = Math.min(spinDotDir * 0.50, 8.0);
                spinTractionMag = -spinBrake; // Negative means it adds to effective friction
            } else if (spinDotDir < -0.5) {
                // Topspin could theoretically push the ball forward if slipping
                // For now, just don't brake it artificially.
                spinTractionMag = 0;
            }

            // Kinetisk glidfas ("Skid") har ungefär 50-80% högre friktion än rullfriktion
            if (state.phase === "skid") {
                mu *= 1.7; 
            }
            
            let frictionAccelMag = mu * normalForceMag;
            frictionAccelMag += turfRollDrag(state.terrainType, vSpeed);   // gräset bromsar en snabb boll hårdare
            
            // Skydda mot okontrollerad Topspin-boost - friktionen får aldrig bli negativ
            let effectiveFriction = Math.max(0, frictionAccelMag - spinTractionMag);
            
            // Friktion verkar rakt mot rörelseriktningen parallellt med marken
            let dir = vSpeed > 0.001 ? vecScale(currentV, 1/vSpeed) : [0,0,0];
            let frictionAccel = vecScale(dir, -effectiveFriction);

            // (Ingen grain: förut en osynlig kraft ur bollens läge, 0,03 m/s² vid stimp 10, som spelaren inte kunde läsa av och som puttlinjen
            // och lutningsvyn inte visade. Den flyttade en lång putt eller en LW som spinner tillbaka upp till ett par decimeter.)

            let totalAccel = vecAdd(gParallel, frictionAccel);
            
            if (vSpeed < 0.05 && vecMag(gParallel) < frictionAccelMag) {
                // Farten är nära noll och gravitationssluttningen är för svag för att övervinna friktionen => STILLA
                return { dp: currentV, dv: vecScale(currentV, -1 / dt) }; // Tvingar hastighet till exakt 0
            }
            
            return { dp: currentV, dv: totalAccel };
        }
        // Wind gradient: logarithmic boundary layer profile
        // Higher altitude = stronger wind. Reference height = 10m.
        // At 30m apex: ~27% more wind. At 5m punch: ~20% less wind.
        // The height is above the ground under the ball (groundZ, the terrain height of this tick), not above z = 0: the course's
        // elevation used to set the wind (the same shot in the same headwind went 108 m with the ground at z = +30, 158 m at z = -30).
        let heightM = Math.max(0.03, state.pos[2] - (state.groundZ || 0)); // Current ball height above the ground
        let z0 = 0.03;   // Surface roughness (grass = 0.03m)
        let refH = 10.0; // Reference measurement height
        let windScale = Math.log(heightM / z0) / Math.log(refH / z0);
        windScale = Math.max(0.0, Math.min(2.0, windScale)); // Clamp 0–2×
        let heightWind = [state.wind[0] * windScale, state.wind[1] * windScale, 0];
        
        let vRel = vecSub(currentV, heightWind); // Relativ hastighet mot luften
        let vRelMag = vecMag(vRel);

        // Vid stillastående verkar bara gravitationen
        if (vRelMag < 0.1) {
            return { dp: currentV, dv: [0, 0, GRAVITY] };
        }

        let spinRate = vecMag(state.spin);
        let spinParam = (RADIUS * spinRate) / Math.max(vRelMag, 1.0); // Förhindra Magnus-singularitet vid låg fart under studsar
        let spinRateRpm = (spinRate * 60) / (2 * Math.PI); // rad/s till rpm

        let Cd = getDragCoefficient(vRelMag, spinRateRpm);
        let Cl = getLiftCoefficient(vRelMag, spinParam, spinRateRpm);

        let activeRho = state.rho || 1.184;

        // Drag Force (F_D)
        let fDragMag = 0.5 * activeRho * AREA * Cd * vRelMag * vRelMag;
        let vRelNorm = vecNorm(vRel);
        let fDrag = vecScale(vRelNorm, -fDragMag);

        // Magnus Force (Lift) (F_L)
        let magnusDir = vecNorm(vecCross(state.spin, vRel));
        let fLiftMag = 0.5 * activeRho * AREA * Cl * vRelMag * vRelMag;
        let fLift = vecScale(magnusDir, fLiftMag);

        // Totalkraft
        let fGravity = [0, 0, MASS * GRAVITY];
        let fTotal = vecAdd(fDrag, vecAdd(fLift, fGravity));

        // Acceleration = F / m
        let accel = vecScale(fTotal, 1/MASS);

        return {
            dp: currentV,
            dv: accel
        };
    }

    function stepRK4(state, dt) {
        let a = evaluateState(state, 0, [0,0,0]);
        let b = evaluateState(state, dt*0.5, a.dv);
        let c = evaluateState(state, dt*0.5, b.dv);
        let d = evaluateState(state, dt, c.dv);

        let dp = vecScale(vecAdd(a.dp, vecAdd(vecScale(b.dp, 2), vecAdd(vecScale(c.dp, 2), d.dp))), 1.0/6.0);
        let dv = vecScale(vecAdd(a.dv, vecAdd(vecScale(b.dv, 2), vecAdd(vecScale(c.dv, 2), d.dv))), 1.0/6.0);

        state.pos = vecAdd(state.pos, vecScale(dp, dt));
        state.vel = vecAdd(state.vel, vecScale(dv, dt));
        
        // Spinnet avtar i luften med AERO.spinDecay (4 % per sekund), inpassat tillsammans med Cd och Cl. Förut 5-7 % per sekund.
        let decayRate = AERO.spinDecay;
        
        state.spin = vecScale(state.spin, Math.exp(-decayRate * dt)); 
    }

    // Hålet för en boll i luften (inspel, chip, studs). Ticken delas i steg om högst 3 mm, så att en snabb boll inte hinner passera koppen eller
    // dess botten mellan två tick. pos är bollens underkant, så mittpunkten ligger RADIUS högre.
    //   mittpunkten under markytan inne i koppen -> bollen är fångad (väggarna och botten tar resten, se hålet i simulateFlight)
    //   mittpunkten över ytan men kanten närmare än bollens radie -> bollen studsar mot kanten, som ur geometrin: bort från kanten
    // Ändrar state bara när bollen träffar kanten eller fångas. ground: marken vid koppen { z, normal }.
    // Svar: null (rörde inte koppen), 'ground' (tar mark före koppen: vanlig markstuds), 'rim' eller 'captured'.
    const CUP_RADIUS = 0.054;
    function airborneCupContact(state, prevPos, prevVel, cup, ground, dt) {
        const N = ground.normal || [0, 0, 1];
        const step = vecSub(state.pos, prevPos), len = vecMag(step);
        // snabb avvisning: för högt upp, eller linjen går inte över koppen
        if (Math.min(prevPos[2], state.pos[2]) > ground.z + 0.05) return null;
        const l2 = step[0] * step[0] + step[1] * step[1];
        const u = l2 > 0 ? Math.max(0, Math.min(1, ((cup[0] - prevPos[0]) * step[0] + (cup[1] - prevPos[1]) * step[1]) / l2)) : 0;
        if (Math.hypot(prevPos[0] + u * step[0] - cup[0], prevPos[1] + u * step[1] - cup[1]) >= CUP_RADIUS) return null;

        const n = Math.max(1, Math.ceil(len / 0.003)), h = dt / n;
        const acc = vecScale(vecSub(state.vel, prevVel), 1 / dt);
        let p = [...prevPos], v = [...prevVel], rim = false;
        for (let i = 0; i < n; i++) {
            p = vecAdd(p, vecAdd(vecScale(v, h), vecScale(acc, 0.5 * h * h)));
            v = vecAdd(v, vecScale(acc, h));
            const dx = p[0] - cup[0], dy = p[1] - cup[1], d = Math.hypot(dx, dy);
            const groundZ = ground.z - (N[0] * dx + N[1] * dy) / N[2];   // markens plan genom koppens mitt
            if (d >= CUP_RADIUS) {
                if (!rim && p[2] <= groundZ && v[0] * N[0] + v[1] * N[1] + v[2] * N[2] < 0) return 'ground';
                continue;
            }
            const hc = p[2] + RADIUS - groundZ;   // mittpunktens höjd över markytan
            if (hc <= 0) {
                state.pos = p; state.vel = v;
                return 'captured';
            }
            const gap = CUP_RADIUS - d, dist = Math.hypot(gap, hc);
            if (dist >= RADIUS) continue;
            // normalen från kanten mot bollens mittpunkt: in mot koppens mitt och uppåt
            const nr = d > 1e-6 ? [-dx / d * gap / dist, -dy / d * gap / dist, hc / dist] : [0, 0, 1];
            const vn = v[0] * nr[0] + v[1] * nr[1] + v[2] * nr[2];
            if (vn >= 0) continue;
            const e = pennerCor(-vn), vt = vecSub(v, vecScale(nr, vn)), vtMag = vecMag(vt);
            const keep = vtMag > 0 ? Math.max(0, 1 - BITE_FRICTION_MU * (1 + e) * -vn / vtMag) : 0;
            v = vecAdd(vecScale(vt, keep), vecScale(nr, -e * vn));
            rim = true;
        }
        if (!rim) return null;
        state.pos = p; state.vel = v; state.spin = [0, 0, 0];
        return 'rim';
    }

    /**
     * Konverterar mänsklig input (Simulatordata) till matematisk 3D flight path
     * @param {Object} input - { ballSpeedMph, launchAngleDeg, totalSpinRpm, spinAxisDeg, azimDeg }
     * @param {Object} envCtx - { checkCollisionCallback }
     */
    function simulateFlight(input, envCtx) {
        let startPosXZY = input.startPos || [0, 0, 0];
        
        // RISK-01 FIX: Never guess units. Require explicit ballSpeedMph.
        // Old fallback (input.vMag || 0) was dangerous: a vMag in m/s would be
        // treated as mph → 68 m/s driver → 30 m/s → 75 yards instead of 215.
        // If ballSpeedMph is missing, log a clear error and abort with 0 speed.
        let baseSpeedMph = input.ballSpeedMph;
        if (baseSpeedMph === undefined || baseSpeedMph === null) {
            console.warn('[physics] ballSpeedMph saknas i input. Kontrollera att LM-bryggan skickar ballSpeedMph (mph). Använder 0.');
            baseSpeedMph = 0;
        }
        
        // Legacy fields — kept as fallbacks but explicitly documented:
        // spinTotal: old internal field, always in rpm. Safe fallback.
        // vLa, vHla, spinAxis: old internal fields. Safe fallbacks.
        let baseSpinRpm = input.totalSpinRpm !== undefined ? input.totalSpinRpm : (input.spinTotal || 2500);
        let vla = input.launchAngleDeg !== undefined ? input.launchAngleDeg : (input.vLa || 0);
        let azimDegIn = input.azimDeg !== undefined ? input.azimDeg : (input.vHla || 0);
        let spinAxisIn = input.spinAxisDeg !== undefined ? input.spinAxisDeg : (input.spinAxis || 0);
        
        let lieType = 'FAIRWAY';
        if (envCtx) {
            if (envCtx.getTerrainAt) {
                let li = envCtx.getTerrainAt(startPosXZY[0], startPosXZY[1], startPosXZY[2]);
                if (li && li.type) lieType = li.type;
            } else if (envCtx.checkCollisionCallback) {
                let li = envCtx.checkCollisionCallback(0, 0, 0); // Check precisely at origin
                if (li && li.type) lieType = li.type;
            }
        }
        
        let speedMult = 1.0;
        let spinMult = 1.0;
        
        // The lie takes something off every shot, a launch monitor's too: the monitor measures a real ball on a flat mat and knows nothing of the
        // virtual lie, so its numbers (ball speed, spin) are converted for the ground the ball lies on, like the slope correction below.
        // TEE SHOT OVERRIDE: First shot is always perfectly teed up, regardless of terrain color under it.
        if (input.isTeeShot) lieType = 'FAIRWAY';

        const lm = lieMultipliers(lieType, vla, Math.random);
        speedMult = lm.speed; spinMult = lm.spin;
        if (lm.flyer) console.log("💥 FLYER-LIE (" + lieType + "): less spin, ball flies long.");
        
        // Är detta ett putt-slag? (avgörs av hur bollen lämnar klubban, inte av hur den landar)
        const isPuttLaunch = vla <= PUTT_MAX_LAUNCH_DEG && baseSpinRpm <= PUTT_MAX_SPIN_RPM && (baseSpeedMph * 0.44704) < ROLL_START_MAX_SPEED;

        let speedMS = (baseSpeedMph * speedMult) * 0.44704; // mph -> m/s
        let spinFinal = baseSpinRpm * spinMult;
        
        let launchRads = vla * Math.PI / 180;
        let azimRads = azimDegIn * Math.PI / 180;
        
        // === SLOPE LAUNCH CORRECTION (Trackman/GSPro parity) ===
        // ALL launch monitors (SkyTrak, Trackman, Mevo, etc.) measure the ball
        // on a FLAT mat — they cannot detect virtual terrain slope.
        // Slope correction must ALWAYS apply to simulate the effect of the
        // virtual lie on the launch conditions.
        let terrainNormal = [0, 0, 1]; // Default: flat
        if (envCtx && envCtx.getTerrainAt) {
            let tStart = envCtx.getTerrainAt(startPosXZY[0], startPosXZY[1], startPosXZY[2]);
            if (tStart && tStart.normal) terrainNormal = tStart.normal;
        }
        
        let slopeForwardDeg = 0;
        let slopeSideDeg = 0;
        
        if (terrainNormal[0] !== 0 || terrainNormal[1] !== 0) {
            // Shot direction in XY plane (normalized)
            let shotDirX = Math.sin(azimRads);
            let shotDirY = Math.cos(azimRads);
            
            // EFFECT 1: Forward/backward slope → launch angle correction
            // Project terrain normal onto shot direction
            // Positive = uphill, negative = downhill
            let slopeForward = terrainNormal[0] * shotDirX + terrainNormal[1] * shotDirY;
            slopeForwardDeg = Math.asin(Math.max(-0.99, Math.min(0.99, -slopeForward))) * 180 / Math.PI;
            // Trackman data: 10% slope (~5.7°) → ~5.9° LA change ≈ 1:1 ratio
            let correctedLaunchDeg = (launchRads * 180 / Math.PI) + slopeForwardDeg;
            correctedLaunchDeg = Math.max(0.5, correctedLaunchDeg); // Floor at 0.5° (can't launch underground)
            launchRads = correctedLaunchDeg * Math.PI / 180;
            
            // EFFECT 2: Side slope → sidespin bias (D-plane lie angle geometry)
            // Perpendicular to shot direction
            let slopeSideX = -shotDirY;
            let slopeSideY =  shotDirX;
            let slopeSide = terrainNormal[0] * slopeSideX + terrainNormal[1] * slopeSideY;
            slopeSideDeg = Math.asin(Math.max(-0.99, Math.min(0.99, slopeSide))) * 180 / Math.PI;
            // Positive slopeSideDeg = ball above feet (RH: draw tendency → negative spinAxis)
            // Negative slopeSideDeg = ball below feet (RH: fade tendency → positive spinAxis)
            // Coefficient 0.65 from D-plane geometry: lie angle tilt × sin(loft)
            spinAxisIn += (-slopeSideDeg * 0.65);
            
            // EFFECT 3: Speed factor from gravity component (marginal)
            // Downhill: +1% per 5° (gravity assist). Uphill: -1% per 5°. Max ±3%.
            // (slopeForwardDeg is positive uphill: the sign was the other way round, an uphill lie gave the faster ball)
            let slopeSpeedFactor = 1.0 - Math.max(-0.03, Math.min(0.03, slopeForwardDeg * 0.002));
            speedMS *= slopeSpeedFactor;
            
            console.log(`⛰️ SLOPE LAUNCH: forward=${slopeForwardDeg.toFixed(1)}° side=${slopeSideDeg.toFixed(1)}° | LA: ${vla.toFixed(1)}°→${(launchRads*180/Math.PI).toFixed(1)}° | spinAxis: ${(spinAxisIn - (-slopeSideDeg*0.65)).toFixed(1)}°→${spinAxisIn.toFixed(1)}° | speed×${slopeSpeedFactor.toFixed(3)}`);
        }
        
        // Start hastighetsvektor
        // Y: framåt, X: höger, Z: upp
        let vX = speedMS * Math.cos(launchRads) * Math.sin(azimRads);
        let vY = speedMS * Math.cos(launchRads) * Math.cos(azimRads);
        let vZ = speedMS * Math.sin(launchRads);
        let vel = [vX, vY, vZ];

        // Start spinnvektor. Spinaxeln anges som Trackman: grader som axeln lutar från ren backspin mot sidospinn, positiv = högerkurva
        // (fade/slice för högerhänt), negativ = vänsterkurva (draw/hook). Axeln lutar i planet vinkelrätt mot bollens startfart:
        //   backspin  = horisontell axel vinkelrätt mot riktningen (lyft, ger ingen sidokraft)
        //   sidospinn = axel vinkelrätt mot både startfarten och backspinaxeln, alltså i huvudsak lodrät (ger sidokraft)
        // Förut låg sidospinnet längs flygriktningen: en sådan spinnaxel ger nästan ingen kraft i sidled (kraften byter tecken mellan
        // uppgång och fall och tar ut sig) och kurvan blev bara ca en tredjedel av en riktig, åt fel håll.
        let wRads = spinFinal * 2 * Math.PI / 60;       // rpm → rad/s
        let spinAxisRads = spinAxisIn * Math.PI / 180;   // deg → rad
        let sBackspin = wRads * Math.cos(spinAxisRads);  // backspin-komponent
        let sSidespin = wRads * Math.sin(spinAxisRads);  // sidospinn-komponent (draw/fade)

        // Backspinaxel (horisontell, vinkelrät mot riktningen)
        let bX =  Math.cos(azimRads);
        let bY = -Math.sin(azimRads);
        // Sidospinnaxel: vinkelrät mot startfarten i det lodräta plan som riktningen spänner upp (lutad med utgångsvinkeln)
        let nH = -Math.sin(launchRads), nZ = Math.cos(launchRads);
        let nX = nH * Math.sin(azimRads), nY = nH * Math.cos(azimRads);

        // Positiv axel = slice = medurs sett uppifrån = negativ rotation runt lodrät axel => höger Magnus-kraft
        let sX = sBackspin * bX - sSidespin * nX;
        let sY = sBackspin * bY - sSidespin * nY;
        let sZ = -sSidespin * nZ;
        let spin = [sX, sY, sZ];
        
        let altFt = (envCtx && envCtx.altitudeFeet !== undefined) ? envCtx.altitudeFeet : 0;
        // Fallback 15°C = USGA/Trackman standard (59°F). Matches matchSettings.temperatureC default.
        // Was 25°C — inconsistent with matchSettings which defaults to 15°C since the temperature fix.
        let tCelsius = (envCtx && envCtx.temperatureC !== undefined) ? envCtx.temperatureC : 15;
        let windVec = (envCtx && envCtx.wind) ? envCtx.wind : [0, 0, 0];
        
        // the ground under the ball at the start (the wind profile counts the height above it, see evaluateState)
        let startGround = startPosXZY[2];
        if (envCtx && envCtx.getTerrainAt) { const g0 = envCtx.getTerrainAt(startPosXZY[0], startPosXZY[1], startPosXZY[2]); if (g0 && isFinite(g0.z)) startGround = g0.z; }
        let state = {
            phase: "flight",
            groundZ: startGround,
            pos: [startPosXZY[0], startPosXZY[1], startPosXZY[2]], 
            vel: vel,
            spin: spin,
            wind: windVec,
            rho: calculateAirDensity(altFt, tCelsius)
        };

        const dt = 0.005; // Intern tick-rate 5ms
        const sampleRate = 0.005; // MÅSTE vara 5ms för att matcha Animation Loops Time-step (100ms kraschade Trackman Look-ahead kameran)
        
        let path = [];
        path.push({ 
            x: startPosXZY[0], y: startPosXZY[1], z: startPosXZY[2], 
            vx: vel[0], vy: vel[1], vz: vel[2],
            time: 0, phase: 'flight' 
        });
        
        let metrics = {
            carryMeters: 0,
            totalMeters: 0,
            apexMeters: 0,
            flightTime: 0,
            totalTime: 0,
            bounceCount: 0,
            finalTerrainType: 'FAIRWAY' // Default
        };

        let t = 0;
        let _dbgFirstGroundHit = false;
        let _dbgTreeHitCount = 0;
        
        // === FORENSICS: Scan terrain heights ahead of ball ===
        if (envCtx && envCtx.getTerrainAt) {
            let scanLog = [];
            let fwdX = vel[0] / (vecMag(vel) || 1);
            let fwdY = vel[1] / (vecMag(vel) || 1);
            for (let d = 0; d <= 250; d += 10) {
                let px = startPosXZY[0] + fwdX * d;
                let py = startPosXZY[1] + fwdY * d;
                let ti = envCtx.getTerrainAt(px, py);
                scanLog.push({ dist: d, terrainZ: ti ? ti.z.toFixed(2) : 'N/A', type: ti ? ti.type : '?' });
            }
            console.log('🔬 TERRAIN SCAN (every 10m ahead):', JSON.stringify(scanLog));
            console.log('🔬 BALL START Z:', startPosXZY[2].toFixed(3), 'TERRAIN AT START Z:', (envCtx.getTerrainAt(startPosXZY[0], startPosXZY[1]) || {z:0}).z.toFixed(3));
        }
        
        // lastSampleTime utfasas till förmån för direkta dt-ticks i path.
        // Simulator-loop
        while (state.phase !== "stopped" && state.phase !== "holed" && t < 25.0) { // Safety break efter max 25 sek in-miljö
            
            // Kolla luft-kollisioner (Träd) innan vi flyttar oss
            // SPAWN IMMUNITY: Give the ball 0.2s to escape a bad lie or tree trunk
            // Hårda hinder (sten, kaktus, trädstam, staket, murar, OB-pinnar) stoppar också en boll som studsar eller rullar, inte bara en flygande.
            const inAir = state.phase === "flight";
            const onGround = state.phase === "bounce" || state.phase === "roll" || state.phase === "skid";
            if (t > 0.20 && envCtx && envCtx.checkCollisionCallback && (inAir || onGround)) {
                let terrain = envCtx.checkCollisionCallback(state.pos[0], state.pos[1], state.pos[2]);
                const isSolid = terrain && (terrain.solid || terrain.type === 'ROCK' || terrain.type === 'CACTUS' || terrain.part === 'TRUNK');
                if (terrain && (inAir || isSolid)) {
                    if (isSolid) {
                        // Solid krock!
                        console.log(`🏌️‍♂️🪨 SOLID KROCK! Bollen träffade ett hårt objekt (${terrain.type} ${terrain.part || ''})`);
                        
                        // Anti-clipping: Tvinga ut bollen från kollisionshöljet
                        if (terrain.safePos) {
                            state.pos[0] = terrain.safePos[0];
                            state.pos[1] = terrain.safePos[1];
                        }

                        // Trigonometrisk Reflektion (Studs) mot fallets normal
                        if (terrain.n) {
                            let n = terrain.n; // [nx, ny, nz]
                            let vDotN = state.vel[0]*n[0] + state.vel[1]*n[1] + state.vel[2]*n[2];
                            
                            // Studsa enbart om vi fysiskt rör oss in i hindret (dot-product < 0)
                            if (vDotN < 0) {
                                let cor = 0.4; // 40% Bevarad rörelseenergi efter studs
                                state.vel[0] -= (1 + cor) * vDotN * n[0];
                                state.vel[1] -= (1 + cor) * vDotN * n[1];
                                state.vel[2] -= (1 + cor) * vDotN * n[2];
                                
                                // Drag-absorbering från ojämna ytor
                                state.vel[0] *= 0.8;
                                state.vel[1] *= 0.8;
                                state.vel[2] *= 0.8;
                            }
                            // Ett tak (builder-houses.js): en boll som inte har fart kvar rullar av i takets riktning i stället för att bli liggande
                            const sl = terrain.slide;
                            if (sl && Math.hypot(state.vel[0], state.vel[1], state.vel[2]) < 3) {
                                const along = state.vel[0]*sl[0] + state.vel[1]*sl[1];
                                if (along < 2) { state.vel[0] += (2 - along) * sl[0]; state.vel[1] += (2 - along) * sl[1]; }
                            }
                        } else {
                            // Fallback för ofullständig objekt-data
                            state.vel[0] *= -0.2; 
                            state.vel[1] *= -0.2; 
                        }
                        
                        // Spinn dör tvärt mot solida ytor
                        state.spin = [0,0,0];
                    } else if (terrain.type === 'BUSH') {
                        // Segt buskage drar ner farten sekventiellt (Ej solid)
                        let speedXZ = Math.sqrt(state.vel[0]*state.vel[0] + state.vel[1]*state.vel[1]);
                        if (speedXZ > 2.0 && Math.random() < 0.6) {
                            console.log(`🏌️‍♂️🌿 Bollen rasslade rakt in i en tjock buske!`);
                            state.vel[0] *= 0.4;
                            state.vel[1] *= 0.4;
                            state.vel[2] *= 0.5;
                        }
                    } else if (terrain.part === 'CANOPY') {   // any tree-like prop, not only the built-in 'TREE' (custom assets report their own id)
                        let treeHeight = terrain.height || 15.0;
                        // treeHeight is counted from the ground, so the ball's height is too. With the height above z = 0 a crown on ground at
                        // +10 m caught nothing, and one on ground below 0 let the ball through its lower part.
                        const heightAboveGround = state.pos[2] - (state.groundZ || 0);
                        if (heightAboveGround < treeHeight && heightAboveGround > 0.1) {
                            let speed = vecMag(state.vel);
                            let distTraveled = speed * dt;
                            
                            // Lövverk: ren volymetrisk sannolikhet
                            let hitProbabilityPerMeter = 0.40; 
                            let currentTickRisk = distTraveled * hitProbabilityPerMeter;
                            
                            _dbgTreeHitCount++;
                            let distFromStart = Math.sqrt((state.pos[0]-startPosXZY[0])**2 + (state.pos[1]-startPosXZY[1])**2);
                            if (_dbgTreeHitCount <= 5) {
                                console.log(`🌲 CANOPY CHECK #${_dbgTreeHitCount}: dist=${distFromStart.toFixed(1)}m, ballH=${heightAboveGround.toFixed(1)}m, treeH=${treeHeight.toFixed(1)}m, risk=${currentTickRisk.toFixed(4)}, speed=${speed.toFixed(1)}m/s`);
                            }
                            
                            if (Math.random() < currentTickRisk) {
                                console.log(`🏌️‍♂️🌲 KROCK! Bollen fastnade i lövverket på höjd: ${state.pos[2].toFixed(1)}m, dist=${distFromStart.toFixed(1)}m, treeHeight=${treeHeight.toFixed(1)}m`);
                                state.vel[0] *= 0.1;
                                state.vel[1] *= 0.1;
                                state.vel[2] = -2.0; // Bollen dröser neråt ruffen
                                state.spin = [0,0,0]; 
                            }
                        }
                    }
                }
            }
            
            // Lägg in en hook för att hämta terränginformation varje tick!
            let tInfo = { z: 0, normal: [0,0,1], type: 'FAIRWAY' };
            if (envCtx && envCtx.getTerrainAt) {
                tInfo = envCtx.getTerrainAt(state.pos[0], state.pos[1], state.pos[2]);
            }
            state.terrainNormal = tInfo.normal;
            if (isFinite(tInfo.z)) state.groundZ = tInfo.z;
            
            let prevPos = [...state.pos];
            let prevVel = [...state.vel];
            
            stepRK4(state, dt);
            
            // NYTT: Kolla väggkollision (Sargar)
            if (envCtx && envCtx.checkWallCollision) {
                let wallRes = envCtx.checkWallCollision(prevPos, state.pos, state.vel, dt);
                if (wallRes) {
                    state.pos = wallRes.pos;
                    state.vel = wallRes.vel;
                    if (wallRes.spin) state.spin = wallRes.spin;
                    // Låt phase vara kvar (roll/skid/flight)
                }
            }
            
            // En rullande boll har alltid spinnet som hör till farten (kontaktpunkten står still): spinn = N x v / R. Förut låg spinnet från
            // rullningens början kvar och dog ut långsamt: en boll som vände på en brant green räknades då som backspinnande, bromsades extra
            // och hängde kvar i vändpunkten i flera sekunder.
            if (state.phase === "roll") {
                 state.spin = vecScale(vecCross(state.terrainNormal || [0, 0, 1], state.vel), 1 / RADIUS);
            }
            // Mark-spinn decay under glidfasen (skid)
            // Speed-dependent: fast ball sheds spin quickly, slow ball retains spin for braking
            if (state.phase === "skid") {
                 let rollSpeed = vecMag(state.vel);
                 let decayFactor = 0.3 + Math.min(rollSpeed / 10.0, 1.0) * 0.9; // 0.3 at rest, 1.2 at 10+ m/s
                 let spinDecay = 1.0 - (dt * decayFactor);
                 if (spinDecay < 0) spinDecay = 0;
                 state.spin[0] *= spinDecay;
                 state.spin[1] *= spinDecay;
                 state.spin[2] *= spinDecay;
            }
            
            if (state.phase === "roll" || state.phase === "skid") {
                // BYPASS KOPPEN FÖR ATT INTE TVINGAS TILL GRÄS-YTAN I HÅLET
                let insideCup = false;
                if (envCtx && envCtx.cupPositionLocal) {
                    let dX = state.pos[0] - envCtx.cupPositionLocal[0];
                    let dY = state.pos[1] - envCtx.cupPositionLocal[1];
                    if (dX*dX + dY*dY < 0.054*0.054) insideCup = true;
                }

                if (!insideCup) {
                    // Tvinga bollen att "hug the ground" och uppdatera hastighetsvektor så den är parallell!
                    let freshT = envCtx && envCtx.getTerrainAt ? envCtx.getTerrainAt(state.pos[0], state.pos[1], state.pos[2]) : tInfo;
                    state.pos[2] = freshT.z;
                    
                    let vDotN = state.vel[0]*freshT.normal[0] + state.vel[1]*freshT.normal[1] + state.vel[2]*freshT.normal[2];
                    state.vel[0] -= vDotN * freshT.normal[0];
                    state.vel[1] -= vDotN * freshT.normal[1];
                    state.vel[2] -= vDotN * freshT.normal[2];
                }
            }
            
            t += dt;
            
            // Evaluera Apex: the height above the start (TrackMan's apex), not above z = 0 (that put the course's elevation into it)
            if (state.pos[2] - startPosXZY[2] > metrics.apexMeters) metrics.apexMeters = state.pos[2] - startPosXZY[2];

            // Identifiera om vi svävar över koppen
            let overCup = false;
            if (envCtx && envCtx.cupPositionLocal) {
                let dX = state.pos[0] - envCtx.cupPositionLocal[0];
                let dY = state.pos[1] - envCtx.cupPositionLocal[1];
                if (dX*dX + dY*dY < 0.054*0.054) overCup = true;
            }
            // En boll i luften mot koppen (en boll som rullat i är redan fångad, se hålet nedan)
            if (envCtx && envCtx.cupPositionLocal && !state.inCup && (state.phase === "flight" || state.phase === "bounce")) {
                const cup = envCtx.cupPositionLocal;
                const cupGround = envCtx.getTerrainAt ? envCtx.getTerrainAt(cup[0], cup[1]) : tInfo;
                const contact = airborneCupContact(state, prevPos, prevVel, cup, cupGround, dt);
                if (contact === 'ground') {
                    overCup = false;   // bollen tar mark före koppen: vanlig markstuds, även om ticken slutar över hålet
                } else if (contact) {
                    if (state.phase === "flight") {   // det första nedslaget är i hålet: här slutar carryn
                        metrics.carryMeters = Math.hypot(state.pos[0] - startPosXZY[0], state.pos[1] - startPosXZY[1]);
                        metrics.flightTime = t;
                    }
                    metrics.finalTerrainType = state.terrainType = cupGround.type || 'GREEN';
                    state.rollingDecel = ROLL_DECEL[state.terrainType];
                    overCup = true;            // koppen har tagit hand om kontakten den här ticken
                    if (contact === 'captured') {
                        state.inCup = true;
                        state.phase = "flight";
                    } else {
                        state.phase = "bounce";
                        metrics.bounceCount++;
                    }
                }
            }

            // En fångad boll är under markytan inne i koppen: ingen markstuds, även om ticken har fört den förbi koppens vägg
            if (state.inCup && state.pos[2] < tInfo.z) overCup = true;

            // Markkontakt och Fysik-övergång via 3D Slopes (Bypass om vi är över koppen!)
            // Only trigger collision physics if we are falling/bouncing. If already skidding/rolling, we hug the ground naturally.
            // Bara en boll på väg IN i marken studsar. I en brant uppförsbacke kan bollen ligga någon millimeter under ytan ticken efter en studs,
            // på väg ut: den speglades då tillbaka ner i marken och hoppet försvann. Vatten har vattenytans höjd men bottnens lutning (arcade.html
            // physicsTerrainAt), så där avgör den lodräta farten.
            const intoGround = tInfo.type === 'WATER' ? state.vel[2] < 0
                : state.vel[0] * tInfo.normal[0] + state.vel[1] * tInfo.normal[1] + state.vel[2] * tInfo.normal[2] < 0;
            if (state.pos[2] <= tInfo.z && intoGround && (state.phase === "flight" || state.phase === "bounce") && !overCup) {
                
                // === FORENSICS: Log first ground collision ===
                if (!_dbgFirstGroundHit && state.phase === 'flight') {
                    _dbgFirstGroundHit = true;
                    let distFromStart = Math.sqrt((state.pos[0]-startPosXZY[0])**2 + (state.pos[1]-startPosXZY[1])**2);
                    console.log('🔬 FIRST GROUND HIT:', JSON.stringify({
                        time: t.toFixed(3),
                        distFromStartM: distFromStart.toFixed(1),
                        distFromStartYds: (distFromStart * 1.09361).toFixed(1),
                        ballZ: state.pos[2].toFixed(3),
                        terrainZ: tInfo.z.toFixed(3),
                        prevBallZ: prevPos[2].toFixed(3),
                        terrainType: tInfo.type,
                        ballPos: { x: state.pos[0].toFixed(2), y: state.pos[1].toFixed(2) },
                        velZ: state.vel[2].toFixed(2),
                        treeHitsBeforeGround: _dbgTreeHitCount
                    }));
                }
                
                // 1. Beräkna den exakta tidpunkten då bollen dök igenom z-kartan
                let travelZ = prevPos[2] - state.pos[2];
                let f = travelZ > 0.0001 ? Math.max(0, Math.min(1, (prevPos[2] - tInfo.z) / travelZ)) : 0;   // inom ticken: aldrig bakåt förbi prevPos
                
                // 2. Interpolera en exakt nerslagspunkt
                let impactPos = [
                    prevPos[0] + (state.pos[0] - prevPos[0]) * f,
                    prevPos[1] + (state.pos[1] - prevPos[1]) * f,
                    tInfo.z
                ];
                let impactVel = [
                    prevVel[0] + (state.vel[0] - prevVel[0]) * f,
                    prevVel[1] + (state.vel[1] - prevVel[1]) * f,
                    prevVel[2] + (state.vel[2] - prevVel[2]) * f
                ];
                
                let rawUncorrectedZ = state.pos[2];

                state.pos = [...impactPos];
                state.vel = [...impactVel];
                state.inCup = false;
                
                if (metrics.bounceCount === 0 && state.phase === 'flight') {
                    metrics.carryMeters = Math.sqrt((state.pos[0]-startPosXZY[0])*(state.pos[0]-startPosXZY[0]) + (state.pos[1]-startPosXZY[1])*(state.pos[1]-startPosXZY[1]));
                }
                
                // Bestäm markens fysikegenskaper
                let impactTerrainType = tInfo.type || 'FAIRWAY';
                if (envCtx && envCtx.checkCollisionCallback) {
                    // BUG-03 FIX: Pass actual impact height (was hardcoded 0) so
                    // cylinder/sphere/tree physics use correct height for collision.
                    let impactRes = envCtx.checkCollisionCallback(impactPos[0], impactPos[1], impactPos[2]);
                    // Bara ett underlag får ersätta marken. Ett föremåls typ (en låg trädkrona, en buske) är inget underlag: förut studsade bollen
                    // under en låg krona på green som på ett okänt underlag och rullade 6 m i stället för att stanna.
                    const hitType = impactRes ? impactRes.type : null;
                    if (hitType && (ROLL_DECEL[hitType] !== undefined || hitType === 'WATER' || hitType === 'OB')) impactTerrainType = hitType;
                }
                
                // Beräkna infallsvinkel mot markytan (0° = längs marken, 90° = lodrätt ner)
                let N = tInfo.normal;
                let vMagImpact = vecMag(impactVel);
                let vDotN_impact = impactVel[0]*N[0] + impactVel[1]*N[1] + impactVel[2]*N[2];
                let incidenceAngleDeg = 90.0;
                if (vMagImpact > 0.001) {
                    incidenceAngleDeg = 90.0 - Math.acos(Math.abs(vDotN_impact) / vMagImpact) * (180.0/Math.PI);
                }
                
                // En putt som startar i sand ligger på ytan och rullar direkt (en boll som landar i sand gräver ner sig: SAND nedan)
                const puttFromSand = isPuttLaunch && lieType === 'SAND' && impactTerrainType === 'SAND';
                let rollsAtOnce = isPuttLaunch && (state.phase === "flight" || state.phase === "bounce")
                    && Math.abs(vDotN_impact) < ROLL_START_MAX_VERTICAL
                    && vMagImpact < ROLL_START_MAX_SPEED
                    && (impactTerrainType !== 'SAND' || puttFromSand) && impactTerrainType !== 'WATER' && impactTerrainType !== 'OB';

                let baseCor = GROUND.restitution;
                let cFriction = GROUND.bounceFriction;
                let cRollingDecel = ROLL_DECEL[impactTerrainType] !== undefined ? ROLL_DECEL[impactTerrainType] : GROUND.rollingDecel;
                if (puttFromSand) cRollingDecel = SAND_PUTT_DECEL;
                
                if (impactTerrainType === 'GREEN') {
                    // Mjukhet baserad på inställningar
                    let firmness = (typeof window !== 'undefined' && window.matchSettings) ? window.matchSettings.greenFirmness : 'NORMAL';
                    if (firmness === 'SOFT') {
                        baseCor = 0.52; cFriction = 0.20;
                    } else if (firmness === 'FIRM') {
                        baseCor = 0.72; cFriction = 0.10;
                    } else {
                        // NORMAL fallback
                        baseCor = 0.62; cFriction = 0.15;
                    }
                } else if (impactTerrainType === 'TEE' || impactTerrainType === 'FAIRWAY') {
                    baseCor = 0.58; cFriction = 0.15; // roll_mu 0.12
                } else if (impactTerrainType === 'FOREGREEN') {
                    baseCor = 0.60; cFriction = 0.14; // Between green and fairway (apron cut)
                } else if (impactTerrainType === 'SEMI-ROUGH') {
                    baseCor = 0.50; cFriction = 0.20; // roll_mu 0.22
                } else if (impactTerrainType === 'ROUGH') {
                    baseCor = 0.43; cFriction = 0.25; // roll_mu 0.40
                } else if (impactTerrainType === 'FESCUE') {
                    baseCor = 0.38; cFriction = 0.30; // roll_mu 0.46 — between rough and deep rough
                } else if (impactTerrainType === 'DEEP ROUGH') {
                    baseCor = 0.35; cFriction = 0.35; // roll_mu 0.60
                } else if (impactTerrainType === 'SAND') {
                    baseCor = 0.30; cFriction = 0.50; // roll_mu 0.65
                } else if (impactTerrainType === 'WASTE') {
                    baseCor = 0.32; cFriction = 0.25; // roll_mu 0.22
                } else if (impactTerrainType === 'ROAD') {
                    baseCor = 0.86; cFriction = 0.10; // asphalt: the ball bounces high off it
                } else if (impactTerrainType === 'PATH') {
                    baseCor = 0.55; cFriction = 0.28; // packed gravel: firm, grabs a little
                } else if (impactTerrainType === 'OB') {
                    // Out of bounds is decided where the ball comes to rest (Rule 18.2a): a ball that lands out of bounds and bounces or rolls
                    // back in is in play. The ground beyond the line plays like rough (metrics.finalTerrainType is set from the rest, below).
                    baseCor = 0.43; cFriction = 0.25; cRollingDecel = ROLL_DECEL['ROUGH'];
                }
                
                // Studsens elasticitet (COR) ur farten rakt in i marken, Penners modell för en green (Penner 2002, "The run of a golf ball"):
                // e = 0,510 - 0,0375 v + 0,000903 v^2 (v i m/s, gäller till ca 20 m/s). Underlagens skillnader behålls som kvoten mot greenens
                // baseCor (0,62): fairway 0,94, rough 0,69, sand 0,48, mjuk / hård green 0,84 / 1,16. Förut var det baseCor - 0,004 x infallsvinkeln
                // (0,40-0,44 för ett fullt slag) och första studsen blev 2-4 m hög; ett brant nedslag har nu den höga farten in i marken och den låga COR:en.
                let cRestitution = Math.max(0.05, pennerCor(Math.abs(vDotN_impact)) * baseCor / PENNER_GREEN_BASE);
                
                if (impactTerrainType === 'WATER') {
                    // WATER SKIMMING TRACKMAN MACKA!
                    let vZ = state.vel[2];
                    let vXY = Math.sqrt(state.vel[0]*state.vel[0] + state.vel[1]*state.vel[1]);
                    // Bollen måste sjunka för att landAngle ska räknas
                    let landAngleRad = vZ < 0 ? Math.atan2(Math.abs(vZ), vXY) : 1.0; 
                    let landAngleDeg = landAngleRad * 180 / Math.PI;
                    let vMagImpact = Math.sqrt(vXY*vXY + vZ*vZ);
                    
                    // Om inkommande vinkel är extremt låg (<15°) och farten är hög (>18 m/s), skimmar vi på vattnet
                    if (landAngleDeg < 15.0 && vMagImpact > 18.0 && state.phase === "flight") {
                        console.log(`💦 VATTENSKIMMING! Vinkel in: ${landAngleDeg.toFixed(1)}°. Fart: ${vMagImpact.toFixed(1)} m/s`);
                        // Deflektera hårt (massive energiförlust)
                        cRestitution = 0.15; 
                        cFriction = 0.90; // Vattnet greppar bollen och dödar all spinn omedelbart
                        cRollingDecel = 30.0;
                    } else {
                        state.phase = "stopped";
                        metrics.finalTerrainType = 'WATER';
                        metrics.inWater = true;
                        continue; // Plask!
                    }
                }
                
                state.rollingDecel = cRollingDecel;
                metrics.finalTerrainType = impactTerrainType;
                state.terrainType = impactTerrainType; // Spara ner det i staten
                
                if (state.phase === "flight" || state.phase === "bounce") {
                    if (state.phase === "flight") {
                        metrics.carryMeters = Math.sqrt((state.pos[0]-startPosXZY[0])*(state.pos[0]-startPosXZY[0]) + (state.pos[1]-startPosXZY[1])*(state.pos[1]-startPosXZY[1]));
                        metrics.flightTime = t - dt + f * dt;
                        
                        console.log(`⛳ IMPACT DATA (${impactTerrainType}) ⛳`);
                        console.log("Impact Vel Z: " + state.vel[2].toFixed(2) + " m/s");
                        console.log("Spinn vid impact: " + ((vecMag(state.spin)*60)/(2*Math.PI)).toFixed(0) + " RPM");
                    }
                    
                    // 3D Vektor Reflektion mot lutningen (tInfo.normal)
                    let N = tInfo.normal;
                    let V = [...impactVel];
                    let vDotN = V[0]*N[0] + V[1]*N[1] + V[2]*N[2];
                    
                    let vPerp = vecScale(N, vDotN);  // Vektor rakt in i marken
                    let vTan = vecSub(V, vPerp);     // Hastighet längs ytan
                    
                    // Angle-dependent tangential restitution (Sports Engineering 2023)
                    // Steep impacts lose more tangential speed than shallow ones
                    // Values account for coexistence with Penner spin-bite model (line 702+)
                    // Green firmness affects tangential retention:
                    //   SOFT: ball digs in → less tangential speed retained
                    //   FIRM: ball skips off → more tangential speed retained
                    let greenE_T = 0.50; // NORMAL default (squared curve: at 35° → e_t=0.697)
                    if (impactTerrainType === 'GREEN') {
                        let firmness = (typeof window !== 'undefined' && window.matchSettings) ? window.matchSettings.greenFirmness : 'NORMAL';
                        if (firmness === 'SOFT') greenE_T = 0.38;   // More absorption
                        else if (firmness === 'FIRM') greenE_T = 0.60; // More skip
                    }
                    const E_T_BASE = {
                        'GREEN': greenE_T, 'FOREGREEN': 0.55, 'FAIRWAY': 0.58, 'TEE': 0.58,
                        'SEMI-ROUGH': 0.45, 'ROUGH': 0.35, 'DEEP ROUGH': 0.25, 'FESCUE': 0.25,
                        'SAND': 0.20, 'WASTE': 0.52, 'ROAD': 0.78, 'PATH': 0.5
                    };
                    let e_t_base = E_T_BASE[impactTerrainType] || 0.78;
                    // Shallow angles (putts) should retain nearly all tangential speed
                    // At 0° (pure roll): e_t = 1.0 (no energy loss)
                    // At 45° (steep impact): e_t = e_t_base (full restitution effect)
                    // Squared curve: gentle at low angles, aggressive at high angles
                    let angleFactor = Math.min(1.0, incidenceAngleDeg / 45.0);
                    angleFactor = angleFactor * angleFactor; // Squared: gentle for putts, steep for wedges
                    let e_t = 1.0 - angleFactor * (1.0 - e_t_base);
                    // Floor: 0.40 for most surfaces, 0.15 for fescue (steep angles check the ball hard)
                    let e_t_floor = (impactTerrainType === 'FESCUE') ? 0.15 : 0.40;
                    e_t = Math.max(e_t_floor, e_t);
                    // Sand takes the speed along the ground at any angle: a low ball does not skim through a bunker (with the angle rule a
                    // 60 mph ball landing at 8° kept almost all of it and rolled 23 m through the sand). A putt from the sand rolls (rollsAtOnce).
                    if (impactTerrainType === 'SAND') e_t = e_t_base;
                    // Putt 1.5°:  factor=0.001 → e_t=0.999 (zero loss)
                    // Chip 10°:   factor=0.049 → e_t=0.988
                    // 7-iron 25°: factor=0.309 → e_t=0.932 (fairway 0.88→0.963)
                    // Wedge 35°:  factor=0.605 → e_t=0.849 (green 0.75→0.849)
                    // Driver 38°: factor=0.713 → e_t=0.914 (fairway 0.88→0.914)
                    
                    // Bounce Physics
                    let bounceVel = vecAdd(
                        vecScale(vPerp, -cRestitution),  // Normal forces push out
                        vecScale(vTan, e_t)              // Angle-dependent tangential restitution
                    );
                    if (rollsAtOnce) bounceVel = [...vTan]; // rullar direkt: ingen studs, farten längs marken behålls

                    // Fysiskt korrekt spin-bite på lutningar inspirerat av Penner
                    // Green firmness affects grip: SOFT grips more (spin bites deeper)
                    let GRIP = 0.85; // Non-green default
                    if (impactTerrainType === 'GREEN') {
                        let firmness = (typeof window !== 'undefined' && window.matchSettings) ? window.matchSettings.greenFirmness : 'NORMAL';
                        if (firmness === 'SOFT') GRIP = 1.0;        // Maximum grip — ball digs in
                        else if (firmness === 'FIRM') GRIP = 0.92;  // Less grip — ball skips
                        else GRIP = 0.98;                           // NORMAL
                    }
                    // Kontaktpunktens glidfart mot ytan i 3D: v_kontakt = vTan - R * (spin x N). Spinn runt vilken axel som helst ger
                    // alltså glid, och på lutande green lutar normalen så att även sidospinn (lodrät axel) får ett tangentiellt bidrag.
                    // På plan mark (N = [0,0,1]): (Vx - R*spinY, Vy + R*spinX).
                    // Glidet räknas på farten som är kvar efter e_t (den fart bollen faktiskt studsar vidare med). Förut räknades det på hela
                    // vTan: farten längs marken bromsades två gånger, friktionen drog förbi rent rull och vände glidet. Ett fullt 7-järn hoppade
                    // då bakåt i första studsen (14,6 -> -0,25 m/s), med överspinn som sköt det framåt i nästa (+1,4 m/s).
                    const sp = state.spin;
                    let vContact = [
                        e_t * vTan[0] - RADIUS * (sp[1] * N[2] - sp[2] * N[1]),
                        e_t * vTan[1] - RADIUS * (sp[2] * N[0] - sp[0] * N[2]),
                        e_t * vTan[2] - RADIUS * (sp[0] * N[1] - sp[1] * N[0])
                    ];

                    // Energi överförs mellan translation (spinoff) och rotation (bite)
                    let biteK = rollsAtOnce ? 0 : -GRIP / 3.5;
                    let dV = vecScale(vContact, biteK);
                    let biteMag = vecMag(dV);
                    let biteMax = BITE_FRICTION_MU * (1 + cRestitution) * Math.abs(vDotN);
                    if (biteMag > biteMax) dV = vecScale(dV, biteMax / biteMag);

                    bounceVel = vecAdd(bounceVel, dV);

                    // Friktionsimpulsen vrider bollen: dOmega = -(2.5 / R) * (N x dV)
                    state.spin = [
                        sp[0] - (2.5 / RADIUS) * (N[1] * dV[2] - N[2] * dV[1]),
                        sp[1] - (2.5 / RADIUS) * (N[2] * dV[0] - N[0] * dV[2]),
                        sp[2] - (2.5 / RADIUS) * (N[0] * dV[1] - N[1] * dV[0])
                    ];

                    state.vel = bounceVel;
                    // Green firmness affects spin retention per bounce:
                    //   SOFT: more spin survives (ball embeds slightly, gentler impact)
                    //   FIRM: less spin survives (harder impact kills spin faster)
                    let spinDamp = GROUND.spinDampingPerBounce; // 0.85 default
                    if (impactTerrainType === 'GREEN') {
                        let firmness = (typeof window !== 'undefined' && window.matchSettings) ? window.matchSettings.greenFirmness : 'NORMAL';
                        if (firmness === 'SOFT') spinDamp = 0.90;   // More spin retained
                        else if (firmness === 'FIRM') spinDamp = 0.78; // Less spin retained
                    }
                    state.spin = vecScale(state.spin, spinDamp);
                    if (rollsAtOnce) {
                        // framåtrullande spinn som matchar farten (kontaktpunkten står still): ingen extra broms av spinn
                        state.spin = [-vTan[1] / RADIUS, vTan[0] / RADIUS, 0];
                    }
                    
                    // Är studsen för mjuk uppåt längs ytan? => Rullfas
                    let bounceZMag = vecMag(vecScale(vPerp, -cRestitution));
                    if (rollsAtOnce || bounceZMag < GROUND.minBounceVerticalSpeed || impactTerrainType === 'SAND') {
                        // Greener genererar mer skid eftersom kinetisk gräsfriktion måste överkommas först
                        if (impactTerrainType === 'GREEN' && !rollsAtOnce) {
                            state.phase = "skid"; 
                        } else {
                            state.phase = "roll";
                        }
                        {
                            // En boll som går över till marken med kvar glid (kontaktpunkten rör sig mot marken) glider tills den rullar rent och
                            // tappar då 2/7 av glidet (samma impuls som spin-bite, 1 / 3,5, men utan taket: glidet hinner tas bort under glidsträckan).
                            // Förut rullade bollen vidare med hela glidfarten (greenens glidfas har bara 1,7 x rullfriktionen): en låg boll med halv
                            // kraft och driver rullade 136 m på fairway efter 66 m carry.
                            if (!rollsAtOnce) {
                                const s2 = state.spin, Vs = state.vel;
                                const vC = [
                                    Vs[0] - RADIUS * (s2[1] * N[2] - s2[2] * N[1]),
                                    Vs[1] - RADIUS * (s2[2] * N[0] - s2[0] * N[2]),
                                    Vs[2] - RADIUS * (s2[0] * N[1] - s2[1] * N[0])
                                ];
                                const dS = vecScale(vC, -1 / 3.5);
                                state.vel = vecAdd(Vs, dS);
                                state.spin = [
                                    s2[0] - (2.5 / RADIUS) * (N[1] * dS[2] - N[2] * dS[1]),
                                    s2[1] - (2.5 / RADIUS) * (N[2] * dS[0] - N[0] * dS[2]),
                                    s2[2] - (2.5 / RADIUS) * (N[0] * dS[1] - N[1] * dS[0])
                                ];
                            }
                        }
                        
                        // Tvinga hastigheten att vara helt parallell med ytan (nolla vDotN lokalt)
                        let newVDotN = state.vel[0]*N[0] + state.vel[1]*N[1] + state.vel[2]*N[2];
                        state.vel = [
                            state.vel[0] - newVDotN * N[0],
                            state.vel[1] - newVDotN * N[1],
                            state.vel[2] - newVDotN * N[2]
                        ];
                    } else {
                        state.phase = "bounce";
                        metrics.bounceCount++;
                    }
                }
                // (Skid/roll transitions handled below)
            } // END COLLISION BLOCK

            // Phase transitions for ground movement
            if (state.phase === "skid" || state.phase === "roll") {
                // Tvinga bollen att "hug the ground" under rullning (följa backar)
                let freshT = envCtx && envCtx.getTerrainAt ? envCtx.getTerrainAt(state.pos[0], state.pos[1], state.pos[2]) : tInfo;
                
                // Om vi svävar exakt över koppen, låt bli att tvinga upp den till marknivå
                let overCup = false;
                if (envCtx && envCtx.cupPositionLocal) {
                    let dX = state.pos[0] - envCtx.cupPositionLocal[0];
                    let dY = state.pos[1] - envCtx.cupPositionLocal[1];
                    if (dX*dX + dY*dY < 0.054*0.054) overCup = true;
                }

                if (!overCup) {
                    // WATER HAZARD CHECK: Ball rolling/skidding into water = splash!
                    if (freshT.type === 'WATER') {
                        state.phase = "stopped";
                        state.vel = [0, 0, 0];
                        metrics.finalTerrainType = 'WATER';
                        metrics.inWater = true;
                        console.log(`💦 WATER HAZARD! Ball rolled into water at [${state.pos[0].toFixed(1)}, ${state.pos[1].toFixed(1)}]`);
                        continue;
                    }
                    
                    // Rullar bollen över på ett annat underlag bromsar det underlaget från och med nu (rough, green, fairway osv), inte det
                    // bollen landade på. finalTerrainType är oförändrad: den är nedslagsunderlaget som spelet läser av.
                    if (freshT.type && freshT.type !== state.terrainType && ROLL_DECEL[freshT.type] !== undefined) {
                        state.terrainType = freshT.type;
                        state.rollingDecel = ROLL_DECEL[freshT.type];
                    }

                    state.pos[2] = freshT.z; // Fix: Clamp to ground
                    
                    // Projicera hastigheten längs markens lutning
                    let dot = state.vel[0]*freshT.normal[0] + state.vel[1]*freshT.normal[1] + state.vel[2]*freshT.normal[2];
                    state.vel[0] -= dot * freshT.normal[0];
                    state.vel[1] -= dot * freshT.normal[1];
                    state.vel[2] -= dot * freshT.normal[2];
                }

                let speedXY = vecMag(state.vel);
                
                // Övergång Skid -> Roll
                // BUG-05 FIX: Surface-specific skid→roll threshold.
                // Previous universal 2.0 m/s was too high for fast greens (Stimp 12+).
                if (state.phase === "skid") {
                    // Bollen glider så länge kontaktpunkten rör sig mot marken: glidet är v - R (spinn x N), som i studsen. Förut jämfördes
                    // bara farten med spinnets storlek, så en boll med lika mycket backspinn som fart (kontaktpunkten glider med dubbla farten)
                    // räknades som rullande. I dag tar övergången till marken bort glidet helt (2/7-impulsen ovan), så kontrollen avgör inget
                    // slag än; den ska vara rätt om glid kommer in en annan väg.
                    const Ns = freshT.normal || [0, 0, 1], sk = state.spin, Vk = state.vel;
                    const slip = vecMag([
                        Vk[0] - RADIUS * (sk[1] * Ns[2] - sk[2] * Ns[1]),
                        Vk[1] - RADIUS * (sk[2] * Ns[0] - sk[0] * Ns[2]),
                        Vk[2] - RADIUS * (sk[0] * Ns[1] - sk[1] * Ns[0])
                    ]);
                    const SKID_TO_ROLL_THRESHOLD = {
                        'GREEN':      0.8,  // Fast surface: low threshold
                        'TEE':        1.0,
                        'FAIRWAY':    1.5,
                        'SEMI-ROUGH': 1.8,
                        'ROUGH':      2.0,
                        'DEEP ROUGH': 2.5,
                        'FESCUE':     2.2,
                        'SAND':       2.5,
                        'WASTE':      1.5,
                        'ROAD':       1.0,
                        'PATH':       1.6,
                    };
                    let skidThreshold = SKID_TO_ROLL_THRESHOLD[state.terrainType] || 1.5;
                    if (slip < skidThreshold || speedXY < skidThreshold) {
                        state.phase = "roll"; // Hjulet har fått fäste!
                    }
                }

                if (speedXY < GROUND.stopSpeed) {
                    // Bollen blir bara liggande om rullmotståndet håller emot lutningen. På en lutning som är brantare än mu / (5/7) (green: ca 7,8 % vid
                    // stimp 10) vänder den i stället och rullar tillbaka, i stället för att fastna i vändpunkten när farten passerar noll.
                    let N = freshT.normal;
                    let gNormal = Math.abs(GRAVITY) * N[2];   // tyngdens del mot underlaget
                    let gAlongSlope = vecMag([gNormal * N[0], gNormal * N[1], gNormal * N[2] + GRAVITY]);   // g minus normaldelen = ner längs lutningen
                    if (gAlongSlope * (state.phase === "roll" ? ROLLING_SLOPE_FACTOR : 1) <= rollMu(state) * gNormal) {
                        state.phase = "stopped";
                        state.vel = [0, 0, 0];
                    }
                }
            }

            // --- KOLLA HÅLET (CUP INTERACTION - 3D RATTLE) ---
            if (envCtx && envCtx.cupPositionLocal && (state.phase === 'roll' || state.phase === 'skid' || state.phase === 'flight')) {
                // Hålets golv ligger vanligtvis ca 10.8 cm (0.108m) under ytan
                let cupBottomZ = tInfo.z - 0.108;
                let isBelowGround = state.pos[2] < tInfo.z;

                let dX = state.pos[0] - envCtx.cupPositionLocal[0];
                let dY = state.pos[1] - envCtx.cupPositionLocal[1];
                let distToCenter = Math.sqrt(dX*dX + dY*dY);

                // Bollen ska bara bedömas en gång per inträde i koppens radie: en boll som passerar mitten för snabbt för att fångas och sedan
                // saktar in får inte fångas på utgångskanten (den lämnar koppen vågrätt, fångas om och fastnar). Flaggan nollas när den lämnat radien.
                if (distToCenter >= 0.054 && !(state.inCup && isBelowGround)) { state.cupEntryJudged = false; state.inCup = false; }

                // En rullande boll som når koppen (en boll i luften: airborneCupContact ovan). Den bedöms på farten i alla lutningar: i utförslut ligger
                // den alltid lägre än marken en tick tidigare (tInfo), räknades förut som redan nere i hålet och gick i hur fort den än rullade.
                if (state.phase !== 'flight' && distToCenter < 0.054 && !state.cupEntryJudged) {
                    state.cupEntryJudged = true;
                    let speedXY = vecMag([state.vel[0], state.vel[1], 0]);
                    // Hur nära mitten bollen går avgörs av färdlinjens avstånd till hålets mitt, inte av avståndet just när bollen upptäcks:
                    // en rullande boll upptäcks första gången alltid vid kanten (avstånd ca 0,054), även om den går rakt mot mitten.
                    let lineOffset = distToCenter;
                    if (speedXY > 0.05) lineOffset = Math.abs(dX * state.vel[1] - dY * state.vel[0]) / speedXY;
                    let offsetFactor = Math.min(1, lineOffset / 0.054);
                    
                    let captureThreshold = 1.63 - (offsetFactor * 0.7); 
                    
                    if (speedXY <= captureThreshold) {
                        // Vi ramlar i hålet! Tillåt gravitation att verka
                        state.phase = "flight"; 
                        state.inCup = true;
                        // Tryck bollen nedåt direkt för att undvika konstig lip-hanging
                        if (state.vel[2] >= 0) state.vel[2] = -0.5;
                    } else if (speedXY > captureThreshold && speedXY <= 2.2 && offsetFactor > 0.3) {
                        // LIP OUT!
                        console.log("😥 LIP OUT! Fart: " + speedXY.toFixed(2) + " m/s, Offset: " + offsetFactor.toFixed(2));
                        // En boll som kantar hålet böjer av åt det håll den gick förbi (bort från mitten), 20-45 grader beroende på hur nära kanten
                        // den går, och behåller det mesta av farten. Den läggs över hålet direkt (till andra sidan kanten) så att den inte fångas på nytt.
                        const lipUx = state.vel[0] / speedXY, lipUy = state.vel[1] / speedXY;
                        const lipNx = -lipUy, lipNy = lipUx;   // vänster om färdriktningen
                        const lipSide = (dX * lipNx + dY * lipNy) >= 0 ? 1 : -1;
                        const lipAng = (10 + 35 * offsetFactor) * Math.PI / 180;
                        const lipDx = Math.cos(lipAng) * lipUx + lipSide * Math.sin(lipAng) * lipNx;
                        const lipDy = Math.cos(lipAng) * lipUy + lipSide * Math.sin(lipAng) * lipNy;
                        state.vel[0] = lipDx * speedXY * 0.75;
                        state.vel[1] = lipDy * speedXY * 0.75;
                        const lipAlong = dX * lipDx + dY * lipDy;   // negativt när bollen pekar in över hålet
                        const lipHop = (lipAlong < 0 ? -2 * lipAlong : 0) + 0.02;
                        state.pos[0] += lipDx * lipHop;
                        state.pos[1] += lipDy * lipHop;
                        // BUG-06 FIX: A ball in skid phase gliding into the cup should
                        // not receive an upward vel[2] = +0.5 bounce — it is already
                        // ground-hugging. Only apply the upward kick for flight/bounce phases.
                        if (state.phase !== 'skid') {
                            state.vel[2] = 0.5;
                            state.phase = "bounce";
                        } else {
                            // Skid lip-out: tangential deflection only, stay on ground
                            state.phase = "roll";
                        }
                    }
                } 
                // Om vi redan ÄR nere i hålet (under markytan Z). En fångad boll tas om hand även när ticken har fört den förbi väggen eller botten.
                else if (isBelowGround && state.inCup) {
                    let dX = state.pos[0] - envCtx.cupPositionLocal[0];
                    let dY = state.pos[1] - envCtx.cupPositionLocal[1];
                    let distToCenter = Math.sqrt(dX*dX + dY*dY);

                    // Studs mot hålets plastiga innervägg (radie 54mm = 0.054)
                    if (distToCenter > 0.032) { // Bollen (radie 21mm) träffar väggen när centrum är ca 32mm från center
                        // Rebound mot väggen (elastisk collision)
                        let nX = dX / distToCenter;
                        let nY = dY / distToCenter;
                        
                        let vDotN = state.vel[0]*nX + state.vel[1]*nY;
                        if (vDotN > 0) {
                            state.vel[0] -= 1.6 * vDotN * nX; // Studs (restitution 0.6)
                            state.vel[1] -= 1.6 * vDotN * nY;
                            // Sänk fart och drag in den lätt mot mitten
                            state.vel[0] *= 0.8;
                            state.vel[1] *= 0.8;
                        }
                        // Dra tillbaka innanför väggen
                        state.pos[0] = envCtx.cupPositionLocal[0] + nX * 0.031;
                        state.pos[1] = envCtx.cupPositionLocal[1] + nY * 0.031;
                    }
                    
                    // Slutligen, om bollen ligger på botten
                    if (state.pos[2] <= cupBottomZ + 0.021) { // 21mm bollradie
                        state.pos[2] = cupBottomZ + 0.021;
                        metrics.holed = true;
                        state.phase = "holed";
                        state.vel = [0,0,0];
                        state.spin = [0,0,0];
                        console.log("⛳ HÅLAD (Till botten)!");
                    } else {
                        state.phase = "flight"; // Fortsätt falla fritt mellan väggarna
                    }
                }
            }

            path.push({ 
                x: state.pos[0], y: state.pos[1], z: state.pos[2], 
                vx: state.vel[0], vy: state.vel[1], vz: state.vel[2],
                time: t, phase: state.phase 
            });
        }

        
        // Water and out of bounds are where the ball ends up, not where it last touched down: a ball that skimmed the water and came out
        // on the far bank is dry, a ball that bounced beyond the boundary and back in is in play, one that rolled out of bounds is out.
        if (!metrics.holed && envCtx && envCtx.getTerrainAt) {
            const rest = envCtx.getTerrainAt(state.pos[0], state.pos[1], state.pos[2]);
            const restType = rest && rest.type ? rest.type : null;
            metrics.restTerrainType = restType;
            if (restType === 'OB' || restType === 'WATER') metrics.finalTerrainType = restType;
            else if (restType && ((metrics.finalTerrainType === 'WATER' && !metrics.inWater) || metrics.finalTerrainType === 'OB')) metrics.finalTerrainType = restType;
        }
        if (metrics.inWater) metrics.finalTerrainType = 'WATER';

        metrics.totalMeters = Math.sqrt((state.pos[0]-startPosXZY[0])*(state.pos[0]-startPosXZY[0]) + (state.pos[1]-startPosXZY[1])*(state.pos[1]-startPosXZY[1]));
        metrics.totalTime = t;

        return { path: path, metrics: metrics };
    }

    // The version of the ball flight: every carry, total and standard carry the game works out comes from it, and each range shot keeps it
    // (the shot bank, shot-bank-core.js), so statistics never mix distances of an older flight with a newer one. Change it with any change
    // that moves a shot: tests/test_physics_version.js flies fixed shots and fails until the version and its fingerprint are updated.
    const VERSION = 'flight-2024.1';

    return {
        VERSION: VERSION,
        simulateFlight: simulateFlight,
        greenMu: greenMu,
        restSlopeLimitPct: restSlopeLimitPct,
        lieMultipliers: lieMultipliers,
        lieRange: lieRange,
        lieEffectText: lieEffectText
    };
})();
