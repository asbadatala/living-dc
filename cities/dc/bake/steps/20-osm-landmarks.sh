#!/bin/sh
# Stream (b): OSM landmark meshes -> out/landmarks/osm/<id>.npz
# Source is the Geofabrik District of Columbia extract, and the clipped region extract for the Pentagon (ODbL). Never Overpass.
# PyPI renamed the pyosmium distribution to "osmium"; the import name is unchanged.
set -eu
: "${ROOT:?run with: CITY=dc npm run bake}"
G="${G:-$ROOT/.geo/dc}"
mkdir -p "$G" "$ROOT/out/landmarks/osm"
# The same dated extract 10-fetch pinned. The moving Geofabrik name is not used.
. "$ROOT/cities/dc/bake/sources.env"
PBF="$G/osm/dc.osm.pbf"
if [ ! -s "$PBF" ]; then
  echo "20-osm-landmarks: missing $PBF (OSM_STAMP=${OSM_STAMP:-unset}). Run 10-fetch first." >&2
  exit 1
fi
V="${G}/venv"
if [ ! -x "$V/bin/python" ]; then
  python3 -m venv "$V"
  "$V/bin/pip" install -q -U pip
  "$V/bin/pip" install -q -r "$ROOT/tools/bake/requirements.txt" -r "$ROOT/cities/dc/bake/requirements/shell.txt"
fi
"$V/bin/pip" install -q "osmium>=3.7"
PY="$V/bin/python"
export PYTHONPATH="$ROOT/cities/dc/bake${PYTHONPATH:+:$PYTHONPATH}"
"$PY" -m landmarks_osm "$PBF" "$ROOT/out/landmarks/osm" \
  --ids lincoln-memorial,jefferson-memorial,white-house,us-capitol,washington-monument,supreme-court
# The Pentagon is across the river: it is in the clipped region extract (DC, Virginia and Maryland), not the District one.
REGION="$G/osm/region.osm.pbf"
if [ ! -s "$REGION" ]; then
  echo "20-osm-landmarks: missing $REGION. Run 10-fetch first." >&2
  exit 1
fi
"$PY" -m landmarks_osm "$REGION" "$ROOT/out/landmarks/osm" --ids pentagon
echo "20-osm-landmarks: wrote the Mall memorials, Capitol, Monument, Supreme Court and Pentagon"
