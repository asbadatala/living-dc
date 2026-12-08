"""blend.py: the style mixes a city tunes in bake.json, which footprints fill in around a surveyed mesh layer, and
how a mesh modelled from zero is stood on the terrain."""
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
