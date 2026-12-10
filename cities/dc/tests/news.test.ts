import { describe, expect, it } from 'vitest';
import { FEEDS, parseNews } from '../adapters/culture/news.ts';
import { layerOfEvent } from '../../../web/src/live/layers.ts';

const NOW = Date.parse('2026-12-10T20:00:00Z');
const item = (title: string, o: { cats?: string[]; date?: string; link?: string; desc?: string } = {}) => `<item><title><![CDATA[${title}]]></title><link>${o.link ?? 'https://example.dc/news/' + encodeURIComponent(title.slice(0, 20))}</link><pubDate>${o.date ?? 'Thu, 10 Dec 2026 18:00:00 +0000'}</pubDate>${(o.cats ?? []).map((c) => `<category><![CDATA[${c}]]></category>`).join('')}<description><![CDATA[${o.desc ?? 'The full first paragraph of the story.'}]]></description></item>`;
const feed = (...items: string[]) => `<?xml version="1.0"?><rss><channel><title>Test</title>${items.join('')}</channel></rss>`;

describe('DC news headlines', () => {
  it('keeps the headline and link, credited, and nothing from the story', () => {
    const [e] = parseNews(feed(item('Golf course plan could close East Potomac Park for four years')), 'washingtonian', 'Washingtonian', NOW);
    expect(e.title).toBe('Golf course plan could close East Potomac Park for four years');
    expect(e.detail).toBe('Washingtonian');
    expect(e.kind).toBe('news');
    expect(e.url).toMatch(/^https:\/\/example\.dc\//);
    expect(JSON.stringify(e)).not.toContain('first paragraph');
    expect(e.lat).toBeUndefined();
  });

  it('leaves out crime and tragedy, and what the publisher tags as sponsored or betting', () => {
    const got = parseNews(feed(
      item('MPD Makes Arrest in 16th Street Shooting'),
      item('Man dies after crash on Benning Road'),
      item('BetMGM Bonus Code December 2026: Use WCP150', { cats: ['Betting', 'Exclude'] }),
      item('When Storms Roll In, We’re Working to Keep Your Power On.', { cats: ['Sponsored'] }),
      item('Fanatics Sportsbook Review 2026'),
      item('12 things to do in D.C. this weekend', { cats: ['Things to do'] }),
    ), 'x', 'X', NOW);
    expect(got.map((e) => e.title)).toEqual(['12 things to do in D.C. this weekend']);
  });

  it('keeps two days, newest first, and skips items without a web link', () => {
    const got = parseNews(feed(
      item('Older', { date: 'Mon, 07 Dec 2026 18:00:00 +0000' }),
      item('Morning', { date: 'Thu, 10 Dec 2026 12:00:00 +0000' }),
      item('Evening', { date: 'Thu, 10 Dec 2026 19:00:00 +0000' }),
      item('No link', { link: 'javascript:alert(1)' }),
    ), 'x', 'X', NOW);
    expect(got.map((e) => e.title)).toEqual(['Evening', 'Morning']);
  });

  it('reads the feeds it was checked against, each with its own id', () => {
    expect(FEEDS.map((f) => f[0])).toEqual(['wtop-local', 'wamu-news', 'city-paper', 'washingtonian', 'the-51st', 'dc-line', 'popville']);
    expect(FEEDS.every(([, u]) => u.startsWith('https://'))).toBe(true);
  });

  it('appears in DC under Local news & neighborhood', () => {
    expect(layerOfEvent({ kind: 'news', source: 'wtop-local' } as any)?.name).toBe('Local news & neighborhood');
  });
});
