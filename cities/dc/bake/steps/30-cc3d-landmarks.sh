#!/bin/sh
# Stream (c): Blended (CC BY 4.0) if the geometry gate passes, else the 2010
# Buildings_SLP layer. Meshes land in out/landmarks/cc3d/.
# CC3D_REDACTION_FILL=1 also writes the White House, Treasury, and EEOB.
# That fill is off unless the variable is set.
set -e
: "${ROOT:?run with: CITY=dc npm run bake}"
exec python3 "$ROOT/cities/dc/bake/landmarks_cc3d/extract.py"
