# Data licenses (Living DC)

Each parallel stream edits only its own heading below.


## I3S shell and terrain (stream a)

Building meshes are the District of Columbia's **Buildings 3D Scene - 2024** (DCGIS / Office of the Chief Technology Officer), served as I3S from `3D_Buildings_2024_Maximum_Height_Web_Scene_WSL1`, **CC BY 4.0**. Credit: District of Columbia. Lidar flown March 2024; returns inside the U.S. Secret Service redaction boundary are absent from the layer. Streets, water, and place names are **OpenStreetMap** (ODbL; https://www.openstreetmap.org/copyright) from the Geofabrik District of Columbia, Virginia, and Maryland extracts, clipped to the District plus about 2 km (Rosslyn, the Pentagon, Crystal City). Water polygons also use **Overture Maps** (ODbL). Terrain is **AWS Terrarium** elevation tiles (Mapzen Terrarium / AWS Open Data). Metro rail lines are the WMATA static GTFS rail feed (the GTFS specification is **CC BY 4.0**; the schedule is baked into the tile pack and is not served as a live API). The shell is baked offline; the running site does not call ArcGIS or the WMATA API.


## OSM landmarks (stream b)

Landmark meshes in `out/landmarks/osm/` are derived from OpenStreetMap data © OpenStreetMap contributors, under the [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/) (ODbL 1.0). Required credit: "© OpenStreetMap contributors". Copyright and licence: [https://www.openstreetmap.org/copyright](https://www.openstreetmap.org/copyright).

The bake reads the Geofabrik District of Columbia extract (`district-of-columbia-latest.osm.pbf` from [download.geofabrik.de](https://download.geofabrik.de/north-america/us/district-of-columbia/)). It does not call the Overpass API. Each mesh carries the same attribution string. A produced work that redistributes the database, or a derivative database, stays under ODbL; displaying the meshes with that credit is the use this project makes.


## DC 2010 layer and Blended landmarks (stream c)

Landmark meshes in `out/landmarks/cc3d/` come from two District scene layers. The bake tries the Blended layer first and keeps a building only when its numeric gate passes (height, footprint, and for the dome and the obelisk a crown or a taper). Otherwise it uses the 2010 layer. Only a handful of buildings are extracted.

### 3D Buildings Blended (CC BY 4.0)

- Item `f90ff86b092f4a8ebe95e4da41438d6f`, title "3D Buildings Blended WebScene".
- Service: `https://services.arcgis.com/neT9SoYxizqTHZPH/arcgis/rest/services/3D_Buildings_Blended_WebScene__PROPSED_FINAL_DRAFT_WSL1/SceneServer` (I3S 1.10).
- Licence: Creative Commons Attribution 4.0 International. Credit the DC Office of the Chief Technology Officer.
- The item snippet says the scene is multipatch features from the 2013 and 2024 3D building datasets. The description also says lidar inside the US Secret Service redaction boundary was removed.
- Checked at the Smithsonian Castle, the Library of Congress Jefferson dome, the Washington Monument, the U.S. Capitol, the National Cathedral, and the White House block: Blended geometry there is missing or only a few metres tall, so those landmarks are not taken from this layer.

### DC 3D Buildings, 2005/2010 (credit requested, no CC grant)

- Scene service `Buildings_SLP`, I3S 1.6, item `8fd9ea00c27946bdabf01695437602dc`.
- Service: `https://tiles.arcgis.com/tiles/neT9SoYxizqTHZPH/arcgis/rest/services/Buildings_SLP/SceneServer`.
- Structures captured from 2005 imagery with 2010 updates, produced for the District of Columbia by CyberCity3D, Inc.
- The scene service does not state a CC or CC0 grant. The District requests that users credit the District of Columbia Office of Planning. Access information also names CyberCity3D. Every mesh from this layer carries that credit.
- Use here is those few landmark buildings (Castle, Library of Congress, Monument, Capitol, National Cathedral, and the optional redaction fill), not the citywide layer. Takedown: open an issue on `https://github.com/asbadatala/living-dc`.
- Redaction-zone fill (White House, Treasury, Eisenhower Executive Office Building) is written only when `CC3D_REDACTION_FILL=1`. The default is off.

Fixtures under `cities/dc/tests/fixtures/cc3d/` are single-building excerpts of Buildings_SLP so the decoder tests can run offline. Same credit. They are not a copy of the citywide layer.


## Search coordinates

The Dulles search entry uses latitude and longitude from [OurAirports](https://ourairports.com/data/) (public domain). It is a point, not a copy of that database, and not a tile in the published pack.


## Live feeds (stream d)

| Source | Licence / terms | Notes |
|--------|-----------------|-------|
| Capital Bikeshare GBFS | [Data License Agreement](https://www.capitalbikeshare.com/data-license-agreement) | Station display with attribution; no standalone redistribution; excluded from SQLite history via `noHistory`. |
| Arlington Transit (ART) GTFS and GTFS-realtime | Published for developer use by [Arlington Transit](https://www.arlingtontransit.com/about/performance/) | Live positions and the next stops, attributed to ART. Times are estimates and may change. The static zip is fetched at bake and at server start and is not committed. Excluded from replay history via `noHistory`. |
| Fairfax Connector GTFS and GTFS-realtime | [Fairfax County Connector developer terms](https://www.fairfaxcounty.gov/connector/bustracker/data) | Live positions and the next stops, attributed to Fairfax Connector. Times are estimates and may change. The static zip is not committed. Excluded from replay history via `noHistory`. |
| Metrobus GTFS and GTFS-realtime | [WMATA developer terms](https://developer.wmata.com/license) | Data: WMATA. Positions, and when a realtime trip id is not in the static GTFS, the headsign from BusPositions, on one server poll fanned out to clients. Stop names for the short realtime stop ids come from WMATA's public MetroPulse stop directory, fetched once a day in memory and not stored. Times are estimates and may change. No WMATA logo and no implied endorsement. The key stays in the server env and the feed is skipped when that var is unset. Nothing from this feed is committed or written to replay history. |
| adsb.fi | Personal, non-commercial use | Default aircraft provider; cite and link adsb.fi. |
| adsb.lol | ODbL 1.0 | Fallback aircraft provider (`AIRCRAFT_PROVIDER=adsb.lol`). |
| Open Waters AIS | Personal-use terms | Optional `OPENWATERS_TOKEN`; same pattern as Living Boston. |
| Open-Meteo | CC BY 4.0 | Engine weather adapter. |
| National Weather Service active alerts | US government public domain | `api.weather.gov` alerts for area DC. Not the Boston forecast office. |
| Iowa Environmental Mesonet | NOAA NEXRAD is public domain; IEM asks to be credited | District radar drape and local storm reports from WFO LWX, clipped to the city bounds. |
| NOAA CO-OPS station 8594900 | US government public domain | Washington tide gauge. |
| USGS 01646500 | US government public domain | Potomac flow at Little Falls. |
| MPD crime / DC 311 (ArcGIS) | CC BY 4.0 / CC0 on DC Open Data | Ward aggregates only; crime at least one day old; 311 counts without free text. Drawn as ward shapes from DC GIS Administrative Boundaries (Ward - 2022). |
| DC GIS metro stations (MapServer 51) | DC open data; station names and lines originate with WMATA and are served by OCTO | Locations and line colors only. No WMATA API key and no live vehicle positions. |
| WMATA static rail GTFS (mdb-1847) | WMATA static GTFS, pinned by sha256 in `cities/dc/bake/sources.env` | `cities/dc/static/metrorail.json` is the six lines, clipped to the city. Tunnel gaps in the feed are straight chords. Not a live feed and not a vehicle position. |
| WMATA Metrobus static GTFS (mdb-1846) | WMATA static GTFS, pinned by sha256 in `cities/dc/bake/sources.env` | Route shapes for live Metrobus vehicles. Baked at pack time; not the realtime API. Route **P73** is omitted: it lies entirely outside the map bounds. |
| Congress.gov API (committee meetings) | US government work, public domain; [api.data.gov terms](https://api.data.gov/) | Title, committee, meeting type, building and room. No witness lists, testimony or documents. The key stays in the server env. |
| CourtListener opinion feeds | Court opinions are US public domain; credit [Free Law Project](https://free.law/) | Case name, date, court and a link to the CourtListener opinion page. The feed summary (opinion text) is not read or stored. |
| DC news RSS (WTOP, WAMU, City Paper, Washingtonian, The 51st, The DC Line, PoPville) | Each publisher's own copyright; their public RSS feeds | Headline and link only, credited to the publisher, linking to their site. No excerpt, image or article text. Removed on request. |
| DC building permits (DCRA/DOB MapServer 4) | CC BY 4.0 (DC open data) | Large jobs only. The query asks only for the permit id, date, type, work description, address, ward, location and fee: `PERMIT_APPLICANT` and `OWNER_NAME` are never requested. Single-family homes are left out. |
| DDOT Vision Zero crash injury points | CC BY 4.0 (DC open data) | Counts by ward for 30 days ending yesterday. No address and no narrative. |
| WMATA Metrorail train positions | [WMATA developer terms](https://developer.wmata.com/license) | Train Positions, Standard Routes, Track Circuits, and the station list. One server poll about every 12 seconds, fanned out to clients. Trains are drawn on the baked lines. Non-revenue trains are omitted. Not stored. Not for navigation. The key stays in the server env and the feed is skipped when that var is unset. |


## Deploy artifacts (stream e)

_To be filled by stream (e)._ Baked tiles inherit shell + landmark licences above.

## USGS 3DEP LiDAR

Ground and height-above-ground rasters from the USGS 3D Elevation Program (USGS_LPC_MD_VA_Sandy_NCR_2014_LAS_2015 and USGS_LPC_VA_Fairfax_County_2018), read through Microsoft Planetary Computer. US Government work, public domain. Used for the terrain, the trees and the heights of buildings the maps give none.

## Venues

`cities/dc/venues.json`: each venue point is the centre of its OpenStreetMap feature, © OpenStreetMap contributors (ODbL). Capacities are approximate published seating figures.
