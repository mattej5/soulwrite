import '@supabase/functions-js/edge-runtime.d.ts';
import { withSupabase } from '@supabase/server';
import { z } from 'npm:zod@^3';

import { AiError, generate } from '../_shared/gemini.ts';

// docs/specs/11-ideas.md, "Find a spot": up to 3 places in one project where an idea could go.
const Input = z.object({ idea_id: z.string().uuid(), project_id: z.string().uuid() });

type Section = { id: string; label: string; position: number; summary: string | null; summary_at: string | null };
type Para = { id: string; section_id: string; position: number; kind: string; body: string; updated_at: string };

const EXCERPT = 4;
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);

export default {
  fetch: withSupabase({ auth: 'user' }, async (req, ctx) => {
    const parsed = Input.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return Response.json({ error: 'bad_input' }, { status: 400 });
    const { idea_id, project_id } = parsed.data;
    const db = ctx.supabase;

    try {
      const [{ data: idea, error: ie }, { data: project, error: pe }, { data: sections, error: se }] = await Promise.all([
        db.from('ideas').select('id, body, kind').eq('id', idea_id).single(),
        db.from('projects').select('id, title, type').eq('id', project_id).single(),
        db.from('sections').select('id, label, position, summary, summary_at').eq('project_id', project_id).order('position'),
      ]);
      for (const e of [ie, pe, se]) if (e) throw new Error(e.message);
      const secs = sections as Section[];

      const paras: Para[] = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await db
          .from('paragraphs')
          .select('id, section_id, position, kind, body, updated_at')
          .in('section_id', secs.map((s) => s.id))
          .order('section_id')
          .order('position')
          .range(from, from + 999);
        if (error) throw new Error(error.message);
        paras.push(...(data as Para[]));
        if (data.length < 1000) break;
      }
      const bySection = new Map(secs.map((s) => [s.id, paras.filter((p) => p.section_id === s.id && p.kind === 'prose').sort((a, b) => a.position - b.position)]));

      // Summaries are cached per section and redone only when a paragraph changed after the last one.
      const stale = secs.filter((s) => {
        const list = bySection.get(s.id) ?? [];
        if (!list.length) return false;
        const latest = list.reduce((m, p) => (p.updated_at > m ? p.updated_at : m), '');
        return !s.summary || !s.summary_at || latest > s.summary_at;
      });
      if (stale.length) {
        const out = await generate(db, {
          system: 'You summarize sections of a manuscript for the author. Plain facts of what happens, no judgement.',
          prompt: `# Sections of "${project.title}" (${project.type})
${stale
  .map((s) => {
    const list = bySection.get(s.id) ?? [];
    const head = list.slice(0, EXCERPT).map((p) => clip(p.body, 400));
    const tail = list.length > EXCERPT * 2 ? list.slice(-EXCERPT).map((p) => clip(p.body, 400)) : list.slice(EXCERPT).map((p) => clip(p.body, 400));
    return `## [id=${s.id}] ${s.label} (${list.length} paragraphs)\nStart:\n${head.join('\n')}\n${tail.length ? `End:\n${tail.join('\n')}` : ''}`;
  })
  .join('\n\n')}

# Task
For each section, write a summary of 1 to 2 sentences, under 50 words: who is there, what happens, how it ends.
Return JSON: {"summaries": [{"section_id": string, "summary": string}]}.`,
          schema: {
            type: 'object',
            properties: {
              summaries: {
                type: 'array',
                items: { type: 'object', properties: { section_id: { type: 'string' }, summary: { type: 'string' } }, required: ['section_id', 'summary'], additionalProperties: false },
              },
            },
            required: ['summaries'],
            additionalProperties: false,
          },
          validate: z.object({ summaries: z.array(z.object({ section_id: z.string(), summary: z.string().min(1).max(600) })) }),
        });
        const now = new Date().toISOString();
        for (const s of out.summaries) {
          const sec = secs.find((x) => x.id === s.section_id);
          if (!sec) continue;
          sec.summary = s.summary;
          await db.from('sections').update({ summary: s.summary, summary_at: now }).eq('id', sec.id);
        }
      }

      const usable = secs.filter((s) => (bySection.get(s.id) ?? []).length);
      if (!usable.length) return Response.json({ spots: [] });

      const out = await generate(db, {
        system: 'You help an author find where an idea fits in their own manuscript. You suggest places; the author decides.',
        prompt: `# Sections of "${project.title}"
${usable.map((s, i) => `${i + 1}. [id=${s.id}] ${s.label} (${(bySection.get(s.id) ?? []).length} paragraphs): ${s.summary ?? '(no summary)'}`).join('\n')}

# The author's idea${idea.kind ? ` (${idea.kind})` : ''}
${idea.body}

# Task
Suggest up to 3 places where this idea could go, best first. For each: the section id, where in the section ("start", "middle" or "end"), and a reason under 100 characters that names what in the section it connects to.
Return JSON: {"spots": [{"section_id": string, "where": "start"|"middle"|"end", "reason": string}]}.`,
        schema: {
          type: 'object',
          properties: {
            spots: {
              type: 'array',
              items: {
                type: 'object',
                properties: { section_id: { type: 'string' }, where: { type: 'string', enum: ['start', 'middle', 'end'] }, reason: { type: 'string' } },
                required: ['section_id', 'where', 'reason'],
                additionalProperties: false,
              },
            },
          },
          required: ['spots'],
          additionalProperties: false,
        },
        validate: z.object({ spots: z.array(z.object({ section_id: z.string(), where: z.enum(['start', 'middle', 'end']), reason: z.string().max(200) })).max(3) }),
      });

      // "start" goes after the first paragraph: a proposal needs an anchor until at_start ships (spec 12).
      const spots = out.spots
        .map((s) => {
          const sec = usable.find((x) => x.id === s.section_id);
          const list = sec ? (bySection.get(sec.id) ?? []) : [];
          if (!sec || !list.length) return null;
          const anchor = s.where === 'start' ? list[0] : s.where === 'end' ? list[list.length - 1] : list[Math.floor(list.length / 2)];
          return { section_id: sec.id, section_label: sec.label, insert_after: anchor.id, where: s.where, reason: s.reason.slice(0, 100) };
        })
        .filter(Boolean);
      return Response.json({ spots });
    } catch (e) {
      if (e instanceof AiError) return Response.json({ error: e.code }, { status: e.status });
      console.error('place-idea', e);
      return Response.json({ error: 'server_error' }, { status: 500 });
    }
  }),
};
