import { invokeFunction } from './ai';
import { supabase } from './supabase';
import type { Idea, IdeaKind, IdeaSpot } from './types';

function db() {
  if (!supabase) throw new Error('Supabase is not configured.');
  return supabase;
}

type Row = Omit<Idea, 'uses'> & {
  idea_uses: { revision_id: string; revisions: { project_id: string; section_id: string; result_ids: string[] } | null }[];
};

export async function listIdeas(): Promise<Idea[]> {
  const { data, error } = await db()
    .from('ideas')
    .select('id, project_id, body, kind, archived, created_at, updated_at, idea_uses(revision_id, revisions(project_id, section_id, result_ids))')
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data as unknown as Row[]).map(({ idea_uses, ...i }) => ({
    ...i,
    uses: idea_uses
      .filter((u) => u.revisions)
      .map((u) => ({
        revision_id: u.revision_id,
        project_id: u.revisions!.project_id,
        section_id: u.revisions!.section_id,
        first_paragraph: u.revisions!.result_ids[0] ?? null,
      })),
  }));
}

export async function addIdea(body: string, kind: IdeaKind | null, projectId: string | null): Promise<Idea> {
  const { data, error } = await db()
    .from('ideas')
    .insert({ body: body.trim(), kind, project_id: projectId })
    .select('id, project_id, body, kind, archived, created_at, updated_at')
    .single();
  if (error) throw error;
  return { ...(data as Omit<Idea, 'uses'>), uses: [] };
}

export async function updateIdea(id: string, patch: Partial<Pick<Idea, 'body' | 'kind' | 'project_id' | 'archived'>>) {
  const { error } = await db().from('ideas').update(patch).eq('id', id);
  if (error) throw error;
}

export async function deleteIdea(id: string) {
  const { error } = await db().from('ideas').delete().eq('id', id);
  if (error) throw error;
}

export async function findSpots(ideaId: string, projectId: string): Promise<IdeaSpot[]> {
  return (await invokeFunction<{ spots: IdeaSpot[] }>('place-idea', { idea_id: ideaId, project_id: projectId })).spots;
}
