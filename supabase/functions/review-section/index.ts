import '@supabase/functions-js/edge-runtime.d.ts';
import { withSupabase } from '@supabase/server';
import { z } from 'npm:zod@^3';

import { buildContext } from '../_shared/context.ts';
import { refreshProject } from '../_shared/embed.ts';
import { AiError } from '../_shared/gemini.ts';
import { norm, reviewText } from '../_shared/review.ts';

// docs/specs/13-continuity.md, "Review this chapter": chunks of about 10 paragraphs, each reviewed.
// One chunk per call, so each call stays well inside the Edge Function time limit; the client loops and shows progress.
const Input = z.object({ project_id: z.string().uuid(), section_id: z.string().uuid(), chunk: z.number().int().min(0).default(0) });
const CHUNK = 10;

async function sha(text: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export default {
  fetch: withSupabase({ auth: 'user' }, async (req, ctx) => {
    const parsed = Input.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return Response.json({ error: 'bad_input' }, { status: 400 });
    const { project_id, section_id, chunk: index } = parsed.data;
    const db = ctx.supabase;

    try {
      const built = await buildContext(db, { projectId: project_id, sectionId: section_id });
      const prose = built.inSection.filter((p) => p.kind === 'prose' && p.body.trim());
      const chunks: (typeof prose)[] = [];
      for (let i = 0; i < prose.length; i += CHUNK) chunks.push(prose.slice(i, i + CHUNK));
      if (index >= chunks.length) return Response.json({ notes: [], chunks: chunks.length });
      if (index === 0) await refreshProject(db, project_id);

      const { data: dismissed } = await db
        .from('continuity_notes')
        .select('text_hash, evidence, kind')
        .eq('section_id', section_id)
        .eq('dismissed', true);
      const labels = new Map(built.sections.map((s) => [s.id, s.label]));
      const rows: Record<string, unknown>[] = [];

      const chunk = chunks[index];
      const first = built.inSection.findIndex((p) => p.id === chunk[0].id);
      const neighbours = built.inSection.slice(Math.max(0, first - 2), first + chunk.length + 2).map((p) => p.id);
      const text = chunk.map((p) => `¶${built.numbers.get(p.id) ?? '?'}: ${p.body}`).join('\n\n');
      const hash = await sha(text);
      const found = await reviewText(db, {
        projectId: project_id,
        text,
        label: `¶${built.numbers.get(chunk[0].id)} to ¶${built.numbers.get(chunk[chunk.length - 1].id)}`,
        exclude: neighbours,
        numbers: built.numbers,
        sectionLabels: labels,
        fresh: index > 0,
      });
      const where = (quote: string) => {
        const hit = chunk.filter((p) => norm(p.body).includes(norm(quote))).map((p) => p.id);
        return hit.length ? hit : chunk.map((p) => p.id);
      };
      for (const n of found) {
        const same = (dismissed ?? []).some(
          (d) => d.text_hash === hash && d.kind === n.kind && [...d.evidence].sort().join() === [...n.evidence].sort().join(),
        );
        if (same) continue;
        rows.push({
          project_id,
          section_id,
          kind: n.kind,
          note: n.note.slice(0, 600),
          // The paragraphs that hold the quoted words; the whole chunk if the quote spans paragraphs.
          paragraph_ids: where(n.quote),
          evidence: n.evidence,
          text_hash: hash,
        });
      }

      // A new review (chunk 0) replaces the open notes for this section; dismissed ones stay dismissed.
      if (index === 0) {
        const { error: de } = await db.from('continuity_notes').delete().eq('section_id', section_id).eq('dismissed', false);
        if (de) throw new Error(de.message);
      }
      const { data: notes, error } = rows.length ? await db.from('continuity_notes').insert(rows).select('*') : { data: [], error: null };
      if (error) throw new Error(error.message);
      return Response.json({ notes, chunks: chunks.length });
    } catch (e) {
      if (e instanceof AiError) return Response.json({ error: e.code }, { status: e.status });
      console.error('review-section', e);
      return Response.json({ error: 'server_error' }, { status: 500 });
    }
  }),
};
