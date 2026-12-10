import { defineAdapter, plain, redact } from '../../../../server/src/core/adapter.ts';
import { inBounds, type CityEvent } from '../../../../shared/model.ts';
import { DAY, HOUR, WARD } from './_util.ts';

/**
 * Large building permits issued in the last 30 days, from the DC Department of Buildings layer on DC GIS. Only big jobs:
 * new buildings and demolitions that are not houses, and other construction work with a fee of $5,000 or more (about the
 * top 2% of a month's permits). The query never asks for the applicant or the owner, so no person's name reaches the server,
 * and single-family houses are left out, so a private home is never pinned.
 */
export const QUERY = 'https://maps2.dcgis.dc.gov/dcgis/rest/services/FEEDS/DCRA/MapServer/4/query';
/** The fields read. PERMIT_APPLICANT and OWNER_NAME are deliberately absent. */
export const FIELDS = ['PERMIT_ID', 'ISSUE_DATE', 'PERMIT_SUBTYPE_NAME', 'DESC_OF_WORK', 'FULL_ADDRESS', 'LATITUDE', 'LONGITUDE', 'WARD', 'FEES_PAID'];
export const WHERE = "PERMIT_TYPE_NAME = 'CONSTRUCTION' AND (FEES_PAID >= 5000 OR (PERMIT_SUBTYPE_NAME IN ('NEW BUILDING', 'DEMOLITION') AND FEES_PAID >= 1000))";

const HOUSE = /single[ -]?family|\bsfd\b|townhome|townhouse|detached dwelling|accessory (dwelling|building)|\badu\b|garage|\bshed\b|\bdeck\b/i;
const KIND: Record<string, string> = { 'NEW BUILDING': 'New building', DEMOLITION: 'Demolition', 'ADDITION ALTERATION REPAIR': 'Addition', 'ALTERATION AND REPAIR': 'Renovation' };

/** "1100 15TH ST NW, WASHINGTON, DC 20005" → "1100 15th St NW" */
export function address(a: unknown): string {
  const s = plain(String(a ?? '').split(',')[0], 60);
  return s.toLowerCase().replace(/\b([a-z])/g, (c) => c.toUpperCase()).replace(/\b(Nw|Ne|Sw|Se)\b/g, (q) => q.toUpperCase()).replace(/(\d)(St|Nd|Rd|Th)\b/g, (_, d, x) => d + x.toLowerCase());
}

/** The work description as one readable sentence: no shouting, no historic-district boilerplate prefix, at most 160 chars. */
export function work(d: unknown): string {
  let s = redact(plain(String(d ?? ''), 400)).replace(/\s+\?\s+/g, ' ').replace(/\s+/g, ' ')
    .replace(/^historic(\s+(site|district))?\s*(\([^)]*\))?\s*[-:/]?\s*/i, '').replace(/^cfa\s*\/?\s*h?\s+/i, '').trim();
  // DOB descriptions are often typed in capitals; more than two-thirds capital letters reads as shouting
  const letters = s.replace(/[^A-Za-z]/g, ''), caps = letters.replace(/[^A-Z]/g, '').length;
  if (letters.length && caps / letters.length > 0.66) s = s.toLowerCase();
  const cut = s.length > 160 ? s.slice(0, 160).replace(/\s+\S*$/, '') + '…' : s;
  return cut.replace(/^./, (c) => c.toUpperCase());
}

export interface Row { PERMIT_ID?: string; ISSUE_DATE?: number; PERMIT_SUBTYPE_NAME?: string; DESC_OF_WORK?: string; FULL_ADDRESS?: string; LATITUDE?: number; LONGITUDE?: number; WARD?: string; FEES_PAID?: number }

export function toEvent(a: Row, now = Date.now()): CityEvent | null {
  const la = Number(a.LATITUDE), lo = Number(a.LONGITUDE), t = Number(a.ISSUE_DATE), fee = Number(a.FEES_PAID) || 0, sub = String(a.PERMIT_SUBTYPE_NAME ?? '');
  if (!a.PERMIT_ID || !t || !Number.isFinite(la) || !Number.isFinite(lo) || !inBounds(la, lo) || now - t > 45 * DAY) return null;
  if (HOUSE.test(String(a.DESC_OF_WORK ?? ''))) return null;
  const what = work(a.DESC_OF_WORK), kind = KIND[sub] ?? 'Construction', place = address(a.FULL_ADDRESS);
  if (!what || !place) return null;
  const ward = String(a.WARD ?? '').replace(/^ward\s*/i, '');
  return {
    id: `dc-building-permits:${a.PERMIT_ID}`, kind: sub === 'NEW BUILDING' || sub === 'DEMOLITION' ? 'development' : 'permit', source: 'dc-building-permits',
    title: `${kind} at ${place}`, detail: what, lat: la, lon: lo, place: WARD[ward] ? `${place}, ${WARD[ward]}` : place,
    t, severity: fee >= 50000 || sub === 'NEW BUILDING' ? 1 : 0, basis: 'observed', expires: t + 60 * DAY,
    props: { permit: a.PERMIT_ID, work: kind, fees: fee ? `$${Math.round(fee).toLocaleString('en-US')}` : undefined },
  };
}

export default defineAdapter({
  id: 'dc-building-permits', intervalMs: 12 * HOUR, heavy: true,
  async poll(ctx) {
    const q = new URLSearchParams({ where: WHERE, outFields: FIELDS.join(','), returnGeometry: 'false', orderByFields: 'FEES_PAID DESC', resultRecordCount: '400', f: 'json' });
    const d = await ctx.json<{ error?: { message?: string }; features?: { attributes: Row }[] }>(QUERY + '?' + q, { timeoutMs: 60000 });
    if (d.error) throw new Error(String(d.error.message ?? 'permit query failed'));
    const out = (d.features ?? []).map((f) => toEvent(f.attributes)).filter((e): e is CityEvent => !!e);
    ctx.setEvents([...new Map(out.map((e) => [e.id, e])).values()].slice(0, 200));
  },
});
