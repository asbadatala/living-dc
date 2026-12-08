"""Extrude an OSM building part into a triangle mesh.

Coordinates are local metres (x east, y north, z up). Roof shapes follow the
OSM Simple 3D Buildings tag set used by the DC landmarks: flat, gabled, hipped,
pyramidal, skillion, dome, round, plus mansard (a hipped roof with a flat top).
"""
from __future__ import annotations

import math
from dataclasses import dataclass, field

import numpy as np
import shapely
from shapely.geometry import LineString, MultiPolygon, Polygon
from shapely.geometry.polygon import orient
from shapely.ops import split

ROOF_SHAPES = frozenset(
    {"flat", "gabled", "hipped", "pyramidal", "skillion", "dome", "round", "mansard"}
)


@dataclass
class PartMesh:
    vertices: np.ndarray
    triangles: np.ndarray
    mats: list[str] = field(default_factory=list)


class _Acc:
    def __init__(self) -> None:
        self.v: list[list[float]] = []
        self.t: list[tuple[int, int, int]] = []
        self.m: list[str] = []

    def add(self, verts: np.ndarray, tris: np.ndarray, mat: str) -> None:
        if len(tris) == 0:
            return
        base = len(self.v)
        for p in np.asarray(verts, dtype=np.float64):
            self.v.append([float(p[0]), float(p[1]), float(p[2])])
        for tri in np.asarray(tris, dtype=np.int64):
            a, b, c = int(tri[0]) + base, int(tri[1]) + base, int(tri[2]) + base
            if a == b or b == c or a == c:
                continue
            pa, pb, pc = self.v[a], self.v[b], self.v[c]
            cr = np.cross(np.subtract(pb, pa), np.subtract(pc, pa))
            if float(np.dot(cr, cr)) < 1e-12:
                continue
            self.t.append((a, b, c))
            self.m.append(mat)

    def mesh(self) -> PartMesh:
        if not self.t:
            return PartMesh(
                np.zeros((0, 3), np.float64), np.zeros((0, 3), np.int32), []
            )
        return PartMesh(
            np.asarray(self.v, dtype=np.float64),
            np.asarray(self.t, dtype=np.int32),
            self.m,
        )


def _ring(coords) -> np.ndarray:
    xy = np.asarray(coords, dtype=np.float64)
    if len(xy) >= 2 and np.allclose(xy[0], xy[-1]):
        xy = xy[:-1]
    return xy[:, :2]


def _clean(poly: Polygon) -> Polygon | None:
    if poly.is_empty:
        return None
    if not poly.is_valid:
        fixed = poly.buffer(0)
        if fixed.geom_type == "Polygon":
            poly = fixed
        elif fixed.geom_type == "MultiPolygon":
            poly = max(fixed.geoms, key=lambda g: g.area)
        else:
            return None
    if poly.area < 0.05 or len(poly.exterior.coords) < 4:
        return None
    return orient(poly, sign=1.0)


def _triangulate(poly: Polygon) -> tuple[np.ndarray, np.ndarray]:
    """Constrained Delaunay of a polygon, possibly with holes. Returns 2D verts, faces."""
    coll = shapely.constrained_delaunay_triangles(poly)
    if coll.is_empty:
        return np.zeros((0, 2)), np.zeros((0, 3), np.int32)
    index: dict[tuple[float, float], int] = {}
    verts: list[list[float]] = []

    def add(x: float, y: float) -> int:
        key = (round(float(x), 5), round(float(y), 5))
        i = index.get(key)
        if i is None:
            i = len(verts)
            index[key] = i
            verts.append([float(x), float(y)])
        return i

    faces: list[list[int]] = []
    geoms = coll.geoms if coll.geom_type == "GeometryCollection" else (coll,)
    for tri in geoms:
        if tri.geom_type != "Polygon" or tri.area < 1e-8:
            continue
        coords = list(tri.exterior.coords)[:3]
        (x0, y0), (x1, y1), (x2, y2) = coords
        # Constrained Delaunay does not promise CCW faces. Upward caps need CCW.
        if (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0) < 0:
            coords = [coords[0], coords[2], coords[1]]
        faces.append([add(x, y) for x, y in coords])
    if not faces:
        return np.zeros((0, 2)), np.zeros((0, 3), np.int32)
    return np.asarray(verts, dtype=np.float64), np.asarray(faces, dtype=np.int32)


def _walls(ring: np.ndarray, z0, z1, mat: str, acc: _Acc) -> None:
    """Vertical walls. `z0`/`z1` are scalars or per-vertex arrays. Ring is CCW, outward to the right."""
    n = len(ring)
    if n < 3:
        return
    z0a = np.full(n, float(z0)) if np.isscalar(z0) else np.asarray(z0, dtype=np.float64)
    z1a = np.full(n, float(z1)) if np.isscalar(z1) else np.asarray(z1, dtype=np.float64)
    for i in range(n):
        j = (i + 1) % n
        if abs(z1a[i] - z0a[i]) < 1e-4 and abs(z1a[j] - z0a[j]) < 1e-4:
            continue
        if np.linalg.norm(ring[j] - ring[i]) < 1e-4:
            continue
        quad = np.array(
            [
                [ring[i, 0], ring[i, 1], z0a[i]],
                [ring[j, 0], ring[j, 1], z0a[j]],
                [ring[j, 0], ring[j, 1], z1a[j]],
                [ring[i, 0], ring[i, 1], z1a[i]],
            ],
            dtype=np.float64,
        )
        acc.add(quad, np.array([[0, 1, 2], [0, 2, 3]], np.int32), mat)


def _cap(poly: Polygon, z: float, mat: str, acc: _Acc, flip: bool = False) -> None:
    v2, f = _triangulate(poly)
    if len(f) == 0:
        return
    v3 = np.column_stack([v2, np.full(len(v2), z)])
    if flip:
        f = f[:, ::-1]
    acc.add(v3, f, mat)


def _largest_poly(geom) -> Polygon | None:
    if geom is None or geom.is_empty:
        return None
    if geom.geom_type == "Polygon":
        return geom
    if geom.geom_type == "MultiPolygon":
        return max(geom.geoms, key=lambda g: g.area)
    return None


def _collapse_distance(poly: Polygon) -> float:
    hi = 0.5 * max(poly.bounds[2] - poly.bounds[0], poly.bounds[3] - poly.bounds[1])
    lo = 0.0
    if hi < 1e-3:
        return 0.0
    for _ in range(28):
        mid = (lo + hi) * 0.5
        inner = poly.buffer(-mid, join_style=2, mitre_limit=2.5)
        if (not inner.is_empty) and inner.area > 0.05:
            lo = mid
        else:
            hi = mid
    return lo


def _pyramidal(poly: Polygon, eaves: float, top: float, mat: str, acc: _Acc) -> None:
    ring = _ring(poly.exterior.coords)
    point = poly.representative_point()
    apex = np.array([[point.x, point.y, top]], dtype=np.float64)
    n = len(ring)
    verts = np.column_stack([ring, np.full(n, eaves)])
    verts = np.vstack([verts, apex])
    faces = []
    for i in range(n):
        faces.append([i, (i + 1) % n, n])
    acc.add(verts, np.asarray(faces, np.int32), mat)


def _hip(poly: Polygon, eaves: float, top: float, mat: str, acc: _Acc, inset: float | None) -> None:
    dmax = _collapse_distance(poly)
    if dmax < 0.15 or top <= eaves + 1e-3:
        _pyramidal(poly, eaves, max(top, eaves), mat, acc)
        return
    d = dmax * 0.97 if inset is None else min(inset, dmax * 0.97)
    d = max(d, min(0.05, dmax * 0.5))
    inner = _largest_poly(poly.buffer(-d, join_style=2, mitre_limit=2.5))
    if inner is None or inner.area < 0.02 or not poly.contains(inner.representative_point()):
        _pyramidal(poly, eaves, top, mat, acc)
        return
    band = poly.difference(inner)
    if band.geom_type == "Polygon":
        bands = [band]
    elif band.geom_type == "MultiPolygon":
        bands = list(band.geoms)
    else:
        bands = []
    for piece in bands:
        piece = _clean(piece)
        if piece is None:
            continue
        v2, f = _triangulate(piece)
        if len(f) == 0:
            continue
        z = np.empty(len(v2), dtype=np.float64)
        for i, (x, y) in enumerate(v2):
            near_inner = inner.exterior.distance(shapely.points(x, y)) < 0.03
            z[i] = top if near_inner else eaves
        acc.add(np.column_stack([v2, z]), f, mat)
    _cap(inner, top, mat, acc, flip=False)


def _axes(poly: Polygon, orientation: str | None):
    rect = np.asarray(poly.minimum_rotated_rectangle.exterior.coords[:-1], dtype=np.float64)
    edges = np.roll(rect, -1, axis=0) - rect
    lengths = np.linalg.norm(edges, axis=1)
    long_i = int(np.argmax(lengths))
    short_i = (long_i + 1) % 4
    long_dir = edges[long_i] / lengths[long_i]
    short_dir = edges[short_i] / max(lengths[short_i], 1e-9)
    along = (orientation or "along") != "across"
    if along:
        ridge = long_dir
        across = short_dir
        half_w = float(lengths[short_i]) * 0.5
    else:
        ridge = short_dir
        across = long_dir
        half_w = float(lengths[long_i]) * 0.5
    center = np.asarray(poly.centroid.coords[0], dtype=np.float64)
    return center, ridge, across, max(half_w, 0.05)


def _barrel_rise(d: float, half_w: float, roof_h: float) -> float:
    d = min(abs(d), half_w)
    radius = (half_w * half_w + roof_h * roof_h) / (2.0 * roof_h)
    return math.sqrt(max(0.0, radius * radius - d * d)) - (radius - roof_h)


def _split_many(poly: Polygon, lines: list[LineString]) -> list[Polygon]:
    pieces: list[Polygon] = [poly]
    for line in lines:
        nxt: list[Polygon] = []
        for piece in pieces:
            try:
                parts = split(piece, line)
            except Exception:
                nxt.append(piece)
                continue
            geoms = getattr(parts, "geoms", None)
            if not geoms:
                nxt.append(piece)
                continue
            for g in geoms:
                if g.geom_type == "Polygon" and g.area > 1e-6:
                    nxt.append(g)
                elif g.geom_type == "MultiPolygon":
                    nxt.extend(p for p in g.geoms if p.area > 1e-6)
        if nxt:
            pieces = nxt
    return pieces


def _insert_hits(ring: np.ndarray, lines: list[LineString]) -> np.ndarray:
    pts = [ring[i].copy() for i in range(len(ring))]
    for line in lines:
        out: list[np.ndarray] = []
        n = len(pts)
        for i in range(n):
            a = pts[i]
            b = pts[(i + 1) % n]
            out.append(a)
            seg = LineString([a, b])
            if seg.length < 1e-6:
                continue
            hit = seg.intersection(line)
            if hit.is_empty or hit.geom_type != "Point":
                continue
            hp = np.array([hit.x, hit.y], dtype=np.float64)
            if min(np.linalg.norm(hp - a), np.linalg.norm(hp - b)) < 1e-3:
                continue
            out.append(hp)
        pts = out
    return np.asarray(pts, dtype=np.float64)


def _parallel_cuts(center, ridge, across, half_w, samples: int) -> list[LineString]:
    span = max(half_w * 8.0, 400.0)
    offsets = np.linspace(-half_w, half_w, samples + 1)[1:-1]
    lines = []
    for off in offsets:
        origin = center + across * float(off)
        lines.append(
            LineString(
                [
                    origin - ridge * span,
                    origin + ridge * span,
                ]
            )
        )
    return lines


def _sloped_roof(poly: Polygon, z_fn, lines: list[LineString], mat: str, acc: _Acc) -> None:
    pieces = _split_many(poly, lines) if lines else [poly]
    for piece in pieces:
        piece = _clean(piece) or piece
        if piece.geom_type != "Polygon":
            continue
        v2, f = _triangulate(piece)
        if len(f) == 0:
            continue
        z = np.array([z_fn(float(x), float(y)) for x, y in v2], dtype=np.float64)
        acc.add(np.column_stack([v2, z]), f, mat)


def _dome(poly: Polygon, eaves: float, roof_h: float, mat: str, acc: _Acc, bands: int = 8) -> None:
    ring = _ring(poly.exterior.coords)
    center = np.asarray(poly.centroid.coords[0], dtype=np.float64)
    # Radius fraction s=1 at the footprint, s=0 at the apex. Spherical cap.
    hrel = 1.0  # expressed in units of the rise; horizontal scale is per-vertex
    # Use a unit dome in radius-fraction space so non-circular footprints still meet the ring.
    radius = 1.0
    rise = 1.0
    sphere_r = (radius * radius + rise * rise) / (2.0 * rise)
    zc = rise - sphere_r

    def z_at(s: float) -> float:
        s = min(max(s, 0.0), 1.0)
        frac = zc + math.sqrt(max(0.0, sphere_r * sphere_r - s * s))
        return eaves + roof_h * frac

    n = len(ring)
    ss = np.linspace(1.0, 0.0, bands + 1)
    rings = []
    zs = []
    for s in ss[:-1]:
        rings.append(center + (ring - center) * float(s))
        zs.append(z_at(float(s)))
    for a, b, za, zb in zip(rings, rings[1:], zs, zs[1:]):
        verts = np.vstack(
            [
                np.column_stack([a, np.full(n, za)]),
                np.column_stack([b, np.full(n, zb)]),
            ]
        )
        faces = []
        for i in range(n):
            j = (i + 1) % n
            faces.append([i, j, n + j])
            faces.append([i, n + j, n + i])
        acc.add(verts, np.asarray(faces, np.int32), mat)
    last = rings[-1]
    apex_z = eaves + roof_h
    verts = np.vstack(
        [
            np.column_stack([last, np.full(n, zs[-1])]),
            np.array([[center[0], center[1], apex_z]]),
        ]
    )
    faces = [[i, (i + 1) % n, n] for i in range(n)]
    acc.add(verts, np.asarray(faces, np.int32), mat)


def extrude_polygon(
    poly: Polygon,
    *,
    min_z: float,
    height: float,
    roof_height: float,
    roof_shape: str,
    roof_direction: float | None = None,
    roof_orientation: str | None = None,
    wall_mat: str = "default",
    roof_mat: str = "roof",
) -> PartMesh:
    """Extrude one footprint. `height` is the top of the roof; `min_z` is the base."""
    poly = _clean(poly)
    if poly is None or height <= min_z + 1e-3:
        return PartMesh(np.zeros((0, 3)), np.zeros((0, 3), np.int32), [])

    shape = roof_shape if roof_shape in ROOF_SHAPES else "flat"
    roof_h = max(0.0, float(roof_height))
    if shape == "flat":
        roof_h = 0.0
    roof_h = min(roof_h, height - min_z)
    eaves = height - roof_h
    acc = _Acc()
    shell = Polygon(poly.exterior.coords) if shape not in ("flat", "skillion") else poly
    shell = _clean(shell) or poly

    if shape == "flat":
        _cap(poly, height, roof_mat, acc)
        _walls(_ring(poly.exterior.coords), min_z, height, wall_mat, acc)
        for hole in poly.interiors:
            _walls(_ring(hole.coords)[::-1], min_z, height, wall_mat, acc)
    elif shape == "skillion":
        bearing = 0.0 if roof_direction is None else math.radians(float(roof_direction))
        down = np.array([math.sin(bearing), math.cos(bearing)])
        samples = []
        for ring in [poly.exterior.coords, *[h.coords for h in poly.interiors]]:
            xy = _ring(ring)
            samples.append(xy @ down)
        proj = np.concatenate(samples) if samples else np.array([0.0])
        pmin, pmax = float(proj.min()), float(proj.max())
        span = max(pmax - pmin, 1e-6)

        def z_fn(x: float, y: float, _down=down, _pmin=pmin, _span=span) -> float:
            t = (float(np.dot(_down, (x, y))) - _pmin) / _span
            return eaves + roof_h * (1.0 - t)

        _sloped_roof(poly, z_fn, [], roof_mat, acc)
        for ring, rev in ((poly.exterior.coords, False), *[(h.coords, True) for h in poly.interiors]):
            xy = _ring(ring)
            if rev:
                xy = xy[::-1]
            _walls(xy, min_z, [z_fn(float(p[0]), float(p[1])) for p in xy], wall_mat, acc)
    elif shape in ("gabled", "round"):
        center, ridge, across, half_w = _axes(shell, roof_orientation)
        samples = 8 if shape == "round" else 2
        lines = _parallel_cuts(center, ridge, across, half_w, samples)

        def z_fn(x: float, y: float) -> float:
            d = abs(float(np.dot(across, (np.array([x, y]) - center))))
            if shape == "round":
                return eaves + _barrel_rise(d, half_w, roof_h)
            frac = min(1.0, d / half_w)
            return eaves + roof_h * (1.0 - frac)

        _sloped_roof(shell, z_fn, lines, roof_mat, acc)
        ring = _insert_hits(_ring(shell.exterior.coords), lines)
        _walls(ring, min_z, [z_fn(float(p[0]), float(p[1])) for p in ring], wall_mat, acc)
    elif shape == "pyramidal":
        _pyramidal(shell, eaves, height, roof_mat, acc)
        _walls(_ring(shell.exterior.coords), min_z, eaves, wall_mat, acc)
    elif shape == "dome":
        _dome(shell, eaves, roof_h if roof_h > 0.05 else max(height - min_z, 0.05), roof_mat, acc)
        _walls(_ring(shell.exterior.coords), min_z, eaves, wall_mat, acc)
    elif shape in ("hipped", "mansard"):
        inset = None
        if shape == "mansard":
            dmax = _collapse_distance(shell)
            inset = min(dmax * 0.45, max(roof_h / math.tan(math.radians(60.0)), 0.4))
        _hip(shell, eaves, height, roof_mat, acc, inset)
        _walls(_ring(shell.exterior.coords), min_z, eaves, wall_mat, acc)
    else:
        _cap(poly, height, roof_mat, acc)
        _walls(_ring(poly.exterior.coords), min_z, height, wall_mat, acc)

    if min_z > 0.05:
        _cap(shell if shape not in ("flat", "skillion") else poly, min_z, wall_mat, acc, flip=True)

    return acc.mesh()


def extrude_geometry(geom, **kwargs) -> PartMesh:
    if geom is None or geom.is_empty:
        return PartMesh(np.zeros((0, 3)), np.zeros((0, 3), np.int32), [])
    if geom.geom_type == "MultiPolygon":
        return _concat([extrude_polygon(part, **kwargs) for part in geom.geoms])
    if geom.geom_type == "Polygon":
        return extrude_polygon(geom, **kwargs)
    return PartMesh(np.zeros((0, 3)), np.zeros((0, 3), np.int32), [])


def _concat(meshes: list[PartMesh]) -> PartMesh:
    acc = _Acc()
    for mesh in meshes:
        if len(mesh.triangles) == 0:
            continue
        base = len(acc.v)
        for p in mesh.vertices:
            acc.v.append([float(p[0]), float(p[1]), float(p[2])])
        for i, tri in enumerate(mesh.triangles):
            a, b, c = int(tri[0]) + base, int(tri[1]) + base, int(tri[2]) + base
            acc.t.append((a, b, c))
            acc.m.append(mesh.mats[i] if i < len(mesh.mats) else "default")
    return acc.mesh()


def projected_up_area(mesh: PartMesh) -> float:
    """Horizontal area covered by upward-facing triangles (m²)."""
    area = 0.0
    v = mesh.vertices
    for tri in mesh.triangles:
        pa, pb, pc = v[tri[0]], v[tri[1]], v[tri[2]]
        cr = np.cross(pb - pa, pc - pa)
        if cr[2] > 0:
            area += 0.5 * float(cr[2])
    return area
