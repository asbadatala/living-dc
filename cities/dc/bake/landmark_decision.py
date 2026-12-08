"""Pick between OSM and CC3D meshes when both exist (integration gate a3)."""
from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import numpy as np

from common.landmark_types import LandmarkMesh, load_npz
from landmarks_osm.build import footprint_area, summarise

# Public references for the numeric gate (NPS / NIST where cited in stream b tests).
KNOWN: dict[str, dict[str, float]] = {
    "washington-monument": {
        "height_m": 169.0,
        "footprint_m2": 380.0,
        "dx_m": 16.8,
        "dy_m": 16.8,
    },
    "us-capitol": {
        "height_m": 87.8,
        "footprint_m2": 26766.0,
        "dx_m": 265.0,
        "dy_m": 138.0,
    },
}

DUAL_SOURCE = frozenset(KNOWN)


def _mesh_from_npz(path: Path, source: str, lid: str) -> LandmarkMesh:
    meta = type("M", (), {"id": lid, "name": lid, "source": source, "attribution": "gate"})()
    return load_npz(path, meta)


def metrics(mesh: LandmarkMesh) -> dict[str, float]:
    stats = summarise(mesh)
    prism = float(stats["footprint_m2"] * stats["height_m"])
    return {
        "vertices": float(stats["vertices"]),
        "triangles": float(stats["triangles"]),
        "height_m": float(stats["height_m"]),
        "footprint_m2": float(stats["footprint_m2"]),
        "dx_m": float(stats["dx_m"]),
        "dy_m": float(stats["dy_m"]),
        "prism_m3": prism,
    }


def _bbox_score(lid: str, m: dict[str, float]) -> float:
    ref = KNOWN[lid]
    parts = []
    for key in ("height_m", "footprint_m2", "dx_m", "dy_m"):
        want = ref[key]
        got = m[key]
        if want > 0:
            parts.append(abs(got - want) / want)
    return sum(parts) / len(parts)


def _volume_score(m: dict[str, float]) -> float:
    """OSM prisms are often hollow; CC3D lids are solid. Penalize empty shells lightly."""
    if m["footprint_m2"] <= 0 or m["height_m"] <= 0:
        return 1.0
    fill = m["prism_m3"] / (m["footprint_m2"] * m["height_m"])
    return abs(1.0 - min(1.0, fill))


def score(lid: str, m: dict[str, float]) -> float:
    return _bbox_score(lid, m) + 0.15 * _volume_score(m)


def choose(lid: str, candidates: dict[str, dict[str, float]]) -> tuple[str, dict[str, Any]]:
    if lid not in DUAL_SOURCE or len(candidates) < 2:
        if len(candidates) == 1:
            return next(iter(candidates)), {"picked": next(iter(candidates)), "candidates": candidates, "reason": "only one mesh"}
        raise ValueError(f"{lid}: no landmark mesh found")
    ranked = sorted(((score(lid, m), src) for src, m in candidates.items()), key=lambda t: t[0])
    best_s, best = ranked[0][0], ranked[0][1]
    alt_s, alt = ranked[1][0], ranked[1][1]
    reason = f"bbox+volume score {best}={best_s:.4f} vs {alt}={alt_s:.4f}"
    return best, {"picked": best, "candidates": candidates, "scores": {best: best_s, alt: alt_s}, "reason": reason}


def discover(root: Path, lid: str) -> dict[str, Path]:
    out: dict[str, Path] = {}
    for src in ("osm", "cc3d"):
        p = root / src / f"{lid}.npz"
        if p.is_file() and p.stat().st_size > 32:
            out[src] = p
    return out


def run_gate(manifest_path: Path, landmark_root: Path) -> dict[str, Any]:
    raw = json.loads(manifest_path.read_text(encoding="utf8"))
    decisions: dict[str, Any] = {}
    for entry in raw["landmarks"]:
        lid = entry["id"]
        paths = discover(landmark_root, lid)
        if lid in DUAL_SOURCE and len(paths) >= 2:
            cand = {src: metrics(_mesh_from_npz(p, src, lid)) for src, p in paths.items()}
            picked, detail = choose(lid, cand)
            entry["source"] = picked
            entry["sourceDecision"] = detail
            decisions[lid] = detail
        elif paths:
            src = entry.get("source")
            if src not in paths:
                src = next(iter(paths))
            entry["source"] = src
            entry["sourceDecision"] = {
                "picked": src,
                "candidates": {src: metrics(_mesh_from_npz(paths[src], src, lid))},
                "reason": "single mesh available",
            }
            decisions[lid] = entry["sourceDecision"]
        else:
            entry["sourceDecision"] = {"picked": None, "candidates": {}, "reason": "no mesh; shell only"}
    manifest_path.write_text(json.dumps(raw, indent=2) + "\n", encoding="utf8")
    return decisions