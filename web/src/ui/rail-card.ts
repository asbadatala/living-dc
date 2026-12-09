/** Fields the shared vehicle card shows for a train that already follows a rail line. */

export interface RailCard {
  /** "Red Line", or "Not in service" */
  line: string;
  color: string;
  toward?: string;
  cars?: number;
  next?: string;
}

const CODE = /^[A-Za-z]{1,2}\d{2}$/;

function hex(v: unknown): string | undefined {
  return typeof v === 'string' && /^#[0-9a-f]{3,8}$/i.test(v) ? v : undefined;
}

/** A station name. A bare station code is never a name. */
export function placeName(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  const s = v.replace(/<[^>]*>/g, '').trim();
  if (!s || CODE.test(s)) return undefined;
  if (/^(NO|N\/A|NULL|NONE|NA)$/i.test(s)) return undefined;
  return s;
}

/** The train card. Null when these props are not a rail train. */
export function railCard(p: Record<string, unknown> | null | undefined): RailCard | null {
  if (!p || p.metro !== 'rail') return null;
  const color = hex(p.color) ?? '#919D9D';
  const cars = typeof p.cars === 'number' && p.cars > 0 && p.cars <= 16 ? Math.round(p.cars) : undefined;
  if (p.service === 'Not in service') return { line: 'Not in service', color, cars };
  const line = placeName(p.line);
  if (!line) return null;
  return { line, color, toward: placeName(p.to), cars, next: placeName(p.stop) };
}
