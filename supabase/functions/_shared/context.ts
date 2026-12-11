import type { SupabaseClient } from 'npm:@supabase/supabase-js@^2';

import { embedTexts, nearest, refreshProject } from './embed.ts';

// Context assembly, in the order from docs/specs/03-ai.md. Every query runs with the user's JWT.

const ROLE =
  'You are a ghostwriter. The author owns intent, taste and final approval. You propose. You never decide.';

export const HARD_RULES = [
  'Write no em dashes.',
  "Don't name emotions the intent asks you to show.",
  "Don't end a passage on a summary line.",
  'Never contradict a LOCKED card.',
  'Write prose only inside proposed[].body. The chat reply is conversation, not prose.',
];

export const FORMATTING =
  'Formatting: paragraph text takes inline Markdown, **bold** and *italic* only (no headings, lists, links or underscores for emphasis). Use italics where print would: a stressed word, a character\'s unspoken thought, a title, a foreign word. Use bold rarely. Keep markers the author already has.';

const SAMPLE_WORDS = 600;
const SAMPLES_TOTAL_WORDS = 1800;
const WINDOW_MAX = 30;
const TAIL = 4; // the end of the current section, kept for flow when retrieval picks the rest
const RETRIEVE = 12;
const NAMED_MAX = 150; // paragraphs the author names by number in other sections
const WEAK = 0.3; // below this cosine similarity, nothing counts as close (text-embedding-3-small; tuned in testing)
const PAGE = 1000;

export type Para = { id: string; section_id: string; position: number; kind: string; body: string; version: number; media?: { alt?: string; caption?: string; image_id?: string } | null };
type Section = { id: string; label: string; variant_group: string | null; is_default_variant: boolean; point?: string | null };
type Card = { kind: string; subject: string | null; body: string; author_owned: boolean; thread_state: string | null };

const words = (s: string, n: number) => s.split(/\s+/).slice(0, n).join(' ');

async function fail<T>(q: PromiseLike<{ data: T | null; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return data as T;
}

// Same numbering as src/lib/workspace.tsx displayNumbers: prose only, project-wide, variants share a start.
export function numberParagraphs(sections: Section[], paras: Para[]) {
  const bySection = new Map<string, Para[]>();
  for (const p of paras) bySection.set(p.section_id, [...(bySection.get(p.section_id) ?? []), p]);
  const numbers = new Map<string, number>();
  const groupStart = new Map<string, number>();
  const groupEnd = new Map<string, number>();
  let n = 0;
  for (const s of sections) {
    let start = n;
    if (s.variant_group) {
      if (!groupStart.has(s.variant_group)) groupStart.set(s.variant_group, n);
      start = groupStart.get(s.variant_group)!;
    }
    let k = start;
    for (const p of (bySection.get(s.id) ?? []).sort((a, b) => a.position - b.position)) {
      if (p.kind === 'prose') numbers.set(p.id, ++k);
    }
    if (s.variant_group) {
      if (s.is_default_variant) groupEnd.set(s.variant_group, k);
      n = groupEnd.get(s.variant_group) ?? Math.max(n, k);
    } else n = k;
  }
  return numbers;
}

export async function allParagraphs(supabase: SupabaseClient, sectionIds: string[]) {
  const rows: Para[] = [];
  for (let from = 0; ; from += PAGE) {
    const data = await fail<Para[]>(
      supabase
        .from('paragraphs')
        .select('id, section_id, position, kind, body, media, version')
        .in('section_id', sectionIds)
        .order('section_id')
        .order('position')
        .range(from, from + PAGE - 1),
    );
    rows.push(...data);
    if (data.length < PAGE) return rows;
  }
}

export async function buildContext(
  supabase: SupabaseClient,
  // query: the author's chat message; with nothing targeted, it drives retrieval instead of a fixed window (spec 13).
  opts: { projectId: string; sectionId: string; targetIds?: string[]; insertAfter?: string | null; mentions?: number[]; query?: string },
) {
  const [project, sections, cards, profiles, chat] = await Promise.all([
    fail<{ id: string; type: string; title: string; canon_fidelity: string | null; interview: { description?: string } | null }>(
      supabase.from('projects').select('id, type, title, canon_fidelity, interview').eq('id', opts.projectId).single(),
    ),
    fail<Section[]>(
      supabase.from('sections').select('id, label, variant_group, is_default_variant, point').eq('project_id', opts.projectId).order('position'),
    ),
    fail<Card[]>(
      supabase.from('bible_cards').select('kind, subject, body, author_owned, thread_state').eq('project_id', opts.projectId).eq('status', 'active'),
    ),
    fail<{ id: string; project_id: string | null; rules: { text: string; on: boolean }[]; banned_words: string[]; watch_words?: string[]; notes: string | null; voice_samples: { title: string; body: string }[] }[]>(
      supabase
        .from('voice_profiles')
        .select('id, project_id, rules, banned_words, watch_words, notes, voice_samples(title, body)')
        .is('project_id', null),
    ),
    fail<{ role: string; body: string }[]>(
      supabase.from('chat_messages').select('role, body').eq('project_id', opts.projectId).order('created_at', { ascending: false }).limit(12),
    ),
  ]);

  const section = sections.find((s) => s.id === opts.sectionId);
  if (!section) throw new Error('Section not found in this project.');

  const paras = await allParagraphs(supabase, sections.map((s) => s.id));
  const numbers = numberParagraphs(sections, paras);
  const inSection = paras.filter((p) => p.section_id === section.id).sort((a, b) => a.position - b.position);

  let window: Para[];
  // With nothing selected, paragraphs the message names by number ("¶6") become the targets.
  const mentioned = new Set(opts.mentions ?? []);
  const targets = new Set(
    opts.targetIds?.length ? opts.targetIds : inSection.filter((p) => mentioned.has(numbers.get(p.id) ?? -1)).map((p) => p.id),
  );
  const anchors = new Set([...targets, ...(opts.insertAfter ? [opts.insertAfter] : [])]);
  const idx = inSection.map((p, i) => (anchors.has(p.id) ? i : -1)).filter((i) => i >= 0);
  if (idx.length) {
    const lo = Math.max(0, Math.min(...idx) - 6);
    const hi = Math.min(inSection.length, Math.max(...idx) + 4);
    window = inSection.slice(lo, hi).slice(0, WINDOW_MAX);
  } else if (opts.query) {
    window = inSection.slice(-TAIL);
  } else {
    window = inSection.slice(-20);
  }

  // Sections the message names: "chapter 3", "ch. 2", "section 1", or a section's label ("Salt").
  const ordered = sections.filter((s) => s.is_default_variant !== false);
  const q = opts.query ?? '';
  const namedSections = new Set<string>();
  for (const m of q.matchAll(/\b(?:chapters?|ch\.?|sections?|parts?)\s*(\d{1,3})(?:\s*(?:,|and|&|or)\s*(\d{1,3}))?/gi)) {
    for (const n of [m[1], m[2]]) if (n && ordered[Number(n) - 1]) namedSections.add(ordered[Number(n) - 1].id);
  }
  const lower = q.toLowerCase();
  for (const s of ordered) {
    const label = s.label.trim().toLowerCase();
    if (label.length >= 3 && new RegExp(`\\b${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(lower)) namedSections.add(s.id);
  }

  // "Dark (chapter 3)": the author names sections by number as often as by label.
  const unit = project.type === 'short_post' ? 'post' : project.type === 'article' ? 'section' : 'chapter';
  const place = (id: string) => {
    const s = sections.find((x) => x.id === id);
    const n = ordered.findIndex((x) => x.id === id) + 1;
    return n ? `${s?.label ?? ''} (${unit} ${n})` : (s?.label ?? '');
  };

  // The author named the open section ("chapter 3" while in it): read all of it, not just the tail.
  if (!idx.length && namedSections.has(section.id)) window = inSection.slice(0, WINDOW_MAX);

  // Paragraphs the author named by number, or by naming their section, that sit in other sections: read them as asked.
  const named = paras
    .filter(
      (p) =>
        p.kind === 'prose' &&
        p.section_id !== opts.sectionId &&
        (mentioned.has(numbers.get(p.id) ?? -1) || namedSections.has(p.section_id)),
    )
    .slice(0, NAMED_MAX);

  // Retrieval (spec 13): the passages nearest the message, from anywhere, plus their neighbours for flow.
  let retrieval: { weak: boolean; block: string } | null = null;
  if (!idx.length && !named.length && opts.query) {
    try {
      await refreshProject(supabase, opts.projectId);
      const [vec] = await embedTexts(supabase, [opts.query]);
      const hits = await nearest(supabase, opts.projectId, vec, RETRIEVE, 'paragraph', window.map((p) => p.id));
      const weak = !hits.length || hits[0].similarity < WEAK;
      const order = new Map(paras.map((p, i) => [p.id, i]));
      const keep = new Set<string>();
      for (const h of weak ? [] : hits) {
        const i = order.get(h.source_id);
        if (i === undefined) continue;
        for (const j of [i - 1, i, i + 1]) {
          const p = paras[j];
          if (p && p.section_id === paras[i].section_id && p.kind === 'prose') keep.add(p.id);
        }
      }
      const picked = paras.filter((p) => keep.has(p.id) && !window.some((w) => w.id === p.id));
      retrieval = {
        weak,
        block: weak
          ? "# Passages that match the author's message\n(nothing close was found)"
          : `# Passages that match the author's message (from anywhere in the work)\n${picked
              .map((p) => `[¶${numbers.get(p.id) ?? '-'} id=${p.id} · ${place(p.section_id)}] ${p.body}`)
              .join('\n\n')}`,
      };
    } catch (e) {
      console.error('retrieval', e);
      window = inSection.slice(-20);
    }
  }

  // One voice per author; project refinements come from the Never list below.
  const profile = profiles.find((p) => p.project_id === null);
  let budget = SAMPLES_TOTAL_WORDS;
  const samples: string[] = [];
  for (const s of (profile?.voice_samples ?? []).slice(0, 3)) {
    if (budget <= 0) break;
    const text = words(s.body, Math.min(SAMPLE_WORDS, budget));
    budget -= text.split(/\s+/).length;
    samples.push(`"${s.title}":\n${text}`);
  }

  const never = cards.filter((c) => c.kind === 'negative_constraint' || c.kind === 'style_rule');
  const bibleKinds: [string, string][] = [
    ['premise', 'Premise'],
    ['canon_rule', 'Canon rules'],
    ['character', 'Characters'],
    ['theme', "Themes (what the story is about underneath; let scenes carry them, never state them)"],
    ['world_fact', 'World facts'],
  ];
  const cardLine = (c: Card) => `- ${c.author_owned ? '[LOCKED] ' : ''}${c.subject ? `${c.subject}: ` : ''}${c.body}`;

  const parts: string[] = [];
  parts.push(`# Voice\n${[
    ...(profile?.rules ?? []).filter((r) => r.on).map((r) => `- ${r.text}`),
    profile?.banned_words?.length ? `- Banned words: ${profile.banned_words.join(', ')}` : '',
    profile?.watch_words?.length ? `- Words the author is cutting back. Use each rarely, and never twice in one passage: ${profile.watch_words.join(', ')}` : '',
    profile?.notes ? `- Notes: ${profile.notes}` : '',
  ].filter(Boolean).join('\n') || '(no voice rules yet)'}${samples.length ? `\n\n## Samples of the author's writing\n${samples.join('\n\n')}` : ''}`);
  if (project.interview?.description) parts.push(`# The author's description of this project\n${project.interview.description}`);
  // Channels (spec 16): a post's point is what this post is for.
  if (section.point) parts.push(`# What this post says (the author's point)\n${section.point}`);
  if (never.length) parts.push(`# Never\n${never.map((c, i) => `${i + 1}. ${c.body}`).join('\n')}`);
  const bible = bibleKinds
    .map(([k, label]) => {
      const list = cards.filter((c) => c.kind === k);
      return list.length ? `## ${label}\n${list.map(cardLine).join('\n')}` : '';
    })
    .filter(Boolean);
  const threads = cards.filter((c) => c.kind === 'thread' && c.thread_state === 'open');
  if (threads.length) bible.push(`## Open threads\n${threads.map(cardLine).join('\n')}`);
  if (bible.length) parts.push(`# Story bible\n${bible.join('\n\n')}`);
  parts.push(
    `# Manuscript: "${project.title}" (${project.type}), ${place(section.id)}, the section open now\n` +
      (window.length
        ? window
            .map((p) => {
              const n = numbers.get(p.id);
              const tag = targets.has(p.id) ? ' (target)' : p.id === opts.insertAfter ? ' (insert after this)' : '';
              if (p.kind === 'break') return '[scene break]';
              return `[¶${n ?? '-'} id=${p.id}${tag}] ${p.body}`;
            })
            .join('\n\n')
        : '(this section is empty)'),
  );
  if (named.length) {
    parts.push(
      `# Paragraphs the author named (from other sections)\n${named
        .map((p) => `[¶${numbers.get(p.id) ?? '-'} id=${p.id} · ${place(p.section_id)}] ${p.body}`)
        .join('\n\n')}`,
    );
  }
  if (retrieval) parts.push(retrieval.block);
  if (chat.length) {
    parts.push(`# Recent chat\n${chat.reverse().map((m) => `${m.role === 'user' ? 'Author' : 'You'}: ${m.body}`).join('\n')}`);
  }

  const system = `${ROLE}\n\nHard rules:\n${HARD_RULES.map((r) => `- ${r}`).join('\n')}\n\n${FORMATTING}`;
  return { system, context: parts.join('\n\n'), project, section, sections, numbers, inSection, paras, banned: profile?.banned_words ?? [], retrieval };
}
