# Living Washington DC (`cities/dc`)

DC plug-in for the Living Boston engine: baked tiles, adapters, and registry records live here.

## Status

**PR1 scaffold only.** No baked tiles, no live adapters yet. Parallel streams own bake steps, landmark builders, feeds, and deploy after this contract merges.

## Run locally

```sh
npm install
CITY=dc DISABLE_ADAPTERS=. npm run dev
```

Without downloaded tiles the scene shows the engine empty state; the server must still start.

## Bake

```sh
CITY=dc npm run bake
```

`bake.sh` runs numbered steps under `bake/steps/` (one owner per file). Stubs exit until stream (a), (b), or (c) implements them.

## Contract (frozen after PR1)

- Neutral landmark meshes: `bake/SCHEMA.md`, `bake/common/landmark_types.py`
- Manifest: `bake/landmarks.json`
- Geo helpers: `bake/common/geo.py` (local metres from `city.json` centre)

Do not change `common/*` or `SCHEMA.md` without a coordinated contract PR.

## Streams

| Stream | Steps | Requirements |
|--------|-------|----------------|
| (a) I3S shell | `10-fetch.sh`, `80-merge.sh`, `90-pack.sh` | `requirements/shell.txt` |
| (b) OSM landmarks | `20-osm-landmarks.sh` | `requirements/osm.txt` |
| (c) CC3D landmarks | `30-cc3d-landmarks.sh` | `requirements/cc3d.txt` |

See root `DATA_SOURCES.md` and `DATA_LICENSES.md` for per-stream attribution stubs.