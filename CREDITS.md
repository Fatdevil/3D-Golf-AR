# Credits

No third-party artwork is shipped right now. The grass textures `grass-tile.jpg` / `grass-tile-2.jpg` (and their credits) went with the layered 3D grass in 2026-12; they are in the git history if they are brought back.

## Code

`vendor/rapier/` is Rapier 0.19.3 (`@dimforge/rapier3d-compat`, https://rapier.rs), © Dimforge, under the Apache License 2.0 (`vendor/rapier/LICENSE`), unchanged. It moves the loose bricks in Klosskrossen.

## Map data

The real courses in `data/osm-courses/` (and the pages and plates made from them) are made from OpenStreetMap data: © OpenStreetMap contributors, available under the Open Database License (ODbL), https://www.openstreetmap.org/copyright. `valderrama.osm.gz` is the unchanged data as fetched; `valderrama.json` is derived from it by `tools/osm-course/import.js`.

The ground of those plates comes from the Terrain Tiles open dataset on AWS (Terrarium tiles, https://registry.opendata.aws/terrain-tiles/), made from SRTM, EU-DEM and other sources; `valderrama.dem.gz` is resampled from them. Its sources ask for attribution: see the dataset's attribution page (https://github.com/tilezen/joerd/blob/master/docs/attribution.md).
