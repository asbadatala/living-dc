import { defineAdapter, localTime, ts } from '../../core/adapter.ts';
import { CITY } from '../../../../shared/city.ts';
import { emit, type Raw } from './_events.ts';

const H = 3600e3;
const day = (d = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: CITY.tz }).format(new Date(Date.now() + d * 86400e3));
/** NPS park codes in and around the city: city.json "events.npsParks". Without them the feed stays empty. */
const PARKS = CITY.events?.npsParks ?? [];

/** National Park Service events: free key, 1,000 requests an hour. */
const nps = defineAdapter({
  id: 'nps-events', intervalMs: 12 * H, requires: ['NPS_API_KEY'],
  async poll(ctx) {
    if (!PARKS.length) return ctx.setEvents([]);
    const d = await ctx.json(`https://developer.nps.gov/api/v1/events?parkCode=${PARKS.join(',')}&pageSize=100&dateStart=${day()}&dateEnd=${day(7)}`, { headers: { 'X-Api-Key': ctx.secret('NPS_API_KEY')! } });
    const raws: Raw[] = [], clock = (s: string) => { const m = /(\d+):(\d\d) (AM|PM)/.exec(s); return m && `${(+m[1] % 12) + (m[3] === 'PM' ? 12 : 0)}:${m[2]}`; };
    for (const e of d.data ?? []) for (const [k, tm] of [e.times?.[0], e.times?.at(-1)].entries()) {
      const a = tm && clock(tm.timestart), b = tm && clock(tm.timeend); if (!a || (k === 1 && e.times.length < 2)) continue;
      raws.push({ id: `${e.eventid}-${e.date}-${k}`, title: e.title, start: localTime(`${e.date} ${a}`), end: b ? localTime(`${e.date} ${b}`) : undefined, t: ts(e.datetimeupdated), where: e.location, city: CITY.name, lat: +e.latitude || undefined, lon: +e.longitude || undefined, url: e.infourl, kind: 'museum' });
    }
    emit(ctx, 'nps-events', raws, { kind: 'museum' });
  },
});
export default nps;
