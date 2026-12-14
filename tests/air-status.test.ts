import { describe, expect, it } from 'vitest';
import { nasAirports, nasEvents } from '../server/src/adapters/air/faa.ts';
import { ceilingFt, flightCategory, visMiles } from '../server/src/adapters/air/_metar.ts';

// hand-written in the shape nasstatus.faa.gov/api/airport-status-information serves: a ground delay at IAD, a departure delay at DCA, nothing at BWI
const NAS = `<AIRPORT_STATUS_INFORMATION><Update_Time>Sat Dec 20 21:14:05 2026 GMT</Update_Time>
<Delay_type><Name>Ground Delay Programs</Name><Ground_Delay_List><Ground_Delay><ARPT>IAD</ARPT><Reason>WX:Low Ceilings</Reason><Avg>1 hour and 12 minutes</Avg><Max>2 hours and 3 minutes</Max></Ground_Delay>
<Ground_Delay><ARPT>SFO</ARPT><Reason>WX:Wind</Reason><Avg>45 minutes</Avg><Max>1 hour</Max></Ground_Delay></Ground_Delay_List></Delay_type>
<Delay_type><Name>General Arrival/Departure Delay Info</Name><Arrival_Departure_Delay_List><Delay><ARPT>DCA</ARPT><Reason>VOL:Volume</Reason><Arrival_Departure Type="Departure"><Min>16 minutes</Min><Max>30 minutes</Max><Trend>Increasing</Trend></Arrival_Departure></Delay></Arrival_Departure_Delay_List></Delay_type>
</AIRPORT_STATUS_INFORMATION>`;
const LIST = [{ iata: 'DCA', name: 'Reagan National' }, { iata: 'IAD', name: 'Dulles' }, { iata: 'BWI', name: 'BWI Marshall' }];

describe('FAA status for several airports', () => {
  it('reads each airport, worst item first in its state', () => {
    const [dca, iad, bwi] = nasAirports(NAS, LIST);
    expect(iad).toMatchObject({ iata: 'IAD', name: 'Dulles', status: 'ground-delay' });
    expect(iad.items).toHaveLength(1); expect(iad.items[0].minutes).toBe(72); expect(iad.items[0].title).toMatch(/^Dulles: ground delay program/);
    expect(dca).toMatchObject({ status: 'delays' }); expect(dca.items[0].minutes).toBe(30);
    expect(bwi).toEqual({ iata: 'BWI', name: 'BWI Marshall', status: 'normal', items: [] });
  });
  it('ranks a closure over a ground stop over a ground delay', () => {
    const x = NAS.replace('</AIRPORT_STATUS_INFORMATION>', '<Program><ARPT>IAD</ARPT><Reason>WX:Thunderstorms</Reason><End_Time>2200 UTC</End_Time></Program></AIRPORT_STATUS_INFORMATION>');
    expect(nasAirports(x, LIST)[1].status).toBe('ground-stop');
    const y = x.replace('</AIRPORT_STATUS_INFORMATION>', '<Airport><ARPT>IAD</ARPT><Reason>!IAD 12/001 IAD AD AP CLSD</Reason><Reopen>Dec 21 0400</Reopen></Airport></AIRPORT_STATUS_INFORMATION>');
    expect(nasAirports(y, LIST)[1].status).toBe('closed');
  });
  it('leaves the map pins for the main airport as they were', () => {
    const ev = nasEvents(NAS, 'DCA', 'Reagan National', { lat: 38.85, lon: -77.04 });
    expect(ev.map((e) => e.id)).toEqual(['faa-nas:DCA:departure']);
  });
});

describe('flight category', () => {
  it('follows the FAA thresholds', () => {
    expect(flightCategory(null, 10)).toBe('VFR');
    expect(flightCategory(3500, 6)).toBe('VFR');
    expect(flightCategory(3000, 10)).toBe('MVFR');
    expect(flightCategory(null, 5)).toBe('MVFR');
    expect(flightCategory(999, 10)).toBe('IFR');
    expect(flightCategory(5000, 2.5)).toBe('IFR');
    expect(flightCategory(400, 10)).toBe('LIFR');
    expect(flightCategory(null, 0.5)).toBe('LIFR');
    expect(flightCategory(null, null)).toBe('VFR');
  });
  it('reads visibility strings and the lowest ceiling', () => {
    expect([visMiles('10+'), visMiles('1/2'), visMiles('1 1/2'), visMiles('M1/4'), visMiles(3), visMiles(''), visMiles(null)]).toEqual([10, 0.5, 1.5, 0.25, 3, null, null]);
    expect(ceilingFt([{ cover: 'FEW', base: 800 }, { cover: 'OVC', base: 2500 }, { cover: 'BKN', base: 1200 }])).toBe(1200);
    expect(ceilingFt([{ cover: 'SCT', base: 900 }])).toBeNull();
    expect(ceilingFt([{ cover: 'VV', base: 200 }])).toBe(200);
  });
});
