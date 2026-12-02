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
            { group: L('Verktyg', 'Tools'), label: L('Berg', 'Mountain'), kw: 'berg mountain kulle hill', run: call('setTool', 'MTN') },
            { group: L('Verktyg', 'Tools'), label: L('Måla yta', 'Paint surface'), kw: 'måla paint färg color yta surface sand ruff rough', keys: '3', run: function () { click('tool-paint'); } },
            { group: L('Verktyg', 'Tools'), label: L('Vatten', 'Water'), kw: 'vatten water sjö lake hav sea dam', keys: '4', run: function () { click('tool-water'); } },
            { group: L('Verktyg', 'Tools'), label: L('Objekt & dekoration', 'Objects & decoration'), kw: 'objekt objects träd trees buskar stenar rocks staket fence', keys: '5', run: function () { click('tool-objects-group'); } },
            { group: L('Verktyg', 'Tools'), label: L('Miljö & atmosfär', 'Environment'), kw: 'miljö environment ljus light väder weather himmel sky horisont', keys: '6', run: function () { click('tool-env-group'); } },
            { group: L('Verktyg', 'Tools'), label: L('Markera', 'Select'), kw: 'markera select inspect titta', keys: 'Esc', run: call('setTool', 'INSPECT') },
            { group: L('Verktyg', 'Tools'), label: L('Suddverktyg', 'Eraser'), kw: 'sudd radera eraser delete ta bort', run: function () { click('topbar-btn-eraser'); } },
            { group: L('Hålets steg', 'Hole steps'), label: 'Tee', kw: 'tee utslag teebox', when: !range, run: call('selectHoleComponent', 'TEE') },
            { group: L('Hålets steg', 'Hole steps'), label: 'Green', kw: 'green flagga flag', when: !range, run: call('selectHoleComponent', 'GREEN') },
            { group: L('Hålets steg', 'Hole steps'), label: 'Fairway', kw: 'fairway', when: !range, run: call('selectHoleComponent', 'FAIRWAY') },
            { group: L('Hålets steg', 'Hole steps'), label: 'Bunker', kw: 'bunker sand', when: !range, run: call('selectHoleComponent', 'BUNKER') },
            { group: L('Visa', 'View'), label: L('Rutnät', 'Grid'), kw: 'rutnät grid mått', keys: 'G', run: call('cycleTerrainGrid') },
            { group: L('Visa', 'View'), label: L('Höjdkurvor', 'Contours'), kw: 'höjdkurvor contours höjd height kurvor', keys: 'H', run: call('cycleContours') },
            { group: L('Visa', 'View'), label: L('Banans lutning', 'Course slope'), kw: 'lutning slope bana course brant steep', keys: 'K', run: call('toggleCourseSlopeMap') },
            { group: L('Visa', 'View'), label: L('Greenlutning', 'Green slope'), kw: 'greenlutning green slope break', keys: 'L', run: call('toggleGlobalSlopeGrid') },
            { group: L('Visa', 'View'), label: L('Fäll in / ut panelen', 'Fold the panel'), kw: 'panel docka dock fäll fold dölj hide', run: call('toggleBuilderDock') },
            { group: L('Visa', 'View'), label: L('Banans karta', 'Course map'), kw: 'karta map blueprint plan', run: call('openHoleBlueprint') },
            { group: L('Bana', 'Course'), label: L('Nästa hål', 'Next hole'), kw: 'nästa next hål hole', run: function () { if (typeof root.changeHole === 'function') root.changeHole(1); if (typeof root.updateSBHoleDisplay === 'function') root.updateSBHoleDisplay(); } },
            { group: L('Bana', 'Course'), label: L('Föregående hål', 'Previous hole'), kw: 'föregående previous förra hål hole', run: function () { if (typeof root.changeHole === 'function') root.changeHole(-1); if (typeof root.updateSBHoleDisplay === 'function') root.updateSBHoleDisplay(); } },
            { group: L('Bana', 'Course'), label: L('Ångra', 'Undo'), kw: 'ångra undo tillbaka', keys: isMac ? '⌘Z' : 'Ctrl+Z', run: call('performUndo') },
            { group: L('Bana', 'Course'), label: L('Gör om', 'Redo'), kw: 'gör om redo', keys: isMac ? '⇧⌘Z' : 'Ctrl+Y', run: call('performRedo') },
            { group: L('Bana', 'Course'), label: range ? L('Testspela', 'Test play') : L('Spara & spela', 'Save & play'), kw: 'spela play testa test spara save', run: function () { click('btn-mode-play'); } },
            { group: L('Bana', 'Course'), label: L('Publicera', 'Publish'), kw: 'publicera publish dela share', when: visible(document.getElementById('btn-publish')), run: function () { click('btn-publish'); } },
            { group: L('Bana', 'Course'), label: L('PRO-verktyg på / av', 'PRO tools on / off'), kw: 'pro avancerad advanced basic', run: call('toggleProMode') },
            { group: L('Ljus', 'Light'), label: L('Ljus: gryning', 'Light: dawn'), kw: 'gryning dawn morgon morning sol sun', run: call('updateSunPreview', 5) },
            { group: L('Ljus', 'Light'), label: L('Ljus: dag', 'Light: day'), kw: 'dag day middag noon sol sun', run: call('updateSunPreview', 12) },
            { group: L('Ljus', 'Light'), label: L('Ljus: gyllene timmen', 'Light: golden hour'), kw: 'gyllene golden kväll evening sol sun', run: call('updateSunPreview', 17) },
            { group: L('Ljus', 'Light'), label: L('Ljus: natt', 'Light: night'), kw: 'natt night mörk dark', run: call('updateSunPreview', 21) }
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

    root.BuilderCommands = { open: open, close: close, isOpen: isOpen, list: function () { return commands().map(function (c) { return { label: c.label, group: c.group, keys: c.keys || null }; }); } };
})(typeof window !== 'undefined' ? window : globalThis);
