# Data sources (Living DC)

Hand-maintained overview. Each stream fills in its section after PR1.

## Shell bake (stream a)

DCGIS Buildings 3D Scene 2024 (I3S), Geofabrik District of Columbia extract, Overture Maps, Terrarium DEM. Details in `bake/shell/` once implemented.

## OSM landmarks (stream b)

Landmark geometry from OpenStreetMap via the Geofabrik extract (no Overpass in CI).

## CC3D / Blended landmarks (stream c)

DC Office of Planning / CyberCity3D-era meshes or the CC BY 4.0 Blended layer — spike in c1 decides per landmark.

## Search

Washington Dulles International Airport (IAD / KIAD, 38.9445, -77.455803) is a search entry from [OurAirports](https://ourairports.com/data/), which publishes the coordinates as public domain. The pinned tile pack stops about 2 km outside the District, so the airfield itself is west of the baked frame. The hit is the airport; the camera stays inside the frame.

## Live feeds (stream d)

Capital Bikeshare GBFS, aircraft (adsb.lol default), weather, tide, river, crime aggregates, 311 counts. Metrobus is the WMATA bus GTFS-realtime feed. Metrorail trains use Train Positions, placed on the baked lines with Standard Routes and Track Circuits, when `WMATA_API_KEY` is set. Positions are not stored.

## Deploy (stream e)

Tiles as release assets; VPS + Cloudflare per `DEPLOY.md` when present.