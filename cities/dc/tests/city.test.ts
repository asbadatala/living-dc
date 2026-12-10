import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { check, CITY } from '../../../shared/city.ts';
import { ROOT } from '../../../server/src/core/load.ts';
import { toLat, toLon, toX, toZ } from '../../../shared/geo.ts';

const manifestPath = join(ROOT, 'cities/dc/bake/landmarks.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
  v: number;
  landmarks: { id: string; name: string; lat: number; lon: number; source: string; cutRadiusM: number }[];
};

describe('city.json', () => {
  it('parses against the engine City type', () => {
    const raw = JSON.parse(readFileSync(join(ROOT, 'cities/dc/city.json'), 'utf8'));
    const c = check(raw, 'dc');
    expect(c.title).toBe('Living DC');
    expect(c.description).toMatch(/Washington, DC/);
    expect(`${c.title} ${c.description}`).not.toMatch(/Boston/);
  });

  it('puts the Washington Monument centre inside bounds', () => {
    const { center, bounds } = CITY;
    expect(center.lat).toBeGreaterThan(bounds.south);
    expect(center.lat).toBeLessThan(bounds.north);
    expect(center.lon).toBeGreaterThan(bounds.west);
    expect(center.lon).toBeLessThan(bounds.east);
  });

  it('offers DC views and neighborhoods, and no Boston ones', () => {
    const names = (CITY.places ?? []).map(([n]) => n);
    expect(names).toEqual([
      'National Mall',
      'Capitol Hill',
      'White House and Lafayette',
      'Tidal Basin and Jefferson',
      'Lincoln and the Reflecting Pool',
      'Georgetown',
      'The Wharf and Navy Yard',
      'Dupont',
      'U Street',
      'Union Station',
      'Reagan National',
      'The Anacostia',
      'Arlington and the Pentagon',
      'Whole city',
    ]);
    const boston = ['Downtown', 'Greater Boston', 'Back Bay', 'Fenway', 'Charles River', 'Beacon Hill', 'North End', 'Seaport', 'Logan Airport', 'Harbor Islands', 'Boston Light', 'Zakim Bridge', 'Harvard Square', 'MIT & Kendall', 'Tobin Bridge', 'Quincy Bay'];
    expect(names.filter((n) => boston.includes(n))).toEqual([]);
    const hoods = CITY.neighborhoods ?? [];
    expect(hoods.map(([n]) => n)).toEqual([...hoods.map(([n]) => n)].sort((a, b) => a.localeCompare(b)));
    expect(hoods.length).toBeGreaterThan(12);
    expect(hoods.map(([n]) => n)).not.toContain('Washington');
    const { south, west, north, east } = CITY.bounds;
    for (const [n, x, y] of hoods) {
      const lat = toLat(-y), lon = toLon(x);
      expect(lat, n).toBeGreaterThan(south);
      expect(lat, n).toBeLessThan(north);
      expect(lon, n).toBeGreaterThan(west);
      expect(lon, n).toBeLessThan(east);
    }
    for (const [n, p] of CITY.places ?? []) {
      if (p.x == null || p.z == null) continue;
      const lat = toLat(p.z), lon = toLon(p.x);
      expect(lat, n).toBeGreaterThan(south);
      expect(lat, n).toBeLessThan(north);
      expect(lon, n).toBeGreaterThan(west);
      expect(lon, n).toBeLessThan(east);
    }
  });

  it('uses Washington Monument as the metric origin', () => {
    expect(CITY.center.lat).toBeCloseTo(38.8895, 4);
    expect(CITY.center.lon).toBeCloseTo(-77.0352, 4);
    expect(toX(CITY.center.lon)).toBe(0);
    expect(toZ(CITY.center.lat)).toBeCloseTo(0, 9);
  });
});

describe('landmarks.json manifest', () => {
  it('is version 1 with ten unique landmarks', () => {
    expect(manifest.v).toBe(1);
    const ids = manifest.landmarks.map((l) => l.id);
    expect(ids.length).toBe(10);
    expect(new Set(ids).size).toBe(10);
  });

  it('keeps every landmark inside city bounds with valid sources and cuts', () => {
    const { south, west, north, east } = CITY.bounds;
    const allowed = new Set(['osm', 'cc3d', 'i3s2024']);
    for (const lm of manifest.landmarks) {
      expect(lm.lat).toBeGreaterThan(south);
      expect(lm.lat).toBeLessThan(north);
      expect(lm.lon).toBeGreaterThan(west);
      expect(lm.lon).toBeLessThan(east);
      expect(allowed.has(lm.source)).toBe(true);
      expect(lm.cutRadiusM).toBeGreaterThan(0);
    }
  });

  it('includes the planned landmark ids', () => {
    const ids = new Set(manifest.landmarks.map((l) => l.id));
    for (const id of [
      'us-capitol',
      'washington-monument',
      'lincoln-memorial',
      'jefferson-memorial',
      'white-house',
      'smithsonian-castle',
      'national-cathedral',
      'loc-jefferson',
      'union-station',
      'pentagon',
    ]) {
      expect(ids.has(id)).toBe(true);
    }
  });
});

describe('landmark schema (python)', () => {
  it(
    'validates mesh fixtures via unittest',
    () => {
      const venvPy = join(ROOT, '.geo/dc/venv/bin/python');
      const py = existsSync(venvPy) ? venvPy : 'python3';
      const ensureDeps = () => {
        const importsOk = () =>
          execFileSync(py, ['-c', 'import numpy, shapely, scipy'], { stdio: ['pipe', 'pipe', 'pipe'] });
        try {
          importsOk();
          return;
        } catch {
          /* install or repair */
        }
        const pipInstall = (...extra: string[]) => {
          const pipArgs = ['-m', 'pip', 'install', '-q', ...extra, 'numpy', 'shapely', 'scipy'];
          if (py === 'python3') pipArgs.splice(3, 0, '--break-system-packages');
          execFileSync(py, pipArgs, {
            cwd: ROOT,
            stdio: ['pipe', 'pipe', 'pipe'],
            timeout: 120_000,
            env: { ...process.env, PIP_DISABLE_PIP_VERSION_CHECK: '1' },
          });
        };
        try {
          pipInstall();
          importsOk();
        } catch {
          pipInstall('--force-reinstall', '--no-cache-dir');
          importsOk();
        }
      };
      ensureDeps();
      execFileSync(py, ['-m', 'unittest', 'discover', '-s', 'cities/dc/tests/bake', '-p', 'test_*.py'], {
        cwd: ROOT,
        encoding: 'utf8',
        stdio: ['pipe', 'pipe', 'pipe'],
        timeout: 60_000,
      });
    },
    180_000,
  );
});

describe('bake runner', () => {
  it('fails on the first unimplemented step with a clear message', () => {
    const bakeEnv = { ...process.env, PYTHONPATH: '', ROOT, G: join(ROOT, '.geo/dc'), OUT: join(ROOT, 'out/dc') };
    expect(() =>
      execFileSync('sh', ['cities/dc/bake.sh'], {
        cwd: ROOT,
        env: bakeEnv,
        encoding: 'utf8',
        stdio: ['pipe', 'pipe', 'pipe'],
      }),
    ).toThrow();
    try {
      execFileSync('sh', ['cities/dc/bake.sh'], {
        cwd: ROOT,
        env: bakeEnv,
        encoding: 'utf8',
        stdio: ['pipe', 'pipe', 'pipe'],
      });
    } catch (e: any) {
      const stderr = e.stderr?.toString() || '';
      expect(stderr).toMatch(/10-fetch/);
      expect(stderr + (e.stdout?.toString() || '')).toMatch(/10-fetch: not implemented/i);
    }
  });
});

describe('loading boot skyline', () => {
  const bootPath = join(ROOT, 'cities/dc/boot.svg');
  const plainHorizon =
    '<svg viewBox="0 0 560 150" aria-hidden="true"><path class="ghost" pathLength="1" d="M0 128H560"/><path class="ink" pathLength="1" d="M0 128H560"/><path class="sea" d="M40 138q14-5 28 0t28 0M150 141q14-5 28 0t28 0 28 0M300 138q14-5 28 0t28 0M420 141q14-5 28 0t28 0 28 0"/></svg>';

  it('ships DC landmark outlines instead of the plain horizon or Boston art', () => {
    expect(existsSync(bootPath)).toBe(true);
    const dc = readFileSync(bootPath, 'utf8').trim();
    const boston = readFileSync(join(ROOT, 'cities/boston/boot.svg'), 'utf8').trim();
    expect(dc).not.toBe(plainHorizon);
    expect(dc).not.toBe(boston);
    const ink = dc.match(/class="ink"[^>]*d="([^"]+)"/)?.[1] ?? '';
    const ghost = dc.match(/class="ghost"[^>]*d="([^"]+)"/)?.[1] ?? '';
    // the loader draws the ink over the ghost as tiles arrive, so they must be the same line
    expect(ink).toBe(ghost);
    expect(ink).not.toContain('L260 14');
    expect(ink.split('M').length).toBeGreaterThan(60);
    // one line across the whole frame, on the 128 baseline, inside the 560 by 150 box
    expect(ink.startsWith('M0 128')).toBe(true);
    expect(ink).toMatch(/560 128$/);
    // absolute points (M, L, C, Q pairs); the h/v window strokes are relative and may be negative
    const abs = [...ink.replace(/[hv]-?[\d.]+/g, '').matchAll(/-?\d+(?:\.\d+)?/g)].map((m) => +m[0]);
    expect(Math.min(...abs)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...abs)).toBeLessThanOrEqual(560);
  });

  it('draws the Washington Monument at its real proportions', () => {
    // 555 ft tall on a 55 ft base, 34.5 ft wide where the pyramidion starts (500 ft): about 10 to 1, not a needle
    const ink = readFileSync(bootPath, 'utf8').match(/class="ink"[^>]*d="([^"]+)"/)?.[1] ?? '';
    const pts = (s: string) => s.trim().split(' L').map((p) => p.split(' ').map(Number) as [number, number]);
    const obelisk = ink.split('M').map(pts).find((p) => p.length === 5 && p[0][1] === p[4][1] && p[2][0] === (p[0][0] + p[4][0]) / 2);
    expect(obelisk).toBeDefined();
    const [b0, s0, apex, , b1] = obelisk!, base = b1[0] - b0[0], height = b0[1] - apex[1];
    expect(height / base).toBeGreaterThan(9);
    expect(height / base).toBeLessThan(11.5);
    expect((s0[0] - b0[0]) * 2 / base).toBeCloseTo(1 - 34.5 / 55, 1);
    expect((b0[1] - s0[1]) / height).toBeCloseTo(500 / 555, 1);
  });
});

describe('registry stubs', () => {
  it('lists Metrorail as integrated and leaves the bus stub off', () => {
    const reg = JSON.parse(readFileSync(join(ROOT, 'cities/dc/registry/transit.json'), 'utf8')) as { id: string; status: string; adapter?: string }[];
    const wmata = reg.filter((r) => r.id.startsWith('wmata-'));
    expect(wmata.map((r) => r.id).sort()).toEqual(['wmata-bus', 'wmata-rail']);
    expect(reg.find((r) => r.id === 'wmata-rail')).toMatchObject({ status: 'integrated', adapter: 'metrorail' });
    expect(reg.find((r) => r.id === 'wmata-bus')?.status).toBe('unavailable');
  });
});