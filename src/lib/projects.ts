import { supabase } from './supabase';
import { templates, type ProjectType } from './templates';
import type { Project } from './types';

export type ProjectSummary = Project & {
  sectionCount: number;
  openThreads: number;
  pendingProposals: number;
};

function db() {
  if (!supabase) throw new Error('Supabase is not configured.');
  return supabase;
}

export async function listProjects(): Promise<ProjectSummary[]> {
  const { data, error } = await db()
    .from('projects')
    .select('*, sections(count), threads:bible_cards(count), proposals:revisions(count)')
    .eq('threads.kind', 'thread')
    .eq('threads.thread_state', 'open')
    .eq('threads.status', 'active')
    .eq('proposals.status', 'pending')
    .order('updated_at', { ascending: false });
  if (error) throw error;
  return data.map(({ sections, threads, proposals, ...p }) => ({
    ...(p as Project),
    sectionCount: sections[0]?.count ?? 0,
    openThreads: threads[0]?.count ?? 0,
    pendingProposals: proposals[0]?.count ?? 0,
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
  const label = t.singleSection ? t.sectionLabel : `${t.sectionLabel} 1`;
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

export function statusLine(p: ProjectSummary): string {
  const t = templates[p.type];
  const parts: string[] = [];
  if (t.singleSection) parts.push('Draft');
  else parts.push(`${p.sectionCount} ${t.sectionLabel.toLowerCase()}${p.sectionCount === 1 ? '' : 's'}`);
  if (t.threads && p.openThreads) parts.push(`${p.openThreads} open thread${p.openThreads === 1 ? '' : 's'}`);
  if (p.pendingProposals) parts.push(`${p.pendingProposals} proposal${p.pendingProposals === 1 ? '' : 's'} waiting`);
  parts.push(`edited ${relativeDay(p.updated_at)}`);
  return parts.join(' · ');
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

// The project's override profile wins over the default one.
export async function loadBannedWords(projectId: string): Promise<string[]> {
  const { data, error } = await db()
    .from('voice_profiles')
    .select('project_id, banned_words')
    .or(`project_id.is.null,project_id.eq.${projectId}`);
  if (error) throw error;
  const rows = data as { project_id: string | null; banned_words: string[] }[];
  return (rows.find((r) => r.project_id === projectId) ?? rows.find((r) => r.project_id === null))?.banned_words ?? [];
}
