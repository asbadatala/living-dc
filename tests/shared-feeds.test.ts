import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../server/src/core/load.ts';
import { check } from '../shared/city.ts';

/**
 * Feeds that work anywhere live with the engine, so every city gets them. A city's own folder may still replace one.
 * This keeps them there, keeps each one's source record beside it, and keeps the city-specific values out of them.
 */
const ENGINE = join(ROOT, 'server/src/adapters');
const files = (readdirSync(ENGINE, { recursive: true }) as string[]).filter((f) => f.endsWith('.ts') && !/(^|[\\/])_/.test(f));
const records = JSON.parse(readFileSync(join(ROOT, 'registry/engine.json'), 'utf8')) as { id: string; adapter?: string }[];
const ids = files.flatMap((f) => [...readFileSync(join(ENGINE, f), 'utf8').matchAll(/^\s*id: '([a-z0-9-]+)',$/gm)].map((m) => m[1]));
const cities = readdirSync(join(ROOT, 'cities')).filter((c) => existsSync(join(ROOT, 'cities', c, 'city.json')));

describe('shared feeds', () => {
  it('each has one engine source record, and no city repeats it', () => {
    const rec = new Set(records.map((r) => r.id));
    // these eleven were shared before Boston's own copies of their records were; Boston still overrides them with its text
    const OLDER = new Set(['aircraft', 'celestrak', 'astronomy', 'jpl-close-approaches', 'usgs-earthquakes', 'inaturalist', 'ebird', 'aisstream', 'openwaters', 'aishub', 'weather-now']);
    expect(ids.filter((i) => !rec.has(i))).toEqual([]);
    expect(new Set(records.map((r) => r.id)).size).toBe(records.length);
    for (const c of cities) {
      const dir = join(ROOT, 'cities', c, 'registry');
      if (!existsSync(dir)) continue;
      const mine = readdirSync(dir).filter((f) => f.endsWith('.json') && !f.startsWith('_')).flatMap((f) => (JSON.parse(readFileSync(join(dir, f), 'utf8')) as { id: string }[]).map((r) => r.id));
      // a city may keep its own record for a shared id only if it also ships its own adapter for it
      const own = existsSync(join(ROOT, 'cities', c, 'adapters')) ? (readdirSync(join(ROOT, 'cities', c, 'adapters'), { recursive: true }) as string[]).filter((f) => f.endsWith('.ts')).map((f) => readFileSync(join(ROOT, 'cities', c, 'adapters', f), 'utf8')).join('\n') : '';
      expect(mine.filter((i) => rec.has(i) && !OLDER.has(i) && !own.includes(`id: '${i}'`)), c).toEqual([]);
    }
  });

  it('point at files that exist', () => {
    for (const r of records) if (r.adapter?.startsWith('server/')) expect(existsSync(join(ROOT, r.adapter)), r.id).toBe(true);
  });

  it('carry no one city in their code', () => {
    // a Boston box, station or name left in a shared feed would show Boston data in every other city
    const bad = /42\.15|42\.58|-71\.34|-70\.74|KBOS|'BOS'|Logan|state=MA|area=MA|Massachusetts|FN42|BOSthr/;
    // a lookup table keyed by many airports is data, not one city's setting
    const code = (f: string) => readFileSync(join(ENGINE, f), 'utf8').replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, '').replace(/^const ARTCC: .*$/m, '');
    expect(files.filter((f) => bad.test(code(f)))).toEqual([]);
  });

  it('read their regional settings from city.json', () => {
    for (const c of cities) {
      const raw = JSON.parse(readFileSync(join(ROOT, 'cities', c, 'city.json'), 'utf8'));
      expect(() => check(raw, c), c).not.toThrow();
    }
    const dc = JSON.parse(readFileSync(join(ROOT, 'cities/dc/city.json'), 'utf8'));
    expect(dc.areas.states).toContain('DC');
    expect(dc.areas.counties.map((x: { fips: string }) => x.fips)).toContain('011001');
    expect(dc.areas.climate).toBe('DCAthr 9');
    const bad = (areas: unknown) => () => check({ ...dc, areas }, 'dc');
    expect(bad({ states: ['dc'], counties: [] })).toThrow(/areas.states/);
    expect(bad({ states: ['DC'], counties: [{ fips: '11001', name: 'x', state: 'y' }] })).toThrow(/areas.counties/);
  });
});
