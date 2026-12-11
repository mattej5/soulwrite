// Inline Markdown in paragraph bodies: **bold**, *italic*, ***both***, and the underscore forms.
// Bodies store the markers. The manuscript renders them; word counts and exports strip or convert them.

export type Run = { text: string; start: number; bold: boolean; italic: boolean };

const WORD = /[\p{L}\p{N}]/u;

function closing(s: string, from: number, marker: string): number {
  for (let i = from; i < s.length; i++) {
    if (marker.length === 1 && s.startsWith(marker + marker, i) && opens(s, i) === marker + marker) {
      // Skip a nested **bold** inside *italic*.
      const end = closing(s, i + 2, marker + marker);
      if (end > 0) {
        i = end + 1;
        continue;
      }
    }
    if (s.startsWith(marker, i) && !/\s/.test(s[i - 1]) && i > from) {
      if (marker[0] === '_' && WORD.test(s[i + marker.length] ?? '')) continue;
      // **bold *italic*** closes the italic first.
      if (marker.length === 2 && s[i + 2] === marker[0]) return i + 1;
      return i;
    }
  }
  return -1;
}

function opens(s: string, i: number): string | null {
  for (const m of ['***', '___', '**', '__', '*', '_']) {
    if (!s.startsWith(m, i)) continue;
    const next = s[i + m.length];
    if (!next || /\s/.test(next)) return null;
    if (m[0] === '_' && WORD.test(s[i - 1] ?? '')) return null;
    return m;
  }
  return null;
}

export function inlineRuns(s: string, offset = 0, bold = false, italic = false): Run[] {
  const runs: Run[] = [];
  let plain = 0;
  const flush = (to: number) => {
    if (to > plain) runs.push({ text: s.slice(plain, to), start: offset + plain, bold, italic });
  };
  for (let i = 0; i < s.length; i++) {
    if (s[i] !== '*' && s[i] !== '_') continue;
    const m = opens(s, i);
    if (!m) continue;
    const end = closing(s, i + m.length, m);
    if (end < 0) continue;
    flush(i);
    const inner = s.slice(i + m.length, end);
    const b = bold || m.length >= 2;
    const it = italic || m.length !== 2;
    runs.push(...inlineRuns(inner, offset + i + m.length, b, it));
    i = end + m.length - 1;
    plain = end + m.length;
  }
  flush(s.length);
  return runs;
}

export const hasInline = (s: string) => /[*_]/.test(s) && inlineRuns(s).some((r) => r.bold || r.italic);

export const stripInline = (s: string) => inlineRuns(s).map((r) => r.text).join('');

// Rendered text offset (markers removed) back to an offset in the stored body.
export function sourceOffset(s: string, rendered: number): number {
  let seen = 0;
  for (const r of inlineRuns(s)) {
    if (rendered <= seen + r.text.length) return r.start + (rendered - seen);
    seen += r.text.length;
  }
  return s.length;
}

export function inlineHtml(s: string, esc: (t: string) => string): string {
  return inlineRuns(s)
    .map((r) => {
      let t = esc(r.text);
      if (r.italic) t = `<em>${t}</em>`;
      if (r.bold) t = `<strong>${t}</strong>`;
      return t;
    })
    .join('');
}
