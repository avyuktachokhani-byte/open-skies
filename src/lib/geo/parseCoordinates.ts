/**
 * Parse a latitude / longitude pair typed by a person.
 *
 * Accepted forms (separators may be a comma, a semicolon or whitespace):
 *   decimal degrees            "48.8584, 2.2945"   "48.8584 2.2945"   "-22.9519,-43.2105"
 *   hemisphere letters         "22.9519S 43.2105W" "N48.8584 E2.2945" "S 22.9519, W 43.2105"
 *   degrees / minutes          "48°51.503'N 2°17.670'E"
 *   degrees / minutes / seconds "48°51'30.2\"N 2°17'40.2\"E"   "48 51 30.2 N 2 17 40.2 E"
 * With hemisphere letters the longitude may come first ("E2.2945 N48.8584"); without them the
 * order is latitude then longitude. Returns null for anything that is not an unambiguous,
 * in-range coordinate pair (|lat| <= 90, |lon| <= 180, minutes and seconds below 60).
 */

export interface ParsedCoordinates {
  latDeg: number;
  lonDeg: number;
}

type Token =
  | { kind: 'number'; value: number; negative: boolean; integer: boolean }
  | { kind: 'hemi'; letter: 'N' | 'S' | 'E' | 'W' }
  | { kind: 'deg' | 'min' | 'sec' | 'sep' };

const NUMBER_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)/;

function tokenize(text: string): Token[] | null {
  const tokens: Token[] = [];
  // Unicode minus / dashes to ASCII, two apostrophes to a double quote.
  let s = text
    .trim()
    .replace(/[−‒–]/g, '-')
    .replace(/''|′′/g, '"')
    .toUpperCase();
  while (s.length > 0) {
    const ch = s[0];
    if (/\s/.test(ch)) {
      s = s.slice(1);
      continue;
    }
    const num = NUMBER_RE.exec(s);
    if (num) {
      const raw = num[0];
      const value = Number(raw);
      if (!Number.isFinite(value)) return null;
      tokens.push({ kind: 'number', value: Math.abs(value), negative: raw.startsWith('-'), integer: !raw.includes('.') });
      s = s.slice(raw.length);
      continue;
    }
    if (ch === 'N' || ch === 'S' || ch === 'E' || ch === 'W') {
      tokens.push({ kind: 'hemi', letter: ch });
    } else if (ch === '°' || ch === 'º' || ch === '˚' || ch === 'D') {
      tokens.push({ kind: 'deg' });
    } else if (ch === "'" || ch === '′' || ch === '’' || ch === '‘') {
      tokens.push({ kind: 'min' });
    } else if (ch === '"' || ch === '″' || ch === '”' || ch === '“') {
      tokens.push({ kind: 'sec' });
    } else if (ch === ',' || ch === ';') {
      tokens.push({ kind: 'sep' });
    } else {
      return null;
    }
    s = s.slice(1);
  }
  return tokens;
}

interface Component {
  /** Unsigned magnitude in degrees. */
  magnitude: number;
  negative: boolean;
  hemi: 'N' | 'S' | 'E' | 'W' | null;
}

/** One coordinate: up to three numbers (deg, min, sec) with optional unit marks and one letter. */
function parseComponent(tokens: Token[]): Component | null {
  const numbers: { value: number; negative: boolean; integer: boolean; mark: 'deg' | 'min' | 'sec' | null }[] = [];
  let hemi: Component['hemi'] = null;
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.kind === 'number') {
      numbers.push({ value: t.value, negative: t.negative, integer: t.integer, mark: null });
    } else if (t.kind === 'hemi') {
      if (hemi !== null) return null;
      if (i !== 0 && i !== tokens.length - 1) return null;
      hemi = t.letter;
    } else if (t.kind === 'sep') {
      return null;
    } else {
      const last = numbers[numbers.length - 1];
      if (!last || last.mark !== null || tokens[i - 1].kind !== 'number') return null;
      last.mark = t.kind;
    }
  }
  if (numbers.length < 1 || numbers.length > 3) return null;
  // Unit marks, where present, must follow the natural order deg, min, sec.
  const order = ['deg', 'min', 'sec'] as const;
  for (let i = 0; i < numbers.length; i++) {
    const mark = numbers[i].mark;
    if (mark !== null && mark !== order[i]) return null;
  }
  const [deg, min, sec] = numbers;
  if (min && (min.negative || min.value >= 60 || !deg.integer)) return null;
  if (sec && (sec.negative || sec.value >= 60 || !min.integer)) return null;
  if (deg.negative && hemi !== null) return null;
  const magnitude = deg.value + (min ? min.value / 60 : 0) + (sec ? sec.value / 3600 : 0);
  return { magnitude, negative: deg.negative, hemi };
}

/** Split the token list into the two coordinates. */
function splitComponents(tokens: Token[]): [Token[], Token[]] | null {
  const seps = tokens.filter((t) => t.kind === 'sep').length;
  if (seps > 1) return null;
  if (seps === 1) {
    const at = tokens.findIndex((t) => t.kind === 'sep');
    return [tokens.slice(0, at), tokens.slice(at + 1)];
  }
  const hemiAt: number[] = [];
  tokens.forEach((t, i) => {
    if (t.kind === 'hemi') hemiAt.push(i);
  });
  if (hemiAt.length === 2) {
    // Leading letters ("N48 E2"): the second letter starts the second coordinate.
    // Trailing letters ("48N 2E"): the first letter ends the first coordinate.
    const at = hemiAt[0] === 0 ? hemiAt[1] : hemiAt[0] + 1;
    return [tokens.slice(0, at), tokens.slice(at)];
  }
  if (hemiAt.length !== 0) return null;
  // No separator and no letters: the numbers must divide evenly between the two coordinates.
  const numberAt: number[] = [];
  tokens.forEach((t, i) => {
    if (t.kind === 'number') numberAt.push(i);
  });
  if (numberAt.length !== 2 && numberAt.length !== 4 && numberAt.length !== 6) return null;
  const at = numberAt[numberAt.length / 2];
  return [tokens.slice(0, at), tokens.slice(at)];
}

export function parseCoordinates(text: string): ParsedCoordinates | null {
  if (typeof text !== 'string' || text.length > 200) return null;
  const tokens = tokenize(text);
  if (!tokens || tokens.length === 0) return null;
  const parts = splitComponents(tokens);
  if (!parts) return null;
  const a = parseComponent(parts[0]);
  const b = parseComponent(parts[1]);
  if (!a || !b) return null;
  if ((a.hemi === null) !== (b.hemi === null)) return null;

  let lat = a;
  let lon = b;
  if (a.hemi !== null && b.hemi !== null) {
    const aIsLat = a.hemi === 'N' || a.hemi === 'S';
    const bIsLat = b.hemi === 'N' || b.hemi === 'S';
    if (aIsLat === bIsLat) return null;
    if (!aIsLat) {
      lat = b;
      lon = a;
    }
  }
  const latSign = lat.hemi === 'S' || lat.negative ? -1 : 1;
  const lonSign = lon.hemi === 'W' || lon.negative ? -1 : 1;
  if (lat.magnitude > 90 || lon.magnitude > 180) return null;
  // "+ 0" keeps a negative zero out of the result.
  return { latDeg: latSign * lat.magnitude + 0, lonDeg: lonSign * lon.magnitude + 0 };
}
