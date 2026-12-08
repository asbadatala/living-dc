"""Neutral landmark mesh types and validation (contract frozen at PR1)."""
from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Iterable, Literal, Optional, Sequence

import numpy as np

Source = Literal["osm", "cc3d", "i3s2024"]
MatTag = Literal["stone", "copper", "glass", "marble", "roof", "metal", "default"]
ALLOWED_SOURCES = frozenset({"osm", "cc3d", "i3s2024"})
ALLOWED_MATS = frozenset({"stone", "copper", "glass", "marble", "roof", "metal", "default"})


@dataclass
class LandmarkMesh:
    id: str
    name: str
    source: Source
    attribution: str
    vertices: np.ndarray
    triangles: np.ndarray
    face_mats: Optional[np.ndarray] = None

    def __post_init__(self) -> None:
        validate_mesh(self)


class LandmarkValidationError(ValueError):
    pass


def _err(msg: str) -> None:
    raise LandmarkValidationError(msg)


def validate_mesh(mesh: LandmarkMesh) -> None:
    if not mesh.id or not isinstance(mesh.id, str):
        _err("id must be a non-empty string")
    if not mesh.name:
        _err("name is required")
    if mesh.source not in ALLOWED_SOURCES:
        _err(f"source must be one of {sorted(ALLOWED_SOURCES)}")
    if not mesh.attribution:
        _err("attribution is required")

    v = np.asarray(mesh.vertices)
    if v.dtype != np.float32:
        v = v.astype(np.float32)
    if v.ndim != 2 or v.shape[1] != 3:
        _err("vertices must have shape (V, 3)")
    if not np.isfinite(v).all():
        _err("vertices must be finite")

    t = np.asarray(mesh.triangles)
    if t.dtype != np.int32:
        t = t.astype(np.int32)
    if t.ndim != 2 or t.shape[1] != 3:
        _err("triangles must have shape (T, 3)")
    if (t < 0).any() or (t >= len(v)).any():
        _err("triangle indices out of range for vertices")
    degenerate = (t[:, 0] == t[:, 1]) | (t[:, 1] == t[:, 2]) | (t[:, 0] == t[:, 2])
    if degenerate.any():
        _err("degenerate triangles are not allowed")

    if mesh.face_mats is not None:
        mats = np.asarray(mesh.face_mats)
        if len(mats) != len(t):
            _err("face_mats length must match triangle count")
        for m in mats:
            if m not in ALLOWED_MATS:
                _err(f"unknown material tag: {m}")


@dataclass
class ManifestLandmark:
    id: str
    name: str
    lat: float
    lon: float
    source: Source
    cut_radius_m: float
    cut_polygon: Optional[Sequence[Sequence[float]]] = None


@dataclass
class LandmarkManifest:
    v: int
    landmarks: list[ManifestLandmark] = field(default_factory=list)


def load_manifest(path: Path | str) -> LandmarkManifest:
    raw = json.loads(Path(path).read_text(encoding="utf8"))
    if raw.get("v") != 1:
        _err('landmarks.json "v" must be 1')
    items = raw.get("landmarks")
    if not isinstance(items, list) or not items:
        _err("landmarks array is required")
    out: list[ManifestLandmark] = []
    ids: set[str] = set()
    for entry in items:
        lid = entry.get("id")
        if not lid or lid in ids:
            _err(f"duplicate or missing landmark id: {lid!r}")
        ids.add(lid)
        src = entry.get("source")
        if src not in ALLOWED_SOURCES:
            _err(f"{lid}: invalid source {src!r}")
        lat, lon = entry.get("lat"), entry.get("lon")
        if not isinstance(lat, (int, float)) or not isinstance(lon, (int, float)):
            _err(f"{lid}: lat/lon required")
        if not (-90 <= lat <= 90 and -180 <= lon <= 180):
            _err(f"{lid}: lat/lon out of range")
        cut = entry.get("cutRadiusM")
        if not isinstance(cut, (int, float)) or cut <= 0:
            _err(f"{lid}: cutRadiusM must be positive")
        poly = entry.get("cutPolygon")
        if poly is not None:
            if not isinstance(poly, list) or len(poly) < 3:
                _err(f"{lid}: cutPolygon needs at least 3 [lon,lat] pairs")
        out.append(
            ManifestLandmark(
                id=lid,
                name=entry.get("name") or lid,
                lat=float(lat),
                lon=float(lon),
                source=src,
                cut_radius_m=float(cut),
                cut_polygon=poly,
            )
        )
    return LandmarkManifest(v=1, landmarks=out)


def save_npz(mesh: LandmarkMesh, path: Path | str) -> None:
    validate_mesh(mesh)
    v = np.asarray(mesh.vertices, dtype=np.float32)
    t = np.asarray(mesh.triangles, dtype=np.int32)
    attrs = mesh.face_mats
    if attrs is None:
        attrs = np.array(["default"] * len(t), dtype=object)
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(path, vertices=v, triangles=t, attrs=np.asarray(attrs, dtype=object))


def load_npz(path: Path | str, meta: LandmarkMesh) -> LandmarkMesh:
    z = np.load(path, allow_pickle=True)
    return LandmarkMesh(
        id=meta.id,
        name=meta.name,
        source=meta.source,
        attribution=meta.attribution,
        vertices=z["vertices"],
        triangles=z["triangles"],
        face_mats=z.get("attrs"),
    )


def tetrahedron_example() -> LandmarkMesh:
    """Tiny valid mesh for tests (monument-scale pyramid near origin)."""
    v = np.array(
        [
            [0.0, 0.0, 0.0],
            [10.0, 0.0, 0.0],
            [5.0, 8.66, 0.0],
            [5.0, 2.89, 15.0],
        ],
        dtype=np.float32,
    )
    t = np.array([[0, 1, 2], [0, 1, 3], [1, 2, 3], [2, 0, 3]], dtype=np.int32)
    return LandmarkMesh(
        id="test-pyramid",
        name="Test pyramid",
        source="osm",
        attribution="Test fixture",
        vertices=v,
        triangles=t,
        face_mats=np.array(["stone"] * 4, dtype=object),
    )