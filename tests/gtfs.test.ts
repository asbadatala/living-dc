import { crc32 } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { gtfsBundle, gtfsStops, gtfsTrips, stopDirectoryNames, stripMetrobusTripCode, stripRoutePrefix, transitLabel, tripUpdates } from '../server/src/adapters/transit/_gtfs.ts';
import { BUS_POSITIONS_MIN_MS, busPositionIndex, busPositionPoll, headsignOf, indexTrips, matchTrip, nextStops, transitHeaders } from '../server/src/adapters/transit/gtfs-rt.ts';
import { ROOT } from '../server/src/core/load.ts';

const varint = (n: number) => {
  const o: number[] = [];
  let x = n;
  do { let b = x & 127; x = Math.floor(x / 128); if (x) b |= 128; o.push(b); } while (x);
  return o;
};
const bytes = (field: number, data: number[]) => [...varint(field * 8 + 2), ...varint(data.length), ...data];
const str = (field: number, s: string) => bytes(field, [...Buffer.from(s)]);
const vint = (field: number, n: number) => [...varint(field * 8), ...varint(n)];

/** A stored zip, enough for the GTFS reader. Not a downloaded feed. */
function zipStored(files: Record<string, string>): Buffer {
  const locals: Buffer[] = [], centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const nameB = Buffer.from(name), data = Buffer.from(text), crc = crc32(data) >>> 0;
    const local = Buffer.alloc(30 + nameB.length + data.length);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(20, 6);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameB.length, 26); nameB.copy(local, 30); data.copy(local, 30 + nameB.length);
    const cen = Buffer.alloc(46 + nameB.length);
    cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(20, 4); cen.writeUInt16LE(20, 6);
    cen.writeUInt32LE(crc, 16); cen.writeUInt32LE(data.length, 20); cen.writeUInt32LE(data.length, 24);
    cen.writeUInt16LE(nameB.length, 28); cen.writeUInt32LE(offset, 42); nameB.copy(cen, 46);
    locals.push(local); centrals.push(cen); offset += local.length;
  }
  const central = Buffer.concat(centrals), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(centrals.length, 8); end.writeUInt16LE(centrals.length, 10);
  end.writeUInt32LE(central.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, central, end]);
}

describe('rider-facing names', () => {
  it('title-cases a headsign and drops the side-of-street codes', () => {
    expect(transitLabel('SHIRLINGTON')).toBe('Shirlington');
    expect(transitLabel('FAIRFAX DR EB @ N VERMONT ST FS')).toBe('Fairfax Dr & N Vermont St');
    expect(transitLabel('N GLEBE RD SB @ 19TH ST N NS')).toBe('N Glebe Rd & 19th St N');
    expect(transitLabel('S QUINCY ST NB AT SHIRLINGTON STATION BAY E')).toBe('S Quincy St & Shirlington Station');
    expect(transitLabel('BALLSTON STATION BAY J')).toBe('Ballston Station');
    expect(transitLabel('PENTAGON TRANSIT CENTER BAY U3')).toBe('Pentagon Transit Center');
    expect(transitLabel('162 Hybla Valley - Mt Vernon Hosp - Arlington Dr')).toBe('162 Hybla Valley – Mt Vernon Hosp – Arlington Dr');
    expect(transitLabel('Out of service / no trip')).toBe('Out of service / no trip');
    expect(transitLabel('Fairfax Dr & N Vermont St')).toBe('Fairfax Dr & N Vermont St');
    expect(transitLabel('Monument Dr - DOWNTOWN D.C.')).toBe('Monument Dr – Downtown D.C.');
    expect(transitLabel('699 DOWNTOWN D.C.')).toBe('699 Downtown D.C.');
    expect(transitLabel('H ST NE+UNION STATION GARAGE')).toBe('H St NE & Union Station Garage');
    expect(transitLabel('Huntington (N)+Bay B')).toBe('Huntington N & Bay B');
    expect(stripRoutePrefix('699 Monument Dr', '699')).toBe('Monument Dr');
    expect(stripRoutePrefix('401 Tysons West Park', '401')).toBe('Tysons West Park');
    expect(stripRoutePrefix(transitLabel('699 DOWNTOWN D.C.'), '699')).toBe('Downtown D.C.');
    expect(stripRoutePrefix('699', '699')).toBe('699');
    expect(stripRoutePrefix('Monument Dr – Downtown D.C.', '699')).toBe('Monument Dr – Downtown D.C.');
    expect(stripRoutePrefix('4011 Something Else', '401')).toBe('4011 Something Else');
    expect(stripMetrobusTripCode(transitLabel('1044 – DOWNTOWN D.C.'))).toBe('Downtown D.C.');
    expect(stripMetrobusTripCode('3025 - Union Station')).toBe('Union Station');
    expect(stripMetrobusTripCode(transitLabel('162 Hybla Valley – Mt Vernon Hosp – Arlington Dr'))).toBe('162 Hybla Valley – Mt Vernon Hosp – Arlington Dr');
    expect(headsignOf(undefined, { headsign: '1044 – DOWNTOWN D.C.' }, '42')).toBe('Downtown D.C.');
  });
});

describe('static GTFS', () => {
  const zip = zipStored({
    'routes.txt': 'route_id,route_short_name,route_long_name,route_type,route_color\n41,41,Ballston,3,E31837\n',
    'trips.txt': 'trip_id,route_id,trip_headsign,direction_id,shape_id\nT1,41,Ballston,0,S1\n',
    'stops.txt': 'stop_id,stop_name\nA,Rosslyn\nB,Court House\n',
  });
  it('reads headsigns and stop names', () => {
    const g = gtfsBundle(zip);
    expect(g.routes['41']).toMatchObject({ short: '41', name: 'Ballston', color: '#E31837', type: 3 });
    expect(gtfsTrips('trip_id,trip_headsign,route_id,direction_id\nT1,Ballston,41,1\n').T1).toEqual({ headsign: 'Ballston', route: '41', shape: undefined, dir: 1 });
    expect(gtfsStops('stop_id,stop_name\nA,Rosslyn\nB,FAIRFAX DR EB @ N VERMONT ST FS\n')).toEqual({ A: 'Rosslyn', B: 'Fairfax Dr & N Vermont St' });
    expect(g.trips.T1.headsign).toBe('Ballston');
    expect(g.stops.A).toBe('Rosslyn');
  });
});

describe('trip updates', () => {
  const now = 1_700_000_000;
  const stop = (id: string, seq: number, time: number, rel?: number) => bytes(2, [
    ...vint(1, seq), ...bytes(3, vint(2, time)), ...str(4, id), ...(rel == null ? [] : vint(5, rel)),
  ]);
  const trip = bytes(3, [
    ...bytes(1, [...str(1, 'T1'), ...str(5, '41'), ...vint(6, 0)]),
    ...stop('A', 1, now - 120),
    ...stop('B', 2, now + 180),
    ...stop('C', 3, now + 420),
    ...stop('D', 4, now + 700),
    ...stop('E', 5, now + 900, 1),
    ...bytes(3, str(1, 'V9')),
  ]);
  const feed = Buffer.from([...bytes(1, vint(3, now)), ...bytes(2, [...str(1, 'ent'), ...trip])]);

  it('parses a trip update and keeps the next three timed stops', () => {
    const u = tripUpdates(feed).trips[0];
    expect(u).toMatchObject({ trip: 'T1', route: '41', dir: 0, vehicle: 'V9' });
    expect(u.stops).toHaveLength(5);
    expect(nextStops(u.stops, { B: 'Court House', C: 'Clarendon', D: 'Ballston' }, now * 1000)).toEqual([
      { stop: 'Court House', min: 3 },
      { stop: 'Clarendon', min: 7 },
      { stop: 'Ballston', min: 12 },
    ]);
  });

  it('names a short stop id from stop_code and skips an id with no name', () => {
    const text = 'stop_id,stop_code,stop_name\n1003869,28327,H ST NE+UNION STATION GARAGE\n';
    const names = gtfsStops(text);
    expect(names['28327']).toBe('H St NE & Union Station Garage');
    expect(names['1003869']).toBe('H St NE & Union Station Garage');
    const soon = (now + 180) * 1000;
    expect(nextStops([{ stop: '28327', seq: 1, t: soon }], names, now * 1000)).toEqual([
      { stop: 'H St NE & Union Station Garage', min: 3 },
    ]);
    expect(nextStops([{ stop: '28327', seq: 1, t: soon }], {}, now * 1000)).toEqual([]);
  });

  it('joins a vehicle that has no trip id by vehicle id', () => {
    const idx = indexTrips(tripUpdates(feed).trips);
    expect(matchTrip({ id: 'V9' }, idx, 'vehicle')?.trip).toBe('T1');
    expect(matchTrip({ id: 'nope', trip: 'T1' }, idx, 'trip')?.trip).toBe('T1');
    expect(matchTrip({ id: 'missing' }, idx, 'vehicle')).toBeUndefined();
  });
});

describe('Metrobus BusPositions throttle', () => {
  const sample = busPositionIndex({ BusPositions: [{ VehicleID: '1', TripHeadsign: '1044 – Foo' }] });

  it('fetches at most once per minute when headsigns are missing', () => {
    const t0 = 1_700_000_000_000;
    const first = busPositionPoll(t0, true, undefined, sample);
    expect(first.fetch).toBe(true);
    expect(first.signs?.get('1')?.headsign).toBe('1044 – Foo');
    const cache = first.cache!;

    const reuse = busPositionPoll(t0 + 15_000, true, cache, undefined);
    expect(reuse.fetch).toBe(false);
    expect(reuse.signs).toBe(cache.signs);

    const later = busPositionPoll(t0 + BUS_POSITIONS_MIN_MS, true, cache, sample);
    expect(later.fetch).toBe(true);
    expect(later.cache?.fetchedAt).toBe(t0 + BUS_POSITIONS_MIN_MS);

    const idle = busPositionPoll(t0, false, cache, sample);
    expect(idle.fetch).toBe(false);
    expect(idle.signs).toBeUndefined();
  });

  it('reuses the last index when a fetch fails inside the window', () => {
    const t0 = 1_700_000_000_000;
    const cache = busPositionPoll(t0, true, undefined, sample).cache!;
    const failed = busPositionPoll(t0 + BUS_POSITIONS_MIN_MS, true, cache, undefined);
    expect(failed.fetch).toBe(true);
    expect(failed.signs).toBe(cache.signs);
    expect(failed.cache).toBe(cache);
  });
});

describe('feed auth', () => {
  it('sends the key as a header and skips a feed whose env var is missing', () => {
    expect(transitHeaders({ keyEnv: 'EXAMPLE_KEY', keyHeader: 'api_key' }, {})).toEqual({ skip: 'EXAMPLE_KEY is unset; skipping this feed' });
    expect(transitHeaders({ keyEnv: 'EXAMPLE_KEY' }, { EXAMPLE_KEY: 'not-a-real-key' }).headers).toEqual({ api_key: 'not-a-real-key' });
    expect(transitHeaders({})).toEqual({});
    const skipped = transitHeaders({ keyEnv: 'EXAMPLE_KEY' }, { EXAMPLE_KEY: '' });
    expect(skipped.skip).toBe('EXAMPLE_KEY is unset; skipping this feed');
    expect(JSON.stringify(skipped)).not.toContain('not-a-real-key');
  });

  it('skips Metrobus before any request when its env var is missing', () => {
    const dc = JSON.parse(readFileSync(join(ROOT, 'cities/dc/city.json'), 'utf8'));
    const f = dc.transit.find((x: { id: string }) => x.id === 'metrobus');
    const skipped = transitHeaders(f, {});
    expect(skipped.skip).toBe('WMATA_API_KEY is unset; skipping this feed');
    expect(skipped.headers).toBeUndefined();
    expect(JSON.stringify(skipped)).not.toMatch(/[0-9a-f]{16,}/i);
    const named = transitHeaders(f, { WMATA_API_KEY: 'not-a-real-key' });
    expect(named.headers).toEqual({ api_key: 'not-a-real-key' });
    expect(named.skip).toBeUndefined();
    const web = readFileSync(join(ROOT, 'web/src/live/fleet.ts'), 'utf8') + readFileSync(join(ROOT, 'web/src/ui/app.ts'), 'utf8');
    expect(web).not.toContain('WMATA_API_KEY');
    expect(web).not.toContain('api.wmata.com');
    expect(f.positions).toBe('https://api.wmata.com/Bus.svc/json/jBusPositions');
    expect(f.names).toBe('https://metropulse.wmata.com/api/metro-bus/stop-routes');
  });

  it('names a realtime trip id from BusPositions when it is not in the static GTFS', () => {
    const staticId = '13403684-B_2609-RMK_AF-Weekday-03';
    const trips = gtfsTrips('route_id,service_id,trip_id,trip_headsign,direction_id\nC35,WK,' + staticId + ',Naylor Rd,1\n');
    const signs = busPositionIndex({ BusPositions: [{ VehicleID: '4714', TripID: '28083020', TripHeadsign: 'A11 HUNTINGTON', DirectionText: 'SOUTH' }] });
    expect(trips['28083020']).toBeUndefined();
    expect(headsignOf(trips['28083020']?.headsign, signs.get('4714'), 'A11')).toBe('Huntington');
    expect(headsignOf(trips[staticId]?.headsign, signs.get('4714'), 'C35')).toBe('Naylor Rd');
    expect(headsignOf(undefined, { direction: 'NORTH' }, 'A11')).toBe('North');
    const names = stopDirectoryNames([{ stop_id: '28327', stop_code: '1003869', stop_name: 'H ST NE+UNION STATION GARAGE' }]);
    expect(names['28327']).toBe('H St NE & Union Station Garage');
    expect(names['1003869']).toBe('H St NE & Union Station Garage');
    const soon = 1_700_000_180_000;
    expect(nextStops([{ stop: '28327', seq: 1, t: soon }], names, 1_700_000_000_000)).toEqual([
      { stop: 'H St NE & Union Station Garage', min: 3 },
    ]);
  });

  it('does not opt Boston or Seattle into trip updates or a key', () => {
    for (const id of ['boston', 'seattle']) {
      const c = JSON.parse(readFileSync(join(ROOT, 'cities', id, 'city.json'), 'utf8'));
      for (const f of c.transit ?? []) {
        expect(f.trips, id).toBeUndefined();
        expect(f.keyEnv, id).toBeUndefined();
        expect(f.positions, id).toBeUndefined();
        expect(f.names, id).toBeUndefined();
      }
    }
  });
});
