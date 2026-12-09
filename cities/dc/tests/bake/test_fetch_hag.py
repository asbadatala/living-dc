"""fetch_hag.py follows STAC paging, keeps only the configured surveys, and pins the item list."""
import importlib
import os
import subprocess
import sys
import unittest
from pathlib import Path

for _mod, _pkg in (("requests", "requests"), ("numpy", "numpy")):
    try:
        importlib.import_module(_mod)
    except ImportError:
        subprocess.check_call([sys.executable, "-m", "pip", "install", "-q", _pkg])

TOOLS = Path(__file__).resolve().parents[4] / "tools" / "bake"
if str(TOOLS) not in sys.path:
    sys.path.insert(0, str(TOOLS))
os.environ.setdefault("CITY", "dc")

import fetch_hag  # noqa: E402


class Page:
    def __init__(self, d): self.d = d
    def raise_for_status(self): pass
    def json(self): return self.d


class Session:
    """Two STAC pages: the first links to the second with a POST body."""
    def __init__(self):
        self.calls = []
    def post(self, url, json=None, timeout=None):
        self.calls.append((url, json))
        if len(self.calls) == 1:
            return Page({"features": [{"id": "USGS_LPC_MD_VA_Sandy_NCR_2014_LAS_2015-hag-2m-1-1"}, {"id": "USGS_LPC_PA_Other_2019-hag-2m-1"}],
                         "links": [{"rel": "next", "href": "https://example/search", "body": {"token": "next:2"}}]})
        return Page({"features": [{"id": "USGS_LPC_VA_Fairfax_County_2018-hag-2m-6-4"}], "links": []})


class FetchTest(unittest.TestCase):
    def test_follows_next(self):
        s = Session()
        items = fetch_hag.search("3dep-lidar-hag", [0, 0, 1, 1], session=s)
        self.assertEqual(len(items), 3)
        self.assertEqual(s.calls[1], ("https://example/search", {"token": "next:2"}))

    def test_keeps_configured_surveys(self):
        items = fetch_hag.search("3dep-lidar-hag", [0, 0, 1, 1], session=Session())
        ids = [f["id"] for f in fetch_hag.chosen(items, ["USGS_LPC_MD_VA_Sandy_NCR_2014", "USGS_LPC_VA_Fairfax_County_2018"])]
        self.assertEqual(ids, ["USGS_LPC_MD_VA_Sandy_NCR_2014_LAS_2015-hag-2m-1-1", "USGS_LPC_VA_Fairfax_County_2018-hag-2m-6-4"])

    def test_pin_ignores_order(self):
        self.assertEqual(fetch_hag.digest(["b", "a"]), fetch_hag.digest(["a", "b"]))
        self.assertNotEqual(fetch_hag.digest(["a"]), fetch_hag.digest(["a", "b"]))

    def test_dc_config(self):
        projects, cols = fetch_hag.config()
        self.assertIn("USGS_LPC_MD_VA_Sandy_NCR_2014", projects)
        self.assertEqual(cols, ("3dep-lidar-hag", "3dep-lidar-dtm-native"))


if __name__ == "__main__":
    unittest.main()
