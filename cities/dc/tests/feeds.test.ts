import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CITY, historyExcluded } from '../../../shared/city.ts';
import { Db } from '../../../server/src/core/db.ts';
import { Store } from '../../../server/src/core/store.ts';
import type { Entity } from '../../../shared/model.ts';
import { ROOT, loadRegistry } from '../../../server/src/core/load.ts';

describe('live feed configuration', () => {
  it('excludes bikeshare, WMATA, ART and Fairfax from replay history', () => {
    expect(CITY.noHistory).toEqual(expect.arrayContaining(['capital-bikeshare', 'wmata-rail', 'wmata-bus', 'transit-art', 'transit-ffx', 'transit-metrobus']));
    expect(historyExcluded('capital-bikeshare')).toBe(true);
    expect(historyExcluded('transit-art')).toBe(true);
    expect(historyExcluded('transit-ffx')).toBe(true);
    expect(historyExcluded('transit-metrobus')).toBe(true);
    expect(historyExcluded('aircraft')).toBe(false);
  });

  it('lists ART, Fairfax and Metrobus, and keeps the WMATA key on the server', () => {
    expect((CITY.transit ?? []).map((f) => f.id)).toEqual(['art', 'ffx', 'metrobus']);
    expect(CITY.transit?.find((f) => f.id === 'art')?.join).toBe('vehicle');
    const metro = CITY.transit?.find((f) => f.id === 'metrobus');
    expect(metro?.keyEnv).toBe('WMATA_API_KEY');
    expect(metro?.keyHeader).toBe('api_key');
    expect(metro?.vehicles).toMatch(/^https:\/\/api\.wmata\.com\/gtfs\/bus-gtfsrt-vehiclepositions\.pb$/);
    expect(metro?.trips).toMatch(/^https:\/\/api\.wmata\.com\/gtfs\/bus-gtfsrt-tripupdates\.pb$/);
    expect(metro?.positions).toBe('https://api.wmata.com/Bus.svc/json/jBusPositions');
    expect(metro?.names).toBe('https://metropulse.wmata.com/api/metro-bus/stop-routes');
    const raw = readFileSync(join(ROOT, 'cities/dc/city.json'), 'utf8');
    expect(raw).not.toMatch(/api_key"\s*:\s*"[^"]+/);
    expect(CITY.text?.about).toMatch(/Fairfax Connector/);
    expect(CITY.text?.about).toMatch(/Data: WMATA/);
    expect(CITY.text?.about).toMatch(/estimates and may change/i);
    expect(CITY.text?.about).toMatch(/trains follow the colored lines/i);
    expect(CITY.text?.about).not.toMatch(/feed is off/i);
    expect(CITY.text?.credits?.flat().join(' ')).toMatch(/Arlington Transit/);
    expect(CITY.text?.credits?.flat().join(' ')).toMatch(/Data: WMATA/);
    expect(CITY.text?.standing).toMatch(/not affiliated with or endorsed by WMATA/i);
  });

  it('does not write noHistory sources into frames', () => {
    const s = new Store(), d = new Db(':memory:'), t = Date.now();
    const subway: Entity = { id: 'wmata-rail:1', kind: 'subway', source: 'wmata-rail', label: 'Red', lat: 38.89, lon: -77.03, t, basis: 'observed', props: {} };
    const bus: Entity = { id: 'wmata-bus:9', kind: 'bus', source: 'wmata-bus', label: 'Route 9', lat: 38.88, lon: -77.04, t, basis: 'observed', props: {} };
    const art: Entity = { id: 'transit-art:1', kind: 'bus', source: 'transit-art', label: '41', lat: 38.89, lon: -77.07, t, basis: 'observed', props: {} };
    const ffx: Entity = { id: 'transit-ffx:1', kind: 'bus', source: 'transit-ffx', label: '401', lat: 38.87, lon: -77.05, t, basis: 'observed', props: {} };
    const metrobus: Entity = { id: 'transit-metrobus:1', kind: 'bus', source: 'transit-metrobus', label: '52', lat: 38.9, lon: -77.02, t, basis: 'observed', props: {} };
    s.setEntities('t', '', [subway, bus, art, ffx, metrobus]);
    expect(d.writeFrame(s, t)).toBe(0);
  });

  it('registers every DC adapter with attribution', () => {
    const reg = loadRegistry();
    const dcOnly = ['capital-bikeshare', 'tide-dc', 'usgs-dc-river', 'dc-crime-reports', 'dc-311-counts', 'nws-alerts', 'storm-reports', 'radar'];
    for (const id of dcOnly) {
      const r = reg.find((x) => x.id === id);
      expect(r?.license).toBeTruthy();
      expect(r?.status).toBe('integrated');
    }
  });

  it('keeps the rail feed behind the server key and the bus stub off', () => {
    const reg = JSON.parse(readFileSync(join(ROOT, 'cities/dc/registry/transit.json'), 'utf8')) as { id: string; status: string; endpoint: string }[];
    expect(reg.find((r) => r.id === 'wmata-rail')?.status).toBe('integrated');
    expect(reg.find((r) => r.id === 'wmata-rail')?.endpoint).toBe('https://api.wmata.com/TrainPositions/TrainPositions?contentType=json');
    expect(reg.find((r) => r.id === 'wmata-bus')?.status).toBe('unavailable');
  });
});