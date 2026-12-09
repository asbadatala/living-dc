import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { defineAdapter } from '../../core/adapter.ts';
import { CITY_DIR } from '../../core/load.ts';
import { VENUES } from './_venues.ts';

/** The city's curated venues (cities/<id>/venues.json) as map points; their capacity sizes the beam when something is on. */
const file = join(CITY_DIR, 'venues.json');
const CHECKED = Date.parse(((existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).checked : '') || '2026-11-30') + 'T12:00:00Z');
export default defineAdapter({
  id: 'venues',
  intervalMs: 24 * 3600e3,
  async poll(ctx) {
    if (!VENUES.length) return ctx.setEntities([]);
    ctx.setEntities(VENUES.map((v) => ({
      id: 'venues:' + v.key, kind: 'venue' as const, source: 'venues', label: v.name, lat: v.lat, lon: v.lon, t: CHECKED, basis: 'observed' as const,
      props: { venue: v.key, kind: v.kind, capacity: v.capacity },
    })));
  },
});
