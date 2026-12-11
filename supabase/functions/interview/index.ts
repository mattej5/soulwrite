import '@supabase/functions-js/edge-runtime.d.ts';
import { withSupabase } from '@supabase/server';
import { z } from 'npm:zod@^3';

import { AiError, generate } from '../_shared/gemini.ts';

// The client sends the template question (src/lib/templates.ts); the author owns the project, so trusting it is safe.
const Input = z.object({
  project_id: z.string().uuid(),
  step: z.number().int().min(0).max(20),
  question: z.object({
    key: z.string().max(40),
    ask: z.string().max(300),
    makesCards: z.array(z.string()).max(4),
  }),
  answer: z.string().trim().min(1).max(4000),
  follow_up_used: z.boolean().default(false),
});

const Output = z.object({
  follow_up: z.string().max(300),
  cards: z.array(z.object({ kind: z.string(), subject: z.string().max(200), body: z.string().trim().min(1).max(600) })).max(3),
});
const OUTPUT_SCHEMA = {
  type: 'object',
  properties: {
    follow_up: { type: 'string', description: 'One short follow-up question, or an empty string.' },
    cards: {
      type: 'array',
      items: {
        type: 'object',
        properties: { kind: { type: 'string' }, subject: { type: 'string' }, body: { type: 'string' } },
        required: ['kind', 'subject', 'body'],
        additionalProperties: false,
      },
    },
  },
  required: ['follow_up', 'cards'],
  additionalProperties: false,
};

const KIND_HELP: Record<string, string> = {
  premise: 'premise: what the work is about, one or two sentences',
  canon_rule: 'canon_rule: a rule about the source material to keep or to break on purpose',
  character: 'character: one person, with the author\'s angle on them; subject is the name',
  style_rule: 'style_rule: how the writing should sound or feel',
  negative_constraint: 'negative_constraint: something the writing must never do',
  world_fact: 'world_fact: a fact or source the piece must include',
  theme: 'theme: what the story is about underneath; subject is the theme in a word or two',
};

const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;

export default {
  fetch: withSupabase({ auth: 'user' }, async (req, ctx) => {
    const parsed = Input.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return Response.json({ error: 'bad_input' }, { status: 400 });
    const { project_id, step, question, answer, follow_up_used } = parsed.data;
    const db = ctx.supabase;

    try {
      const { data: project, error: pe } = await db.from('projects').select('id, type, title').eq('id', project_id).single();
      if (pe) throw new Error(pe.message);
      const { data: earlier } = await db
        .from('chat_messages')
        .select('role, body, meta')
        .eq('project_id', project_id)
        .not('meta->interview_step', 'is', null)
        .order('created_at');

      const mayFollowUp = !follow_up_used && words(answer) < 6;
      const kinds = question.makesCards.filter((k) => k in KIND_HELP);

      const out = await generate(db, {
        system:
          'You run a short setup interview for a writing project. You turn the author\'s own answers into bible cards. You never add ideas the author did not state.',
        prompt: `# Project
"${project.title}" (${project.type})

# Interview so far
${(earlier ?? []).map((m) => `${m.role === 'user' ? 'Author' : 'You'}: ${m.body}`).join('\n') || '(nothing yet)'}

# Current question
${question.ask}

# Author's answer
${answer}

# Task
${kinds.length ? `Make 0 to 3 cards from the answer. Allowed kinds:\n${kinds.map((k) => `- ${KIND_HELP[k]}`).join('\n')}\nUse the author's words where you can. One idea per card, under 30 words. Subject is a short label or an empty string.` : 'Make no cards: return an empty cards list.'}
${mayFollowUp ? 'The answer is very short. If something important is unclear, ask one short follow-up question. Otherwise return an empty follow_up.' : 'Return an empty follow_up.'}
Write no em dashes.
Return JSON matching the schema.`,
        schema: OUTPUT_SCHEMA,
        validate: Output,
      });

      const cards = out.cards.filter((c) => kinds.includes(c.kind)).map((c) => ({ ...c, subject: c.subject.trim() || null }));
      const follow_up = mayFollowUp ? out.follow_up.trim() : '';

      const now = Date.now();
      const rows = [
        { project_id, role: 'user', body: answer, meta: { interview_step: step, question: question.ask }, created_at: new Date(now).toISOString() },
        {
          project_id,
          role: 'assistant',
          body: follow_up,
          meta: { interview_step: step, follow_up: Boolean(follow_up), card_suggestions: cards },
          created_at: new Date(now + 1).toISOString(),
        },
      ];
      const { data: saved, error } = await db.from('chat_messages').insert(rows).select('*');
      if (error) throw new Error(error.message);

      return Response.json({ messages: saved, follow_up, cards });
    } catch (e) {
      if (e instanceof AiError) return Response.json({ error: e.code }, { status: e.status });
      console.error('interview', e);
      return Response.json({ error: 'server_error' }, { status: 500 });
    }
  }),
};
