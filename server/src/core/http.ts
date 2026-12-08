import { HttpError, type FetchOpts } from './adapter.ts';

/** Deliberately generic: no project, operator or contact. Operators may set their own identity with USER_AGENT. */
export const userAgent = () => process.env.USER_AGENT || 'open-data-client/1.0';
interface Cached { etag?: string; modified?: string; body: Buffer; /** epoch ms; skip the network until then */ freshUntil?: number }

/** Conditional-request aware fetcher, one per adapter. Honors Cache-Control max-age and backs off on 429/503. */
export class Http {
  private cache = new Map<string, Cached>();
  lastLatency = 0;
  constructor(private signal: AbortSignal) {}

  async buffer(url: string, o: FetchOpts = {}, attempt = 0): Promise<Buffer> {
    const t0 = performance.now(), key = url + '\n' + (o.body ?? ''), hit = this.cache.get(key);
    // A fresh cached body is the answer. This is what keeps a 429 from being asked again every poll.
    if (hit?.freshUntil && Date.now() < hit.freshUntil && attempt === 0) { this.lastLatency = 0; return hit.body; }
    const headers: Record<string, string> = { 'user-agent': userAgent(), accept: '*/*', ...o.headers };
    if (hit?.etag) headers['if-none-match'] = hit.etag;
    if (hit?.modified) headers['if-modified-since'] = hit.modified;
    const res = await fetch(url, {
      method: o.method ?? (o.body ? 'POST' : 'GET'), body: o.body, headers, redirect: 'follow',
      signal: AbortSignal.any([this.signal, AbortSignal.timeout(o.timeoutMs ?? 20000)]),
    });
    if (res.status === 304 && hit) { this.lastLatency = performance.now() - t0; await res.body?.cancel(); return hit.body; }
    if (!res.ok) {
      const ra = res.headers.get('retry-after');
      const ms = ra ? (/^\d+$/.test(ra) ? +ra * 1000 : Date.parse(ra) - Date.now()) : undefined;
      const retryable = res.status === 429 || res.status === 503;
      if (retryable && attempt < 3 && !this.signal.aborted) {
        await res.body?.cancel().catch(() => {});
        const wait = Math.min(Math.max(ms && ms > 0 ? ms : 250 * 2 ** attempt, 200), 8000);
        await new Promise<void>((resolve, reject) => {
          const t = setTimeout(resolve, wait);
          const stop = () => { clearTimeout(t); reject(this.signal.reason ?? new Error('aborted')); };
          if (this.signal.aborted) stop(); else this.signal.addEventListener('abort', stop, { once: true });
        });
        return this.buffer(url, o, attempt + 1);
      }
      const detail = await res.text().catch(() => '');
      // A rate limit or an outage with a previous body: keep the city on the last good reading, and do not ask again until the pause is over.
      if (hit && (retryable || res.status >= 500)) {
        this.lastLatency = performance.now() - t0;
        const pause = Math.min(Math.max(ms && ms > 0 ? ms : 15 * 60e3, 15e3), 30 * 60e3);
        hit.freshUntil = Math.max(hit.freshUntil ?? 0, Date.now() + pause);
        return hit.body;
      }
      throw new HttpError(res.status, url, ms && ms > 0 ? ms : undefined, detail);
    }
    const max = o.maxBytes ?? 30e6, chunks: Uint8Array[] = []; let n = 0;
    // 204 and 205 carry no body at all; that is an empty answer, not a failure
    if (res.body) for await (const c of res.body as any) { n += c.length; if (n > max) throw new Error(`response over ${max} bytes from ${new URL(url).host}`); chunks.push(c); }
    const body = Buffer.concat(chunks);
    this.lastLatency = performance.now() - t0;
    const etag = res.headers.get('etag') ?? undefined, modified = res.headers.get('last-modified') ?? undefined;
    const cc = res.headers.get('cache-control') ?? '';
    const maxAge = /(?:^|,)\s*max-age=(\d+)/i.exec(cc);
    const storable = !/(?:^|,)\s*(?:no-store|no-cache|private)\b/i.test(cc);
    const freshUntil = storable && maxAge && +maxAge[1] > 0 ? Date.now() + +maxAge[1] * 1000 : undefined;
    if ((etag || modified || freshUntil) && body.length < 4e6 && storable) {
      this.cache.set(key, { etag, modified, body, freshUntil });
      if (this.cache.size > 40) this.cache.delete(this.cache.keys().next().value!);
    }
    return body;
  }
  async text(url: string, o?: FetchOpts) { return (await this.buffer(url, o)).toString('utf8'); }
  async json<T>(url: string, o?: FetchOpts): Promise<T> {
    const s = await this.text(url, o);
    try { return JSON.parse(s); } catch { throw new Error(`not JSON from ${new URL(url).host}: ${s.slice(0, 80).replace(/\s+/g, ' ')}`); }
  }
}
