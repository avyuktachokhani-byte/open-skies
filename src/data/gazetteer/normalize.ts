/**
 * Text folding for place-name matching: what a person types and what a gazetteer stores are
 * compared after both went through `foldName`, so "sao paulo" finds "São Paulo", "koln" finds
 * "Köln" and "st. peter's" finds "St. Peter’s Basilica".
 */

/** Letters that Unicode decomposition does not reduce to ASCII. */
const SPECIAL: Record<string, string> = {
  ß: 'ss',
  æ: 'ae',
  œ: 'oe',
  ø: 'o',
  ł: 'l',
  đ: 'd',
  ð: 'd',
  þ: 'th',
  ı: 'i',
  ħ: 'h',
};

const SPECIAL_RE = /[ßæœøłđðþıħ]/g;

/**
 * Lower case, accents removed, apostrophes dropped, other punctuation turned into spaces,
 * runs of spaces collapsed. Non-Latin letters are kept as they are.
 */
export function foldName(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(SPECIAL_RE, (letter) => SPECIAL[letter] ?? letter)
    .replace(/['’‘`´ʻʼ]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** True for names written only in Latin letters (with accents), spaces and simple punctuation. */
export function isLatinName(text: string): boolean {
  return /^[A-Za-zÀ-ɏḀ-ỿ'’ .,()-]+$/.test(text);
}
