import '@supabase/functions-js/edge-runtime.d.ts';
import { withSupabase } from '@supabase/server';
import { z } from 'npm:zod@^3';

import { buildContext } from '../_shared/context.ts';
import { AiError, generate } from '../_shared/gemini.ts';
import { bibleCheck, CONTINUITY_SCHEMA, PROPOSED_SCHEMA, saveRevision, spanRange } from '../_shared/proposal.ts';

const Input = z.object({
  project_id: z.string().uuid(),
  section_id: z.string().uuid(),
  message: z.string().trim().min(1).max(20000),
  selected_ids: z.array(z.string().uuid()).max(30).optional(),
  // Short post hook beat (06-templates.md): chat works only on the hook.
  mode: z.enum(['chat', 'hook']).default('chat'),
  hook_id: z.string().uuid().nullish(),
  platform: z.string().max(20).nullish(),
  cutoff: z.number().int().min(1).max(5000).nullish(),
});

// Card kinds chat may suggest, per template (mirror of src/lib/templates.ts).
const CARD_KINDS: Record<string, string[]> = {
  novel: ['premise', 'character', 'canon_rule', 'theme', 'style_rule', 'negative_constraint', 'world_fact', 'thread'],
  article: ['premise', 'world_fact', 'style_rule', 'negative_constraint'],
  script: ['premise', 'character', 'style_rule', 'negative_constraint'],
  short_post: ['style_rule', 'negative_constraint'],
};

// docs/specs/12-chat-actions.md: every action lands as something the author decides on.
const Output = z.object({
  reply: z.string().min(1).max(4000),
  range_suggestion: z.object({ paragraph_ids: z.array(z.string()).max(20), reason: z.string().max(200) }),
  make_proposal: z.boolean(),
  proposal: z.object({
    range_ids: z.array(z.string()).max(40),
    insert_after: z.string(),
    at_start: z.boolean(),
    intent: z.string().max(1000),
    proposed: z.array(z.object({ body: z.string().max(4000) })).max(400),
    continuity_note: z.string().max(400),
  }),
  brief: z.object({ who: z.string().max(400), what_changes: z.string().max(400), angle: z.string().max(400), specific: z.string().max(400) }),
  card_suggestions: z.array(z.object({ kind: z.string(), subject: z.string().max(200), body: z.string().max(1000) })).max(5),
  new_section: z.object({ label: z.string().max(200) }),
  save_idea: z.object({ body: z.string().max(4000) }),
  hook_options: z.array(z.string().max(1000)).max(3),
  answer_options: z.array(z.string().max(200)).max(4),
});

const str = (description: string) => ({ type: 'string', description });
const OUTPUT_SCHEMA = {
  type: 'object',
  properties: {
    reply: str('Your conversational answer to the author. Not manuscript prose.'),
    range_suggestion: {
      type: 'object',
      description: 'For vague feedback about existing text: the paragraphs you think the author means. Otherwise an empty list and an empty reason.',
      properties: { paragraph_ids: { type: 'array', items: { type: 'string' } }, reason: str('Why these paragraphs, max 80 characters.') },
      required: ['paragraph_ids', 'reason'],
      additionalProperties: false,
    },
    make_proposal: { type: 'boolean', description: 'True only when you are drafting new or changed prose in this reply.' },
    proposal: {
      type: 'object',
      description: 'Filled only when make_proposal is true. Otherwise empty strings, empty arrays and false.',
      properties: {
        range_ids: { type: 'array', items: { type: 'string' }, description: 'ids of paragraphs to replace, from the manuscript above.' },
        insert_after: str('For additions with no range: the id to insert after. Otherwise empty.'),
        at_start: { type: 'boolean', description: 'True to place new prose at the very start of the section, for example when it is empty.' },
        intent: str("The author's intent in a short phrase."),
        proposed: PROPOSED_SCHEMA,
        continuity_note: CONTINUITY_SCHEMA,
      },
      required: ['range_ids', 'insert_after', 'at_start', 'intent', 'proposed', 'continuity_note'],
      additionalProperties: false,
    },
    brief: {
      type: 'object',
      description: 'What you know for a from-scratch draft. Empty strings for what is still missing.',
      properties: {
        who: str('Who is in it, and whose eyes it is seen through.'),
        what_changes: str('What happens, and what is different by the end.'),
        angle: str('What the author wants the reader to feel or notice, in their words.'),
        specific: str('One detail only this author would put there.'),
      },
      required: ['who', 'what_changes', 'angle', 'specific'],
      additionalProperties: false,
    },
    card_suggestions: {
      type: 'array',
      description: 'Bible cards for facts the author stated or your draft introduced. Empty if none.',
      items: {
        type: 'object',
        properties: { kind: { type: 'string' }, subject: { type: 'string' }, body: { type: 'string' } },
        required: ['kind', 'subject', 'body'],
        additionalProperties: false,
      },
    },
    new_section: {
      type: 'object',
      description: 'Only when the author asks for a new chapter or section: its label. Otherwise an empty label.',
      properties: { label: { type: 'string' } },
      required: ['label'],
      additionalProperties: false,
    },
    save_idea: {
      type: 'object',
      description: 'Only when the author asks to save something as an idea: the idea in the author\'s own words. Otherwise an empty body.',
      properties: { body: { type: 'string' } },
      required: ['body'],
      additionalProperties: false,
    },
    hook_options: { type: 'array', items: { type: 'string' }, description: 'Hook beat only: exactly 3 hook options. Otherwise empty.' },
    answer_options: {
      type: 'array',
      items: { type: 'string' },
      description: 'When the reply asks the author a question: 3 or 4 short answers they can tap, first person, specific, max 12 words each. Otherwise empty.',
    },
  },
  required: ['reply', 'range_suggestion', 'make_proposal', 'proposal', 'brief', 'card_suggestions', 'new_section', 'save_idea', 'hook_options', 'answer_options'],
  additionalProperties: false,
};

// A post starts with questions, not a draft: each answer is something only the author knows.
const postInterview = `Short post, starting from zero: interview the author before drafting, like a sharp editor.
- Fill the brief in this order: angle (the one thing the post says, in their words), specific (a number, a scene, a line someone said, a mistake), who (who it's for and what they should do or feel), what_changes (what the author believes now that they didn't before).
- One question per reply, built on the last answer: push on vague answers ("everyone", "a lot", "it was great") until you get the concrete thing.
- Every question comes with answer_options: 3 or 4 likely answers drawn from the bible, ideas and chat, written as the author would say them, different from each other. The author can tap one or type their own.
- Stop asking when the brief is full, or after 4 questions. Then draft the post: hook first paragraph, short paragraphs, no hashtags unless the Style cards ask for them.

`;

const DRAFT_NOW = `The interview is over: the author has answered enough. Do not ask another question: draft the post now from their answers, set make_proposal, and leave answer_options empty. In the reply, say in one line what you built the draft on; don't mention the number of questions.

`;

const task = (kinds: string[], sectionEmpty: boolean, post: boolean, draftNow = false) => `# Task
Answer the author's message in conversation, as a collaborator who has read everything above.
Keep the reply short: a few sentences, or a short list when they ask for options. Refer to paragraphs by their ¶ number.

Rewrites: if the author asks for changed prose, set make_proposal and draft it. Use the paragraphs marked (target) as the range when there are any; otherwise pick the range from the ids above. The reply says in one or two sentences what you changed, without repeating the prose.

Vague feedback ("not digging how this scene ends") with nothing marked (target): don't draft. Put the paragraphs you think they mean in range_suggestion with a short reason, and ask what they want instead.

${sectionEmpty ? 'This section is empty: the author is starting it from zero. Ignore drafts of it earlier in the chat; they were deleted.\n\n' : ''}${post && sectionEmpty ? postInterview : ''}${draftNow ? DRAFT_NOW : ''}New prose from scratch (a new scene, ${sectionEmpty ? 'this empty section, ' : ''}a first draft): first fill the brief from the bible, the interview and the chat so far.
- If any part of the brief is missing and the author has not said to just draft, do not draft. Ask about one missing part, one question, in the reply, with answer_options. Never send a form.
- When the brief is complete (or the author says "just draft it"), say so in one line and draft. Place it with at_start for an empty section or the start, or insert_after for a spot. There is no length limit: write what the scene needs.
- If you drafted with gaps because the author said to, list the gaps in the continuity note.

Bible: when the author states a fact, or your draft introduces a person, place or rule the bible lacks, suggest a card in card_suggestions. Allowed kinds: ${kinds.join(', ')}. The author decides; nothing is added until they do.
New section: only when the author asks for a new chapter or section, give its label in new_section.
Ideas: only when the author asks to save something as an idea, put it in save_idea in their words.
What you read: when "Passages that match the author's message" are given, answer from them and name the ¶ you read. If that block says nothing close was found and the message needs specific passages, ask which paragraphs to include and suggest selecting them; don't guess.
Truth about what happened: proposals, card suggestions and new sections wait for the author's decision, so never say you added, created or changed them. Say you drafted a proposal, suggested a card, or offered the section. Only a saved idea is done.
Answer options: whenever the reply asks the author a question, give 3 or 4 tappable answers in answer_options. Leave it empty when you ask nothing.
Return JSON matching the schema.`;

const hookTask = (hook: string | null, body: string, platform: string | null, cutoff: number | null) => `# Task: the hook
The author is working the hook of a short post${platform ? ` for ${platform}` : ''}: the first line or two, which decides whether a reader expands the post or scrolls past.
Current hook: ${hook ? `"${hook}"` : '(none yet)'}
Body: ${body ? `\n${body}` : '(none yet)'}

- If the chat, the interview and the body don't give you the one specific the hook should carry (a number, a scene, a line someone said, a mistake), ask for it in one question in the reply and return no options.
- Otherwise return exactly 3 hooks in hook_options. Each is a complete hook in the author's voice, true to the body: never promise what the body does not deliver.${cutoff ? ` Keep each under about ${cutoff} characters, the point where ${platform ?? 'the platform'} cuts the post off behind "more".` : ''}
- The three differ in angle (for example the scene, the claim, the mistake), not in wording.
- No formulas: no "You won't believe", no numbered-list bait, no question the post never answers. No em dashes.
- The reply names the three angles in one line. Never rate or praise a hook.
- If you ask for the specific instead, give 3 or 4 tappable answers in answer_options.
- Leave make_proposal false and every other field empty.
Return JSON matching the schema.`;

export default {
  fetch: withSupabase({ auth: 'user' }, async (req, ctx) => {
    const parsed = Input.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
      console.error('chat bad_input', issues.join('; '));
      return Response.json({ error: 'bad_input', issues }, { status: 400 });
    }
    const { project_id, section_id, message, selected_ids, mode, hook_id, platform, cutoff } = parsed.data;
    const db = ctx.supabase;

    try {
      // "¶6", "¶6-9", "p. 207 to 313", "paragraphs 40 through 52".
      const mentions = [
        ...message.matchAll(/(?:¶|\bpp?\.|\bparagraphs?\b|\bparas?\b)\s*(\d{1,5})(?:\s*(?:[-–]|to|through|thru)\s*(?:¶|pp?\.)?\s*(\d{1,5}))?/gi),
      ].flatMap((m) => {
        const a = Number(m[1]);
        const b = m[2] ? Math.min(Math.max(Number(m[2]), a), a + 149) : a;
        return Array.from({ length: Math.max(1, b - a + 1) }, (_, i) => a + i);
      });
      const built = await buildContext(db, { projectId: project_id, sectionId: section_id, targetIds: selected_ids, mentions, query: message });
      const kinds = CARD_KINDS[built.project.type] ?? [];
      const sectionEmpty = !built.inSection.some((p) => p.kind === 'prose');
      const post = built.project.type === 'short_post';

      // The model loses count of its own questions: after 3 answered interview questions, the next reply drafts.
      let asked = 0;
      if (post && sectionEmpty && mode !== 'hook') {
        const { data: recent } = await db
          .from('chat_messages')
          .select('role, meta')
          .eq('project_id', project_id)
          .order('created_at', { ascending: false })
          .limit(10);
        for (const m of recent ?? []) {
          if (m.role !== 'assistant') continue;
          if (!(m.meta?.answer_options as unknown[] | undefined)?.length) break;
          asked++;
        }
      }

      const prose = built.inSection.filter((p) => p.kind === 'prose');
      const hook = mode === 'hook' ? (prose.find((p) => p.id === hook_id)?.body ?? null) : null;
      const body = prose.filter((p) => p.id !== hook_id).map((p) => p.body).join('\n\n');
      const out = await generate(db, {
        system: built.system,
        prompt: `${built.context}\n\n# Author's message\n${message}\n\n${mode === 'hook' ? hookTask(hook, body, platform ?? null, cutoff ?? null) : task(kinds, sectionEmpty, post, asked >= 3)}`,
        schema: OUTPUT_SCHEMA,
        validate: Output,
      });
      if (mode === 'hook') {
        out.make_proposal = false;
        out.range_suggestion.paragraph_ids = [];
        out.card_suggestions = [];
        out.new_section.label = '';
        out.save_idea.body = '';
      }
      const hook_options = mode === 'hook' ? out.hook_options.map((h) => h.trim()).filter(Boolean).slice(0, 3) : [];

      // A proposal is kept only if its range is real prose in one section: this one, or the one the named paragraphs are in.
      let revision = null;
      let brief = null;
      const proposed = out.proposal.proposed.map((b) => ({ body: b.body.trim() })).filter((b) => b.body);
      if (out.make_proposal && proposed.length) {
        const p = out.proposal;
        let home = built.inSection;
        let homeId = section_id;
        let range = spanRange(home, p.range_ids);
        const elsewhere = range.length ? null : built.paras.find((x) => x.id === p.range_ids[0]);
        if (elsewhere) {
          homeId = elsewhere.section_id;
          home = built.paras.filter((x) => x.section_id === homeId).sort((a, b) => a.position - b.position);
          range = spanRange(home, p.range_ids);
        }
        const after = home.find((x) => x.id === p.insert_after)?.id ?? null;
        const atStart = !range.length && !after && (p.at_start || sectionEmpty);
        if ((range.length || after || atStart) && range.every((x) => x.kind === 'prose')) {
          const check = await bibleCheck(db, { ...built, inSection: home }, range, proposed, after);
          revision = await saveRevision(db, {
            projectId: project_id,
            sectionId: homeId,
            source: 'chat',
            intent: p.intent.trim() || message.slice(0, 200),
            range,
            insertAfter: after,
            proposed,
            continuityNote: p.continuity_note,
            check,
            section: home,
          });
          // A from-scratch draft keeps the brief it was built from (spec 12).
          if (!range.length && Object.values(out.brief).some((v) => v.trim())) brief = out.brief;
        }
      }

      // A range suggestion only counts prose paragraphs in this section, and never alongside a proposal.
      const suggested = revision ? [] : spanRange(built.inSection, out.range_suggestion.paragraph_ids).filter((x) => x.kind === 'prose');
      const range_suggestion = suggested.length ? { ids: suggested.map((x) => x.id), reason: out.range_suggestion.reason.trim().slice(0, 80) } : null;

      // Card suggestions land as pending cards: Add or Not now in the bible.
      const cards = [];
      for (const c of out.card_suggestions) {
        if (!kinds.includes(c.kind) || !c.body.trim()) continue;
        const { data, error } = await db
          .from('bible_cards')
          .insert({
            project_id,
            kind: c.kind,
            subject: c.subject.trim() || null,
            body: c.body.trim(),
            status: 'pending',
            origin: 'chat_suggestion',
            thread_state: c.kind === 'thread' ? 'open' : null,
            planted_section_id: c.kind === 'thread' ? section_id : null,
          })
          .select('*')
          .single();
        if (error) throw new Error(error.message);
        cards.push(data);
      }

      const new_section = out.new_section.label.trim() ? { label: out.new_section.label.trim().slice(0, 200) } : null;

      // An idea is the author's own words, so it is saved right away; the client offers Undo.
      let idea = null;
      if (out.save_idea.body.trim()) {
        const { data, error } = await db.from('ideas').insert({ body: out.save_idea.body.trim(), project_id }).select('*').single();
        if (error) throw new Error(error.message);
        idea = data;
      }

      const meta: Record<string, unknown> = {};
      if (revision) meta.revision_id = revision.id;
      else if (range_suggestion) meta.range_suggestion = range_suggestion;
      if (brief) meta.brief = brief;
      if (cards.length) meta.card_ids = cards.map((c) => c.id);
      if (new_section) meta.new_section = new_section;
      if (idea) meta.idea_id = idea.id;
      if (hook_options.length) meta.hook_options = hook_options;
      const answer_options = hook_options.length ? [] : out.answer_options.map((a) => a.trim()).filter(Boolean).slice(0, 4);
      if (answer_options.length) meta.answer_options = answer_options;

      // Saved only after a good reply, so a failed call leaves no half-finished exchange.
      const now = Date.now();
      const { data: rows, error } = await db
        .from('chat_messages')
        .insert([
          { project_id, role: 'user', body: message, meta: selected_ids?.length ? { selected_ids } : {}, created_at: new Date(now).toISOString() },
          { project_id, role: 'assistant', body: out.reply, meta, created_at: new Date(now + 1).toISOString() },
        ])
        .select('*');
      if (error) throw new Error(error.message);

      return Response.json({ messages: rows, revision, range_suggestion, cards, new_section, idea, hook_options, answer_options });
    } catch (e) {
      if (e instanceof AiError) return Response.json({ error: e.code }, { status: e.status });
      console.error('chat', e);
      return Response.json({ error: 'server_error' }, { status: 500 });
    }
  }),
};
