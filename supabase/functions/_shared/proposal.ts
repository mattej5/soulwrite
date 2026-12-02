import type { SupabaseClient } from 'npm:@supabase/supabase-js@^2';
import { z } from 'npm:zod@^3';

import type { Para } from './context.ts';
import { AiError } from './gemini.ts';
import { reviewText } from './review.ts';
import { scan } from './scan.ts';
import { smartQuotes, usesCurlyQuotes } from './typography.ts';

export const MAX_RANGE = 20;

// No product cap on length (spec 12); the model's output length is the only limit.
export const Proposed = z.array(z.object({ body: z.string().trim().min(1).max(4000) })).max(400);

export const PROPOSED_SCHEMA = {
  type: 'array',
  description: 'The new paragraphs, in order. Manuscript prose only.',
  items: {
    type: 'object',
    properties: { body: { type: 'string', description: 'One paragraph of prose.' } },
    required: ['body'],
    additionalProperties: false,
  },
};

export const CONTINUITY_SCHEMA = {
  type: 'string',
  description: 'One sentence on what this change affects later in the story (a fact, a thread, what a character knows). Empty string if nothing.',
};

// Non-adjacent picks become the span from first to last, in section order.
export function spanRange(inSection: Para[], ids: string[]): Para[] {
  const want = new Set(ids);
  const idx = inSection.map((p, i) => (want.has(p.id) ? i : -1)).filter((i) => i >= 0);
  if (!idx.length) return [];
  return inSection.slice(Math.min(...idx), Math.max(...idx) + 1);
}

type Check = { passed: boolean; notes: string[] };

// The bible check (spec 13): the deterministic scan plus the cheap continuity reviewer, which reads
// the passages and cards nearest the proposal from anywhere in the project.
export async function bibleCheck(
  db: SupabaseClient,
  built: { banned: string[]; project: { id: string }; sections: { id: string; label: string }[]; numbers: Map<string, number>; inSection: Para[] },
  range: Para[],
  proposed: { body: string }[],
  anchorId: string | null = null,
): Promise<Check> {
  const pre = scan(proposed.map((p) => p.body), built.banned);
  const first = range[0]?.id ?? anchorId;
  const at = built.inSection.findIndex((p) => p.id === first);
  const neighbours = at >= 0 ? built.inSection.slice(Math.max(0, at - 2), at + range.length + 2).map((p) => p.id) : [];
  const where = range.length
    ? `the proposal for ¶${built.numbers.get(range[0].id) ?? '?'}${range.length > 1 ? `–¶${built.numbers.get(range[range.length - 1].id) ?? '?'}` : ''}`
    : 'a new passage';
  try {
    const notes = await reviewText(db, {
      projectId: built.project.id,
      text: proposed.map((p) => p.body).join('\n\n'),
      label: where,
      exclude: [...new Set([...range.map((p) => p.id), ...neighbours])],
      numbers: built.numbers,
      sectionLabels: new Map(built.sections.map((s) => [s.id, s.label])),
    });
    const all = [...pre, ...notes.map((n) => n.note)];
    return { passed: all.length === 0, notes: all };
  } catch (e) {
    if (!(e instanceof AiError)) console.error('bible check', e);
    return { passed: false, notes: [...pre, 'The continuity check did not run.'] };
  }
}

export async function saveRevision(
  db: SupabaseClient,
  r: {
    projectId: string;
    sectionId: string;
    source: 'chat' | 'anchor' | 'vague' | 'mcp';
    intent: string;
    range: Para[];
    insertAfter: string | null;
    proposed: { body: string }[];
    continuityNote: string;
    check: Check;
    // The section's paragraphs, to match its quote style.
    section: Para[];
    ideaId?: string | null;
  },
) {
  const curly = usesCurlyQuotes(r.section.map((p) => p.body));
  const proposed = curly ? r.proposed.map((p) => ({ body: smartQuotes(p.body) })) : r.proposed;
  const { data, error } = await db
    .from('revisions')
    .insert({
      project_id: r.projectId,
      section_id: r.sectionId,
      source: r.source,
      intent: r.intent,
      range_ids: r.range.map((p) => p.id),
      insert_after: r.range.length ? null : r.insertAfter,
      base_versions: Object.fromEntries(r.range.map((p) => [p.id, p.version])),
      original: r.range.map((p) => ({ id: p.id, body: p.body, kind: p.kind })),
      proposed,
      continuity_note: r.continuityNote.trim() || null,
      bible_check: r.check,
      idea_id: r.ideaId ?? null,
    })
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  return data;
}
