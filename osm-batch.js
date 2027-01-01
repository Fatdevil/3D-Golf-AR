/**
 * osm-batch.js: a real course built and published in one go (osm_courses.html's "Bygg och publicera resten").
 *
 * The page stores what to do in sessionStorage (osm_batch: { osm, col, total, warnings }) and opens the next plate in the builder with
 * &osm_batch=1. On that page this file waits for arcade-osm-import.js to build the plate and for collection-build.js to know its place,
 * publishes it (publishCourse, the cover from the view, as with Publish), checks that the collection has it in its place, and opens the
 * next plate the same way. After the last plate it goes back to osm_courses.html?batch_done=<course>. It stops, says why and leaves the
 * builder as it is when something goes wrong (the plate not built, out of order, publishing refused). Avbryt before the publish stops there (the
 * plate stays unpublished); once the publish has started it cannot be called back, so the button reads Stoppa efter det här hålet and the bar
 * says how the publish went when the server has answered.
 * What did not get built on a plate (summary.failed) does not stop it: it is listed on the page at the end.
 */
(function (root) {
    'use strict';
    const KEY = 'osm_batch';
    const q = (function () { try { return new URLSearchParams(root.location.search); } catch (e) { return new URLSearchParams(''); } })();

    function state() { try { return JSON.parse(root.sessionStorage.getItem(KEY) || 'null'); } catch (e) { return null; } }
    function save(s) { try { root.sessionStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* none */ } }
    function stop() { try { root.sessionStorage.removeItem(KEY); } catch (e) { /* none */ } }
    // (osm_courses.html is in Swedish only, and so is a run from it)
    const L = function (sv, en) { return from && from.back && root.getGolfLanguage && root.getGolfLanguage() === 'en' ? en : sv; };
    // where the run was started from: osm_courses.html, or the planner of a course drawn on a map (course-plan.js)
    function home(s) { s = s || from; return s && /^course_plan\.html\?area=[\w%.-]+$/.test(s.back || '') ? s.back : 'osm_courses.html'; }
    let from = null;
    function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
    async function until(test, ms) {
        const end = Date.now() + ms;
        while (Date.now() < end) { const v = test(); if (v) return v; await sleep(250); }
        return null;
    }

    // the bar over the builder: what is going on, and Avbryt
    let bar = null, text = null, publishing = null;   // publishing: the label of the hole whose publish is under way
    function show(msg, done) {
        const doc = root.document;
        if (!bar) {
            bar = doc.createElement('div');
            bar.id = 'osm-batch-bar';
            bar.setAttribute('role', 'status');
            bar.style.cssText = 'position:fixed;left:50%;top:64px;transform:translateX(-50%);z-index:1000001;background:#0f172a;border:1px solid #334155;' +
                'border-radius:10px;padding:10px 14px;color:#e2e8f0;font:14px/1.4 Inter,-apple-system,Segoe UI,sans-serif;display:flex;gap:12px;align-items:center;' +
                'max-width:min(92vw,640px);box-shadow:0 8px 24px rgba(0,0,0,.4)';
            text = doc.createElement('span');
            bar.appendChild(text);
            const btn = doc.createElement('button');
            btn.type = 'button';
            btn.id = 'osm-batch-stop';
            btn.textContent = L('Avbryt', 'Stop');
            btn.style.cssText = 'min-height:36px;padding:0 14px;border-radius:8px;border:1px solid #475569;background:#1f2937;color:#e2e8f0;cursor:pointer;font:inherit';
            btn.addEventListener('click', function () {
                stop();
                if (publishing) { btn.disabled = true; text.textContent = L('Stoppar efter ' + publishing + ': publiceringen pågår och slutförs…', 'Stopping after ' + publishing + ': it is being published…'); return; }
                show(L('Avbrutet. Plattan som byggs nu blir klar men publiceras inte. Fortsätt från banans sida.', 'Stopped. The plate being built is finished but not published. Go on from the course\'s page.'), true);
            });
            bar.appendChild(btn);
            doc.body.appendChild(bar);
        }
        text.textContent = msg;
        if (done) {
            const btn = bar.querySelector('#osm-batch-stop');
            if (btn) btn.remove();
            if (!bar.querySelector('a')) {
                const a = root.document.createElement('a');
                a.href = home();
                a.textContent = home() === 'osm_courses.html' ? L('Till Riktiga banor', 'To Real courses') : L('Tillbaka till banan', 'Back to the course');
                a.style.cssText = 'color:#38bdf8;white-space:nowrap';
                bar.appendChild(a);
            }
        }
    }
    function fail(msg) {
        stop();
        root._osmBatchError = msg;
        show('⚠️ ' + msg + L(' Resten av banan publicerades inte. Du kan rätta plattan här och publicera den, eller fortsätta från banans sida.', ' The rest of the course was not published. You can put the plate right here and publish it, or go on from the course\'s page.'), true);
    }

    async function cardOf(col) {
        const headers = root.ArcadeAPI && root.ArcadeAPI._headers ? root.ArcadeAPI._headers() : {};
        const r = await fetch('/api/collections/' + encodeURIComponent(col) + '/card', { headers: headers });
        return r.ok ? r.json() : null;
    }

    async function run() {
        const s = state(), osm = q.get('osm'), col = String(q.get('collection') || '').toUpperCase(), slot = parseInt(q.get('slot'), 10);
        if (!s || s.osm !== osm || String(s.col).toUpperCase() !== col || !(slot >= 0)) return;   // not this course's run (or stopped)
        from = s;
        const label = L('hål ' + (slot + 1) + ' av ' + s.total, 'hole ' + (slot + 1) + ' of ' + s.total), Label = label[0].toUpperCase() + label.slice(1);
        show(L('⚡ Bygger ', '⚡ Building ') + label + '…');
        // 1. the plate built from the map. A slow computer may need more than six minutes for it, and Avbryt is there the whole time
        const built = await until(function () { return root._osmImportSummary || root._osmImportError ? true : null; }, 15 * 60000);
        if (!state()) return;   // Avbryt pressed while it was built: the bar has said so, and a build that failed or took too long must not write over it
        if (!built || root._osmImportError) return fail(L('Plattan för ' + label + ' kunde inte byggas (' + (root._osmImportError || 'tog för lång tid') + ').', 'The plate for ' + label + ' could not be built (' + (root._osmImportError || 'it took too long') + ').'));
        // 2. in its place in the collection (a plate out of order has none)
        const ctx = await until(function () { const c = root.CollectionBuild && root.CollectionBuild.get(); return c && c.card && c.slot === slot ? c : null; }, 60000);
        if (!state()) return;   // Avbryt pressed during that wait: the bar has said so, and what follows must not write over it
        if (!ctx) return fail(L('Plattan för ' + label + ' fick ingen plats i banan (plattorna före saknas).', 'The plate for ' + label + ' got no place in the course (the ones before it are missing).'));
        // a moment for the page: the build kept it busy, and an Avbryt pressed meanwhile is only handled now
        show('⚡ ' + Label + L(' byggt. Publicerar strax…', ' built. Publishing soon…'));
        await sleep(1500);
        if (!state()) return;
        const failed = (root._osmImportSummary.failed || []).slice();
        // 3. published: the name is the import's, the author the player's, the cover the studio picture of the plate (as Publish without photos)
        show(L('⚡ Publicerar ', '⚡ Publishing ') + label + '…');
        publishing = label;
        const sb = bar && bar.querySelector('#osm-batch-stop');
        if (sb) sb.textContent = L('Stoppa efter det här hålet', 'Stop after this hole');
        const author = root.document.getElementById('author-name-input');
        if (author && !author.value) { try { author.value = root.localStorage.getItem('golf_os_display_name') || 'Golfer'; } catch (e) { author.value = 'Golfer'; } }
        let ok = false;
        try { ok = await root.publishCourse({ isDraft: false }); } catch (e) { ok = false; }
        let code = '';
        try { code = String((typeof currentEditCode !== 'undefined' ? currentEditCode : root.currentEditCode) || '').toUpperCase(); } catch (e) { code = ''; }   // eslint-disable-line no-undef
        const stopped = !state();   // Stoppa pressed while it was publishing
        if (!ok || !code) {
            publishing = null;
            const st = root.document.getElementById('publish-status');
            return fail(L('Publiceringen av ' + label + ' gick inte (', 'Publishing ' + label + ' did not work (') + ((st && st.innerText) || L('okänt fel', 'unknown error')).replace(/^❌\s*/, '') + ').');
        }
        // 4. the collection has it in its place (the server checks the list again)
        let card = null;
        try { card = await cardOf(col); } catch (e) { card = null; }
        publishing = null;
        if (!card || !card.plates[slot] || String(card.plates[slot].code).toUpperCase() !== code) {
            return fail(L(Label + ' publicerades men kom inte in i banan' + (root._collectionSlotTaken ? ': platsen var redan tagen (publicerad från en annan flik?).' : '.'), Label + ' was published but did not get into the course' + (root._collectionSlotTaken ? ': its place was taken already (published from another tab?).' : '.')));
        }
        const now = state();
        if (stopped || !now) {   // stopped during the publish: this plate is in, the rest waits
            root.hasUnsavedChanges = false;   // _serverDirty is publishCourse's to say: something may have been changed while it was sending
            return show(L('Stoppat. ' + Label + ' publicerades och ligger på sin plats i banan. Fortsätt med resten från banans sida.', 'Stopped. ' + Label + ' is published and in its place in the course. Go on with the rest from the course\'s page.'), true);
        }
        if (failed.length) { now.warnings = (now.warnings || []).concat([L('hål ', 'hole ') + (slot + 1) + ': ' + failed.join(', ')]); save(now); }
        root.hasUnsavedChanges = false;
        root._serverDirty = false;
        // 5. on to the next plate, or back to the page
        if (card.filled < card.room && slot + 1 < card.room) {
            show('⚡ ' + Label + L(' klart. Öppnar nästa hål…', ' done. Opening the next…'));
            const nav = root.CollectionBuild.navTargets && root.CollectionBuild.navTargets();
            const next = nav && nav.next && nav.next.kind === 'build' ? nav.next.url : null;
            if (!next) return fail(L('Nästa hål efter ' + label + ' gick inte att öppna.', 'The hole after ' + label + ' could not be opened.'));
            root.location.href = next + '&osm_batch=1';
        } else {
            now.done = true; save(now);
            const to = home(now);
            root.location.href = to + (to.indexOf('?') < 0 ? '?' : '&') + 'batch_done=' + encodeURIComponent(osm);
        }
    }

    root.OsmBatch = { KEY: KEY, state: state, stop: stop };
    if (q.get('osm_batch') === '1' && q.get('osm')) {
        if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', function () { run(); });
        else setTimeout(run, 0);
    }
})(typeof window !== 'undefined' ? window : globalThis);
