import { defineAdapter, plain, ts, xmlAll, xmlText } from '../../../../server/src/core/adapter.ts';
import type { CityEvent } from '../../../../shared/model.ts';
import { DAY, HOUR } from './_util.ts';

// ODIN power outages now live with the engine (server/src/adapters/civic/outages.ts), keyed off city.json "areas".
/** Boston Water and Sewer news: mains, shutdowns, flushing, hearings. */
const bwsc = defineAdapter({
  id: 'bwsc-news',
  intervalMs: 30 * 60e3,
  async poll(ctx) {
    const xml = await ctx.text('https://www.bwsc.org/rss.xml'), out: CityEvent[] = [];
    for (const { inner } of xmlAll(xml, 'item')) {
      const t = ts(xmlText(inner, 'pubDate')), title = plain(xmlText(inner, 'title'), 120); if (!t || Date.now() - t > 21 * DAY) continue;
      const urgent = /main break|water emergency|boil|discolored|shut ?off|shut ?down|sewer overflow|cso/i.test(title);
      out.push({ id: 'bwsc-news:' + xmlText(inner, 'guid').split(' ')[0], kind: urgent ? 'water-main' : /hearing|meeting/i.test(title) ? 'public-meeting' : 'public-works', source: 'bwsc-news', title,
        detail: 'Boston Water and Sewer Commission', t, severity: urgent ? 2 : 0, basis: 'scheduled', url: xmlText(inner, 'link'), expires: t + (urgent ? 2 : 21) * DAY, props: {} });
    }
    ctx.setEvents(out);
  },
});
export default bwsc;
