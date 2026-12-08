"""Numeric landmark source gate (Capitol and Monument)."""
from __future__ import annotations

import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "cities" / "dc" / "bake"))
from landmark_decision import choose, score  # noqa: E402


class LandmarkDecision(unittest.TestCase):
    def test_monument_prefers_osm_taper(self):
        osm = {
            "height_m": 169.16,
            "footprint_m2": 380.0,
            "dx_m": 16.8,
            "dy_m": 27.6,
            "prism_m3": 380.0 * 169.16,
        }
        cc3d = {
            "height_m": 168.9,
            "footprint_m2": 26.4 * 17.5,
            "dx_m": 26.4,
            "dy_m": 17.5,
            "prism_m3": 26.4 * 17.5 * 168.9,
        }
        picked, detail = choose("washington-monument", {"osm": osm, "cc3d": cc3d})
        self.assertEqual(picked, "osm")
        self.assertLess(score("washington-monument", osm), score("washington-monument", cc3d))
        self.assertIn("scores", detail)

    def test_capitol_prefers_osm_footprint(self):
        osm = {
            "height_m": 87.78,
            "footprint_m2": 26766.0,
            "dx_m": 265.0,
            "dy_m": 137.8,
            "prism_m3": 26766.0 * 87.78,
        }
        cc3d = {
            "height_m": 72.79,
            "footprint_m2": 88.1 * 227.6,
            "dx_m": 88.1,
            "dy_m": 227.6,
            "prism_m3": 88.1 * 227.6 * 72.79,
        }
        picked, _ = choose("us-capitol", {"osm": osm, "cc3d": cc3d})
        self.assertEqual(picked, "osm")


if __name__ == "__main__":
    unittest.main()