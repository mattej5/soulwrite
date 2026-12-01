import '@supabase/functions-js/edge-runtime.d.ts';
import { withSupabase } from '@supabase/server';
import { z } from 'npm:zod@^3';

import { buildContext } from '../_shared/context.ts';
import { AiError, generate } from '../_shared/gemini.ts';
import { bibleCheck, CONTINUITY_SCHEMA, MAX_RANGE, Proposed, PROPOSED_SCHEMA, saveRevision, spanRange } from '../_shared/proposal.ts';

const Input = z
  .object({
    project_id: z.string().uuid(),
    section_id: z.string().uuid(),
    range_ids: z.array(z.string().uuid()).max(MAX_RANGE),
    insert_after: z.string().uuid().nullish(),
    intent: z.string().trim().min(1).max(1000),
    source: z.enum(['anchor', 'vague']).default('anchor'),
    idea_id: z.string().uuid().nullish(),
  })
  .refine((v) => v.range_ids.length > 0 || v.insert_after, 'range_ids or insert_after is required');

const Output = z.object({ proposed: Proposed.min(1), continuity_note: z.string().max(400) });
const OUTPUT_SCHEMA = {
  type: 'object',
  properties: { proposed: PROPOSED_SCHEMA, continuity_note: CONTINUITY_SCHEMA },
  required: ['proposed', 'continuity_note'],
  additionalProperties: false,
};

export default {
  fetch: withSupabase({ auth: 'user' }, async (req, ctx) => {
    const parsed = Input.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return Response.json({ error: 'bad_input' }, { status: 400 });
    const { project_id, section_id, range_ids, insert_after, intent, source, idea_id } = parsed.data;
    const db = ctx.supabase;

    try {
      const built = await buildContext(db, {
        projectId: project_id,
        sectionId: section_id,
        targetIds: range_ids,
        insertAfter: range_ids.length ? null : insert_after,
      });
      const range = spanRange(built.inSection, range_ids);
      if (range_ids.length && !range.length) return Response.json({ error: 'stale' }, { status: 409 });
      if (range.some((p) => p.kind !== 'prose')) return Response.json({ error: 'range_not_prose' }, { status: 400 });
      if (!range_ids.length && !built.inSection.some((p) => p.id === insert_after)) {
        return Response.json({ error: 'stale' }, { status: 409 });
      }

      const task = range.length
        ? `Rewrite the paragraphs marked (target) so they do what the author asks. Return the replacement paragraphs in order. You may return more or fewer paragraphs than you replace. Keep what already works.`
        : `Write new paragraphs to go directly after the paragraph marked (insert after this). Do not repeat that paragraph.`;

      const out = await generate(db, {
        system: built.system,
        prompt: `${built.context}

# Author's intent
${intent}

# Task
${task}
Match the author's voice from the samples. Follow the hard rules, the Never list and every LOCKED card.
Return JSON: {"proposed": [{"body": string}], "continuity_note": string}.`,
        schema: OUTPUT_SCHEMA,
        validate: Output,
      });

      const check = await bibleCheck(db, built, range, out.proposed, built.numbers);
      const revision = await saveRevision(db, {
        projectId: project_id,
        sectionId: section_id,
        source,
        intent,
        range,
        insertAfter: insert_after ?? null,
        proposed: out.proposed,
        continuityNote: out.continuity_note,
        check,
        section: built.inSection,
        ideaId: idea_id ?? null,
      });
      return Response.json({ revision });
    } catch (e) {
      if (e instanceof AiError) return Response.json({ error: e.code }, { status: e.status });
      console.error('propose', e);
      return Response.json({ error: 'server_error' }, { status: 500 });
    }
  }),
};
