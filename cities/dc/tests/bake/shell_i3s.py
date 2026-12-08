"""Decode a two-node DC 2024 I3S fixture (CC BY 4.0, credited in shell_fixture/CREDIT.txt).

Checks vertex counts and that the Washington Monument shaft, in the city frame, lands within
1 m of the frame origin. The centre in city.json is the monument pin rounded so that it still
matches the four-decimal check in city.test.ts.
"""
from __future__ import annotations

import json
import os
import sys
import unittest

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
CITY = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, os.path.join(CITY, "bake"))
from common.geo import lonlat_to_local  # noqa: E402
from shell.i3s import decode_draco, gunzip, split_buildings  # noqa: E402

FIX = os.path.join(HERE, "shell_fixture")
# Frozen from the committed Draco buffers. Resource id -> (unique vertices, triangles).
EXPECTED = {969: (10028, 19812), 530: (2207, 4256)}


def _obelisk(verts: np.ndarray, faces: np.ndarray, feat: np.ndarray):
    """The Washington Monument leaf: the only feature whose top is above 150 m."""
    buildings = split_buildings(verts, faces, feat, 969)
    tall = max(buildings, key=lambda b: float(b[2][:, 2].max()))
    return tall


class FixtureDecode(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with open(os.path.join(FIX, "nodes.json"), encoding="utf8") as f:
            nodes = {int(n["mesh"]["geometry"]["resource"]): n for n in json.load(f)}
        cls.decoded = {}
        for gid in EXPECTED:
            with open(os.path.join(FIX, f"{gid}.drc.gz"), "rb") as f:
                raw = gunzip(f.read())
            cls.decoded[gid] = (nodes[gid],) + decode_draco(raw, nodes[gid]["obb"])

    def test_vertex_counts(self):
        for gid, (nv, nt) in EXPECTED.items():
            _node, verts, faces, _feat = self.decoded[gid]
            self.assertEqual(len(verts), nv, gid)
            self.assertEqual(len(faces), nt, gid)

    def test_monument_base_within_1m_of_origin(self):
        _node, verts, faces, feat = self.decoded[969]
        tall = _obelisk(verts, faces, feat)
        v = tall[2]
        c = v[:, :2].mean(0)
        dist_origin = float(np.hypot(c[0], c[1]))
        px, py = lonlat_to_local(-77.035279, 38.889484)
        dist_pin = float(np.hypot(c[0] - px, c[1] - py))
        top = float(v[:, 2].max())
        print(f"monument centroid local ({c[0]:.3f}, {c[1]:.3f}) dist_origin {dist_origin:.3f} m dist_pin {dist_pin:.2f} m top {top:.1f} m")
        self.assertGreater(top, 150.0)
        self.assertLess(dist_origin, 1.0)

    def test_fixture_under_200kb(self):
        total = sum(os.path.getsize(os.path.join(FIX, name)) for name in os.listdir(FIX))
        self.assertLess(total, 200_000)


if __name__ == "__main__":
    unittest.main(verbosity=2)
