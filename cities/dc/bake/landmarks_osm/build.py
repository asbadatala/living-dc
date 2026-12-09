"""Select OSM parts for a landmark and write a neutral mesh."""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np
from shapely.geometry import Point
from shapely.ops import unary_union

from common.geo import lonlat_to_local, lonlat_to_local_batch
from common.landmark_types import LandmarkMesh, save_npz
from landmarks_osm import ATTRIBUTION
from landmarks_osm.geometry import extrude_geometry
from landmarks_osm.osmio import (
    Feature,
    is_part,
    load_osm,
    parse_direction,
    part_heights,
)
from landmarks_osm.targets import Target, select_targets

BAKE = Path(__file__).resolve().parents[1]
OVERRIDES = BAKE / "overrides" / "osm"

_SHAPE_ALIAS = {
    "flat": "flat",
    "none": "flat",
    "gabled": "gabled",
    "gambrel": "gabled",
    "hipped": "hipped",
    "hip": "hipped",
    "half-hipped": "hipped",
    "half_hipped": "hipped",
    "pyramidal": "pyramidal",
    "pyramid": "pyramidal",
    "skillion": "skillion",
    "shed": "skillion",
    "lean_to": "skillion",
    "lean-to": "skillion",
    "dome": "dome",
    "onion": "dome",
    "round": "round",
    "barrel": "round",
    "mansard": "mansard",
}


def material_tag(tags: dict, *, roof: bool) -> str:
    raw = (tags.get("roof:material") if roof else None) or tags.get("building:material") or ""
    text = raw.lower()
    if "marble" in text:
        return "marble"
    if "copper" in text:
        return "copper"
    if "glass" in text:
        return "glass"
    if any(word in text for word in ("bronze", "metal", "steel", "iron", "aluminum", "aluminium")):
        return "metal"
    if any(word in text for word in ("stone", "concrete", "masonry", "sandstone", "limestone", "granite", "brick")):
        return "stone"
    colour = (tags.get("building:colour") or tags.get("roof:colour") or "").lower()
    if colour in ("white", "#ffffff", "lightgray", "lightgrey", "whitesmoke"):
        return "stone"
    if roof and raw == "" and (tags.get("roof:shape") not in (None, "", "flat")):
        return "roof"
    return "default"


def _to_local(poly):
    def ring(coords):
        arr = np.asarray(coords, dtype=np.float64)
        xy = lonlat_to_local_batch(arr[:, 0], arr[:, 1])
        return xy

    shell = ring(poly.exterior.coords)
    holes = [ring(h.coords) for h in poly.interiors]
    from shapely.geometry import Polygon

    local = Polygon(shell, holes) if holes else Polygon(shell)
    if not local.is_valid:
        local = local.buffer(0)
    return local


def _local_polys(feature: Feature) -> list:
    out = []
    for poly in feature.polygons:
        local = _to_local(poly)
        if local.geom_type == "Polygon" and local.area >= 0.2:
            out.append(local)
        elif local.geom_type == "MultiPolygon":
            out.extend(g for g in local.geoms if g.area >= 0.2)
    return out


def _excluded(feature: Feature, target: Target) -> bool:
    tags = feature.tags
    wiki = tags.get("wikidata") or tags.get("building:wikidata")
    if tags.get("tourism") in ("information", "artwork") and wiki != target.wikidata:
        return True
    if tags.get("historic") in ("memorial", "monument") and wiki not in (None, target.wikidata):
        return True
    if tags.get("building") in ("guardhouse", "construction", "roof"):
        return True
    if tags.get("man_made") in ("embankment", "bridge", "pipeline", "pier"):
        return True
    try:
        if float(tags.get("layer", "0")) < 0:
            return True
    except ValueError:
        pass
    if tags.get("location") in ("underground", "underwater"):
        return True
    return False


def _anchor_score(feature: Feature, polys: list) -> float:
    tags = feature.tags
    score = 0.0
    if tags.get("building") not in (None, "no"):
        score += 100
    if tags.get("man_made") in ("obelisk", "tower"):
        score += 80
    if tags.get("historic") in ("monument", "memorial", "building"):
        score += 15
    if tags.get("tourism") == "attraction":
        score += 8
    area = sum(p.area for p in polys)
    score += min(area, 8000.0) / 2000.0
    if "building" not in tags and "man_made" not in tags and tags.get("leisure") == "park":
        score -= 40
    return score


def _find_anchor(prepared: list[tuple[Feature, list]], target: Target):
    hits = []
    for feature, polys in prepared:
        wiki = feature.tags.get("wikidata") or feature.tags.get("building:wikidata")
        if wiki == target.wikidata and polys:
            hits.append((feature, polys))
    if not hits:
        return None, []
    feature, polys = max(hits, key=lambda item: _anchor_score(item[0], item[1]))
    return feature, polys


def _default_roof_height(shape: str, poly, angle: float | None, tagged: float | None) -> float:
    if tagged is not None:
        return max(0.0, tagged)
    if shape == "flat":
        return 0.0
    minx, miny, maxx, maxy = poly.bounds
    width = min(maxx - minx, maxy - miny)
    if angle is not None:
        return max(0.0, (width * 0.5) * np.tan(np.radians(angle)))
    if shape == "dome":
        return max(width * 0.35, 1.0)
    return max((width * 0.5) * np.tan(np.radians(30.0)), 0.5)


def choose_features(
    features: list[Feature], target: Target, keep_anchor: bool = False
) -> tuple[list[tuple[Feature, list]], object]:
    """OSM parts for a target. When parts exist the outline they replace is dropped, unless ``keep_anchor``:
    the Pentagon's parts are only the roof ridges, and the five rings below them are the outline itself."""
    prepared = []
    for feature in features:
        if _excluded(feature, target):
            continue
        polys = _local_polys(feature)
        if polys:
            prepared.append((feature, polys))
    anchor, anchor_polys = _find_anchor(prepared, target)
    if anchor_polys:
        zone = unary_union(anchor_polys).buffer(target.radius_m)
    else:
        x, y = lonlat_to_local(target.lon, target.lat)
        zone = Point(x, y).buffer(target.radius_m)
    chosen = []
    for feature, polys in prepared:
        height, min_h, _roof_h, _angle = part_heights(feature.tags)
        if height is None or height <= min_h + 0.05:
            continue
        geom = unary_union(polys)
        if not zone.intersects(geom):
            continue
        chosen.append((feature, polys))
    parts = [(f, p) for f, p in chosen if is_part(f.tags)]
    buildings = [(f, p) for f, p in chosen if not is_part(f.tags)]
    if parts:
        kept = []
        for feature, polys in buildings:
            if anchor is not None and feature.osm_type == anchor.osm_type and feature.osm_id == anchor.osm_id:
                if keep_anchor:
                    kept.append((feature, polys))
                continue
            geom = unary_union(polys)
            if any(geom.contains(unary_union(pp).centroid) for _f, pp in parts):
                continue
            kept.append((feature, polys))
        chosen = parts + kept
    return chosen, zone


def _load_spec(target: Target):
    path = OVERRIDES / f"{target.id}.json"
    if not path.is_file():
        return None
    return json.loads(path.read_text(encoding="utf8"))


def mesh_landmark(features: list[Feature], target: Target) -> LandmarkMesh:
    spec = _load_spec(target)
    chosen, _zone = choose_features(features, target, keep_anchor=bool(spec and spec.get("keep_anchor")))
    extras = []
    if spec:
        from landmarks_osm.overrides import prepare

        chosen, extras = prepare(target, chosen, spec)
    pieces = []
    for feature, polys in chosen:
        height, min_h, roof_h, angle = part_heights(feature.tags)
        if height is None:
            continue
        shape = _SHAPE_ALIAS.get((feature.tags.get("roof:shape") or "flat").lower(), "flat")
        for poly in polys:
            roof_height = _default_roof_height(shape, poly, angle, roof_h)
            roof_height = min(roof_height, max(0.0, height - min_h))
            piece = extrude_geometry(
                poly,
                min_z=min_h,
                height=height,
                roof_height=roof_height,
                roof_shape=shape,
                roof_direction=parse_direction(feature.tags.get("roof:direction")),
                roof_orientation=feature.tags.get("roof:orientation"),
                wall_mat=material_tag(feature.tags, roof=False),
                roof_mat=material_tag(feature.tags, roof=True),
            )
            if len(piece.triangles):
                pieces.append(piece)
    pieces.extend(p for p in extras if len(p.triangles))
    if not pieces:
        raise RuntimeError(f"{target.id}: OSM parts produced an empty mesh")
    vertices = np.vstack([p.vertices for p in pieces]).astype(np.float32)
    triangles = []
    mats = []
    base = 0
    for piece in pieces:
        for tri in piece.triangles:
            triangles.append([int(tri[0]) + base, int(tri[1]) + base, int(tri[2]) + base])
        mats.extend(piece.mats)
        base += len(piece.vertices)
    tri = np.asarray(triangles, dtype=np.int32)
    # Drop triangles that collapsed when coordinates were narrowed to float32.
    keep = []
    keep_mats = []
    for i, (a, b, c) in enumerate(tri):
        if a == b or b == c or a == c:
            continue
        pa, pb, pc = vertices[a], vertices[b], vertices[c]
        cr = np.cross(pb.astype(np.float64) - pa, pc.astype(np.float64) - pa)
        if float(np.dot(cr, cr)) < 1e-10:
            continue
        keep.append([a, b, c])
        keep_mats.append(mats[i] if i < len(mats) else "default")
    return LandmarkMesh(
        id=target.id,
        name=target.name,
        source="osm",
        attribution=ATTRIBUTION,
        vertices=vertices,
        triangles=np.asarray(keep, dtype=np.int32),
        face_mats=np.asarray(keep_mats, dtype=object),
    )


def footprint_area(mesh: LandmarkMesh) -> float:
    from shapely.geometry import Polygon as SPoly

    polys = []
    v = np.asarray(mesh.vertices, dtype=np.float64)
    for tri in mesh.triangles:
        pts = v[tri][:, :2]
        if np.linalg.norm(pts[1] - pts[0]) < 1e-4:
            continue
        poly = SPoly(pts)
        if poly.is_valid and poly.area > 1e-4:
            polys.append(poly)
        elif not poly.is_empty:
            fixed = poly.buffer(0)
            if fixed.geom_type == "Polygon" and fixed.area > 1e-4:
                polys.append(fixed)
    if not polys:
        return 0.0
    union = unary_union(polys)
    if not union.is_valid:
        union = union.buffer(0)
    return float(union.area)


def summarise(mesh: LandmarkMesh) -> dict:
    v = np.asarray(mesh.vertices, dtype=np.float64)
    return {
        "id": mesh.id,
        "vertices": int(len(v)),
        "triangles": int(len(mesh.triangles)),
        "min_z": float(v[:, 2].min()),
        "max_z": float(v[:, 2].max()),
        "height_m": float(v[:, 2].max() - v[:, 2].min()),
        "height_ft": float((v[:, 2].max() - v[:, 2].min()) / 0.3048),
        "dx_m": float(v[:, 0].max() - v[:, 0].min()),
        "dy_m": float(v[:, 1].max() - v[:, 1].min()),
        "footprint_m2": footprint_area(mesh),
    }


def build_all(source: str | Path, out_dir: str | Path, ids: list[str] | None = None) -> list[LandmarkMesh]:
    targets = select_targets(ids)
    features = load_osm(source, targets)
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    meshes = []
    for target in targets:
        mesh = mesh_landmark(features, target)
        save_npz(mesh, out / f"{target.id}.npz")
        stats = summarise(mesh)
        print(
            "osm-landmark {id}: {vertices} vertices, {triangles} triangles, "
            "height {height_m:.2f} m ({height_ft:.1f} ft), "
            "footprint {footprint_m2:.0f} m², bbox {dx_m:.1f} x {dy_m:.1f} m".format(**stats),
            flush=True,
        )
        meshes.append(mesh)
    return meshes
