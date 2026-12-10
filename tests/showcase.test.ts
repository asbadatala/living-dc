import { readFileSync } from 'fs';
import { join } from 'path';
import { describe, expect, it } from 'vitest';
import { mixPose, pickRide } from '../web/src/ui/showcase.ts';
import { check } from '../shared/city.ts';

const track = (id: string, kind: string, x: number, z: number, e: Record<string, unknown> = {}, u = 0) => ({ e: { id, label: id, props: {}, ...e }, kind, x, z, y: 0, hd: 0, u }) as any;

describe('tour: picking a real vehicle', () => {
  const tracks = [
    track('far-plane', 'aircraft', 30000, 0, { alt: 600, speed: 70 }),
    track('parked', 'aircraft', 100, 100, { alt: 0, speed: 0 }),
    track('landing', 'aircraft', 900, 1200, { alt: 400, speed: 72 }),
    track('cruise', 'aircraft', 300, 300, { alt: 9000, speed: 230 }),
    track('tunnel', 'subway', 50, 50, {}, 1),
    track('bridge', 'subway', 400, 400),
  ];
  it('takes the nearest one that fits the rule', () => {
    expect(pickRide(tracks, { title: '', text: '', seconds: 10, ride: true, kinds: ['aircraft'], near: [0, 0], within: 14000, minAlt: 60, maxAlt: 1500, minSpeed: 40 })?.e.id).toBe('landing');
  });
  it('skips trains in a tunnel when the step wants the surface', () => {
    expect(pickRide(tracks, { title: '', text: '', seconds: 10, ride: true, kinds: ['subway'], near: [0, 0], surface: true })?.e.id).toBe('bridge');
  });
  it('returns null, never a made-up vehicle, when nothing fits', () => {
    expect(pickRide(tracks, { title: '', text: '', seconds: 10, ride: true, kinds: ['ferry'] })).toBeNull();
  });
});

describe('tour: camera blend', () => {
  const a = { x: 0, z: 0, dist: 1000, az: 350, tilt: 30 }, b = { x: 0, z: 0, dist: 4000, az: 10, tilt: 20 };
  it('ends exactly on the target and turns the short way round', () => {
    const e = mixPose(a, b, 1); expect(e.dist).toBeCloseTo(4000, 6); expect(e.az).toBeCloseTo(370, 6); expect(e.tilt).toBe(20);
    expect(mixPose(a, b, 0.5).az).toBeCloseTo(360, 5);
  });
  it('lifts the camera on a long hop', () => {
    const far = { ...b, x: 20000, dist: 1000 };
    expect(mixPose({ ...a }, far, 0.5).dist).toBeGreaterThan(5000);
  });
});

describe('tour config', () => {
  const base = JSON.parse(readFileSync(join(process.cwd(), 'cities/dc/city.json'), 'utf8'));
  it('accepts the DC tour, and every DC landmark step names a real model', () => {
    const c = check(base, 'dc'); expect(c.showcase!.steps.length).toBeGreaterThan(5);
  });
  const step = (o: object) => ({ title: 'T', text: 't', seconds: 8, ...o });
  it('refuses a step with no move or two moves', () => {
    expect(() => check({ ...base, showcase: { steps: [step({})] } }, 'dc')).toThrow(/exactly one/);
    expect(() => check({ ...base, showcase: { steps: [step({ pose: {}, orbit: [0, 0] })] } }, 'dc')).toThrow(/exactly one/);
  });
  it('refuses a landmark that is not a model', () => {
    expect(() => check({ ...base, showcase: { steps: [step({ pose: {}, landmark: 'Nope' })] } }, 'dc')).toThrow(/not in "models"/);
  });
});
