#!/bin/sh
# Stream (a): bake tiles, codec, stable checksum, tiles.env. Baked tiles stay out of git.
set -e
: "${ROOT:?run with: CITY=dc npm run bake}"
: "${G:?}" "${OUT:?}"
cd "$ROOT"
export CITY="${CITY:-dc}"
PY=$G/venv/bin/python
[ -x "$PY" ] || { echo "90-pack: missing $PY (run 10-fetch first)"; exit 1; }
[ -s "$G/i3s/buildings.pkl" ] || { echo "90-pack: missing $G/i3s/buildings.pkl (run 80-merge first)"; exit 1; }
rm -rf "$OUT/g" "$OUT/f" "$OUT/b" "$OUT/m" "$OUT/l" "$OUT/t"
mkdir -p "$OUT"
"$PY" tools/bake/bake.py "$G" "$OUT"
"$PY" tools/bake/shore.py "$G" "$OUT"
OUT="$OUT" "$PY" -c "import gzip,os; p=os.environ['OUT']+'/shore.bin.gz'; raw=gzip.decompress(open(p,'rb').read()); open(p,'wb').write(gzip.compress(raw, 6, mtime=0))"
"$PY" tools/bake/shapes.py "$G" "$OUT"
"$PY" tools/bake/codec.py "$OUT"
"$PY" cities/dc/bake/shell/prove.py "$G" "$OUT"
# Pin the published-archive checksum. The tar itself is gitignored under release/.
if [ -z "$(sed -n 's/^CITY_URL=//p' cities/dc/tiles.env)" ]; then
  printf 'CITY_FILE=\nCITY_SHA256=\nCITY_URL=%s\n' "https://github.com/asbadatala/living-dc/releases/download/city" > cities/dc/tiles.env
fi
sh tools/pack-city.sh
NODE_SHA=$(sha256sum "$G/i3s/nodes.json" | awk '{print $1}')
CLIP=$(sed -n 's/.*"clip": "\([^"]*\)".*/\1/p' "$G/i3s/clip.json" | head -1)
printf 'I3S_NODES_SHA256=%s\nI3S_CLIP=%s\nI3S_LAYER=%s\n' "$NODE_SHA" "$CLIP" \
  "https://services.arcgis.com/neT9SoYxizqTHZPH/arcgis/rest/services/3D_Buildings_2024_Maximum_Height_Web_Scene_WSL1/SceneServer" \
  >> cities/dc/tiles.env
echo "90-pack: tiles.env updated"
