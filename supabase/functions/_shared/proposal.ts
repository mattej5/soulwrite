import type { SupabaseClient } from 'npm:@supabase/supabase-js@^2';
import { z } from 'npm:zod@^3';

import type { Para } from './context.ts';
import { AiError, generate } from './gemini.ts';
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

const CRITIC =
  'You are a continuity editor. You check a proposed passage against the story bible and the manuscript. You never rewrite. You report problems.';

export async function bibleCheck(
  db: SupabaseClient,
  ctx: { context: string; banned: string[] },
  range: Para[],
  proposed: { body: string }[],
  numbers: Map<string, number>,
): Promise<Check> {
  const pre = scan(proposed.map((p) => p.body), ctx.banned);
  const where = range.length
    ? `¶${numbers.get(range[0].id) ?? '?'}${range.length > 1 ? `–¶${numbers.get(range[range.length - 1].id) ?? '?'}` : ''}`
    : 'a new passage';
  try {
    const out = await generate(db, {
      system: CRITIC,
      prompt: `${ctx.context}

# Proposed replacement for ${where}
${proposed.map((p, i) => `[new ${i + 1}] ${p.body}`).join('\n\n')}

# Task
Check the proposed paragraphs for:
- contradictions with bible cards, LOCKED cards above all;
- a point-of-view character knowing something they could not know at this point;
- canon term errors (follow the canon rules exactly, including spelling and number);
- names or facts that conflict with the manuscript above.
Ignore style and quality. Each note is one sentence that names the problem and the new paragraph number.
Return JSON: {"passed": boolean, "notes": [string]}. Empty notes when passed.`,
      schema: {
        type: 'object',
        properties: { passed: { type: 'boolean' }, notes: { type: 'array', items: { type: 'string' } } },
        required: ['passed', 'notes'],
        additionalProperties: false,
      },
      validate: z.object({ passed: z.boolean(), notes: z.array(z.string().max(400)).max(8) }),
    });
    const notes = [...pre, ...out.notes];
    return { passed: notes.length === 0, notes };
  } catch (e) {
    if (!(e instanceof AiError)) throw e;
    return { passed: false, notes: [...pre, 'The bible check did not run.'] };
  }
}

export async function saveRevision(
  db: SupabaseClient,
  r: {
    projectId: string;
    sectionId: string;
    source: 'chat' | 'anchor' | 'vague';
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
