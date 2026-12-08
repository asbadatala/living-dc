"""Local metric frame for DC bake scripts. x = east, y = north, z = up (metres from city centre)."""
from __future__ import annotations

import json
import math
import os
from typing import Tuple

import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))))
CITY_PATH = os.path.join(ROOT, "cities", "dc", "city.json")
CITY = json.load(open(CITY_PATH, encoding="utf8"))
LAT0 = float(CITY["center"]["lat"])
LON0 = float(CITY["center"]["lon"])
_p = math.radians(LAT0)
M_LAT = 111132.954 - 559.822 * math.cos(2 * _p) + 1.175 * math.cos(4 * _p)
M_LON = 111412.84 * math.cos(_p) - 93.5 * math.cos(3 * _p) + 0.118 * math.cos(5 * _p)
BOUNDS = CITY["bounds"]
S, W, N, E = (float(BOUNDS[k]) for k in ("south", "west", "north", "east"))


def lonlat_to_local(lon: float, lat: float) -> Tuple[float, float]:
    """Return (x east, y north) in metres from the Washington Monument origin."""
    x = (lon - LON0) * M_LON
    y = (lat - LAT0) * M_LAT
    return x, y


def local_to_lonlat(x: float, y: float) -> Tuple[float, float]:
    lon = x / M_LON + LON0
    lat = y / M_LAT + LAT0
    return lon, lat


def lonlat_to_local_batch(lon: np.ndarray, lat: np.ndarray) -> np.ndarray:
    """Stack (x, y) for arrays."""
    x = (np.asarray(lon, dtype=np.float64) - LON0) * M_LON
    y = (np.asarray(lat, dtype=np.float64) - LAT0) * M_LAT
    return np.column_stack([x, y])


def cos_lat_scale() -> float:
    """cos(lat) scale factor used when converting I3S metre offsets (scout dec.py pattern)."""
    return math.cos(_p)