/*
 * Draft guard: a new course must not wipe out a course the builder was working on.
 * The builder keeps one working copy on this device (IndexedDB 'quick_draft'). Every new course (Ny platta, a new range,
 * a plate of a real course or of a collection: all open arcade.html?autorun=new_build) starts by clearing it. Before that
 * happens, arcade-load.js asks this module: when the working copy holds work that is not on the server, a dialog offers to
 * go on with it (the safe choice, also Esc) or to throw it away and start the new course.
 *
 * Work that is "at risk": the copy has changes the server does not have (server_dirty, an older copy without the flag counts
 * as changed) and the builder really did something to it (edited, set by arcade-save.js from the edit counter; an older copy
 * without that flag counts when it has a built hole, a planned hole or a placed object). A Blueprint plan the builder changed is
 * at risk too (bp_plan.touched): it lives only on this device. A fresh template nobody touched, or a
 * course saved as a draft or published since its last change, is not at risk.
 *
 * The same when a course is opened from the server (?edit=CODE) and this device has newer changes to that course: the server's copy
 * would replace them (allowServerCopy). And when a share link holds a whole course (#share=, allowShared).
 *
 * atRisk / summary are pure (tests/test_draft_guard.js); ask draws the dialog.
 */
(function (root) {
    'use strict';

    function teeOf(h) { return !!(h && h.tees && (h.tees.red || h.tees.yellow || h.tees.white || h.tees.black)); }
    function holeHasWork(h) {
        return !!(h && (h.flag || teeOf(h) || h.greenData || (Array.isArray(h.fairways) && h.fairways.length) ||
            (Array.isArray(h.bunkers) && h.bunkers.length) || (Array.isArray(h.teeBoxes) && h.teeBoxes.length)));
    }
    function hasWork(d) {
        if (!d) return false;
        if ((d.holes || []).some(holeHasWork)) return true;
        if (Array.isArray(d.trees) && d.trees.length) return true;
        const bp = d.bp_plan;
        return !!(bp && Array.isArray(bp.sketches) && bp.sketches.length);
    }
    function atRisk(d) {
        if (!d || !d._fullSave) return false;
        // a Blueprint plan the player changed is work, whatever the course's own flags say: the plan is saved on the device only
        // (blueprint.js savePlanSoon) and does not count as a change to the course (it never bumps the edit counter)
        const bp = d.bp_plan;
        if (bp && bp.touched && Array.isArray(bp.sketches) && bp.sketches.length) return true;
        return courseAtRisk(d);
    }
    // the course itself (not its plan) was changed since it was last on the server
    function courseAtRisk(d) {
        if (!d || !d._fullSave || d.server_dirty === false) return false;
        return d.edited === undefined ? hasWork(d) : !!d.edited;
    }
    function summary(d) {
        const holes = (d && d.holes || []).filter(function (h) { return h && h.flag && teeOf(h); }).length;
        const name = d && d.name && d.name !== 'Quick Draft' && d.name !== 'Draft' ? String(d.name) : '';
        return { name: name, holes: holes, savedAt: (d && d.savedAt) || null, onServer: !!(d && d.edit_code), published: !!(d && d.edit_is_published), range: !!(d && d.is_range) };
    }

    // ---- the dialog -------------------------------------------------------------------------------------------------
    function sv() { return !!(root.getGolfLanguage ? root.getGolfLanguage() === 'sv' : true); }
    function tr(key, fb) { return (root.t && root.t(key) !== key) ? root.t(key) : fb; }
    function continueUrl(s) { return 'arcade.html?v=' + Date.now() + '&autorun=edit_build' + (s.range ? '&mode=range' : ''); }

    // the same address with the working copy instead of the server's (what else it says, as the way back from a round, stays)
    function resumeUrl(code) {
        const u = new URL(root.location.href);
        u.searchParams.delete('edit');
        u.searchParams.set('resume', code);
        u.searchParams.set('v', Date.now());
        return u.toString();
    }

    // Resolves true when the new course may start; when the builder goes on with the draft the page moves there instead and the
    // promise never resolves, so nothing after it (the clear, the first save) can touch the draft.
    // reopen: the course was opened from the server; dropping the changes opens the server's copy, going on opens the working copy.
    // 'shared': a course in a share link (#share=); going on opens the working copy, dropping it opens the shared course
    function ask(d, reopen) {
        const s = summary(d), doc = root.document;
        return new Promise(function (resolve) {
            const back = doc.createElement('div');
            back.id = 'draft-guard';
            // above the loading screen (#global-loader, z-index 999999), which is still up: the course has not been read yet
            back.setAttribute('role', 'alertdialog');
            back.setAttribute('aria-modal', 'true');
            back.setAttribute('aria-labelledby', 'draft-guard-title');
            back.setAttribute('aria-describedby', 'draft-guard-text');
            back.style.cssText = 'position:fixed; inset:0; z-index:1000001; display:flex; align-items:center; justify-content:center; background:rgba(7,10,18,0.78); pointer-events:auto; font-family:Inter,system-ui,sans-serif; padding:16px;';
            const box = doc.createElement('div');
            box.style.cssText = 'background:#0f172a; border:1px solid #334155; border-radius:16px; padding:24px; max-width:440px; width:100%; color:#e2e8f0; box-shadow:0 20px 50px rgba(0,0,0,0.5);';
            const h = doc.createElement('h2');
            h.id = 'draft-guard-title';
            h.style.cssText = 'margin:0 0 8px; font-size:20px; font-weight:800; color:#f8fafc;';
            h.textContent = s.onServer ? tr('dg_title_changes', sv() ? 'Du har osparade ändringar' : 'You have unsaved changes')
                : tr('dg_title', sv() ? 'Du har ett osparat utkast' : 'You have an unsaved draft');
            const facts = [];
            facts.push(s.name ? '«' + s.name + '»' : tr('dg_unnamed', sv() ? 'Namnlös bana' : 'Untitled course'));
            if (!s.range && s.holes > 0) facts.push(s.holes + ' ' + (s.holes === 1 ? tr('dg_hole', sv() ? 'hål' : 'hole') : tr('dg_holes', sv() ? 'hål' : 'holes')));
            if (s.savedAt) {
                let when = '';
                try { when = new Date(s.savedAt).toLocaleString(sv() ? 'sv-SE' : 'en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); } catch (e) { when = ''; }
                if (when) facts.push(tr('dg_saved', sv() ? 'ändrad' : 'changed') + ' ' + when);
            }
            const p1 = doc.createElement('p');
            p1.style.cssText = 'margin:0 0 6px; font-size:14px; font-weight:700; color:#f8fafc;';
            p1.textContent = facts.join(' · ');
            const p2 = doc.createElement('p');
            p2.id = 'draft-guard-text';
            p2.style.cssText = 'margin:0 0 20px; font-size:14px; line-height:1.5; color:#94a3b8;';
            p2.textContent = reopen === 'shared' ? tr('dg_text_shared', sv() ? 'Den här enheten har arbete som inte finns på servern. Öppnar du banan i länken försvinner det.' : 'This device has work that the server does not have. Opening the course in the link throws it away.')
                : reopen ? tr('dg_text_reopen', sv() ? 'Den här enheten har ändringar i banan som inte finns på servern. Öppnar du serverns version försvinner de.' : 'This device has changes to the course that the server does not have. Opening the server\'s version throws them away.')
                : s.published ? tr('dg_text_published', sv() ? 'Ändringarna är inte publicerade och finns bara på den här enheten. Börjar du en ny bana försvinner de.' : 'The changes are not published and exist only on this device. Starting a new course throws them away.')
                : s.onServer ? tr('dg_text_server', sv() ? 'De senaste ändringarna finns bara på den här enheten. Börjar du en ny bana försvinner de.' : 'The latest changes exist only on this device. Starting a new course throws them away.')
                : tr('dg_text', sv() ? 'Det finns bara på den här enheten. Börjar du en ny bana försvinner det.' : 'It exists only on this device. Starting a new course throws it away.');
            const row = doc.createElement('div');
            row.style.cssText = 'display:flex; flex-direction:column; gap:10px;';
            const keep = doc.createElement('button');
            keep.type = 'button';
            keep.id = 'draft-guard-keep';
            keep.style.cssText = 'min-height:44px; border:none; border-radius:10px; background:#0ea5e9; color:#0f172a; font-weight:800; font-size:15px; cursor:pointer;';
            keep.textContent = s.onServer ? tr('dg_keep_changes', sv() ? 'Fortsätt med ändringarna' : 'Go on with the changes') : tr('dg_keep', sv() ? 'Fortsätt på utkastet' : 'Go on with the draft');
            const drop = doc.createElement('button');
            drop.type = 'button';
            drop.id = 'draft-guard-drop';
            drop.style.cssText = 'min-height:44px; border:1px solid #7f1d1d; border-radius:10px; background:transparent; color:#fca5a5; font-weight:700; font-size:14px; cursor:pointer;';
            drop.textContent = reopen === 'shared' ? tr('dg_drop_shared', sv() ? 'Släng det och öppna banan i länken' : 'Throw it away and open the course in the link')
                : reopen ? tr('dg_drop_reopen', sv() ? 'Släng ändringarna och öppna serverns version' : 'Throw the changes away and open the server\'s version')
                : s.onServer ? tr('dg_drop_changes', sv() ? 'Släng ändringarna och börja nytt' : 'Throw the changes away and start anew')
                : tr('dg_drop', sv() ? 'Släng utkastet och börja nytt' : 'Throw the draft away and start anew');
            row.appendChild(keep); row.appendChild(drop);
            [h, p1, p2, row].forEach(function (el) { box.appendChild(el); });
            back.appendChild(box);

            const goOn = function () {
                doc.removeEventListener('keydown', onKey, true);
                keep.disabled = drop.disabled = true;
                root.location.replace(reopen && reopen !== 'shared' ? resumeUrl(d.edit_code) : continueUrl(s));
            };
            const startNew = function () {
                doc.removeEventListener('keydown', onKey, true);
                back.remove();
                resolve(true);
            };
            function onKey(e) {
                if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); goOn(); return; }
                if (e.key === 'Tab') {   // the focus stays in the dialog
                    e.preventDefault();
                    (doc.activeElement === keep ? drop : keep).focus();
                }
            }
            keep.onclick = goOn;
            drop.onclick = startNew;
            doc.addEventListener('keydown', onKey, true);
            doc.body.appendChild(back);
            keep.focus();
        });
    }

    // Called by arcade-load.js before a new course clears the working copy: true when it may go ahead
    async function allowNew() {
        let d = null;
        try { d = root.ArcadeStorage && root.ArcadeStorage.loadFullDraft ? await root.ArcadeStorage.loadFullDraft('quick_draft') : null; } catch (e) { d = null; }
        if (!atRisk(d)) return true;
        return ask(d);
    }

    // Called by arcade-load.js before the course in a share link is put on the plate: resolves when it may be, true when it takes the
    // place of work the user chose to throw away. That work is still there: dropCopy() deletes it, once the shared course is in
    async function allowShared() {
        let d = null;
        try { d = await root.ArcadeStorage.loadFullDraft('quick_draft'); } catch (e) { d = null; }
        if (!atRisk(d)) return false;
        await ask(d, 'shared');
        return true;
    }
    // so a reload of the link does not ask about it again
    async function dropCopy() {
        try { await root.ArcadeStorage.deleteFullDraft('quick_draft'); } catch (e) { /* the shared course replaces it later */ }
    }

    // Called by arcade-load.js when a course opens from the server for editing: true when its copy may replace the working copy
    async function allowServerCopy(code) {
        let d = null;
        try { d = root.ArcadeStorage && root.ArcadeStorage.loadFullDraft ? await root.ArcadeStorage.loadFullDraft('quick_draft') : null; } catch (e) { d = null; }
        if (!d || !code || d.edit_code !== code || !courseAtRisk(d)) return true;
        return ask(d, true);
    }

    // A link whose course does not exist (missing) or could not be fetched: says so. Opened for editing, this device's own copy of that
    // very course can be gone on with. Nothing resolves it but a button, each of which leaves the page.
    // missing 'share': the course was in a share link (#share=) that cannot be read; the work on this device is offered whatever course it is
    async function showLoadError(code, missing, editing) {
        const share = missing === 'share';
        let local = null;
        if (editing || share) { try { local = await root.ArcadeStorage.loadFullDraft('quick_draft'); } catch (e) { local = null; } }
        if (share) { if (!hasWork(local)) local = null; }
        else if (!local || !local._fullSave || String(local.edit_code || '').toUpperCase() !== String(code).toUpperCase()) local = null;
        const doc = root.document, box = doc.createElement('div');
        box.id = 'course-load-error';
        box.setAttribute('role', 'alertdialog');
        box.style.cssText = 'position:fixed; inset:0; z-index:1000000; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:14px; background:#0f172a; color:#e2e8f0; font-family:Inter,sans-serif; text-align:center; padding:24px;';
        const add = function (tag, text, css) { const el = doc.createElement(tag); el.textContent = text; el.style.cssText = css; box.appendChild(el); return el; };
        const button = function (id, text, first, go) {
            const b = add('button', text, 'min-height:44px; min-width:260px; padding:0 20px; border-radius:10px; font-weight:800; font-size:15px; cursor:pointer; ' + (first ? 'border:none; background:#0ea5e9; color:#0f172a;' : 'border:1px solid #334155; background:transparent; color:#e2e8f0;'));
            b.type = 'button'; b.id = id; b.onclick = go;
            if (first) b.dataset.first = '1';
        };
        add('h2', share ? tr('dg_share_title', sv() ? 'Länken gick inte att läsa' : 'The link could not be read') : missing ? tr('dg_missing_title', sv() ? 'Banan finns inte' : 'There is no such course') : tr('dg_failed_title', sv() ? 'Banan kunde inte laddas' : 'The course could not be loaded'), 'margin:0; font-size:24px;');
        add('p', (share ? tr('dg_share_text', sv() ? 'Delningslänken är trasig eller har blivit avklippt på vägen. Be om en ny länk. Inget på den här enheten har ändrats.' : 'The share link is damaged or was cut off on the way. Ask for a new link. Nothing on this device has changed.') : missing ? tr('dg_missing_text', sv() ? 'Ingen bana har koden {code}. Den kan ha tagits bort, eller så är länken fel.' : 'No course has the code {code}. It may have been deleted, or the link is wrong.')
            : tr('dg_failed_text', sv() ? 'Banan {code} gick inte att hämta. Kontrollera anslutningen och försök igen.' : 'The course {code} could not be fetched. Check your connection and try again.')).replace('{code}', code), 'margin:0 0 8px; max-width:420px; font-size:15px; line-height:1.5; color:#94a3b8;');
        if (!missing) button('course-load-retry', tr('dg_retry', sv() ? 'Försök igen' : 'Try again'), true, function () { root.location.reload(); });
        if (local) button('course-load-local', share ? tr('dg_open_own', sv() ? 'Öppna din egen bana' : 'Open your own course') : tr('dg_open_local', sv() ? 'Öppna kopian på den här enheten' : 'Open the copy on this device'), !!missing,
            function () { root.location.replace(share ? continueUrl(summary(local)) : resumeUrl(local.edit_code)); });
        button('course-load-back', tr('dg_to_courses', sv() ? 'Till banorna' : 'To the courses'), missing && !local, function () { root.location.href = editing ? 'build.html' : 'courses.html'; });
        doc.body.appendChild(box);
        const loader = doc.getElementById('global-loader');
        if (loader) loader.classList.add('hidden');
        const first = box.querySelector('[data-first]');
        if (first) first.focus();
    }

    root.DraftGuard = { showLoadError: showLoadError, atRisk: atRisk, courseAtRisk: courseAtRisk, allowServerCopy: allowServerCopy, allowShared: allowShared, dropCopy: dropCopy, hasWork: hasWork, summary: summary, ask: ask, allowNew: allowNew };
})(typeof window !== 'undefined' ? window : globalThis);
