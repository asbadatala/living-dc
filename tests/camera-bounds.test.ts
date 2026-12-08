import { describe, expect, it } from 'vitest';
import { CITY } from '../shared/city.ts';
import { MIN_DIST, TOUCH_FLING, TOUCH_PAN, cityFrame, containFocus, frameActivity, gestureStep, maxDist, onCity } from '../web/src/engine/camera.ts';

describe('camera stays on the city', () => {
  it('shares one closest distance, the wheel stop, with snaps', () => {
    expect(MIN_DIST).toBe(220);
    expect(containFocus(0, 0, 40, 42, 0, 1.5).dist).toBe(MIN_DIST);
  });

  it('will not zoom out into the gray', () => {
    const far = maxDist(42, 1.6, 0);
    expect(far).toBeGreaterThan(MIN_DIST);
    expect(far).toBeLessThan(80_000);
    const pulled = containFocus(0, 0, 130_000, 26, 248, 1.6);
    expect(pulled.dist).toBeGreaterThan(MIN_DIST);
    expect(pulled.dist).toBeLessThan(80_000);
  });

  it('keeps the opening view, and pulls a drag back inside the city', () => {
    for (const view of [CITY.view.open, CITY.view.openPhone ?? CITY.view.open]) {
      const kept = containFocus(view.x, view.z, view.dist, view.tilt, view.az, 1.6);
      expect(kept.dist).toBe(view.dist);
      expect(kept.x).toBeCloseTo(view.x, 3);
      expect(kept.z).toBeCloseTo(view.z, 3);
    }
    const box = cityFrame();
    const dragged = containFocus(-80_000, 80_000, 4800, 28, 40, 1.6);
    expect(dragged.x).toBeGreaterThan(box.minX);
    expect(dragged.x).toBeLessThan(box.maxX);
    expect(dragged.z).toBeGreaterThan(box.minZ);
    expect(dragged.z).toBeLessThan(box.maxZ);
  });

  it('lets a saved whole-city view fill the frame without leaving it', () => {
    const whole = CITY.places?.find(([name]) => name === 'Whole city')?.[1];
    if (whole?.x == null || whole.z == null || whole.dist == null || whole.tilt == null) throw new Error('the city has no whole-city view');
    const framed = containFocus(whole.x, whole.z, whole.dist, whole.tilt, whole.az ?? 0, 1.6);
    expect(framed.dist).toBeGreaterThanOrEqual(MIN_DIST);
    expect(framed.dist).toBeLessThanOrEqual(whole.dist);
    expect(framed.dist).toBeLessThan(80_000);
  });

  it('frames an activity past the tiles above the city, and stays close when the target is on it', () => {
    const box = cityFrame(), aspect = 1.6, from = { ...CITY.view.open };
    const cx = (box.minX + box.maxX) / 2, cz = (box.minZ + box.maxZ) / 2;
    const away = (x: number, z: number) => Math.hypot(x - cx, z - cz);
    for (const [x, z] of [[box.minX - 40000, cz], [box.maxX + 40000, cz], [cx, box.minZ - 40000], [cx, box.maxZ + 50000]]) {
      const bug = containFocus(x, z, 2600, from.tilt, from.az, aspect);
      const framed = frameActivity(x, z, from, aspect, 2600);
      expect(onCity(framed.x!, framed.z!)).toBe(true);
      expect(framed.dist!).toBeGreaterThan(4000);
      expect(framed.dist!).toBeGreaterThan(bug.dist);
      expect(away(framed.x!, framed.z!)).toBeLessThan(away(bug.x, bug.z));
      const kept = containFocus(framed.x!, framed.z!, framed.dist!, framed.tilt ?? from.tilt, framed.az ?? from.az, aspect);
      expect(kept.x).toBeCloseTo(framed.x!, 0);
      expect(kept.z).toBeCloseTo(framed.z!, 0);
    }
    const here = frameActivity(cx, cz, from, aspect, 2600);
    expect(here.dist!).toBeLessThanOrEqual(2600);
    expect(away(here.x!, here.z!)).toBeLessThan(50);
    expect(here.az).toBeUndefined();
  });

  it('does not zoom on a twist, and a pinch no longer multiplies one to one', () => {
    const twist = gestureStep(160, 168, 0.2, 0.9);
    expect(twist.zoom).toBe(1);
    expect(Math.abs(twist.turn)).toBeGreaterThan(20);
    // fingers 40px apart opening to 200px is a five-times pinch; the distance should not drop by five
    const pinch = gestureStep(40, 200, 0, 0.02);
    expect(pinch.zoom).toBeGreaterThan(0.4);
    expect(pinch.zoom).toBeLessThan(0.75);
    expect(TOUCH_PAN).toBeLessThan(0.5);
    expect(TOUCH_FLING).toBeLessThan(4);
  });
});
