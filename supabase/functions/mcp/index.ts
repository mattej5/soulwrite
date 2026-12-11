import '@supabase/functions-js/edge-runtime.d.ts';
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { pipeline } from '@supabase/middleware';
import { withOAuthProtectedResource, withSupabase } from '@supabase/server';
import type { SupabaseClient } from 'npm:@supabase/supabase-js@^2';
import { z } from 'npm:zod@^4.3.6';

import { allParagraphs, numberParagraphs, type Para } from '../_shared/context.ts';
import { MAX_RANGE, saveRevision, spanRange } from '../_shared/proposal.ts';
import { scan } from '../_shared/scan.ts';
import { CORPUS_WORDS, FREQ } from '../_shared/english-freq.ts';
import { computeStats, findWord, makeUsual, pickToChange, unusualWords } from '../_shared/wordstats.ts';

const usual = makeUsual(FREQ, CORPUS_WORDS);

// docs/specs/15-mcp.md: the author's own AI acts as the author. Every query runs under RLS.
// Nothing here calls SoulWrite's model; the outside AI writes the text.

const INSTRUCTIONS = `SoulWrite is the author's writing workspace. You act for the author.
- Read before you write: read_section for the passage, get_bible for canon, get_voice for how the author writes.
- Paragraphs are numbered ¶1, ¶2... across the whole project. Refer to them that way. Ids are for tool calls only.
- Writing goes in as a proposal (propose_rewrite, propose_insert). The author keeps or tosses it. Use keep_proposal only when the author tells you to keep it.
- Never use em dashes. Never use the author's banned words (get_voice). Use the author's watch words (get_voice) rarely, and never twice in one passage. Never contradict a locked card ("your angle") or a canon rule.
- Write in the author's voice, not yours. Short, concrete, specific.
- Paragraph text takes inline Markdown, **bold** and *italic* only (no headings, lists or links). Italics where print would use them: a stressed word, an unspoken thought, a title, a foreign word. Bold rarely. Keep markers the author already has.
- To cut back an overused word: word_stats (sort "unusual" lists words used far more than everyday English, where model habits show), then find_word with keep (how many uses stay), then one propose_rewrite per listed paragraph. Vary the replacements, or rephrase so the word is not needed.
- The author keeps three kinds of images: chapter headings (one per chapter), references (maps, floor plans, family trees) and art (a character, a scene). list_images shows them; get_image lets you see one. Every image needs a plain description (alt text) of what it shows.`;

const CARD_KINDS = ['premise', 'character', 'canon_rule', 'theme', 'style_rule', 'negative_constraint', 'world_fact', 'thread'] as const;
const IDEA_KINDS = ['line', 'hook', 'scene', 'twist', 'image', 'post', 'article'] as const;
const PROJECT_TYPES = ['novel', 'article', 'script', 'short_post'] as const;
const SECTION_LABEL: Record<(typeof PROJECT_TYPES)[number], string> = { novel: 'Chapter 1', article: 'Section 1', script: 'Segment 1', short_post: 'Untitled post' };

type Result = { content: ({ type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string })[]; isError?: boolean };
const text = (value: unknown): Result => ({ content: [{ type: 'text' as const, text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }] });
const fail = (message: string): Result => ({ content: [{ type: 'text' as const, text: message }], isError: true });

async function rows<T>(q: PromiseLike<{ data: T | null; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return data as T;
}

type Section = { id: string; label: string; position: number; variant_group: string | null; is_default_variant: boolean; point: string | null; posted_at: string | null };

async function loadProject(db: SupabaseClient, projectId: string) {
  const sections = await rows<Section[]>(
    db.from('sections').select('id, label, position, variant_group, is_default_variant, point, posted_at').eq('project_id', projectId).order('position'),
  );
  const paras = sections.length ? await allParagraphs(db, sections.map((s) => s.id)) : [];
  const numbers = numberParagraphs(sections, paras);
  const bySection = new Map<string, Para[]>();
  for (const p of paras) bySection.set(p.section_id, [...(bySection.get(p.section_id) ?? []), p]);
  for (const list of bySection.values()) list.sort((a, b) => a.position - b.position);
  return { sections, numbers, bySection };
}

function statParagraphs({ sections, bySection }: Awaited<ReturnType<typeof loadProject>>) {
  return sections
    .filter((s) => !s.variant_group || s.is_default_variant)
    .flatMap((s) => (bySection.get(s.id) ?? []).filter((p) => p.kind === 'prose' && p.body.trim()));
}

async function projectOfSection(db: SupabaseClient, sectionId: string) {
  const s = await rows<{ project_id: string } | null>(db.from('sections').select('project_id').eq('id', sectionId).maybeSingle());
  if (!s) throw new Error('No section with that id in your projects.');
  return s.project_id;
}

async function wordLists(db: SupabaseClient) {
  const v = await rows<{ watch_words: string[]; ignored_words: string[] } | null>(db.from('voice_profiles').select('watch_words, ignored_words').is('project_id', null).maybeSingle());
  return { watch_words: v?.watch_words ?? [], ignored_words: v?.ignored_words ?? [] };
}

async function banned(db: SupabaseClient) {
  const v = await rows<{ banned_words: string[] } | null>(db.from('voice_profiles').select('banned_words').is('project_id', null).maybeSingle());
  return v?.banned_words ?? [];
}

const line = (p: Para, n: number | undefined) =>
  p.kind === 'prose'
    ? `¶${n ?? '?'} [${p.id}] ${p.body}`
    : p.kind === 'image'
      ? `(image) [${p.id}] ${p.media?.alt ?? ''}${p.media?.caption ? ` (caption: ${p.media.caption})` : ''}`
      : `(${p.kind}) [${p.id}] ${p.body}`;

// docs/specs/17-images.md
const BUCKET = 'story-media';
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const IMAGE_KINDS = ['heading', 'reference', 'art'] as const;
const GAP = 1024;
type StoryImage = { id: string; project_id: string; section_id: string | null; kind: string; path: string; title: string | null; alt: string; width: number | null; height: number | null; source: string; created_at: string };

// Type and size from the file's own bytes; the declared content type is not trusted.
function sniff(b: Uint8Array): { mime: string; ext: string; width: number | null; height: number | null } | null {
  const u16 = (i: number) => (b[i] << 8) | b[i + 1];
  const u32 = (i: number) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
  const le16 = (i: number) => b[i] | (b[i + 1] << 8);
  const ascii = (i: number, n: number) => String.fromCharCode(...b.slice(i, i + n));
  if (b.length > 24 && ascii(1, 3) === 'PNG') return { mime: 'image/png', ext: 'png', width: u32(16), height: u32(20) };
  if (b.length > 10 && ascii(0, 3) === 'GIF') return { mime: 'image/gif', ext: 'gif', width: le16(6), height: le16(8) };
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1];
      if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { mime: 'image/jpeg', ext: 'jpg', width: u16(i + 7), height: u16(i + 5) };
      i += 2 + u16(i + 2);
    }
    return { mime: 'image/jpeg', ext: 'jpg', width: null, height: null };
  }
  if (b.length > 30 && ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') {
    const kind = ascii(12, 4);
    if (kind === 'VP8X') return { mime: 'image/webp', ext: 'webp', width: 1 + (b[24] | (b[25] << 8) | (b[26] << 16)), height: 1 + (b[27] | (b[28] << 8) | (b[29] << 16)) };
    if (kind === 'VP8 ') return { mime: 'image/webp', ext: 'webp', width: le16(26) & 0x3fff, height: le16(28) & 0x3fff };
    if (kind === 'VP8L') return { mime: 'image/webp', ext: 'webp', width: 1 + (le16(21) & 0x3fff), height: 1 + (((le16(22) >> 6) | (b[24] << 10)) & 0x3fff) };
    return { mime: 'image/webp', ext: 'webp', width: null, height: null };
  }
  return null;
}

const base64 = (b: Uint8Array) => {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
};

// Public https hosts only: no localhost, no IP literals, no redirects.
async function fetchImage(url: string): Promise<Uint8Array> {
  const u = new URL(url);
  const host = u.hostname.toLowerCase();
  if (u.protocol !== 'https:' || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal') || /^[\d.]+$/.test(host) || host.includes(':')) {
    throw new Error('source_url must be a public https address.');
  }
  const res = await fetch(u, { redirect: 'error', signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`Could not download that image (${res.status}).`);
  if (Number(res.headers.get('content-length') ?? 0) > MAX_IMAGE_BYTES) throw new Error('That image is over 10 MB.');
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.length > MAX_IMAGE_BYTES) throw new Error('That image is over 10 MB.');
  return bytes;
}

function register(server: McpServer, db: SupabaseClient) {
  const tool = <S extends z.ZodType>(
    name: string,
    description: string,
    inputSchema: S,
    run: (args: z.infer<S>) => Promise<Result>,
    readOnly = false,
  ) =>
    server.registerTool(name, { description, inputSchema, annotations: { readOnlyHint: readOnly } }, async (args: z.infer<S>) => {
      try {
        return await run(args);
      } catch (e) {
        return fail(e instanceof Error ? e.message : 'Something went wrong.');
      }
    });

  // ---- Read ----------------------------------------------------------------

  tool('list_projects', "List the author's projects, newest first.", z.object({}), async () => {
    const projects = await rows<{ id: string; title: string; type: string; updated_at: string }[]>(
      db.from('projects').select('id, title, type, updated_at').order('updated_at', { ascending: false }),
    );
    const pending = await rows<{ project_id: string }[]>(db.from('revisions').select('project_id').eq('status', 'pending'));
    return text(projects.map((p) => ({ ...p, pending_proposals: pending.filter((r) => r.project_id === p.id).length })));
  }, true);

  tool(
    'get_project',
    'A project: its sections with paragraph ranges, the interview answers, and its length target.',
    z.object({ project_id: z.string().uuid() }),
    async ({ project_id }) => {
      const project = await rows<Record<string, unknown> | null>(
        db.from('projects').select('id, title, type, canon_fidelity, length_target, length_unit, interview').eq('id', project_id).maybeSingle(),
      );
      if (!project) return fail('No project with that id.');
      const { sections, numbers, bySection } = await loadProject(db, project_id);
      return text({
        ...project,
        sections: sections.map((s) => {
          const nums = (bySection.get(s.id) ?? []).map((p) => numbers.get(p.id)).filter((n): n is number => n !== undefined);
          return {
            id: s.id,
            label: s.label,
            variant_group: s.variant_group,
            ...(project.type === 'short_post' ? { point: s.point, posted: s.posted_at } : {}),
            paragraphs: nums.length ? `¶${Math.min(...nums)}–¶${Math.max(...nums)}` : 'empty',
          };
        }),
      });
    },
    true,
  );

  tool(
    'read_section',
    'The paragraphs of a section, numbered, with ids. Give from and to (¶ numbers) to read part of it.',
    z.object({ section_id: z.string().uuid(), from: z.number().int().optional(), to: z.number().int().optional() }),
    async ({ section_id, from, to }) => {
      const projectId = await projectOfSection(db, section_id);
      const { sections, numbers, bySection } = await loadProject(db, projectId);
      const label = sections.find((s) => s.id === section_id)?.label ?? 'Section';
      const list = (bySection.get(section_id) ?? []).filter((p) => {
        const n = numbers.get(p.id);
        if (n === undefined) return from === undefined && to === undefined;
        return (from === undefined || n >= from) && (to === undefined || n <= to);
      });
      return text(`# ${label}\n\n${list.map((p) => line(p, numbers.get(p.id))).join('\n\n') || '(no paragraphs yet)'}`);
    },
    true,
  );

  tool(
    'search_text',
    'Find paragraphs in a project that contain some words. Returns ¶ numbers, sections and the paragraphs.',
    z.object({ project_id: z.string().uuid(), query: z.string().min(2).max(200), limit: z.number().int().min(1).max(50).default(20) }),
    async ({ project_id, query, limit }) => {
      const { sections, numbers, bySection } = await loadProject(db, project_id);
      const label = new Map(sections.map((s) => [s.id, s.label]));
      const words = query.toLowerCase().split(/\s+/).filter(Boolean);
      const hits = [...bySection.values()]
        .flat()
        .filter((p) => p.kind === 'prose' && words.every((w) => p.body.toLowerCase().includes(w)))
        .sort((a, b) => (numbers.get(a.id) ?? 0) - (numbers.get(b.id) ?? 0))
        .slice(0, limit);
      return text(hits.map((p) => `${label.get(p.section_id)} · ${line(p, numbers.get(p.id))}`).join('\n\n') || 'Nothing matched.');
    },
    true,
  );

  tool(
    'word_stats',
    "Writing stats for a project: word count, unique words, variety, words per sentence, and repeated words (common words left out). Each word has `usual`: how many times more often the project uses it than everyday English. sort 'unusual' lists the words that stand out most (the author's 'not a tell' words left out); sort 'count' lists the most used. Watch words are marked. Alternative sections are left out.",
    z.object({
      project_id: z.string().uuid(),
      sort: z.enum(['unusual', 'count']).default('unusual'),
      limit: z.number().int().min(1).max(200).default(40),
      include_names: z.boolean().default(false),
    }),
    async ({ project_id, sort, limit, include_names }) => {
      const stats = computeStats(statParagraphs(await loadProject(db, project_id)), Infinity, usual);
      const lists = await wordLists(db);
      const watch = new Set(lists.watch_words);
      const pool = sort === 'unusual' ? unusualWords(stats.top, lists.ignored_words) : stats.top;
      const top = pool
        .filter((w) => include_names || !w.name)
        .slice(0, limit)
        .map((w) => ({ ...w, ...(watch.has(w.word) ? { watching: true } : {}) }));
      return text({ ...stats, sort, top, watch_words: lists.watch_words });
    },
    true,
  );

  tool(
    'set_watch_word',
    "Add a word to the author's watch list (on: true) or take it off. Watch words are marked in the manuscript and kept rare in new writing. Only when the author asks.",
    z.object({ word: z.string().trim().min(2).max(60), on: z.boolean().default(true) }),
    async ({ word, on }) => {
      const v = await rows<{ id: string; watch_words: string[] } | null>(db.from('voice_profiles').select('id, watch_words').is('project_id', null).maybeSingle());
      if (!v) return fail('No voice profile yet.');
      const w = word.toLowerCase();
      const next = on ? [...new Set([...v.watch_words, w])] : v.watch_words.filter((x) => x !== w);
      await rows(db.from('voice_profiles').update({ watch_words: next }).eq('id', v.id).select('id'));
      return text({ watch_words: next });
    },
  );

  tool(
    'find_word',
    'Every paragraph that uses a word (and its plural or possessive), with ¶ numbers, ids and the text. With keep, also lists which paragraphs to rewrite so that many uses remain (keep 0 removes the word).',
    z.object({ project_id: z.string().uuid(), word: z.string().trim().min(2).max(60), keep: z.number().int().min(0).optional() }),
    async ({ project_id, word, keep }) => {
      const project = await loadProject(db, project_id);
      const { numbers, bySection } = project;
      const occ = findWord(statParagraphs(project), word);
      const body = new Map([...bySection.values()].flat().map((p) => [p.id, p.body]));
      const out = occ.map((o) => ({ number: numbers.get(o.paragraph_id), paragraph_id: o.paragraph_id, section_id: o.section_id, uses: o.count, body: body.get(o.paragraph_id) }));
      const total = occ.reduce((n, o) => n + o.count, 0);
      if (keep === undefined) return text({ word, total, paragraphs: out });
      const change = new Set(pickToChange(occ, keep).map((o) => o.paragraph_id));
      return text({ word, total, keep, rewrite: out.filter((o) => change.has(o.paragraph_id)), leave: out.filter((o) => !change.has(o.paragraph_id)).map((o) => o.number) });
    },
    true,
  );

  tool(
    'get_bible',
    "The project's story bible: active cards (locked ones are the author's angle and must not be contradicted) and pending suggestions.",
    z.object({ project_id: z.string().uuid() }),
    async ({ project_id }) => {
      const cards = await rows<{ id: string; kind: string; subject: string | null; body: string; author_owned: boolean; status: string; thread_state: string | null }[]>(
        db
          .from('bible_cards')
          .select('id, kind, subject, body, author_owned, status, thread_state')
          .eq('project_id', project_id)
          .in('status', ['active', 'pending'])
          .order('kind'),
      );
      return text(cards.map((c) => ({ ...c, locked: c.author_owned })));
    },
    true,
  );

  tool(
    'get_voice',
    "How the author writes: rules that are on, banned words, watch words (keep rare), notes, and writing samples.",
    z.object({ include_samples: z.boolean().default(false) }),
    async ({ include_samples }) => {
      const v = await rows<{ rules: { text: string; on: boolean }[]; banned_words: string[]; watch_words: string[]; notes: string | null; voice_samples: { title: string; body: string }[] } | null>(
        db.from('voice_profiles').select('rules, banned_words, watch_words, notes, voice_samples(title, body)').is('project_id', null).maybeSingle(),
      );
      if (!v) return text('No voice profile yet.');
      return text({
        rules: v.rules.filter((r) => r.on).map((r) => r.text),
        banned_words: v.banned_words,
        watch_words: v.watch_words,
        notes: v.notes,
        samples: v.voice_samples.map((s) => (include_samples ? s : { title: s.title, words: s.body.split(/\s+/).length })),
      });
    },
    true,
  );

  tool(
    'list_proposals',
    'Pending proposals in a project: the paragraphs they replace and the new text.',
    z.object({ project_id: z.string().uuid() }),
    async ({ project_id }) => {
      const revs = await rows<{ id: string; section_id: string; source: string; intent: string | null; original: { id: string; body: string }[]; proposed: { body: string }[]; insert_after: string | null; bible_check: unknown; created_at: string }[]>(
        db
          .from('revisions')
          .select('id, section_id, source, intent, original, proposed, insert_after, bible_check, created_at')
          .eq('project_id', project_id)
          .eq('status', 'pending')
          .order('created_at'),
      );
      const { numbers } = await loadProject(db, project_id);
      return text(
        revs.map((r) => ({
          id: r.id,
          section_id: r.section_id,
          from: r.source,
          intent: r.intent,
          replaces: r.original.map((o) => `¶${numbers.get(o.id) ?? '?'}`).join(', ') || (r.insert_after ? `new text after ¶${numbers.get(r.insert_after) ?? '?'}` : 'new text at the start'),
          proposed: r.proposed.map((p) => p.body),
          bible_check: r.bible_check,
        })),
      );
    },
    true,
  );

  tool(
    'list_ideas',
    "The author's saved ideas, newest first.",
    z.object({ project_id: z.string().uuid().optional() }),
    async ({ project_id }) => {
      let q = db.from('ideas').select('id, body, kind, project_id, created_at').eq('archived', false).order('created_at', { ascending: false });
      if (project_id) q = q.eq('project_id', project_id);
      return text(await rows(q));
    },
    true,
  );

  tool(
    'list_continuity_notes',
    'Open continuity notes from the last chapter review in a project.',
    z.object({ project_id: z.string().uuid() }),
    async ({ project_id }) => {
      const notes = await rows<{ section_id: string; kind: string; note: string }[]>(
        db.from('continuity_notes').select('section_id, kind, note').eq('project_id', project_id).eq('dismissed', false),
      );
      return text(notes.length ? notes : 'No open notes.');
    },
    true,
  );

  tool(
    'list_images',
    "The author's images for a project: chapter headings (one per chapter), references (maps and the like) and art (characters, scenery). Art may also be placed in a chapter. Filter by kind or section.",
    z.object({ project_id: z.string().uuid(), kind: z.enum(IMAGE_KINDS).optional(), section_id: z.string().uuid().optional() }),
    async ({ project_id, kind, section_id }) => {
      let q = db.from('story_images').select('id, section_id, kind, title, alt, width, height, source, created_at').eq('project_id', project_id).order('created_at');
      if (kind) q = q.eq('kind', kind);
      if (section_id) q = q.eq('section_id', section_id);
      const list = await rows<Pick<StoryImage, 'id' | 'section_id' | 'kind' | 'title' | 'alt' | 'width' | 'height' | 'source' | 'created_at'>[]>(q);
      const { sections, bySection } = await loadProject(db, project_id);
      const label = new Map(sections.map((s) => [s.id, s.label]));
      const placed = new Map<string, string[]>();
      for (const [sid, paras] of bySection) {
        for (const p of paras) {
          const id = p.media?.image_id;
          if (p.kind === 'image' && id) placed.set(id, [...(placed.get(id) ?? []), label.get(sid) ?? sid]);
        }
      }
      return text(list.length ? list.map((i) => ({ ...i, chapter: i.section_id ? label.get(i.section_id) : undefined, placed_in: placed.get(i.id) })) : 'No images yet.');
    },
    true,
  );

  tool(
    'get_image',
    'See one of the author\'s images. Returns the picture and its title and description.',
    z.object({ image_id: z.string().uuid() }),
    async ({ image_id }) => {
      const img = await rows<StoryImage | null>(db.from('story_images').select('*').eq('id', image_id).maybeSingle());
      if (!img) return fail('No image with that id.');
      const { data, error } = await db.storage.from(BUCKET).download(img.path);
      if (error || !data) return fail('Could not open that image file.');
      const bytes = new Uint8Array(await data.arrayBuffer());
      const kind = sniff(bytes);
      return {
        content: [
          { type: 'text', text: JSON.stringify({ id: img.id, kind: img.kind, title: img.title, alt: img.alt, width: img.width, height: img.height }) },
          ...(kind ? [{ type: 'image' as const, data: base64(bytes), mimeType: kind.mime }] : []),
        ],
      };
    },
    true,
  );

  // ---- Write ---------------------------------------------------------------

  const proposal = async (r: { sectionId: string; range: Para[]; insertAfter: string | null; paragraphs: string[]; intent: string; continuityNote?: string }) => {
    const projectId = await projectOfSection(db, r.sectionId);
    const { bySection, numbers } = await loadProject(db, projectId);
    const notes = scan(r.paragraphs, await banned(db));
    const rev = await saveRevision(db, {
      projectId,
      sectionId: r.sectionId,
      source: 'mcp',
      intent: r.intent,
      range: r.range,
      insertAfter: r.insertAfter,
      proposed: r.paragraphs.map((body) => ({ body })),
      continuityNote: r.continuityNote ?? '',
      check: { passed: notes.length === 0, notes },
      section: bySection.get(r.sectionId) ?? [],
    });
    const where = r.range.length
      ? `¶${numbers.get(r.range[0].id)}${r.range.length > 1 ? `–¶${numbers.get(r.range[r.range.length - 1].id)}` : ''}`
      : 'a new passage';
    return text({
      proposal_id: rev.id,
      status: 'pending: the author keeps or tosses it in SoulWrite',
      where,
      check: notes.length ? notes : 'passed',
    });
  };

  const Paragraphs = z.array(z.string().trim().min(1).max(4000)).min(1).max(100);

  tool(
    'propose_rewrite',
    'Propose new text for a span of paragraphs. paragraph_ids are the first and last (or every) paragraph in the span; the new paragraphs replace the whole span.',
    z.object({
      section_id: z.string().uuid(),
      paragraph_ids: z.array(z.string().uuid()).min(1).max(MAX_RANGE),
      paragraphs: Paragraphs,
      intent: z.string().min(1).max(1000).describe('What the rewrite does, in a sentence.'),
      continuity_note: z.string().max(400).optional(),
    }),
    async ({ section_id, paragraph_ids, paragraphs, intent, continuity_note }) => {
      const projectId = await projectOfSection(db, section_id);
      const { bySection } = await loadProject(db, projectId);
      const range = spanRange((bySection.get(section_id) ?? []).filter((p) => p.kind === 'prose'), paragraph_ids);
      if (!range.length) return fail('None of those paragraph ids are prose paragraphs in that section.');
      if (range.length > MAX_RANGE) return fail(`A proposal covers at most ${MAX_RANGE} paragraphs.`);
      return proposal({ sectionId: section_id, range, insertAfter: null, paragraphs, intent, continuityNote: continuity_note });
    },
  );

  tool(
    'propose_insert',
    'Propose new paragraphs at a spot: after after_paragraph_id, or at the start of the section when it is null.',
    z.object({
      section_id: z.string().uuid(),
      after_paragraph_id: z.string().uuid().nullable(),
      paragraphs: Paragraphs,
      intent: z.string().min(1).max(1000),
    }),
    async ({ section_id, after_paragraph_id, paragraphs, intent }) => {
      if (after_paragraph_id) {
        const projectId = await projectOfSection(db, section_id);
        const { bySection } = await loadProject(db, projectId);
        if (!(bySection.get(section_id) ?? []).some((p) => p.id === after_paragraph_id)) return fail('That paragraph is not in that section.');
      }
      return proposal({ sectionId: section_id, range: [], insertAfter: after_paragraph_id, paragraphs, intent });
    },
  );

  for (const [name, fn, description] of [
    ['keep_proposal', 'keep_revision', 'Keep a pending proposal: its text goes into the manuscript. Only when the author says to keep it.'],
    ['toss_proposal', 'toss_revision', 'Toss a pending proposal.'],
    ['undo_proposal', 'undo_revision', 'Undo a kept proposal: the manuscript goes back to the text before it.'],
  ] as const) {
    tool(name, description, z.object({ proposal_id: z.string().uuid() }), async ({ proposal_id }) => {
      const { data, error } = await db.rpc(fn, { rev: proposal_id });
      if (error) return fail(error.message);
      return text(data ?? 'Done.');
    });
  }

  tool(
    'suggest_cards',
    'Suggest story bible cards. They appear as pending suggestions; the author adds or dismisses them.',
    z.object({
      project_id: z.string().uuid(),
      cards: z
        .array(z.object({ kind: z.enum(CARD_KINDS), subject: z.string().max(200).optional(), body: z.string().min(1).max(1000) }))
        .min(1)
        .max(10),
    }),
    async ({ project_id, cards }) => {
      const data = await rows<{ id: string }[]>(
        db
          .from('bible_cards')
          .insert(
            cards.map((c) => ({
              project_id,
              kind: c.kind,
              subject: c.subject?.trim() || null,
              body: c.body.trim(),
              status: 'pending',
              origin: 'chat_suggestion',
              thread_state: c.kind === 'thread' ? 'open' : null,
            })),
          )
          .select('id'),
      );
      return text({ suggested: data.length, status: 'pending: the author adds or dismisses them in the bible' });
    },
  );

  tool(
    'add_section',
    'Add a section at the end of a project: a chapter, a segment, or in a Posts channel a new post. For a post, give its point (the one thing it says); the label can be "Untitled post".',
    z.object({ project_id: z.string().uuid(), label: z.string().trim().min(1).max(200), point: z.string().trim().max(1000).optional() }),
    async ({ project_id, label, point }) => {
      const last = await rows<{ position: number }[]>(
        db.from('sections').select('position').eq('project_id', project_id).order('position', { ascending: false }).limit(1),
      );
      const s = await rows<{ id: string; label: string }>(
        db.from('sections').insert({ project_id, position: (last[0]?.position ?? 0) + 1, label, point: point || null }).select('id, label').single(),
      );
      return text(s);
    },
  );

  tool(
    'mark_posted',
    'Mark a post in a Posts channel as posted (or back to draft). SoulWrite does not publish anything; this records that the author posted it.',
    z.object({ section_id: z.string().uuid(), posted: z.boolean() }),
    async ({ section_id, posted }) => {
      const s = await rows<{ id: string; label: string; posted_at: string | null } | null>(
        db.from('sections').update({ posted_at: posted ? new Date().toISOString() : null }).eq('id', section_id).select('id, label, posted_at').maybeSingle(),
      );
      return s ? text(s) : fail('No post with that id.');
    },
  );

  tool(
    'add_idea',
    "Add an idea to the author's Ideas list: a line, hook, scene, twist or image to place later, or a post or article to start as a new project. kind and project_id are optional.",
    z.object({ body: z.string().trim().min(1).max(4000), kind: z.enum(IDEA_KINDS).optional(), project_id: z.string().uuid().optional() }),
    async ({ body, kind, project_id }) => {
      const idea = await rows<{ id: string }>(db.from('ideas').insert({ body, kind: kind ?? null, project_id: project_id ?? null }).select('id').single());
      return text({ idea_id: idea.id });
    },
  );

  tool(
    'update_idea',
    'Edit an idea: its text, kind, project (null for no project), or archive it. Only the fields given change.',
    z.object({
      idea_id: z.string().uuid(),
      body: z.string().trim().min(1).max(4000).optional(),
      kind: z.enum(IDEA_KINDS).nullable().optional(),
      project_id: z.string().uuid().nullable().optional(),
      archived: z.boolean().optional(),
    }),
    async ({ idea_id, ...patch }) => {
      const changes = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
      if (!Object.keys(changes).length) return fail('Nothing to change.');
      const idea = await rows<Record<string, unknown> | null>(
        db.from('ideas').update(changes).eq('id', idea_id).select('id, body, kind, project_id, archived').maybeSingle(),
      );
      return idea ? text(idea) : fail('No idea with that id.');
    },
  );

  tool(
    'save_checkpoint',
    'Save a named checkpoint of the whole project (every chapter and the bible). Restoring one is done by the author in SoulWrite.',
    z.object({ project_id: z.string().uuid(), label: z.string().trim().min(1).max(120) }),
    async ({ project_id, label }) => {
      const { data, error } = await db.rpc('create_checkpoint', { p_project: project_id, p_label: label });
      if (error) return fail(error.message);
      return text({ checkpoint_id: data });
    },
  );

  tool(
    'add_image',
    'Add an image to a project. Give the file as source_url (a public https link) or data_base64 (JPEG, PNG, WebP or GIF, up to 10 MB). kind: "heading" is a chapter\'s heading image (needs section_id; a chapter has one, and the author replaces it in SoulWrite), "reference" is a map, plan or similar, "art" is a picture of a character or scene. alt is a plain description of what the image shows and is required.',
    z.object({
      project_id: z.string().uuid(),
      kind: z.enum(IMAGE_KINDS),
      section_id: z.string().uuid().optional(),
      alt: z.string().trim().min(1).max(1000),
      title: z.string().trim().max(200).optional(),
      source_url: z.string().url().optional(),
      data_base64: z.string().max(14_500_000).optional(),
    }),
    async ({ project_id, kind, section_id, alt, title, source_url, data_base64 }) => {
      if (!source_url === !data_base64) return fail('Give exactly one of source_url or data_base64.');
      if (kind === 'heading' && !section_id) return fail('A heading image needs a section_id.');
      const project = await rows<{ owner_id: string } | null>(db.from('projects').select('owner_id').eq('id', project_id).maybeSingle());
      if (!project) return fail('No project with that id.');
      if (section_id) {
        if ((await projectOfSection(db, section_id)) !== project_id) return fail('That section is not in that project.');
        if (kind === 'heading') {
          const have = await rows<{ id: string }[]>(db.from('story_images').select('id').eq('section_id', section_id).eq('kind', 'heading'));
          if (have.length) return fail('That chapter already has a heading image. The author replaces it in SoulWrite.');
        }
      }
      const bytes = source_url ? await fetchImage(source_url) : Uint8Array.from(atob(data_base64!), (c) => c.charCodeAt(0));
      if (bytes.length > MAX_IMAGE_BYTES) return fail('That image is over 10 MB.');
      const file = sniff(bytes);
      if (!file) return fail('That file is not a JPEG, PNG, WebP or GIF image.');
      const path = `${project.owner_id}/${project_id}/${crypto.randomUUID()}.${file.ext}`;
      const up = await db.storage.from(BUCKET).upload(path, bytes, { contentType: file.mime });
      if (up.error) return fail(up.error.message);
      const { data, error } = await db
        .from('story_images')
        .insert({ project_id, section_id: section_id ?? null, kind, path, title: title || null, alt, width: file.width, height: file.height, source: 'mcp' })
        .select('id')
        .single();
      if (error) {
        await db.storage.from(BUCKET).remove([path]);
        return fail(error.message);
      }
      return text({ image_id: data.id, status: 'added: it shows in the author\'s Images list' });
    },
  );

  tool(
    'update_image',
    "Change an image's title or description (alt text). Only the fields given change. Copies placed in a chapter follow.",
    z.object({ image_id: z.string().uuid(), title: z.string().trim().max(200).nullable().optional(), alt: z.string().trim().min(1).max(1000).optional() }),
    async ({ image_id, title, alt }) => {
      const patch: { title?: string | null; alt?: string } = {};
      if (title !== undefined) patch.title = title || null;
      if (alt !== undefined) patch.alt = alt;
      if (!Object.keys(patch).length) return fail('Nothing to change.');
      const img = await rows<StoryImage | null>(db.from('story_images').update(patch).eq('id', image_id).select('*').maybeSingle());
      if (!img) return fail('No image with that id.');
      const placed = await rows<{ id: string; media: Record<string, unknown> }[]>(db.from('paragraphs').select('id, media').eq('media->>image_id', image_id));
      for (const p of placed) {
        await rows(db.from('paragraphs').update({ media: { ...p.media, alt: img.alt, caption: img.title ?? undefined } }).eq('id', p.id));
      }
      return text({ id: img.id, title: img.title, alt: img.alt });
    },
  );

  tool(
    'place_image',
    'Put an art image into a chapter, after a paragraph (or at the start when after_paragraph_id is null). The author can remove it from the chapter in SoulWrite.',
    z.object({ image_id: z.string().uuid(), section_id: z.string().uuid(), after_paragraph_id: z.string().uuid().nullable() }),
    async ({ image_id, section_id, after_paragraph_id }) => {
      const img = await rows<StoryImage | null>(db.from('story_images').select('*').eq('id', image_id).maybeSingle());
      if (!img) return fail('No image with that id.');
      if (img.kind !== 'art') return fail('Only art images go into the text. Headings and references stay in their own place.');
      if ((await projectOfSection(db, section_id)) !== img.project_id) return fail('That section is not in the image\'s project.');
      let list = await rows<{ id: string; position: number }[]>(db.from('paragraphs').select('id, position').eq('section_id', section_id).order('position'));
      let idx = after_paragraph_id ? list.findIndex((p) => p.id === after_paragraph_id) : -1;
      if (after_paragraph_id && idx < 0) return fail('That paragraph is not in that section.');
      if (list[idx + 1] && idx >= 0 && list[idx + 1].position - list[idx].position < 1e-6) {
        const { error } = await db.rpc('renumber_section', { s: section_id });
        if (error) return fail(error.message);
        list = await rows<{ id: string; position: number }[]>(db.from('paragraphs').select('id, position').eq('section_id', section_id).order('position'));
        idx = list.findIndex((p) => p.id === after_paragraph_id);
      }
      const lo = idx >= 0 ? list[idx].position : null;
      const hi = list[idx + 1]?.position ?? null;
      const position = lo === null && hi === null ? GAP : lo === null ? hi! - GAP : hi === null ? lo + GAP : (lo + hi) / 2;
      const media = { path: img.path, alt: img.alt, caption: img.title ?? undefined, width: img.width ?? undefined, height: img.height ?? undefined, image_id: img.id };
      const p = await rows<{ id: string }>(db.from('paragraphs').insert({ section_id, position, kind: 'image', body: '', media }).select('id').single());
      return text({ paragraph_id: p.id, status: 'placed' });
    },
  );

  tool(
    'create_project',
    'Create a project with its first section.',
    z.object({ type: z.enum(PROJECT_TYPES), title: z.string().trim().min(1).max(200) }),
    async ({ type, title }) => {
      const p = await rows<{ id: string }>(db.from('projects').insert({ type, title }).select('id').single());
      const s = await rows<{ id: string }>(db.from('sections').insert({ project_id: p.id, position: 1, label: SECTION_LABEL[type] }).select('id').single());
      return text({ project_id: p.id, section_id: s.id });
    },
  );
}

Deno.serve(
  pipeline([withOAuthProtectedResource(), withSupabase({ auth: 'user' })], async (req: Request, { supabase }: { supabase: SupabaseClient }) => {
    const handler = createMcpHandler(() => {
      const server = new McpServer({ name: 'soulwrite', version: '0.1.0' }, { instructions: INSTRUCTIONS });
      register(server, supabase);
      return server;
    });
    return handler.fetch(req);
  }),
);
