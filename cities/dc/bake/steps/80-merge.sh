#!/bin/sh
# Stream (a): decision gate + merge OSM/CC3D meshes into the shell pickle.
set -e
: "${ROOT:?run with: CITY=dc npm run bake}"
: "${G:?}"
PY=$G/venv/bin/python
[ -x "$PY" ] || PY=python3
"$PY" "$ROOT/cities/dc/bake/merge_landmarks.py" "$G/i3s/shell.pkl" "$G/i3s/buildings.pkl"
echo "80-merge: buildings.pkl ready"
