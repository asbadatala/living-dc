"""Count what a baked city holds near named places: building records within a radius, and the share of each
building style. Reads a baked tile folder (web/public/city, or an unpacked release tar). Needs numpy only.

  python3 tools/bake/audit.py web/public/city                         the city's places from cities/$CITY/audit.json
  python3 tools/bake/audit.py web/public/city --json > before.json    the same, for diffing against a rebake
  python3 tools/bake/audit.py after/city --against before.json        fail when a place dropped more than 5%

audit.json: {"radius": 500, "places": [["Georgetown", lat, lon], ...], "grow": {"Pentagon": 20, ...}}
A place in "grow" is one the rebake is meant to fill: it must reach that many records, and is not held to the 5% rule.
Others may move by "tolerance" of their count (0.05) or by "slack" buildings (10), whichever is larger.
"""
import gzip, json, math, os, struct, sys
import numpy as np

STYLES = ['wood', 'brick', 'brownstone', 'stone', 'concrete', 'glass', 'industrial', 'civic', 'structure', 'modern']


def read_tile(path):
    b = gzip.open(path).read(); magic = b[:4]; n = struct.unpack_from('<I', b, 4)[0]; h = json.loads(b[8:8 + n]); out = {}
    for k, (o, c, t, w) in h.pop('s').items():
        dt = np.dtype('<' + t); rows = c // w if w > 1 else c
        if magic == b'LBT1':
            a = np.frombuffer(b, dt, c, 8 + n + o)
        else:
            a = decode(b, 8 + n + o, dt, c, w)
        out[k] = a.reshape(-1, w) if w > 1 else a
    return h, out


def decode(b, off, dt, c, w):
    """Inverse of codec.enc."""
    if dt.kind == 'i' and dt.itemsize == 2:
        rows = c // w; cols = []
        for j in range(w):
            lo = np.frombuffer(b, 'u1', rows, off); hi = np.frombuffer(b, 'u1', rows, off + rows); off += 2 * rows
            z = lo.astype('u4') | (hi.astype('u4') << 8); d = (z >> 1).astype('i4') ^ -(z & 1).astype('i4')
            cols.append(np.cumsum(d).astype('i2'))
        return np.column_stack(cols).reshape(-1)
    if dt == np.uint8:
        rows = c // w; a = np.frombuffer(b, 'u1', c, off).reshape(w, rows).T
        return np.cumsum(a.astype('i8'), axis=0).astype('u1').reshape(-1)
    k = dt.itemsize; planes = [np.frombuffer(b, 'u1', c, off + i * c).astype('u8') << np.uint64(8 * i) for i in range(k)]
    z = sum(planes[1:], planes[0]); d = (z >> np.uint64(1)).astype('i8') ^ -(z & np.uint64(1)).astype('i8')
    return np.cumsum(d).astype(dt)


def local(meta, lat, lon):
    return (lon - meta['lon0']) * meta['mLon'], (lat - meta['lat0']) * meta['mLat']


def audit(city, places, radius):
    meta = json.load(open(os.path.join(city, 'meta.json'))); T = meta['tile']
    tiles = {tuple(t) for t in meta['tiles']['b']}; cache = {}
    def tile(tx, ty):
        if (tx, ty) not in cache:
            p = os.path.join(city, 'b', f'{tx}_{ty}.bin.gz')
            cache[(tx, ty)] = read_tile(p)[1] if (tx, ty) in tiles and os.path.exists(p) else None
        return cache[(tx, ty)]
    rows, mix = [], np.zeros(len(STYLES))
    for t in sorted(tiles):
        s = tile(*t)
        if s is not None and 'a' in s: mix += np.bincount(s['a'][:, 0], minlength=len(STYLES))[:len(STYLES)]
    for name, lat, lon in places:
        x, y = local(meta, lat, lon); n = 0; sty = np.zeros(len(STYLES))
        for tx in range(math.floor((x - radius) / T), math.floor((x + radius) / T) + 1):
            for ty in range(math.floor((y - radius) / T), math.floor((y + radius) / T) + 1):
                s = tile(tx, ty)
                if s is None or 'info' not in s: continue
                ox, on = tx * T + 500, ty * T + 500; i = s['info'].astype('f8')
                cx = ox + (i[:, 0] + i[:, 2]) / 8; cy = on + (i[:, 1] + i[:, 3]) / 8
                n += int((np.hypot(cx - x, cy - y) <= radius).sum())
                if 'a' in s and 'p' in s:
                    p = s['p'].astype('f8'); vx = ox + p[:, 0] / 16; vy = on - p[:, 2] / 16
                    near = np.hypot(vx - x, vy - y) <= radius
                    sty += np.bincount(s['a'][near, 0], minlength=len(STYLES))[:len(STYLES)]
        rows.append({'place': name, 'buildings': n, 'styles': {k: round(float(v / max(sty.sum(), 1)), 3) for k, v in zip(STYLES, sty) if v}})
    trees = 0
    for t in meta['tiles'].get('t', []):
        f = os.path.join(city, 't', f'{t[0]}_{t[1]}.bin.gz')
        if os.path.exists(f): trees += len(read_tile(f)[1].get('t', []))
    return {'city': meta.get('city'), 'version': meta.get('v'), 'radius': radius, 'places': rows, 'trees': trees,
            'styles': {k: round(float(v / max(mix.sum(), 1)), 3) for k, v in zip(STYLES, mix) if v}}


def main(argv):
    city = argv[1]; rest = argv[2:]; as_json = '--json' in rest
    against = rest[rest.index('--against') + 1] if '--against' in rest else None
    root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    meta = json.load(open(os.path.join(city, 'meta.json')))
    cfg = json.load(open(os.path.join(root, 'cities', meta.get('city') or os.environ.get('CITY', 'dc'), 'audit.json')))
    r = audit(city, cfg['places'], cfg.get('radius', 500))
    if as_json: print(json.dumps(r, indent=1)); return 0
    print(f"{r['city']} {r['version']}: {r['trees']:,} trees")
    print(f"{r['city']} {r['version']}: building vertex styles", ', '.join(f'{k} {v:.1%}' for k, v in sorted(r['styles'].items(), key=lambda kv: -kv[1])))
    print(f"buildings within {r['radius']} m:")
    for p in r['places']:
        top = ', '.join(f'{k} {v:.0%}' for k, v in sorted(p['styles'].items(), key=lambda kv: -kv[1])[:3])
        print(f"  {p['place']:<28} {p['buildings']:>6}   {top}")
    if not against: return 0
    old = {p['place']: p['buildings'] for p in json.load(open(against))['places']}; grow = cfg.get('grow', {}); bad = []
    # a place may move by TOL of its count, or by SLACK buildings, whichever is larger: 5% of a small area is a few sheds
    TOL, SLACK = float(cfg.get('tolerance', 0.05)), int(cfg.get('slack', 10))
    for p in r['places']:
        was = old.get(p['place'])
        if was is None: continue
        if p['place'] in grow:
            if p['buildings'] < max(int(grow[p['place']]), was): bad.append(f"{p['place']}: {was} -> {p['buildings']}, expected at least {grow[p['place']]}")
        elif was and abs(p['buildings'] - was) / was > TOL and abs(p['buildings'] - was) > SLACK: bad.append(f"{p['place']}: {was} -> {p['buildings']} ({(p['buildings'] - was) / was:+.1%})")
    for b in bad: print('FAIL', b)
    return 1 if bad else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv))
