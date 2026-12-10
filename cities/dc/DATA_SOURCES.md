# Data sources (Living DC)

Every source that feeds the DC map, as of Dec 10, 2026. Related sources from the same provider share a row (TomTom flow and incidents; HERE flow and incidents; the three keyed air monitors). Sources fall into two kinds:

- **Baked:** downloaded once by the bake (`cities/dc/bake.sh`) and frozen into the published tile pack. These make the city itself: ground, buildings, trees, water, transit lines.
- **Live:** polled by the server while it runs and drawn over the city: planes, boats, buses, weather, traffic, events and so on.

The **Scope** column says where the code lives:
- **DC** means it is under `cities/dc/`.
- **Shared** means it is in `server/src/adapters/` and every city gets it.

The **Status** column:
- ✅ **On:** runs with no key.
- 🔑 **Needs key:** in the code, dormant until the key is in `.env`.
- 🔒 **Needs permission:** dormant until a flag you may only set with the provider's permission.
- ⛔ **Off:** a stub that stays off by design.

The **Shown in DC** column says whether DC's map draws the feed's output:
- "Layer: X" means it appears under that row in the Layers panel.
- "Sky/weather" means it drives the sky, light, weather or water rather than drawing markers.
- "No" means the feed runs but DC hides its layer (`city.json` `text.omitLayers`), or nothing in the app reads it yet.

For keys, see [.env.example](../../.env.example). For licence wording, see [DATA_LICENSES.md](DATA_LICENSES.md).

## Summary

| | Count |
|---|---|
| Baked sources | 13 |
| Live sources DC loads | 84 (83 with code, plus 1 stub that stays off) |
| …on with no key | 65 (Metrorail and Metrobus run with no key but need `WMATA_API_KEY` for data, which is set on this Mac) |
| …waiting for a key | 17 (with `CONGRESS_API_KEY` for the Hill hearings) |
| …waiting for permission | 1 (Amtrak) |
| …off by design | 1 (the WMATA bus GTFS-realtime stub) |
| Keys set in this Mac's `.env` | `TOMTOM_API_KEY`, `NPS_API_KEY`, `WMATA_API_KEY` |

---

## Baked into the map (the city itself)

These run in the bake. A change needs a rebake (the `dc-bake` workflow) and a new `cities/dc/tiles.env` pin. Each input is pinned in [bake/sources.env](bake/sources.env), so a later bake refuses changed data instead of quietly changing the map.

| Source | Provider | What it provides | Licence | Notes |
|---|---|---|---|---|
| **Buildings 3D Scene 2024** (I3S) | DC GIS / OCTO | The surveyed 3D shape of every building in the District | DC open data | `I3S_NODES_SHA256` pin. Stops at the District line |
| **Overture Maps buildings** | Overture Maps Foundation | Building footprints, heights and use outside the survey (Arlington, Alexandria, DCA, Pentagon) | ODbL / CDLA mix | Release `2026-11-18.0`. Filled in where the survey has no building (PR #24) |
| **Overture Maps water** | Overture Maps Foundation | Rivers, the tidal Potomac and Anacostia, lakes | ODbL | Same release |
| **OpenStreetMap: DC, Virginia, Maryland** | Geofabrik extracts | Roads, paths, rail, parks, land use, runways, trees, street lamps, place names, landmark parts | ODbL | Dated stamp `261207`, md5-checked. Geofabrik deletes old stamps; re-pin when one 404s |
| **USGS 3DEP LiDAR** | USGS via Microsoft Planetary Computer | Bare-ground height (terrain), and height above ground for tree tops and missing building heights | Public domain | 2014 National Capital Region and Fairfax 2018 surveys. `LIDAR_ITEMS_SHA256` pin. New in PR #38; first used in the rebake now running |
| **Terrarium elevation** | Mapzen / AWS Open Data | Ground height where the LiDAR does not reach | Open, attribution | Fills the gaps in the LiDAR |
| **OSM landmark meshes** | OpenStreetMap | Capitol, Monument, Lincoln, Jefferson, White House, Supreme Court, Pentagon | ODbL | Built by `bake/landmarks_osm/` |
| **CyberCity3D / DC 2010 landmark meshes** | DC Office of Planning | Smithsonian Castle, National Cathedral, Library of Congress | CC BY 4.0 (Blended) | Picked per landmark against OSM by `landmark_decision.py` |
| **WMATA rail GTFS** (mdb-1847) | WMATA via Mobility Database | Metrorail line shapes | WMATA terms | **"latest" URL:** WMATA republishes about every ten days and the checksum must be re-pinned. Re-pinned Dec 9 (PR #44) |
| **WMATA bus GTFS** (mdb-1846) | WMATA via Mobility Database | Metrobus route shapes | WMATA terms | Same "latest" caveat |
| **Arlington Transit GTFS** | Arlington County | ART route shapes | Developer use, attribution | |
| **Fairfax Connector GTFS** | Fairfax County | Connector route shapes | Developer use, attribution | Only the part inside the bounds is drawn |
| **DC venue list** | Ours, placed on OSM | 53 venues with capacities: arenas, theatres, clubs, museums, parks | ODbL (positions) | `venues.json`, made by `tools/venues_from_osm.py`. Read at runtime, not baked |

The search entry for **Washington Dulles (IAD)** comes from [OurAirports](https://ourairports.com/data/) (public domain). Dulles is about 40 km west of the baked area, so search finds it but the camera stays inside the city.

---

## Live feeds

### Aviation

| Source | Provider | What it provides | Status | Shown in DC | Scope | Notes |
|---|---|---|---|---|---|---|
| Live aircraft | adsb.fi (default), adsb.lol | Every plane and helicopter overhead, with routes and runway use at DCA | ✅ | Layer: Aircraft | DC | adsb.fi is **personal, non-commercial use only**. For a public site, set `AIRCRAFT_PROVIDER=adsb.lol` (ODbL; optional `ADSB_LOL_API_KEY`) |
| FAA airport status | FAA ATCSCC | Ground stops, ground delay programs and delays at DCA | ✅ | No (read by the server's rules only) | Shared | |
| FAA D-ATIS | FAA via atis.info | DCA's active runways and ATIS letter | ✅ | No | Shared | |
| FAA flight restrictions (TFRs) | FAA | Temporary flight restrictions near the airport | ✅ | No (hidden "Internet & radio" layer) | Shared | 6 active near DC on Dec 9 |
| Pilot reports | NWS Aviation Weather Center | Turbulence, icing and wind shear reported by pilots near DCA | ✅ | Layer: Weather alerts | Shared | Often nothing to report |
| TSA wait times | TSA | Typical checkpoint waits at DCA by weekday and hour | ✅ | No | Shared | A past pattern, not a live queue |

### Boats

| Source | Provider | What it provides | Status | Shown in DC | Scope | Notes |
|---|---|---|---|---|---|---|
| Open Waters AIS | Open Waters | Ships and boats on the Potomac and Anacostia | ✅ | Layer: Boats on the rivers | DC | Personal use with attribution. Optional `OPENWATERS_TOKEN` raises limits. Traffic near DC is sparse |
| AIS Stream | aisstream.io | The same, a second provider | 🔑 `AISSTREAM_API_KEY` | | DC | **The provider shuts down Dec 31, 2026.** Not worth getting |
| AISHub | AISHub | The same, a third provider | 🔑 `AISHUB_USERNAME` | | Shared | Only available if you run and share your own AIS receiver |

### Transit

| Source | Provider | What it provides | Status | Shown in DC | Scope | Notes |
|---|---|---|---|---|---|---|
| Metrorail trains | WMATA | Live train positions on the Metrorail lines | ✅ code on; 🔑 `WMATA_API_KEY` for data **(set on this Mac)** | Layer: Metrorail and the DC Streetcar | DC | Free WMATA developer key. Skipped with no request while the key is unset. 71 trains on all six lines on Dec 9. Positions not stored |
| Metrobus | WMATA | Live Metrobus positions | ✅ code on; 🔑 `WMATA_API_KEY` for data **(set on this Mac)** | Layer: ART, Fairfax Connector and Metrobus | DC | Same key. 677 buses on Dec 9. Both WMATA feeds share one call budget; at start-up they can trip WMATA's per-second limit once (HTTP 429) and recover on the next poll |
| WMATA bus GTFS-realtime | WMATA | Metrobus by another route | ⛔ | | DC | A stub, replaced by Metrobus above |
| Arlington Transit (ART) | Arlington County | Live ART buses | ✅ | Layer: ART, Fairfax Connector and Metrobus | DC | 44 buses on Dec 9 |
| Fairfax Connector | Fairfax County | Live Connector buses | ✅ | Layer: ART, Fairfax Connector and Metrobus | DC | Only the part inside the map |
| Metrorail stations | DC GIS | Station points and line names | ✅ | Layer: Metrorail stations | DC | No WMATA key needed |
| Capital Bikeshare | Capital Bikeshare / Lyft (GBFS) | Docks, with bikes and docks free right now | ✅ | Layer: Capital Bikeshare | DC | Not stored as history |
| Amtrak | Amtraker (unofficial) | Live Amtrak trains near Union Station | 🔒 `AMTRAKER_PERMISSION=1` | (Commuter rail layer, hidden in DC) | Shared | Amtraker asks map sites to send people to Amtraker.com instead. Turn on only with their permission |

### Roads and traffic

| Source | Provider | What it provides | Status | Shown in DC | Scope | Notes |
|---|---|---|---|---|---|---|
| TomTom traffic flow | TomTom | Live speed on every main road | 🔑 `TOMTOM_API_KEY` **(set on this Mac)** | Layer: Observed road speeds (glowing ribbons) | Shared | Free tier: about 20 tiles every 6 minutes. 900 road segments on Dec 9 |
| TomTom incidents | TomTom | Road closures, jams, crashes, work zones | 🔑 `TOMTOM_API_KEY` **(set)** | **No:** DC hides "Closures & incidents" | Shared | 124 incidents on Dec 9. One `omitLayers` change would show them |
| HERE traffic flow / incidents | HERE | The same as TomTom, from another provider | 🔑 `HERE_API_KEY` | | Shared | Stands down when TomTom is set. Not needed |
| DOE EV charging | U.S. DOE AFDC | Fast chargers and larger Level 2 sites | ✅ | **No:** DC hides "EV charging" | Shared | 214 sites. Optional `NREL_API_KEY` (falls back to `DEMO_KEY`) |
| Open Charge Map | Open Charge Map | A second EV charger source | 🔑 `OPENCHARGEMAP_API_KEY` | **No** | Shared | |
| Injury crashes | DDOT Vision Zero | Injury crash counts by ward, last 30 days | ✅ | Layer: Injury crashes | DC | Ward totals only: no street, person or narrative |

### Weather and sky

| Source | Provider | What it provides | Status | Shown in DC | Scope | Notes |
|---|---|---|---|---|---|---|
| Current weather | Open-Meteo | Temperature, cloud, rain, snow, wind and visibility now | ✅ | Sky/weather: drives cloud, rain, snow, fog and wet roads | DC | A model estimate at the city centre, not a station |
| 48-hour forecast | Open-Meteo + RCC-ACIS | Hourly forecast and the last 10 days observed at DCA | ✅ | Sky/weather: snow on the ground from recent days | Shared | |
| Climate normals | NWS / RCC-ACIS | Normal and record highs, lows and snow for today | ✅ | No | Shared | Washington record since 1871 |
| Weather alerts | National Weather Service | Watches and warnings for the District | ✅ | Layer: Weather alerts | DC | Civil and administrative messages dropped (see civil alerts) |
| Radar | Iowa Environmental Mesonet (NEXRAD) | Precipitation radar over Washington | ✅ | Layer: Precipitation radar | DC | |
| Storm reports | NWS Sterling via IEM | Local storm reports: hail, wind damage, flooding | ✅ | Layer: Weather alerts | DC | |
| Lightning | NOAA nowCOAST | Lightning strike density in the last 15 minutes | ✅ | Layer: Weather alerts | Shared | 8 km cells, not individual strikes |
| Airport weather stations | FAA / NWS (METARs) | Readings at DCA and nearby airfields | ✅ | Layer: Weather & environment sensors | Shared | |
| Rain gauges | CoCoRaHS volunteers | Daily rain and snow at volunteer gauges | ✅ | Layer: Weather & environment sensors | Shared | Positions rounded to about 1 km |
| Air quality and UV | EPA AirNow + CAMS via Open-Meteo | AQI, pollutants and UV | ✅ | No (read by the server's rules) | Shared | AirNow area "Northern Virginia and DC" |
| Sensor.Community | Sensor.Community volunteers | Particulate and temperature sensors | ✅ | Layer: Weather & environment sensors | Shared | Few in DC |
| AirNow monitors / OpenAQ / PurpleAir | EPA, OpenAQ, PurpleAir | Individual air-quality monitors | 🔑 `AIRNOW_API_KEY` / `OPENAQ_API_KEY` / `PURPLEAIR_API_KEY` | (Weather & environment sensors) | Shared | Adds markers, not looks |
| Astronomy | Computed (Meeus, JPL) | Sun, Moon, planets, meteor showers, eclipses | ✅ | Layer: Sky & satellites, and the sky itself | Shared | No network call |
| Satellites | CelesTrak | Satellites overhead, ISS and Tiangong passes | ✅ | Layer: Sky & satellites | Shared | |
| Asteroid close approaches | NASA JPL CNEOS | Asteroids passing near Earth | ✅ | Layer: Sky & satellites | Shared | |
| Space weather | NOAA SWPC | Kp index, aurora chance, solar flares | ✅ | No | Shared | Aurora is rare this far south |
| Rocket launches | Launch Library 2 | Wallops and Cape launches visible from DC | ✅ | Layer: Sky & satellites | Shared | |
| Weather balloons | SondeHub | Radiosondes in flight within 450 km | ✅ | No | Shared | Includes the Sterling (IAD) launches |

### Water and rivers

| Source | Provider | What it provides | Status | Shown in DC | Scope | Notes |
|---|---|---|---|---|---|---|
| Washington tide gauge | NOAA CO-OPS (8594900) | Water level of the tidal Potomac | ✅ | Layer: Tide & river gauges, and the river surface | DC | |
| Potomac at Little Falls | USGS (01646500) | River flow and stage above the city | ✅ | Layer: Tide & river gauges | DC | |
| USGS stream gauges | USGS Water Data | Every live stream and river gauge in the bounds | ✅ | Layer: Tide & river gauges | Shared | 13 gauges. Optional `USGS_API_KEY` raises the rate limit |
| River flood stages | NOAA National Water Prediction | Flood categories and forecasts for river gauges | ✅ | Layer: Weather alerts (only when flooding) | Shared | |

### Public safety and alerts

| Source | Provider | What it provides | Status | Shown in DC | Scope | Notes |
|---|---|---|---|---|---|---|
| Crime reports | MPD / DC open data | Property and traffic crime counts by ward | ✅ | Layer: Published safety reports | DC | At least a day old. No violent or sensitive offences, no per-incident pins |
| Civil alerts | National Weather Service | AMBER alerts, evacuations, hazmat, 911 outages | ✅ | Layer: Weather alerts | Shared | Event type, area and time only: descriptions can name people |
| FEMA IPAWS archive | FEMA OpenFEMA | Past non-weather alerts sent to phones in DC, Arlington and Alexandria | ✅ | Layer: Weather alerts | Shared | |
| Earthquakes | USGS | Within 400 km, and large ones anywhere | ✅ | Layer: Weather & environment sensors | Shared | |
| Tsunami bulletins | NOAA NTWC | Atlantic tsunami warnings | ✅ | Layer: Weather alerts (only when active) | Shared | |
| Seismographs | EarthScope / IRIS | Seismic stations in the bounds | ✅ | Layer: Weather & environment sensors | Shared | A station list, not live data |
| Power outages | ORNL ODIN | Customers without power by county | ✅ | **No:** DC hides "Outages" | Shared | On Dec 9, ODIN's own data had not refreshed for over a day |

### City services

| Source | Provider | What it provides | Status | Shown in DC | Scope | Notes |
|---|---|---|---|---|---|---|
| 311 requests | DC OCTO | Service request counts by ward, yesterday | ✅ | Layer: 311 requests | DC | Counts only: no citizen free text |
| Congressional hearings | Library of Congress (Congress.gov API) | House and Senate committee hearings, markups and meetings for the next 7 days, pinned to the Capitol and the Hill office buildings | 🔑 `CONGRESS_API_KEY` | Layer: Hearings & public meetings (off by default) | DC | 29 on the map on Dec 10. Free api.data.gov key: the `NPS_API_KEY` value works. Title, committee, type and room only. No witness lists |
| Court rulings | Free Law Project (CourtListener) | New opinions from the Supreme Court, the D.C. Circuit and the U.S. District Court for D.C., last 7 days, pinned to the Supreme Court and the Prettyman courthouse | ✅ | Layer: Court rulings (off by default) | DC | 26 on Dec 10 before the cap of 8 per court. Case name, date and link only |
| Building permits | DC Department of Buildings (DC GIS) | Large building permits issued in the last 30 days: new buildings, demolitions, and work with fees of $5,000 or more | ✅ | Layer: Development & permits (off by default) | DC | 80 on Dec 10. No applicant or owner names are requested; houses are left out |

### Events and venues

| Source | Provider | What it provides | Status | Shown in DC | Scope | Notes |
|---|---|---|---|---|---|---|
| Venues | Our list (`venues.json`) | 64 DC venues as points (11 of them the Capitol, the Hill office buildings and two courthouses), with light beams when something is on | ✅ | Layer: Venues | Shared code, DC data | |
| National Park Service events | NPS | Ranger tours and talks on the Mall and at 15 NPS sites | 🔑 `NPS_API_KEY` **(set on this Mac)** | Layer: Museums, talks & campus | Shared | 34 events on Dec 9. Free key |
| Ticketmaster | Ticketmaster | Concerts, games and shows within 12 miles | 🔑 `TICKETMASTER_API_KEY` | Layers: Games & matches, Concerts & shows | Shared | Free, 5,000 calls a day. **Not set yet**; the field mapping has never run with a real key |
| SeatGeek | SeatGeek | The same, a second provider | 🔑 `SEATGEEK_CLIENT_ID` | | Shared | Optional |
| PredictHQ | PredictHQ | Events with expected attendance | 🔑 `PREDICTHQ_TOKEN` | | Shared | **Paid** (trial only). Breaks the free-data rule |
| Local news headlines | WTOP, WAMU, Washington City Paper, Washingtonian, The 51st, The DC Line, PoPville | Headlines and links from their RSS feeds, last 2 days | ✅ | City activity feed, when the layer Local news & neighborhood is on (off by default) | DC | 51 headlines on Dec 10. Crime, tragedy, sponsored and betting items filtered out. No pins. Axios DC and Greater Greater Washington refuse automated readers and are left out |

### Nature

| Source | Provider | What it provides | Status | Shown in DC | Scope | Notes |
|---|---|---|---|---|---|---|
| iNaturalist | iNaturalist | Wildlife seen in the last 48 hours | ✅ | Layer: Wildlife sightings | Shared | Positions rounded to 100 m, people excluded, observer names dropped |
| eBird | Cornell Lab | Recent birds at public hotspots | 🔑 `EBIRD_API_KEY` | (Wildlife sightings) | Shared | Free key |
| Plant phenology | USA National Phenology Network | Leaf-out, bloom and leaf drop at volunteer sites | ✅ | Layer: Wildlife sightings | Shared | |
| PhenoCam | PhenoCam Network | Canopy cameras | ✅ | No | Shared | No active camera inside DC's bounds, so it reports nothing |

### Internet and web

All of these run, but DC hides the "Internet & radio" layer, so none are drawn.

| Source | Provider | What it provides | Status | Shown in DC | Scope | Notes |
|---|---|---|---|---|---|---|
| RIPE Atlas | RIPE NCC | How many internet measurement probes in DC are online | ✅ | No | Shared | |
| IODA | Georgia Tech | Internet outage signals for the District | ✅ | No | Shared | |
| Cloudflare Radar | Cloudflare | National internet outages that name DC | 🔑 `CLOUDFLARE_RADAR_TOKEN` | No | Shared | |
| PeeringDB | PeeringDB | Data centres in DC | ✅ | No | Shared | 5 in bounds |
| WSPR | WSPR.live | Shortwave radio conditions from DC's grid square | ✅ | No | Shared | |
| OpenStreetMap edits | OpenStreetMap | Recent map edits in DC | ✅ | No | Shared | |
| Wikipedia edits | Wikimedia | Recently edited articles about DC places | ✅ | No | Shared | |

---

## Keys that change the map

These change what DC looks like. Every other key is optional.

| Key | Turns on | Where | Cost | On this Mac |
|---|---|---|---|---|
| `TOMTOM_API_KEY` | Live traffic ribbons | developer.tomtom.com | Free tier | ✅ Set |
| `NPS_API_KEY` | Park events on the Mall | nps.gov developer signup | Free | ✅ Set |
| `WMATA_API_KEY` | Live Metrorail trains and Metrobus | developer.wmata.com | Free | ✅ Set |
| `TICKETMASTER_API_KEY` | Concerts and games at DC venues, with light beams | developer.ticketmaster.com | Free | ❌ **Still to get** |
| `CONGRESS_API_KEY` | Congressional hearings on the Hill | [api.data.gov/signup](https://api.data.gov/signup/), or reuse the `NPS_API_KEY` value (both are api.data.gov keys) | Free | ❌ Not set yet: copy the NPS value |

The server will need its own `.env` with the same keys: the deploy does not copy `.env`. On Fly: `fly secrets set NAME=value`.

## Feeds added on Dec 10

From the Living Kerry review, using only RSS feeds and documented free APIs (no page scraping):

| Feed | Layer (off by default) | Key | PR |
|---|---|---|---|
| Congressional hearings | Hearings & public meetings | `CONGRESS_API_KEY` | #60 |
| Court rulings (Supreme Court, D.C. Circuit, District Court) | Court rulings | none | #61 |
| Local news (7 RSS feeds) | Local news & neighborhood | none | #62 |
| Building permits | Development & permits | none | #63 |

Looked at and left out: Axios DC and Greater Greater Washington (refuse automated readers), ANC meetings (no feed or API), DC Council events (the events API returns nothing; the RSS feed is mostly news), MLB and NHL live scores (league terms restrict automated collection).
