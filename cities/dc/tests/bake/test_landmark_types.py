"""Landmark mesh contract tests (PR1). Run: python3 -m unittest discover -s cities/dc/tests/bake"""
import json
import sys
import unittest
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[4]
sys.path.insert(0, str(ROOT / "cities" / "dc" / "bake" / "common"))

from landmark_types import (  # noqa: E402
    LandmarkMesh,
    LandmarkValidationError,
    load_manifest,
    tetrahedron_example,
    validate_mesh,
)

MANIFEST = ROOT / "cities" / "dc" / "bake" / "landmarks.json"
CITY = json.loads((ROOT / "cities" / "dc" / "city.json").read_text(encoding="utf8"))
BOUNDS = CITY["bounds"]


class LandmarkTypesTest(unittest.TestCase):
    def test_handwritten_mesh_passes(self):
        mesh = tetrahedron_example()
        validate_mesh(mesh)
        self.assertEqual(mesh.vertices.dtype, np.float32)
        self.assertEqual(mesh.triangles.dtype, np.int32)

    def test_rejects_out_of_range_index(self):
        mesh = tetrahedron_example()
        mesh.triangles[0, 0] = 99
        with self.assertRaises(LandmarkValidationError):
            validate_mesh(mesh)

    def test_manifest_loads_ten_landmarks_in_bounds(self):
        m = load_manifest(MANIFEST)
        self.assertEqual(m.v, 1)
        self.assertEqual(len(m.landmarks), 10)
        ids = {x.id for x in m.landmarks}
        self.assertEqual(len(ids), 10)
        for lm in m.landmarks:
            self.assertGreater(lm.lat, BOUNDS["south"])
            self.assertLess(lm.lat, BOUNDS["north"])
            self.assertGreater(lm.lon, BOUNDS["west"])
            self.assertLess(lm.lon, BOUNDS["east"])


if __name__ == "__main__":
    unittest.main()