import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HttpError } from '../../../server/src/core/adapter.ts';
import { ROOT } from '../../../server/src/core/load.ts';
import { WMATA_PER_DAY, WMATA_PER_SEC, WmataBudget, chargeWmata, wmataCallLog } from '../../../server/src/adapters/transit/_wmata-budget.ts';
import { toLat, toLon, toX, toZ } from '../../../shared/geo.ts';
import metro from '../static/metrorail.json';
import rail from '../adapters/transit/metrorail.ts';
import { lineOf, namedStation, parseCircuits, parseRoutes, parseStations, placeCircuits, trainsFromFeeds, type LineGeom } from '../adapters/transit/_rail.ts';
import { placeName, railCard } from '../../../web/src/ui/rail-card.ts';

function nearest(lines: number[][][], lat: number, lon: number) {
  const x = toX(lon), z = toZ(lat);
  let best = Infinity;
  for (const line of lines) for (let i = 0; i < line.length - 1; i++) {
    const a = line[i], b = line[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2));
    best = Math.min(best, Math.hypot(x - (a[0] + dx * t), z - (a[1] + dz * t)));
  }
  return best;
}

const red = metro.routes.find((r) => r.id === 'R')!;
const pts = red.lines[0];
const at = (i: number) => ({ lat: toLat(pts[i][1]), lon: toLon(pts[i][0]) });
const A = at(8), B = at(16), C = at(24);

const stations = {
  Stations: [
    { Code: 'A02', Name: 'FARRAGUT NORTH', Lat: A.lat, Lon: A.lon, LineCode1: 'RD' },
    { Code: 'A01', Name: 'METRO CENTER', Lat: B.lat, Lon: B.lon, LineCode1: 'RD' },
    { Code: 'B01', Name: 'Gallery Pl-Chinatown', Lat: C.lat, Lon: C.lon, LineCode1: 'RD' },
  ],
};
const routes = {
  StandardRoutes: [{
    LineCode: 'RD', TrackNum: 1,
    TrackCircuits: [
      { SeqNum: 1, CircuitId: 10, StationCode: 'A02' },
      { SeqNum: 2, CircuitId: 11, StationCode: null },
      { SeqNum: 3, CircuitId: 12, StationCode: null },
      { SeqNum: 4, CircuitId: 13, StationCode: 'A01' },
      { SeqNum: 5, CircuitId: 14, StationCode: null },
      { SeqNum: 6, CircuitId: 15, StationCode: 'B01' },
    ],
  }],
};
const circuits = {
  TrackCircuits: [
    { Track: 1, CircuitId: 12, Neighbors: [{ NeighborType: 'Left', CircuitIds: [11] }, { NeighborType: 'Right', CircuitIds: [13, 90] }] },
    { Track: 0, CircuitId: 90, Neighbors: [{ NeighborType: 'Left', CircuitIds: [12] }] },
  ],
};
const lines: LineGeom[] = [{ id: 'R', pts: pts.map((p) => [p[0], p[1]] as [number, number]) }];

function feed(positions: unknown) {
  return trainsFromFeeds({ positions, routes, circuits, stations }, lines, 1_700_000_000_000);
}

describe('Metrorail train positions', () => {
  it('polls on the shared cadence and stays off replay history', () => {
    expect(rail.id).toBe('wmata-rail');
    expect(rail.intervalMs).toBeGreaterThanOrEqual(10_000);
    expect(rail.intervalMs).toBeLessThanOrEqual(15_000);
    expect(rail.optional).toEqual(['WMATA_API_KEY']);
  });

  it('puts a train on the red line, with a title-case destination and the next station', () => {
    const rows = feed({
      TrainPositions: [
        { TrainId: '100', TrainNumber: '100', CarCount: 6, DirectionNum: 1, CircuitId: 12, DestinationStationCode: 'B01', LineCode: 'RD', SecondsAtLocation: 12, ServiceType: 'Normal' },
        { TrainId: '200', TrainNumber: '200', CarCount: 8, DirectionNum: 2, CircuitId: 14, DestinationStationCode: 'A02', LineCode: null, SecondsAtLocation: 0, ServiceType: 'NoPassengers' },
        { TrainId: '300', TrainNumber: '300', CarCount: 6, DirectionNum: 1, CircuitId: 11, DestinationStationCode: 'A01', LineCode: 'NO', ServiceType: 'Special' },
        { TrainId: '301', TrainNumber: '301', CarCount: 6, DirectionNum: 1, CircuitId: 11, DestinationStationCode: 'A01', LineCode: 'No', ServiceType: 'Normal' },
        { TrainId: '400', TrainNumber: '400', CarCount: 0, DirectionNum: 2, CircuitId: 11, DestinationStationCode: 'A02', LineCode: 'RD', ServiceType: 'Normal' },
      ],
    });
    expect(rows.map((e) => e.id).sort()).toEqual(['wmata-rail:100', 'wmata-rail:400']);
    const train = rows.find((e) => e.id === 'wmata-rail:100')!;
    expect(train.kind).toBe('subway');
    expect(train.source).toBe('wmata-rail');
    expect(train.props.route).toBe('R');
    expect(train.props.line).toBe('Red Line');
    expect(train.props.color).toBe('#C80F2D');
    expect(train.props.cars).toBe(6);
    expect(train.props.to).toBe('Gallery Pl-Chinatown');
    expect(train.props.stop).toBe('Metro Center');
    expect(JSON.stringify(train.props)).not.toMatch(/\b(A01|A02|B01)\b/);
    expect(train.props.to).not.toBe(train.props.to!.toString().toUpperCase());
    expect(nearest(red.lines, train.lat, train.lon)).toBeLessThan(8);
    const toward = rows.find((e) => e.id === 'wmata-rail:400')!;
    expect(toward.props.to).toBe('Farragut North');
    expect(toward.props.cars).toBeUndefined();
    expect(nearest(red.lines, toward.lat, toward.lon)).toBeLessThan(8);
  });

  it('keeps a Blue train on circuit 2458 on the Blue line', () => {
    const blue = metro.routes.find((r) => r.id === 'B')!;
    const silver = metro.routes.find((r) => r.id === 'S')!;
    const bpt = blue.lines[0][60], spt = silver.lines[0][2];
    const body = {
      positions: {
        TrainPositions: [
          { TrainId: '243', CarCount: 6, DirectionNum: 1, CircuitId: 2458, DestinationStationCode: 'G05', LineCode: 'BL', ServiceType: 'Normal' },
        ],
      },
      stations: {
        Stations: [
          { Code: 'G05', Name: 'DOWNTOWN LARGO', Lat: toLat(bpt[1]), Lon: toLon(bpt[0]) },
          { Code: 'D12', Name: 'LANDOVER', Lat: toLat(spt[1]), Lon: toLon(spt[0]) },
        ],
      },
      routes: {
        StandardRoutes: [
          { LineCode: 'BL', TrackNum: 1, TrackCircuits: [{ SeqNum: 1, CircuitId: 200, StationCode: 'G05' }] },
          { LineCode: 'SV', TrackNum: 1, TrackCircuits: [{ SeqNum: 1, CircuitId: 100, StationCode: 'D12' }] },
        ],
      },
      circuits: {
        TrackCircuits: [
          { CircuitId: 2458, Neighbors: [{ NeighborType: 'Right', CircuitIds: [100, 201] }] },
          { CircuitId: 201, Neighbors: [{ NeighborType: 'Left', CircuitIds: [2458, 200] }] },
          { CircuitId: 200, Neighbors: [{ NeighborType: 'Right', CircuitIds: [201] }] },
          { CircuitId: 100, Neighbors: [{ NeighborType: 'Left', CircuitIds: [2458] }] },
        ],
      },
    };
    const geom: LineGeom[] = [
      { id: 'B', pts: blue.lines[0].map((p) => [p[0], p[1]] as [number, number]) },
      { id: 'S', pts: silver.lines[0].map((p) => [p[0], p[1]] as [number, number]) },
    ];
    const rows = trainsFromFeeds(body, geom, 1_700_000_000_000);
    expect(rows).toHaveLength(1);
    expect(rows[0].props.route).toBe('B');
    expect(rows[0].props.line).toBe('Blue Line');
    expect(nearest(blue.lines, rows[0].lat, rows[0].lon)).toBeLessThan(8);
    expect(nearest(silver.lines, rows[0].lat, rows[0].lon)).toBeGreaterThan(1000);
  });

  it('places Blue circuit 2575 within 300 m of Downtown Largo', () => {
    const blue = metro.routes.find((r) => r.id === 'B')!;
    const bpts = blue.lines[0];
    const downtownLargo = { lat: 38.900759, lon: -76.843341 };
    const geom: LineGeom[] = [{ id: 'B', pts: bpts.map((p) => [p[0], p[1]] as [number, number]) }];
    const trackCircuits = [
      { SeqNum: 50, CircuitId: 100, StationCode: 'G01' },
      { SeqNum: 426, CircuitId: 2926, StationCode: 'G05' },
      { SeqNum: 427, CircuitId: 2575, StationCode: null },
    ];
    const body = {
      stations: {
        Stations: [
          { Code: 'G05', Name: 'DOWNTOWN LARGO', Lat: downtownLargo.lat, Lon: downtownLargo.lon },
          { Code: 'G01', Name: 'BENNING RD', Lat: toLat(bpts[6][1]), Lon: toLon(bpts[6][0]) },
        ],
      },
      routes: { StandardRoutes: [{ LineCode: 'BL', TrackNum: 2, TrackCircuits: trackCircuits }] },
      circuits: {
        TrackCircuits: [
          { CircuitId: 2575, Neighbors: [{ NeighborType: 'Left', CircuitIds: [2926] }] },
          { CircuitId: 2926, Neighbors: [{ NeighborType: 'Right', CircuitIds: [2575] }] },
        ],
      },
    };
    const { coords } = parseStations(body.stations);
    const placed = placeCircuits(parseRoutes(body.routes), parseCircuits(body.circuits), coords, geom);
    const spot = placed.byLine.get('B:2575');
    expect(spot).toBeDefined();
    const distToLargo = Math.hypot(toX(spot!.lon) - toX(downtownLargo.lon), toZ(spot!.lat) - toZ(downtownLargo.lat));
    expect(distToLargo).toBeLessThan(300);
    expect(nearest(blue.lines, spot!.lat, spot!.lon)).toBeLessThan(300);
  });

  it('places a crossover circuit from the neighbor graph on the same line', () => {
    const rows = feed({
      TrainPositions: [
        { TrainId: '90', CarCount: 4, DirectionNum: 1, CircuitId: 90, DestinationStationCode: 'B01', LineCode: 'RD', ServiceType: 'Normal' },
      ],
    });
    expect(rows).toHaveLength(1);
    expect(nearest(red.lines, rows[0].lat, rows[0].lon)).toBeLessThan(8);
    expect(rows[0].props.cars).toBe(4);
  });

  it('omits a destination that is only a station code', () => {
    expect(namedStation('A01', {})).toBeUndefined();
    expect(namedStation('NA', { NA: 'NA' })).toBeUndefined();
    expect(lineOf(null)).toBeNull();
    expect(lineOf('NO')).toBeNull();
    expect(lineOf(' no ')).toBeNull();
    expect(lineOf('RD')?.name).toBe('Red Line');
  });
});

describe('shared WMATA call budget', () => {
  it('stops before the per-second cap and pauses after a 429', () => {
    let t = Date.parse('2026-12-09T15:00:00Z');
    const b = new WmataBudget(() => t);
    for (let i = 0; i < WMATA_PER_SEC; i++) {
      expect(b.reserve().ok).toBe(true);
      b.commit();
    }
    const held = b.reserve();
    expect(held.ok).toBe(false);
    if (!held.ok) expect(held.waitMs).toBeGreaterThan(0);
    expect(() => chargeWmata(1, 'https://api.wmata.com/TrainPositions/TrainPositions?contentType=json', b)).toThrow(HttpError);
    b.backoff(1000);
    expect(b.reserve().ok).toBe(false);
    t += 20_000;
    expect(b.reserve().ok).toBe(true);
    expect(wmataCallLog(b.day)).toBe(`WMATA calls today ${b.day}`);
    expect(wmataCallLog(b.day)).not.toMatch(/api_key|WMATA_API_KEY/);
  });

  it('resets the daily count and stays under the day cap', () => {
    let t = Date.parse('2026-12-09T00:00:00Z');
    const b = new WmataBudget(() => t);
    b.commit(WMATA_PER_DAY);
    expect(b.reserve().ok).toBe(false);
    t += 86_400_000;
    expect(b.reserve().ok).toBe(true);
    expect(b.day).toBe(0);
  });
});

describe('train card', () => {
  it('shows the line, a destination name, the car count, and the next station', () => {
    const card = railCard({ metro: 'rail', line: 'Red Line', color: '#C80F2D', to: 'Metro Center', cars: 6, stop: 'Farragut North' });
    expect(card).toEqual({ line: 'Red Line', color: '#C80F2D', toward: 'Metro Center', cars: 6, next: 'Farragut North' });
    expect(railCard({ metro: 'rail', service: 'Not in service', color: '#919D9D', to: 'A01', cars: 6 })?.line).toBe('Not in service');
    expect(railCard({ metro: 'rail', service: 'Not in service', to: 'A01' })?.toward).toBeUndefined();
    expect(placeName('A01')).toBeUndefined();
    expect(placeName('NO')).toBeUndefined();
    expect(railCard({ metro: 'rail', line: 'A01', to: 'B01', stop: 'C01' })).toBeNull();
  });

  it('keeps Boston names and the API key out of the rail card and the feed', () => {
    const src = ['_rail.ts', 'metrorail.ts'].map((f) => readFileSync(join(ROOT, 'cities/dc/adapters/transit', f), 'utf8')).join('\n')
      + readFileSync(join(ROOT, 'web/src/ui/rail-card.ts'), 'utf8');
    expect(src).not.toMatch(/Mattapan|MBTA|Green Line [BCDE]|Boston/);
    expect(src).not.toMatch(/api_key\s*[:=]\s*['"][A-Za-z0-9]{8,}/);
    const web = readFileSync(join(ROOT, 'web/src/ui/app.ts'), 'utf8') + readFileSync(join(ROOT, 'web/src/ui/rail-card.ts'), 'utf8');
    expect(web).not.toContain('WMATA_API_KEY');
    expect(web).not.toContain('api.wmata.com');
  });
});
