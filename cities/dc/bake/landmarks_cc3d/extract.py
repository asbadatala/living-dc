"""Extract a handful of DC landmark meshes into out/landmarks/cc3d/.

Blended (CC BY 4.0) is preferred when its geometry passes the gate in mesh.py.
The 2010 Buildings_SLP layer is used where Blended is a slab, a pad, or a hole.
Redaction-zone buildings are written only when CC3D_REDACTION_FILL=1.
"""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent / "common"))

import numpy as np

from fetch import Cache, FetchError, blended_anchor, blended_leaves, mercator, slp_leaves
from landmark_types import save_npz
from mesh import (
    Candidate,
    apply_anchor,
    better,
    candidate_from_feature,
    explain,
    mercator_to_local,
    min_distance,
    passes,
    prefer,
    target_local,
    to_landmark,
)
from sources import ATTR_BLENDED, ATTR_SLP, BLENDED_LAYER, REDACTION, SLP_LAYER, Target, targets


def _enabled(name: str) -> bool:
    return os.environ.get(name, "0").strip().lower() in {"1", "true", "yes", "on"}


def _root() -> Path:
    env = os.environ.get("ROOT")
    if env:
        return Path(env)
    return HERE.parents[3]


def _scan(
    cache: Cache,
    nodes: list[dict],
    spec: Target,
    *,
    layer: str,
    attribution: str,
    identity,
) -> tuple[Candidate | None, Candidate | None]:
    """Best gate-passing feature, and the tallest feature in range (for the log)."""
    chosen: Candidate | None = None
    tallest: Candidate | None = None
    east, north = target_local(spec.lon, spec.lat)
    seen: set[str] = set()
    for node in nodes:
        node_id, anchor = identity(node)
        if node_id in seen:
            continue
        seen.add(node_id)
        try:
            geom = cache.geometry(node_id)
        except FetchError as exc:
            print(f"cc3d: skip {layer} {node_id}: {exc}", file=sys.stderr)
            continue
        placed = mercator_to_local(apply_anchor(geom.positions, anchor))
        for index in range(len(geom)):
            start, end = (int(geom.face_ranges[index, 0]), int(geom.face_ranges[index, 1]))
            local = placed[3 * start : 3 * (end + 1)]
            if min_distance(local, east, north) > spec.search_m:
                continue
            try:
                cand = candidate_from_feature(
                    geom,
                    index,
                    anchor,
                    kind=spec.kind,
                    layer=layer,
                    node_id=node_id,
                    attribution=attribution,
                )
            except ValueError as exc:
                print(f"cc3d: skip {layer} {node_id} feature {index}: {exc}", file=sys.stderr)
                continue
            tallest = better(tallest, cand)
            if passes(spec.kind, cand.stats):
                chosen = better(chosen, cand)
    return chosen, tallest


def _line(layer: str, spec: Target, chosen: Candidate | None, tallest: Candidate | None) -> str:
    if chosen is not None:
        stat = chosen.stats
        return (
            f"  {layer}: node={chosen.node_id} feature={chosen.feature_id} {explain(spec.kind, stat)}"
        )
    if tallest is not None:
        return (
            f"  {layer}: node={tallest.node_id} feature={tallest.feature_id} "
            f"{explain(spec.kind, tallest.stats)} (no feature passed)"
        )
    return f"  {layer}: {explain(spec.kind, None)}"


def _write(out: Path, spec: Target, cand: Candidate) -> None:
    mesh = to_landmark(spec.id, spec.name, cand)
    save_npz(mesh, out / f"{spec.id}.npz")
    stats = cand.stats
    sidecar = {
        "id": spec.id,
        "name": spec.name,
        "source": "cc3d",
        "layer": cand.layer,
        "node": cand.node_id,
        "featureId": cand.feature_id,
        "attribution": cand.attribution,
        "redaction": spec.redaction,
        "vertices": stats.vertices,
        "triangles": stats.triangles,
        "heightM": round(stats.height, 2),
        "zMin": round(stats.zmin, 2),
        "zMax": round(stats.zmax, 2),
        "dx": round(stats.dx, 2),
        "dy": round(stats.dy, 2),
        "crownM": round(stats.crown, 2),
        "tipM": round(stats.tip, 2),
        "centroid": [round(stats.centroid_x, 2), round(stats.centroid_y, 2)],
    }
    (out / f"{spec.id}.json").write_text(json.dumps(sidecar, indent=2) + "\n", encoding="utf8")


def main() -> None:
    root = _root()
    fill = _enabled("CC3D_REDACTION_FILL")
    specs = targets(fill)
    cache_root = Path(os.environ.get("CC3D_CACHE", root / ".geo" / "dc" / "cc3d"))
    out = Path(os.environ.get("CC3D_OUT", root / "out" / "landmarks" / "cc3d"))
    out.mkdir(parents=True, exist_ok=True)
    if not fill:
        for spec in REDACTION:
            for ext in (".npz", ".json"):
                stale = out / f"{spec.id}{ext}"
                if stale.is_file():
                    stale.unlink()
    points = [mercator(spec.lon, spec.lat) for spec in specs]
    blended_nodes: list[dict] = []
    try:
        blended_nodes = blended_leaves(Cache(cache_root / "blended", BLENDED_LAYER), points)
        print(f"cc3d: blended leaves covering targets: {len(blended_nodes)}", flush=True)
    except FetchError as exc:
        print(f"cc3d: blended layer unavailable ({exc}); using the 2010 layer", file=sys.stderr)
    try:
        slp_nodes = slp_leaves(Cache(cache_root / "slp", SLP_LAYER), points)
    except FetchError as exc:
        raise SystemExit(f"cc3d: 2010 layer unavailable: {exc}") from exc
    print(f"cc3d: 2010 leaves covering targets: {len(slp_nodes)}", flush=True)
    blended_cache = Cache(cache_root / "blended", BLENDED_LAYER)
    slp_cache = Cache(cache_root / "slp", SLP_LAYER)
    written = 0
    for spec in specs:
        b_chosen, b_tall = _scan(
            blended_cache,
            blended_nodes,
            spec,
            layer="blended",
            attribution=ATTR_BLENDED,
            identity=blended_anchor,
        )
        s_chosen, s_tall = _scan(
            slp_cache,
            slp_nodes,
            spec,
            layer="slp",
            attribution=ATTR_SLP,
            identity=lambda node: (node["id"], np.asarray(node["anchor"], dtype=np.float64)),
        )
        print(f"cc3d {spec.id}:", flush=True)
        print(_line("blended", spec, b_chosen, b_tall), flush=True)
        print(_line("slp", spec, s_chosen, s_tall), flush=True)
        # b_chosen / s_chosen are already gate-passing. Blended wins when present.
        chosen = prefer(b_chosen, s_chosen)
        if chosen is None:
            raise SystemExit(f"cc3d: {spec.id} failed the geometry gate on both layers")
        _write(out, spec, chosen)
        written += 1
        print(f"  -> {chosen.layer} wrote out/landmarks/cc3d/{spec.id}.npz", flush=True)
    fill_s = "on" if fill else "off"
    print(f"cc3d: wrote {written} meshes (redaction fill {fill_s})", flush=True)


if __name__ == "__main__":
    main()
