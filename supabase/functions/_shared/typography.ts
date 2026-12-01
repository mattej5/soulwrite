// Proposals follow the manuscript's quote style: if the section uses curly quotes, straight ones are converted.
const OPENERS = /[\s([{—–“‘-]/;
const ELISIONS = /^((em|til|tis|twas|cause|n|round|bout|nuff)\b|\d)/i;

export function usesCurlyQuotes(texts: string[]) {
  return texts.some((t) => /[‘’“”]/.test(t));
}

export function smartQuotes(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const prev = i === 0 ? ' ' : text[i - 1];
    const opening = OPENERS.test(prev);
    if (c === '"') out += opening ? '“' : '”';
    else if (c === "'") out += opening && !ELISIONS.test(text.slice(i + 1)) && /\p{L}/u.test(text[i + 1] ?? '') ? '‘' : '’';
    else out += c;
  }
  return out;
}
