// How the world map is painted (world_map.html): the game's own greens, water and sand on the tiles of the Protomaps basemap (OpenStreetMap).
(function (root) {
    'use strict';
    root.worldMapStyle = function (lang, origin) {
        const name = ['coalesce', ['get', 'name:' + lang], ['get', 'name']], kind = ['get', 'kind'], z = function () { return ['interpolate', ['exponential', 1.6], ['zoom']].concat([].slice.call(arguments)); };
        const area = function (id, layer, color, more) { return Object.assign({ id: id, type: 'fill', source: 'map', 'source-layer': layer, paint: { 'fill-color': color, 'fill-antialias': false } }, more); };
        const road = function (id, filter, color, width, from) { return { id: id, type: 'line', source: 'map', 'source-layer': 'roads', minzoom: from, filter: filter, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': color, 'line-width': width } }; };
        const text = function (id, layer, filter, size, color, halo, more) { return Object.assign({ id: id, type: 'symbol', source: 'map', 'source-layer': layer, filter: filter, layout: { 'text-field': name, 'text-font': ['Familjen Grotesk'], 'text-size': size, 'text-max-width': 8, 'text-padding': 4 }, paint: { 'text-color': color, 'text-halo-color': halo, 'text-halo-width': 1.4 } }, more); };
        const is = function () { return ['match', kind, [].slice.call(arguments), true, false]; };
        const WOODS = '#8dba75', GRASS = '#c4db97', LAND = '#d3e2ad', WATER = '#86c4dc', EDGE = '#b59f74';
        return {
            version: 8,
            sources: { map: { type: 'vector', tiles: [origin + '/api/world/tiles/{z}/{x}/{y}'], minzoom: 0, maxzoom: 15, attribution: '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a>, <a href="https://protomaps.com" target="_blank" rel="noopener">Protomaps</a>' } },
            layers: [
                { id: 'sea', type: 'background', paint: { 'background-color': WATER } },
                area('land', 'earth', LAND),
                area('cover', 'landcover', ['match', kind, 'forest', WOODS, 'glacier', '#f7fafa', 'barren', '#e6d8b0', 'farmland', '#dcdc9c', 'urban_area', '#dccfb6', 'scrub', '#b9cf8a', GRASS], { maxzoom: 8 }),
                area('ground', 'landuse', ['match', kind, ['forest', 'wood'], WOODS, ['farmland', 'orchard', 'farmyard'], '#e0dda0', ['grass', 'grassland', 'meadow', 'park', 'recreation_ground', 'village_green'], GRASS, 'golf_course', '#a5d66f', ['scrub', 'heath'], '#b7cc86', 'wetland', '#a9cbae',
                    ['sand', 'beach'], '#f0deaa', ['bare_rock', 'scree'], '#cdc6b2', 'glacier', '#f7fafa', ['residential', 'commercial', 'industrial', 'school', 'hospital', 'railway'], '#dccfb6', 'rgba(0,0,0,0)']),
                area('water', 'water', WATER, { filter: ['==', ['geometry-type'], 'Polygon'] }),
                { id: 'streams', type: 'line', source: 'map', 'source-layer': 'water', minzoom: 9, filter: is('river', 'stream', 'canal'), paint: { 'line-color': WATER, 'line-width': z(9, 0.6, 15, 3) } },
                road('paths', is('path', 'other'), EDGE, z(12, 0.5, 16, 1.6), 13),
                road('small-edge', is('minor_road'), EDGE, z(11, 0.6, 14, 3, 17, 13), 11), road('small', is('minor_road'), '#fbf7e8', z(11, 0.2, 14, 1.8, 17, 11), 12),
                road('large-edge', is('highway', 'major_road'), EDGE, z(6, 0.8, 10, 2, 14, 6.5, 17, 18), 6), road('large', is('highway', 'major_road'), '#fff3cd', z(6, 0.3, 10, 1.1, 14, 4.8, 17, 15), 7),
                road('rail', is('rail'), '#8d8672', z(9, 0.5, 15, 1.6), 10),
                area('houses', 'buildings', '#c89a80', { minzoom: 13 }),
                { id: 'borders', type: 'line', source: 'map', 'source-layer': 'boundaries', filter: is('country'), paint: { 'line-color': '#7b6f8c', 'line-width': z(2, 0.7, 8, 1.8), 'line-dasharray': [3, 2] } },
                text('water-names', 'water', ['==', ['geometry-type'], 'Point'], 13, '#1f5f7c', '#d5edf5'),
                text('villages', 'places', ['all', is('locality', 'neighbourhood', 'macrohood'), ['!', ['in', ['get', 'kind_detail'], ['literal', ['city', 'town']]]]], z(9, 12, 15, 16), '#2b4534', '#eef5dc', { minzoom: 9 }),
                text('towns', 'places', ['all', is('locality'), ['in', ['get', 'kind_detail'], ['literal', ['city', 'town']]]], z(3, 12, 8, 15, 14, 21), '#1b3325', '#f2f7e2', { minzoom: 3 }),
                text('countries', 'places', is('country'), z(1, 12, 6, 19), '#4a3f5c', '#f2f7e2', { maxzoom: 7 })
            ]
        };
    };
})(window);
