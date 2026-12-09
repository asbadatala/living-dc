"""Parts of the tile bake that need no city to test: how a building is styled, and which footprints are
extruded around a surveyed mesh layer.

A city tunes both in bake.json:
  "style":  {"<mix>": [["brick", 6], ["wood", 1], ...]}   weights per mix, replacing the engine's
  "surveyGap": 40                                          metres a footprint must stand clear of a surveyed mesh
  "surveyFill": false                                      use the surveyed meshes alone, as before
"""
import numpy as np
from shapely import STRtree

STYLES = ['wood', 'brick', 'brownstone', 'stone', 'concrete', 'glass', 'industrial', 'civic', 'structure', 'modern']

# The engine's mixes, as cumulative thresholds on a building's random number. Kept exactly as they were written
# inline, so a city that sets no "style" bakes the same tiles.
#   tall     taller than 22 m
#   townBig  in a dense area, larger than 1,200 m² and lower than 13 m
#   townMid  in a dense area, taller than 11 m
#   townLow  in a dense area, the rest
#   big      elsewhere, larger than 900 m² and lower than 11 m
#   house    elsewhere, smaller than 450 m² and lower than 12 m
#   other    elsewhere, the rest
DEFAULT = {
    'tall': [('modern', .5), ('glass', .8), ('stone', 1.)],
    'townBig': [('industrial', .4), ('modern', 1.)],
    'townMid': [('stone', .45), ('brick', .75), ('modern', 1.)],
    'townLow': [('wood', .55), ('stone', .82), ('brick', 1.)],
    'big': [('industrial', .7), ('concrete', 1.)],
    'house': [('wood', .88), ('stone', 1.)],
    'other': [('stone', .5), ('modern', .8), ('brick', 1.)],
}

INDUSTRIAL = ('industrial', 'warehouse', 'factory', 'hangar', 'farm_auxiliary', 'barn', 'cowshed', 'shed')
CIVIC = ('church', 'cathedral', 'chapel', 'abbey', 'castle', 'civic', 'government', 'library', 'museum', 'courthouse', 'university', 'college', 'school', 'hospital', 'public', 'train_station')
MASONRY = ('church', 'cathedral', 'chapel', 'abbey', 'castle', 'courthouse', 'museum')


def mixes(cfg):
    """The engine's mixes with a city's bake.json "style" laid over them. Weights need not sum to one."""
    out = dict(DEFAULT)
    for k, w in (cfg or {}).items():
        if k not in DEFAULT: raise SystemExit(f'bake.json "style": unknown mix {k!r}; one of {", ".join(DEFAULT)}')
        if not isinstance(w, list) or not w: raise SystemExit(f'bake.json "style.{k}" is a list of [style, weight]')
        tot = 0.0
        for s, x in w:
            if s not in STYLES: raise SystemExit(f'bake.json "style.{k}": unknown style {s!r}; one of {", ".join(STYLES)}')
            if not float(x) > 0: raise SystemExit(f'bake.json "style.{k}": weight for {s} must be above zero')
            tot += float(x)
        acc, cum = 0.0, []
        for s, x in w: acc += float(x) / tot; cum.append((s, acc))
        out[k] = cum
    return out


def make_style(cfg, towns):
    """style(hood, height, area, class, subtype, rnd) -> style name. `towns` are the dense area names."""
    M = mixes(cfg)
    def pick(k, r):
        for s, u in M[k]:
            if r < u: return s
        return M[k][-1][0]
    def style(hood, h, area, cls, sub, rnd):
        if cls in INDUSTRIAL or sub == 'industrial' or sub == 'agricultural': return 'industrial'
        if cls in CIVIC or sub in ('civic', 'religious', 'education', 'medical'):
            return 'stone' if cls in MASONRY else ('modern' if h > 16 and rnd < .4 else 'civic')
        if h > 22: return pick('tall', rnd)
        if hood in towns:
            if area > 1200 and h < 13: return pick('townBig', rnd)
            if h > 11: return pick('townMid', rnd)
            return pick('townLow', rnd)
        if area > 900 and h < 11: return pick('big', rnd)
        if h < 12 and area < 450: return pick('house', rnd)
        return pick('other', rnd)
    return style


def clear_of(foot, hulls, gap):
    """Which footprints stand at least `gap` metres clear of every surveyed hull (bool array, one per footprint).
    A footprint the survey covers, or one beside a surveyed building (a porch, a shed, a second outline of the same
    house), is left out; one where the survey has nothing, across a river or a state line, is kept."""
    keep = np.ones(len(foot), bool)
    if not len(foot) or not len(hulls): return keep
    tree = STRtree(np.asarray(hulls, dtype=object))
    if gap > 0: hit, _ = tree.query(np.asarray(foot, dtype=object), predicate='dwithin', distance=float(gap))
    else: hit, _ = tree.query(np.asarray(foot, dtype=object), predicate='intersects')
    keep[np.unique(hit)] = False
    return keep


def seat(z0, ground):
    """How far to lift a mesh modelled from zero so it stands on the terrain. Never sinks one: a mesh that already
    carries its elevation (a survey, CyberCity3D) sits at or above the ground and is left where it is."""
    return float(ground - z0) if ground > z0 + 0.5 else 0.0
