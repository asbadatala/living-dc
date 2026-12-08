#!/bin/sh
# Stream (b): OSM landmark meshes -> out/landmarks/osm/<id>.npz
# Source is the Geofabrik District of Columbia extract (ODbL). Never Overpass.
# PyPI renamed the pyosmium distribution to "osmium"; the import name is unchanged.
set -eu
: "${ROOT:?run with: CITY=dc npm run bake}"
G="${G:-$ROOT/.geo/dc}"
mkdir -p "$G" "$ROOT/out/landmarks/osm"
PBF="$G/district-of-columbia-latest.osm.pbf"
URL="https://download.geofabrik.de/north-america/us/district-of-columbia/district-of-columbia-latest.osm.pbf"
if [ ! -s "$PBF" ]; then
  echo "20-osm-landmarks: downloading Geofabrik DC extract"
  curl -fL --retry 3 --retry-delay 2 -o "$PBF.partial" "$URL"
  mv "$PBF.partial" "$PBF"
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
echo "20-osm-landmarks: wrote the Mall memorials, Capitol, Monument and Supreme Court"
