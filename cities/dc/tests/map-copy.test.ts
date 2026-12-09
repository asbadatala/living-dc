import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { aircraftTypeName } from '../../../server/src/adapters/air/_types.ts';
import { simplify } from '../adapters/civic/_wards.ts';
import { stationsInBounds } from '../adapters/transit/capital-bikeshare.ts';
import { stationRows } from '../adapters/transit/metro-stations.ts';
import { airportScore, gaugeScore, layerScore, listedAirports, presentName, scoreName, scoreText } from '../../../web/src/ui/search.ts';
import { pageOrigin } from '../../../server/src/core/public-url.ts';
import { CITY } from '../../../shared/city.ts';
import { ROOT } from '../../../server/src/core/load.ts';

describe('aircraft type names', () => {
  it('names BCS3 as the Airbus A220-300', () => {
    expect(aircraftTypeName('BCS3')).toBe('Airbus A220-300');
    expect(aircraftTypeName('BCS1')).toBe('Airbus A220-100');
    expect(aircraftTypeName(undefined, 'BCS3')).toBe('Airbus A220-300');
    expect(aircraftTypeName('C172', 'C172')).toBe('Cessna 172');
  });
  it('keeps a real description', () => {
    expect(aircraftTypeName('B738', 'BOEING 737-800')).toMatch(/Boeing 737-800/);
  });
});

describe('search', () => {
  it('does not treat DCA as a substring of WDCA', () => {
    expect(scoreText('dca', 'WDCA')).toBe(0);
    expect(scoreName('dca', 'WJLA; WUSA; WDCA; WRC')).toBe(0);
    expect(scoreText('dca', 'DCA')).toBe(5);
  });
  it('collapses a broadcast list', () => {
    const p = presentName('WJLA; WUSA; WDCA; WRC');
    expect(p.n).toBe('WJLA, WUSA, WDCA and 1 more');
    expect(p.s).toBe('Broadcast stations');
    expect(presentName('Metro Center').s).toBeUndefined();
  });
  it('indexes Dulles as the airport', () => {
    const dulles = listedAirports(CITY).find((a) => a.icao === 'KIAD');
    expect(dulles?.name).toMatch(/Dulles/);
    expect(dulles?.iata).toBe('IAD');
    expect(airportScore('dulles', dulles!)).toBeGreaterThanOrEqual(5);
    expect(airportScore('iad', dulles!)).toBe(5);
    expect(airportScore('kiad', dulles!)).toBe(5);
    expect(dulles!.lat).toBeCloseTo(38.9445, 3);
    expect(dulles!.lon).toBeCloseTo(-77.455803, 3);
    expect(listedAirports(CITY).some((a) => a.iata === 'DCA')).toBe(true);
    const views = (CITY.places ?? []).map(([n]) => n);
    expect(views).not.toContain('Washington Dulles International Airport');
  });
  it('indexes landmarks, layers, and the tide gauge ahead of a park', () => {
    expect(scoreText('smithsonian castle', 'Smithsonian Castle')).toBe(5);
    expect(layerScore('311', '311', '311 requests')).toBeGreaterThanOrEqual(9);
    expect(layerScore('crime', 'safety', 'Published safety reports')).toBeGreaterThanOrEqual(9);
    expect(gaugeScore('tide', 'Washington tide gauge', 'gauge')).toBeGreaterThan(scoreText('tide', 'Tide Lock Park') * 2.2);
  });
});

describe('bikeshare and stations inside the map', () => {
  it('keeps every in-bounds station and drops the rest', () => {
    const rows: [string, string, number, number, number][] = [
      ['a', 'Mall', 38.89, -77.03, 19],
      ['b', 'Out', 39.2, -77.03, 10],
      ['c', 'Navy Yard', 38.876, -77.005, 15],
    ];
    expect(stationsInBounds(rows).map((r) => r[0])).toEqual(['a', 'c']);
  });
  it('keeps metro stations inside the map bounds only', () => {
    const rows = stationRows([
      { attributes: { NAME: 'Metro Center', LINE: 'red, blue, orange, silver', GIS_ID: '1' }, geometry: { x: -77.028, y: 38.898 } },
      { attributes: { NAME: 'Shady Grove', LINE: 'red', GIS_ID: '2' }, geometry: { x: -77.164, y: 39.119 } },
    ]);
    expect(rows.map((r) => r.name)).toEqual(['Metro Center']);
    expect(rows[0].lines).toEqual(['red', 'blue', 'orange', 'silver']);
  });
});

describe('ward rings', () => {
  it('drops points that sit on a straight edge', () => {
    const ring: [number, number][] = [[0, 0], [0, 1], [0, 2], [1, 2], [2, 2], [2, 1], [2, 0], [1, 0]];
    const s = simplify(ring, 0.01);
    expect(s.length).toBeGreaterThan(3);
    expect(s.length).toBeLessThan(ring.length);
  });
});

describe('share tags and the DC mark', () => {
  it('makes og:url an absolute address', () => {
    expect(pageOrigin('', '127.0.0.1:8787', undefined, 'https', false)).toBe('http://127.0.0.1:8787');
    expect(pageOrigin('https://living.example/', 'evil.test', 'evil.test', 'https', true)).toBe('https://living.example');
    expect(pageOrigin('', 'localhost:8787', 'evil.test', 'https', false)).toBe('http://localhost:8787');
    expect(pageOrigin('', 'living.example', undefined, 'https', true)).toMatch(/^https:\/\//);
  });
  it('ships a social image, a poster, and a DC icon instead of the generic skyline', () => {
    const icon = readFileSync(joinStatic('icon.svg'), 'utf8');
    expect(icon).toMatch(/Washington Monument|Living DC/);
    expect(icon).not.toContain('M6 22v-6h4v6');
    for (const rel of ['favicon.ico', 'icon.svg', 'media/social.jpg', 'media/poster.jpg']) {
      const p = joinStatic(rel);
      expect(existsSync(p), rel).toBe(true);
      expect(readFileSync(p).length, rel).toBeGreaterThan(rel.endsWith('.svg') ? 80 : 400);
    }
    const poster = readFileSync(joinStatic('media/poster.jpg'));
    expect(poster[0]).toBe(0xff);
    expect(poster[1]).toBe(0xd8);
    expect(poster.length).toBeGreaterThan(80_000);
  });
});

function joinStatic(rel: string) {
  return `${ROOT}/cities/dc/static/${rel}`;
}

describe('welcome copy', () => {
  it('does not claim every train and bus is moving', () => {
    expect(CITY.text?.welcome).toBeTruthy();
    expect(CITY.text?.welcome).not.toMatch(/every train/i);
    expect(CITY.text?.welcomeCoda).not.toMatch(/ride along/i);
    expect(CITY.text?.simulated).toBe('');
    expect(CITY.text?.trafficNote).toBe('ambient traffic simulated');
    expect(CITY.text?.legendSim).toBe('ambient traffic, lit windows, some street lamps');
    expect(CITY.text?.about).toMatch(/trains follow the colored lines/i);
    expect(CITY.text?.welcome).toMatch(/when WMATA reports them/);
    expect(CITY.text?.welcome).not.toMatch(/feed is off/i);
    expect(CITY.text?.about).not.toMatch(/Boston/);
    expect(CITY.credit).not.toBe(false);
    const page = readFileSync(new URL('../../../web/index.html', import.meta.url), 'utf8');
    const vite = readFileSync(new URL('../../../web/vite.config.ts', import.meta.url), 'utf8');
    expect(page).toContain('rel="manifest"');
    expect(vite).toContain('manifest.webmanifest');
    expect(vite).toContain('name: CITY.title');
    const rules = readFileSync(new URL('../rules.ts', import.meta.url), 'utf8');
    expect(rules).toContain('stations have no bikes available');
    expect(rules).toContain('mean lower low water');
    expect(rules).not.toContain('docks are empty');
  });
});
