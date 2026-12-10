import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../../../server/src/core/load.ts';
import { parseRulings, toEvent } from '../adapters/civic/rulings.ts';
import { layerOfEvent } from '../../../web/src/live/layers.ts';

const xml = readFileSync(join(ROOT, 'cities/dc/tests/fixtures/courtlistener-cadc.xml'), 'utf8');
const NOW = Date.parse('2026-12-10T20:00:00Z');

describe('court rulings', () => {
  it('reads case name, date and link from the CourtListener Atom feed', () => {
    const r = parseRulings(xml, NOW);
    expect(r.map((x) => x.title)).toEqual(['Christopher Chandler v. Donald Berlin', 'Standard Wellness Utah, LLC v. DEA', 'United States v. Murali Venkata']);
    expect(r[0].url).toBe('https://www.courtlistener.com/opinion/11431241/christopher-chandler-v-donald-berlin/');
    expect(r[0].id).toBe('11431241');
    expect(new Date(r[1].t).toISOString().slice(0, 10)).toBe('2026-12-08');
  });

  it('never carries the opinion text from the summary', () => {
    const e = toEvent(parseRulings(xml, NOW)[1], 'cadc', 'D.C. Circuit', 'prettyman-courthouse');
    expect(JSON.stringify(e)).not.toMatch(/Petitioners|September Term|Original document/);
    expect(e.detail).toBe('Opinion · D.C. Circuit');
  });

  it('pins each court to its courthouse and puts it in the Court rulings layer', () => {
    const r = parseRulings(xml, NOW)[0];
    const sc = toEvent(r, 'scotus', 'Supreme Court', 'supreme-court'), cadc = toEvent(r, 'cadc', 'D.C. Circuit', 'prettyman-courthouse');
    expect(sc.props.venue).toBe('supreme-court'); expect(sc.lat).toBeCloseTo(38.8906, 3); expect(sc.severity).toBe(1);
    expect(cadc.props.venue).toBe('prettyman-courthouse'); expect(cadc.severity).toBe(0);
    expect(cadc.props.kick).toBe('Court ruling');
    expect(layerOfEvent(sc)?.id).toBe('courts');
    // other news stays with neighborhood events
    expect(layerOfEvent({ kind: 'news', source: 'wtop-local' } as any)?.id).not.toBe('courts');
  });

  it('keeps the last week only, and one entry per case per day', () => {
    expect(parseRulings(xml, NOW + 10 * 86400e3)).toEqual([]);
    const twice = xml.replace('</feed>', xml.slice(xml.indexOf('<entry>'), xml.indexOf('</entry>') + 8).replace('11431241', '11431242') + '</feed>');
    expect(parseRulings(twice, NOW)).toHaveLength(3);
  });

  it('skips entries without a CourtListener opinion link', () => {
    expect(parseRulings('<feed><entry><title>X v. Y</title><published>2026-12-10T00:00:00Z</published><link href="https://evil.example/opinion/1/x/" rel="alternate"/></entry></feed>', NOW)).toEqual([]);
  });
});
