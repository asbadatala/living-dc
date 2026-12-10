import { defineAdapter, plain, ts, type AdapterContext } from '../../../../server/src/core/adapter.ts';
import type { CityEvent } from '../../../../shared/model.ts';
import { matchVenue } from '../../../../server/src/adapters/culture/_venues.ts';

/**
 * Congressional committee hearings, markups and meetings from the Congress.gov API (Library of Congress), pinned to the Hill
 * building they meet in. Free api.data.gov key in CONGRESS_API_KEY (any api.data.gov key works, so the NPS_API_KEY value can be
 * reused), up to 5,000 requests an hour. The list gives ids only, so each meeting's detail is fetched once and kept: a poll costs one list call plus the
 * meetings that are new or changed since the last one.
 */
const API = 'https://api.congress.gov/v3', DAY = 86400e3, H = 3600e3;
/** Which Congress sits on a day: each starts on 3 January of an odd year (the 119th in 2025). */
export function congressOf(t: number): number {
  const d = new Date(t), y = d.getUTCFullYear(), started = y % 2 === 1 && (d.getUTCMonth() > 0 || d.getUTCDate() >= 3);
  const first = y % 2 === 1 ? (started ? y : y - 2) : y - 1;
  return (first - 1789) / 2 + 1;
}

export interface Meeting {
  eventId?: string; chamber?: string; date?: string; meetingStatus?: string; type?: string; title?: string;
  location?: { building?: string; room?: string }; committees?: { name?: string }[];
  videos?: { url?: string }[]; updateDate?: string;
}

/** "Capitol Visitor Center (Senate side" and room "HVC 210" both mean the Visitor Center; "Capitol" alone is the Capitol. */
export function buildingOf(loc: Meeting['location']): string | undefined {
  const b = String(loc?.building ?? '').trim(), room = String(loc?.room ?? '').trim();
  if (/visitor center/i.test(b) || /^[HS]VC\b/i.test(room)) return 'Capitol Visitor Center';
  if (/^(the )?(U\.?S\.? |united states )?capitol\b/i.test(b)) return 'United States Capitol';
  return b || undefined;
}

/** One meeting as a map event, or null when it is not on the Hill's near calendar (cancelled, undated, out of the window). */
export function toEvent(m: Meeting, now = Date.now()): CityEvent | null {
  const start = ts(m.date), status = String(m.meetingStatus ?? '');
  if (!m.eventId || !start || /cancel|postpone/i.test(status)) return null;
  if (start < now - 6 * H || start > now + 7 * DAY) return null;
  const title = plain(m.title ?? '', 150).replace(/^["“”]+|["“”]+$/g, '').trim();
  if (!title) return null;
  // Only the Hill's own buildings: a field hearing at "Sioux Falls Convention Center" must not land on DC's convention center.
  const where = buildingOf(m.location), hit = matchVenue(where), v = hit?.kind === 'government' ? hit : undefined, room = String(m.location?.room ?? '').replace(/^-+$/, '').trim();
  const committee = m.committees?.[0]?.name, kind = String(m.type ?? 'Meeting');
  const chamber = /senate/i.test(m.chamber ?? '') ? 'senate' : 'house';
  const video = m.videos?.find((x) => /congress\.gov/.test(x.url ?? ''))?.url;
  return {
    id: `congress-hearings:${chamber}:${m.eventId}`, kind: 'public-meeting', source: 'congress-hearings',
    title, detail: [committee, kind, /rescheduled/i.test(status) ? 'rescheduled' : '', room ? `Room ${room}` : ''].filter(Boolean).join(' · '),
    place: v?.name ?? where, lat: v?.lat, lon: v?.lon, t: ts(m.updateDate) ?? start, start, end: start + 2 * H,
    severity: /closed/i.test(kind) ? 0 : 1, basis: 'scheduled',
    url: video ?? `https://www.congress.gov/committee-schedule`,
    expires: start + 12 * H, props: { venue: v?.key, chamber: chamber === 'senate' ? 'Senate' : 'House', committee, room: room || undefined, type: kind },
  };
}

export default defineAdapter({
  id: 'congress-hearings', intervalMs: 30 * 60e3, staleAfterMs: 6 * H, requires: ['CONGRESS_API_KEY'], heavy: true,
  async poll(ctx: AdapterContext) {
    const key = ctx.secret('CONGRESS_API_KEY')!, headers = { 'X-Api-Key': key }, now = Date.now(), c = congressOf(now);
    // Meetings updated in the last three weeks cover everything scheduled for the coming week, and their reschedules.
    const from = new Date(now - 21 * DAY).toISOString().slice(0, 19) + 'Z', to = new Date(now + DAY).toISOString().slice(0, 19) + 'Z';
    const list: { chamber?: string; eventId?: string | number; updateDate?: string }[] = [];
    for (let offset = 0; offset < 1000; offset += 250) {
      const d = await ctx.json<{ committeeMeetings?: typeof list; pagination?: { next?: string } }>(`${API}/committee-meeting/${c}?format=json&limit=250&offset=${offset}&fromDateTime=${from}&toDateTime=${to}`, { headers, timeoutMs: 45000 });
      list.push(...(d.committeeMeetings ?? []));
      if (!d.pagination?.next) break;
    }
    const out: CityEvent[] = []; let fetched = 0;
    for (const m of list) {
      const chamber = String(m.chamber ?? '').toLowerCase(), id = String(m.eventId ?? '');
      if (!id || !/^(house|senate|nochamber)$/.test(chamber)) continue;
      const ck = `m:${chamber}:${id}`, kept = ctx.cacheGet<{ u?: string; m: Meeting }>(ck);
      let meeting = kept?.u === m.updateDate ? kept?.m : undefined;
      if (!meeting && fetched < 200) {
        if (ctx.signal.aborted) break;
        try {
          meeting = (await ctx.json<{ committeeMeeting?: Meeting }>(`${API}/committee-meeting/${c}/${chamber}/${id}?format=json`, { headers })).committeeMeeting;
          fetched++;
          // Kept small: what the map shows, not the witness list or documents.
          if (meeting) { const { eventId, chamber: ch, date, meetingStatus, type, title, location, committees, videos, updateDate } = meeting; meeting = { eventId, chamber: ch, date, meetingStatus, type, title, location, committees: committees?.slice(0, 1).map((x) => ({ name: x.name })), videos: videos?.map((x) => ({ url: x.url })), updateDate }; ctx.cacheSet(ck, { u: m.updateDate, m: meeting }, 30 * DAY); }
        } catch (e: any) { if (e?.status === 429) throw e; continue; }
      }
      const ev = meeting && toEvent(meeting, now); if (ev) out.push(ev);
    }
    if (fetched) ctx.log(`${list.length} meetings listed, ${fetched} details fetched, ${out.length} on the map`);
    ctx.setEvents(out.sort((a, b) => a.start! - b.start!).slice(0, 150));
  },
});
