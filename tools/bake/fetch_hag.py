"""Download USGS 3DEP LiDAR rasters for the city from Microsoft Planetary Computer: height above ground (2 m) and bare
ground (DTM). Which surveys to use comes from bake.json "lidar": {"projects": [substrings of the STAC item id]}.

  fetch_hag.py OUT_DIR             download the city's tiles into OUT_DIR (skips files already there)
  fetch_hag.py OUT_DIR --list      print the item ids and the sha256 of that list, download nothing

The window is the bake frame (geo.py) plus a pad, so every tile the bake draws is covered where the survey reaches.
LIDAR_ITEMS_SHA256 pins the item list: a later run that finds different items is refused instead of quietly changing
the tiles. USGS 3DEP is public domain.
"""
import hashlib, json, os, sys, time, concurrent.futures as cf
import requests
import importlib.util
# the bake frame from geo.py beside this file, by path: cities/dc/bake/common has another module named geo
_spec = importlib.util.spec_from_file_location('bake_geo', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'geo.py'))
_geo = importlib.util.module_from_spec(_spec); _spec.loader.exec_module(_geo)
CITY_DIR, S, W, N, E = _geo.CITY_DIR, _geo.S, _geo.W, _geo.N, _geo.E

STAC = 'https://planetarycomputer.microsoft.com/api/stac/v1'
PAD = 0.01
COLLECTIONS = ('3dep-lidar-hag', '3dep-lidar-dtm-native')


def config():
    p = os.path.join(CITY_DIR, 'bake.json')
    cfg = (json.load(open(p, encoding='utf8')) if os.path.exists(p) else {}).get('lidar') or {}
    projects = cfg.get('projects') or []
    if not projects: raise SystemExit('bake.json "lidar.projects" is required: substrings of the USGS survey ids to use')
    return projects, tuple(cfg.get('collections') or COLLECTIONS)


def search(col, bbox, session=requests):
    """Every item in a collection that meets the bbox, following the STAC "next" links."""
    out, body, url = [], {'collections': [col], 'bbox': bbox, 'limit': 250}, f'{STAC}/search'
    for _ in range(200):
        r = session.post(url, json=body, timeout=60); r.raise_for_status(); d = r.json()
        out += d.get('features', [])
        nxt = next((l for l in d.get('links', []) if l.get('rel') == 'next'), None)
        if not nxt: return out
        url, body = nxt['href'], nxt.get('body', body)
    raise RuntimeError(f'{col}: STAC paging did not end')


def chosen(items, projects):
    return sorted((f for f in items if any(p in f['id'] for p in projects)), key=lambda f: f['id'])


def digest(ids):
    return hashlib.sha256('\n'.join(sorted(ids)).encode()).hexdigest()


def container(href):
    """The Azure storage account and container an asset lives in: https://ACCOUNT.blob.core.windows.net/CONTAINER/..."""
    host, path = href.split('/')[2], href.split('/')[3]
    return host.split('.')[0], path


def token(href, col=None, session=requests, tries=6, wait=10):
    """A read token for the storage container behind an asset. Planetary Computer answers this anonymously.

    It is asked for by account and container (sas/v1/token/ACCOUNT/CONTAINER), not by collection name: from GitHub's
    runners the collection route answers 502 "Backend returned 400" every time, while the container route and
    sas/v1/sign both work (pc-token-probe, Dec 9). The collection route stays as the last resort."""
    base = STAC.rsplit("/stac", 1)[0] + '/sas/v1'
    acct, cont = container(href)
    routes = [f'{base}/token/{acct}/{cont}'] + ([f'{base}/token/{col}'] if col else [])
    last = ''
    for k in range(tries):
        for url in routes:
            try:
                r = session.get(url, timeout=60)
                if r.status_code == 200:
                    d = r.json()
                    if d.get('token'): return d['token']
                last = f'{url.rsplit("/sas/v1", 1)[1]}: HTTP {r.status_code}: {r.text[:200]}'
            except (requests.RequestException, ValueError) as e: last = repr(e)[:200]
        print(f'{acct}/{cont}: no SAS token yet ({last}); retry {k + 1}/{tries}', flush=True)
        time.sleep(wait * (k + 1))
    raise SystemExit(f'Planetary Computer gave no SAS token for {acct}/{cont}: {last}')


def download(f, out, tok, session=requests):
    p = os.path.join(out, f['id'] + '.tif')
    if os.path.exists(p): return
    u = f['assets']['data']['href'] + '?' + tok
    for _ in range(4):
        try:
            with session.get(u, timeout=300, stream=True) as r:
                if r.status_code == 200:
                    with open(p + '.part', 'wb') as w:
                        for chunk in r.iter_content(1 << 20): w.write(chunk)
                    os.replace(p + '.part', p); return
                print(f['id'], r.status_code, flush=True)
        except requests.RequestException as e: print(f['id'], e, flush=True)
        time.sleep(3)
    raise RuntimeError(f'could not download {f["id"]}')


def main(argv):
    out, listing = argv[1], '--list' in argv
    projects, cols = config()
    bbox = [W - PAD, S - PAD, E + PAD, N + PAD]
    found = {c: chosen(search(c, bbox), projects) for c in cols}
    ids = [f['id'] for c in cols for f in found[c]]
    if not ids: raise SystemExit(f'no LiDAR items match {projects} in {bbox}')
    h = digest(ids)
    for c in cols: print(c, len(found[c]), sorted({f['id'].split('-')[0] for f in found[c]}), flush=True)
    print('LIDAR_ITEMS_SHA256=' + h, flush=True)
    if listing:
        print('\n'.join(ids)); return 0
    pin = os.environ.get('LIDAR_ITEMS_SHA256', '').strip()
    if pin and pin != h: raise SystemExit(f'LiDAR items {h} do not match pinned LIDAR_ITEMS_SHA256 {pin}; run with --list and re-pin on purpose')
    os.makedirs(out, exist_ok=True)
    for c in cols:
        if not found[c]: continue
        tok = token(found[c][0]['assets']['data']['href'], c)
        with cf.ThreadPoolExecutor(6) as ex: list(ex.map(lambda f: download(f, out, tok), found[c]))
    print('lidar tiles ready', len(ids), flush=True)
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv))
