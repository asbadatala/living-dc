"""Read building footprints from an OSM XML fixture or a .pbf extract.

Multipolygon relations are assembled into polygons with holes. PBF reading uses
pyosmium (the PyPI distribution is named ``osmium``) and is imported only when
a .pbf path is opened, so unit tests stay on the stdlib XML parser.
"""
from __future__ import annotations

import math
from dataclasses import dataclass, field
from pathlib import Path
from xml.etree import ElementTree as ET

from shapely.geometry import Polygon


@dataclass
class Feature:
    osm_type: str
    osm_id: int
    tags: dict[str, str]
    polygons: list = field(default_factory=list)


def parse_length(value: str | None) -> float | None:
    if value is None:
        return None
    s = str(value).strip().lower().replace(",", ".")
    if not s:
        return None
    try:
        if s.endswith("'"):
            return float(s[:-1].strip()) * 0.3048
        parts = s.replace("feet", "ft").replace("foot", "ft").split()
        if len(parts) == 1:
            token = parts[0]
            if token.endswith("ft"):
                return float(token[:-2]) * 0.3048
            if token.endswith("cm"):
                return float(token[:-2]) / 100.0
            if token.endswith("m"):
                return float(token[:-1])
            return float(token)
        num = float(parts[0])
        unit = parts[1]
        if unit in ("ft", "feet", "foot"):
            return num * 0.3048
        if unit in ("m", "meter", "metre", "meters", "metres"):
            return num
        return num
    except ValueError:
        return None


_CARDINAL = {
    "n": 0.0, "nne": 22.5, "ne": 45.0, "ene": 67.5,
    "e": 90.0, "ese": 112.5, "se": 135.0, "sse": 157.5,
    "s": 180.0, "ssw": 202.5, "sw": 225.0, "wsw": 247.5,
    "w": 270.0, "wnw": 292.5, "nw": 315.0, "nnw": 337.5,
}


def parse_direction(value: str | None) -> float | None:
    if value is None or str(value).strip() == "":
        return None
    s = str(value).strip().lower()
    if s in _CARDINAL:
        return _CARDINAL[s]
    try:
        return float(s) % 360.0
    except ValueError:
        return None


def part_heights(tags: dict[str, str]) -> tuple[float | None, float, float | None, float | None]:
    """Return (height, min_height, roof_height, roof_angle_deg)."""
    height = parse_length(tags.get("height"))
    if height is None and tags.get("building:levels"):
        try:
            height = float(tags["building:levels"]) * 3.0
        except ValueError:
            height = None
    min_h = parse_length(tags.get("min_height"))
    if min_h is None and tags.get("building:min_level"):
        try:
            min_h = float(tags["building:min_level"]) * 3.0
        except ValueError:
            min_h = 0.0
    if min_h is None:
        min_h = 0.0
    return height, min_h, parse_length(tags.get("roof:height")), _angle(tags.get("roof:angle"))


def _angle(value: str | None) -> float | None:
    if value is None or str(value).strip() == "":
        return None
    try:
        return float(str(value).strip())
    except ValueError:
        return None


def is_part(tags: dict[str, str]) -> bool:
    return tags.get("building:part") not in (None, "no")


def is_buildingish(tags: dict[str, str]) -> bool:
    if "building:part" in tags or "building" in tags:
        return True
    if tags.get("man_made") in ("obelisk", "tower"):
        return True
    return False


def _polygon(coords) -> Polygon | None:
    if len(coords) < 4:
        return None
    try:
        poly = Polygon(coords)
    except Exception:
        return None
    if poly.is_empty:
        return None
    if not poly.is_valid:
        poly = poly.buffer(0)
    if poly.geom_type == "MultiPolygon":
        poly = max(poly.geoms, key=lambda g: g.area)
    if poly.geom_type != "Polygon" or poly.area <= 0:
        return None
    return poly


def _chain(pieces: list[tuple[list[int], list[tuple[float, float]]]]) -> list[list[tuple[float, float]]]:
    closed: list[list[tuple[float, float]]] = []
    open_pieces = []
    for ids, coords in pieces:
        if len(ids) >= 4 and ids[0] == ids[-1]:
            closed.append(coords)
        elif len(ids) >= 2:
            open_pieces.append([list(ids), list(coords)])
    unused = open_pieces
    while unused:
        ids, coords = unused.pop(0)
        grew = True
        guard = 0
        while grew and ids[0] != ids[-1] and guard < 10000:
            grew = False
            guard += 1
            for i, (ids2, coords2) in enumerate(unused):
                if ids2[0] == ids[-1]:
                    ids = ids + ids2[1:]
                    coords = coords + coords2[1:]
                    unused.pop(i)
                    grew = True
                    break
                if ids2[-1] == ids[-1]:
                    ids = ids + list(reversed(ids2[:-1]))
                    coords = coords + list(reversed(coords2[:-1]))
                    unused.pop(i)
                    grew = True
                    break
                if ids2[-1] == ids[0]:
                    ids = ids2[:-1] + ids
                    coords = coords2[:-1] + coords
                    unused.pop(i)
                    grew = True
                    break
                if ids2[0] == ids[0]:
                    ids = list(reversed(ids2[1:])) + ids
                    coords = list(reversed(coords2[1:])) + coords
                    unused.pop(i)
                    grew = True
                    break
        if ids and ids[0] == ids[-1] and len(coords) >= 4:
            closed.append(coords)
    return closed


def _polygons_from_members(ways: dict, members: list[tuple[str, int, str]]) -> list[Polygon]:
    outers = []
    inners = []
    for typ, ref, role in members:
        if typ not in ("w", "way"):
            continue
        rec = ways.get(ref)
        if rec is None:
            continue
        ids, coords = rec[0], rec[1]
        bucket = inners if role == "inner" else outers
        bucket.append((ids, coords))
    outer_rings = _chain(outers)
    inner_rings = _chain(inners)
    holes = []
    for coords in inner_rings:
        poly = _polygon(coords)
        if poly is not None:
            holes.append(poly)
    result = []
    for coords in outer_rings:
        outer = _polygon(coords)
        if outer is None:
            continue
        owned = []
        for hole in holes:
            pt = hole.representative_point()
            if outer.contains(pt):
                owned.append(list(hole.exterior.coords))
        if owned:
            try:
                poly = Polygon(list(outer.exterior.coords), owned)
            except Exception:
                poly = outer
            if not poly.is_valid:
                poly = poly.buffer(0)
            if poly.geom_type == "Polygon":
                result.append(poly)
            elif poly.geom_type == "MultiPolygon":
                result.extend(poly.geoms)
        else:
            result.append(outer)
    return [p for p in result if p.geom_type == "Polygon" and p.area > 0]


def _closed(ids: list[int]) -> bool:
    return len(ids) >= 4 and ids[0] == ids[-1]


def _keep_way(tags: dict[str, str], ids: list[int], keep_wikidata: set[str] | None) -> bool:
    if is_buildingish(tags):
        return True
    wiki = tags.get("wikidata")
    return bool(keep_wikidata and wiki in keep_wikidata and _closed(ids))


def features_from_tables(ways: dict, relations: list, keep_wikidata: set[str] | None = None) -> list[Feature]:
    """`ways` maps id -> (node_ids, lonlat_coords, tags)."""
    relation_members: set[int] = set()
    features: list[Feature] = []
    for rel_id, tags, members in relations:
        if not is_buildingish(tags) and not (keep_wikidata and tags.get("wikidata") in keep_wikidata):
            continue
        for typ, ref, _role in members:
            if typ in ("w", "way"):
                relation_members.add(ref)
        polys = _polygons_from_members(ways, members)
        if polys:
            features.append(Feature("relation", rel_id, tags, polys))
    for way_id, (ids, coords, tags) in ways.items():
        if way_id in relation_members and not is_part(tags) and not (
            keep_wikidata and tags.get("wikidata") in keep_wikidata
        ):
            continue
        if not _keep_way(tags, ids, keep_wikidata):
            continue
        if not _closed(ids):
            continue
        poly = _polygon(coords)
        if poly is None:
            continue
        features.append(Feature("way", way_id, tags, [poly]))
    return features


def load_xml(path: str | Path, targets=None) -> list[Feature]:
    root = ET.parse(path).getroot()
    ways: dict = {}
    relations = []
    nodes: dict[int, tuple[float, float]] = {}
    for el in root:
        tag = el.tag.split("}")[-1]
        if tag == "node":
            nodes[int(el.attrib["id"])] = (float(el.attrib["lon"]), float(el.attrib["lat"]))
        elif tag == "way":
            nds = [int(n.attrib["ref"]) for n in el if n.tag.split("}")[-1] == "nd"]
            tags = {
                t.attrib["k"]: t.attrib["v"]
                for t in el
                if t.tag.split("}")[-1] == "tag"
            }
            coords = [nodes[i] for i in nds if i in nodes]
            ids = [i for i in nds if i in nodes]
            ways[int(el.attrib["id"])] = (ids, coords, tags)
        elif tag == "relation":
            members = []
            tags = {}
            for child in el:
                ctag = child.tag.split("}")[-1]
                if ctag == "member":
                    members.append(
                        (child.attrib.get("type", ""), int(child.attrib["ref"]), child.attrib.get("role", ""))
                    )
                elif ctag == "tag":
                    tags[child.attrib["k"]] = child.attrib["v"]
            relations.append((int(el.attrib["id"]), tags, members))
    wikidata = {t.wikidata for t in targets} if targets else None
    return features_from_tables(ways, relations, wikidata)


def _bbox_contains(boxes, lon: float, lat: float) -> bool:
    for minlon, minlat, maxlon, maxlat in boxes:
        if minlon <= lon <= maxlon and minlat <= lat <= maxlat:
            return True
    return False


def target_boxes(targets, pad_m: float = 80.0) -> list[tuple[float, float, float, float]]:
    boxes = []
    for t in targets:
        # A way is kept only when one of its nodes falls in this box. The pad
        # covers a building a little larger than its part radius. A building
        # that is much larger (the Pentagon) sets reach_m. Without that, the
        # outer ring is never read and the landmark step has nothing to mesh.
        reach = t.reach_m if t.reach_m else t.radius_m + pad_m
        dlat = reach / 111320.0
        dlon = reach / (111320.0 * max(math.cos(math.radians(t.lat)), 0.2))
        boxes.append((t.lon - dlon, t.lat - dlat, t.lon + dlon, t.lat + dlat))
    return boxes


def load_pbf(path: str | Path, targets) -> list[Feature]:
    import osmium

    boxes = target_boxes(targets)

    class Handler(osmium.SimpleHandler):
        def __init__(self):
            super().__init__()
            self.ways = {}
            self.relations = []

        def way(self, w):
            ids = []
            coords = []
            inside = False
            for nd in w.nodes:
                if not nd.location.valid():
                    continue
                lon, lat = float(nd.location.lon), float(nd.location.lat)
                ids.append(int(nd.ref))
                coords.append((lon, lat))
                if not inside and _bbox_contains(boxes, lon, lat):
                    inside = True
            if not inside or len(ids) < 2:
                return
            tags = {t.k: t.v for t in w.tags}
            self.ways[int(w.id)] = (ids, coords, tags)

        def relation(self, r):
            tags = {t.k: t.v for t in r.tags}
            if not is_buildingish(tags):
                return
            members = [(m.type, int(m.ref), m.role) for m in r.members]
            self.relations.append((int(r.id), tags, members))

    handler = Handler()
    handler.apply_file(str(path), locations=True)
    # Drop relations that cite no way we kept (outside the landmark boxes).
    relations = []
    for rel in handler.relations:
        if any(ref in handler.ways for _typ, ref, _role in rel[2]):
            relations.append(rel)
    wikidata = {t.wikidata for t in targets}
    return features_from_tables(handler.ways, relations, wikidata)


def load_osm(path: str | Path, targets=None) -> list[Feature]:
    path = str(path)
    if path.endswith(".pbf"):
        if not targets:
            raise ValueError("PBF reads need landmark targets so the extract stays local")
        return load_pbf(path, targets)
    return load_xml(path, targets)
