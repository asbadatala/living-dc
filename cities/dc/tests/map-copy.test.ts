import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { aircraftTypeName } from '../../../server/src/adapters/air/_types.ts';
import { simplify } from '../adapters/civic/_wards.ts';
import { stationsInBounds } from '../adapters/transit/capital-bikeshare.ts';
import { stationRows } from '../adapters/transit/metro-stations.ts';
import { gaugeScore, layerScore, presentName, scoreName, scoreText } from '../../../web/src/ui/search.ts';
import { CITY } from '../../../shared/city.ts';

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

describe('welcome copy', () => {
  it('does not claim every train and bus is moving', () => {
    expect(CITY.text?.welcome).toBeTruthy();
    expect(CITY.text?.welcome).not.toMatch(/every train/i);
    expect(CITY.text?.welcomeCoda).not.toMatch(/ride along/i);
    expect(CITY.text?.simulated).toBe('');
    expect(CITY.text?.trafficNote).toBe('ambient traffic simulated');
    expect(CITY.text?.legendSim).toBe('ambient traffic, lit windows, some street lamps');
    expect(CITY.text?.about).toMatch(/feed is off/i);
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
