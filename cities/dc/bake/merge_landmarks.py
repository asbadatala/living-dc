"""Merge landmark meshes into the I3S shell pickle (integration a3)."""
from __future__ import annotations

import os
import pickle
import sys
from pathlib import Path

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(HERE)))
sys.path.insert(0, HERE)
from common.geo import lonlat_to_local  # noqa: E402
from common.landmark_types import load_manifest, load_npz  # noqa: E402
from landmark_decision import run_gate  # noqa: E402
from shell.i3s import TILE  # noqa: E402


def _footprint_xy(verts: np.ndarray) -> tuple[float, float, float, float]:
    xy = np.asarray(verts[:, :2], dtype=np.float64)
    return float(xy[:, 0].min()), float(xy[:, 1].min()), float(xy[:, 0].max()), float(xy[:, 1].max())


def _centroid(verts: np.ndarray) -> np.ndarray:
    return (verts[:, :2].min(0) + verts[:, :2].max(0)) / 2.0


def _inside_circle(xy: np.ndarray, lm) -> bool:
    x, y = lonlat_to_local(lm.lon, lm.lat)
    return float((xy[0] - x) ** 2 + (xy[1] - y) ** 2) <= lm.cut_radius_m ** 2


def _inside_poly(xy: np.ndarray, lm) -> bool:
    if not lm.cut_polygon:
        return _inside_circle(xy, lm)
    from shapely.geometry import Point, Polygon

    poly = Polygon([(p[0], p[1]) for p in lm.cut_polygon])
    px, py = lonlat_to_local(lm.lon, lm.lat)
    pt = Point(float(xy[0]), float(xy[1]))
    # cut_polygon is lon/lat; convert ring to local
    ring = [lonlat_to_local(lon, lat) for lon, lat in lm.cut_polygon]
    local_poly = Polygon(ring)
    return local_poly.contains(pt) or local_poly.distance(pt) < 1.0


def _building_hits_cut(verts: np.ndarray, lm) -> bool:
    xy = np.asarray(verts[:, :2], dtype=np.float64)
    if lm.cut_polygon:
        from shapely.geometry import Point, Polygon

        ring = [lonlat_to_local(lon, lat) for lon, lat in lm.cut_polygon]
        local_poly = Polygon(ring)
        for x, y in xy:
            if local_poly.contains(Point(float(x), float(y))):
                return True
        c = _centroid(xy)
        return local_poly.contains(Point(float(c[0]), float(c[1])))
    lx, ly = lonlat_to_local(lm.lon, lm.lat)
    r2 = lm.cut_radius_m ** 2
    d2 = (xy[:, 0] - lx) ** 2 + (xy[:, 1] - ly) ** 2
    if bool((d2 <= r2).any()):
        return True
    c = _centroid(xy)
    return float((c[0] - lx) ** 2 + (c[1] - ly) ** 2) <= r2


def merge(shell: dict, manifest_path: str, landmark_root: str) -> tuple[dict, int, list[str]]:
    manifest = load_manifest(manifest_path)
    found = []
    missing = []
    for lm in manifest.landmarks:
        path = os.path.join(landmark_root, lm.source, f"{lm.id}.npz")
        if os.path.isfile(path):
            found.append((lm, path))
        else:
            missing.append(lm.id)
    out: dict = {}
    dropped = 0
    cuts = [lm for lm, _ in found]
    for key, buildings in shell.items():
        kept = []
        for b in buildings:
            v = np.asarray(b[2])
            if any(_building_hits_cut(v, lm) for lm in cuts):
                dropped += 1
                continue
            kept.append(b)
        if kept:
            out[key] = kept
    injected = []
    for lm, path in found:
        mesh = load_npz(
            path,
            type("M", (), {"id": lm.id, "name": lm.name, "source": lm.source, "attribution": "merged"})(),
        )
        v = np.asarray(mesh.vertices, dtype=np.float32)
        f = np.asarray(mesh.triangles, dtype=np.int32)
        c = _centroid(v)
        key = (int(np.floor(c[0] / TILE)), int(np.floor(c[1] / TILE)))
        out.setdefault(key, []).append((lm.id, lm.source, v, f))
        injected.append(lm.id)
        print(
            f"merge: injected {lm.id} from {lm.source} at tile {key[0]}_{key[1]} "
            f"verts {len(v)} tris {len(f)} cut {lm.cut_radius_m} m",
            flush=True,
        )
    return out, dropped, missing


def main() -> None:
    src, dest = sys.argv[1], sys.argv[2]
    manifest_path = Path(HERE) / "landmarks.json"
    public_manifest = Path(ROOT) / "cities" / "dc" / "landmarks.json"
    landmark_root = Path(ROOT) / "out" / "landmarks"
    decisions = run_gate(manifest_path, landmark_root)
    public_manifest.write_text(manifest_path.read_text(encoding="utf8"), encoding="utf8")
    for lid, detail in decisions.items():
        print(f"decision {lid}: {detail.get('reason')}", flush=True)
    shell = pickle.load(open(src, "rb"))
    merged, dropped, missing = merge(shell, str(manifest_path), str(landmark_root))
    for k in merged:
        merged[k].sort(key=lambda b: b[0])
    os.makedirs(os.path.dirname(dest) or ".", exist_ok=True)
    pickle.dump(merged, open(dest, "wb"), protocol=5)
    n = sum(len(v) for v in merged.values())
    landmarks = sum(1 for items in merged.values() for b in items if b[1] in ("osm", "cc3d"))
    shell_left = sum(1 for items in merged.values() for b in items if b[1] not in ("osm", "cc3d"))
    print(
        f"merge: dropped {dropped} shell buildings; injected {landmarks} landmark meshes; "
        f"{shell_left} shell buildings remain",
        flush=True,
    )
    if missing:
        print(f"merge: note — no mesh for {', '.join(missing)} (shell only)", flush=True)


if __name__ == "__main__":
    main()