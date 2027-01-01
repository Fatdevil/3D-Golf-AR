# Credits

No third-party artwork is shipped right now. The grass textures `grass-tile.jpg` / `grass-tile-2.jpg` (and their credits) went with the layered 3D grass in 2026-12; they are in the git history if they are brought back.

## Code

`vendor/rapier/` is Rapier 0.19.3 (`@dimforge/rapier3d-compat`, https://rapier.rs), © Dimforge, under the Apache License 2.0 (`vendor/rapier/LICENSE`), unchanged. It moves the loose bricks in Klosskrossen.

## Map data

The real courses in `data/osm-courses/` (and the pages and plates made from them) are made from OpenStreetMap data: © OpenStreetMap contributors, available under the Open Database License (ODbL), https://www.openstreetmap.org/copyright. `valderrama.osm.gz` is the unchanged data as fetched; `valderrama.json` is derived from it by `tools/osm-course/import.js`.

The ground of those plates comes from the Terrain Tiles open dataset on AWS (Terrarium tiles, https://registry.opendata.aws/terrain-tiles/), made from SRTM, EU-DEM and other sources; `valderrama.dem.gz` is resampled from them. Its sources ask for attribution: see the dataset's attribution page (https://github.com/tilezen/joerd/blob/master/docs/attribution.md).

The climate that decides what grows on a course drawn on the map (`data/world/climate.gz`): Köppen-Geiger climate map by Rubel, Brugger, Haslinger and Auer, *The climate of the European Alps: Shift of very high resolution Köppen-Geiger climate zones 1800–2100*, Meteorologische Zeitschrift 26 (2017), 115–125, as it comes in [kgcpy](https://pypi.org/project/kgcpy/) (BSD-3-Clause, © 2022 CWRU SDLE Lab; its licence is in `data/world/climate-LICENSE.txt`), made coarser by `tools/world-map/climate.py`.

The world map (`world_map.html`): map © OpenStreetMap contributors (ODbL) as vector tiles by [Protomaps](https://protomaps.com), drawn with [MapLibre GL JS](https://maplibre.org) (BSD-3-Clause). Water and houses cut by the edges of the map's tiles are joined with [polygon-clipping](https://github.com/mfogel/polygon-clipping) (MIT). Place names (`data/world/places.tsv.gz`, changed: chosen and shortened) from [GeoNames](https://www.geonames.org), CC BY 4.0. Land types: © ESA WorldCover project / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium, CC BY 4.0. Heights: produced using Copernicus WorldDEM-30 © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018 provided under COPERNICUS by the European Union and ESA; all rights reserved. The heights of a saved area come from the Terrain Tiles open dataset on AWS, whose sources ask for attribution: https://github.com/tilezen/joerd/blob/master/docs/attribution.md.
