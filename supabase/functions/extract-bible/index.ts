import '@supabase/functions-js/edge-runtime.d.ts';
import { withSupabase } from '@supabase/server';
import { z } from 'npm:zod@^3';

import { buildContext } from '../_shared/context.ts';
import { AiError, generate } from '../_shared/gemini.ts';

const Input = z.object({
  project_id: z.string().uuid(),
  revision_id: z.string().uuid(),
  new_ids: z.array(z.string().uuid()).min(1).max(20),
});

// Card kinds the model may write from prose, per template (mirror of src/lib/templates.ts).
const KINDS: Record<string, string[]> = {
  novel: ['character', 'world_fact', 'thread'],
  script: ['character'],
  article: ['world_fact'],
  short_post: [],
};

const Card = { kind: z.string(), subject: z.string().max(200), body: z.string().trim().min(1).max(1000) };
const Output = z.object({
  new_cards: z.array(z.object(Card)).max(5),
  updates: z.array(z.object({ card_id: z.string(), body: z.string().trim().min(1).max(1000) })).max(5),
  paid_threads: z.array(z.string()).max(5),
  contradictions: z.array(z.object({ card_id: z.string(), body: z.string().trim().min(1).max(1000) })).max(5),
});
const cardSchema = {
  type: 'object',
  properties: { kind: { type: 'string' }, subject: { type: 'string' }, body: { type: 'string' } },
  required: ['kind', 'subject', 'body'],
  additionalProperties: false,
};
const change = {
  type: 'object',
  properties: { card_id: { type: 'string' }, body: { type: 'string', description: 'The full new card text.' } },
  required: ['card_id', 'body'],
  additionalProperties: false,
};
const OUTPUT_SCHEMA = {
  type: 'object',
  properties: {
    new_cards: { type: 'array', items: cardSchema },
    updates: { type: 'array', items: change },
    paid_threads: { type: 'array', items: { type: 'string' }, description: 'ids of open thread cards the kept prose resolves.' },
    contradictions: { type: 'array', items: change, description: 'Cards the kept prose contradicts, with the text the card would need.' },
  },
  required: ['new_cards', 'updates', 'paid_threads', 'contradictions'],
  additionalProperties: false,
};

type Row = { id: string; kind: string; subject: string | null; body: string; author_owned: boolean; status: string; thread_state: string | null };

export default {
  fetch: withSupabase({ auth: 'user' }, async (req, ctx) => {
    const parsed = Input.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return Response.json({ error: 'bad_input' }, { status: 400 });
    const { project_id, revision_id, new_ids } = parsed.data;
    const db = ctx.supabase;

    try {
      const { data: rev, error: re } = await db.from('revisions').select('id, section_id, status').eq('id', revision_id).single();
      if (re) throw new Error(re.message);
      if (rev.status !== 'kept') return Response.json({ applied: [], pending: [] });

      const built = await buildContext(db, { projectId: project_id, sectionId: rev.section_id, targetIds: new_ids });
      const kinds = KINDS[built.project.type] ?? [];
      if (!kinds.length) return Response.json({ applied: [], pending: [] });

      const { data: cards, error: ce } = await db
        .from('bible_cards')
        .select('id, kind, subject, body, author_owned, status, thread_state')
        .eq('project_id', project_id)
        .eq('status', 'active');
      if (ce) throw new Error(ce.message);
      const byId = new Map((cards as Row[]).map((c) => [c.id, c]));
      const kept = built.inSection.filter((p) => new_ids.includes(p.id));

      const out = await generate(db, {
        system: 'You keep the story bible in sync with the manuscript. You record facts the prose establishes. You never invent facts the prose does not state.',
        prompt: `${built.context}

# Bible cards with ids
${(cards as Row[]).map((c) => `[id=${c.id}] ${c.kind}${c.author_owned ? ' LOCKED' : ''}${c.thread_state ? ` (${c.thread_state})` : ''}: ${c.subject ? `${c.subject}: ` : ''}${c.body}`).join('\n') || '(none)'}

# The author just kept these paragraphs (marked target above)
${kept.map((p) => `[¶${built.numbers.get(p.id) ?? '-'}] ${p.body}`).join('\n\n')}

# Task
Compare the kept paragraphs with the bible.
- new_cards: facts the kept prose establishes that no card records. Allowed kinds: ${kinds.join(', ')}. A thread is a question or promise the prose plants and leaves open.
- updates: cards that are not LOCKED and that the kept prose extends. Give the full new card text.
- paid_threads: ids of open threads the kept prose resolves.
- contradictions: cards (LOCKED or not) the kept prose contradicts, with the text the card would need to match the prose.
Record only what the kept paragraphs state. Most keeps change nothing; return empty lists then. One sentence per card, under 40 words.
Return JSON matching the schema.`,
        schema: OUTPUT_SCHEMA,
        validate: Output,
      });

      // The author may have pressed Undo while the model was working.
      const { data: still } = await db.from('revisions').select('status').eq('id', revision_id).single();
      if (still?.status !== 'kept') return Response.json({ applied: [], pending: [] });

      const source = { origin: 'auto_from_prose', source_revision_id: revision_id, source_paragraph_id: kept[0]?.id ?? null };
      const applied: { action: 'create' | 'update' | 'paid_off'; card: unknown }[] = [];
      const pending: unknown[] = [];
      const insert = async (row: Record<string, unknown>) => {
        const { data, error } = await db.from('bible_cards').insert({ project_id, ...source, ...row }).select('*').single();
        if (error) throw new Error(error.message);
        return data;
      };

      for (const c of out.new_cards) {
        if (!kinds.includes(c.kind)) continue;
        const thread = c.kind === 'thread';
        applied.push({
          action: 'create',
          card: await insert({
            kind: c.kind,
            subject: c.subject.trim() || null,
            body: c.body,
            status: 'active',
            thread_state: thread ? 'open' : null,
            planted_section_id: thread ? rev.section_id : null,
          }),
        });
      }

      // A change to a LOCKED card is only ever a suggestion.
      const suggest = async (card: Row, body: string) =>
        pending.push(await insert({ kind: card.kind, subject: card.subject, body, status: 'pending', thread_state: card.kind === 'thread' ? card.thread_state : null }));

      for (const u of out.updates) {
        const card = byId.get(u.card_id);
        if (!card || card.body === u.body) continue;
        if (card.author_owned) {
          await suggest(card, u.body);
          continue;
        }
        const { data, error } = await db
          .from('bible_cards')
          .update({ body: u.body, source_revision_id: revision_id })
          .eq('id', card.id)
          .select('*')
          .single();
        if (error) throw new Error(error.message);
        applied.push({ action: 'update', card: data });
      }

      for (const id of out.paid_threads) {
        const card = byId.get(id);
        if (!card || card.kind !== 'thread' || card.thread_state !== 'open') continue;
        const { data, error } = await db
          .from('bible_cards')
          .update({ thread_state: 'paid_off', paid_section_id: rev.section_id, source_revision_id: revision_id })
          .eq('id', id)
          .select('*')
          .single();
        if (error) throw new Error(error.message);
        applied.push({ action: 'paid_off', card: data });
      }

      for (const c of out.contradictions) {
        const card = byId.get(c.card_id);
        if (card) await suggest(card, c.body);
      }

      return Response.json({ applied, pending });
    } catch (e) {
      if (e instanceof AiError) return Response.json({ error: e.code }, { status: e.status });
      console.error('extract-bible', e);
      return Response.json({ error: 'server_error' }, { status: 500 });
    }
  }),
};
