const typographicApostrophe = /(?<=\p{L})’(?=\p{L})/gu;
const foldApostrophes = text => text.replace(typographicApostrophe, "'");

// Keep pre-existing exact matches. Recover typography only from a unique, contiguous source substring.
export function sourceQuote(source, quote) {
  if (typeof source !== 'string' || typeof quote !== 'string' || !quote.trim()) return null;
  if (source.includes(quote)) return quote;
  const text = foldApostrophes(source);
  const expected = foldApostrophes(quote);
  const start = text.indexOf(expected);
  if (start < 0 || text.indexOf(expected, start + 1) !== -1) return null;
  return source.slice(start, start + quote.length);
}
