/**
 * The city's curated venues, from cities/<id>/venues.json. A city without the file has none: events keep the feed's own
 * coordinates, and nothing is snapped to a place in some other city.
 *
 *   venues.json: { towns: {code: town}, defaultTown, named: [towns a location line may name], abbr: [[regex, replacement]],
 *                  venues: [[key, name, kind, capacity, lat, lon, "alias|alias", "street address", town code], ...] }
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CITY_DIR } from '../../core/load.ts';

type Row = [string, string, string, number, number, number, string, string, string];
interface File { towns?: Record<string, string>; defaultTown?: string; named?: string[]; abbr?: [string, string][]; venues?: Row[] }
const read = (dir = CITY_DIR): File => { const f = join(dir, 'venues.json'); return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : {}; };

export interface Venue { key: string; name: string; kind: string; capacity?: number; lat: number; lon: number; aliases: string[]; address: string; city: string }
/** Areas lose to buildings when both are mentioned ("The Sinclair, Harvard Square"). */
const AREA = new Set(['plaza', 'park', 'campus']);
const BASE: [RegExp, string][] = [[/\bstreet\b/g, 'st'], [/\bavenue\b/g, 'ave'], [/\bav\b/g, 'ave'], [/\bdrive\b/g, 'dr'], [/\broad\b/g, 'rd'], [/\bboulevard\b/g, 'blvd'], [/\bplace\b/g, 'pl'], [/\bhighway\b/g, 'hwy'], [/\bsquare\b/g, 'sq']];

/** A venue list and its matcher. Exported for tests; adapters use the city's own below. */
export function venueList(file: File) {
  const towns = file.towns ?? {}, dflt = file.defaultTown ?? '', named = file.named ?? [];
  const ABBR: [RegExp, string][] = [...BASE, ...(file.abbr ?? []).map(([a, b]): [RegExp, string] => [new RegExp(a, 'g'), b])];
  const norm = (s: string) => ABBR.reduce((x, [a, b]) => x.replace(a, b), s.toLowerCase().replace(/<[^>]+>/g, ' ').replace(/&amp;|&/g, ' and ').replace(/&#?\w+;|['’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim());
  const VENUES: Venue[] = (file.venues ?? []).map(([key, name, kind, cap, lat, lon, a, address, c]) => ({ key, name, kind, capacity: cap || undefined, lat, lon, aliases: a.split('|').filter(Boolean), address, city: towns[c] ?? dflt }));
  const venue = (key: string) => VENUES.find((v) => v.key === key);
  /** Match free text (a location line, not a description) to a known venue. No match → undefined; never guesses. */
  function matchVenue(text: string | undefined | null, city?: string): Venue | undefined {
    if (!text) return undefined;
    const t = ` ${norm(String(text))} `, said = city ? [norm(city)] : named.filter((c) => t.includes(` ${c} `));
    let best: Venue | undefined, score = 0;
    for (const v of VENUES) {
      for (const a of v.aliases) if (t.includes(` ${a} `)) { const s = a.length + (AREA.has(v.kind) ? 0 : 100); if (s > score) { score = s; best = v; } }
      // street addresses repeat between towns, so the town has to agree
      if (v.address && t.includes(` ${v.address} `) && (said.includes(v.city) || (v.city === dflt && !said.length && !!city))) { const s = v.address.length + (AREA.has(v.kind) ? 0 : 60); if (s > score) { score = s; best = v; } }
    }
    return best;
  }
  return { VENUES, venue, matchVenue };
}

const L = venueList(read());
export const VENUES = L.VENUES, venue = L.venue, matchVenue = L.matchVenue;
