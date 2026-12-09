# Living DC

A miniature Washington that runs on the real city's data. Built on Living Boston (MIT). The WebGL city and the feeds are one Node process. This project does not run on Vercel.

## How it runs

`server/src/main.ts` is a persistent Node server (default port 8787). It serves the built page, keeps a SQLite history (`data/living.db`), polls the feed adapters, and pushes updates over SSE (`/api/stream`). The page is a WebGL city baked from open data into quantized tiles. Vite on port 5173 is the development page and proxies `/api` to that server.

```sh
CITY=dc npm run dev          # page on :5173, server on :8787
CITY=dc npm start            # production server, after npm run build
```

Tiles are not in git. `cities/dc/tiles.env` pins the pack. `TILES_DIR` points the server at an unpacked pack. Metrorail train positions run when `WMATA_API_KEY` is set and are not stored. The `wmata-bus` registry stub stays off; Metrobus is a separate feed.

## Hard constraints

- No paid data. No Cityweft. No Google 3D Tiles.
- No data caches in the repo (`cityweft/`, `dc3d`, `.geo/`, `out/`, `web/public/`).
- Crime only as day-old aggregates. No 311 free text.
- MIT license, with the Living Boston notice, and the "Built on Living Boston" credit.

## Landmarks and tiles

Eight landmark meshes are injected into the 2024 I3S shell. Five come from OpenStreetMap (U.S. Capitol, Washington Monument, Lincoln Memorial, Jefferson Memorial, White House). Three come from CyberCity3D (Smithsonian Castle, Washington National Cathedral, Library of Congress Jefferson Building). Washington Union Station has no mesh and stays the shell: a headhouse and a barrel-vault trainshed. A finer station mesh is not in the free sources. The bake drops any generic shell whose footprint overlaps an injected mesh. On pack `fc30754c6b` the mid and far tiles are still flat windowed hulls, so the client keeps each named landmark's own mesh at every distance and paints it as plain stone. The Monument is drawn as a 169 m marble obelisk with an aluminium tip. The White House is the OpenStreetMap residence mesh (hipped roof, portico, colonnade, chimneys), seated on the lawn and painted white. It is not the CyberCity3D redaction-fill block. The National Cathedral stays the CyberCity3D mesh: it passes the cathedral gate (82.95 m, tapered top, 422 triangles), and there is no OSM cathedral target. The Reflecting Pool's water sits under the Mall in this pack, so the client lifts it onto the terrain. A landmark card uses the mesh base when the click hits that building, so the Cathedral ground is about 360 ft rather than 0. See `DECISIONS.md`. From the next bake, the Pentagon is a ninth OSM mesh (five rings around a five-acre courtyard, stood on the terrain). Where the survey stops at the District line, Overture footprints are extruded, so Arlington, Reagan National and Alexandria have buildings. Surveyed buildings take their materials from the use of the footprint under them, and DC's ground, water and grade come from `city.json` `look`.

The pinned tile pack is `fc30754c6b`. A rebake is a different checksum and is not this pin.
