# Data licenses (Living Washington DC)

Each parallel stream edits only its own heading below.


## I3S shell and terrain (stream a)

Building meshes are the District of Columbia's **Buildings 3D Scene - 2024** (DCGIS / Office of the Chief Technology Officer), served as I3S from `3D_Buildings_2024_Maximum_Height_Web_Scene_WSL1`, **CC BY 4.0**. Credit: District of Columbia. Lidar flown March 2024; returns inside the U.S. Secret Service redaction boundary are absent from the layer. Streets, water, and place names are **OpenStreetMap** (ODbL; https://www.openstreetmap.org/copyright) from the Geofabrik District of Columbia extract. Water polygons also use **Overture Maps** (ODbL). Terrain is **AWS Terrarium** elevation tiles (Mapzen Terrarium / AWS Open Data). The downtown slice and the full-city shell are baked offline; the running site does not call ArcGIS.


## OSM landmarks (stream b)

_To be filled by stream (b)._ OpenStreetMap ODbL; follow [https://www.openstreetmap.org/copyright](https://www.openstreetmap.org/copyright).


## DC 2010 layer and Blended landmarks (stream c)

_To be filled by stream (c)._ Credit DC Office of Planning and CyberCity3D where 2010-vintage meshes are used; prefer Blended layer under CC BY 4.0 when geometry matches.


## Live feeds (stream d)

| Source | Licence / terms | Notes |
|--------|-----------------|-------|
| Capital Bikeshare GBFS | [Data License Agreement](https://www.capitalbikeshare.com/data-license-agreement) | Station display with attribution; no standalone redistribution; excluded from SQLite history via `noHistory`. |
| adsb.fi | Personal, non-commercial use | Default aircraft provider; cite and link adsb.fi. |
| adsb.lol | ODbL 1.0 | Fallback aircraft provider (`AIRCRAFT_PROVIDER=adsb.lol`). |
| Open Waters AIS | Personal-use terms | Optional `OPENWATERS_TOKEN`; same pattern as Living Boston. |
| Open-Meteo | CC BY 4.0 | Engine weather adapter. |
| NOAA CO-OPS station 8594900 | US government public domain | Washington tide gauge. |
| USGS 01646500 | US government public domain | Potomac flow at Little Falls. |
| MPD crime / DC 311 (ArcGIS) | CC BY 4.0 / CC0 on DC Open Data | Ward aggregates only; crime at least one day old; 311 counts without free text. |
| WMATA (registry stub) | WMATA Terms of Use | Disabled in V1; no adapter; must not appear in history when enabled later. |


## Deploy artifacts (stream e)

_To be filled by stream (e)._ Baked tiles inherit shell + landmark licences above.