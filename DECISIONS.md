# Living DC — decisions

These override generic plan text where they differ. Source: Ankit, Dec 8, 2026.

- **Repo:** public [asbadatala/living-dc](https://github.com/asbadatala/living-dc). Every PR targets `main` on this repo, never upstream [RealMithrandir/living-boston](https://github.com/RealMithrandir/living-boston).
- **Upstream:** engine changes stay generic and outside `cities/dc/` so they can merge to Living Boston later. DC-specific code stays under `cities/dc/`.
- **Timeline:** ship the full DC port in one push (Dec 8, 2026); usage overage approved.
- **WMATA:** Metrobus runs from the WMATA bus GTFS-RT feed when `WMATA_API_KEY` is set. Metrorail Train Positions use the same key and sit on the baked lines; they are not stored. The `wmata-bus` registry stub stays off.
- **Metrobus stop names:** Next-stop labels for Metrobus use stop ids from trip updates. Human-readable names come from WMATA’s unofficial **metropulse.wmata.com** `stop-routes` JSON, fetched once a day via the public session endpoint (no API key). That directory is not part of GTFS, may change without notice, and is a **known risk** for label accuracy.
- **Data terms:** free, non-commercial hobby project. Use adsb.fi and AIS patterns like Boston where terms allow display with attribution; do not drop features on strict readings unless legally necessary.
- **Hard limits:** no paid data (no Cityweft, no Google 3D Tiles). Never commit `cityweft/` or `dc3d` caches. Crime as day-old aggregates only. No 311 free text.
- **License and credit:** keep MIT with Philip's notice plus Ankit's copyright line; README credits "Built on Living Boston".
- **Commits:** author `asbadatala <ankitbadatala2019@gmail.com>` only. No strategy.com or mstr emails.
- **UI:** engine panel UI unchanged for V1.
- **Screenshots:** none unless Ankit approves; verify with numeric and headless checks.

## Landmark mesh sources (integration a3, Dec 8, 2026)

The numeric gate in `cities/dc/bake/landmark_decision.py` chooses between OSM and CC3D only for the U.S. Capitol and the Washington Monument, where both streams emit a mesh. It scores bbox error against published dimensions and a light volume plausibility term. The picked source and the candidate metrics are written to `cities/dc/bake/landmarks.json` and mirrored at `cities/dc/landmarks.json`.

Integrated bake (a3) results:

| Landmark | Picked | OSM score | CC3D score | Notes |
|----------|--------|-----------|------------|-------|
| U.S. Capitol | **osm** | 0.3501 | 0.4828 | OSM height 87.78 m, footprint 26,766 m², bbox 137.8 × 265.0 m vs CC3D 72.79 m and 14,894 m². |
| Washington Monument | **osm** | 0.1622 | 0.1701 | OSM 169.16 m (555 ft) and 380 m² footprint vs CC3D 168.90 m and 356 m². |

All other landmarks use the only mesh available (OSM for Lincoln, Jefferson, White House; CC3D for Castle, National Cathedral, LOC). Union Station stays shell-only until an OSM mesh lands. White House CC3D redaction fill remains off (`CC3D_REDACTION_FILL` unset).

The hard limits above stay standing for this landmark pass: no paid data (no Cityweft, no Google 3D Tiles), no data caches in the repo, crime only as day-old aggregates, no 311 free text, MIT with the Living Boston credit, WMATA off.

## Metrorail positions (Dec 9, 2026)

Train Positions, Standard Routes, and Track Circuits place each train on the six baked lines. The feed runs only when `WMATA_API_KEY` is set, shares a call budget with Metrobus, and does not write positions into replay history. Non-revenue trains (no line, or line NO) are omitted. The vehicle card is the shared one, with a line dot, a station name, the car count, and the next station when the circuit order provides it.

DC does not bake building records (`r/` is absent from the tile pack). A 404 on `/city/r/meta.json` is expected and harmless: the client only asks when a building is picked, then shows no record card.

## National Cathedral stays CyberCity3D (Dec 8, 2026)

The office-complex reading was an I3S shell left beside the mesh, drawn with the window-grid shader. The CC3D mesh itself is the cathedral.

Checked against `cities/dc/landmarks.json` and the offline fixture `cities/dc/tests/fixtures/cc3d/national-cathedral.i3s.gz`: 279 vertices, 422 triangles, height 82.95 m, footprint 7,629 m², bbox 147.7 × 140.9 m, tip about 22 m. `passes("cathedral")` accepts that shape. A slab with the same height and footprint fails the gate, because the tip must stay under 40 m and under 0.35 of the long side. `landmarks_osm` has no cathedral target, so there is no OSM mesh to switch to. Source stays `cc3d`.

## Landmark massing on the pinned pack (Dec 8, 2026)

Pack `fc30754c6b` stores the real landmark meshes in the near tiles and a flat convex-hull extrusion, with the window shader, in the mid and far tiles. At a Mall camera that distance is what you see, so the Monument reads as a windowed tower and the White House as a low mark. The client keeps the full mesh for every named landmark in `city.json` `models`, at any distance.

The near Monument mesh is the notched OSM footprint (about 28 m by 17 m at the ground) with a window grid, not a square obelisk. It is replaced with a hand-built shaft: 16.802 m at the base, 10.503 m at 152.4 m, pyramidion to 169.164 m, marble, with the top 1.7 m aluminium. The label stays on that mesh.

The near White House mesh is the OpenStreetMap residence from `landmarks_osm` (hipped and gabled roofs, the portico, the west colonnade, columns and chimneys to 23 m). It is not the CyberCity3D redaction-fill block, which stays off unless `CC3D_REDACTION_FILL=1`. The mesh is built from zero and the lawn is about 17 m above that origin, so the client seats those vertices on the terrain and paints them white. It does not replace them with a flat box. Credit stays OpenStreetMap contributors. The Monument is seated the same way: the Mall there is about 12 m, and the shaft is 169 m above that.

The far tiles still draw the old windowed hull, and the Monument's hull sits just outside the far tile's cell mask, so the mask never hid it. While a named landmark's own mesh is on screen, far fragments inside that model's footprint are dropped.

The Capitol, Lincoln Memorial, Jefferson Memorial, Smithsonian Castle, National Cathedral, and Library of Congress keep their own meshes. Those shapes are already the buildings (dome, colonnade, round drum, castle towers, cathedral towers, Jefferson dome). They lose the window grid and they stay at full detail past the mid-LOD swap.

Union Station stays the 2024 shell. That shell is a headhouse and a barrel-vault trainshed, not a blank slab. The OSM builder has no Union Station target and the CC3D pass did not emit one. A finer mesh would be a paid model (Cityweft or Google 3D Tiles), which this project does not use.

The Reflecting Pool is already a water mesh in pack `fc30754c6b`, between the Lincoln Memorial and the World War II Memorial (east −1150 to −420, north −50 to 6). Every vertex sits under the Mall, about 1.6 m against ground near 2.4 m, so the tan land is what draws. The client lifts those vertices to just above the terrain. That is not a rebake.

A click on a slug name takes the model card, and that card forced the ground to 0. It now uses the mesh base when the click hits that landmark. The Cathedral base is 110.5 m, 363 ft, which is the "about 360 ft" ground. The Castle base is 7.3 m, 24 ft. A click that misses the mesh uses the terrain height at the model point, which is the same hill and is not sea level.

## Buildings across the river, materials and colour (Dec 8, 2026)

Pack `fc30754c6b` has no buildings at Reagan National, Crystal City, Old Town Alexandria or the Pentagon. The bake drew the DC 2024 I3S survey where it existed and dropped every Overture footprint, and the survey stops at the District line. `tools/bake/audit.py` on that pack, with the places in `cities/dc/audit.json`, counts 0 records within 500 m of each.

- **Fill.** The bake now also extrudes each Overture footprint that stands at least 30 m (`bake.json` `surveyGap`) from every surveyed hull. The test is one pass over the whole city, not per tile, so a footprint at a tile edge still sees the next tile's meshes. A footprint inside DC lies under or beside a surveyed building and is left out, so DC keeps its count. Overture release 2026-11-18.0 holds 33, 46, 98 and 1,641 footprints within 500 m of the Pentagon, DCA, Crystal City and Old Town. "Hundreds" at the first three is not in the free data. The audit targets are what the data can give.
- **Pentagon.** A new OSM landmark target, built from the clipped region extract because it is in Virginia. OSM has one multipolygon (relation 89605: 23 m, an outer ring, 42 inner rings) and 20 roof-ridge parts. The builder used to drop an outline that has parts, which left only the ridges, so `overrides/osm/pentagon.json` sets `keep_anchor`. Mesh from the fixture: five sides of 281 m, a 19,787 m² courtyard (about five acres), 23 m walls, ridges to 25 m, limestone. OSM meshes are modelled from zero, and the Pentagon sits on about 12 m of ground, so `bake.json` `seat` stands it on the terrain. Surveyed and CyberCity3D meshes are never lowered.
- **DCA.** Terminal 1, Terminal 2, National Hall and both garages are OSM buildings with no height. They come in through the fill, at the heights given in `bake.json` `landmarks` (18 m for the terminals, 16 m for the garages, 12 m for the General Aviation hangar). Taxilanes are now painted as taxiways. Runways, taxiways, apron and aerodrome were already in the ground tiles. The Places view is moved to frame the terminals.
- **Materials.** Surveyed meshes went through `stone if taller than 18 m else concrete`, which gave 88.9% concrete and 11.1% stone. They now go through the same `style()` as footprints, using the use, name and area of the Overture or OSM footprint under them. DC's mixes in `bake.json` `style` lean to brick rowhouses and to stone, modern and glass offices. A city without `style` gets exactly the old rules; `cities/dc/tests/bake/test_blend.py` checks that against the old code.
- **Colour.** `city.json` `look` is new and optional. DC's parks and woods are greener, the river is teal (ground `#3f8a8c`, water body `#4b807d` to `#22545b`), and paths are lighter. The grade is a little warmer, 12% more saturated by day, and the distance haze is three quarters as thick. Boston and Seattle have no `look`, so they draw as before.
- **Trees.** OSM `natural=tree_row` lines now place a tree every 9 m. DC's canopy scatter is denser in woods, parks, reserves and cemeteries, and a tile may hold 4,500 trees.
- **Not done.** No isometric view: it is a stylistic option. No runway lights, and no painted markings beyond what the ground shader already draws. No click-a-flight zoom. This needs one rebake and one `tiles.env` update.

## Feeds that work anywhere move to the engine (Dec 8, 2026)

DC loaded 21 feeds against Boston's 166. Only 11 were engine feeds; the rest were written for Boston in `cities/boston/adapters/`. 41 of Boston's feeds needed only Boston's box, airport, state or counties swapped for the city's own, so they now live in `server/src/adapters/` with their records in `registry/engine.json`. DC loads 62 feeds, Seattle 55, and Boston keeps all 166.

- **Where each city is.** Bounds, centre, airport and time zone already came from `city.json`. New optional `city.json` `areas` gives states, county FIPS, coast words, the climate-record area and the AirNow reporting area. A feed whose setting is missing stays empty, so a city never shows another place's data.
- **Boston is unchanged.** Its `areas` reproduce the values the feeds hard-coded: MA, Essex, Middlesex, Norfolk and Suffolk, "New England" and "Maine", `BOSthr 9`, Boston Metro. The lightning box centred on Boston is the old box to the hundredth of a degree. One Boston-only env key was renamed, `logan` to `airportStatus`; nothing read it.
- **Stayed with Boston.** Campus BGP (named universities), EPA RadNet (a named Boston monitor), MassDOT work zones (a Massachusetts account), the harbour tide, currents, buoys and NERACOOS, MWRA, the Charles River flag, right-whale zones and every Boston, Cambridge and Somerville city dataset.
- **Checked live as DC.** Every keyless moved feed was polled once with `CITY=dc`. Results: 13 USGS gauges, 3 airport weather stations, 22 rain gauges, 214 EV sites, 5 seismographs, 3 weather balloons, 5 data centres, 6 flight restrictions, 7 phenology sites, 11 OpenStreetMap edits; the rest answered with nothing current. ODIN reported its own data as stale for Boston and DC alike. PhenoCam has no active camera inside DC's bounds.
- `tests/shared-feeds.test.ts` keeps every engine feed with an engine record and keeps Boston's values out of shared code.

## Venues and events for DC (Dec 9, 2026)

The event feeds and the venue list were Boston's own. Two problems blocked DC:
- **No venue list.** DC had none.
- **Snapping bug.** The matcher snapped any listing that named a known venue onto that venue's point, so a DC event matching a Boston alias would have been moved to Boston and dropped.

- `server/src/adapters/culture/_venues.ts` and `_events.ts` are shared. The list comes from `cities/<id>/venues.json`, and a city without the file has no venues.
  - **Boston:** its 136 rows, town codes and `mass ave` abbreviation moved to `cities/boston/venues.json` unchanged. 748 probes over every alias and address give identical matches before and after.
- **Snapping fix.** A listing snaps to a venue only if the venue is inside the city's bounds, and only if the listing's own point (when it has one) is within 2 km of it.
- **Shared feeds.**
  - Ticketmaster, SeatGeek and PredictHQ ask about the city's centre with `city.json` `events.radiusMi` (Boston keeps 15).
  - The NPS calendar asks for `events.npsParks`. DC lists 15 parks, each checked against the NPS API.
  - The league feeds stay Boston-only, because of their terms.
- **DC's 53 venues** (`cities/dc/venues.json`) are each placed on its OSM feature by `cities/dc/tools/venues_from_osm.py`. The Smithsonian Castle is mapped only as a relation, so it takes the surveyed landmark point. Capacities are approximate published figures and set the size of each light beam. Strathmore and EagleBank Arena are outside the bounds; they are kept for matching but never drawn.
- **Layers.** DC now offers Venues, Games & matches, Concerts & shows, and Culture. The venue points need no key. The events need `TICKETMASTER_API_KEY` and `NPS_API_KEY`.

## Road speeds as glowing ribbons (Dec 9, 2026)

The TomTom and HERE flow feeds are shared (see "Feeds that work anywhere"), but DC listed "speed" in `omitLayers`, so it drew no speeds even with a key. Speeds were also 1-pixel GL lines floating 2.5 m above the ground, hard to see at the 20° lens.

- DC now offers "Observed road speeds". The row stays hidden while it has no data, until `TOMTOM_API_KEY` (or `HERE_API_KEY`) is set on the server.
- `web/src/live/ribbon.ts` draws a path as a quad strip widened in the vertex shader: 3.2 pixels plus 2.2 m, so it reads at a distance and keeps the road's shape up close. It has a soft edge, flow dashes whose speed follows the ratio to free flow, and a glow after dark.
- Colours: green above 85% of free flow, amber above 60%, orange above 35%, red below.

## Airfield lights and markings (Dec 9, 2026)

The runway ribbon drew a dashed centreline and dots of light every 60 m, and nothing marked where a runway begins. The thresholds are now taken from `city.json` `airport.runways`, with no rebake.

- **The DC thresholds were wrong.** The scaffold's values put 01/19 about 600 m west of the runway in the tiles. They are now the end nodes of the OSM runway ways (10717384, 370209896, 10717644). The runway-use classifier in `server/src/adapters/air/_runways.ts` reads the same values, so it gains from the correction too.
- **Lights** (`web/src/engine/airport.ts`): one point mesh for the field.
  - Approach lights run 720 m out, with a strobe toward the threshold.
  - A green bar marks the landing end and a red bar faces the runway from the far end.
  - Edge lights are white, turning amber over the last 600 m. Centreline lights turn red toward the ends.
  - They come on with the street lamps, and the river reflects them. The pattern follows FAA AC 150/5340-30, simplified.
- **Markings** (`ground.ts`). Each fragment is measured against the nearest runway axis, so the markings sit on the true threshold rather than on the ribbon's start. They are threshold piano keys, designation blocks, touchdown-zone bars to 900 m, and aiming points.
- **Taxiway hold-short bars**, and sodium floodlight pools on the apron at night.
- A city without runways in `city.json` keeps the old ribbon. Boston's BOS thresholds are not changed here.

## LiDAR trees, ground and heights for DC (Dec 9, 2026)

Boston places its trees, its ground and many building heights from USGS 3DEP LiDAR. DC used OSM tree points plus scatter in parks (340,951 trees in pack `180f764ab0`) and a coarser free elevation model. The 2014 National Capital Region survey covers about 99% of the District on Planetary Computer, and with Fairfax County 2018 it covers all of DC's bounds: 29 tiles per collection.

- `tools/bake/fetch_hag.py` and `tools/bake/rasters.py` are now generic: the window comes from the bake frame, STAC paging is followed, the surveys come from `bake.json` `lidar.projects`, and `LIDAR_ITEMS_SHA256` in `cities/dc/bake/sources.env` pins the item list.
- **Ground.** `rasters.py` writes `dtm10.npy`; `fill_dtm.py` already keeps it where the survey reaches.
- **Trees.** Where the LiDAR covers a whole tile, its trees are the canopy's local maxima (Boston's method: σ 0.8, a 10 m window, 3.4 to 34 m, at most 5,200 a tile). Mapped OSM trees stay, and a peak within 3 m of one is dropped. Tiles the survey misses keep the scatter.
- **Heights.** A footprint with no Overture or OSM height takes the 92nd (small) or 80th (large) percentile of the LiDAR inside it, before the floors and type guesses. This mostly lifts the Virginia footprints the fill added.
- **Boston keeps its own copies.** The shared fetch finds two more tiles in Boston's frame than its fixed box, and Boston has its own bake.py, so switching it would move its output.
- **Not done:** LiDAR bridge decks. The survey is twelve years old; current footprints mask most trees that stood on lots built since.

## Layers, Places, and About as modals (proposed, not adopted)

Ankit's modal-first rule would turn Layers, Places, and About into modals. They are side panels today. This is a proposal only. Not adopted, and not built.
## The Tour button (Dec 9, 2026)

A **Tour** button in the toolbar runs one continuous, narrated flight set in `city.json` `showcase` (`web/src/ui/showcase.ts`). DC's tour: the White House, the Washington Monument, the Jefferson Memorial and the Pentagon, each with its Landmark card opened as a click would; a ride along a real plane near Reagan National; a real Metrorail train above ground; a slow orbit of the boats tied up at the Wharf; a sped-up summer sunset; summer turning to winter; and the whole city.

- **Nothing is faked.** A ride step picks the nearest real vehicle that fits its rule (kind, height, speed, distance). If none fits, the step is skipped, not filled with a made-up one. Boats are shown moored when they are moored.
- **Summer.** The tour shows summer leaves and a late-June sun at the same hour, so shadows are short. The season step blends from that to snow; the tour puts the real season and light back when it ends.
- **The video.** `node tools/dev/tour-film.mjs [out.mp4] [fps]` records live data first, then renders the tour frame by frame on a virtual clock, with a drawn cursor clicking Tour. Videos go in `demo/` (ignored by git). On a Mac the dev browser now uses Metal: ANGLE's GL path fell back to SwiftShader at about one frame a second.
