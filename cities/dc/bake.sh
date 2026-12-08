#!/bin/sh
# Washington DC bake: numbered steps under bake/steps/ (one owner per file).
# Run via:  CITY=dc npm run bake   (tools/bake.sh sets ROOT, G, OUT, PYTHONPATH)
set -e
: "${ROOT:?run with: CITY=dc npm run bake}"
cd "$ROOT"
STEPDIR="$ROOT/cities/dc/bake/steps"
mkdir -p "${G:=$ROOT/.geo/dc}" "${OUT:=$ROOT/out/dc}" "$ROOT/out"
export G OUT
for step in 10-fetch 20-osm-landmarks 30-cc3d-landmarks 80-merge 90-pack; do
  script="$STEPDIR/${step}.sh"
  if [ ! -f "$script" ]; then
    echo "bake: missing step $STEPDIR/${step}.sh" >&2
    exit 1
  fi
  echo "==> $step"
  set +e
  sh "$script"
  code=$?
  set -e
  if [ "$code" -eq 0 ]; then
    continue
  fi
  echo "bake: step ${step}.sh failed (exit $code). Implement this step next (see cities/dc/README.md stream owners)." >&2
  exit "$code"
done
echo "bake: all steps complete"