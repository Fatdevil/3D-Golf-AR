// ================================================================
//  LM BRIDGE — WebSocket connection to Launch Monitor hardware
//  Connects to ws://localhost:8081 (SkyTrak/GSPro bridge, gspro-bridge/), and only when the player has chosen the launch monitor:
//  the choice kept on this device (localStorage golfos_input_mode = 'LM') or one made on the page. Without it no connection is ever
//  tried: a failed one is an error in the console that no code can hide, and a browser may ask for leave to reach the local network.
//
//  Used by arcade.html, range.html, hub.html and arcade_hub.html (window.LMBridge):
//  - use(on)      connect (at once, also when waiting for the next try) or disconnect; does not keep the choice
//  - choose(on)   the same, and kept as the player's input (arcade.html keeps it itself: SwingEngine.setInputMode, which calls use)
//  - wanted()     the launch monitor is chosen
//  Compatibility contract:
//  - Calls window.triggerRealShot(data) on shot received (a page without it only shows the status)
//  - Updates DOM: #lm-status-dot (color), #lm-status-text (text, in the page's language where i18n.js is loaded, else Swedish). On #lm-status: data-lm="chosen" = shown only when the launch
//    monitor is chosen (the hubs), data-lm="toggle" = a button that connects and disconnects (range.html)
//  - window.lmConnected, and SwingEngine.setBridgeConnected
//  - Retries after 5s, then slower (60s at most), for as long as the launch monitor is chosen
//  - window._disableLMBridge = true: never connects (tests)
// ================================================================
(function() {
    var BRIDGE = 'ws://localhost:8081', KEY = 'golfos_input_mode';
    var FIRST_RETRY = 5000, MAX_RETRY = 60000;
    var retryDelay = FIRST_RETRY;
    var retryTimer = null;
    var ws = null;          // the connection that is open or being opened
    var wanted = false;

    function stored() { try { return window.localStorage.getItem(KEY) === 'LM'; } catch (e) { return false; } }   // private mode or blocked storage
    function byId(id) { return document.getElementById(id); }

    // our own words (key in i18n.js, and the Swedish one for a page without it); what the bridge itself says has no key and stays as it came
    var WORDS = { pl_lm_off: 'LM frånkopplad', pl_lm_wait: 'LM ansluter …', pl_lm_ready: 'LM-brygga redo', pl_lm_down: 'LM-brygga nere' };
    function say(key, color) { status(window.t ? window.t(key) : WORDS[key], color, key); }

    function status(text, color, key) {
        var dot = byId('lm-status-dot'), txt = byId('lm-status-text'), box = byId('lm-status');
        if (txt) {
            if (key) txt.setAttribute('data-i18n', key); else txt.removeAttribute('data-i18n');   // a change of language must not put old words back
            txt.textContent = text;
        }
        if (dot) dot.style.background = color;
        var kind = box && box.getAttribute ? box.getAttribute('data-lm') : null;
        if (kind === 'chosen') box.style.display = wanted ? 'flex' : 'none';
        else if (kind === 'toggle') {
            box.setAttribute('aria-pressed', wanted ? 'true' : 'false');
            box.title = wanted ? 'Koppla från launch monitorn' : 'Anslut till launch monitor-bryggan på den här datorn';
        }
    }
    // not chosen: a button says what it does, a status says what is
    function statusOff() {
        var box = byId('lm-status');
        var toggle = box && box.getAttribute && box.getAttribute('data-lm') === 'toggle';
        if (toggle) status('Anslut launch monitor', '#94a3b8'); else say('pl_lm_off', '#ef4444');
    }

    function setConnected(on) {
        window.lmConnected = on;
        if (window.SwingEngine && window.SwingEngine.setBridgeConnected) window.SwingEngine.setBridgeConnected(on);
    }

    function connect() {
        if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
        if (!wanted || ws || window._disableLMBridge) return;
        var sock;
        try {
            sock = new WebSocket(BRIDGE);
        } catch(e) {
            scheduleRetry();
            return;
        }
        ws = sock;
        sock.onopen = function() {
            retryDelay = FIRST_RETRY;
            say('pl_lm_ready', "#eab308");
            setConnected(true);
        };
        sock.onmessage = onMessage;
        sock.onerror = function() {
            // Handled cleanly
        };
        sock.onclose = function() {
            ws = null;
            say('pl_lm_down', "#ef4444");
            setConnected(false);
            scheduleRetry();
        };
    }

    function scheduleRetry() {
        if (!wanted || window._disableLMBridge) return;
        if (retryTimer) clearTimeout(retryTimer);
        retryTimer = setTimeout(connect, retryDelay);
        retryDelay = Math.min(MAX_RETRY, Math.round(retryDelay * 1.5));
    }

    function disconnect() {
        if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
        var old = ws;
        ws = null;
        if (old) {
            // nothing more from this one: no late shot, and its close must not start a new try
            old.onopen = old.onmessage = old.onclose = null;
            try { old.close(); } catch (e) { /* already closed */ }
        }
        statusOff();
        setConnected(false);
    }

    function onMessage(event) {
        try {
            var msg = JSON.parse(event.data);
            var dot = byId('lm-status-dot');
            if (msg.type === 'status') {
                status(msg.data.message, msg.data.color);
            } else if (msg.type === 'shot') {
                if(dot) {
                    dot.style.background = "#38bdf8";
                    setTimeout(function() { if (ws) dot.style.background = "#4ade80"; }, 500);
                }
                msg.data.isLiveData = true;
                // only while the launch monitor is the chosen input (see SwingEngine.acceptsBridgeShots)
                if (window.SwingEngine && window.SwingEngine.acceptsBridgeShots && !window.SwingEngine.acceptsBridgeShots()) {
                    // say so, or the player thinks the shot got lost
                    if (typeof window.showBuildToast === 'function') {
                        var sv = window.getGolfLanguage && window.getGolfLanguage() === 'sv';
                        window.showBuildToast(sv ? '📡 Slag från launch monitorn ignorerat: välj LM som inmatning för att spela det' : '📡 Launch monitor shot ignored: pick LM as the input to play it', '#f59e0b');
                    }
                    return;
                }
                if (typeof window.triggerRealShot === 'function') {
                    window.triggerRealShot(msg.data);
                }
            }
        } catch(e) {}
    }

    function use(on) {
        wanted = !!on;
        if (!wanted) { disconnect(); return; }
        retryDelay = FIRST_RETRY;
        if (!ws) { say('pl_lm_wait', '#eab308'); connect(); }
    }
    function choose(on) {
        try { window.localStorage.setItem(KEY, on ? 'LM' : 'SWING'); } catch (e) { /* not kept */ }
        use(on);
    }

    window.LMBridge = { use: use, choose: choose, wanted: function() { return wanted; } };

    // Boot:
    window.lmConnected = false;
    var box = byId('lm-status');
    if (box && box.getAttribute && box.getAttribute('data-lm') === 'toggle') box.addEventListener('click', function() { choose(!wanted); });
    if (stored()) use(true); else statusOff();
})();
