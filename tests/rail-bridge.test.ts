import { describe, expect, it } from 'vitest';
import { railY, setBridges, TRACK_GAP } from '../web/src/live/fleet.ts';

describe('trains on a low river bridge', () => {
  it('ride the deck on a listed bridge, and the line height everywhere else', () => {
    setBridges([[0, 0, 1000, 0]]);
    expect(railY(12, 2, 500, 5)).toBe(6); // on the bridge: 4 m above the water below
    expect(railY(12, 2, 500, 200)).toBe(12); // off to the side: the line's own height
    expect(railY(12, 8, 1500, 0)).toBe(12); // past the end of the bridge
  });
  it('keeps the two directions on their own tracks, about 4 m apart', () => { expect(TRACK_GAP).toBeGreaterThan(3); expect(TRACK_GAP).toBeLessThan(5); });
});

describe('a train on a bridge whose deck is drawn beside the line', () => {
  it('is moved onto the deck, the same fraction along', async () => {
    const { onDeck, setBridges } = await import('../web/src/live/fleet.ts');
    // line from (0,0) to (1000,0); the deck runs 20 m to the side at one end and 10 m at the other
    setBridges([[0, 0, 1000, 0, 0, 20, 1000, 10]]);
    expect(onDeck(0, 0)).toEqual({ x: 0, z: 20 });
    expect(onDeck(500, 0)).toEqual({ x: 500, z: 15 });
    expect(onDeck(500, 2)).toEqual({ x: 500, z: 17 }); // a train on its own track keeps its offset
    expect(onDeck(500, 300)).toBeNull();
  });
});
