// Where a short post gets cut off behind "more" (06-templates.md, hook beat).
// No platform publishes these. Checked 2026-12-01 against third-party testing write-ups:
// LinkedIn folds by lines (about 140 characters on phones, about 210 on desktop); X shows about the first
// 280 characters of a long post; Threads caps a post at 500 characters and has no fold.
export type Platform = 'linkedin' | 'x' | 'threads' | 'other';

export const platforms: Record<Platform, { label: string; cutoff: number | null }> = {
  linkedin: { label: 'LinkedIn', cutoff: 140 },
  x: { label: 'X', cutoff: 280 },
  threads: { label: 'Threads', cutoff: null },
  other: { label: 'Other', cutoff: null },
};

export function platformFromAnswer(answer: string): Platform {
  const a = answer.toLowerCase();
  if (a.includes('linkedin')) return 'linkedin';
  if (a.includes('threads')) return 'threads';
  if (/\bx\b|twitter/.test(a)) return 'x';
  return 'other';
}
