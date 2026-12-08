"""Scene services and the landmark list for stream (c).

The Blended layer is CC BY 4.0, so it is tried first. A live spike showed it
does not contain a usable Smithsonian Castle, Library of Congress dome,
Washington Monument taper, or White House block (those meshes are missing or
only a few metres tall). The 2010 Buildings_SLP layer does. ``extract.py``
keeps Blended only when the numeric gate in ``mesh.py`` passes.
"""
from __future__ import annotations

from dataclasses import dataclass

BLENDED_LAYER = (
    "https://services.arcgis.com/neT9SoYxizqTHZPH/arcgis/rest/services/"
    "3D_Buildings_Blended_WebScene__PROPSED_FINAL_DRAFT_WSL1/SceneServer/layers/0"
)
SLP_LAYER = (
    "https://tiles.arcgis.com/tiles/neT9SoYxizqTHZPH/arcgis/rest/services/"
    "Buildings_SLP/SceneServer/layers/0"
)

# Item pages, for the licence file and the fixture credit.
BLENDED_ITEM = "f90ff86b092f4a8ebe95e4da41438d6f"
SLP_ITEM = "8fd9ea00c27946bdabf01695437602dc"

ATTR_BLENDED = (
    "DC Office of the Chief Technology Officer. "
    "3D Buildings Blended scene (2013 and 2024 multipatches), CC BY 4.0."
)
ATTR_SLP = (
    "District of Columbia Office of Planning. "
    "Geometry from the DC 3D Buildings scene (2005 imagery, 2010 updates), "
    "produced for the District by CyberCity3D, Inc. "
    "The District requests this credit."
)


@dataclass(frozen=True)
class Target:
    id: str
    name: str
    lat: float
    lon: float
    search_m: float
    kind: str  # obelisk, castle, dome, capitol, cathedral, house
    redaction: bool = False


# Preferred source in landmarks.json is cc3d for the castle and the Library.
# The Monument's manifest source is osm; this stream still emits a cc3d mesh
# because the obelisk taper is the thing the 2010 layer actually has.
PRIMARY: tuple[Target, ...] = (
    Target("smithsonian-castle", "Smithsonian Castle", 38.888159, -77.026063, 100, "castle"),
    Target(
        "loc-jefferson",
        "Library of Congress (Thomas Jefferson Building)",
        38.888634,
        -77.004719,
        80,
        "dome",
    ),
    Target("washington-monument", "Washington Monument", 38.889484, -77.035279, 50, "obelisk"),
    Target("us-capitol", "U.S. Capitol", 38.889886, -77.009056, 90, "capitol"),
    Target(
        "national-cathedral",
        "Washington National Cathedral",
        38.930671,
        -77.070656,
        80,
        "cathedral",
    ),
)

# Inside the Secret Service lidar redaction. Off unless CC3D_REDACTION_FILL=1.
# Treasury and the Eisenhower building are not in landmarks.json; the files are
# there for the fill, and the merge step ignores ids the manifest does not list.
REDACTION: tuple[Target, ...] = (
    Target("white-house", "White House", 38.897676, -77.036543, 40, "house", True),
    Target("treasury", "United States Treasury", 38.8975, -77.0343, 50, "house", True),
    Target(
        "eisenhower-eob",
        "Eisenhower Executive Office Building",
        38.8975,
        -77.0387,
        50,
        "house",
        True,
    ),
)


def targets(redaction_fill: bool) -> tuple[Target, ...]:
    if redaction_fill:
        return PRIMARY + REDACTION
    return PRIMARY
