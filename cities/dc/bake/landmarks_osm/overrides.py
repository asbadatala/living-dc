"""Hand-authored replacements for OSM parts that a plain extrusion gets wrong.

Specs live in ``overrides/osm/<landmark-id>.json``. The Capitol dome is a
surface of revolution. The Washington Monument is a square taper to 555 ft,
not the entrance-notched footprint with a pyramidal cap.
"""
from __future__ import annotations

import math

import numpy as np

from landmarks_osm.geometry import PartMesh
from landmarks_osm.osmio import Feature, part_heights


def prepare(target, chosen, spec: dict) -> tuple[list, list[PartMesh]]:
    """Drop or retag OSM parts, then append override meshes."""
    replace_ids = {
        (item["osm_type"], int(item["osm_id"])) for item in spec.get("replace", [])
    }
    drop_ids = {(item["osm_type"], int(item["osm_id"])) for item in spec.get("drop", [])}
    min_cut = spec.get("drop_min_height_m")
    kept = []
    dropped = []
    for feature, polys in chosen:
        key = (feature.osm_type, int(feature.osm_id))
        _height, min_h, _roof, _angle = part_heights(feature.tags)
        cut = min_cut is not None and min_h + 1e-6 >= float(min_cut)
        if key in replace_ids or key in drop_ids or cut:
            dropped.append((feature, polys))
        else:
            kept.append((feature, polys))
    material = spec.get("material")
    if material:
        kept = [(_retag(feature, material), polys) for feature, polys in kept]
    if spec.get("retag"):
        kept = [_retag_rules(feature, polys, spec["retag"]) for feature, polys in kept]
    extras: list[PartMesh] = []
    for item in spec.get("replace", []):
        match = [
            pair
            for pair in dropped
            if pair[0].osm_type == item["osm_type"] and int(pair[0].osm_id) == int(item["osm_id"])
        ]
        if not match:
            raise RuntimeError(f"{target.id}: override did not find {item['osm_type']} {item['osm_id']}")
        if item.get("kind") != "obelisk":
            raise RuntimeError(f"{target.id}: unknown replacement {item.get('kind')}")
        extras.append(_obelisk(match[0][1], item))
    if "revolve" in spec:
        extras.append(_revolve(target, dropped, spec["revolve"]))
    return kept, extras


def _retag(feature: Feature, material: str) -> Feature:
    tags = dict(feature.tags)
    tags["building:material"] = material
    tags.setdefault("roof:material", material)
    return Feature(feature.osm_type, feature.osm_id, tags, feature.polygons)


def _retag_rules(feature: Feature, polys, rules: list):
    tags = dict(feature.tags)
    for rule in rules:
        ids = {int(i) for i in rule.get("osm_ids", [])}
        if int(feature.osm_id) not in ids:
            continue
        if "osm_type" in rule and feature.osm_type != rule["osm_type"]:
            continue
        for key in ("building:material", "roof:material"):
            if key in rule:
                tags[key] = rule[key]
    if tags == feature.tags:
        return feature, polys
    return Feature(feature.osm_type, feature.osm_id, tags, feature.polygons), polys


def _axes(polys) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Center and east/north axes of the footprint's minimum rotated rectangle."""
    poly = max(polys, key=lambda p: p.area)
    rect = poly.minimum_rotated_rectangle
    coords = np.asarray(rect.exterior.coords[:4], dtype=np.float64)
    edges = [coords[(i + 1) % 4] - coords[i] for i in range(4)]
    edge = max(edges, key=lambda e: abs(float(e[0])))
    axis_x = edge / np.linalg.norm(edge)
    if axis_x[0] < 0:
        axis_x = -axis_x
    axis_y = np.array([-axis_x[1], axis_x[0]])
    if axis_y[1] < 0:
        axis_y = -axis_y
    return coords.mean(axis=0), axis_x, axis_y


def obelisk_mesh(
    center,
    axis_x,
    axis_y,
    base_m: float,
    top_m: float,
    shaft_m: float,
    apex_m: float,
    material: str = "stone",
) -> PartMesh:
    """Square shaft tapering to a pyramidion. Nine vertices, twelve triangles."""
    center = np.asarray(center, dtype=np.float64)
    axis_x = np.asarray(axis_x, dtype=np.float64)
    axis_y = np.asarray(axis_y, dtype=np.float64)

    def ring(half: float, z: float) -> list[list[float]]:
        out = []
        for sx, sy in ((-1.0, -1.0), (1.0, -1.0), (1.0, 1.0), (-1.0, 1.0)):
            p = center + axis_x * (sx * half) + axis_y * (sy * half)
            out.append([float(p[0]), float(p[1]), z])
        return out

    verts = ring(base_m * 0.5, 0.0) + ring(top_m * 0.5, shaft_m)
    verts.append([float(center[0]), float(center[1]), apex_m])
    tris = []
    for i in range(4):
        j = (i + 1) % 4
        tris.append([i, j, 4 + j])
        tris.append([i, 4 + j, 4 + i])
    for i in range(4):
        j = (i + 1) % 4
        tris.append([4 + i, 4 + j, 8])
    return PartMesh(
        np.asarray(verts, dtype=np.float64),
        np.asarray(tris, dtype=np.int32),
        [material] * len(tris),
    )


def _obelisk(polys, item: dict) -> PartMesh:
    center, axis_x, axis_y = _axes(polys)
    return obelisk_mesh(
        center,
        axis_x,
        axis_y,
        float(item["base_m"]),
        float(item["top_m"]),
        float(item["shaft_m"]),
        float(item["apex_m"]),
        item.get("material", "stone"),
    )


def revolve_mesh(
    profile,
    origin,
    segments: int = 64,
    material: str = "stone",
    statue_from_z: float | None = None,
    statue_material: str = "metal",
) -> PartMesh:
    """Surface of revolution. ``profile`` is ``[[radius_m, z_m], ...]`` from the base upward."""
    if segments < 8:
        raise ValueError("revolve needs at least 8 segments")
    if len(profile) < 2:
        raise ValueError("revolve profile needs two radii")
    ox, oy = float(origin[0]), float(origin[1])
    verts: list[list[float]] = []
    rings: list[tuple[int, int, float]] = []
    for radius, z in profile:
        radius = float(radius)
        z = float(z)
        if radius <= 1e-4:
            verts.append([ox, oy, z])
            rings.append((len(verts) - 1, 1, z))
            continue
        start = len(verts)
        for k in range(segments):
            angle = 2.0 * math.pi * k / segments
            verts.append([ox + radius * math.cos(angle), oy + radius * math.sin(angle), z])
        rings.append((start, segments, z))
    tris: list[list[int]] = []
    mats: list[str] = []
    for (ia, na, za), (ib, nb, zb) in zip(rings, rings[1:]):
        if abs(za - zb) < 1e-6 and na == nb == 1:
            continue
        face = material
        if statue_from_z is not None and (za + zb) * 0.5 >= float(statue_from_z):
            face = statue_material
        if na == segments and nb == segments:
            for k in range(segments):
                k2 = (k + 1) % segments
                tris.append([ia + k, ia + k2, ib + k2])
                tris.append([ia + k, ib + k2, ib + k])
                mats.extend((face, face))
        elif na == segments and nb == 1:
            for k in range(segments):
                k2 = (k + 1) % segments
                tris.append([ia + k, ia + k2, ib])
                mats.append(face)
        elif na == 1 and nb == segments:
            for k in range(segments):
                k2 = (k + 1) % segments
                tris.append([ia, ib + k, ib + k2])
                mats.append(face)
    if not tris:
        raise ValueError("revolve profile produced no triangles")
    return PartMesh(np.asarray(verts, dtype=np.float64), np.asarray(tris, dtype=np.int32), mats)


def _revolve(target, dropped, spec: dict) -> PartMesh:
    if not dropped:
        raise RuntimeError(f"{target.id}: revolve has no dropped parts to center on")
    weight = 0.0
    acc = np.zeros(2)
    for _feature, polys in dropped:
        for poly in polys:
            acc += np.array([poly.centroid.x, poly.centroid.y]) * poly.area
            weight += poly.area
    origin = acc / weight
    return revolve_mesh(
        spec["profile"],
        origin,
        segments=int(spec.get("segments", 64)),
        material=spec.get("material", "stone"),
        statue_from_z=spec.get("statue_from_z"),
        statue_material=spec.get("statue_material", "metal"),
    )
