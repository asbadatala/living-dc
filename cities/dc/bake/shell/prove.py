"""Numeric proof for the baked shell. Prints tile counts and landmark cells. No images."""
from __future__ import annotations

import json
import math
import os
import pickle
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
BAKE = os.path.dirname(HERE)
sys.path.insert(0, BAKE)
from common.geo import M_LAT, M_LON, LAT0, LON0  # noqa: E402

WATCH = (
    "us-capitol",
    "washington-monument",
    "lincoln-memorial",
    "jefferson-memorial",
    "white-house",
)


def local(lon: float, lat: float) -> tuple[float, float]:
    return (lon - LON0) * M_LON, (lat - LAT0) * M_LAT


def main() -> None:
    geo, out = sys.argv[1], sys.argv[2]
    meta = json.load(open(os.path.join(out, "meta.json"), encoding="utf8"))
    tiles = meta["tiles"]
    print("meta.v", meta.get("v"))
    print("tile_counts", {k: len(tiles.get(k, [])) for k in ("g", "f", "b", "m", "l", "t")})
    buildings = pickle.load(open(os.path.join(geo, "i3s", "buildings.pkl"), "rb"))
    manifest = json.load(open(os.path.join(BAKE, "landmarks.json"), encoding="utf8"))
    by_id = {lm["id"]: lm for lm in manifest["landmarks"]}
    print("buildings", sum(len(v) for v in buildings.values()), "tiles_with_buildings", len(buildings))
    for lid in WATCH:
        lm = by_id[lid]
        x, y = local(lm["lon"], lm["lat"])
        key = (math.floor(x / 1000.0), math.floor(y / 1000.0))
        group = buildings.get(key, [])
        tris = sum(len(b[3]) for b in group)
        print(f"cell {lid} tile {key[0]}_{key[1]} buildings {len(group)} tris {tris}")
        if not group:
            raise SystemExit(f"no buildings in the cell containing {lid}")
    bset = {tuple(t) for t in tiles.get("b", [])}
    mset = {tuple(t) for t in tiles.get("m", [])}
    for lid in WATCH:
        lm = by_id[lid]
        x, y = local(lm["lon"], lm["lat"])
        key = (math.floor(x / 1000.0), math.floor(y / 1000.0))
        if key not in bset and key not in mset:
            raise SystemExit(f"meta.json has no building tile for {lid} at {key}")
    shapes_path = os.path.join(out, "shapes.json")
    shapes = json.load(open(shapes_path, encoding="utf8"))
    rail = shapes.get("rail") or {}
    names = sorted((r.get("name") or "") for r in rail.values())
    print("rail_routes", len(rail), "names", names)
    if len(rail) < 6:
        raise SystemExit(f"expected at least 6 Metro rail routes, found {len(rail)}")
    print("proof ok", flush=True)


if __name__ == "__main__":
    main()
