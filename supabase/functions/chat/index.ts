import '@supabase/functions-js/edge-runtime.d.ts';
import { withSupabase } from '@supabase/server';
import { z } from 'npm:zod@^3';

import { buildContext } from '../_shared/context.ts';
import { AiError, generate } from '../_shared/gemini.ts';

const Input = z.object({
  project_id: z.string().uuid(),
  section_id: z.string().uuid(),
  message: z.string().trim().min(1).max(4000),
  selected_ids: z.array(z.string().uuid()).max(30).optional(),
});

// Step 5: plain replies. Proposals, range suggestions and card suggestions arrive in steps 6 and 7.
const Output = z.object({ reply: z.string().min(1).max(4000) });
const OUTPUT_SCHEMA = {
  type: 'object',
  properties: { reply: { type: 'string', description: 'Your conversational answer to the author. Not manuscript prose.' } },
  required: ['reply'],
  additionalProperties: false,
};

const TASK = `# Task
Answer the author's message in conversation, as a collaborator who has read everything above.
Keep it short: a few sentences, or a short list when they ask for options.
Refer to paragraphs by their ¶ number. Ask one question when the author's intent is unclear.
If they ask you to write or rewrite prose, say what you would change and why. Drafting into the manuscript is not connected yet.
Return JSON: {"reply": string}.`;

export default {
  fetch: withSupabase({ auth: 'user' }, async (req, ctx) => {
    const parsed = Input.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return Response.json({ error: 'bad_input' }, { status: 400 });
    const { project_id, section_id, message, selected_ids } = parsed.data;
    const db = ctx.supabase;

    try {
      const { system, context } = await buildContext(db, { projectId: project_id, sectionId: section_id, targetIds: selected_ids });

      const out = await generate(db, {
        system,
        prompt: `${context}\n\n# Author's message\n${message}\n\n${TASK}`,
        schema: OUTPUT_SCHEMA,
        validate: Output,
      });

      // Saved only after a good reply, so a failed call leaves no half-finished exchange.
      const now = Date.now();
      const { data: rows, error } = await db
        .from('chat_messages')
        .insert([
          { project_id, role: 'user', body: message, meta: selected_ids?.length ? { selected_ids } : {}, created_at: new Date(now).toISOString() },
          { project_id, role: 'assistant', body: out.reply, meta: {}, created_at: new Date(now + 1).toISOString() },
        ])
        .select('*');
      if (error) throw new Error(error.message);

      return Response.json({ messages: rows });
    } catch (e) {
      if (e instanceof AiError) return Response.json({ error: e.code }, { status: e.status });
      console.error('chat', e);
      return Response.json({ error: 'server_error' }, { status: 500 });
    }
  }),
};
