/**
 * map-attribution.js: where a course's map came from, on screen while it is built and played.
 *
 * A plate built from OpenStreetMap (arcade-osm-import.js) carries its source: theme_data.mapSource = { kind: 'osm', course, osm,
 * heights } saved with it (arcade-save.js) and read back when it is opened (arcade-load.js, arcade_mobile.html). The OSM licence (ODbL)
 * asks for the credit wherever the data is shown, so a small line sits in the bottom right corner (where maps keep theirs, clear of the builder's panel): "Kartdata © OpenStreetMap-bidragsgivare"
 * with a link to openstreetmap.org/copyright, and the heights' source when the plate has real ground. Courses built by hand have none.
 */
(function (root) {
    'use strict';
    let src = null, el = null;

    function sv() { const l = (root.document && root.document.documentElement.lang) || 'sv'; return !/^en/i.test(l); }
    // what is kept with the course: plain short strings only (it is shown on every device that plays it)
    function clean(s) {
        if (!s || typeof s !== 'object' || s.kind !== 'osm') return null;
        const str = function (v, n) { return typeof v === 'string' ? v.replace(/[\u0000-\u001f<>]/g, '').slice(0, n) : undefined; };
        return { kind: 'osm', course: str(s.course, 120), osm: s.osm && /^(way|relation)$/.test(s.osm.type) && Number.isFinite(+s.osm.id) ? { type: s.osm.type, id: +s.osm.id } : undefined, heights: str(s.heights, 200), cover: str(s.cover, 120), planned: s.planned === true || undefined };
    }
    function text(s) {
        // a course drawn on the map has one source more, and the line must still be seen whole
        if (s.cover) return ['© OpenStreetMap' + (sv() ? '-bidragsgivare' : ' contributors') + ' (ODbL)', s.heights, s.cover].filter(Boolean).join(' · ');
        return (sv() ? 'Kartdata © OpenStreetMap-bidragsgivare' : 'Map data © OpenStreetMap contributors') + ' (ODbL)' +
            (s.heights ? (sv() ? ' · höjddata: ' : ' · heights: ') + s.heights : '');
    }
    function render() {
        const doc = root.document;
        if (!doc || !doc.body) return;
        if (!src) { if (el) { el.remove(); el = null; } return; }
        if (!el) {
            el = doc.createElement('div');
            el.id = 'map-attribution';
            el.style.cssText = 'position:fixed;right:6px;bottom:2px;z-index:9000;max-width:min(70vw,520px);font:11px/1.3 Inter,-apple-system,Segoe UI,sans-serif;' +
                'color:rgba(226,232,240,.85);background:rgba(15,23,42,.55);padding:2px 6px;border-radius:4px;pointer-events:auto;white-space:nowrap;overflow:hidden;text-overflow:ellipsis';
            doc.body.appendChild(el);
        }
        el.textContent = '';
        const a = doc.createElement('a');
        a.href = 'https://www.openstreetmap.org/copyright';
        a.target = '_blank';
        a.rel = 'noopener';
        a.style.cssText = 'color:inherit;text-decoration:underline';
        a.textContent = text(src);
        el.title = (src.course ? src.course + ': ' : '') + text(src);
        el.appendChild(a);
    }
    function set(s) {
        src = clean(s);
        root._mapSource = src || undefined;   // saved with the course (arcade-save.js theme_data.mapSource)
        if (root.document && root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', render, { once: true });
        else render();
        return src;
    }

    root.MapAttribution = { set: set, get: function () { return src; }, clean: clean, text: text };
})(typeof window !== 'undefined' ? window : globalThis);
