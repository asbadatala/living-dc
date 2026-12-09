"""Landmark targets the OSM builder knows how to emit.

b1 covers the Mall memorials whose OSM parts already carry roof tags.
b2 appends the Capitol, the Washington Monument and the Supreme Court.
The Pentagon is in Virginia, so it is built from the region extract, not the District one.
"""
from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class Target:
    id: str
    name: str
    wikidata: str
    lat: float
    lon: float
    radius_m: float
    # How far from this point the PBF read must reach, in metres. Zero means
    # radius_m plus the reader's pad. radius_m itself only buffers the outline
    # once that outline has been loaded, so a large building keeps a small part
    # buffer. The Pentagon's wall is about 240 m from its centre.
    reach_m: float = 0.0


TARGETS: list[Target] = [
    Target("lincoln-memorial", "Lincoln Memorial", "Q213559", 38.889268, -77.050177, 55),
    Target("jefferson-memorial", "Jefferson Memorial", "Q326183", 38.881406, -77.036469, 20),
    Target("white-house", "White House", "Q35525", 38.897676, -77.036543, 20),
    Target("us-capitol", "U.S. Capitol", "Q54109", 38.889886, -77.009056, 40),
    Target("washington-monument", "Washington Monument", "Q178114", 38.889484, -77.035279, 30),
    Target("supreme-court", "Supreme Court of the United States", "Q1579670", 38.890624, -77.004439, 20),
    Target("pentagon", "The Pentagon", "Q11208", 38.870989, -77.055961, 10, reach_m=300),
]


def select_targets(ids: list[str] | None) -> list[Target]:
    if not ids:
        return list(TARGETS)
    wanted = set(ids)
    found = [t for t in TARGETS if t.id in wanted]
    missing = wanted - {t.id for t in found}
    if missing:
        raise SystemExit(f"unknown landmark id: {', '.join(sorted(missing))}")
    return found
