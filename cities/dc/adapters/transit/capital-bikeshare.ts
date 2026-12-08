import { defineAdapter, ts } from '../../../../server/src/core/adapter.ts';
import { inBounds, type Entity } from '../../../../shared/model.ts';

const BASE = 'https://gbfs.lyft.com/gbfs/2.3/dca-cabi/en';
type Info = [id: string, name: string, lat: number, lon: number, capacity: number];
let info: Info[] | undefined, infoAt = 0;
const on = (v: unknown) => v === true || v === 1 || v === '1';

/** Every information-feed station inside the map. Status and is_installed do not drop a station, so the count stays the map bounds. */
export function stationsInBounds(rows: Info[]): Info[] {
  return rows.filter((r) => Number.isFinite(r[2]) && Number.isFinite(r[3]) && inBounds(r[2], r[3]));
}

/** Capital Bikeshare docks (Lyft GBFS). Display only; this city excludes the feed from history. */
export default defineAdapter({
  id: 'capital-bikeshare',
  intervalMs: 60e3,
  async poll(ctx) {
    if (!info || Date.now() - infoAt > 6 * 3600e3) {
      const d = await ctx.json<any>(`${BASE}/station_information.json`);
      info = (d.data?.stations ?? []).map((s: any): Info => [String(s.station_id), s.name, +s.lat, +s.lon, +s.capacity || 0]).filter((x: Info) => x[2] && x[3]);
      infoAt = Date.now();
    }
    const s = await ctx.json<any>(`${BASE}/station_status.json`);
    const by = new Map<string, any>((s.data?.stations ?? []).map((x: any) => [String(x.station_id), x]));
    const feed = ts(s.last_updated)!;
    const listed = info!.length;
    const out: Entity[] = [];
    for (const [id, name, lat, lon, capacity] of stationsInBounds(info!)) {
      const x = by.get(id);
      const ebikes = x?.num_ebikes_available ?? 0;
      const t = x?.last_reported > 1e9 ? ts(x.last_reported)! : feed;
      const out0 = x ? !on(x.is_renting) && !on(x.is_returning) : false;
      out.push({
        id: 'capital-bikeshare:' + id, kind: 'bikeshare', source: 'capital-bikeshare', label: name, lat, lon, t, basis: 'observed', expires: Date.now() + 15 * 60e3,
        props: {
          bikes: x ? x.num_bikes_available : undefined, ebikes: x ? ebikes : undefined, docks: x ? x.num_docks_available : undefined, capacity,
          status: !x ? undefined : out0 ? 'Out of service' : !on(x.is_renting) ? 'Returns only' : !on(x.is_returning) ? 'Rentals only' : undefined,
          url: 'https://www.capitalbikeshare.com/',
        },
      });
    }
    if (!out.length) throw new Error('no Capital Bikeshare stations in feed');
    ctx.env('bikeshare', { mapped: out.length, listed });
    ctx.setEntities(out);
  },
});