import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CITY, historyExcluded } from '../../../shared/city.ts';
import { Db } from '../../../server/src/core/db.ts';
import { Store } from '../../../server/src/core/store.ts';
import type { Entity } from '../../../shared/model.ts';
import { ROOT, loadRegistry } from '../../../server/src/core/load.ts';

describe('live feed configuration', () => {
  it('excludes bikeshare and WMATA from replay history', () => {
    expect(CITY.noHistory).toEqual(expect.arrayContaining(['capital-bikeshare', 'wmata-rail', 'wmata-bus']));
    expect(historyExcluded('capital-bikeshare')).toBe(true);
    expect(historyExcluded('aircraft')).toBe(false);
  });

  it('does not write noHistory sources into frames', () => {
    const s = new Store(), d = new Db(':memory:'), t = Date.now();
    const subway: Entity = { id: 'wmata-rail:1', kind: 'subway', source: 'wmata-rail', label: 'Red', lat: 38.89, lon: -77.03, t, basis: 'observed', props: {} };
    const bus: Entity = { id: 'wmata-bus:9', kind: 'bus', source: 'wmata-bus', label: 'Route 9', lat: 38.88, lon: -77.04, t, basis: 'observed', props: {} };
    s.setEntities('t', '', [subway, bus]);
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

  it('keeps WMATA stubs unavailable', () => {
    const reg = JSON.parse(readFileSync(join(ROOT, 'cities/dc/registry/transit.json'), 'utf8')) as { id: string; status: string }[];
    for (const id of ['wmata-rail', 'wmata-bus']) expect(reg.find((r) => r.id === id)?.status).toBe('unavailable');
  });
});