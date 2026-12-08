#!/bin/sh
# Stream (a): merge landmark meshes into the shell pickle. Pass-through until meshes exist (a3).
set -e
: "${ROOT:?run with: CITY=dc npm run bake}"
: "${G:?}"
PY=$G/venv/bin/python
[ -x "$PY" ] || PY=python3
"$PY" "$ROOT/cities/dc/bake/merge_landmarks.py" "$G/i3s/shell.pkl" "$G/i3s/buildings.pkl"
echo "80-merge: buildings.pkl ready"
