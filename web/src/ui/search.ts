/** Token-boundary match. A query does not hit the middle of another word (DCA is not WDCA). */
export function scoreText(q: string, s: string): number {
  const t = s.toLowerCase();
  if (!q || !t) return 0;
  if (t === q) return 5;
  if (t.startsWith(q)) return 3;
  const tokens = t.split(/[^a-z0-9]+/).filter(Boolean);
  if (tokens[0] === q) return 3;
  if (tokens.includes(q)) return 2;
  if (q.length >= 3 && tokens.some((x) => x.startsWith(q))) return 1;
  return 0;
}

/** Score a name that may be several labels joined with semicolons. */
export function scoreName(q: string, name: string): number {
  const parts = name.split(/\s*;\s*/).map((s) => s.trim()).filter(Boolean);
  return Math.max(scoreText(q, name), ...parts.map((p) => scoreText(q, p)));
}

/** A long broadcast string becomes a short list, with a subtitle the caller can use. */
export function presentName(name: string): { n: string; s?: string } {
  const parts = name.split(/\s*;\s*/).map((s) => s.trim()).filter(Boolean);
  if (parts.length < 3) return { n: name };
  const more = parts.length - 3;
  return { n: more ? `${parts.slice(0, 3).join(', ')} and ${more} more` : parts.slice(0, 3).join(', '), s: 'Broadcast stations' };
}

export const LAYER_ALIASES: Record<string, string[]> = {
  '311': ['311'],
  safety: ['crime', 'safety', 'police'],
  crashes: ['crash', 'crashes'],
  rail: ['metro', 'metrorail', 'subway'],
  stations: ['station', 'stations', 'metro'],
  commuter: ['amtrak', 'marc', 'vre', 'commuter'],
  bus: ['bus', 'buses', 'metrobus'],
  bikes: ['bikeshare', 'bike', 'docks', 'capital bikeshare'],
  buoys: ['tide', 'tides', 'gauge'],
};

export function layerScore(q: string, id: string, name: string): number {
  let w = scoreName(q, name);
  for (const a of LAYER_ALIASES[id] ?? []) w = Math.max(w, a === q ? 9 : scoreText(q, a));
  return w;
}

/** The tide gauge outranks a park whose name merely starts with Tide. */
export function gaugeScore(q: string, label: string, kind: string): number {
  const w = scoreName(q, label);
  if ((q === 'tide' || q === 'tides') && kind === 'gauge' && /tide/i.test(label)) return Math.max(w, 12);
  return w;
}
