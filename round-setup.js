/**
 * The start dialog's form (window.RoundSetup): three questions (how many play, how, the wind) and everything else under "More settings".
 * The same form on a computer (arcade.html #settings-modal) and on a phone (arcade_mobile_hub.html #view-settings), so a round is chosen
 * the same way everywhere. The page owns the frame (the title, the summary line and the start button), this file owns the form.
 *
 *   const view = RoundSetup.create(host, { full, tees, teeNote, passNote, ownName, onChange });
 *   view.fill(cfg)            the form from a configuration (arcade-round-config.js); { keepPlayers: true } leaves the players
 *   view.read()               what is chosen, as a checked configuration; view.players(): its players with the seats they have
 *   view.summary()            "2 spelare, avslappnat, lätt vind"
 *   view.configure(opts)      other options for the next course (full, tees, teeNote: how long it is from each tee, as text)
 *
 * full: arcade.html plays the round (tee, handicap, wind, mulligans, putt assist, the course's conditions). Without it the phone's own player
 * does (arcade_mobile.html), which has names, gimmes, who putts and the stroke limit: a choice that would do nothing is not shown.
 *
 * The three play styles are sets of rules, not a mode of their own: the text under them is written from the rules as they are, so it stays
 * true when a rule is changed under "More settings". The words are in i18n.js (rs_), the lengths and speeds follow the player's unit.
 */
(function (root) {
    'use strict';

    const RC = root.RoundConfig;
    const MAX = 4;
    const STYLES = {
        relaxed:    { ruleset: 'standard',   rules: { gimmeDist: 10, autoPutt: 'OFF', puttAssist: 'FULL', mulligans: true } },
        quick:      { ruleset: 'standard',   rules: { gimmeDist: 10, autoPutt: 'TOUR_PRO', puttAssist: 'FULL', mulligans: true } },
        tournament: { ruleset: 'tournament', rules: { gimmeDist: 4, autoPutt: 'OFF', puttAssist: 'OFF', mulligans: false } }
    };
    const WIND_MPH = [[0, 0], [5, 10], [10, 18], [18, 25], [25, 35]];   // arcade.html updateWindEngine; the dialog offers the first four
    const WIND_CHOICES = 4;
    const GIMMES = [4, 6, 8, 10, 12, 15, 20];                            // feet
    const STIMPS = { '8.5': 'slow', '10': 'normal', '11.5': 'fast', '13': 'tour' };
    const TEMPS = [5, 10, 15, 20, 25, 30];
    const ALTITUDES = [0, 1600, 3300, 5000];                             // feet: about 0, 500, 1000 and 1500 m
    const TIMES = { '5': 'dawn', '12': 'noon', '17': 'evening', '0': 'night' };
    const TIME_ORDER = ['5', '12', '17', '0'];
    const TEE_ORDER = ['red', 'yellow', 'white', 'black'];

    function T(key, vars) {
        let s = root.t ? root.t(key) : key;
        for (const k in vars || {}) s = s.split('{' + k + '}').join(String(vars[k]));
        return s;
    }
    // "you" as one player or several: a text can have a second wording under <key>_many
    function TN(key, n, vars) { return T(n > 1 ? key + '_many' : key, vars); }
    function sv() { return !(root.getGolfLanguage && root.getGolfLanguage() === 'en'); }
    function dec(v, d) { const s = (+v).toFixed(d).replace(/\.0+$/, ''); return sv() ? s.replace('.', ',') : s; }
    function meters() {
        if (typeof root.useMeters === 'boolean') return root.useMeters;
        try { return root.localStorage.getItem('golfos_units') === 'm'; } catch (e) { return false; }
    }
    function esc(t) { return String(t).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }

    // ---- the words for a configuration (pure: tests/test_round_setup.js) ----
    function gimmeText(ft) { return meters() ? dec(ft / 3.28084, 1) + ' m' : T('rs_feet', { n: dec(ft, 0) }); }
    function altitudeText(ft) {
        if (!ft) return T('rs_alt_sea');
        const v = meters() ? Math.round(ft / 3.28084 / 10) * 10 : ft;
        const s = String(v).replace(/\B(?=(\d{3})+$)/g, sv() ? '\u00a0' : ',');
        return meters() ? s + ' m' : T('rs_feet', { n: s });
    }
    function stimpText(v) { const k = STIMPS[String(v)]; return k ? T('rs_stimp_' + k) + ' (' + dec(v, 1) + ')' : 'Stimp ' + dec(v, 1); }
    function timeText(h) {
        const k = TIMES[String(h === 24 ? 0 : h)];
        return k ? T('rs_time_' + k) : String(Math.floor(h)).padStart(2, '0') + ':' + String(Math.round((h % 1) * 60)).padStart(2, '0');
    }
    function windText(level) {
        if (!level) return T('rs_wind_calm');
        const k = meters() ? 0.44704 : 1, r = WIND_MPH[level] || WIND_MPH[0];
        return T('rs_wind_range', { a: Math.round(r[0] * k), b: Math.round(r[1] * k), unit: meters() ? 'm/s' : 'mph' });
    }
    function styleOf(cfg) {
        if (cfg.ruleset === 'tournament') return 'tournament';
        return cfg.rules.autoPutt === 'OFF' ? 'relaxed' : 'quick';
    }
    // what the chosen rules mean, in whole sentences
    function describe(cfg, n, full) {
        const r = cfg.rules, style = styleOf(cfg), own = r.autoPutt === 'OFF', out = [];
        out.push(own ? TN(full ? 'rs_d_self_' + r.puttAssist : 'rs_d_self', n) : TN('rs_d_game', n));
        if (full) out.push(T(r.mulligans ? 'rs_d_mull' : 'rs_d_nomull'));
        if (own) out.push(T('rs_d_gimme', { d: gimmeText(r.gimmeDist) }));
        if (full && style === 'tournament') out.push(T('rs_d_ob'));
        if (r.autoConcede !== 99) out.push(T('rs_d_max', { n: r.autoConcede }));
        if (style === 'quick') out.push(T('rs_d_quick'));
        return out.join(' ');
    }
    function summary(cfg, n, full) {
        const out = [TN('rs_sum_players', n, { n: n }), T('rs_sum_' + styleOf(cfg))];
        if (full) out.push(T('rs_sum_wind_' + cfg.conditions.windStrength));
        return out.join(', ');
    }
    // the conditions that are not the ordinary ones: they are folded away, so the heading of "More settings" names them
    function unusual(cfg) {
        const c = cfg.conditions, d = RC.DEFAULT_CONDITIONS, out = [];
        if (c.greenStimp !== d.greenStimp) out.push('stimp ' + dec(c.greenStimp, 1));
        if (c.greenFirmness !== d.greenFirmness) out.push(T('rs_c_firm_' + c.greenFirmness));
        if (c.temperatureC !== d.temperatureC) out.push(c.temperatureC + ' °C');
        if (c.altitude !== d.altitude) out.push(T('rs_c_alt', { d: altitudeText(c.altitude) }));
        if (c.timeOfDay !== d.timeOfDay) out.push(timeText(c.timeOfDay).toLowerCase());
        if (c.fog !== d.fog) out.push(T('rs_fog_' + c.fog).toLowerCase());
        return out.join(', ');
    }
    // the first time on a device: the relaxed style, and the ordinary conditions
    function firstTime() {
        return RC.normalize({ v: RC.VERSION, ruleset: STYLES.relaxed.ruleset, rules: STYLES.relaxed.rules });
    }
    // "Player 2" and "Spelare 2" are nobody's name: the field shows them in the page's language, for the seat it is
    function realName(name) { const s = String(name || '').trim(); return /^(Player|Spelare) \d$/.test(s) ? '' : s; }

    // ---- the form ----
    function create(host, options) {
        const opts = Object.assign({ full: true, tees: TEE_ORDER, teeNote: '', passNote: false, ownName: null, onChange: null }, options);
        const blank = function () { return { name: '', tee: null, hcp: undefined }; };   // hcp undefined: not touched (the account's), null: none
        const st = { cfg: firstTime(), players: [blank(), blank(), blank(), blank()], count: 1, accountHcp: null, kept: {} };
        const $ = function (id) { return host.querySelector('#' + id); };

        function defaultName(i) { return (i === 0 && opts.ownName && realName(opts.ownName())) || T('rs_player', { n: i + 1 }); }
        function nameOf(i) { return st.players[i].name || defaultName(i); }
        function teeOf(i) {
            const list = opts.tees && opts.tees.length ? opts.tees : ['yellow'], t = st.players[i].tee || st.players[0].tee;
            return list.indexOf(t) >= 0 ? t : (list.indexOf('yellow') >= 0 ? 'yellow' : list[0]);
        }
        function hcpOf(i) { const h = st.players[i].hcp; return h === undefined ? (i === 0 ? st.accountHcp : null) : h; }
        function changed(what) { render(); if (opts.onChange) opts.onChange(api, what); }

        function read() {
            const players = st.players.slice(0, st.count).map(function (p, i) { return { name: nameOf(i), tee: teeOf(i), hcp: hcpOf(i), slot: p.slot }; });
            return RC.normalize(Object.assign({}, st.cfg, { players: players }));
        }
        // what the next round starts from: the account's own name and handicap are not written down, they can change
        function toRemember() {
            const cfg = read();
            if (!st.players[0].name) cfg.players[0].name = '';
            if (st.players[0].hcp === undefined) cfg.players[0].hcp = null;
            cfg.players.forEach(function (p, i) { p.slot = i; });   // the seats belong to the round that was played
            return cfg;
        }
        // the players for the round: the checked values, and the seat of those who have one (a newcomer gets the next free, arcade.html)
        function players() { return read().players.map(function (p, i) { return { name: p.name, tee: p.tee, hcp: p.hcp, slot: st.players[i].slot }; }); }
        function fill(raw, how) {
            const cfg = RC.normalize(raw);
            if (!cfg) return false;
            if (!(how && how.keepPlayers)) {
                st.count = cfg.players.length;
                // the account's name comes back as the account's, so a new name in the hub is seen here
                const own = opts.ownName ? realName(opts.ownName()) : '';
                cfg.players.forEach(function (p, i) {
                    const name = realName(p.name);
                    st.players[i] = { name: i === 0 && name === own ? '' : name, tee: p.tee, hcp: p.hcp === null ? undefined : p.hcp,
                                      slot: raw.players && raw.players[i] ? raw.players[i].slot : undefined };
                });
            }
            st.cfg = cfg;
            st.kept = {};
            rows();
            render();
            return true;
        }

        function setCount(n) {
            st.count = Math.max(1, Math.min(MAX, n));
            rows();
            changed('players');
        }
        // the row goes; the others move up, and the one that left is the first to come back
        function removePlayer(i) {
            if (i < 1 || i >= st.count) return;
            const gone = st.players.splice(i, 1)[0];
            st.count--;
            st.players.splice(st.count, 0, Object.assign(gone, { slot: undefined }));
            rows();
            changed('players');
            const next = $('setup-name-' + Math.min(i, st.count - 1));
            if (next) next.focus({ preventScroll: true });
        }
        function setStyle(key) {
            const now = styleOf(st.cfg), s = STYLES[key];
            if (!s || key === now) return;
            st.kept[now] = Object.assign({}, st.cfg.rules);   // back to this style: the rules as they were left
            const rules = Object.assign({}, st.cfg.rules, st.kept[key] || s.rules, { autoConcede: st.cfg.rules.autoConcede });
            st.cfg = RC.normalize(Object.assign({}, st.cfg, { ruleset: s.ruleset, rules: rules }));
            changed('rules');
        }
        function setRule(k, v) { const r = {}; r[k] = v; st.cfg = RC.normalize(Object.assign({}, st.cfg, { rules: Object.assign({}, st.cfg.rules, r) })); changed('rules'); }
        function setCondition(k, v) { const c = {}; c[k] = v; st.cfg = RC.normalize(Object.assign({}, st.cfg, { conditions: Object.assign({}, st.cfg.conditions, c) })); changed(k); }

        // ---- the markup ----
        function option(v, text) { return '<option value="' + esc(v) + '">' + esc(text) + '</option>'; }
        function field(id, label, options, kind, key) {
            return '<label class="rs-field" for="' + id + '"><span>' + esc(label) + '</span><select id="' + id + '" data-' + kind + '="' + key + '">' + options + '</select></label>';
        }
        function build() {
            const seg = function (id, items) {
                return '<div class="rs-seg" id="' + id + '" role="group" aria-labelledby="' + id + '-q">' +
                    items.map(function (x) { return '<button type="button" data-v="' + x[0] + '">' + esc(x[1]) + '</button>'; }).join('') + '</div>';
            };
            const q = function (id, text) { return '<h3 id="' + id + '-q">' + esc(text) + '</h3>'; };
            const more = $('setup-more'), open = !!(more && more.open);
            host.classList.add('rs-form');
            host.innerHTML =
                '<section>' + q('setup-count', T('rs_q_players')) + seg('setup-count', [1, 2, 3, 4].map(function (n) { return [n, n]; })) +
                    '<div id="roster-list"></div>' +
                    (opts.full && opts.teeNote ? '<p class="rs-hint" id="setup-tee-note">' + esc(opts.teeNote) + '</p>' : '') +
                    (opts.passNote ? '<p class="rs-hint" id="setup-pass">' + esc(T('rs_pass')) + '</p>' : '') + '</section>' +
                '<section>' + q('setup-style', '') + seg('setup-style', Object.keys(STYLES).map(function (k) { return [k, T('rs_style_' + k)]; })) +
                    '<p class="rs-hint rs-hint-style" id="setup-style-text" aria-live="polite"></p></section>' +
                (opts.full ? '<section>' + q('setup-wind', T('rs_q_wind')) + seg('setup-wind', Array.from({ length: WIND_CHOICES }, function (_, i) { return [i, T('rs_wind_' + i)]; })) +
                    '<p class="rs-hint" id="setup-wind-text" aria-live="polite"></p></section>' : '') +
                '<details id="setup-more"' + (open ? ' open' : '') + '><summary><b>' + esc(T('rs_more')) + '</b><span id="setup-more-text"></span></summary>' +
                    '<h4>' + esc(T('rs_rules')) + '</h4><div class="rs-fields">' +
                    field('set-autoputt-mode', T('rs_putting'), option('OFF', T('rs_putt_OFF')) + option('TOUR_PRO', T('rs_putt_TOUR_PRO')) + option('FIXED', T('rs_putt_FIXED')), 'rule', 'autoPutt') +
                    (opts.full ? field('set-putt-assist', T('rs_assist'), RC.PUTT_ASSIST.map(function (v) { return option(v, T('rs_assist_' + v)); }).join(''), 'rule', 'puttAssist') : '') +
                    field('set-gimme-dist', T('rs_gimme'), GIMMES.map(function (v) { return option(v, T('rs_gimme_under', { d: gimmeText(v) })); }).join(''), 'rule', 'gimmeDist') +
                    (opts.full ? field('set-mulligans', T('rs_mull'), option('true', T('rs_mull_yes')) + option('false', T('rs_mull_no')), 'rule', 'mulligans') : '') +
                    field('set-concede', T('rs_max'), option(99, T('rs_max_none')) + option(2, 'Par + 2') + option(3, 'Par + 3'), 'rule', 'autoConcede') + '</div>' +
                    (opts.full ? '<h4>' + esc(T('rs_course_weather')) + '</h4><div class="rs-fields">' +
                        field('set-green-stimp', T('rs_stimp'), Object.keys(STIMPS).sort(function (a, b) { return a - b; }).map(function (v) { return option(v, stimpText(+v)); }).join(''), 'cond', 'greenStimp') +
                        field('set-green-firmness', T('rs_firm'), RC.FIRMNESS.map(function (v) { return option(v, T('rs_firm_' + v)); }).join(''), 'cond', 'greenFirmness') +
                        field('set-temperature', T('rs_temp'), TEMPS.map(function (v) { return option(v, v + ' °C'); }).join(''), 'cond', 'temperatureC') +
                        field('set-altitude', T('rs_alt'), ALTITUDES.map(function (v) { return option(v, altitudeText(v)); }).join(''), 'cond', 'altitude') +
                        field('set-time', T('rs_time'), TIME_ORDER.map(function (v) { return option(v, timeText(+v)); }).join(''), 'cond', 'timeOfDay') +
                        field('set-fog', T('rs_fog'), RC.FOG.map(function (v) { return option(v, T('rs_fog_' + v)); }).join(''), 'cond', 'fog') + '</div>' : '') +
                    '<button type="button" class="rs-reset" id="setup-reset">' + esc(T('rs_reset')) + '</button>' +
                '</details>';
            rows();
            render();
        }
        // the player rows: only written when a player comes or goes, so a field keeps the keyboard while it is typed in
        function rows() {
            const list = $('roster-list');
            if (!list) return;
            const tees = (opts.tees && opts.tees.length ? opts.tees : ['yellow']).map(function (t) { return option(t, T('rs_tee_' + t)); }).join('');
            let html = opts.full ? '<div class="rs-row rs-cols" aria-hidden="true"><span>' + esc(T('rs_name')) + '</span><span>' + esc(T('rs_tee')) + '</span><span>' + esc(T('rs_hcp')) + '</span><span></span></div>' : '';
            for (let i = 0; i < st.count; i++) {
                const n = i + 1;
                html += '<div class="rs-row" data-i="' + i + '">' +
                    '<input type="text" id="setup-name-' + i + '" data-p="name" maxlength="' + (opts.full ? 40 : 16) + '" autocomplete="off" spellcheck="false" aria-label="' + esc(T('rs_name_of', { n: n })) + '">' +
                    (opts.full ? '<select id="setup-tee-' + i + '" data-p="tee" aria-label="' + esc(T('rs_tee_of', { n: n })) + '">' + tees + '</select>' +
                        '<input type="text" id="setup-hcp-' + i + '" data-p="hcp" inputmode="decimal" maxlength="5" autocomplete="off" placeholder="0–54" aria-label="' + esc(T('rs_hcp_of', { n: n })) + '">' : '') +
                    (i === 0 ? '<span class="rs-you">' + esc(T('rs_you')) + '</span>' : '<button type="button" class="rs-remove" data-remove="' + i + '">✕</button>') + '</div>';
            }
            list.classList.toggle('rs-names-only', !opts.full);
            list.innerHTML = html;
            for (let i = 0; i < st.count; i++) rowValues(i);
        }
        function rowValues(i) {
            const put = function (id, v) { const e = $(id + i); if (e && e.value !== v) e.value = v; };
            put('setup-name-', nameOf(i)); put('setup-tee-', teeOf(i)); put('setup-hcp-', hcpOf(i) === null ? '' : dec(hcpOf(i), 1));
            const b = host.querySelector('[data-remove="' + i + '"]');
            if (b) b.setAttribute('aria-label', T('rs_remove', { name: nameOf(i) }));
        }
        // a value the list does not have (an older round, a round from somewhere else) gets a line of its own instead of an empty field
        function pick(id, v, text) {
            const e = $(id);
            if (!e) return;
            v = String(v);
            if (!Array.from(e.options).some(function (o) { return o.value === v; })) e.insertAdjacentHTML('beforeend', option(v, text));
            e.value = v;
        }
        function press(id, v) { host.querySelectorAll('#' + id + ' button').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.v === String(v))); }); }
        function show(id, on) { const e = $(id), f = e && e.closest('.rs-field'); if (f) f.hidden = !on; }
        function render() {
            if (!$('setup-count')) return;
            const r = st.cfg.rules, c = st.cfg.conditions, tour = st.cfg.ruleset === 'tournament';
            press('setup-count', st.count);
            if ($('setup-pass')) $('setup-pass').hidden = st.count < 2;
            $('setup-style-q').textContent = TN('rs_q_style', st.count);
            press('setup-style', styleOf(st.cfg));
            $('setup-style-text').textContent = describe(st.cfg, st.count, opts.full);
            if (opts.full) { press('setup-wind', Math.min(c.windStrength, WIND_CHOICES - 1)); $('setup-wind-text').textContent = windText(c.windStrength); }
            $('setup-more-text').textContent = opts.full ? unusual(st.cfg) : '';
            pick('set-autoputt-mode', r.autoPutt);
            pick('set-putt-assist', r.puttAssist);
            show('set-putt-assist', r.autoPutt === 'OFF');   // the game putts: nothing to help with
            // a gimme over the tournament's limit cannot be chosen in one
            const g = $('set-gimme-dist');
            Array.from(g.options).forEach(function (o) { o.hidden = o.disabled = tour && Number(o.value) > RC.TOURNAMENT_GIMME_MAX; });
            pick('set-gimme-dist', r.gimmeDist, T('rs_gimme_under', { d: gimmeText(r.gimmeDist) }));
            pick('set-mulligans', r.mulligans);
            if ($('set-mulligans')) $('set-mulligans').disabled = tour;
            pick('set-concede', r.autoConcede);
            pick('set-green-stimp', c.greenStimp, stimpText(c.greenStimp));
            pick('set-green-firmness', c.greenFirmness);
            pick('set-temperature', c.temperatureC, c.temperatureC + ' °C');
            pick('set-altitude', c.altitude, altitudeText(c.altitude));
            pick('set-time', c.timeOfDay === 24 ? 0 : c.timeOfDay, timeText(c.timeOfDay));
            pick('set-fog', c.fog);
        }

        // ---- what the player does ----
        host.addEventListener('click', function (e) {
            const b = e.target.closest('button');
            if (!b || !host.contains(b)) return;
            if (b.dataset.remove) removePlayer(Number(b.dataset.remove));
            else if (b.id === 'setup-reset') { st.kept = {}; st.cfg = firstTime(); changed('reset'); }
            else {
                const seg = b.closest('.rs-seg');
                if (!seg) return;
                if (seg.id === 'setup-count') setCount(Number(b.dataset.v));
                else if (seg.id === 'setup-style') setStyle(b.dataset.v);
                else if (seg.id === 'setup-wind') setCondition('windStrength', Number(b.dataset.v));
            }
        });
        host.addEventListener('input', function (e) {
            const row = e.target.closest('.rs-row'), kind = e.target.dataset.p;
            if (!row || kind !== 'name') return;
            const i = Number(row.dataset.i);
            st.players[i].name = e.target.value.trim() === defaultName(i) ? '' : e.target.value.trim();
        });
        host.addEventListener('change', function (e) {
            const el = e.target, row = el.closest('.rs-row');
            if (row && el.dataset.p) {
                const i = Number(row.dataset.i), p = st.players[i];
                if (el.dataset.p === 'tee') {
                    // the others keep the tee they see, also when it was only taken over from player 1
                    for (let k = 1; k < st.count; k++) if (!st.players[k].tee) st.players[k].tee = teeOf(k);
                    p.tee = el.value;
                } else if (el.dataset.p === 'hcp') {
                    const s = el.value.trim().replace(',', '.'), v = s === '' ? NaN : Number(s);
                    p.hcp = isFinite(v) ? +Math.max(0, Math.min(54, v)).toFixed(1) : null;
                }
                rowValues(i);   // an empty name becomes the default again, a handicap over 54 becomes 54
                changed('players');
            } else if (el.dataset.rule) {
                const k = el.dataset.rule;
                setRule(k, k === 'mulligans' ? el.value === 'true' : (k === 'gimmeDist' || k === 'autoConcede' ? Number(el.value) : el.value));
            } else if (el.dataset.cond) {
                const k = el.dataset.cond;
                setCondition(k, k === 'greenFirmness' || k === 'fog' ? el.value : Number(el.value));
            }
        });
        // "Player 2" is there to be typed over
        host.addEventListener('focusin', function (e) {
            const row = e.target.closest('.rs-row');
            if (row && e.target.dataset.p === 'name' && !st.players[Number(row.dataset.i)].name) e.target.select();
        });
        root.addEventListener('golf_lang_changed', function () { build(); if (opts.onChange) opts.onChange(api, 'language'); });

        const api = {
            fill: fill, read: read, players: players, toRemember: toRemember, setCount: setCount, removePlayer: removePlayer, setStyle: setStyle, setRule: setRule, setCondition: setCondition,
            summary: function () { return summary(st.cfg, st.count, opts.full); },
            refresh: build,   // the unit was changed: every text again
            configure: function (o) { Object.assign(opts, o); build(); },
            setAccountHcp: function (v) { st.accountHcp = isFinite(v) && v !== null ? +Math.max(0, Math.min(54, v)).toFixed(1) : null; rowValues(0); }
        };
        build();
        return api;
    }

    root.RoundSetup = { STYLES: STYLES, TEE_ORDER: TEE_ORDER, create: create, firstTime: firstTime, styleOf: styleOf, describe: describe, summary: summary, unusual: unusual,
                        gimmeText: gimmeText, altitudeText: altitudeText, windText: windText, realName: realName, meters: meters };
})(typeof window !== 'undefined' ? window : globalThis);
