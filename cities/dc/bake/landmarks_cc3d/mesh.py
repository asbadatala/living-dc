"""Local-frame meshes, weld, and the numeric gates for one landmark."""
from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np

from geo import LAT0, LON0, M_LAT, M_LON
from i3s16 import I3SGeometry, feature_arrays
from landmark_types import LandmarkMesh

# WGS84 sphere used by EPSG:3857.
MERCATOR_R = 20037508.342789244


class MeshError(ValueError):
    pass


@dataclass
class MeshStats:
    vertices: int
    triangles: int
    height: float
    zmin: float
    zmax: float
    dx: float
    dy: float
    crown: float
    tip: float
    centroid_x: float
    centroid_y: float

    @property
    def long(self) -> float:
        return max(self.dx, self.dy)

    @property
    def short(self) -> float:
        return min(self.dx, self.dy)


@dataclass
class Candidate:
    layer: str
    node_id: str
    feature_id: int
    vertices: np.ndarray
    triangles: np.ndarray
    mats: np.ndarray
    stats: MeshStats
    attribution: str


def apply_anchor(positions: np.ndarray, anchor: np.ndarray) -> np.ndarray:
    """Add the node anchor when positions are local metre offsets.

    Uncompressed I3S buffers store offsets from the node anchor (OBB or MBS
    centre). A buffer that is already absolute Web Mercator is left alone.
    """
    pos = np.asarray(positions, np.float64)
    if pos.size and float(np.median(np.abs(pos[:, 0]))) > 1_000_000:
        return pos.copy()
    return pos + np.asarray(anchor, np.float64)


def mercator_to_local(xyz: np.ndarray) -> np.ndarray:
    """EPSG:3857 metres + orthometric z -> city frame (east, north, up)."""
    xyz = np.asarray(xyz, np.float64)
    lon = xyz[:, 0] * 180.0 / MERCATOR_R
    lat = np.degrees(np.arctan(np.sinh(xyz[:, 1] * math.pi / MERCATOR_R)))
    east = (lon - LON0) * M_LON
    north = (lat - LAT0) * M_LAT
    return np.column_stack([east, north, xyz[:, 2]])


def target_local(lon: float, lat: float) -> tuple[float, float]:
    return ((lon - LON0) * M_LON, (lat - LAT0) * M_LAT)


def _span(xyz: np.ndarray, mask: np.ndarray) -> float:
    if int(mask.sum()) == 0:
        return 0.0
    dx = float(xyz[mask, 0].max() - xyz[mask, 0].min())
    dy = float(xyz[mask, 1].max() - xyz[mask, 1].min())
    return max(dx, dy)


def stats_of(vertices: np.ndarray, triangles: np.ndarray) -> MeshStats:
    v = np.asarray(vertices, np.float64)
    if len(v) == 0:
        raise MeshError("mesh has no vertices")
    z = v[:, 2]
    z0 = float(z.min())
    z1 = float(z.max())
    height = z1 - z0
    upper = z >= z0 + 0.80 * height if height > 0 else np.ones(len(v), dtype=bool)
    tip = z >= z0 + 0.96 * height if height > 0 else np.ones(len(v), dtype=bool)
    return MeshStats(
        vertices=int(len(v)),
        triangles=int(len(triangles)),
        height=height,
        zmin=z0,
        zmax=z1,
        dx=float(v[:, 0].max() - v[:, 0].min()),
        dy=float(v[:, 1].max() - v[:, 1].min()),
        crown=_span(v, upper),
        tip=_span(v, tip),
        centroid_x=float(v[:, 0].mean()),
        centroid_y=float(v[:, 1].mean()),
    )


def passes(kind: str, stats: MeshStats) -> bool:
    """True when a mesh is the landmark, not a slab, a ground pad, or a hole."""
    if kind == "obelisk":
        # 555 ft obelisk: ~169 m tall, ~10.5 m at the pyramidion, a point at the tip.
        return (
            160.0 <= stats.height <= 180.0
            and stats.tip < 1.0
            and 8.0 <= stats.crown <= 16.0
            and stats.vertices >= 8
        )
    if kind == "castle":
        # Long sandstone range with towers, about 44 m to the tallest tower.
        return stats.height >= 35.0 and stats.long >= 100.0 and stats.short <= 70.0 and stats.vertices >= 100
    if kind == "dome":
        # Jefferson dome: the crown is a small fraction of the footprint.
        return (
            stats.height >= 45.0
            and stats.long >= 120.0
            and stats.crown <= 25.0
            and stats.crown < 0.25 * stats.long
            and stats.vertices >= 400
        )
    if kind == "capitol":
        # Dome on a long north-south base. A flat roof would keep a wide tip.
        return (
            65.0 <= stats.height <= 95.0
            and stats.long >= 180.0
            and stats.short >= 70.0
            and stats.crown <= 40.0
            and stats.tip < 25.0
            and stats.vertices >= 150
        )
    if kind == "cathedral":
        # Towers on a hill church: the top is narrower than the footprint, not a slab.
        return (
            70.0 <= stats.height <= 110.0
            and stats.short >= 100.0
            and stats.tip <= 40.0
            and stats.tip < 0.35 * max(stats.long, 1.0)
            and stats.vertices >= 150
        )
    if kind == "house":
        return 18.0 <= stats.height <= 70.0 and stats.long >= 50.0 and stats.vertices >= 40
    raise MeshError(f"unknown landmark kind {kind!r}")


def explain(kind: str, stats: MeshStats | None) -> str:
    if stats is None:
        return "no feature in range"
    flag = "PASS" if passes(kind, stats) else "FAIL"
    return (
        f"{flag} h={stats.height:.2f} z={stats.zmin:.2f}..{stats.zmax:.2f} "
        f"dx={stats.dx:.1f} dy={stats.dy:.1f} crown={stats.crown:.1f} tip={stats.tip:.1f} "
        f"verts={stats.vertices} tris={stats.triangles}"
    )


def _materials(kind: str, local: np.ndarray, triangles: np.ndarray) -> np.ndarray:
    mats = np.array(["stone"] * len(triangles), dtype=object)
    if kind not in ("dome", "capitol") or len(triangles) == 0:
        return mats
    tri = local[triangles]
    centre = tri.mean(axis=1)
    z0 = float(local[:, 2].min())
    z1 = float(local[:, 2].max())
    height = z1 - z0
    if height <= 0:
        return mats
    # Dome shell above the wings. LOC is copper; the Capitol dome is painted iron.
    tag = "copper" if kind == "dome" else "metal"
    xy = local[:, :2].mean(axis=0)
    reach = 22.0 if kind == "dome" else 30.0
    top = centre[:, 2] >= z0 + 0.55 * height
    near = np.hypot(centre[:, 0] - xy[0], centre[:, 1] - xy[1]) <= reach
    mats[top & near] = tag
    return mats


def weld(
    vertices: np.ndarray, triangles: np.ndarray, mats: np.ndarray
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Weld vertices to 1 mm and drop degenerate or duplicate faces.

    That is the whole reduction. A second decimation pass would sand the
    Monument taper and the Capitol and Library of Congress domes, which are
    already a few hundred to about 1,600 vertices.
    """
    v = np.asarray(vertices, np.float64)
    tri = np.asarray(triangles, np.int64)
    if len(tri) == 0:
        raise MeshError("mesh has no triangles")
    key = np.round(v * 1000.0).astype(np.int64)
    _, first, inverse = np.unique(key, axis=0, return_index=True, return_inverse=True)
    order = np.argsort(first)
    remap = np.empty(len(first), dtype=np.int64)
    remap[order] = np.arange(len(order))
    welded = v[first[order]]
    tri = remap[inverse][tri]
    ok = (tri[:, 0] != tri[:, 1]) & (tri[:, 1] != tri[:, 2]) & (tri[:, 0] != tri[:, 2])
    tri = tri[ok]
    mats = np.asarray(mats, dtype=object)[ok]
    if len(tri) == 0:
        raise MeshError("every face collapsed during weld")
    signed = np.sort(tri, axis=1)
    _, keep = np.unique(signed, axis=0, return_index=True)
    keep = np.sort(keep)
    tri = tri[keep]
    mats = mats[keep]
    return welded.astype(np.float32), tri.astype(np.int32), mats


def min_distance(local: np.ndarray, east: float, north: float) -> float:
    if len(local) == 0:
        return math.inf
    return float(np.hypot(local[:, 0] - east, local[:, 1] - north).min())


def candidate_from_feature(
    geom: I3SGeometry,
    index: int,
    anchor: np.ndarray,
    *,
    kind: str,
    layer: str,
    node_id: str,
    attribution: str,
) -> Candidate:
    pos, triangles = feature_arrays(geom, index)
    local = mercator_to_local(apply_anchor(pos, anchor))
    mats = _materials(kind, local, triangles)
    vertices, triangles, mats = weld(local, triangles, mats)
    stats = stats_of(vertices, triangles)
    return Candidate(
        layer=layer,
        node_id=node_id,
        feature_id=int(geom.feature_ids[index]),
        vertices=vertices,
        triangles=triangles,
        mats=mats,
        stats=stats,
        attribution=attribution,
    )


def to_landmark(target_id: str, target_name: str, candidate: Candidate) -> LandmarkMesh:
    return LandmarkMesh(
        id=target_id,
        name=target_name,
        source="cc3d",
        attribution=candidate.attribution,
        vertices=candidate.vertices,
        triangles=candidate.triangles,
        face_mats=candidate.mats,
    )


def prefer(blended: Candidate | None, slp: Candidate | None) -> Candidate | None:
    """Use the Blended mesh when it passed the gate; otherwise the 2010 mesh."""
    return blended if blended is not None else slp


def better(a: Candidate | None, b: Candidate | None) -> Candidate | None:
    if a is None:
        return b
    if b is None:
        return a
    if b.stats.height > a.stats.height + 0.5:
        return b
    if a.stats.height > b.stats.height + 0.5:
        return a
    return b if b.stats.vertices > a.stats.vertices else a
