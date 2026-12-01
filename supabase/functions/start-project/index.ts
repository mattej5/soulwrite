import '@supabase/functions-js/edge-runtime.d.ts';
import { withSupabase } from '@supabase/server';
import { z } from 'npm:zod@^3';

import { AiError, generate } from '../_shared/gemini.ts';

// docs/specs/12-chat-actions.md, "Starting a project from a description": suggested interview answers.
const Input = z.object({
  project_id: z.string().uuid(),
  description: z.string().trim().min(1).max(4000),
  questions: z.array(z.object({ key: z.string().max(40), ask: z.string().max(300) })).min(1).max(10),
});

export default {
  fetch: withSupabase({ auth: 'user' }, async (req, ctx) => {
    const parsed = Input.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return Response.json({ error: 'bad_input' }, { status: 400 });
    const { project_id, description, questions } = parsed.data;
    const db = ctx.supabase;

    try {
      const { data: project, error: pe } = await db.from('projects').select('id, type, title, interview').eq('id', project_id).single();
      if (pe) throw new Error(pe.message);

      const out = await generate(db, {
        system: "You read an author's description of what they want to write and pull out their answers. You never add ideas they did not state.",
        prompt: `# Project
"${project.title}" (${project.type})

# The author's description
${description}

# Questions
${questions.map((q) => `- ${q.key}: ${q.ask}`).join('\n')}

# Task
For each question the description answers, give the answer in the author's own words, trimmed to what answers it. Leave out any question the description does not answer. Write no em dashes.
Return JSON: {"answers": [{"key": string, "answer": string}]}.`,
        schema: {
          type: 'object',
          properties: {
            answers: {
              type: 'array',
              items: { type: 'object', properties: { key: { type: 'string' }, answer: { type: 'string' } }, required: ['key', 'answer'], additionalProperties: false },
            },
          },
          required: ['answers'],
          additionalProperties: false,
        },
        validate: z.object({ answers: z.array(z.object({ key: z.string(), answer: z.string().max(2000) })) }),
      });

      const keys = new Set(questions.map((q) => q.key));
      const prefill = Object.fromEntries(out.answers.filter((a) => keys.has(a.key) && a.answer.trim()).map((a) => [a.key, a.answer.trim()]));
      const interview = { ...(project.interview ?? { step: 0, skipped: false }), prefill, description };
      const { error } = await db.from('projects').update({ interview }).eq('id', project_id);
      if (error) throw new Error(error.message);
      return Response.json({ prefill });
    } catch (e) {
      if (e instanceof AiError) return Response.json({ error: e.code }, { status: e.status });
      console.error('start-project', e);
      return Response.json({ error: 'server_error' }, { status: 500 });
    }
  }),
};
