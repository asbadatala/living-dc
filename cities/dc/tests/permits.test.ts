import { describe, expect, it } from 'vitest';
import { FIELDS, WHERE, address, toEvent, work, type Row } from '../adapters/civic/permits.ts';
import { layerOfEvent } from '../../../web/src/live/layers.ts';

const NOW = Date.parse('2026-12-10T20:00:00Z');
const row = (o: Partial<Row> = {}): Row => ({
  PERMIT_ID: 'B2601234', ISSUE_DATE: Date.parse('2026-11-25T15:00:00Z'), PERMIT_SUBTYPE_NAME: 'ALTERATION AND REPAIR',
  DESC_OF_WORK: 'INTERIOR RENOVATION TO 7TH, 8TH & 9TH FLOORS FOR NEW OFFICE SPACE WITH CATERING PANTRIES.',
  FULL_ADDRESS: '1100 15TH ST NW, WASHINGTON, DC 20005', LATITUDE: 38.9046, LONGITUDE: -77.0344, WARD: '2', FEES_PAID: 231286, ...o,
});

describe('DC building permits', () => {
  it('never asks for the applicant or the owner', () => {
    expect(FIELDS).not.toContain('PERMIT_APPLICANT');
    expect(FIELDS).not.toContain('OWNER_NAME');
    expect(FIELDS.join(',')).not.toMatch(/APPLICANT|OWNER|CONTRACTOR/);
    expect(WHERE).toContain("PERMIT_TYPE_NAME = 'CONSTRUCTION'");
  });

  it('pins a large job with a readable title, work and fee', () => {
    const e = toEvent(row(), NOW)!;
    expect(e.title).toBe('Renovation at 1100 15th St NW');
    expect(e.detail).toBe('Interior renovation to 7th, 8th & 9th floors for new office space with catering pantries.');
    expect(e.place).toBe('1100 15th St NW, Ward 2');
    expect(e.kind).toBe('permit');
    expect(e.severity).toBe(1);
    expect(e.props.fees).toBe('$231,286');
    expect(layerOfEvent(e)?.id).toBe('dev');
  });

  it('calls new buildings and demolitions development', () => {
    expect(toEvent(row({ PERMIT_SUBTYPE_NAME: 'NEW BUILDING', DESC_OF_WORK: 'A new 5 story apartment building with 28 units and retail.' }), NOW)!.kind).toBe('development');
    expect(toEvent(row({ PERMIT_SUBTYPE_NAME: 'NEW BUILDING', DESC_OF_WORK: 'A new 5 story apartment building.' }), NOW)!.title).toBe('New building at 1100 15th St NW');
  });

  it('leaves private homes off the map', () => {
    for (const d of ['NEW CONSTRUCTION - SINGLE FAMILY DETACHED DWELLING, 2 STORIES', 'New four story single Family townhome, type Clarendon.', 'New one-story detached garage with recreational room', 'Remove existing backyard Deck'])
      expect(toEvent(row({ DESC_OF_WORK: d }), NOW)).toBeNull();
  });

  it('drops historic-district prefixes, contact details and shouting', () => {
    expect(work('HISTORIC SITE Level 2 Alteration of the existing Randall Recreation Center')).toBe('Level 2 Alteration of the existing Randall Recreation Center');
    expect(work('Historic (Chinatown District)  DEMOLITION OF AN EXISTING RESTAURANT')).toBe('Demolition of an existing restaurant');
    expect(work('Call 202-555-0142 or pm@builder.com with questions')).toBe('Call [phone] or [email] with questions');
    expect(work('x'.repeat(200)).length).toBeLessThanOrEqual(161);
  });

  it('formats an address without the city line', () => {
    expect(address('2200 PENNSYLVANIA AVE NW, WASHINGTON, DC 20037')).toBe('2200 Pennsylvania Ave NW');
    expect(address('820 SOUTH CAPITOL ST SW, WASHINGTON, DC')).toBe('820 South Capitol St SW');
    expect(address('1901 E ST SE')).toBe('1901 E St SE');
  });

  it('skips rows without a place, outside the map, or too old', () => {
    expect(toEvent(row({ LATITUDE: undefined }), NOW)).toBeNull();
    expect(toEvent(row({ LATITUDE: 40.7, LONGITUDE: -74 }), NOW)).toBeNull();
    expect(toEvent(row({ ISSUE_DATE: Date.parse('2026-09-01T00:00:00Z') }), NOW)).toBeNull();
  });
});
