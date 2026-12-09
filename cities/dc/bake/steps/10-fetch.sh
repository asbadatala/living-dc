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

# Dated extracts and one Overture release. See cities/dc/bake/sources.env.
. "$ROOT/cities/dc/bake/sources.env"
: "${OSM_STAMP:?cities/dc/bake/sources.env must set OSM_STAMP (YYMMDD, not latest)}"
: "${OVERTURE_RELEASE:?cities/dc/bake/sources.env must set OVERTURE_RELEASE}"
: "${GTFS_SHA256:?cities/dc/bake/sources.env must set GTFS_SHA256}"
: "${ART_GTFS_URL:?cities/dc/bake/sources.env must set ART_GTFS_URL}"
: "${ART_GTFS_SHA256:?cities/dc/bake/sources.env must set ART_GTFS_SHA256}"
: "${FFX_GTFS_URL:?cities/dc/bake/sources.env must set FFX_GTFS_URL}"
: "${FFX_GTFS_SHA256:?cities/dc/bake/sources.env must set FFX_GTFS_SHA256}"
: "${BUS_GTFS_URL:?cities/dc/bake/sources.env must set BUS_GTFS_URL}"
: "${BUS_GTFS_SHA256:?cities/dc/bake/sources.env must set BUS_GTFS_SHA256}"
export OVERTURE_RELEASE LIDAR_ITEMS_SHA256
case "$OSM_STAMP" in
  *latest*) echo "10-fetch: OSM_STAMP must be a date stamp, not latest" >&2; exit 1 ;;
esac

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

check_md5() {
  file=$1 sum=$2
  [ -n "$sum" ] || return 0
  got=$(md5sum "$file" | awk '{print $1}')
  [ "$got" = "$sum" ] || { echo "10-fetch: $file md5 $got does not match pinned $sum" >&2; rm -f "$file"; exit 1; }
}

# A bounds change, or a new source pin, moves the inputs, so the clipped files have to be rebuilt.
KEY=$("$PY" -c 'import json; b=json.load(open("cities/dc/city.json"))["bounds"]; print("%.4f,%.4f,%.4f,%.4f" % (b["south"], b["west"], b["north"], b["east"]))')
PIN="$KEY $OSM_STAMP $OVERTURE_RELEASE $GTFS_SHA256 ${LIDAR_ITEMS_SHA256:-}"
if [ "$(cat "$G/osm/bounds.key" 2>/dev/null || true)" != "$PIN" ]; then
  rm -f "$G/osm/layers.pkl" "$G/osm/region.osm.pbf" "$G/osm/dc.osm.pbf" "$G/osm/va.osm.pbf" "$G/osm/md.osm.pbf" \
    "$G/overture/water.parquet" "$G/overture/building.parquet" "$G/ras/dtm10f.npy" "$G/ras/dtm10.npy" "$G/ras/hag2.npy" "$G/misc/gtfs_0.zip"
  rm -rf "$G/hag"
fi

fetch_pbf "$G/osm/dc.osm.pbf" "https://download.geofabrik.de/north-america/us/district-of-columbia-${OSM_STAMP}.osm.pbf"
fetch_pbf "$G/osm/va.osm.pbf" "https://download.geofabrik.de/north-america/us/virginia-${OSM_STAMP}.osm.pbf"
fetch_pbf "$G/osm/md.osm.pbf" "https://download.geofabrik.de/north-america/us/maryland-${OSM_STAMP}.osm.pbf"
check_md5 "$G/osm/dc.osm.pbf" "$OSM_DC_MD5"
check_md5 "$G/osm/va.osm.pbf" "$OSM_VA_MD5"
check_md5 "$G/osm/md.osm.pbf" "$OSM_MD_MD5"
if [ ! -s "$G/osm/region.osm.pbf" ]; then
  command -v osmium >/dev/null 2>&1 || { echo "10-fetch: osmium-tool is required to clip the state extracts" >&2; exit 1; }
  BBOX=$("$PY" -c 'import json; b=json.load(open("cities/dc/city.json"))["bounds"]; p=0.02; print("%.5f,%.5f,%.5f,%.5f" % (b["west"]-p, b["south"]-p, b["east"]+p, b["north"]+p))')
  for name in dc va md; do
    osmium extract --bbox "$BBOX" --overwrite -o "$G/osm/clip-$name.osm.pbf" "$G/osm/$name.osm.pbf"
  done
  osmium merge --overwrite -o "$G/osm/region.osm.pbf" "$G/osm/clip-dc.osm.pbf" "$G/osm/clip-va.osm.pbf" "$G/osm/clip-md.osm.pbf"
fi

GTFS="$G/misc/gtfs_0.zip"
fetch_pbf "$GTFS" "$GTFS_URL"
echo "$GTFS_SHA256  $GTFS" | sha256sum -c -
printf '%s\n' "$PIN" > "$G/osm/bounds.key"
"$PY" -c "import sys, zipfile; z=zipfile.ZipFile(sys.argv[1]); need={'shapes.txt','routes.txt','trips.txt'}; missing=need-set(z.namelist()); assert not missing, missing" "$GTFS"

# ART and Fairfax Connector static GTFS, for bus shapes. Not part of the shell pin, so a
# schedule change does not rebuild the city mesh. shapes.py reads every gtfs_*.zip.
fetch_checked() {
  dest=$1 url=$2 sum=$3
  if [ -s "$dest" ]; then
    echo "$sum  $dest" | sha256sum -c - && return
    rm -f "$dest"
  fi
  fetch_pbf "$dest" "$url"
  echo "$sum  $dest" | sha256sum -c -
}
fetch_checked "$G/misc/gtfs_1.zip" "$ART_GTFS_URL" "$ART_GTFS_SHA256"
fetch_checked "$G/misc/gtfs_2.zip" "$FFX_GTFS_URL" "$FFX_GTFS_SHA256"
fetch_checked "$G/misc/gtfs_3.zip" "$BUS_GTFS_URL" "$BUS_GTFS_SHA256"
for z in "$G/misc/gtfs_1.zip" "$G/misc/gtfs_2.zip" "$G/misc/gtfs_3.zip"; do
  "$PY" -c "import sys, zipfile; z=zipfile.ZipFile(sys.argv[1]); need={'shapes.txt','routes.txt','trips.txt'}; missing=need-set(z.namelist()); assert not missing, missing" "$z"
done

[ -s "$G/overture/water.parquet" ] || "$PY" tools/bake/fetch_overture.py "$G/overture"
[ -s "$G/osm/layers.pkl" ] || "$PY" tools/bake/osm_extract.py "$G/osm/region.osm.pbf" "$G/osm/layers.pkl"
# USGS 3DEP LiDAR (bake.json "lidar"): bare ground for the terrain, and height above ground for trees and heights.
# rasters.py writes dtm10.npy, which fill_dtm.py keeps where the survey reaches and fills from Terrarium elsewhere.
if "$PY" -c 'import json,sys; sys.exit(0 if json.load(open("cities/dc/bake.json")).get("lidar") else 1)'; then
  mkdir -p "$G/hag"
  "$PY" tools/bake/fetch_hag.py "$G/hag"
  if [ ! -s "$G/ras/hag2.npy" ] || [ ! -s "$G/ras/dtm10.npy" ]; then
    rm -f "$G/ras/dtm10f.npy"
    "$PY" tools/bake/rasters.py "$G/hag" "$G/ras"
  fi
fi
[ -s "$G/ras/dtm10f.npy" ] || "$PY" tools/bake/fill_dtm.py "$G/ras"
CLIP="${DC_I3S_CLIP:-all}"
"$PY" cities/dc/bake/shell/fetch_i3s.py "$G/i3s" "$CLIP"
# The scene service has no dated snapshot. Once a bake records I3S_NODES_SHA256,
# a later download that does not match is refused instead of silently changing the tiles.
if [ -n "${I3S_NODES_SHA256:-}" ]; then
  got=$(sha256sum "$G/i3s/nodes.json" | awk '{print $1}')
  [ "$got" = "$I3S_NODES_SHA256" ] || { echo "10-fetch: I3S nodes $got do not match pinned $I3S_NODES_SHA256" >&2; exit 1; }
fi
if [ ! -s "$G/i3s/shell.pkl" ] || [ "$G/i3s/clip.json" -nt "$G/i3s/shell.pkl" ]; then
  "$PY" cities/dc/bake/shell/i3s_split.py "$G/i3s" "$G/i3s/shell.pkl"
fi
echo "10-fetch: clip=$CLIP shell ready"
