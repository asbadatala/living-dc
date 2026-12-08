# Data sources (Living Washington DC)

Hand-maintained overview. Each stream fills in its section after PR1.

## Shell bake (stream a)

DCGIS Buildings 3D Scene 2024 (I3S), Geofabrik District of Columbia extract, Overture Maps, Terrarium DEM. Details in `bake/shell/` once implemented.

## OSM landmarks (stream b)

Landmark geometry from OpenStreetMap via the Geofabrik extract (no Overpass in CI).

## CC3D / Blended landmarks (stream c)

DC Office of Planning / CyberCity3D-era meshes or the CC BY 4.0 Blended layer — spike in c1 decides per landmark.

## Live feeds (stream d)

Capital Bikeshare GBFS, aircraft (adsb.lol default), weather, tide, river, crime aggregates, 311 counts. WMATA GTFS-RT deferred (registry stub only).

## Deploy (stream e)

Tiles as release assets; VPS + Cloudflare per `DEPLOY.md` when present.