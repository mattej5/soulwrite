import { supabase } from './supabase';
import { templates, type ProjectType } from './templates';
import type { Project } from './types';

// Channels (spec 16). A post keeps this label until the author renames it; the list shows its hook instead.
export const NEW_POST = 'Untitled post';

export type ProjectSummary = Project & {
  sectionCount: number;
  // Channels (spec 16): posts not yet marked posted.
  drafts: number;
  openThreads: number;
  pendingProposals: number;
  pendingCards: number;
};

function db() {
  if (!supabase) throw new Error('Supabase is not configured.');
  return supabase;
}

export async function listProjects(): Promise<ProjectSummary[]> {
  const { data, error } = await db()
    .from('projects')
    .select('*, sections(count), drafts:sections(count), threads:bible_cards(count), suggestions:bible_cards(count), proposals:revisions(count)')
    .is('drafts.posted_at', null)
    .eq('threads.kind', 'thread')
    .eq('threads.thread_state', 'open')
    .eq('threads.status', 'active')
    .eq('proposals.status', 'pending')
    .eq('suggestions.status', 'pending')
    .order('updated_at', { ascending: false });
  if (error) throw error;
  return data.map(({ sections, drafts, threads, suggestions, proposals, ...p }) => ({
    ...(p as Project),
    sectionCount: sections[0]?.count ?? 0,
    drafts: drafts[0]?.count ?? 0,
    openThreads: threads[0]?.count ?? 0,
    pendingProposals: proposals[0]?.count ?? 0,
    pendingCards: suggestions[0]?.count ?? 0,
  }));
}

export async function createProject(
  type: ProjectType,
  title: string,
  length?: { target: number | null; unit: 'words' | 'characters' },
): Promise<string> {
  const t = templates[type];
  const { data, error } = await db()
    .from('projects')
    .insert({
      type,
      title: title.trim(),
      length_target: length ? length.target : (t.lengthTarget?.default ?? null),
      length_unit: length?.unit ?? t.lengthTarget?.unit ?? null,
    })
    .select('id')
    .single();
  if (error) throw error;
  const label = type === 'short_post' ? NEW_POST : t.singleSection ? t.sectionLabel : `${t.sectionLabel} 1`;
  const { error: secError } = await db().from('sections').insert({ project_id: data.id, position: 1, label });
  if (secError) throw secError;
  return data.id;
}

export async function renameProject(id: string, title: string) {
  const { error } = await db().from('projects').update({ title: title.trim() }).eq('id', id);
  if (error) throw error;
}

export async function deleteProject(id: string) {
  const { error } = await db().from('projects').delete().eq('id', id);
  if (error) throw error;
}

export type StatusChip = { label: string; level: 'act' | 'watch' };

// Things waiting on the author are chips by urgency; plain facts stay as a quiet line.
export function projectStatus(p: ProjectSummary): { meta: string; chips: StatusChip[] } {
  const t = templates[p.type];
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const chips: StatusChip[] = [];
  if (p.pendingProposals) chips.push({ label: `${plural(p.pendingProposals, 'proposal')} waiting`, level: 'act' });
  if (p.pendingCards) chips.push({ label: `${plural(p.pendingCards, 'card')} to review`, level: 'act' });
  if (t.threads && p.openThreads) chips.push({ label: plural(p.openThreads, 'open thread'), level: 'watch' });
  const size =
    p.type === 'short_post'
      ? `${plural(p.sectionCount, 'post')}${p.drafts ? ` · ${plural(p.drafts, 'draft')}` : ''}`
      : t.singleSection
        ? 'Draft'
        : plural(p.sectionCount, t.sectionLabel.toLowerCase());
  return { meta: `${size} · edited ${relativeDay(p.updated_at)}`, chips };
}

function relativeDay(iso: string): string {
  const then = new Date(iso);
  const days = Math.floor((startOfDay(new Date()) - startOfDay(then)) / 86_400_000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  return then.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

export async function loadBannedWords(): Promise<string[]> {
  const { data, error } = await db().from('voice_profiles').select('banned_words').is('project_id', null).maybeSingle();
  if (error) throw error;
  return (data?.banned_words as string[] | undefined) ?? [];
}

// A new post at the end of a channel, optionally with its point (Ideas: Write a post).
export async function addPost(projectId: string, point: string | null = null): Promise<string> {
  const { data: last } = await db().from('sections').select('position').eq('project_id', projectId).order('position', { ascending: false }).limit(1);
  const { data, error } = await db()
    .from('sections')
    .insert({ project_id: projectId, position: (last?.[0]?.position ?? 0) + 1, label: NEW_POST, point })
    .select('id')
    .single();
  if (error) throw error;
  return data.id as string;
}

// Cross-posting: a draft copy in another channel. The two posts are not linked afterwards.
export async function copyPost(sectionId: string, targetProjectId: string): Promise<string> {
  const { data: src, error } = await db().from('sections').select('label, point, hook_id').eq('id', sectionId).single();
  if (error) throw error;
  const { data: paras, error: pe } = await db().from('paragraphs').select('id, kind, body, position, media').eq('section_id', sectionId).order('position');
  if (pe) throw pe;
  const id = await addPost(targetProjectId, src.point as string | null);
  if (src.label !== NEW_POST) await db().from('sections').update({ label: src.label }).eq('id', id);
  let hook: string | null = null;
  for (const p of paras ?? []) {
    const { data: row, error: ie } = await db()
      .from('paragraphs')
      .insert({ section_id: id, kind: p.kind, body: p.body, position: p.position, media: p.media })
      .select('id')
      .single();
    if (ie) throw ie;
    if (p.id === src.hook_id) hook = row.id as string;
  }
  if (hook) await db().from('sections').update({ hook_id: hook }).eq('id', id);
  return id;
}

export async function listChannels(): Promise<{ id: string; title: string }[]> {
  const { data, error } = await db().from('projects').select('id, title').eq('type', 'short_post').order('updated_at', { ascending: false });
  if (error) throw error;
  return data as { id: string; title: string }[];
}
