/**
 * Music spots for Living DC (see web/src/live/spots.ts). Bring the camera down over one and it lights up and plays,
 * streamed from the official YouTube uploads (nothing is stored in this repo):
 *
 * - The White House: "Hail to the Chief", "The President's Own" United States Marine Band.
 * - The Capitol: "My Country, 'Tis of Thee" ("let freedom ring"), "The President's Own" United States Marine Band.
 * - The Lincoln Memorial and the Reflecting Pool, where the Fourth of July fireworks go up: a red, white and blue show to
 *   Sousa's "The Stars and Stripes Forever", "The President's Own" United States Marine Band.
 * - The Virginia Tech Innovation Campus in Alexandria: "Enter Sandman", Metallica, the song Hokies jump to at Lane Stadium.
 */
import type { Engine } from '../../web/src/engine/engine.ts';
import { musicSpots, type Spot } from '../../web/src/live/spots.ts';

const SPOTS: Spot[] = [
  { label: 'The White House', song: 'Hail to the Chief', youtube: 'VFhgdZOP9Fk', lat: 38.8977, lon: -77.0365, radius: 450, far: 3000, colors: [0xdfe4f0, 0x3c3b6e], bpm: 100 },
  { label: 'The Capitol', song: "My Country, 'Tis of Thee", youtube: 'oha8hpoELho', lat: 38.8899, lon: -77.0091, radius: 550, far: 3200, colors: [0xd4af37, 0x3c3b6e], bpm: 72 },
  { label: 'Lincoln Memorial and the Reflecting Pool', song: 'Fourth of July • Stars and Stripes Forever', youtube: 'a-7XWhyvIpE', lat: 38.8894, lon: -77.0465, radius: 650, far: 3600, colors: [0xb22234, 0x3c3b6e], fireworks: [0xff3040, 0xffffff, 0x3f6cff], bpm: 120 },
  { label: 'Virginia Tech Innovation Campus', song: 'Enter Sandman', youtube: 'CD-E-LDc384', lat: 38.8358, lon: -77.0486, radius: 600, far: 3200, colors: [0x861f41, 0xe5751f], bpm: 123 },
];

export default function dc(en: Engine) { musicSpots(en, SPOTS); }
