"""blend.py: the style mixes a city tunes in bake.json, which footprints fill in around a surveyed mesh layer, and
how a mesh modelled from zero is stood on the terrain."""
import importlib
import subprocess
import sys
import unittest
from pathlib import Path

for _mod, _pkg in (("numpy", "numpy"), ("shapely", "shapely>=2.0"), ("scipy", "scipy")):
    try:
        importlib.import_module(_mod)
    except ImportError:
        pip = [sys.executable, "-m", "pip", "install", "-q", _pkg]
        if Path(sys.executable).name.startswith("python3"):
            pip.insert(4, "--break-system-packages")
        subprocess.check_call(pip)

import numpy as np
from shapely.geometry import box

TOOLS = Path(__file__).resolve().parents[4] / "tools" / "bake"
if str(TOOLS) not in sys.path:
    sys.path.insert(0, str(TOOLS))

from blend import DEFAULT, clear_of, make_style, mixes, seat  # noqa: E402

RND = np.linspace(0, 0.999, 400)


def share(style, args):
    out = {}
    for r in RND:
        s = style(*args, r)
        out[s] = out.get(s, 0) + 1
    return {k: v / len(RND) for k, v in out.items()}


class StyleTest(unittest.TestCase):
    def test_no_config_is_the_engine_mix(self):
        """A city without "style" (Boston) bakes exactly what the inline rules did."""
        style = make_style(None, {"Town"})

        def legacy(hood, h, area, cls, sub, rnd):
            if h > 22: return 'modern' if rnd < .5 else ('glass' if rnd < .8 else 'stone')
            if hood == "Town":
                if area > 1200 and h < 13: return 'industrial' if rnd < .4 else 'modern'
                if h > 11: return 'stone' if rnd < .45 else ('brick' if rnd < .75 else 'modern')
                return 'wood' if rnd < .55 else ('stone' if rnd < .82 else 'brick')
            if area > 900 and h < 11: return 'industrial' if rnd < .7 else 'concrete'
            if h < 12 and area < 450: return 'wood' if rnd < .88 else 'stone'
            return 'stone' if rnd < .5 else ('modern' if rnd < .8 else 'brick')

        for hood in ("Town", ""):
            for h in (5, 12, 30):
                for area in (100, 600, 1500):
                    for r in RND:
                        self.assertEqual(style(hood, h, area, '', '', r), legacy(hood, h, area, '', '', r), (hood, h, area, r))

    def test_city_weights(self):
        style = make_style({"townLow": [["brick", 6], ["wood", 2], ["stone", 2]]}, {"Town"})
        s = share(style, ("Town", 8, 200, '', ''))
        self.assertAlmostEqual(s["brick"], 0.6, delta=0.02)
        self.assertAlmostEqual(s["wood"], 0.2, delta=0.02)
        self.assertAlmostEqual(s["stone"], 0.2, delta=0.02)

    def test_use_wins_over_mix(self):
        style = make_style({"tall": [["glass", 1]]}, set())
        self.assertEqual(style('', 40, 900, 'warehouse', '', 0.1), 'industrial')
        self.assertEqual(style('', 40, 900, 'museum', '', 0.1), 'stone')
        self.assertEqual(style('', 40, 900, '', '', 0.1), 'glass')

    def test_bad_config(self):
        with self.assertRaises(SystemExit): mixes({"nope": [["brick", 1]]})
        with self.assertRaises(SystemExit): mixes({"tall": [["plaid", 1]]})
        with self.assertRaises(SystemExit): mixes({"tall": [["brick", 0]]})
        self.assertEqual(set(mixes({})), set(DEFAULT))


class FillTest(unittest.TestCase):
    def test_keeps_only_what_the_survey_lacks(self):
        hulls = [box(0, 0, 10, 10)]
        foot = np.array([box(2, 2, 8, 8), box(12, 0, 16, 4), box(200, 200, 220, 220)], dtype=object)
        self.assertEqual(clear_of(foot, hulls, 0).tolist(), [False, True, True])
        self.assertEqual(clear_of(foot, hulls, 5).tolist(), [False, False, True])

    def test_nothing_surveyed(self):
        foot = np.array([box(0, 0, 1, 1)], dtype=object)
        self.assertEqual(clear_of(foot, [], 30).tolist(), [True])


class SeatTest(unittest.TestCase):
    def test_lifts_a_mesh_from_zero(self):
        self.assertAlmostEqual(seat(0.0, 12.4), 12.4)

    def test_never_sinks_a_surveyed_mesh(self):
        self.assertEqual(seat(110.5, 110.2), 0.0)
        self.assertEqual(seat(14.0, 9.0), 0.0)


if __name__ == "__main__":
    unittest.main()


class LidarTest(unittest.TestCase):
    def test_peaks_are_tree_tops(self):
        from blend import canopy_peaks
        H = np.zeros((500, 500), 'f4'); yy, xx = np.mgrid[0:500, 0:500]
        for cy, cx, h in ((100, 100, 12), (300, 50, 20), (400, 420, 8)):
            H += h * np.exp(-((yy - cy) ** 2 + (xx - cx) ** 2) / (2 * 3.0 ** 2))
        p = canopy_peaks(H, np.zeros_like(H, bool))
        self.assertEqual(len(p), 3)
        self.assertEqual(sorted(round(float(x)) for x in p[:, 2]), [8, 12, 20])
        # north is up: row 100 is 800 m north of the tile's south edge
        self.assertAlmostEqual(float(p[p[:, 2].argmax(), 1]), 1000 - 300 * 2 - 1, delta=1.5)

    def test_kill_mask_and_cap(self):
        from blend import canopy_peaks
        H = np.zeros((500, 500), 'f4'); yy, xx = np.mgrid[0:500, 0:500]
        H += 12 * np.exp(-((yy - 250) ** 2 + (xx - 250) ** 2) / 18)
        kill = np.zeros_like(H, bool); kill[240:260, 240:260] = True
        self.assertEqual(len(canopy_peaks(H, kill)), 0)
        rng = np.random.default_rng(0); many = np.zeros_like(H)
        for cy, cx in rng.integers(5, 495, (900, 2)): many[cy, cx] = 10
        a, b = canopy_peaks(many, np.zeros_like(H, bool), cap=50), canopy_peaks(many, np.zeros_like(H, bool), cap=50)
        self.assertLessEqual(len(a), 50); self.assertTrue(np.array_equal(a, b))

    def test_mapped_trees_win(self):
        from blend import without_near
        peaks = np.array([[10, 10, 9], [50, 50, 9]], 'f4')
        self.assertEqual(without_near(peaks, np.array([[11, 11, 7]], 'f4')).tolist(), [[50, 50, 9]])
        self.assertEqual(len(without_near(peaks, np.zeros((0, 3), 'f4'))), 2)

    def test_roof_height(self):
        from blend import roof_height
        self.assertAlmostEqual(roof_height(np.full(40, 11.0), 120), 11.0)
        self.assertIsNone(roof_height(np.r_[np.zeros(30), np.full(10, 9.0)], 120))  # mostly ground: no building seen
        self.assertIsNone(roof_height([np.nan] * 10, 120))
        self.assertIsNone(roof_height(np.full(40, 400.0), 120))

    def test_window_off_raster(self):
        from blend import hag_window
        hag = np.full((600, 600), 65535, 'u2'); hag[:300, :300] = 75
        w = hag_window(hag, -10, -10, 520)
        self.assertTrue(np.isnan(w[0, 0])); self.assertAlmostEqual(float(w[10, 10]), 7.5); self.assertTrue(np.isnan(w[400, 400]))
