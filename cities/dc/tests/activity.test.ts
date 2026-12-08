import { describe, expect, it } from 'vitest';
import { Intelligence } from '../../../server/src/intel/engine.ts';
import { Store } from '../../../server/src/core/store.ts';
import type { Entity } from '../../../shared/model.ts';
import { RULES, resetStandingLines } from '../rules.ts';

describe('city activity', () => {
  const now = Date.now();
  const plane = (id: string, lat: number, lon: number, type: string, typeName: string, from?: string): Entity => ({
    id, kind: 'aircraft', source: 'adsb', label: typeName, lat, lon, alt: 900, t: now, basis: 'observed',
    props: { type, typeName, from, onGround: false, vr: 0 },
  });
  const run = (list: Entity[], env: { key: string; value: unknown }[] = []) => {
    resetStandingLines();
    const s = new Store();
    for (const e of env) s.setEnv({ key: e.key, value: e.value, t: now, source: e.key, basis: 'observed' });
    for (const e of list) s.putEntity(e);
    new Intelligence(s, null, RULES).tick(now);
    return [...s.observations.values()];
  };

  it('calls a plane near Reagan or Dulles only when it really is', () => {
    const o = run([
      plane('dca', 38.852, -77.04, 'A388', 'Airbus A380', 'London (LHR)'),
      plane('iad', 38.953, -77.456, 'B744', 'Boeing 747-400'),
      plane('far', 38.76, -77.46, 'B77W', 'Boeing 777-300ER'),
      plane('routine', 38.852, -77.04, 'B738', 'Boeing 737-800'),
    ]);
    const text = o.map((x) => x.text);
    expect(text.some((t) => /Airbus A380/.test(t) && /near Reagan National/.test(t))).toBe(true);
    expect(text.some((t) => /747/.test(t) && /near Dulles/.test(t))).toBe(true);
    expect(text.some((t) => /777/.test(t) && /near Reagan|near Dulles/.test(t))).toBe(false);
    expect(text.some((t) => /777/.test(t) && /km /.test(t))).toBe(true);
    expect(text.some((t) => /737/.test(t))).toBe(false);
  });

  it('collapses the far aircraft so tide and river stay in the feed', () => {
    const far = [
      [38.76, -77.46, 'B77W', 'Boeing 777-300ER'],
      [39.11, -77.36, 'A388', 'Airbus A380'],
      [39.2, -76.7, 'B744', 'Boeing 747-400'],
      [38.7, -76.7, 'C172', 'Cessna 172'],
      [39.05, -77.3, 'B789', 'Boeing 787-9'],
      [38.65, -77.2, 'A359', 'Airbus A350-900'],
    ] as const;
    const o = run(
      far.map((p, i) => plane('u' + i, p[0], p[1], p[2], p[3])),
      [
        { key: 'tide', value: { levelM: 0.42, trend: 'falling', surgeM: 0.02 } },
        { key: 'river', value: { flowM3s: 180 } },
      ],
    );
    const air = o.filter((x) => x.kind === 'air' && x.id !== 'rwy:x');
    expect(air.length).toBe(1);
    expect(air[0].text).toMatch(/aircraft are low around Washington/);
    expect(air[0].text).not.toMatch(/near Reagan|near Dulles/);
    expect(air[0].text).toMatch(/\d+ km /);
    expect(o.some((x) => x.id === 'tide-trend')).toBe(true);
    expect(o.some((x) => x.id === 'river-flow')).toBe(true);
    expect(air[0].lat).toBeCloseTo(38.8895, 3);
  });

  it('posts tide, flow and bikeshare only when the value changes, and does not refresh the time cap', () => {
    resetStandingLines();
    const s = new Store();
    const now = Date.now();
    s.setEnv({ key: 'tide', value: { levelM: 0.42, trend: 'falling', surgeM: 0.02 }, t: now, source: 'tide', basis: 'observed' });
    s.setEnv({ key: 'river', value: { flowM3s: 184 }, t: now, source: 'river', basis: 'observed' });
    const bikes: Entity[] = [];
    for (let i = 0; i < 40; i++) bikes.push({ id: 'b' + i, kind: 'bikeshare', source: 'capital-bikeshare', label: 'dock', lat: 38.9, lon: -77.03, t: now, basis: 'observed', props: { bikes: i < 8 ? 0 : 4, capacity: 12 } });
    for (const e of bikes) s.putEntity(e);
    const intel = new Intelligence(s, null, RULES);
    intel.tick(now);
    const tide = s.observations.get('tide-trend')!, flow = s.observations.get('river-flow')!, dock = s.observations.get('bikes-empty')!;
    expect(tide.text).toMatch(/falling/);
    expect(tide.text).toMatch(/0\.40 m/);
    expect(flow.text).toMatch(/180 m/);
    expect(dock.text).toMatch(/^8 Capital Bikeshare/);
    const tideExp = tide.expires, flowExp = flow.expires, dockExp = dock.expires;
    intel.tick(now + 5000);
    expect(s.observations.get('tide-trend')!.expires).toBe(tideExp);
    expect(s.observations.get('river-flow')!.expires).toBe(flowExp);
    expect(s.observations.get('bikes-empty')!.expires).toBe(dockExp);
    expect(s.observations.get('tide-trend')!.text).toBe(tide.text);
    s.setEnv({ key: 'tide', value: { levelM: 0.62, trend: 'rising', surgeM: 0.02 }, t: now + 5000, source: 'tide', basis: 'observed' });
    s.setEnv({ key: 'river', value: { flowM3s: 240 }, t: now + 5000, source: 'river', basis: 'observed' });
    intel.tick(now + 6000);
    expect(s.observations.get('tide-trend')!.text).toMatch(/rising/);
    expect(s.observations.get('tide-trend')!.expires).toBe(now + 6000 + 45 * 60e3);
    expect(s.observations.get('river-flow')!.text).toMatch(/240 m/);
    expect(s.observations.get('river-flow')!.expires).toBeGreaterThan(flowExp!);
  });
});
