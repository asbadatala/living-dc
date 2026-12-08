# Landmark mesh contract (frozen at PR1)

Landmark builders **do not** write tiles. They emit one neutral mesh file per landmark for stream (a) to merge into the shell bake.

## On-disk format

- **Path:** `out/landmarks/<source>/<id>.npz` where `<source>` is `osm`, `cc3d`, or `i3s2024`.
- **NPZ keys:** `vertices` (float32, shape `(V, 3)`), `triangles` (int32, shape `(T, 3)`), `attrs` (object array of UTF-8 strings, length `T`).

## Coordinates

Metres in the city local frame from `cities/dc/city.json` `center` (Washington Monument):

| Axis | Direction |
|------|-----------|
| `x` | east |
| `y` | north (matches bake `geo.py` column; engine `z` is south — convert when touching TS) |
| `z` | up |

Same vertex layout as `i3s_split.py` building tuples, plus per-face material tags.

## Metadata (JSON sidecar optional; manifest is authoritative)

Per mesh file the builder should be able to produce a record matching `landmark_types.LandmarkMesh`:

| Field | Type | Required | Notes |
|-------|------|----------|-------|
| `id` | string | yes | Stable slug; matches `landmarks.json` |
| `name` | string | yes | Display name |
| `source` | enum | yes | `osm`, `cc3d`, or `i3s2024` |
| `attribution` | string | yes | Licence line for About / DATA_LICENSES |
| `vertices` | float32 `(V,3)` | yes | Local metres |
| `triangles` | int32 `(T,3)` | yes | Indices into vertices; each `< V` |
| `face_mats` | string[] length `T` | no | One of `stone`, `copper`, `glass`, `marble`, `roof`, `metal`, `default` |

## Manifest (`landmarks.json`)

| Field | Type | Required | Notes |
|-------|------|----------|-------|
| `v` | `1` | yes | Format version |
| `landmarks[]` | array | yes | |
| `landmarks[].id` | string | yes | Unique |
| `landmarks[].name` | string | yes | |
| `landmarks[].lat` | number | yes | WGS84 |
| `landmarks[].lon` | number | yes | WGS84 |
| `landmarks[].source` | enum | yes | Preferred builder: `osm`, `cc3d`, `i3s2024` |
| `landmarks[].cutRadiusM` | number | yes | Shell buildings with centroid within this radius are removed before inject |
| `landmarks[].cutPolygon` | number[][] | no | Optional `[[lon,lat],...]` cut instead of circle |

Merge step (stream a, `80-merge.sh`) reads the manifest, deletes shell geometry in each cut, and injects the mesh from `out/landmarks/<source>/<id>.npz`.

## Validation

`bake/common/landmark_types.py` is the reference validator. CI runs `cities/dc/tests/bake/test_landmark_types.py`.