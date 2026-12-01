import type { SupabaseClient } from 'npm:@supabase/supabase-js@^2';

import { AiError, config } from './gemini.ts';

// docs/specs/13-continuity.md. Embeddings go through OpenRouter only, so every AI cost is on one bill.
const URL = 'https://openrouter.ai/api/v1/embeddings';
export const EMBED_MODEL = 'openai/text-embedding-3-small'; // 1536 dimensions, matches embeddings.embedding
const BATCH = 96;
const PAGE = 1000;

export type Vector = number[];

async function sha(text: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export const toSql = (v: Vector) => `[${v.join(',')}]`;

// One metered request for many texts. Tokens only: embeddings never count as calls (spec 13, decision 4).
export async function embedTexts(db: SupabaseClient, texts: string[]): Promise<Vector[]> {
  const cfg = config();
  if (!cfg || !cfg.openrouter) throw new AiError(500, 'ai_not_configured');
  const { data: allowed } = await db.rpc('ai_tokens', { input_tokens: 0 });
  if (!allowed) throw new AiError(403, 'no_access');

  const out: Vector[] = [];
  for (let i = 0; i < texts.length; i += BATCH) {
    const batch = texts.slice(i, i + BATCH);
    const res = await fetch(URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.key}`, 'Content-Type': 'application/json', 'X-Title': 'SoulWrite' },
      body: JSON.stringify({ model: EMBED_MODEL, input: batch }),
    });
    if (!res.ok) {
      console.error('embeddings', res.status, (await res.text()).slice(0, 300));
      throw new AiError(502, 'model_error');
    }
    const data = await res.json();
    const rows = (data.data as { index: number; embedding: number[] }[]).sort((a, b) => a.index - b.index);
    out.push(...rows.map((r) => r.embedding));
    await db.rpc('ai_tokens', { input_tokens: data.usage?.prompt_tokens ?? 0 });
  }
  return out;
}

async function pages<T>(q: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>) {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await q(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE) return rows;
  }
}

type Item = { source: 'paragraph' | 'card'; source_id: string; section_id: string | null; text: string };

// Lazy refresh: embeds only rows whose text changed since their last embedding, in one batch.
export async function refreshProject(db: SupabaseClient, projectId: string): Promise<number> {
  const { data: secs, error } = await db.from('sections').select('id').eq('project_id', projectId);
  if (error) throw new Error(error.message);
  const sectionIds = (secs ?? []).map((s) => s.id as string);
  const [paras, cards, existing] = await Promise.all([
    sectionIds.length
      ? pages<{ id: string; section_id: string; body: string }>((a, b) =>
          db.from('paragraphs').select('id, section_id, body').in('section_id', sectionIds).eq('kind', 'prose').order('id').range(a, b),
        )
      : Promise.resolve([]),
    pages<{ id: string; kind: string; subject: string | null; body: string }>((a, b) =>
      db.from('bible_cards').select('id, kind, subject, body').eq('project_id', projectId).eq('status', 'active').order('id').range(a, b),
    ),
    pages<{ source: string; source_id: string; body_hash: string }>((a, b) =>
      db.from('embeddings').select('source, source_id, body_hash').eq('project_id', projectId).order('source_id').range(a, b),
    ),
  ]);

  const items: Item[] = [
    ...paras.filter((p) => p.body.trim()).map((p) => ({ source: 'paragraph' as const, source_id: p.id, section_id: p.section_id, text: p.body })),
    ...cards.map((c) => ({ source: 'card' as const, source_id: c.id, section_id: null, text: `${c.kind}${c.subject ? ` (${c.subject})` : ''}: ${c.body}` })),
  ];
  const known = new Map(existing.map((e) => [`${e.source}:${e.source_id}`, e.body_hash]));
  const hashes = await Promise.all(items.map((i) => sha(i.text)));
  const stale = items.map((it, k) => ({ ...it, hash: hashes[k] })).filter((it) => known.get(`${it.source}:${it.source_id}`) !== it.hash);
  if (!stale.length) return 0;

  const vectors = await embedTexts(db, stale.map((s) => s.text));
  for (let i = 0; i < stale.length; i += 100) {
    const rows = stale.slice(i, i + 100).map((s, k) => ({
      project_id: projectId,
      source: s.source,
      source_id: s.source_id,
      section_id: s.section_id,
      body_hash: s.hash,
      embedding: toSql(vectors[i + k]),
      embedded_at: new Date().toISOString(),
    }));
    const { error: ue } = await db.from('embeddings').upsert(rows, { onConflict: 'source,source_id' });
    if (ue) throw new Error(ue.message);
  }
  return stale.length;
}

export async function nearest(
  db: SupabaseClient,
  projectId: string,
  vector: Vector,
  k: number,
  source: 'paragraph' | 'card',
  exclude: string[] = [],
): Promise<{ source_id: string; section_id: string | null; similarity: number }[]> {
  const { data, error } = await db.rpc('match_passages', { p_project: projectId, q: toSql(vector), k, p_source: source, exclude });
  if (error) throw new Error(error.message);
  return data ?? [];
}
