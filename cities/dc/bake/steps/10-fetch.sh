#!/bin/sh
# Stream (a): fetch I3S, OSM (DC plus the 2 km Virginia/Maryland belt), Overture,
# Terrarium, and the WMATA static rail GTFS into $G.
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

fetch_pbf() {
  dest=$1
  url=$2
  if [ -s "$dest" ]; then
    return
  fi
  echo "downloading $url"
  curl -fSL --retry 3 -o "$dest.part" "$url"
  mv "$dest.part" "$dest"
}

# A bounds change moves the ground grid, so the clipped inputs have to be rebuilt.
KEY=$("$PY" -c 'import json; b=json.load(open("cities/dc/city.json"))["bounds"]; print("%.4f,%.4f,%.4f,%.4f" % (b["south"], b["west"], b["north"], b["east"]))')
if [ "$(cat "$G/osm/bounds.key" 2>/dev/null || true)" != "$KEY" ]; then
  rm -f "$G/osm/layers.pkl" "$G/osm/region.osm.pbf" "$G/overture/water.parquet" "$G/overture/building.parquet" "$G/ras/dtm10f.npy"
  printf '%s\n' "$KEY" > "$G/osm/bounds.key"
fi

fetch_pbf "$G/osm/dc.osm.pbf" "https://download.geofabrik.de/north-america/us/district-of-columbia-latest.osm.pbf"
fetch_pbf "$G/osm/va.osm.pbf" "https://download.geofabrik.de/north-america/us/virginia-latest.osm.pbf"
fetch_pbf "$G/osm/md.osm.pbf" "https://download.geofabrik.de/north-america/us/maryland-latest.osm.pbf"
if [ ! -s "$G/osm/region.osm.pbf" ]; then
  command -v osmium >/dev/null 2>&1 || { echo "10-fetch: osmium-tool is required to clip the state extracts" >&2; exit 1; }
  BBOX=$("$PY" -c 'import json; b=json.load(open("cities/dc/city.json"))["bounds"]; p=0.02; print("%.5f,%.5f,%.5f,%.5f" % (b["west"]-p, b["south"]-p, b["east"]+p, b["north"]+p))')
  for name in dc va md; do
    osmium extract --bbox "$BBOX" --overwrite -o "$G/osm/clip-$name.osm.pbf" "$G/osm/$name.osm.pbf"
  done
  osmium merge --overwrite -o "$G/osm/region.osm.pbf" "$G/osm/clip-dc.osm.pbf" "$G/osm/clip-va.osm.pbf" "$G/osm/clip-md.osm.pbf"
fi

GTFS="$G/misc/gtfs_0.zip"
if [ ! -s "$GTFS" ]; then
  echo "downloading WMATA rail GTFS"
  curl -fSL --retry 3 -o "$GTFS.part" "https://files.mobilitydatabase.org/mdb-1847/latest.zip"
  mv "$GTFS.part" "$GTFS"
fi
"$PY" -c "import sys, zipfile; z=zipfile.ZipFile(sys.argv[1]); need={'shapes.txt','routes.txt','trips.txt'}; missing=need-set(z.namelist()); assert not missing, missing" "$GTFS"

[ -s "$G/overture/water.parquet" ] || "$PY" tools/bake/fetch_overture.py "$G/overture"
[ -s "$G/osm/layers.pkl" ] || "$PY" tools/bake/osm_extract.py "$G/osm/region.osm.pbf" "$G/osm/layers.pkl"
[ -s "$G/ras/dtm10f.npy" ] || "$PY" tools/bake/fill_dtm.py "$G/ras"
CLIP="${DC_I3S_CLIP:-all}"
"$PY" cities/dc/bake/shell/fetch_i3s.py "$G/i3s" "$CLIP"
if [ ! -s "$G/i3s/shell.pkl" ] || [ "$G/i3s/clip.json" -nt "$G/i3s/shell.pkl" ]; then
  "$PY" cities/dc/bake/shell/i3s_split.py "$G/i3s" "$G/i3s/shell.pkl"
fi
echo "10-fetch: clip=$CLIP shell ready"
