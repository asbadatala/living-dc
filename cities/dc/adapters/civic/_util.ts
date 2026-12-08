import type { AdapterContext } from '../../../../server/src/core/adapter.ts';
import { localTime } from '../../../../server/src/core/adapter.ts';

export const DAY = 86400e3, HOUR = 3600e3;
const TZ = 'America/New_York';

export const dayStr = (days = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(Date.now() + days * DAY));
/** Start of a calendar day in the city time zone, offset by `days` from today. */
export const easternDay = (days = 0) => local(dayStr(days) + 'T00:00:00') ?? 0;

export const local = (s: unknown) => s ? localTime(String(s).slice(0, 19)) : undefined;
export const blur = (x: number) => Math.round(x * 1000) / 1000;
export const shortDay = (t: number) => new Intl.DateTimeFormat('en-US', { timeZone: TZ, month: 'short', day: 'numeric' }).format(t);
export const top = (c: Map<string, number>, n = 4) => [...c].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${k} ${v}`).join(', ');
export const add = (c: Map<string, number>, k: string, n = 1) => c.set(k, (c.get(k) ?? 0) + n);

const MPD = 'https://maps2.dcgis.dc.gov/dcgis/rest/services/FEEDS/MPD/FeatureServer';
const SR = 'https://maps2.dcgis.dc.gov/dcgis/rest/services/DCGIS_DATA/ServiceRequests/FeatureServer';

export async function arcgisPage(ctx: AdapterContext, url: string, offset: number, fields: string) {
  const q = new URLSearchParams({ where: '1=1', outFields: fields, returnGeometry: 'false', f: 'json', resultRecordCount: '2000', resultOffset: String(offset), orderByFields: 'OBJECTID' });
  const d = await ctx.json(url + '?' + q, { timeoutMs: 60000 });
  if (d.error) throw new Error(String(d.error.message ?? 'ArcGIS query failed'));
  return d.features ?? [];
}

export async function arcgisAll(ctx: AdapterContext, layer: string, fields: string, maxPages = 8) {
  const out: any[] = [];
  for (let page = 0; page < maxPages; page++) {
    const batch = await arcgisPage(ctx, layer, page * 2000, fields);
    out.push(...batch);
    if (batch.length < 2000) break;
  }
  return out;
}

export const MPD_LAST_30 = `${MPD}/39/query`;
export const SR_LAST_90 = `${SR}/13/query`;

export const WARD: Record<string, string> = {
  '1': 'Ward 1', '2': 'Ward 2', '3': 'Ward 3', '4': 'Ward 4', '5': 'Ward 5', '6': 'Ward 6', '7': 'Ward 7', '8': 'Ward 8',
};