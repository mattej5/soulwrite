import '@supabase/functions-js/edge-runtime.d.ts';
import { withSupabase } from '@supabase/server';
import { z } from 'npm:zod@^3';

import { buildContext } from '../_shared/context.ts';
import { AiError, generate } from '../_shared/gemini.ts';
import { bibleCheck, CONTINUITY_SCHEMA, PROPOSED_SCHEMA, saveRevision, spanRange } from '../_shared/proposal.ts';

const Input = z.object({
  project_id: z.string().uuid(),
  section_id: z.string().uuid(),
  message: z.string().trim().min(1).max(4000),
  selected_ids: z.array(z.string().uuid()).max(30).optional(),
});

// Range suggestions and card suggestions arrive in step 7.
const Output = z.object({
  reply: z.string().min(1).max(4000),
  make_proposal: z.boolean(),
  proposal: z.object({
    range_ids: z.array(z.string()).max(20),
    insert_after: z.string(),
    intent: z.string().max(1000),
    proposed: z.array(z.object({ body: z.string().max(4000) })).max(12),
    continuity_note: z.string().max(400),
  }),
});
const OUTPUT_SCHEMA = {
  type: 'object',
  properties: {
    reply: { type: 'string', description: 'Your conversational answer to the author. Not manuscript prose.' },
    make_proposal: { type: 'boolean', description: 'True only when the author asked for new or changed prose.' },
    proposal: {
      type: 'object',
      description: 'Filled only when make_proposal is true. Otherwise empty strings and empty arrays.',
      properties: {
        range_ids: { type: 'array', items: { type: 'string' }, description: 'ids of the paragraphs to replace, from the manuscript above.' },
        insert_after: { type: 'string', description: 'For pure additions with no range: the id to insert after. Otherwise empty.' },
        intent: { type: 'string', description: "The author's intent in a short phrase." },
        proposed: PROPOSED_SCHEMA,
        continuity_note: CONTINUITY_SCHEMA,
      },
      required: ['range_ids', 'insert_after', 'intent', 'proposed', 'continuity_note'],
      additionalProperties: false,
    },
  },
  required: ['reply', 'make_proposal', 'proposal'],
  additionalProperties: false,
};

const TASK = `# Task
Answer the author's message in conversation, as a collaborator who has read everything above.
Keep the reply short: a few sentences, or a short list when they ask for options.
Refer to paragraphs by their ¶ number. Ask one question when the author's intent is unclear.
If the author asks for new or changed prose, set make_proposal to true and draft it in proposal.proposed. Use the paragraphs marked (target) as the range when there are any; otherwise pick the range from the ids above. The reply then says in one or two sentences what you changed, without repeating the prose.
If the feedback is vague and you can't tell which paragraphs they mean, don't draft. Name the paragraphs you think they mean and ask them to select them.
Return JSON matching the schema.`;

export default {
  fetch: withSupabase({ auth: 'user' }, async (req, ctx) => {
    const parsed = Input.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return Response.json({ error: 'bad_input' }, { status: 400 });
    const { project_id, section_id, message, selected_ids } = parsed.data;
    const db = ctx.supabase;

    try {
      const mentions = [...message.matchAll(/¶\s*(\d{1,5})(?:\s*[-–]\s*¶?\s*(\d{1,5}))?/g)].flatMap((m) => {
        const a = Number(m[1]);
        const b = m[2] ? Math.min(Number(m[2]), a + 19) : a;
        return Array.from({ length: Math.max(1, b - a + 1) }, (_, i) => a + i);
      });
      const built = await buildContext(db, { projectId: project_id, sectionId: section_id, targetIds: selected_ids, mentions });

      const out = await generate(db, {
        system: built.system,
        prompt: `${built.context}\n\n# Author's message\n${message}\n\n${TASK}`,
        schema: OUTPUT_SCHEMA,
        validate: Output,
      });

      // A proposal is kept only if its range is real prose in this section.
      let revision = null;
      const proposed = out.proposal.proposed.map((b) => ({ body: b.body.trim() })).filter((b) => b.body);
      if (out.make_proposal && proposed.length) {
        const p = out.proposal;
        const range = spanRange(built.inSection, p.range_ids);
        const after = built.inSection.find((x) => x.id === p.insert_after)?.id ?? null;
        if ((range.length || after) && range.every((x) => x.kind === 'prose')) {
          const check = await bibleCheck(db, built, range, proposed, built.numbers);
          revision = await saveRevision(db, {
            projectId: project_id,
            sectionId: section_id,
            source: 'chat',
            intent: p.intent.trim() || message.slice(0, 200),
            range,
            insertAfter: after,
            proposed,
            continuityNote: p.continuity_note,
            check,
          });
        }
      }

      // Saved only after a good reply, so a failed call leaves no half-finished exchange.
      const now = Date.now();
      const { data: rows, error } = await db
        .from('chat_messages')
        .insert([
          { project_id, role: 'user', body: message, meta: selected_ids?.length ? { selected_ids } : {}, created_at: new Date(now).toISOString() },
          { project_id, role: 'assistant', body: out.reply, meta: revision ? { revision_id: revision.id } : {}, created_at: new Date(now + 1).toISOString() },
        ])
        .select('*');
      if (error) throw new Error(error.message);

      return Response.json({ messages: rows, revision });
    } catch (e) {
      if (e instanceof AiError) return Response.json({ error: e.code }, { status: e.status });
      console.error('chat', e);
      return Response.json({ error: 'server_error' }, { status: 500 });
    }
  }),
};
