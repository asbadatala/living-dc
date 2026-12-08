"""Build OSM landmark meshes.

    python3 -m landmarks_osm EXTRACT.osm.pbf OUT_DIR [--ids a,b]
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

BAKE = Path(__file__).resolve().parents[1]
if str(BAKE) not in sys.path:
    sys.path.insert(0, str(BAKE))

from landmarks_osm.build import build_all  # noqa: E402


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="Emit OSM landmark meshes (ODbL).")
    parser.add_argument("source", help="Geofabrik .osm.pbf or an .osm XML fixture")
    parser.add_argument("out_dir", help="Directory for out/landmarks/osm/<id>.npz")
    parser.add_argument("--ids", default="", help="Comma-separated landmark ids (default: all)")
    args = parser.parse_args(argv)
    ids = [part for part in args.ids.split(",") if part]
    build_all(args.source, args.out_dir, ids or None)


if __name__ == "__main__":
    main()
