"""DCGIS Buildings 3D Scene 2024 (I3S, CC BY 4.0).

Vertices in the Draco buffer are metre offsets from the node OBB centre in EPSG:3857
(the layer's vertexCRS). There is no i3s-scale_x/y on this service; Boston's geographic
scale must not be applied. Z is elevation in metres, added to the OBB centre Z.
"""
from __future__ import annotations

import gzip
import json
import math
import os
import struct
import sys
from typing import Iterable

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
BAKE = os.path.dirname(HERE)
sys.path.insert(0, BAKE)
from common.geo import lonlat_to_local_batch  # noqa: E402

LAYER = (
    "https://services.arcgis.com/neT9SoYxizqTHZPH/arcgis/rest/services/"
    "3D_Buildings_2024_Maximum_Height_Web_Scene_WSL1/SceneServer/layers/0"
)
# Section 9 downtown box. a2 passes --clip all (the whole layer).
DOWNTOWN = {"south": 38.872, "west": -77.060, "north": 38.903, "east": -77.000}
R_MERC = 20037508.342789244
TILE = 1000  # tools/bake/geo.py TILE; buildings are binned on the same grid
ATTRIBUTION = "DCGIS Buildings 3D Scene 2024, District of Columbia, CC BY 4.0"


def mercator(lon: float, lat: float) -> tuple[float, float]:
    x = lon * R_MERC / 180.0
    y = math.log(math.tan(math.radians(90.0 + lat) / 2.0)) * R_MERC / math.pi
    return x, y


def mercator_to_lonlat(x: np.ndarray, y: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    lon = np.asarray(x, dtype=np.float64) * 180.0 / R_MERC
    lat = np.degrees(np.arctan(np.sinh(np.asarray(y, dtype=np.float64) * math.pi / R_MERC)))
    return lon, lat


def _rotmat(q: Iterable[float]) -> np.ndarray:
    x, y, z, w = (float(v) for v in q)
    return np.array(
        [
            [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
            [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
            [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
        ],
        dtype=np.float64,
    )


def obb_aabb_xy(node: dict) -> tuple[float, float, float, float]:
    """Axis-aligned extent of the oriented box, in vertex CRS metres (EPSG:3857)."""
    c = np.asarray(node["obb"]["center"], dtype=np.float64)
    h = np.asarray(node["obb"]["halfSize"], dtype=np.float64)
    R = _rotmat(node["obb"]["quaternion"])
    corners = [c + R @ (h * np.array([sx, sy, sz], dtype=np.float64)) for sx in (-1.0, 1.0) for sy in (-1.0, 1.0) for sz in (-1.0, 1.0)]
    a = np.vstack(corners)
    return float(a[:, 0].min()), float(a[:, 1].min()), float(a[:, 0].max()), float(a[:, 1].max())


def intersects_box(node: dict, box: dict) -> bool:
    x0, y0 = mercator(box["west"], box["south"])
    x1, y1 = mercator(box["east"], box["north"])
    a0, b0, a1, b1 = obb_aabb_xy(node)
    return not (a1 < x0 or a0 > x1 or b1 < y0 or b0 > y1)


def gunzip(raw: bytes) -> bytes:
    return gzip.decompress(raw) if raw[:2] == b"\x1f\x8b" else raw


def _scale(raw: bytes, key: bytes) -> float | None:
    i = raw.find(key)
    if i < 0 or i > 800:
        return None
    return struct.unpack_from("<d", raw, i + len(key) + 1)[0]


def decode_draco(raw: bytes, obb: dict) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Return local-frame vertices (V,3) float64, triangles (T,3) int32, per-vertex feature ids."""
    import DracoPy

    blob = gunzip(raw)
    if blob[:5] != b"DRACO":
        raise ValueError("geometry is not a Draco buffer")
    mesh = DracoPy.decode(blob)
    P = np.asarray(mesh.points, dtype=np.float64)
    sx = _scale(blob, b"i3s-scale_x")
    sy = _scale(blob, b"i3s-scale_y")
    if sx is not None:
        P[:, 0] *= sx
    if sy is not None:
        P[:, 1] *= sy
    c = obb["center"]
    lon, lat = mercator_to_lonlat(P[:, 0] + c[0], P[:, 1] + c[1])
    xy = lonlat_to_local_batch(lon, lat)
    verts = np.column_stack([xy[:, 0], xy[:, 1], P[:, 2] + c[2]])
    faces = np.asarray(mesh.faces, dtype=np.int32)
    feat = np.zeros(len(P), dtype=np.int32)
    for attr in mesh.attributes or []:
        if attr.get("num_components") == 1 and "data" in attr:
            feat = np.asarray(attr["data"], dtype=np.int64).reshape(-1).astype(np.int32)
            break
    return verts, faces, feat


def weld_feature(verts: np.ndarray, faces: np.ndarray) -> tuple[np.ndarray, np.ndarray] | None:
    """Weld vertices to 1/16 m, drop duplicate and bottom faces. None when nothing remains."""
    if len(faces) < 1:
        return None
    key = np.round(verts[faces.ravel()] * 16.0).astype(np.int64)
    uniq, inv = np.unique(key, axis=0, return_inverse=True)
    f2 = inv.reshape(-1, 3)
    ok = (f2[:, 0] != f2[:, 1]) & (f2[:, 1] != f2[:, 2]) & (f2[:, 0] != f2[:, 2])
    f2 = f2[ok]
    if len(f2) < 2:
        return None
    order = np.sort(f2, axis=1)
    _, keep = np.unique(order, axis=0, return_index=True)
    f2 = f2[np.sort(keep)]
    v = uniq.astype(np.float64) / 16.0
    z0 = v[:, 2].min()
    tri = v[f2]
    nz = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
    norm = np.linalg.norm(nz, axis=1) + 1e-9
    flat = np.abs(nz[:, 2]) > 0.98 * norm
    bot = flat & (tri[:, :, 2].max(1) < z0 + 0.4) & (v[:, 2].max() - z0 > 2.0)
    f2 = f2[~bot]
    if len(f2) < 2:
        return None
    return v, f2.astype(np.int32)


def split_buildings(verts: np.ndarray, faces: np.ndarray, feat: np.ndarray, node_id: int) -> list[tuple]:
    """One welded mesh per feature id. Each item is (name, kind, verts f32, faces i32)."""
    if len(faces) == 0:
        return []
    ff = feat[faces[:, 0]] if len(feat) == len(verts) else np.zeros(len(faces), dtype=np.int32)
    order = np.argsort(ff, kind="stable")
    faces = faces[order]
    ff = ff[order]
    out = []
    for fid in np.unique(ff):
        sl = faces[ff == fid]
        welded = weld_feature(verts, sl)
        if welded is None:
            continue
        v, f = welded
        out.append((f"i3s-{node_id}-{int(fid)}", "i3s2024", v.astype(np.float32), f))
    return out


def tile_of(verts: np.ndarray) -> tuple[int, int]:
    c = (verts[:, :2].min(0) + verts[:, :2].max(0)) / 2.0
    return int(math.floor(float(c[0]) / TILE)), int(math.floor(float(c[1]) / TILE))


def load_nodes(path: str) -> list[dict]:
    return json.load(open(path, encoding="utf8"))


def leaves(nodes: list[dict]) -> list[dict]:
    return [n for n in nodes if n.get("mesh") and not n.get("children")]
