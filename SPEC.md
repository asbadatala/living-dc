# Living Washington DC — product spec

Status: agreed for V1 scaffold (Dec 8, 2026). Implementation tracks parallel streams after PR1.

## Pitch

"A miniature Washington that runs on the real city's data."

**30-second demo path:** open on the National Mall at golden hour, glide Capitol → Washington Monument → Lincoln Memorial, click a Metrorail vehicle and ride along, fly to the White House, flip to night.

## Screens

Inherited from the Living Boston engine: panels, search, ride-along, layers, time, About. No DC-specific UI restyle in V1.

## Data and validation

Each live or baked source has a `registry/` record (licence, cadence, status). Spot-check list for landmarks and feeds:

- Capitol dome, Washington Monument taper (~555 ft), Lincoln colonnade, Jefferson dome, White House columns, Smithsonian Castle towers, Library of Congress Jefferson Building dome
- A Red Line train at Metro Center (when WMATA is enabled)
- Capital Bikeshare dock near Union Station
- DCA arrivals

## Loading, empty, error

Inherited from the engine (boot skyline, source-health panel). Without baked tiles the app shows the engine empty state and must not crash.

## UI kit

Inherited from Living Boston.

## Scope (V1)

- DC proper plus roughly a 2 km OSM/Overture buffer (Rosslyn, Pentagon, Crystal City) once the shell stream widens bounds.
- Landmarks from OSM builder, CC3D/Blended I3S extraction, or 2024 I3S slab fallback per `landmarks.json`.
- No building records, tours, past maps, future layer, or WMATA/Bikeshare history.

## Open items (Ankit)

Repo creation, merge policy, WMATA developer key and §8(b) email, hosting accounts, Living World entry, landmark screenshot policy, Enjoy the Show scheduling — tracked in CTO plan §11.