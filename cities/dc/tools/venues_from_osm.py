"""Write cities/dc/venues.json: DC's curated venues, each placed on its OpenStreetMap feature.

  python3 cities/dc/tools/venues_from_osm.py [--cache DIR]

The seed list below is ours: a key, the name to show, the kind, an approximate published capacity, the names a listing may
use, and a rough point. For each, the OSM API map call for a small box around that point is searched for a feature whose
name matches, and the venue takes that feature's centre. A seed with no OSM match keeps its rough point and is reported,
so it can be checked by hand. Positions are © OpenStreetMap contributors (ODbL).
"""
import json, math, os, sys, time, urllib.request, xml.etree.ElementTree as ET

# key, name, kind, capacity, rough lat, lon, aliases ("|"), street address
SEED = [
    ("capital-one-arena", "Capital One Arena", "arena", 20356, 38.8981, -77.0209, "capital one arena|verizon center|mci center", "601 f st nw"),
    ("nationals-park", "Nationals Park", "stadium", 41339, 38.8730, -77.0074, "nationals park", "1500 south capitol st se"),
    ("audi-field", "Audi Field", "stadium", 20000, 38.8686, -77.0128, "audi field", "100 potomac ave sw"),
    ("rfk-campus", "RFK Stadium campus", "campus", 0, 38.8898, -76.9719, "rfk stadium|rfk campus|robert f kennedy memorial stadium", ""),
    ("entertainment-sports-arena", "CareFirst Arena", "arena", 4200, 38.8452, -76.9890, "carefirst arena|entertainment and sports arena", "1100 oak dr se"),
    ("kennedy-center", "John F. Kennedy Center for the Performing Arts", "concert hall", 7000, 38.8957, -77.0557, "kennedy center|john f kennedy center|the reach|concert hall kennedy center|eisenhower theater|opera house kennedy center", "2700 f st nw"),
    ("the-anthem", "The Anthem", "concert hall", 6000, 38.8803, -77.0259, "the anthem|anthem dc", "901 wharf st sw"),
    ("930-club", "9:30 Club", "club", 1200, 38.9178, -77.0236, "9 30 club|930 club|nine thirty club", "815 v st nw"),
    ("lincoln-theatre", "Lincoln Theatre", "theater", 1225, 38.9171, -77.0291, "lincoln theatre|lincoln theater", "1215 u st nw"),
    ("howard-theatre", "Howard Theatre", "theater", 1100, 38.9154, -77.0212, "howard theatre|howard theater", "620 t st nw"),
    ("echostage", "Echostage", "club", 3000, 38.9196, -76.9723, "echostage|echo stage", "2135 queens chapel rd ne"),
    ("warner-theatre", "Warner Theatre", "theater", 1847, 38.8963, -77.0290, "warner theatre|warner theater", "513 13th st nw"),
    ("national-theatre", "The National Theatre", "theater", 1676, 38.8962, -77.0302, "national theatre|national theater", "1321 pennsylvania ave nw"),
    ("fords-theatre", "Ford's Theatre", "theater", 661, 38.8967, -77.0258, "fords theatre|fords theater", "511 10th st nw"),
    ("arena-stage", "Arena Stage", "theater", 1400, 38.8773, -77.0204, "arena stage|mead center", "1101 6th st sw"),
    ("shakespeare-harman", "Harman Hall", "theater", 774, 38.8960, -77.0213, "harman hall|shakespeare theatre", "610 f st nw"),
    ("woolly-mammoth", "Woolly Mammoth Theatre", "theater", 265, 38.8957, -77.0221, "woolly mammoth", "641 d st nw"),
    ("dar-constitution-hall", "DAR Constitution Hall", "concert hall", 3702, 38.8935, -77.0410, "dar constitution hall|constitution hall", "1776 d st nw"),
    ("lisner", "Lisner Auditorium", "theater", 1490, 38.8996, -77.0475, "lisner auditorium|lisner", "730 21st st nw"),
    ("strathmore", "The Music Center at Strathmore", "concert hall", 1976, 39.0300, -77.1037, "strathmore|music center at strathmore", ""),
    ("eaglebank-arena", "EagleBank Arena", "arena", 10000, 38.8287, -77.3075, "eaglebank arena|patriot center", ""),
    ("union-market", "Union Market", "market", 0, 38.9081, -76.9973, "union market", "1309 5th st ne"),
    ("the-wharf", "The Wharf", "plaza", 0, 38.8790, -77.0234, "the wharf|district wharf|wharf dc", ""),
    ("navy-yard-yards-park", "Yards Park", "park", 0, 38.8743, -77.0007, "yards park|the yards", ""),
    ("convention-center", "Walter E. Washington Convention Center", "convention center", 0, 38.9047, -77.0228, "walter e washington convention center|washington convention center|convention center", "801 mount vernon pl nw"),
    ("national-mall", "National Mall", "park", 0, 38.8893, -77.0230, "national mall|the mall", ""),
    ("lincoln-memorial", "Lincoln Memorial", "monument", 0, 38.8893, -77.0502, "lincoln memorial", ""),
    ("ellipse", "The Ellipse", "park", 0, 38.8939, -77.0365, "the ellipse|president s park", ""),
    ("smithsonian-castle", "Smithsonian Castle", "museum", 0, 38.8888, -77.0260, "smithsonian castle|smithsonian institution building", ""),
    ("air-and-space", "National Air and Space Museum", "museum", 0, 38.8882, -77.0199, "air and space museum|national air and space museum", ""),
    ("natural-history", "National Museum of Natural History", "museum", 0, 38.8913, -77.0261, "natural history museum|museum of natural history", ""),
    ("american-history", "National Museum of American History", "museum", 0, 38.8913, -77.0300, "american history museum|museum of american history", ""),
    ("african-american-museum", "National Museum of African American History and Culture", "museum", 0, 38.8910, -77.0327, "nmaahc|african american history and culture", ""),
    ("national-gallery", "National Gallery of Art", "museum", 0, 38.8913, -77.0200, "national gallery of art|national gallery", ""),
    ("hirshhorn", "Hirshhorn Museum", "museum", 0, 38.8881, -77.0230, "hirshhorn", ""),
    ("portrait-gallery", "National Portrait Gallery", "museum", 0, 38.8977, -77.0230, "national portrait gallery|smithsonian american art museum|reynolds center", "800 f st nw"),
    ("library-of-congress", "Library of Congress", "library", 0, 38.8887, -77.0047, "library of congress|jefferson building", ""),
    ("national-archives", "National Archives Museum", "museum", 0, 38.8928, -77.0230, "national archives", ""),
    ("national-building-museum", "National Building Museum", "museum", 0, 38.8976, -77.0174, "national building museum", "401 f st nw"),
    ("national-zoo", "Smithsonian's National Zoo", "zoo", 0, 38.9296, -77.0498, "national zoo|smithsonian national zoo", ""),
    ("national-cathedral", "Washington National Cathedral", "church", 0, 38.9306, -77.0707, "national cathedral|washington national cathedral", ""),
    ("kenwood-tidal-basin", "Tidal Basin", "park", 0, 38.8841, -77.0390, "tidal basin", ""),
    ("georgetown-waterfront", "Georgetown Waterfront Park", "park", 0, 38.9022, -77.0610, "georgetown waterfront", ""),
    ("meridian-hill", "Meridian Hill Park", "park", 0, 38.9213, -77.0359, "meridian hill park|malcolm x park", ""),
    ("eastern-market", "Eastern Market", "market", 0, 38.8865, -76.9963, "eastern market", "225 7th st se"),
    ("dc-armory", "DC Armory", "arena", 10000, 38.8890, -76.9762, "dc armory|d c armory", "2001 east capitol st se"),
    ("gwu-smith-center", "Charles E. Smith Center", "arena", 5000, 38.8989, -77.0489, "smith center|charles e smith center", ""),
    ("georgetown-mcdonough", "McDonough Arena", "arena", 2200, 38.9077, -77.0761, "mcdonough arena", ""),
    ("howard-burr", "Burr Gymnasium", "arena", 2700, 38.9264, -77.0222, "john burr gymnasium|burr gymnasium|burr gym", ""),
    ("pearl-street-warehouse", "Pearl Street Warehouse", "club", 300, 38.8789, -77.0242, "pearl street warehouse", ""),
    ("blues-alley", "Blues Alley", "club", 125, 38.9045, -77.0619, "blues alley", ""),
    ("black-cat", "Black Cat", "club", 700, 38.9146, -77.0315, "black cat", "1811 14th st nw"),
    ("atlantis", "The Atlantis", "club", 450, 38.9177, -77.0238, "the atlantis", ""),
    # Where Congress meets and the courts rule: hearings (Congress.gov) and opinions (CourtListener) are pinned here.
    ("us-capitol", "U.S. Capitol", "government", 0, 38.8899, -77.0091, "united states capitol|us capitol|u s capitol|the capitol building|capitol building", ""),
    ("capitol-visitor-center", "Capitol Visitor Center", "government", 0, 38.8894, -77.0076, "capitol visitor center", ""),
    ("rayburn-hob", "Rayburn House Office Building", "government", 0, 38.8868, -77.0107, "rayburn house office building|rayburn hob", ""),
    ("longworth-hob", "Longworth House Office Building", "government", 0, 38.8868, -77.0088, "longworth house office building|longworth hob", ""),
    ("cannon-hob", "Cannon House Office Building", "government", 0, 38.8870, -77.0068, "cannon house office building|cannon hob", ""),
    ("ford-hob", "Ford House Office Building", "government", 0, 38.8846, -77.0145, "ford house office building", ""),
    ("russell-sob", "Russell Senate Office Building", "government", 0, 38.8928, -77.0072, "russell senate office building|russell sob", ""),
    ("dirksen-sob", "Dirksen Senate Office Building", "government", 0, 38.8929, -77.0050, "dirksen senate office building|dirksen sob", ""),
    ("hart-sob", "Hart Senate Office Building", "government", 0, 38.8929, -77.0034, "hart senate office building|hart sob", ""),
    ("supreme-court", "Supreme Court of the United States", "government", 0, 38.8906, -77.0044, "supreme court of the united states|supreme court building|supreme court", "1 1st st ne"),
    ("prettyman-courthouse", "E. Barrett Prettyman U.S. Courthouse", "government", 0, 38.8925, -77.0162, "e barrett prettyman united states courthouse|e barrett prettyman u s courthouse|e barrett prettyman courthouse|prettyman courthouse", "333 constitution ave nw"),
]

API = 'https://api.openstreetmap.org/api/0.6/map?bbox={w},{s},{e},{n}'
UA = 'living-dc venue placement (one-off, a few small map calls)'
norm = lambda s: ' '.join(''.join(c if c.isalnum() else ' ' for c in s.lower().replace("'", '').replace('’', '')).split())


def fetch(lat, lon, half, cache):
    p = os.path.join(cache, f'{lat:.4f}_{lon:.4f}_{half}.osm')
    if not os.path.exists(p):
        dlat, dlon = half / 111320, half / (111320 * math.cos(math.radians(lat)))
        u = API.format(w=lon - dlon, s=lat - dlat, e=lon + dlon, n=lat + dlat)
        req = urllib.request.Request(u, headers={'User-Agent': UA})
        with urllib.request.urlopen(req, timeout=90) as r, open(p + '.part', 'wb') as f: f.write(r.read())
        os.replace(p + '.part', p); time.sleep(1.2)
    return ET.parse(p).getroot()


def candidates(root):
    nodes = {n.get('id'): (float(n.get('lat')), float(n.get('lon'))) for n in root.findall('node')}
    out = []
    for e in root:
        if e.tag not in ('node', 'way'): continue
        t = {x.get('k'): x.get('v') for x in e.findall('tag')}
        if not t.get('name'): continue
        if e.tag == 'node': pts = [nodes[e.get('id')]]
        else: pts = [nodes[r.get('ref')] for r in e.findall('nd') if r.get('ref') in nodes]
        if not pts: continue
        out.append((norm(t['name']), sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts), f"{e.tag}/{e.get('id')}", e.tag == 'way'))
    return out


# Mapped only as an OSM multipolygon relation, which the map call does not resolve: the surveyed landmark point, or the mean
# of the relation's outer-way nodes (computed once from the map call's member ways), instead.
FIXED = {
    "smithsonian-castle": (38.888159, -77.026063, "landmarks.json"),
    "rayburn-hob": (38.886809, -77.010457, "relation/1029369"),
    "longworth-hob": (38.886774, -77.008497, "relation/1029365"),
    "cannon-hob": (38.886957, -77.006884, "relation/286503"),
    "russell-sob": (38.892827, -77.006555, "relation/1029367"),
    "dirksen-sob": (38.892764, -77.005417, "relation/1047027"),
    "prettyman-courthouse": (38.892743, -77.015896, "relation/380762"),
    "supreme-court": (38.890644, -77.004318, "relation/286501"),
}


def place(seed, cache):
    key, name, kind, cap, lat, lon, aliases, addr = seed
    if key in FIXED: return FIXED[key]
    want = {norm(name)} | {norm(a) for a in aliases.split('|') if a}
    for half in (250, 600):
        try: cs = candidates(fetch(lat, lon, half, cache))
        except Exception as e: print('  fetch failed', key, e, file=sys.stderr); return lat, lon, None
        hits = [c for c in cs if c[0] in want or any(w in c[0] for w in want if len(w) > 6)]
        if hits:
            # prefer the building or area outline over a point, then the nearest to the rough point
            c = min(hits, key=lambda c: (not c[4], math.hypot(c[1] - lat, (c[2] - lon) * math.cos(math.radians(lat)))))
            return round(c[1], 5), round(c[2], 5), c[3]
    return lat, lon, None


def main(argv):
    root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
    cache = argv[argv.index('--cache') + 1] if '--cache' in argv else os.path.join(root, '.geo', 'dc', 'venues')
    os.makedirs(cache, exist_ok=True)
    rows, missed, far = [], [], []
    for s in SEED:
        la, lo, osm = place(s, cache)
        d = math.hypot((la - s[4]) * 111320, (lo - s[5]) * 111320 * math.cos(math.radians(s[4])))
        if osm is None: missed.append(s[0])
        elif d > 400: far.append((s[0], round(d)))
        rows.append([s[0], s[1], s[2], s[3], la, lo, s[6], s[7], 'D'])
        print(f"{s[0]:<28} {osm or 'rough point':<20} moved {d:5.0f} m")
    out = {
        'note': 'Curated venues for Washington, DC. Each point is the centre of the named OpenStreetMap feature (© OpenStreetMap contributors, ODbL), found by cities/dc/tools/venues_from_osm.py. Capacities are approximate published seating figures. Venues outside the map bounds are kept for matching but never drawn.',
        'checked': time.strftime('%Y-%m-%d'),
        'columns': ['key', 'name', 'kind', 'capacity (0 = not applicable or unknown)', 'lat', 'lon', 'name aliases, | separated', 'street address', 'town code'],
        'towns': {'D': 'washington'}, 'defaultTown': 'washington', 'named': ['washington', 'arlington', 'alexandria'], 'abbr': [],
        'venues': rows,
    }
    with open(os.path.join(root, 'cities', 'dc', 'venues.json'), 'w') as f:
        f.write('{\n' + ',\n'.join((f'  "venues": [\n' + ',\n'.join('    ' + json.dumps(r) for r in rows) + '\n  ]') if k == 'venues' else f'  {json.dumps(k)}: {json.dumps(v)}' for k, v in out.items()) + '\n}\n')
    print(f'{len(rows)} venues; no OSM match for {missed or "none"}; moved over 400 m: {far or "none"}')


if __name__ == '__main__':
    main(sys.argv)
