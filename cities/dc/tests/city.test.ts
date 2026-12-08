import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { check, CITY } from '../../../shared/city.ts';
import { ROOT } from '../../../server/src/core/load.ts';
import { toX, toZ } from '../../../shared/geo.ts';

const manifestPath = join(ROOT, 'cities/dc/bake/landmarks.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
  v: number;
  landmarks: { id: string; name: string; lat: number; lon: number; source: string; cutRadiusM: number }[];
};

describe('city.json', () => {
  it('parses against the engine City type', () => {
    const raw = JSON.parse(readFileSync(join(ROOT, 'cities/dc/city.json'), 'utf8'));
    const c = check(raw, 'dc');
    expect(c.title).toBe('Living Washington DC');
  });

  it('puts the Washington Monument centre inside bounds', () => {
    const { center, bounds } = CITY;
    expect(center.lat).toBeGreaterThan(bounds.south);
    expect(center.lat).toBeLessThan(bounds.north);
    expect(center.lon).toBeGreaterThan(bounds.west);
    expect(center.lon).toBeLessThan(bounds.east);
  });

  it('uses Washington Monument as the metric origin', () => {
    expect(CITY.center.lat).toBeCloseTo(38.8895, 4);
    expect(CITY.center.lon).toBeCloseTo(-77.0352, 4);
    expect(toX(CITY.center.lon)).toBe(0);
    expect(toZ(CITY.center.lat)).toBeCloseTo(0, 9);
  });
});

describe('landmarks.json manifest', () => {
  it('is version 1 with nine unique landmarks', () => {
    expect(manifest.v).toBe(1);
    const ids = manifest.landmarks.map((l) => l.id);
    expect(ids.length).toBe(9);
    expect(new Set(ids).size).toBe(9);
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

  it('includes the nine planned landmark ids', () => {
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
    ]) {
      expect(ids.has(id)).toBe(true);
    }
  });
});

describe('landmark schema (python)', () => {
  it('validates mesh fixtures via unittest', () => {
    const venvPy = join(ROOT, '.geo/dc/venv/bin/python');
    const py = existsSync(venvPy) ? venvPy : 'python3';
    if (py === 'python3') {
      execFileSync('python3', ['-m', 'pip', 'install', '-q', '--break-system-packages', 'numpy', 'shapely'], {
        cwd: ROOT,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
    }
    execFileSync(py, ['-m', 'unittest', 'discover', '-s', 'cities/dc/tests/bake', '-p', 'test_*.py'], {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
    });
  });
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

describe('registry stubs', () => {
  it('lists WMATA as unavailable without adapters', () => {
    const reg = JSON.parse(readFileSync(join(ROOT, 'cities/dc/registry/transit.json'), 'utf8')) as { id: string; status: string }[];
    const wmata = reg.filter((r) => r.id.startsWith('wmata-'));
    expect(wmata.length).toBeGreaterThanOrEqual(2);
    for (const r of wmata) expect(r.status).toBe('unavailable');
  });
});