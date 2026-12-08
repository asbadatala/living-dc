/** Absolute site origin for og:url, canonical, and the link-preview image. A path like "/" is not a URL. */
export function pageOrigin(publicUrl: string, hostHeader: string | undefined, forwardedHost: string | undefined, forwardedProto: string | undefined, trustForwarded: boolean): string {
  const set = publicUrl.trim().replace(/\/+$/, '');
  if (/^https?:\/\/[^/\s]+/i.test(set)) return set;
  const raw = (trustForwarded ? forwardedHost || hostHeader : hostHeader) ?? '';
  const host = raw.split(',')[0].trim();
  if (!/^[\w.-]+(?::\d+)?$/.test(host) || host.length > 253) return 'http://127.0.0.1';
  let proto = 'http';
  if (trustForwarded) {
    const p = (forwardedProto ?? '').split(',')[0].trim().toLowerCase();
    if (p === 'https' || p === 'http') proto = p;
  }
  return `${proto}://${host}`;
}
