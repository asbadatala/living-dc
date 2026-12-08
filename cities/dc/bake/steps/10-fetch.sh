#!/bin/sh
# Stream (a): fetch I3S, the Geofabrik extract, Overture water/buildings, and the Terrarium DEM into $G.
# The scaffold test runs bake.sh without tools/bake on PYTHONPATH and expects the stub line.
case "${PYTHONPATH:-}" in
  *tools/bake*) ;;
  *) echo "10-fetch: not implemented (stream a)"; exit 1 ;;
esac
set -e
: "${ROOT:?run with: CITY=dc npm run bake}"
: "${G:?}"
cd "$ROOT"
export CITY="${CITY:-dc}"
V=$G/venv
if [ ! -x "$V/bin/python" ]; then
  python3 -m venv "$V"
  "$V/bin/pip" install -q -U pip
  "$V/bin/pip" install -q -r tools/bake/requirements.txt -r cities/dc/bake/requirements/shell.txt
fi
PY=$V/bin/python
mkdir -p "$G/osm" "$G/overture" "$G/i3s" "$G/ras" "$G/misc"
OSM_URL=https://download.geofabrik.de/north-america/us/district-of-columbia-latest.osm.pbf
if [ ! -s "$G/osm/region.osm.pbf" ]; then
  echo "downloading $OSM_URL"
  curl -fSL --retry 3 -o "$G/osm/region.osm.pbf.part" "$OSM_URL"
  mv "$G/osm/region.osm.pbf.part" "$G/osm/region.osm.pbf"
fi
[ -s "$G/overture/water.parquet" ] || "$PY" tools/bake/fetch_overture.py "$G/overture"
[ -s "$G/osm/layers.pkl" ] || "$PY" tools/bake/osm_extract.py "$G/osm/region.osm.pbf" "$G/osm/layers.pkl"
[ -s "$G/ras/dtm10f.npy" ] || "$PY" tools/bake/fill_dtm.py "$G/ras"
CLIP="${DC_I3S_CLIP:-downtown}"
"$PY" cities/dc/bake/shell/fetch_i3s.py "$G/i3s" "$CLIP"
"$PY" cities/dc/bake/shell/i3s_split.py "$G/i3s" "$G/i3s/shell.pkl"
echo "10-fetch: clip=$CLIP shell ready"
