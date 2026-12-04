/**
 * Testa hålet (window.TestHole): the hole being built is played on its own, and the builder comes back where it was.
 *
 *   In the builder: testThisHole() saves the course as for "Spara & spela" (arcade-save.js saveAndPlay) and opens the round with
 *   &test=1&hole=N. Before the page is left, where the builder was is kept in sessionStorage (golfBuilderReturn): the course, the hole,
 *   the tool (and the hole step and Green Studio tab), and the camera. Spara & spela keeps it as well.
 *
 *   In the round: the setup popup is skipped (the defaults), the round starts on that hole, and when the hole is played out a card says
 *   how it went, with "Tillbaka till bygget" and "Spela hålet igen". The test round is not a round: nothing is saved as one.
 *
 *   Back in the builder (autorun=edit_build&back=1 for the same course, within RETURN_TTL): the hole, the tool and the camera are put back.
 *   Only on the way back from the round (back=1, arcade-save.js openBuilderForLoadedCourse): the course opened some other way later
 *   (the list, a link) opens as it always does, and what was kept is dropped.
 */
(function (root) {
    'use strict';

    const KEY = 'golfBuilderReturn';
    const RETURN_TTL = 6 * 3600 * 1000;
    const params = new URLSearchParams(root.location.search);

    function sv() { return !(root.getGolfLanguage && root.getGolfLanguage() === 'en'); }
    function L(s, e) { return sv() ? s : e; }
    function toast(msg, col) { if (typeof root.showBuildToast === 'function') root.showBuildToast(msg, col || '#38bdf8'); }
    function holes() { return root.courseHoles || []; }
    function playable(h) { return !!(h && h.flag && h.tees && (h.tees.yellow || h.tees.white || h.tees.red || h.tees.black)); }
    function cam() { return root._arcadeCamera || (typeof camera !== 'undefined' ? camera : null); }   // eslint-disable-line no-undef
    function ctl() { return root.controls || (typeof controls !== 'undefined' ? controls : null); }   // eslint-disable-line no-undef
    function store() { try { return root.sessionStorage; } catch (e) { return null; } }

    // ---- the round side: a test of one hole ----
    const testIdx = (function () {
        if (params.get('test') !== '1') return -1;
        const n = parseInt(params.get('hole'), 10);
        return isFinite(n) && n >= 1 ? n - 1 : -1;
    })();

    // ---- where the builder was ----
    function snapshot() {
        const c = cam(), k = ctl();
        const gs = root.GreenStudio;
        return {
            hole: root.currentHoleIndex,
            tool: root.currentTool || null,
            sbType: root._smartBuilderType || null,
            gsTab: gs && gs.isOpen ? gs.activeTab : null,
            cam: c && k && k.target ? { p: [c.position.x, c.position.y, c.position.z], t: [k.target.x, k.target.y, k.target.z] } : null
        };
    }

    const api = {
        get active() { return testIdx >= 0; },
        get hole() { return testIdx; },

        // Builder: play the current hole on its own
        testThisHole: function () {
            const i = root.currentHoleIndex, h = holes()[i];
            if (!playable(h)) {
                toast(L('Hålet behöver en tee och en flagga innan det kan testas.', 'The hole needs a tee and a flag before it can be tested.'), '#ef4444');
                return false;
            }
            if (typeof root.saveAndPlay !== 'function') return false;
            root.saveAndPlay({ testHole: i });
            return true;
        },

        // Builder (arcade-save.js, right before the round is opened): keep where the builder is, for the course it comes back to
        remember: function (code) {
            const s = store();
            if (!s || !code) return;
            try { s.setItem(KEY, JSON.stringify(Object.assign({ code: code, ts: Date.now() }, snapshot()))); } catch (e) {}
        },
        pending: function (code) {
            const s = store();
            if (!s) return null;
            try {
                const r = JSON.parse(s.getItem(KEY) || 'null');
                if (!r || r.code !== code || !(Date.now() - r.ts < RETURN_TTL)) return null;
                return r;
            } catch (e) { return null; }
        },

        // Builder, after loading: put the hole, the tool and the camera back
        restore: function (r) {
            if (!r) return false;
            const s = store();
            try { if (s) s.removeItem(KEY); } catch (e) {}
            if (typeof r.hole === 'number' && r.hole !== root.currentHoleIndex && typeof root.changeHoleTo === 'function' && holes()[r.hole] !== undefined) {
                root.changeHoleTo(r.hole);
            }
            const steps = { GREEN: 1, TEE: 1, AIM: 1, FAIRWAY: 1, BUNKER: 1 };
            try {
                if (r.tool === 'SMART_BUILDER' && r.sbType && steps[r.sbType] && typeof root.selectHoleComponent === 'function') {
                    root.selectHoleComponent(r.sbType === 'AIM' ? 'TEE' : r.sbType);
                    if (r.sbType === 'GREEN' && r.gsTab && root.GreenStudio && root.GreenStudio.activeTab !== r.gsTab) root.GreenStudio.setTab(r.gsTab);
                } else if (r.tool && typeof root.setTool === 'function') {
                    root.setTool(r.tool);
                }
            } catch (e) {}
            // the camera last: opening a step can ease the camera somewhere of its own
            const putCam = function () {
                const c = cam(), k = ctl();
                if (!r.cam || !c || !k) return;
                if (root.GreenStudio) root.GreenStudio.camEasing = null;
                c.position.set(r.cam.p[0], r.cam.p[1], r.cam.p[2]);
                k.target.set(r.cam.t[0], r.cam.t[1], r.cam.t[2]);
                if (k.update) k.update();
            };
            putCam();
            setTimeout(putCam, 60);
            toast(L('Tillbaka där du var: hål ' + (root.currentHoleIndex + 1), 'Back where you were: hole ' + (root.currentHoleIndex + 1)), '#10b981');
            api.restored = r;
            return true;
        },

        // Round: the hole the test starts on (or the round's own first hole)
        startHole: function (first) {
            return testIdx >= 0 && playable(holes()[testIdx]) ? testIdx : first;
        },
        // Round: the setup popup is skipped for a test of one hole
        skipSetup: function () { return testIdx >= 0 && playable(holes()[testIdx]); },

        // Round: the hole has been played out. Shows how it went; the round goes no further.
        holeDone: function (players, par) {
            let card = document.getElementById('test-hole-done');
            if (!card) {
                card = document.createElement('div');
                card.id = 'test-hole-done';
                card.setAttribute('role', 'dialog');
                card.setAttribute('aria-modal', 'true');
                card.setAttribute('aria-labelledby', 'test-hole-done-title');
                document.body.appendChild(card);
            }
            const word = function (d) {
                if (d <= -3) return L('Albatross', 'Albatross');
                if (d === -2) return L('Eagle', 'Eagle');
                if (d === -1) return L('Birdie', 'Birdie');
                if (d === 0) return L('Par', 'Par');
                if (d === 1) return L('Bogey', 'Bogey');
                if (d === 2) return L('Dubbelbogey', 'Double bogey');
                return '+' + d;
            };
            const rows = (players || []).map(function (p) {
                const s = p.scores ? p.scores[testIdx] : null;
                if (s === null || s === undefined) return '';
                const d = s - par;
                const name = (players.length > 1 ? '<span class="thd-name"></span>' : '');
                return '<div class="thd-row">' + name + '<span class="thd-strokes">' + s + ' ' + L('slag', s === 1 ? 'stroke' : 'strokes') + '</span><span class="thd-word">' + (s === 1 ? L('Hole in one!', 'Hole in one!') : word(d)) + '</span></div>';
            }).join('');
            card.innerHTML =
                '<div class="thd-box">' +
                    '<div class="thd-kicker">' + L('Testrunda', 'Test round') + '</div>' +
                    '<h2 id="test-hole-done-title">' + L('Hål ' + (testIdx + 1) + ' klart', 'Hole ' + (testIdx + 1) + ' done') + ' <span class="thd-par">· Par ' + par + '</span></h2>' +
                    rows +
                    '<div class="thd-actions">' +
                        '<button type="button" class="ui-btn-primary" id="thd-back">' + L('Tillbaka till bygget', 'Back to the builder') + '</button>' +
                        '<button type="button" class="ui-btn-secondary" id="thd-again">' + L('Spela hålet igen', 'Play the hole again') + '</button>' +
                    '</div>' +
                '</div>';
            // names are set as text (never as HTML)
            const nameEls = card.querySelectorAll('.thd-name');
            let ni = 0;
            (players || []).forEach(function (p) { if (p.scores && p.scores[testIdx] !== null && p.scores[testIdx] !== undefined && nameEls[ni]) nameEls[ni++].textContent = p.name; });
            card.style.display = 'flex';
            document.getElementById('thd-back').onclick = function () { api.backToBuilder(); };
            document.getElementById('thd-again').onclick = function () { root.location.reload(); };
            const b = document.getElementById('thd-back');
            if (b && b.focus) b.focus();
            return true;
        },

        backToBuilder: function () {
            if (typeof root.openBuilderForLoadedCourse === 'function' && root.canEditLoadedCourse && root.canEditLoadedCourse()) root.openBuilderForLoadedCourse(false);
            else root.history.back();
        }
    };

    root.TestHole = api;
    root.testThisHole = api.testThisHole;

    // Back in the builder: once the course is loaded, put things back where they were
    const autorun = params.get('autorun');
    const editCode = params.get('edit') || params.get('resume');   // resume: the working copy of that course (arcade-save.js)
    if (params.get('back') === '1') {
        try { const u = new URL(root.location.href); u.searchParams.delete('back'); root.history.replaceState(root.history.state, '', u.toString()); } catch (e) {}
    }
    if ((autorun === 'edit_build' || autorun === 'build') && editCode && params.get('back') !== '1') {
        const s = store();
        try { if (s) s.removeItem(KEY); } catch (e) {}   // a course opened afresh: where the builder was before the last round no longer applies
    } else if ((autorun === 'edit_build' || autorun === 'build') && editCode) {
        const r = api.pending(editCode);
        if (r) {
            let tries = 0;
            const wait = setInterval(function () {
                tries++;
                const ready = root._courseLoading === false && typeof root.setTool === 'function' && holes().length > 0;
                if (ready || tries > 200) {
                    clearInterval(wait);
                    if (ready) setTimeout(function () { api.restore(r); }, 700);
                }
            }, 100);
        }
    }
})(typeof window !== 'undefined' ? window : this);
