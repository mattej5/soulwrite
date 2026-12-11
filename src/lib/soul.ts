// docs/specs/10-soul.md, "Hand": how much of each kept paragraph's text is the author's.
export type KeptRevision = {
  id: string;
  result_ids: string[];
  original: { id: string; body: string; kind?: string }[];
  proposed: { body: string }[];
};

// New words in a rewrite the author asked for. Text the AI added on its own counts 0.
export const DIRECTED = 0.5;

const words = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}’']+/gu) ?? [];

// Credit (0 to 1) of each paragraph a keep created, as it was kept. Revisions must come oldest first.
// A rewrite of existing text passes on the credit of the words it carries over, and new words get DIRECTED.
export function keptCredit(revisions: KeptRevision[]) {
  const credit = new Map<string, number>();
  const body = new Map<string, string>();
  for (const r of revisions) {
    const original = r.original.filter((o) => (o.kind ?? 'prose') === 'prose');
    const pool = new Map<string, number[]>();
    for (const o of original) {
      const c = credit.has(o.id) && body.get(o.id) === o.body ? credit.get(o.id)! : 1;
      for (const w of words(o.body)) pool.set(w, [...(pool.get(w) ?? []), c]);
    }
    const floor = original.length ? DIRECTED : 0;
    r.result_ids.forEach((id, i) => {
      const text = r.proposed[i]?.body ?? '';
      const ws = words(text);
      const sum = ws.reduce((n, w) => n + (pool.get(w)?.pop() ?? floor), 0);
      credit.set(id, ws.length ? Math.max(floor, sum / ws.length) : floor);
      body.set(id, text);
    });
  }
  return credit;
}
