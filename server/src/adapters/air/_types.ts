const TYPES: Record<string, string> = {
  BCS1: 'Airbus A220-100', BCS3: 'Airbus A220-300',
  A19N: 'Airbus A319neo', A20N: 'Airbus A320neo', A21N: 'Airbus A321neo',
  A319: 'Airbus A319', A320: 'Airbus A320', A321: 'Airbus A321',
  A332: 'Airbus A330-200', A333: 'Airbus A330-300', A339: 'Airbus A330-900',
  A359: 'Airbus A350-900', A35K: 'Airbus A350-1000', A388: 'Airbus A380-800',
  B38M: 'Boeing 737 MAX 8', B39M: 'Boeing 737 MAX 9', B3XM: 'Boeing 737 MAX 10',
  B737: 'Boeing 737-700', B738: 'Boeing 737-800', B739: 'Boeing 737-900',
  B752: 'Boeing 757-200', B753: 'Boeing 757-300',
  B762: 'Boeing 767-200', B763: 'Boeing 767-300', B764: 'Boeing 767-400',
  B772: 'Boeing 777-200', B77W: 'Boeing 777-300ER', B77L: 'Boeing 777-200LR',
  B788: 'Boeing 787-8', B789: 'Boeing 787-9', B78X: 'Boeing 787-10',
  E170: 'Embraer 170', E190: 'Embraer 190', E75S: 'Embraer 175', E75L: 'Embraer 175',
  CRJ2: 'Bombardier CRJ200', CRJ7: 'Bombardier CRJ700', CRJ9: 'Bombardier CRJ900',
  DH8D: 'Dash 8 Q400', DH8C: 'Dash 8 Q300', C208: 'Cessna 208', C172: 'Cessna 172',
};

const typeTitle = (s: string) => s.replace(/(?<![\w-])([A-Z])([A-Z]{2,})(?![\w-])/g, (_, a, b) => a + b.toLowerCase()).replace(/\b(Airbus A)-(\d)/, '$1$2');

/** A readable aircraft name. A bare ICAO type such as BCS3 becomes Airbus A220-300. A real description is kept. */
export function aircraftTypeName(code?: string, desc?: string): string | undefined {
  const d = desc?.trim();
  if (d && !/^[A-Z0-9]{2,5}$/.test(d)) return typeTitle(d);
  const c = (code || d || '').trim().toUpperCase();
  return TYPES[c] ?? (d ? typeTitle(d) : undefined);
}
