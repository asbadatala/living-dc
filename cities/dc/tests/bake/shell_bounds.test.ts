import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROOT } from '../../../../server/src/core/load.ts';

/** District border, then the 2 km belt the full shell has to cover. */
const DISTRICT = { south: 38.791645, west: -77.119759, north: 38.995864, east: -76.909393 };
const BUFFER_M = 2000;
const M_LAT = 111013;
const M_LON = 86761;

const city = JSON.parse(readFileSync(join(ROOT, 'cities/dc/city.json'), 'utf8')) as {
  bounds: { south: number; west: number; north: number; east: number };
  places: [string, { dist: number }][];
};

function inside(lat: number, lon: number): boolean {
  const b = city.bounds;
  return lat > b.south && lat < b.north && lon > b.west && lon < b.east;
}

describe('full-city bounds', () => {
  it('keeps a 2 km belt outside the District', () => {
    const b = city.bounds;
    expect((DISTRICT.south - b.south) * M_LAT).toBeGreaterThan(BUFFER_M - 50);
    expect((b.north - DISTRICT.north) * M_LAT).toBeGreaterThan(BUFFER_M - 50);
    expect((DISTRICT.west - b.west) * M_LON).toBeGreaterThan(BUFFER_M - 50);
    expect((b.east - DISTRICT.east) * M_LON).toBeGreaterThan(BUFFER_M - 50);
  });

  it('includes Rosslyn, the Pentagon, and Crystal City', () => {
    expect(inside(38.8959, -77.0715)).toBe(true);
    expect(inside(38.871, -77.0559)).toBe(true);
    expect(inside(38.8578, -77.051)).toBe(true);
  });

  it('pulls the whole-city camera back far enough to see the frame', () => {
    const whole = city.places.find((p) => p[0] === 'Whole city');
    const span = Math.max(
      (city.bounds.north - city.bounds.south) * M_LAT,
      (city.bounds.east - city.bounds.west) * M_LON,
    );
    expect(whole?.[1].dist).toBeGreaterThan(span);
  });
});
