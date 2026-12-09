"""Numeric proof for the Lincoln Memorial, Jefferson Memorial and White House.

Heights and footprints are checked against National Park Service figures and
against the surveyed OSM tags. Vertex and triangle counts are golden: they
come from the committed Geofabrik fixtures, not from a live Overpass call.
"""
import importlib
import subprocess
import sys
import unittest
from pathlib import Path

for _mod, _pkg in (("numpy", "numpy"), ("shapely", "shapely>=2.0")):
    try:
        importlib.import_module(_mod)
    except ImportError:
        subprocess.check_call([sys.executable, "-m", "pip", "install", "-q", _pkg])

import numpy as np

BAKE = Path(__file__).resolve().parents[3] / "bake"
FIXTURES = Path(__file__).resolve().parents[2] / "fixtures" / "osm"
if str(BAKE) not in sys.path:
    sys.path.insert(0, str(BAKE))

from landmarks_osm import ATTRIBUTION  # noqa: E402
from landmarks_osm.build import choose_features, mesh_landmark, summarise  # noqa: E402
from landmarks_osm.osmio import load_xml, part_heights  # noqa: E402
from landmarks_osm.targets import select_targets  # noqa: E402

FT = 0.3048


def _build(landmark_id):
    target = select_targets([landmark_id])[0]
    features = load_xml(FIXTURES / f"{landmark_id}.osm", [target])
    mesh = mesh_landmark(features, target)
    return target, features, mesh, summarise(mesh)


class LandmarkProofTest(unittest.TestCase):
    def test_lincoln_matches_the_nps_temple(self):
        _target, features, mesh, stats = _build("lincoln-memorial")
        # NPS: 99 ft above grade. OSM (and this mesh) tops out at 30 m = 98.4 ft.
        self.assertAlmostEqual(stats["max_z"], 30.0, places=2)
        self.assertAlmostEqual(stats["height_ft"], 99.0, delta=0.7)
        # NPS retaining wall: east and west sides 257 ft. Mesh north-south extent.
        self.assertAlmostEqual(stats["dy_m"], 257 * FT, delta=1.0)
        # 257 x 187 ft wall rectangle, plus the eastern steps.
        wall_m2 = 257 * 187 * FT * FT
        self.assertAlmostEqual(stats["footprint_m2"], wall_m2, delta=0.08 * wall_m2)
        chosen, _zone = choose_features(features, select_targets(["lincoln-memorial"])[0])
        columns = [f for f, _polys in chosen if f.tags.get("building:part") == "column"]
        # 36 states in the Union in 1865, plus the two columns in antis.
        self.assertEqual(len(columns), 38)
        self.assertEqual(stats["vertices"], 2555)
        self.assertEqual(stats["triangles"], 1469)
        self.assertIn("marble", set(mesh.face_mats.tolist()))
        self._common(mesh)

    def test_jefferson_dome_and_colonnade(self):
        target, features, mesh, stats = _build("jefferson-memorial")
        # Surveyed dome top is 39 m (128 ft).
        self.assertAlmostEqual(stats["max_z"], 39.0, places=2)
        self.assertAlmostEqual(stats["height_ft"], 39.0 / FT, delta=0.1)
        v = np.asarray(mesh.vertices, dtype=np.float64)
        apex = v[v[:, 2] > stats["max_z"] - 0.05]
        self.assertGreater(len(apex), 0)
        crown = apex[:, :2] - apex[:, :2].mean(axis=0)
        self.assertLess(float(np.linalg.norm(crown, axis=1).max()), 0.25)
        # Shoulder of the dome, below the crown and above every other part.
        shoulder = v[(v[:, 2] > 33.0) & (v[:, 2] < 36.0)]
        self.assertGreater(len(shoulder), 10)
        radius = np.linalg.norm(shoulder[:, :2] - apex[:, :2].mean(axis=0), axis=1)
        self.assertGreater(float(np.median(radius)), 8.0)
        self.assertLess(float(np.median(radius)), 16.0)
        chosen, _zone = choose_features(features, target)
        drums = 0
        for feature, polys in chosen:
            height, _min_h, _roof, _angle = part_heights(feature.tags)
            area = sum(p.area for p in polys)
            if height is not None and abs(height - 16.5) < 0.1 and area < 8:
                drums += 1
        self.assertEqual(drums, 34)
        self.assertEqual(stats["vertices"], 7003)
        self.assertEqual(stats["triangles"], 4598)
        self.assertAlmostEqual(stats["footprint_m2"], 6967.0, delta=15.0)
        self._common(mesh)

    def test_white_house_residence_roofs(self):
        target, features, mesh, stats = _build("white-house")
        # Chimney tops are tagged 23 m (75.5 ft); the main roof is 21 m (~69 ft).
        self.assertAlmostEqual(stats["max_z"], 23.0, places=2)
        self.assertAlmostEqual(stats["height_ft"], 23.0 / FT, delta=0.1)
        v = np.asarray(mesh.vertices, dtype=np.float64)
        self.assertGreater(np.sum(np.abs(v[:, 2] - 21.0) < 0.05), 0)
        # North-south depth includes the porticoes; east-west includes the west colonnade.
        self.assertAlmostEqual(stats["dy_m"], 50.7, delta=1.0)
        self.assertGreater(stats["dx_m"], 168 * FT)
        self.assertLess(stats["dx_m"], 100.0)
        self.assertAlmostEqual(stats["footprint_m2"], 2212.0, delta=30.0)
        chosen, _zone = choose_features(features, target)
        shapes = {(f.tags.get("roof:shape") or "flat") for f, _p in chosen}
        self.assertIn("gabled", shapes)
        self.assertIn("hipped", shapes)
        self.assertIn("pyramidal", shapes)
        # The residence outline is a multipolygon relation, not a second solid box.
        relations = [f for f in features if f.osm_type == "relation" and f.tags.get("wikidata") == "Q35525"]
        self.assertEqual(len(relations), 1)
        self.assertEqual(relations[0].tags.get("type"), "multipolygon")
        self.assertEqual(stats["vertices"], 2948)
        self.assertEqual(stats["triangles"], 1749)
        self._common(mesh)

    def test_white_house_is_not_the_redaction_block(self):
        """The CC3D redaction fill is a 203 by 65 m slab, 27.78 m tall, 202 vertices.
        The mesh from the OSM fixture is the residence: pitched roofs, columns, chimneys.
        """
        target, features, mesh, stats = _build("white-house")
        self.assertGreater(stats["vertices"], 1000)
        self.assertLess(stats["dx_m"], 120.0)
        self.assertAlmostEqual(stats["height_m"], 23.0, delta=0.2)
        self.assertNotAlmostEqual(stats["height_m"], 27.78, delta=0.4)
        chosen, _zone = choose_features(features, target)
        columns = 0
        chimneys = 0
        for feature, polys in chosen:
            height, _min_h, _roof, _angle = part_heights(feature.tags)
            area = sum(p.area for p in polys)
            if height is None:
                continue
            if area < 2.0 and height >= 15.0:
                columns += 1
            if 3.0 < area < 8.0 and height >= 22.5:
                chimneys += 1
        self.assertGreaterEqual(columns, 10)
        self.assertGreaterEqual(chimneys, 6)
        v = np.asarray(mesh.vertices, dtype=np.float64)
        ridge = np.sum((v[:, 2] > 18.5) & (v[:, 2] < 22.5))
        self.assertGreater(int(ridge), 20)
        levels = np.unique(np.round(v[:, 2], 1))
        self.assertGreater(len(levels), 4)
        self._common(mesh)

    def _common(self, mesh):
        self.assertEqual(mesh.source, "osm")
        self.assertIn("OpenStreetMap", mesh.attribution)
        self.assertIn("ODbL", mesh.attribution)
        self.assertEqual(mesh.attribution, ATTRIBUTION)
        self.assertEqual(len(mesh.face_mats), len(mesh.triangles))
        self.assertTrue(np.isfinite(mesh.vertices).all())


if __name__ == "__main__":
    unittest.main()
