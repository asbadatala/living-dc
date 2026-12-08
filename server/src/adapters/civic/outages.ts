import { defineAdapter, ts } from '../../core/adapter.ts';
import type { CityEvent } from '../../../../shared/model.ts';
import { CITY } from '../../../../shared/city.ts';

const HOUR = 3600e3;
/** States as ODIN spells them, and the counties in frame (city.json "areas"). Without them the feed stays empty. */
const COUNTIES = CITY.areas?.counties ?? [], STATES = [...new Set(COUNTIES.map((c) => c.state))];
const WANT = new Set(COUNTIES.map((c) => `${c.state}|${c.name}`));

/** ORNL's ODIN open data: per-outage rows that utilities volunteer, at county resolution. Not every utility reports (in eastern MA only National Grid does). */
const odin = defineAdapter({
  id: 'odin-power-outages',
  intervalMs: 15 * 60e3,
  async poll(ctx) {
    if (!STATES.length) return ctx.setEvents([]);
    const base = 'https://ornl.opendatasoft.com/api/explore/v2.1/catalog/datasets/odin-real-time-outages-county';
    const meta = await ctx.json(base), asOf = ts(meta.metas?.default?.data_processed);
    if (!asOf || Date.now() - asOf > 6 * HOUR) { ctx.setEvents([]); throw new Error(`ODIN has not refreshed since ${asOf ? new Date(asOf).toISOString() : 'unknown'}`); }
    const d = await ctx.json(`${base}/records?limit=100&${STATES.map((s) => 'refine=state:' + encodeURIComponent(s)).join('&')}&group_by=name,state,county&select=name,state,county,sum(metersaffected)%20as%20n,count(*)%20as%20k&order_by=n%20desc`);
    const out: CityEvent[] = [];
    for (const r of d.results) {
      if (!WANT.has(`${r.state ?? ''}|${r.county}`) && !WANT.has(`|${r.county}`) || !(r.n >= 1)) continue;
      const util = String(r.name).split(',')[0].toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
      out.push({ id: `odin-power-outages:${util}:${r.county}`.replace(/ /g, '-'), kind: 'power-outage', source: 'odin-power-outages', basis: 'observed', t: asOf,
        title: `${r.county} County: ${Number(r.n).toLocaleString('en-US')} ${util} customers without power`, detail: `${r.k} separate outages reported to ODIN`, place: `${r.county} County`,
        severity: r.n > 20000 ? 3 : r.n > 2000 ? 2 : r.n > 200 ? 1 : 0, expires: asOf + 6 * HOUR, props: { customers: r.n, outages: r.k, utility: util } });
    }
    ctx.setEvents(out);
  },
});

export default odin;
