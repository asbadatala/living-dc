import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CITY } from '../../../shared/city.ts';
import { ROOT } from '../../../server/src/core/load.ts';
import { LAYERS, layerOfEntity, layerOfEvent } from '../../../web/src/live/layers.ts';

const names = () => LAYERS.map((l) => l.name);
const ids = () => LAYERS.map((l) => l.id);

describe('DC layers panel', () => {
  it('renames the rows that stay, in the city file', () => {
    const text = JSON.parse(readFileSync(join(ROOT, 'cities/dc/city.json'), 'utf8')).text;
    expect(text.layers.rail).toBe('Metrorail and the DC Streetcar');
    expect(text.layers.bikes).toBe('Capital Bikeshare');
    expect(text.layers.sea).toBe('Boats on the rivers');
    expect(text.layers.buoys).toBe('Tide & river gauges');
    expect(text.groups['Harbor & sky']).toBe('Rivers & sky');
    expect(CITY.text?.layers?.bikes).toBe('Capital Bikeshare');
  });

  it('shows no Boston-only row', () => {
    const shown = names().join('\n');
    for (const gone of [
      'Subway & trolleys', 'Bluebikes', 'Commuter rail', 'Buses & shuttles', 'Ferries',
      'Groundwater', 'Harbor & sky', 'Buoys', 'Notices to mariners', 'Public webcams',
      'Closures & incidents', 'Street work', 'EV charging',
      'Bike & traffic counters', 'Internet & radio',
    ]) expect(shown).not.toContain(gone);
    expect(ids()).not.toContain('commuter');
    expect(ids()).not.toContain('groundwater');
    expect(ids()).not.toContain('marine');
  });

  it('offers road speeds, which the shared TomTom and HERE feeds fill once a key is set', () => {
    expect(names()).toContain('Observed road speeds');
  });

  it('keeps the rows that have a District or city-scoped source', () => {
    expect(names()).toEqual(expect.arrayContaining([
      'Metrorail and the DC Streetcar', 'ART, Fairfax Connector and Metrobus', 'Aircraft', 'Boats on the rivers',
      'Ambient traffic', 'Metrorail stations', 'Tide & river gauges', 'Sky & satellites',
      'Weather alerts', 'Precipitation radar', 'Capital Bikeshare', 'Injury crashes',
      '311 requests', 'Published safety reports', 'Wildlife sightings', 'Weather & environment sensors',
    ]));
    expect(LAYERS.find((l) => l.id === 'buoys')?.group).toBe('Rivers & sky');
    expect(LAYERS.find((l) => l.id === '311')?.note).toBe('by ward');
    expect(LAYERS.find((l) => l.id === 'bus')?.name).toBe('ART, Fairfax Connector and Metrobus');
    expect(layerOfEntity({ kind: 'bikeshare', source: 'capital-bikeshare' } as any)?.name).toBe('Capital Bikeshare');
    expect(layerOfEntity({ kind: 'gauge', source: 'tide-dc' } as any)?.name).toBe('Tide & river gauges');
    expect(layerOfEvent({ kind: 'weather-alert', source: 'nws-alerts' } as any)?.id).toBe('weatheralerts');
    // venues and their events: Ticketmaster and the NPS calendar fill them, the venue list draws the beams
    expect(ids()).toEqual(expect.arrayContaining(['sports', 'stage', 'culture', 'venues']));
    expect(layerOfEvent({ kind: 'sports', source: 'x' } as any)?.id).toBe('sports');
    expect(layerOfEvent({ kind: 'crash', source: 'dc-crash-counts' } as any)?.name).toBe('Injury crashes');
    // Congressional hearings, pinned to the Hill buildings; off until turned on, like other civic rows
    expect(layerOfEvent({ kind: 'public-meeting', source: 'congress-hearings' } as any)?.name).toBe('Hearings & public meetings');
    expect(LAYERS.find((l) => l.id === 'meetings')?.on).toBe(false);
    expect(layerOfEvent({ kind: 'news', source: 'court-scotus' } as any)?.name).toBe('Court rulings');
  });
});
