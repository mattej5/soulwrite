import { supabase } from './supabase';

// docs/specs/14-versioning.md
function db() {
  if (!supabase) throw new Error('Supabase is not configured.');
  return supabase;
}

export type Snapshot = {
  sections: { id: string; position: number; label: string }[];
  paragraphs: { id: string; section_id: string; position: number; kind: string; body: string }[];
  cards: { id: string; kind: string; subject: string | null; body: string; status: string; author_owned: boolean }[];
};
export type Checkpoint = { id: string; label: string; kind: 'manual' | 'auto'; reason: string | null; words: number; created_at: string };
export type HistoryRow = {
  id: number;
  paragraph_id: string;
  section_id: string;
  body_before: string | null;
  body_after: string | null;
  position: number | null;
  revision_id: string | null;
  changed_at: string;
};

export async function listCheckpoints(projectId: string): Promise<Checkpoint[]> {
  const { data, error } = await db()
    .from('checkpoints')
    .select('id, label, kind, reason, words, created_at')
    .eq('project_id', projectId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data as Checkpoint[];
}

export async function loadSnapshot(id: string): Promise<Snapshot> {
  const { data, error } = await db().from('checkpoints').select('snapshot').eq('id', id).single();
  if (error) throw error;
  return data.snapshot as Snapshot;
}

export async function saveCheckpoint(projectId: string, label: string) {
  const { error } = await db().rpc('create_checkpoint', { p_project: projectId, p_label: label.trim() });
  if (error) throw error;
}

export async function restoreCheckpoint(id: string, sectionId: string | null) {
  const { error } = await db().rpc('restore_checkpoint', { p_checkpoint: id, p_section: sectionId });
  if (error) throw error;
}

export async function renameCheckpoint(id: string, label: string) {
  const { error } = await db().from('checkpoints').update({ label: label.trim() }).eq('id', id);
  if (error) throw error;
}

export async function deleteCheckpoint(id: string) {
  const { error } = await db().from('checkpoints').delete().eq('id', id);
  if (error) throw error;
}

const PAGE = 400;

export async function loadChanges(sectionId: string, before?: string): Promise<HistoryRow[]> {
  let q = db()
    .from('paragraph_history')
    .select('id, paragraph_id, section_id, body_before, body_after, position, revision_id, changed_at')
    .eq('section_id', sectionId)
    .order('changed_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(PAGE);
  if (before) q = q.lt('changed_at', before);
  const { data, error } = await q;
  if (error) throw error;
  return data as HistoryRow[];
}

export async function revisionIntents(ids: string[]): Promise<Map<string, { intent: string | null; status: string }>> {
  if (!ids.length) return new Map();
  const { data, error } = await db().from('revisions').select('id, intent, status').in('id', ids);
  if (error) throw error;
  return new Map((data as { id: string; intent: string | null; status: string }[]).map((r) => [r.id, r]));
}

export type Group = {
  key: string;
  kind: 'proposal' | 'edits' | 'restore';
  revisionId: string | null;
  start: string;
  end: string;
  rows: HistoryRow[];
};

const SITTING_MS = 30 * 60 * 1000;

// Kept proposals are one group each. Author edits less than 30 minutes apart form a sitting.
// Edits within seconds after a "Before restoring" checkpoint are that restore.
export function groupChanges(rows: HistoryRow[], restores: Checkpoint[]): Group[] {
  const asc = [...rows].sort((a, b) => a.changed_at.localeCompare(b.changed_at) || a.id - b.id);
  const restoreAt = restores.map((c) => ({ c, t: Date.parse(c.created_at) }));
  const groups: Group[] = [];
  for (const r of asc) {
    const t = Date.parse(r.changed_at);
    const restore = !r.revision_id ? restoreAt.find((x) => t >= x.t && t - x.t < 10_000) : undefined;
    const kind: Group['kind'] = r.revision_id ? 'proposal' : restore ? 'restore' : 'edits';
    const key = r.revision_id ?? (restore ? `restore-${restore.c.id}` : null);
    const last = groups[groups.length - 1];
    const joins =
      last &&
      last.kind === kind &&
      (key ? last.key === key : kind === 'edits' && t - Date.parse(last.end) < SITTING_MS);
    if (joins) {
      last.rows.push(r);
      last.end = r.changed_at;
    } else {
      groups.push({ key: key ?? `edits-${r.id}`, kind, revisionId: r.revision_id, start: r.changed_at, end: r.changed_at, rows: [r] });
    }
  }
  return groups.reverse();
}

export async function setParagraphBody(id: string, body: string) {
  const { error } = await db().from('paragraphs').update({ body }).eq('id', id);
  if (error) throw error;
}

export async function putBack(row: HistoryRow) {
  const { error } = await db()
    .from('paragraphs')
    .insert({ id: row.paragraph_id, section_id: row.section_id, position: row.position ?? 0, body: row.body_before ?? '' });
  if (error) throw error;
}
