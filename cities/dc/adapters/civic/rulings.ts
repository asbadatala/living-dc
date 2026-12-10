import { defineAdapter, plain, xmlAll, xmlText, type AdapterContext } from '../../../../server/src/core/adapter.ts';
import type { CityEvent } from '../../../../shared/model.ts';
import { venue } from '../../../../server/src/adapters/culture/_venues.ts';

/**
 * New opinions from the courts that sit in DC, from Free Law Project's CourtListener Atom feeds (no key). Each is pinned to
 * its courthouse: the Supreme Court building, and the Prettyman courthouse for the D.C. Circuit and the District Court.
 * Case name, date, court and a link to the opinion only. The feed's summary is the opinion's own text, so it is never read.
 */
const COURTS: [code: string, name: string, venue: string][] = [
  ['scotus', 'Supreme Court', 'supreme-court'],
  ['cadc', 'D.C. Circuit', 'prettyman-courthouse'],
  ['dcd', 'U.S. District Court for D.C.', 'prettyman-courthouse'],
];
const DAY = 86400e3;

export interface Ruling { id: string; title: string; t: number; url: string }

/** Atom entries as rulings: title, published date and the alternate link. Nothing else is taken from the entry. */
export function parseRulings(xml: string, now = Date.now(), days = 7): Ruling[] {
  const out: Ruling[] = [], seen = new Set<string>();
  for (const { inner } of xmlAll(xml, 'entry')) {
    // CourtListener dates an opinion at midnight Pacific; it is a filing day, so it is kept as noon UTC of that day
    const title = plain(xmlText(inner, 'title'), 140), day = /^(\d{4}-\d\d-\d\d)/.exec(xmlText(inner, 'published'))?.[1], t = day ? Date.parse(day + 'T12:00:00Z') : undefined;
    const link = xmlAll(inner, 'link').find((l) => (l.attrs.rel ?? 'alternate') === 'alternate')?.attrs.href ?? '';
    const m = /\/opinion\/(\d+)\//.exec(link);
    if (!title || !t || !m || !/^https:\/\/www\.courtlistener\.com\//.test(link)) continue;
    if (now - t > days * DAY || t > now + DAY) continue;
    // the same case often comes in as several documents on one day (an opinion and a dissent, or an order and a memorandum)
    const k = `${title.toLowerCase()}|${new Date(t).toISOString().slice(0, 10)}`; if (seen.has(k)) continue; seen.add(k);
    out.push({ id: m[1], title, t, url: link });
  }
  return out;
}

export function toEvent(r: Ruling, code: string, court: string, venueKey: string): CityEvent {
  const v = venue(venueKey);
  return {
    id: `court-${code}:${r.id}`, kind: 'news', source: `court-${code}`, title: r.title, detail: `Opinion · ${court}`,
    place: v?.name, lat: v?.lat, lon: v?.lon, t: r.t, start: r.t, severity: code === 'scotus' ? 1 : 0, basis: 'observed',
    url: r.url, expires: r.t + 8 * DAY, props: { venue: v?.key, kick: 'Court ruling', court, allDay: true },
  };
}

export default COURTS.map(([code, court, venueKey]) => defineAdapter({
  id: `court-${code}`, intervalMs: 60 * 60e3, staleAfterMs: 2 * DAY,
  async poll(ctx: AdapterContext) {
    const xml = await ctx.text(`https://www.courtlistener.com/feed/court/${code}/`, { timeoutMs: 30000 });
    if (!/<feed[\s>]/.test(xml)) throw new Error('not an Atom feed');
    // the newest few per court: the District Court alone files about twenty a week, which would bury the courthouse pin
    ctx.setEvents(parseRulings(xml).sort((a, b) => b.t - a.t).slice(0, 8).map((r) => toEvent(r, code, court, venueKey)));
  },
}));
