import { defineAdapter, plain, ts } from '../../core/adapter.ts';
import type { CityEvent } from '../../../../shared/model.ts';
import { CITY } from '../../../../shared/city.ts';

const HOUR = 3600e3, DAY = 24 * HOUR;
const sentence = (s: string) => { const t = plain(s, 140); return t && t === t.toUpperCase() ? t[0] + t.slice(1).toLowerCase() : t; };
const shortDay = (t: number) => new Intl.DateTimeFormat('en-US', { timeZone: CITY.tz, month: 'short', day: 'numeric' }).format(t);
/** The states and counties this city looks at (city.json "areas"). Without them both feeds stay empty. */
const STATES = CITY.areas?.states ?? [], COUNTIES = CITY.areas?.counties ?? [];

/** Non-weather official alerts. Descriptions can name people, so only the event type, area and times are used. */
const CIVIL = /child abduction|blue alert|civil|evacuat|hazardous material|law enforcement|local area emergency|911|nuclear|radiolog|shelter|fire warning|missing|endangered|silver alert|public safety/i;
const nws = defineAdapter({
  id: 'nws-civil-alerts',
  intervalMs: 120e3,
  async poll(ctx) {
    if (!STATES.length) return ctx.setEvents([]);
    const d = await ctx.json(`https://api.weather.gov/alerts/active?area=${STATES.join(',')}`, { headers: { accept: 'application/geo+json' } });
    const out: CityEvent[] = [];
    for (const f of d.features) {
      const p = f.properties; if (p.status !== 'Actual' || !CIVIL.test(p.event)) continue;
      out.push({ id: 'nws-civil-alerts:' + p.id, kind: 'emergency-alert', source: 'nws-civil-alerts', title: sentence(p.event), detail: `Issued by ${plain(p.senderName, 60)} for ${plain(p.areaDesc, 160)}`,
        place: plain(p.areaDesc, 80), t: ts(p.sent)!, start: ts(p.onset ?? p.effective), end: ts(p.ends ?? p.expires), expires: ts(p.expires), severity: 3, basis: 'observed', url: 'https://api.weather.gov/alerts/' + p.id, props: {} });
    }
    ctx.setEvents(out);
  },
});

/** County FIPS in frame, and each state's whole-state code (SS000), to the name an alert is shown under. */
const COUNTY: Record<string, string> = Object.fromEntries([
  ...COUNTIES.map((c) => [c.fips, c.name] as const),
  ...[...new Set(COUNTIES.map((c) => c.fips.slice(0, 3)))].map((ss) => [ss + '000', COUNTIES.find((c) => c.fips.startsWith(ss))!.state] as const),
]);
const WHOLE = new Set(Object.keys(COUNTY).filter((k) => k.endsWith('000')).map((k) => COUNTY[k]));
const ipaws = defineAdapter({
  id: 'fema-ipaws-archive',
  intervalMs: 6 * HOUR,
  async poll(ctx) {
    if (!COUNTIES.length) return ctx.setEvents([]);
    const d = await ctx.json(`https://www.fema.gov/api/open/v1/IpawsArchivedAlerts?$filter=${encodeURIComponent(`sent gt '${new Date(Date.now() - 14 * DAY).toISOString()}'`)}&$orderby=${encodeURIComponent('sent desc')}&$top=1000&$select=identifier,sender,sent,status,msgType,info`, { timeoutMs: 40000 });
    const out: CityEvent[] = [];
    for (const a of d.IpawsArchivedAlerts) {
      const info = [a.info].flat().filter(Boolean), t = ts(a.sent); if (a.status !== 'Actual' || a.msgType === 'Cancel' || !t || t > Date.now() - DAY) continue;
      const areas = new Set<string>();
      for (const i of info) for (const ar of i.area ?? []) for (const g of ar.geocode ?? []) if (COUNTY[g.value]) areas.add(COUNTY[g.value]);
      const ev = String(info[0]?.event ?? '');
      if (!areas.size || !ev || /test|demo/i.test(ev) || /weather|flood|storm|snow|wind|tornado|marine|rip|thunder|winter/i.test(ev)) continue;
      const whole = [...areas].filter((a) => WHOLE.has(a)), where = whole.length ? whole.join(', ') : `${[...areas].join(', ')} ${areas.size > 1 ? 'counties' : 'County'}`;
      out.push({ id: 'fema-ipaws-archive:' + a.identifier, kind: 'emergency-alert', source: 'fema-ipaws-archive', title: `Past public alert: ${sentence(ev).toLowerCase()}`, detail: `Sent ${shortDay(t)} to phones and broadcasters in ${where}`,
        place: where, t, start: t, end: ts(info[0]?.expires), severity: 1, basis: 'historical', props: { msgType: a.msgType } });
    }
    ctx.setEvents(out.slice(0, 40));
  },
});
export default [nws, ipaws];
