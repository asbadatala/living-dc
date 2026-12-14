import { readFileSync } from 'fs';
import { join } from 'path';
import { describe, expect, it } from 'vitest';
import { mixPose, pickRide, viaPose } from '../web/src/ui/showcase.ts';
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
  it('checks a waypoint and a selected entity', () => {
    expect(() => check({ ...base, showcase: { steps: [step({ orbit: [0, 0], via: { x: 1, z: 2 } })] } }, 'dc')).toThrow(/via needs a pose/);
    expect(() => check({ ...base, showcase: { steps: [step({ pose: {}, via: { x: 1, z: 2, at: 0.95 } })] } }, 'dc')).toThrow(/via needs/);
    expect(() => check({ ...base, showcase: { steps: [step({ pose: {}, select: 'not an id' })] } }, 'dc')).toThrow(/select is an entity id/);
    expect(() => check({ ...base, showcase: { steps: [step({ pose: {}, via: { x: 1, z: 2, at: 0.4 }, select: 'capital-bikeshare:abc-1' })] } }, 'dc')).not.toThrow();
  });
});

describe('tour: a flight past a landmark', () => {
  const a = { x: 0, z: 0, dist: 5000, az: 0, tilt: 30 }, v = { x: 100, z: 50, dist: 500, az: 300, tilt: 12 }, b = { x: 0, z: 900, dist: 800, az: 190, tilt: 24 };
  it('starts at the start, passes through the waypoint, and lands at the end', () => {
    expect(viaPose(a, v, b, 0, 0.45)).toMatchObject({ x: 0, z: 0 });
    const m = viaPose(a, v, b, 0.45, 0.45); expect(m.x).toBeCloseTo(100); expect(m.z).toBeCloseTo(50); expect(m.dist).toBeCloseTo(500);
    expect(viaPose(a, v, b, 1, 0.45)).toMatchObject({ x: 0, z: 900 });
  });
  it('has no jump at the waypoint', () => {
    const before = viaPose(a, v, b, 0.449, 0.45), after = viaPose(a, v, b, 0.451, 0.45);
    expect(Math.hypot(after.x - before.x, after.z - before.z)).toBeLessThan(2);
  });
  it('does not stop or snap round at the waypoint: speed and turn keep going through it', () => {
    const at = 0.5, h = 0.01, p = (k: number) => viaPose(a, v, b, k, at);
    const speed = (k: number) => Math.hypot(p(k + h).x - p(k).x, p(k + h).z - p(k).z) / h, turn = (k: number) => (p(k + h).az - p(k).az) / h;
    // a two-part path stopped dead at the waypoint and could reverse its turn there; one curve keeps moving
    expect(speed(at - h)).toBeGreaterThan(50); expect(speed(at)).toBeGreaterThan(50);
    expect(Math.sign(turn(at - 0.05))).toBe(Math.sign(turn(at + 0.05)));
  });
});

describe('tour: a demo train', () => {
  const base = JSON.parse(readFileSync(join(__dirname, '../cities/dc/city.json'), 'utf8'));
  const step = (o: Record<string, unknown>) => ({ title: 't', text: 'x', seconds: 5, ...o });
  it('needs a ride step and a run in metres', () => {
    expect(() => check({ ...base, showcase: { steps: [step({ pose: {}, demo: { route: 'Y', from: [0, 0], to: [1, 1] } })] } }, 'dc')).toThrow(/demo needs a ride/);
    expect(() => check({ ...base, showcase: { steps: [step({ ride: true, kinds: ['subway'], demo: { route: 'Y', from: [0, 0], to: ['a', 1] } })] } }, 'dc')).toThrow(/demo needs/);
    expect(() => check({ ...base, showcase: { steps: [step({ ride: true, kinds: ['subway'], demo: { route: 'Y', label: 'Yellow Line', from: [0, 0], to: [1, 1] } })] } }, 'dc')).not.toThrow();
  });
  it('the DC Metro step rides its demo train across the bridge', () => {
    const m = check(base, 'dc').showcase!.steps.find((s) => s.title === 'Metro, live data')!;
    expect(m.demo?.route).toBe('Y'); expect(m.ride).toBe(true);
  });
});
