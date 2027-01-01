// Builder keyboard: tool keys 1-6, and the command palette (Ctrl+K / Cmd+K, or ?) that finds any tool, step, view or action by name.
// Every command runs what its button runs, so nothing here has its own logic for a tool. Works in the builder (BUILD) only.
(function (root) {
    'use strict';

    function sv() { return !(root.getGolfLanguage && root.getGolfLanguage() === 'en'); }
    function inBuild() { return typeof root.getAppMode === 'function' ? root.getAppMode() === 'BUILD' : true; }
    function isTyping(t) { return !!(t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)); }
    function visible(el) { return !!(el && el.offsetParent !== null && getComputedStyle(el).display !== 'none'); }
    function click(id) { const el = document.getElementById(id); if (el) el.click(); return !!el; }
    function call(name) { const args = Array.prototype.slice.call(arguments, 1); return function () { if (typeof root[name] === 'function') root[name].apply(root, args); }; }
    // the light of the course: an undo step, as from its panel (builder-history.js)
    function light(hour) { return function () { const go = call('updateSunPreview', hour); if (root.BuilderHistory) root.BuilderHistory.edit('env', go); else go(); }; }
    const isMac = /Mac|iPhone|iPad/.test(navigator.platform || '');

    // ---- the tool keys: the rail's buttons, so the dock, flyout and Studios follow exactly as on a click ----
    const RAIL_KEYS = [
        { key: '1', ids: ['tool-smartbuilder', 'tool-hole'] },
        { key: '2', ids: ['tool-sculpt-group'] },
        { key: '3', ids: ['tool-paint'] },
        { key: '4', ids: ['tool-water'] },
        { key: '5', ids: ['tool-objects-group'] },
        { key: '6', ids: ['tool-env-group'] }
    ];
    function railButton(entry) {
        for (let i = 0; i < entry.ids.length; i++) { const b = document.getElementById(entry.ids[i]); if (visible(b)) return b; }
        return null;
    }

    // ---- the commands ----
    // label: [sv, en]; kw: extra words to match (both languages); keys: the shortcut shown; run: what it does; when: shown only if true
    function commands() {
        const S = sv();
        const L = function (a, b) { return S ? a : b; };
        const range = (new URLSearchParams(root.location.search)).get('mode') === 'range' || !!root._isRangeMode;
        return [
            { group: L('Verktyg', 'Tools'), label: range ? 'Range Tee' : L('Hålbyggare', 'Hole builder'), kw: 'hål hole bygg build smart tee green fairway bunker', keys: '1', run: function () { const b = railButton(RAIL_KEYS[0]); if (b) b.click(); } },
            { group: L('Verktyg', 'Tools'), label: L('Forma terräng', 'Sculpt terrain'), kw: 'forma höj sänk sculpt raise lower terrain mark', keys: '2', run: function () { click('tool-sculpt-group'); } },
            { group: L('Verktyg', 'Tools'), label: L('Jämna ut', 'Smooth'), kw: 'jämna smooth slät', run: call('setTool', 'SMOOTH') },
            { group: L('Verktyg', 'Tools'), label: L('Platta till', 'Flatten'), kw: 'platta flatten plan nivå level', run: call('setTool', 'FLATTEN') },
            { group: L('Verktyg', 'Tools'), label: L('Berg', 'Mountain'), kw: 'berg mountain kulle hill bergsrygg', run: call('setTool', 'MTN') },
            { group: L('Verktyg', 'Tools'), label: L('Bakgrund (berg, hav, båtar)', 'Backdrop (mountains, sea, boats)'), kw: 'bakgrund backdrop berg hav båt mountain sea boat horisont horizon kuliss', run: call('openBackdropMap') },
            { group: L('Verktyg', 'Tools'), label: L('Ramp', 'Ramp'), kw: 'ramp slänt slope backe lutning', run: call('setTool', 'RAMP') },
            { group: L('Verktyg', 'Tools'), label: L('Terrass', 'Terrace'), kw: 'terrass terrace ås avsats kant trappsteg tier step', run: call('setTool', 'RIDGE') },
            { group: L('Verktyg', 'Tools'), label: L('Kupering', 'Bumps'), kw: 'kupering ojämnheter bumps noise gropar knölar', run: call('setTool', 'NOISE') },
            { group: L('Verktyg', 'Tools'), label: L('Mät avstånd', 'Measure'), kw: 'mät measure avstånd distance meter längd', run: call('setTool', 'MEASURE') },
            { group: L('Verktyg', 'Tools'), label: L('Måla yta', 'Paint surface'), kw: 'måla paint färg color yta surface sand ruff rough', keys: '3', run: function () { click('tool-paint'); } },
            { group: L('Verktyg', 'Tools'), label: L('Vatten', 'Water'), kw: 'vatten water sjö lake hav sea dam', keys: '4', run: function () { click('tool-water'); } },
            { group: L('Verktyg', 'Tools'), label: L('Objekt & dekoration', 'Objects & decoration'), kw: 'objekt objects träd trees buskar stenar rocks staket fence', keys: '5', run: function () { click('tool-objects-group'); } },
            { group: L('Verktyg', 'Tools'), label: L('Byggnader', 'Buildings'), kw: 'hus house byggnad building klubbhus clubhouse bod shed villa butik shop hotell hotel byggblock block', run: call('setTool', 'HOUSE') },
            { group: L('Verktyg', 'Tools'), label: L('Saker på banan', 'Things on the course'), kw: 'bänk bench skylt sign kratta rake papperskorg bin bolltvätt washer brygga jetty båt boat regnskydd shelter fyr lighthouse kvarn windmill möbler', run: call('openBuildingModels') },
            { group: L('Hålets steg', 'Hole steps'), label: L('Möblera hålet', 'Furnish the hole'), kw: 'möblera furnish skylt sign bänk bench kratta rake papperskorg bin bolltvätt washer', when: !range, run: function () { root.HoleFurniture.furnishHere(); } },
            { group: L('Verktyg', 'Tools'), label: L('Miljö & atmosfär', 'Environment'), kw: 'miljö environment ljus light väder weather himmel sky horisont', keys: '6', run: function () { click('tool-env-group'); } },
            { group: L('Verktyg', 'Tools'), label: L('Markera', 'Select'), kw: 'markera select inspect titta', keys: 'Esc', run: call('setTool', 'INSPECT') },
            { group: L('Verktyg', 'Tools'), label: L('Suddverktyg', 'Eraser'), kw: 'sudd radera eraser delete ta bort', run: function () { click('topbar-btn-eraser'); } },
            { group: L('Hålets steg', 'Hole steps'), label: 'Tee', kw: 'tee utslag teebox', when: !range, run: call('selectHoleComponent', 'TEE') },
            { group: L('Hålets steg', 'Hole steps'), label: 'Green', kw: 'green flagga flag', when: !range, run: call('selectHoleComponent', 'GREEN') },
            { group: L('Hålets steg', 'Hole steps'), label: L('Testa hålet', 'Test the hole'), kw: 'testa spela hål prova test play hole try', when: !range, run: call('testThisHole') },
            { group: L('Hålets steg', 'Hole steps'), label: L('Testputt', 'Test putt'), kw: 'testputt putt putta test boll ball break', when: !range, run: call('openTestPutt') },
            { group: L('Hålets steg', 'Hole steps'), label: 'Fairway', kw: 'fairway', when: !range, run: call('selectHoleComponent', 'FAIRWAY') },
            { group: L('Hålets steg', 'Hole steps'), label: 'Bunker', kw: 'bunker sand', when: !range, run: call('selectHoleComponent', 'BUNKER') },
            { group: L('Visa', 'View'), label: L('Rutnät', 'Grid'), kw: 'rutnät grid mått', keys: 'G', run: call('cycleTerrainGrid') },
            { group: L('Visa', 'View'), label: L('Höjdkurvor', 'Contours'), kw: 'höjdkurvor contours höjd height kurvor', keys: 'H', run: call('cycleContours') },
            { group: L('Visa', 'View'), label: L('Banans lutning', 'Course slope'), kw: 'lutning slope bana course brant steep', keys: 'K', run: call('toggleCourseSlopeMap') },
            { group: L('Visa', 'View'), label: L('Greenlutning', 'Green slope'), kw: 'greenlutning green slope break', keys: 'L', run: call('toggleGlobalSlopeGrid') },
            { group: L('Visa', 'View'), label: L('Fäll in / ut panelen', 'Fold the panel'), kw: 'panel docka dock fäll fold dölj hide', run: call('toggleBuilderDock') },
            { group: L('Visa', 'View'), label: L('Banans karta', 'Course map'), kw: 'karta map blueprint plan', run: call('openHoleBlueprint') },
            { group: L('Visa', 'View'), label: L('Grafik (den här enheten)', 'Graphics (this device)'), kw: 'grafik graphics kvalitet quality gräs grass blommor flowers spegel mirror reflection partiklar particles prestanda performance fps', run: call('openGraphicsPanel') },
            { group: L('Bana', 'Course'), label: L('Nästa hål', 'Next hole'), kw: 'nästa next hål hole', run: function () { if (typeof root.changeHole === 'function') root.changeHole(1); if (typeof root.updateSBHoleDisplay === 'function') root.updateSBHoleDisplay(); } },
            { group: L('Bana', 'Course'), label: L('Föregående hål', 'Previous hole'), kw: 'föregående previous förra hål hole', run: function () { if (typeof root.changeHole === 'function') root.changeHole(-1); if (typeof root.updateSBHoleDisplay === 'function') root.updateSBHoleDisplay(); } },
            { group: L('Bana', 'Course'), label: L('Ångra', 'Undo'), kw: 'ångra undo tillbaka', keys: isMac ? '⌘Z' : 'Ctrl+Z', run: call('undoLastAction') },
            { group: L('Bana', 'Course'), label: L('Gör om', 'Redo'), kw: 'gör om redo', keys: isMac ? '⇧⌘Z' : 'Ctrl+Y', run: call('performRedo') },
            { group: L('Bana', 'Course'), label: range ? L('Testspela', 'Test play') : L('Spara & spela', 'Save & play'), kw: 'spela play testa test spara save', run: function () { click('btn-mode-play'); } },
            { group: L('Bana', 'Course'), label: L('Kontrollera banan', 'Check the course'), kw: 'kontrollera kolla check spelbar playable fel problem varning warning', when: !range, run: function () { root.CourseCheck.open(); } },
            { group: L('Bana', 'Course'), label: L('Publicera', 'Publish'), kw: 'publicera publish dela share', when: visible(document.getElementById('btn-publish')), run: function () { click('btn-publish'); } },
            { group: L('Ljus', 'Light'), label: L('Ljus: gryning', 'Light: dawn'), kw: 'gryning dawn morgon morning sol sun', run: light(5) },
            { group: L('Ljus', 'Light'), label: L('Ljus: dag', 'Light: day'), kw: 'dag day middag noon sol sun', run: light(12) },
            { group: L('Ljus', 'Light'), label: L('Ljus: gyllene timmen', 'Light: golden hour'), kw: 'gyllene golden kväll evening sol sun', run: light(17) },
            { group: L('Ljus', 'Light'), label: L('Ljus: natt', 'Light: night'), kw: 'natt night mörk dark', run: light(21) }
        ].filter(function (c) { return c.when !== false; });
    }

    // Search: every word must start a word in the label or the keywords (accents ignored), label matches rank first
    function fold(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); }
    function score(c, q) {
        if (!q) return 1;
        const label = fold(c.label), hay = label + ' ' + fold(c.kw) + ' ' + fold(c.group);
        const words = q.split(/\s+/).filter(Boolean);
        let s = 0;
        for (let i = 0; i < words.length; i++) {
            const w = words[i];
            if (label.indexOf(w) === 0) s += 4;
            else if (new RegExp('(^|[\\s/&(-])' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(label)) s += 3;
            else if (new RegExp('(^|[\\s/&(-])' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(hay)) s += 1;
            else return 0;
        }
        return s;
    }

    // ---- the palette ----
    let box = null, input = null, list = null, results = [], sel = 0, lastFocus = null;
    function build() {
        if (box) return;
        box = document.createElement('div');
        box.id = 'cmd-palette';
        box.setAttribute('role', 'dialog');
        box.setAttribute('aria-modal', 'true');
        box.innerHTML =
            '<div class="cmdp-backdrop" data-close="1"></div>' +
            '<div class="cmdp-panel">' +
                '<div class="cmdp-search">' +
                    '<svg class="ui-icon ui-icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>' +
                    '<input id="cmdp-input" type="text" autocomplete="off" spellcheck="false" role="combobox" aria-expanded="true" aria-controls="cmdp-list" aria-autocomplete="list">' +
                    '<kbd class="cmdp-esc">Esc</kbd>' +
                '</div>' +
                '<div id="cmdp-list" class="cmdp-list" role="listbox"></div>' +
                '<div class="cmdp-foot"></div>' +
            '</div>';
        document.body.appendChild(box);
        input = box.querySelector('#cmdp-input');
        list = box.querySelector('#cmdp-list');
        box.addEventListener('mousedown', function (e) { if (e.target && e.target.getAttribute('data-close')) { e.preventDefault(); close(); } });
        input.addEventListener('input', function () { sel = 0; render(); });
        input.addEventListener('keydown', function (e) {
            if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
            else if (e.key === 'Enter') { e.preventDefault(); runSel(); }
            else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
            else if (e.key === 'Tab') { e.preventDefault(); move(e.shiftKey ? -1 : 1); }   // focus stays in the palette
        });
        list.addEventListener('mousemove', function (e) {
            const o = e.target.closest && e.target.closest('.cmdp-item');
            if (o && +o.dataset.i !== sel) { sel = +o.dataset.i; paintSel(); }
        });
        list.addEventListener('click', function (e) {
            const o = e.target.closest && e.target.closest('.cmdp-item');
            if (o) { sel = +o.dataset.i; runSel(); }
        });
    }
    function esc(s) { return String(s).replace(/[&<>"]/g, function (ch) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]; }); }
    function render() {
        const q = fold(input.value.trim());
        const all = commands();
        results = all.map(function (c, i) { return { c: c, s: score(c, q), i: i }; })
            .filter(function (r) { return r.s > 0; })
            .sort(function (a, b) { return q ? (b.s - a.s) || (a.i - b.i) : a.i - b.i; })
            .map(function (r) { return r.c; });
        if (sel >= results.length) sel = Math.max(0, results.length - 1);
        let html = '', group = null;
        results.forEach(function (c, i) {
            if (!q && c.group !== group) { group = c.group; html += '<div class="cmdp-group" role="presentation">' + esc(group) + '</div>'; }
            html += '<div class="cmdp-item" role="option" id="cmdp-opt-' + i + '" data-i="' + i + '" aria-selected="' + (i === sel) + '">' +
                '<span class="cmdp-label">' + esc(c.label) + '</span>' +
                (q ? '<span class="cmdp-in">' + esc(c.group) + '</span>' : '') +
                (c.keys ? '<kbd>' + esc(c.keys) + '</kbd>' : '') + '</div>';
        });
        if (!results.length) html = '<div class="cmdp-empty">' + (sv() ? 'Inget kommando heter så. Prova "bunker", "vatten" eller "natt".' : 'No command by that name. Try "bunker", "water" or "night".') + '</div>';
        list.innerHTML = html;
        paintSel();
    }
    function paintSel() {
        list.querySelectorAll('.cmdp-item').forEach(function (el) {
            const on = +el.dataset.i === sel;
            el.classList.toggle('is-sel', on);
            el.setAttribute('aria-selected', on ? 'true' : 'false');
            if (on) el.scrollIntoView({ block: 'nearest' });
        });
        input.setAttribute('aria-activedescendant', results.length ? 'cmdp-opt-' + sel : '');
    }
    function move(d) { if (!results.length) return; sel = (sel + d + results.length) % results.length; paintSel(); }
    function runSel() {
        const c = results[sel];
        if (!c) return;
        close();
        try { c.run(); } catch (err) { console.error('[commands]', err); }
    }
    function open(q) {
        if (!inBuild()) return false;
        markTipsSeen();   // the palette lists every key: the first-time card has done its job
        const tips = document.getElementById('builder-tips-card');
        if (tips) tips.remove();
        build();
        lastFocus = document.activeElement;
        input.placeholder = sv() ? 'Sök verktyg, steg och kommandon…' : 'Search tools, steps and commands…';
        input.setAttribute('aria-label', input.placeholder);
        box.querySelector('.cmdp-foot').innerHTML = sv()
            ? '<span><kbd>↑</kbd><kbd>↓</kbd> välj</span><span><kbd>Enter</kbd> kör</span><span><kbd>Esc</kbd> stäng</span>'
            : '<span><kbd>↑</kbd><kbd>↓</kbd> choose</span><span><kbd>Enter</kbd> run</span><span><kbd>Esc</kbd> close</span>';
        input.value = q || '';
        sel = 0;
        box.classList.add('is-open');
        render();
        input.focus();
        return true;
    }
    function close() {
        if (!box || !box.classList.contains('is-open')) return;
        // let go of the search field before it is hidden: the browser moves the focus off a hidden field only at its next frame,
        // and a key pressed before that (on a slow machine) still went to the hidden field and counted as typing
        if (document.activeElement === input) input.blur();
        box.classList.remove('is-open');
        if (lastFocus && typeof lastFocus.focus === 'function' && document.contains(lastFocus)) { try { lastFocus.focus(); } catch (e) { /* gone */ } }
        lastFocus = null;
    }
    function isOpen() { return !!(box && box.classList.contains('is-open')); }

    // ---- keys ----
    root.addEventListener('keydown', function (e) {
        if (!inBuild()) return;
        // Ctrl+K / Cmd+K opens the palette from anywhere in the builder (also from a field), and closes it again
        if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'k' || e.key === 'K')) {
            e.preventDefault();
            e.stopPropagation();
            if (isOpen()) close(); else open();
            return;
        }
        // (a field inside the closed palette is not typing: it may still hold the focus for a frame after closing)
        const inClosedPalette = !!(box && e.target && box.contains(e.target));
        if (isOpen() || (isTyping(e.target) && !inClosedPalette) || e.ctrlKey || e.metaKey || e.altKey) return;
        if (e.key === '?') { e.preventDefault(); e.stopPropagation(); open(); return; }
        for (let i = 0; i < RAIL_KEYS.length; i++) {
            if (e.key === RAIL_KEYS[i].key) {
                const b = railButton(RAIL_KEYS[i]);
                if (b) { e.preventDefault(); b.click(); }
                return;
            }
        }
    }, true);

    // the rail's tooltips name their key
    function markRail() {
        RAIL_KEYS.forEach(function (r) {
            r.ids.forEach(function (id) {
                const b = document.getElementById(id);
                if (b && b.title && b.title.indexOf('[' + r.key + ']') < 0) b.title = b.title + ' [' + r.key + ']';
            });
        });
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', markRail); else markRail();
    root.addEventListener('golf_lang_changed', markRail);   // a language switch writes the tooltips again, without their key

    // ---- the first time in the builder: a short card at the top of the dock with the keys that matter ----
    // Only where there is a keyboard and a mouse (a touch screen has no use for keys), and only until it is closed once
    // (or the palette is opened, which shows every key anyway). It sits in the dock, never over the course.
    const TIPS_KEY = 'golf_builder_tips_seen';
    function tipsSeen() { try { return localStorage.getItem(TIPS_KEY) === '1'; } catch (e) { return true; } }
    function markTipsSeen() { try { localStorage.setItem(TIPS_KEY, '1'); } catch (e) { /* not remembered */ } }
    function hasKeyboard() { return !(root.matchMedia && root.matchMedia('(hover: none)').matches); }
    function closeTips() {
        markTipsSeen();
        const card = document.getElementById('builder-tips-card');
        if (card) card.remove();
    }
    function tipsHtml() {
        const S = sv();
        const row = function (keys, text) { return '<li><span class="bt-keys">' + keys.map(function (k) { return '<kbd>' + esc(k) + '</kbd>'; }).join('') + '</span><span>' + esc(text) + '</span></li>'; };
        const mod = isMac ? '⌘' : 'Ctrl';
        return '<div class="bt-head"><strong>' + (S ? 'Snabbare med tangentbordet' : 'Faster with the keyboard') + '</strong>' +
            '<button type="button" class="ui-btn-icon bt-close" data-act="close" aria-label="' + (S ? 'Stäng tipsen' : 'Close the tips') + '" title="' + (S ? 'Stäng' : 'Close') + '">' +
            '<svg class="ui-icon ui-icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg></button></div>' +
            '<ul>' +
                row(['1', '–', '6'], S ? 'byt verktyg' : 'switch tool') +
                row([mod, 'K'], S ? 'sök verktyg och kommandon' : 'search tools and commands') +
                row(['Å', '¨'], S ? 'penselns storlek (med Shift: styrka)' : 'brush size (with Shift: strength)') +
                row(['H', 'K'], S ? 'höjdkurvor · banans lutning' : 'contours · course slope') +
                row([mod, 'Z'], S ? 'ångra' : 'undo') +
            '</ul>' +
            '<button type="button" class="ui-btn-secondary bt-all" data-act="palette">' + (S ? 'Visa alla kommandon' : 'Show all commands') + '</button>';
    }
    function showTips() {
        if (tipsSeen() || !hasKeyboard() || !inBuild() || root._courseLoading !== false || document.getElementById('builder-tips-card')) return false;
        const dock = document.getElementById('builder-dock-scroll');
        if (!dock) return false;
        const card = document.createElement('section');
        card.id = 'builder-tips-card';
        card.setAttribute('role', 'note');
        card.setAttribute('aria-label', sv() ? 'Kortkommandon' : 'Keyboard shortcuts');
        card.innerHTML = tipsHtml();
        card.addEventListener('click', function (e) {
            const b = e.target.closest && e.target.closest('[data-act]');
            if (!b) return;
            if (b.dataset.act === 'palette') { closeTips(); open(); }
            else closeTips();
        });
        dock.insertBefore(card, dock.firstChild);
        return true;
    }
    // Shown when the builder is ready: the page loaded and in BUILD. There is no time limit (a slow load, or a range opened in TEST
    // and only later switched to the builder, still gets it): setMode('BUILD') asks at once, and a light check each second covers the
    // end of loading; both stop for good once the card has been shown or closed.
    const tipsTimer = setInterval(function () {
        if (tipsSeen() || document.getElementById('builder-tips-card')) { clearInterval(tipsTimer); return; }
        showTips();
    }, 1000);
    root.addEventListener('builder_mode_changed', function (e) {
        if (e && e.detail && e.detail.mode === 'BUILD') setTimeout(showTips, 0);
    });
    root.addEventListener('golf_lang_changed', function () {
        const card = document.getElementById('builder-tips-card');
        if (card) card.innerHTML = tipsHtml();
    });

    root.BuilderCommands = { open: open, close: close, isOpen: isOpen, showTips: showTips, closeTips: closeTips, list: function () { return commands().map(function (c) { return { label: c.label, group: c.group, keys: c.keys || null }; }); } };
})(typeof window !== 'undefined' ? window : globalThis);
