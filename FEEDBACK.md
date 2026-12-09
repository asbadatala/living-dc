# QA findings

Visual pass on localhost:8787 at `9aa066c`, desktop, phones, tablet, and software WebGL. Written as reported.

1. BLOCKING: the Capitol is doubled by a huge generic window-grid box, taller than the dome and wider than the building, casting a giant shadow over the Mall. The generic building shell under or around the injected landmark is likely not being removed (footprint match or suppression is failing).
2. BLOCKING: the Washington Monument (flat-topped tower, no pyramidion) and the Lincoln Memorial (office block, floating roof slab beside it) render as generic windowed boxes, not the OSM meshes the gate picked. Meshes may not be loading or replacing the shells.
3. BLOCKING: the National Cathedral (CC3D) reads as an office complex, with a tall box beside it. Same shell-suppression check. If the CC3D mesh is genuinely poor, fall back to OSM.
4. All landmarks share the generic window-grid texture and a cooler gray-blue than the warm palette.
5. Dark disc under Jefferson, and a boxy shadow across the water.
6. Landmark card title shows the raw slug (`lincoln-memorial`) instead of the proper name, and has no per-model credit. Clicking the Smithsonian Castle opens no card.
7. The Reflecting Pool renders as a gray-tan strip, not water. A stray "Washington National Cathedral" label sits over the Mall.
8. No Metro lines or stations render inside DC at normal zoom; they only appear beyond the city edge (Shady Grove, Franconia) at max zoom-out. Subway/trolleys, Commuter rail & Amtrak, Stations and Buses rows are dimmed and inert with no explanation, and Buses shows checked while dimmed.
9. 311 and Published safety reports (crime aggregates) show nothing on the map when turned on. Rows are dimmed; Data sources says 311 is "ok · 64 min old" with no number; Safety shows a count of 8 but nothing visible. Past crashes and Bike & traffic counters are dimmed the same way.
10. Bikeshare dock pins draw through buildings. Layer count varies between runs (506, then 698, vs 879 GBFS stations).
11. Welcome card and About claim "Every train, bus, ferry and plane here is real and moving now", which is false with transit off. Feed jargon: "BCS3", ambiguous "94 Capital Bikeshare docks are empty", unexplained MLLW, "0 baked into the city". A DCA search shows a raw semicolon-joined list of TV and radio stations.
12. Search: "Smithsonian Castle" returns No match even though it's in Places; "tide" ranks Tide Lock Park over the tide gauge; "crime" and "311" return No match.
13. Offline status still says "ok · 11 sources live" after going offline.
14. Zoom-out goes to ~130 km; dragging gets 23 km into gray. Home, r and 0 do nothing.
15. Wheel stops at 220 m, but a landmark snap goes to 40 m, inside a building.
16. Touch is too sensitive: a 160 px pinch zooms ~5x, a two-finger twist also zooms, and a 200 px swipe pans ~2 km.
17. Welcome card missing at 320x568 (Chromium) and off-screen at x 195-553 in WebKit at 390. At 768 it covers the City activity feed.
18. Phone tap targets too small (toolbar 34 px, credit link 75x14, City activity toggle 79x27). Phone drawers translucent. City activity overlaps the bottom row at 390, and "48 moving…" overlaps the panel edge at 320.
19. Toolbar tooltips are native title text with double spaces and inconsistent shortcuts.
20. No-GPU fallback is a black screen: `/media/poster.jpg` and `/media/preview.mp4` 404.
21. Five console 404s on every load: `/city/future/meta.json`, `/city/tours/tours.json`, `/city/past/maps.json`, `/city/o/meta.json`, `/city/years/meta.json`.
22. Pinned tile pack `fc30754c6b` has no GitHub release asset (404). A rebake gives a different checksum (`20fceca11f`). Open-Meteo 429 and Celestrak fetch fails; DuckDB extensions must install over https.
23. Credits should link USGS, NOAA, Overture, Lyft/GBFS, DC Buildings and the CC BY 4.0 license.

## Queued

Trains and buses jump between updates, by as much as about 900 m, because nothing tweens between positions. A follow-up could glide markers between snapshots.
