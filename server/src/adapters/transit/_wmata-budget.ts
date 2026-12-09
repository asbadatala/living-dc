import { HttpError } from '../../core/adapter.ts';

/**
 * One process shares this across WMATA adapters (Metrorail and Metrobus).
 * 4 calls in any second and 36,000 in a UTC day stay under the commonly cited
 * free-tier ceiling of 10/s and 50,000/day, with room for a BusPositions poll.
 * The count is calls this process sends, not a client count.
 */
export const WMATA_PER_SEC = 4;
export const WMATA_PER_DAY = 36_000;

export class WmataBudget {
  private hits: number[] = [];
  private dayKey = '';
  day = 0;
  pausedUntil = 0;
  constructor(private now: () => number = Date.now) {}

  private roll(now: number) {
    const key = new Date(now).toISOString().slice(0, 10);
    if (key !== this.dayKey) { this.dayKey = key; this.day = 0; this.hits = []; }
  }

  /** Reserve n calls. They count only after commit. */
  reserve(n = 1, now = this.now()): { ok: true } | { ok: false; waitMs: number } {
    this.roll(now);
    if (n < 1) return { ok: true };
    if (now < this.pausedUntil) return { ok: false, waitMs: this.pausedUntil - now };
    if (this.day + n > WMATA_PER_DAY) return { ok: false, waitMs: 60_000 };
    const recent = this.hits.filter((t) => now - t < 1000);
    this.hits = recent;
    if (recent.length + n > WMATA_PER_SEC) return { ok: false, waitMs: Math.max(50, 1000 - (now - (recent[0] ?? now))) };
    return { ok: true };
  }

  commit(n = 1, now = this.now()) {
    this.roll(now);
    if (n < 1) return;
    this.day += n;
    for (let i = 0; i < n; i++) this.hits.push(now);
  }

  /** A shared pause after HTTP 429 or 503. The wait is clamped; the body is not kept. */
  backoff(waitMs: number, now = this.now()) {
    const w = Math.min(Math.max(waitMs > 0 ? waitMs : 15_000, 15_000), 15 * 60_000);
    this.pausedUntil = Math.max(this.pausedUntil, now + w);
    return w;
  }
}

export const wmataBudget = new WmataBudget();

/** A log line with the shared count and no request contents. */
export function wmataCallLog(day: number, extra?: string): string {
  return extra ? `WMATA calls today ${day} (${extra})` : `WMATA calls today ${day}`;
}

/**
 * Count n WMATA calls that are about to leave. Throws HTTP 429, with a wait and no body,
 * when the shared budget or a previous 429 says not yet.
 */
export function chargeWmata(n: number, url: string, budget: WmataBudget = wmataBudget): void {
  const gate = budget.reserve(n);
  if (!gate.ok) throw new HttpError(429, url, gate.waitMs);
  budget.commit(n);
}
