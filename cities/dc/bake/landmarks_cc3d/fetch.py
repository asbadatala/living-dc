"""Download I3S node indexes and geometry buffers into the gitignored cache."""
from __future__ import annotations

import gzip
import json
import math
import re
import time
import urllib.error
import urllib.request
from pathlib import Path

import numpy as np

from i3s16 import I3SError, I3SGeometry, decode_geometry
from mesh import MERCATOR_R

_UA = "living-dc-bake/0.1 (https://github.com/asbadatala/living-dc)"
_ID = re.compile(r"[A-Za-z0-9_.-]+")


class FetchError(RuntimeError):
    pass


def _safe(node_id: str) -> str:
    if not _ID.fullmatch(node_id):
        raise FetchError(f"unexpected node id {node_id!r}")
    return node_id


def mercator(lon: float, lat: float) -> tuple[float, float]:
    """EPSG:3857 metres. Y uses the earth radius, which is MERCATOR_R / pi."""
    x = lon * MERCATOR_R / 180.0
    y = math.log(math.tan((90.0 + lat) * math.pi / 360.0)) * MERCATOR_R / math.pi
    return x, y


class Cache:
    def __init__(self, root: Path, base_url: str):
        self.root = root
        self.base = base_url.rstrip("/")
        self.root.mkdir(parents=True, exist_ok=True)

    def get(self, rel: str) -> bytes:
        rel = rel.lstrip("/")
        if ".." in rel.split("/"):
            raise FetchError(f"refusing path {rel}")
        # Flat name: a node document and that node's geometry must not share a path.
        path = self.root / rel.replace("/", "__")
        if path.is_file() and path.stat().st_size > 0:
            return path.read_bytes()
        url = f"{self.base}/{rel}"
        last: Exception | None = None
        for attempt in range(4):
            try:
                req = urllib.request.Request(url, headers={"User-Agent": _UA})
                with urllib.request.urlopen(req, timeout=90) as resp:
                    data = resp.read()
                if len(data) >= 2 and data[:2] == b"\x1f\x8b":
                    data = gzip.decompress(data)
            except urllib.error.HTTPError as exc:
                if exc.code == 404:
                    raise FetchError(f"404 {url}") from exc
                last = exc
                time.sleep(1 + 2 * attempt)
                continue
            except urllib.error.URLError as exc:
                last = exc
                time.sleep(1 + 2 * attempt)
                continue
            path.parent.mkdir(parents=True, exist_ok=True)
            tmp = path.with_suffix(path.suffix + ".part")
            tmp.write_bytes(data)
            tmp.replace(path)
            return data
        raise FetchError(f"failed {url}: {last}")

    def geometry(self, node_id: str) -> I3SGeometry:
        raw = self.get(f"nodes/{_safe(node_id)}/geometries/0")
        try:
            return decode_geometry(raw)
        except I3SError as exc:
            raise FetchError(f"node {node_id}: {exc}") from exc


def _anchor(node: dict) -> np.ndarray:
    obb = node.get("obb")
    if isinstance(obb, dict) and "center" in obb:
        return np.asarray(obb["center"], dtype=np.float64)
    mbs = node.get("mbs")
    if not mbs:
        raise FetchError("node has no obb centre or mbs")
    return np.asarray(mbs[:3], dtype=np.float64)


def _covers(node: dict, xy: tuple[float, float], pad: float) -> bool:
    if isinstance(node.get("obb"), dict) and "halfSize" in node["obb"]:
        centre = node["obb"]["center"]
        half = node["obb"]["halfSize"]
        radius = math.hypot(float(half[0]), float(half[1])) + pad
        return math.hypot(xy[0] - centre[0], xy[1] - centre[1]) <= radius
    mbs = node.get("mbs")
    if not mbs:
        return False
    return math.hypot(xy[0] - mbs[0], xy[1] - mbs[1]) <= float(mbs[3]) + pad


def blended_leaves(cache: Cache, points: list[tuple[float, float]]) -> list[dict]:
    """Leaf nodes of the Blended node pages whose bounds can cover a target."""
    cached = cache.root / "leaves.json"
    if cached.is_file():
        nodes = json.loads(cached.read_text(encoding="utf8"))
    else:
        nodes = []
        for page in range(80):
            try:
                raw = cache.get(f"nodepages/{page}")
            except FetchError:
                break
            try:
                doc = json.loads(raw)
            except json.JSONDecodeError:
                break
            batch = doc.get("nodes") if isinstance(doc, dict) else None
            if not batch or doc.get("error"):
                break
            nodes.extend(batch)
        leaves = [n for n in nodes if n.get("mesh") and not n.get("children")]
        if not leaves:
            raise FetchError("blended node index was empty")
        cached.write_text(json.dumps(leaves), encoding="utf8")
        nodes = leaves
    out = []
    for node in nodes:
        if any(_covers(node, xy, 40) for xy in points):
            out.append(node)
    return out


def blended_anchor(node: dict) -> tuple[str, np.ndarray]:
    resource = node.get("mesh", {}).get("geometry", {}).get("resource")
    if resource is None:
        raise FetchError("blended node has no geometry resource")
    return _safe(str(resource)), _anchor(node)


def slp_leaves(cache: Cache, points: list[tuple[float, float]]) -> list[dict]:
    """Finest Buildings_SLP nodes that can cover a target. The tree is pruned by MBS."""
    root = json.loads(cache.get("nodes/root"))
    queue = [child["id"] for child in root.get("children") or [] if any(_covers(child, xy, 80) for xy in points)]
    seen: set[str] = set()
    leaves: list[dict] = []
    fetched = 0
    while queue:
        node_id = _safe(str(queue.pop()))
        if node_id in seen:
            continue
        seen.add(node_id)
        doc = json.loads(cache.get(f"nodes/{node_id}"))
        fetched += 1
        if fetched > 400:
            raise FetchError("SLP walk exceeded 400 nodes; refusing to crawl the city")
        children = doc.get("children") or []
        if children:
            for child in children:
                if any(_covers(child, xy, 80) for xy in points):
                    queue.append(child["id"])
            continue
        if doc.get("geometryData"):
            leaves.append({"id": doc["id"], "mbs": doc["mbs"], "anchor": _anchor(doc).tolist()})
    return leaves
