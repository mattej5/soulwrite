import type { SupabaseClient } from 'npm:@supabase/supabase-js@^2';
import { z } from 'npm:zod@^3';

import { embedTexts, nearest, refreshProject } from './embed.ts';
import { generate, reviewModel } from './gemini.ts';

// docs/specs/13-continuity.md, "The reviewer": retrieved passages + a cheap model, notes not scores.
export const KINDS = ['fact', 'rule', 'character', 'timeline', 'knowledge'] as const;
export type ReviewNote = { kind: (typeof KINDS)[number]; note: string; quote: string; evidence: string[] };

export const norm = (t: string) =>
  t.toLowerCase().replace(/[\u2018\u2019\u201C\u201D"']/g, '').replace(/[\u2014\u2013-]/g, ' ').replace(/\s+/g, ' ').trim();

const PASSAGES = 12;
const STORY_KINDS = ['premise', 'character', 'canon_rule', 'world_fact', 'thread'];
const CARDS = 6;

const Output = z.object({
  notes: z
    .array(
      z.object({
        kind: z.enum(KINDS),
        note: z.string().min(1).max(600),
        quote: z.string().max(400),
        evidence_quote: z.string().max(400),
        evidence: z.array(z.string()).max(6),
      }),
    )
    .max(8),
});
const SCHEMA = {
  type: 'object',
  properties: {
    notes: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: [...KINDS] },
          note: { type: 'string' },
          quote: { type: 'string', description: 'Exact words from the text under review that conflict.' },
          evidence_quote: { type: 'string', description: 'Exact words from the earlier passage or card they conflict with.' },
          evidence: { type: 'array', items: { type: 'string' }, description: 'ids of the passages or cards the text conflicts with.' },
        },
        required: ['kind', 'note', 'quote', 'evidence_quote', 'evidence'],
        additionalProperties: false,
      },
    },
  },
  required: ['notes'],
  additionalProperties: false,
};

const SYSTEM =
  'You check a passage of fiction or prose for continuity against earlier passages and the story bible. You never rewrite and never judge quality. You report contradictions.';

export async function reviewText(
  db: SupabaseClient,
  opts: {
    projectId: string;
    text: string;
    label: string; // how to name the text under review, e.g. "the proposal for ¶6" or "¶40 to ¶49"
    exclude: string[]; // the text itself and its neighbours
    numbers: Map<string, number>;
    sectionLabels: Map<string, string>;
    fresh?: boolean; // embeddings already refreshed by the caller
  },
): Promise<ReviewNote[]> {
  const t0 = Date.now();
  if (!opts.fresh) await refreshProject(db, opts.projectId);
  const t1 = Date.now();
  const [vector] = await embedTexts(db, [opts.text]);
  const t2 = Date.now();
  const [hitsP, hitsC] = await Promise.all([
    nearest(db, opts.projectId, vector, PASSAGES, 'paragraph', opts.exclude),
    nearest(db, opts.projectId, vector, CARDS, 'card'),
  ]);

  const [{ data: paras }, { data: cards }, { data: locked }] = await Promise.all([
    hitsP.length ? db.from('paragraphs').select('id, section_id, body').in('id', hitsP.map((h) => h.source_id)) : Promise.resolve({ data: [] }),
    hitsC.length ? db.from('bible_cards').select('id, kind, subject, body, author_owned').in('id', hitsC.map((h) => h.source_id)) : Promise.resolve({ data: [] }),
    db.from('bible_cards').select('id, kind, subject, body').eq('project_id', opts.projectId).eq('status', 'active').in('kind', STORY_KINDS).or('author_owned.eq.true,kind.eq.canon_rule'),
  ]);
  // Style rules and Never cards are about how new text is written; the deterministic scan handles them.
  const story = (cards ?? []).filter((c) => STORY_KINDS.includes(c.kind));
  const cardRows = [...story, ...(locked ?? []).filter((l) => !story.some((c) => c.id === l.id))];
  const pRows = (paras ?? []).sort((a, b) => (opts.numbers.get(a.id) ?? 0) - (opts.numbers.get(b.id) ?? 0));

  const passageLine = (p: { id: string; section_id: string; body: string }) =>
    `[id=${p.id}] ¶${opts.numbers.get(p.id) ?? '?'} (${opts.sectionLabels.get(p.section_id) ?? 'section'}): ${p.body}`;
  const cardLine = (c: { id: string; kind: string; subject: string | null; body: string }) =>
    `[id=${c.id}] ${c.kind}${c.subject ? ` (${c.subject})` : ''}: ${c.body}`;

  const t3 = Date.now();
  const out = await generate(db, {
    model: reviewModel(),
    system: SYSTEM,
    prompt: `# Earlier passages from the same work
${pRows.map(passageLine).join('\n\n') || '(none)'}

# Story bible
${cardRows.map(cardLine).join('\n') || '(none)'}

# Text under review: ${opts.label}
${opts.text}

# Task
List contradictions between the text under review and the passages or bible above. Kinds:
- fact: a stated fact differs (a place, an object, a number, who did what).
- rule: a canon rule or a locked card is broken (spelling and number of canon terms included).
- character: a character acts against how they act everywhere else. Phrase it as a question, because it may be intended.
- timeline: events happen in an impossible order or at an impossible time.
- knowledge: a character knows something they could not know yet.
Each note names both sides by ¶ number, never by id, for example: "¶612 says the bridge was burned; this has Link crossing it."
For each note, copy the exact conflicting words into quote (from the text under review) and evidence_quote (from the passage or card), and put the ids of the conflicting passages or cards in evidence.
Report only direct contradictions: both statements cannot be true at once. These are NOT contradictions:
- Different spans for different things (hidden for seven years, out of hiding for six months).
- A list of canon terms names terms to use; it does not forbid other words.
- Something the passages don't mention, or a step the reader can fill in.
- One character saying something false or mistaken; that is the character, not the text.
An empty list is the usual answer. Never comment on style, punctuation or quality. Write no em dashes.
Return JSON matching the schema.`,
    schema: SCHEMA,
    validate: Output,
  });

  console.log('review timing', JSON.stringify({ model: reviewModel(), refresh: t1 - t0, embed: t2 - t1, retrieve: t3 - t2, model_ms: Date.now() - t3, notes: out.notes.length }));
  // A note survives only if both quotes really appear: the text side in the text, the other side in what was retrieved.
  const reviewed = norm(opts.text);
  const sources = [...pRows.map((p) => ({ id: p.id, text: norm(p.body) })), ...cardRows.map((c) => ({ id: c.id, text: norm(`${c.subject ?? ''} ${c.body}`) }))];
  return out.notes
    .filter((n) => n.quote.trim() && n.evidence_quote.trim() && reviewed.includes(norm(n.quote)))
    .map((n) => {
      const q = norm(n.evidence_quote);
      const matched = sources.filter((src) => src.text.includes(q)).map((src) => src.id);
      return matched.length ? { kind: n.kind, quote: n.quote, note: n.note.replace(/\s*\(?\b(id=)?[0-9a-f]{8}-[0-9a-f-]{27}\)?/gi, ''), evidence: matched } : null;
    })
    .filter((n): n is ReviewNote => n !== null);
}
