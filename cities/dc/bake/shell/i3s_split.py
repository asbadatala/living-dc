"""Decode cached DC I3S leaves into a building pickle the engine hook can draw.

Output: dict[(tile_x, tile_y)] -> [(name, kind, verts float32 Nx3, faces int32 Mx3), ...]
in the city local frame (x east, y north, z up). Duplicate models that repeat across
overlapping nodes are dropped.
"""
from __future__ import annotations

import collections
import json
import os
import pickle
import sys

from i3s import decode_draco, leaves, split_buildings, tile_of


def _node_by_resource(nodes: list[dict]) -> dict[int, dict]:
    out = {}
    for n in leaves(nodes):
        out[int(n["mesh"]["geometry"]["resource"])] = n
    return out


def buildings_from_dir(src: str) -> dict:
    nodes = json.load(open(os.path.join(src, "nodes.json"), encoding="utf8"))
    by_id = _node_by_resource(nodes)
    clip = json.load(open(os.path.join(src, "clip.json"), encoding="utf8"))
    tiles: dict = collections.defaultdict(list)
    seen: set = set()
    n_b = 0
    n_tri = 0
    for gid in clip["leaves"]:
        path = os.path.join(src, f"{gid}.drc")
        if not os.path.exists(path):
            continue
        node = by_id.get(int(gid))
        if node is None:
            continue
        raw = open(path, "rb").read()
        try:
            verts, faces, feat = decode_draco(raw, node["obb"])
        except Exception as e:
            print("decode failed", gid, e, flush=True)
            continue
        for b in split_buildings(verts, faces, feat, int(gid)):
            v = b[2]
            c = (v.min(0) + v.max(0)) / 2.0
            key = (round(float(c[0]), 1), round(float(c[1]), 1), round(float(v[:, 2].max()), 1), len(b[3]))
            if key in seen:
                continue
            seen.add(key)
            tiles[tile_of(v)].append(b)
            n_b += 1
            n_tri += len(b[3])
    for k in tiles:
        tiles[k].sort(key=lambda b: (b[0], round(float(b[2][:, 0].mean()), 2), round(float(b[2][:, 1].mean()), 2)))
    print(f"split {n_b} buildings {n_tri} tris {len(tiles)} tiles", flush=True)
    return dict(tiles)


def main() -> None:
    src, dest = sys.argv[1], sys.argv[2]
    tiles = buildings_from_dir(src)
    os.makedirs(os.path.dirname(dest) or ".", exist_ok=True)
    pickle.dump(tiles, open(dest, "wb"), protocol=5)
    print("wrote", dest, flush=True)


if __name__ == "__main__":
    main()
