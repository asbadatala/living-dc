import { defineAdapter, plain, ts, xmlAll, xmlText, type AdapterContext } from '../../../../server/src/core/adapter.ts';
import type { CityEvent } from '../../../../shared/model.ts';

/**
 * DC news headlines from the publishers' own RSS feeds: headline and link only, no excerpts, no images, no article text.
 * They carry no place, so they appear in the city activity feed and the neighbourhood layer's list, not as map pins.
 * Feeds that refuse automated readers (Axios DC and Greater Greater Washington answered 403) are left out, not worked around.
 */
export const FEEDS: [id: string, url: string, who: string, min: number][] = [
  ['wtop-local', 'https://wtop.com/local/feed/', 'WTOP', 20],
  ['wamu-news', 'https://wamu.org/feed/', 'WAMU', 30],
  ['city-paper', 'https://washingtoncitypaper.com/feed/?partner-feed=public', 'Washington City Paper', 30],
  ['washingtonian', 'https://washingtonian.com/feed/', 'Washingtonian', 30],
  ['the-51st', 'https://51st.news/rss/', 'The 51st', 30],
  ['dc-line', 'https://thedcline.org/feed/', 'The DC Line', 60],
  ['popville', 'https://www.popville.com/feed/', 'PoPville', 30],
];
/** Headlines about private tragedies, crimes and police matters are not map material (the same rule as Boston, a little wider). */
export const SKIP = /murder|homicide|shot|shooting|gunfire|gunman|stab|rape|sexual|assault|killed|kills|dies|died|dead|death|fatal|suicide|missing|overdose|arrest|charged|indict|sentenced|convicted|arraign|robb|carjack|burglar|victim|obituar|police say|crash victim/i;

/** Advertising the publishers tag as such (City Paper's betting guides, PoPville's sponsored posts) is not news. */
export const PAID = /^(sponsored|betting|exclude|partner content|paid post|advertorial)$/i;
const AD = /sportsbook|bonus code|promo code|\bodds\b|car review|\bbetmgm\b|fanduel|draftkings/i;

/** RSS items as headline events, newest first. */
export function parseNews(xml: string, id: string, who: string, now = Date.now(), days = 2): CityEvent[] {
  const out: CityEvent[] = [];
  for (const { inner: x } of xmlAll(xml, 'item')) {
    const t = ts(xmlText(x, 'pubDate')), title = plain(plain(xmlText(x, 'title')), 140), link = xmlText(x, 'link').trim();
    const cats = xmlAll(x, 'category').map((c) => plain(c.inner.replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, '$1'), 60));
    if (!t || !title || !/^https?:\/\//.test(link) || SKIP.test(title) || AD.test(title) || cats.some((c) => PAID.test(c))) continue;
    if (now - t > days * 86400e3 || t > now + 3600e3) continue;
    out.push({ id: `${id}:${link.replace(/^https?:\/\/[^/]+\//, '').replace(/[?#].*/, '').slice(-80)}`, kind: 'news', source: id, title, detail: who, t, severity: 0, basis: 'observed', url: link, expires: t + (days + 1) * 86400e3, props: {} });
  }
  return out.sort((a, b) => b.t - a.t);
}

export default FEEDS.map(([id, url, who, min]) => defineAdapter({
  id,
  intervalMs: min * 60e3,
  async poll(ctx: AdapterContext) {
    ctx.setEvents(parseNews(await ctx.text(url), id, who).slice(0, 30));
  },
}));
