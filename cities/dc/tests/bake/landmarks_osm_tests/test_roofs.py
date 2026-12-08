"""Golden checks for every OSM roof shape the landmark builder claims."""
import importlib
import math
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
from shapely.geometry import Polygon

BAKE = Path(__file__).resolve().parents[3] / "bake"
if str(BAKE) not in sys.path:
    sys.path.insert(0, str(BAKE))

from landmarks_osm.geometry import extrude_polygon, projected_up_area  # noqa: E402
from landmarks_osm.osmio import load_xml, part_heights  # noqa: E402


def _rect(w=20.0, d=10.0):
    return Polygon([(0, 0), (w, 0), (w, d), (0, d)])


def _circle(r=8.0, n=24):
    pts = [(r * math.cos(2 * math.pi * i / n), r * math.sin(2 * math.pi * i / n)) for i in range(n)]
    return Polygon(pts)


class RoofShapeTest(unittest.TestCase):
    def _mesh(self, poly, shape, **kw):
        defaults = dict(
            min_z=0.0,
            height=12.0,
            roof_height=4.0,
            roof_shape=shape,
            wall_mat="stone",
            roof_mat="roof",
        )
        defaults.update(kw)
        mesh = extrude_polygon(poly, **defaults)
        self.assertGreater(len(mesh.triangles), 0, shape)
        self.assertEqual(len(mesh.mats), len(mesh.triangles))
        z = mesh.vertices[:, 2]
        self.assertAlmostEqual(float(z.max()), defaults["height"], places=2)
        self.assertAlmostEqual(float(z.min()), defaults["min_z"], places=2)
        area = projected_up_area(mesh)
        self.assertAlmostEqual(area, poly.area, delta=max(0.5, 0.02 * poly.area), msg=shape)
        return mesh

    def test_flat_box_normals_and_counts(self):
        mesh = self._mesh(_rect(), "flat", height=10, roof_height=0)
        # Cap (4) plus four unshared wall quads (16). No ground cap.
        self.assertEqual(len(mesh.vertices), 20)
        self.assertEqual(len(mesh.triangles), 10)
        self._walls_face_out(mesh)

    def test_min_height_lifts_part_and_caps_the_floor(self):
        mesh = self._mesh(_rect(), "flat", min_z=5, height=12, roof_height=0)
        self.assertEqual(len(mesh.triangles), 12)  # top, bottom, 4 walls
        self.assertTrue(np.any(np.isclose(mesh.vertices[:, 2], 5.0)))
        self.assertAlmostEqual(float(mesh.vertices[:, 2].min()), 5.0, places=3)

    def test_gabled_ridge_is_higher_than_the_eaves(self):
        mesh = self._mesh(_rect(30, 12), "gabled", height=15, roof_height=5, roof_orientation="along")
        z = mesh.vertices[:, 2]
        self.assertGreater(np.sum(np.isclose(z, 15.0, atol=0.05)), 0)
        self.assertGreater(np.sum(np.isclose(z, 10.0, atol=0.05)), 0)
        # Ridge runs along the long axis (x), so the highest vertices sit near y = 6.
        ridge = mesh.vertices[z > 14.5]
        self.assertTrue(np.all(np.abs(ridge[:, 1] - 6.0) < 0.6))

    def test_hipped_reaches_the_tagged_roof_height(self):
        mesh = self._mesh(_rect(30, 12), "hipped", height=14, roof_height=3)
        self.assertGreater(float(mesh.vertices[:, 2].max()), 13.5)

    def test_pyramidal_apex_is_the_centroid(self):
        mesh = self._mesh(_rect(16, 16), "pyramidal", height=20, roof_height=8)
        apex = mesh.vertices[np.argmax(mesh.vertices[:, 2])]
        self.assertAlmostEqual(float(apex[0]), 8.0, places=2)
        self.assertAlmostEqual(float(apex[1]), 8.0, places=2)
        self.assertAlmostEqual(float(apex[2]), 20.0, places=2)

    def test_skillion_slopes_down_toward_the_tagged_direction(self):
        # direction 90 = down toward east, so the high edge is x = 0.
        mesh = self._mesh(_rect(20, 8), "skillion", height=9, roof_height=4, roof_direction=90)
        high = mesh.vertices[mesh.vertices[:, 2] > 8.5]
        low = mesh.vertices[(mesh.vertices[:, 2] > 4.5) & (mesh.vertices[:, 2] < 5.5)]
        self.assertGreater(len(high), 0)
        self.assertGreater(len(low), 0)
        self.assertLess(float(high[:, 0].mean()), 1.0)
        self.assertGreater(float(low[:, 0].mean()), 19.0)

    def test_dome_apex_and_base_ring(self):
        poly = _circle(10, 16)
        mesh = self._mesh(poly, "dome", height=18, roof_height=6)
        apex = mesh.vertices[np.argmax(mesh.vertices[:, 2])]
        self.assertAlmostEqual(float(apex[0]), 0.0, delta=0.05)
        self.assertAlmostEqual(float(apex[1]), 0.0, delta=0.05)
        mid = mesh.vertices[(mesh.vertices[:, 2] > 14) & (mesh.vertices[:, 2] < 17)]
        radii = np.linalg.norm(mid[:, :2], axis=1)
        self.assertGreater(float(radii.mean()), 1.0)
        self.assertLess(float(radii.mean()), 9.0)

    def test_round_barrel_matches_the_circular_section(self):
        mesh = self._mesh(_rect(24, 10), "round", height=13, roof_height=4, roof_orientation="along")
        # Centre of the span (y=5) is the crown at z=13. A quarter-width point is lower.
        half_w, roof_h = 5.0, 4.0
        radius = (half_w ** 2 + roof_h ** 2) / (2 * roof_h)
        expect = 9.0 + (math.sqrt(max(0.0, radius ** 2 - 2.5 ** 2)) - (radius - roof_h))
        band = mesh.vertices[np.abs(np.abs(mesh.vertices[:, 1] - 5.0) - 2.5) < 0.4]
        self.assertGreater(len(band), 0)
        self.assertAlmostEqual(float(np.median(band[:, 2])), expect, delta=0.35)

    def test_flat_roof_respects_a_courtyard_hole(self):
        outer = [(0, 0), (30, 0), (30, 20), (0, 20)]
        hole = [(10, 6), (18, 6), (18, 14), (10, 14)]
        poly = Polygon(outer, [hole])
        mesh = self._mesh(poly, "flat", height=11, roof_height=0)
        self.assertAlmostEqual(projected_up_area(mesh), poly.area, delta=1.0)
        # The courtyard centre must not lie inside an upward roof triangle.
        self.assertFalse(_point_under_roof(mesh, 14, 10))

    def test_multipolygon_relation_assembles_outer_and_inner(self):
        path = Path(__file__).resolve().parents[2] / "fixtures" / "osm" / "courtyard.osm"
        features = load_xml(path)
        self.assertEqual(len(features), 1)
        feat = features[0]
        self.assertEqual(feat.osm_type, "relation")
        self.assertEqual(len(feat.polygons), 1)
        poly = feat.polygons[0]
        self.assertEqual(len(list(poly.interiors)), 1)
        height, min_h, roof_h, _angle = part_heights(feat.tags)
        self.assertEqual(height, 28.0)
        self.assertEqual(min_h, 0.0)
        self.assertIsNone(roof_h)

    def _walls_face_out(self, mesh):
        v = mesh.vertices
        center = v[:, :2].mean(axis=0)
        outward = 0
        checked = 0
        for tri in mesh.triangles:
            pa, pb, pc = v[tri[0]], v[tri[1]], v[tri[2]]
            cr = np.cross(pb - pa, pc - pa)
            if abs(cr[2]) > 0.4 * np.linalg.norm(cr):
                continue
            mid = (pa + pb + pc) / 3.0
            if float(np.dot(cr[:2], mid[:2] - center)) > 0:
                outward += 1
            checked += 1
        self.assertGreater(checked, 0)
        self.assertEqual(outward, checked)


def _point_under_roof(mesh, x, y) -> bool:
    v = mesh.vertices
    p = np.array([x, y])
    for tri in mesh.triangles:
        pa, pb, pc = v[tri[0]], v[tri[1]], v[tri[2]]
        cr = np.cross(pb - pa, pc - pa)
        if cr[2] <= 0:
            continue
        if _in_tri(p, pa[:2], pb[:2], pc[:2]):
            return True
    return False


def _in_tri(p, a, b, c) -> bool:
    def side(u, v):
        return (v[0] - u[0]) * (p[1] - u[1]) - (v[1] - u[1]) * (p[0] - u[0])

    s1, s2, s3 = side(a, b), side(b, c), side(c, a)
    return (s1 >= -1e-6 and s2 >= -1e-6 and s3 >= -1e-6) or (s1 <= 1e-6 and s2 <= 1e-6 and s3 <= 1e-6)


if __name__ == "__main__":
    unittest.main()
