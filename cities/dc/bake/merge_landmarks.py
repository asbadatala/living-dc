"""Merge landmark meshes into the I3S shell pickle.

With no files under out/landmarks/<source>/<id>.npz this is a pass-through (a1 and a2).
When a mesh is present, shell buildings whose centroid falls inside that landmark's cut
are removed and the landmark mesh is inserted on the same tile grid. a3 depends on this.
"""
from __future__ import annotations

import os
import pickle
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(HERE)))
sys.path.insert(0, HERE)
from common.geo import lonlat_to_local  # noqa: E402
from common.landmark_types import load_manifest, load_npz  # noqa: E402
from shell.i3s import TILE  # noqa: E402


def _centroid(verts: np.ndarray) -> np.ndarray:
    return (verts[:, :2].min(0) + verts[:, :2].max(0)) / 2.0


def _inside(xy: np.ndarray, lm) -> bool:
    x, y = lonlat_to_local(lm.lon, lm.lat)
    return float((xy[0] - x) ** 2 + (xy[1] - y) ** 2) <= lm.cut_radius_m ** 2


def merge(shell: dict, manifest_path: str, landmark_root: str) -> tuple[dict, int]:
    manifest = load_manifest(manifest_path)
    found = []
    for lm in manifest.landmarks:
        path = os.path.join(landmark_root, lm.source, f"{lm.id}.npz")
        if os.path.isfile(path):
            found.append((lm, path))
    if not found:
        return shell, 0
    cuts = [lm for lm, _ in found]
    out: dict = {}
    dropped = 0
    for key, buildings in shell.items():
        kept = []
        for b in buildings:
            xy = _centroid(np.asarray(b[2]))
            if any(_inside(xy, lm) for lm in cuts):
                dropped += 1
                continue
            kept.append(b)
        if kept:
            out[key] = kept
    for lm, path in found:
        mesh = load_npz(path, type("M", (), {"id": lm.id, "name": lm.name, "source": lm.source, "attribution": "merged"})())
        v = np.asarray(mesh.vertices, dtype=np.float32)
        f = np.asarray(mesh.triangles, dtype=np.int32)
        c = _centroid(v)
        key = (int(np.floor(c[0] / TILE)), int(np.floor(c[1] / TILE)))
        out.setdefault(key, []).append((lm.id, lm.source, v, f))
    return out, dropped


def main() -> None:
    src, dest = sys.argv[1], sys.argv[2]
    manifest = os.path.join(HERE, "landmarks.json")
    landmark_root = os.path.join(ROOT, "out", "landmarks")
    shell = pickle.load(open(src, "rb"))
    merged, dropped = merge(shell, manifest, landmark_root)
    for k in merged:
        merged[k].sort(key=lambda b: b[0])
    os.makedirs(os.path.dirname(dest) or ".", exist_ok=True)
    pickle.dump(merged, open(dest, "wb"), protocol=5)
    n = sum(len(v) for v in merged.values())
    if dropped:
        print(f"merge: dropped {dropped} shell buildings under landmark cuts; {n} remain", flush=True)
    else:
        print(f"merge: pass-through, {n} buildings, no landmark meshes", flush=True)


if __name__ == "__main__":
    main()
