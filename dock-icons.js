// Line icons for the emoji in the builder's dock and its hint box. The dock's panels and the Studios write their labels with emoji
// (in the HTML and in the text the scripts set as they run); here each known emoji becomes a line icon in the rail's style
// (currentColor, so it follows the button's state), and the coloured status dots become real dots. An emoji that is not in the
// table (a biome's palm or cactus, say) is left as it is, and so is everything inside data-keep-emoji (the flower kinds, whose colour
// is the point). Selects, inputs and text areas are never touched.
(function (root) {
    'use strict';
    const P = {
        '❌': '<path d="M18 6 6 18M6 6l12 12"/>',
        '✖': '<path d="M18 6 6 18M6 6l12 12"/>',
        '⚙': '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
        '📐': '<path d="M4 20V4l16 16z"/><path d="M8 16v-4l4 4z"/>',
        '🌊': '<path d="M2 8c2-2 4-2 6 0s4 2 6 0 4-2 6 0"/><path d="M2 14c2-2 4-2 6 0s4 2 6 0 4-2 6 0"/><path d="M2 20c2-2 4-2 6 0s4 2 6 0 4-2 6 0"/>',
        '🗑': '<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M6 6l1 14h10l1-14"/><path d="M10 11v6M14 11v6"/>',
        '🌲': '<path d="M12 3 6.5 11H9l-4 6h14l-4-6h2.5z"/><path d="M12 17v4"/>',
        '🌳': '<circle cx="12" cy="9" r="6"/><path d="M12 15v6"/><path d="M9 21h6"/>',
        '✨': '<path d="M12 3v4M12 17v4M3 12h4M17 12h4"/><path d="m6 6 2.5 2.5M15.5 15.5 18 18M18 6l-2.5 2.5M8.5 15.5 6 18"/>',
        '⛰': '<path d="m3 20 6-11 4 6 3-4 5 9z"/>',
        '🏔': '<path d="m3 20 6-11 4 6 3-4 5 9z"/><path d="m7.5 12 1.5-3 1.5 2"/>',
        '💧': '<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/>',
        '⛳': '<path d="M7 20V4"/><path d="m7 4 9 3.5L7 11"/><ellipse cx="12" cy="20" rx="8" ry="1.8"/>',
        '💡': '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/>',
        '✏': '<path d="M17 3l4 4L8 20H4v-4z"/><path d="m14 6 4 4"/>',
        '🏖': '<path d="M3 15c2-3 5-4 9-4s7 1 9 4c-2 3-5 4-9 4s-7-1-9-4z"/><path d="M8 15h.01M12 14h.01M16 15h.01"/>',
        '🎯': '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
        '🌫': '<path d="M4 8h16M3 12h18M5 16h14M7 20h10"/>',
        '🌿': '<path d="M5 20c0-7 5-12 14-13-1 9-6 13-12 13"/><path d="M5 20l8-8"/>',
        '🧱': '<rect x="3" y="12" width="8" height="8" rx="1"/><rect x="13" y="12" width="8" height="8" rx="1"/><rect x="8" y="4" width="8" height="8" rx="1"/>',
        '🪨': '<path d="M3 18 6.5 10l5.5-3.5 6 3.5 3 8z"/><path d="m6.5 10 3.5 4 4-2"/>',
        '🎨': '<path d="M12 3a9 9 0 1 0 0 18c1.1 0 2-.9 2-2 0-1-1-1.6-1-2.6 0-1.1.9-2 2-2h2.4A4.6 4.6 0 0 0 21 9.8C21 6 17 3 12 3z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10" cy="7" r="1"/><circle cx="15" cy="7" r="1"/>',
        '⚡': '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
        '⛅': '<circle cx="9" cy="8" r="3"/><path d="M8 19a4 4 0 0 1 .5-8 5 5 0 0 1 9.6 1.5A3.3 3.3 0 0 1 17.5 19z"/>',
        '☀': '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
        '🔄': '<path d="M21 12a9 9 0 0 1-15.5 6.2L3 16"/><path d="M3 12a9 9 0 0 1 15.5-6.2L21 8"/><path d="M21 3v5h-5M3 21v-5h5"/>',
        '🎲': '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8" cy="8" r="1"/><circle cx="16" cy="8" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="8" cy="16" r="1"/><circle cx="16" cy="16" r="1"/>',
        '➕': '<path d="M12 5v14M5 12h14"/>',
        '🖌': '<path d="M18 3 9 12l3 3 9-9z"/><path d="M9 12c-3 0-5 2-5 5 0 1.5-1 2.5-2 3 4 1 8 0 10-5"/>',
        '🖱': '<rect x="6" y="3" width="12" height="18" rx="6"/><path d="M12 7v4"/>',
        '⬆': '<path d="M12 19V5"/><path d="m6 11 6-6 6 6"/>',
        '⬇': '<path d="M12 5v14"/><path d="m6 13 6 6 6-6"/>',
        '🔀': '<path d="M16 3h5v5"/><path d="M4 20 21 3"/><path d="M21 16v5h-5"/><path d="m15 15 6 6"/><path d="M4 4l5 5"/>',
        '🗺': '<path d="M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3z"/><path d="M9 3v15M15 6v15"/>',
        '🏌': '<path d="M6 21c0-5 6-7 6-11s-3-5-3-7"/><path d="M14 21c0-5 6-7 6-11s-3-5-3-7"/>',
        '🟦': '<rect x="4" y="11" width="16" height="7" rx="2"/><path d="M12 11V5"/><circle cx="12" cy="4" r="1"/>',
        '🚜': '<path d="M3 17h18"/><path d="M5 17V9h8l3 4h3v4"/><circle cx="8" cy="17" r="2.5"/><circle cx="17" cy="17" r="1.5"/>',
        '👁': '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
        '📏': '<path d="M3 17 17 3l4 4L7 21z"/><path d="m7 13 2 2M10 10l2 2M13 7l2 2"/>',
        '🔧': '<path d="M14.7 6.3a4 4 0 0 0 5 5L22 14l-8 8-2.3-2.3a4 4 0 0 0-5-5L2 10l8-8z"/>',
        '📍': '<path d="M12 21s7-6.3 7-12a7 7 0 0 0-14 0c0 5.7 7 12 7 12z"/><circle cx="12" cy="9" r="2.5"/>',
        '🧹': '<path d="M19 3 11 11"/><path d="M11 11c-3 0-7 2-8 10 6-1 9-4 10-7z"/>',
        '💾': '<path d="M5 3h11l4 4v14H5z"/><path d="M8 3v6h8V3M8 21v-7h8v7"/>',
        '🪞': '<ellipse cx="12" cy="10" rx="6" ry="7"/><path d="M12 17v4M9 21h6"/><path d="m9.5 7.5 2-2M9 11l4-4"/>',
        '🍂': '<path d="M5 20c0-7 5-12 14-13-1 9-6 13-12 13"/><path d="M5 20l8-8"/>',
        '🌅': '<path d="M3 18h18"/><path d="M7 18a5 5 0 0 1 10 0"/><path d="M12 6v3M5.6 10.6l1.4 1.4M18.4 10.6 17 12M3 21h18"/>',
        '🌇': '<path d="M3 20h18"/><path d="M7 20a5 5 0 0 1 10 0"/><path d="M12 9V4M9.5 6.5 12 9l2.5-2.5"/>',
        '🌙': '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
        '🌾': '<path d="M12 21V7"/><path d="M12 11c-2-1-3-3-3-5 2 1 3 3 3 5zM12 11c2-1 3-3 3-5-2 1-3 3-3 5zM12 16c-2-1-3-3-3-5 2 1 3 3 3 5zM12 16c2-1 3-3 3-5-2 1-3 3-3 5z"/>',
        '🏜': '<path d="M2 19c3-4 6-5 10-3s7 1 10-2"/><path d="M2 15c3-3 5-4 8-3"/><circle cx="17" cy="6" r="2.5"/>',
        '🌬': '<path d="M3 8h11a3 3 0 1 0-3-3"/><path d="M3 12h16a3 3 0 1 1-3 3"/><path d="M3 16h7"/>',
        '🔨': '<path d="m14 6 4 4"/><path d="M5 21 15 11"/><path d="M12 4l3-1 6 6-1 3-2 1-7-7z"/>',
        '🧽': '<rect x="3" y="8" width="18" height="10" rx="3"/><path d="M7 12h.01M11 14h.01M15 12h.01M17 15h.01"/>',
        '📉': '<path d="M3 3v18h18"/><path d="m7 8 4 4 3-2 5 6"/>',
        '📊': '<path d="M3 21h18"/><path d="M6 17v-5M11 17V7M16 17v-8"/>',
        '⬅': '<path d="M19 12H5"/><path d="m11 6-6 6 6 6"/>',
        '↩': '<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>',
        '🚩': '<path d="M5 21V4"/><path d="M5 4h11l-2 4 2 4H5"/>',
        'ℹ': '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
        '✔': '<path d="m5 12 5 5 9-10"/>',
        '✅': '<rect x="3" y="3" width="18" height="18" rx="4"/><path d="m8 12 3 3 5-6"/>',
        '⚠': '<path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17h.01"/>',
        '〰': '<path d="M2 12c2-3 4-3 6 0s4 3 6 0 4-3 6 0"/>',
        '🌦': '<circle cx="8" cy="7" r="2.5"/><path d="M7 16a4 4 0 0 1 .5-8 5 5 0 0 1 9.6 1.5A3.3 3.3 0 0 1 16.5 16z"/><path d="m9 19-1 2M13 19l-1 2"/>',
        '🗓': '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
        '🌍': '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a14 14 0 0 1 0 18 14 14 0 0 1 0-18"/>',
        '🚧': '<rect x="3" y="7" width="18" height="7" rx="1"/><path d="m7 7-4 7M13 7l-4 7M19 7l-4 7"/><path d="M6 14v6M18 14v6"/>',
        '🌋': '<path d="m3 20 6-10h6l6 10z"/><path d="M10 10 9 5M14 10l1-5M12 9V3"/>',
        '🌕': '<circle cx="12" cy="12" r="8"/><circle cx="9.5" cy="10" r="1.5"/><circle cx="14.5" cy="14.5" r="1"/>',
        '🌈': '<path d="M3 18a9 9 0 0 1 18 0"/><path d="M7 18a5 5 0 0 1 10 0"/>',
        '🚀': '<path d="M5 19c0-3 1-5 3-6l3 3c-1 2-3 3-6 3z"/><path d="M9 13c2-6 6-9 12-10-1 6-4 10-10 12z"/><circle cx="15" cy="9" r="1.5"/>',
        '⛏': '<path d="M14 10 4 20"/><path d="M5 7c4-3 9-3 13 0M16 4c3 4 3 9 0 13"/>',
        '💠': '<path d="m12 3 9 9-9 9-9-9z"/><path d="m12 8 4 4-4 4-4-4z"/>',
        '🌼': '<circle cx="12" cy="10" r="2"/><path d="M12 4a2 2 0 0 1 0 4M12 12a2 2 0 0 1 0 4M6 10a2 2 0 0 1 4 0M14 10a2 2 0 0 1 4 0"/><path d="M12 16v5"/>'
    };
    const DOTS = { '🟢': '#22c55e', '🟡': '#facc15', '🟠': '#f97316', '🔴': '#ef4444', '🔵': '#3b82f6', '🟣': '#a855f7', '⚪': '#e2e8f0', '⚫': '#0f172a' };
    const keys = Object.keys(P).concat(Object.keys(DOTS)).sort(function (a, b) { return b.length - a.length; });
    const RE = new RegExp('(' + keys.map(function (k) { return k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }).join('|') + ')\\uFE0F?', 'gu');
    const SKIP = { SELECT: 1, OPTION: 1, TEXTAREA: 1, INPUT: 1, SCRIPT: 1, STYLE: 1 };

    function iconFor(k) {
        if (DOTS[k]) {
            const d = document.createElement('span');
            d.className = 'dock-dot';
            d.style.background = DOTS[k];
            d.setAttribute('aria-hidden', 'true');
            return d;
        }
        const span = document.createElement('span');
        span.className = 'dock-ico';
        span.setAttribute('aria-hidden', 'true');
        span.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + P[k] + '</svg>';
        return span;
    }
    function skipped(node) {
        for (let n = node.parentNode; n && n.nodeType === 1; n = n.parentNode) {
            if (SKIP[n.tagName] || n.namespaceURI === 'http://www.w3.org/2000/svg' || n.classList.contains('dock-ico') || n.hasAttribute('data-keep-emoji')) return true;
        }
        return false;
    }
    function fixText(t) {
        const s = t.nodeValue;
        RE.lastIndex = 0;
        if (!s || !RE.test(s) || skipped(t)) return;
        RE.lastIndex = 0;
        const frag = document.createDocumentFragment();
        let last = 0, m;
        while ((m = RE.exec(s))) {
            if (m.index > last) frag.appendChild(document.createTextNode(s.slice(last, m.index)));
            frag.appendChild(iconFor(m[1]));
            last = m.index + m[0].length;
        }
        if (last < s.length) frag.appendChild(document.createTextNode(s.slice(last)));
        t.parentNode.replaceChild(frag, t);
    }
    function fixTree(node) {
        if (!node) return;
        if (node.nodeType === 3) { fixText(node); return; }
        if (node.nodeType !== 1 || SKIP[node.tagName]) return;
        const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT, null);
        const texts = [];
        while (walker.nextNode()) texts.push(walker.currentNode);
        texts.forEach(fixText);
    }

    // the dock and the hint box, now and whenever their text changes
    const ROOTS = ['builder-dock-scroll', 'tool-hints', 'graphics-panel'];
    let pending = new Set(), queued = false;
    function flush() {
        queued = false;
        const list = Array.from(pending);
        pending = new Set();
        list.forEach(function (n) { if (n.isConnected) fixTree(n); });
    }
    function start() {
        ROOTS.forEach(function (id) {
            const el = document.getElementById(id);
            if (!el) return;
            fixTree(el);
            new MutationObserver(function (muts) {
                muts.forEach(function (m) {
                    if (m.type === 'characterData') pending.add(m.target);
                    else m.addedNodes.forEach(function (n) { pending.add(n); });
                });
                if (!queued && pending.size) { queued = true; Promise.resolve().then(flush); }
            }).observe(el, { childList: true, characterData: true, subtree: true });
        });
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();

    root.DockIcons = { fix: fixTree, known: function () { return keys.slice(); } };
})(typeof window !== 'undefined' ? window : globalThis);
