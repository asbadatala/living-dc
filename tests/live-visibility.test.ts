import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Live } from '../web/src/live/store.ts';

/** A stand-in for the browser: an EventSource that records what was opened and closed, and a document whose visibility a test can flip. */
class FakeSource {
  static all: FakeSource[] = [];
  closed = false; onerror: (() => void) | null = null;
  constructor(public url: string) { FakeSource.all.push(this); }
  addEventListener() {}
  close() { this.closed = true; }
}
const open = () => FakeSource.all.filter((s) => !s.closed);
let vis: 'visible' | 'hidden' = 'visible';
const handlers: (() => void)[] = [];
const flip = (v: typeof vis) => { vis = v; handlers.forEach((f) => f()); };

beforeEach(() => {
  FakeSource.all = []; handlers.length = 0; vis = 'visible';
  vi.stubGlobal('EventSource', FakeSource);
  vi.stubGlobal('document', { get visibilityState() { return vis; }, addEventListener: (k: string, f: () => void) => { if (k === 'visibilitychange') handlers.push(f); } });
  vi.useFakeTimers();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('the live stream and a hidden tab', () => {
  it('connects when visible, closes when hidden, reconnects when visible again', () => {
    const live = new Live(); live.start();
    expect(open()).toHaveLength(1);
    flip('hidden');
    expect(open()).toHaveLength(0);
    expect(live.connected).toBe(false);
    flip('visible');
    expect(open()).toHaveLength(1);
    expect(FakeSource.all).toHaveLength(2);
  });

  it('does not connect from a tab that opens hidden, and connects once it is shown', () => {
    vis = 'hidden';
    const live = new Live(); live.start();
    expect(FakeSource.all).toHaveLength(0);
    flip('visible');
    expect(open()).toHaveLength(1);
  });

  it('an error retry that fires while hidden stays closed', () => {
    const live = new Live(); live.start();
    FakeSource.all[0].onerror!();
    flip('hidden');
    vi.advanceTimersByTime(60_000);
    expect(open()).toHaveLength(0);
  });

  it('an error retry after the tab already reconnected does not open a second stream', () => {
    const live = new Live(); live.start();
    FakeSource.all[0].onerror!();
    flip('hidden'); flip('visible');
    expect(open()).toHaveLength(1);
    vi.advanceTimersByTime(60_000);
    expect(open()).toHaveLength(1);
  });
});
