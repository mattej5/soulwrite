// Deterministic pre-check for proposals: em dashes and the author's banned words.
export function scan(bodies: string[], banned: string[]): string[] {
  const notes: string[] = [];
  bodies.forEach((body, i) => {
    const where = bodies.length > 1 ? `New paragraph ${i + 1}` : 'The new text';
    if (/[—]|\s--\s/.test(body)) notes.push(`${where} uses an em dash.`);
    for (const word of banned) {
      const w = word.trim();
      if (!w) continue;
      const re = new RegExp(`(^|[^\\p{L}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}\\p{N}])`, 'iu');
      if (re.test(body)) notes.push(`${where} uses the banned word "${w}".`);
    }
  });
  return notes;
}
