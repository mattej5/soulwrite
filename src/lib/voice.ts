import { supabase } from './supabase';

export type Rule = { text: string; on: boolean };
export type Sample = { id: string; title: string; body: string };
export type Profile = {
  id: string;
  project_id: string | null;
  name: string;
  rules: Rule[];
  banned_words: string[];
  notes: string | null;
  voice_samples: Sample[];
};

function db() {
  if (!supabase) throw new Error('Supabase is not configured.');
  return supabase;
}

const SELECT = 'id, project_id, name, rules, banned_words, notes, voice_samples(id, title, body)';

export async function loadProfiles(): Promise<Profile[]> {
  const { data, error } = await db().from('voice_profiles').select(SELECT).order('project_id', { nullsFirst: true });
  if (error) throw error;
  return data as Profile[];
}

export async function updateProfile(id: string, patch: Partial<Pick<Profile, 'rules' | 'banned_words' | 'notes'>>) {
  const { error } = await db().from('voice_profiles').update(patch).eq('id', id);
  if (error) throw error;
}

export async function addSample(profileId: string, title: string, body: string): Promise<Sample> {
  const { data, error } = await db()
    .from('voice_samples')
    .insert({ profile_id: profileId, title: title.trim(), body })
    .select('id, title, body')
    .single();
  if (error) throw error;
  return data as Sample;
}

export async function deleteSample(id: string) {
  const { error } = await db().from('voice_samples').delete().eq('id', id);
  if (error) throw error;
}

// An override starts as a copy of the default profile, samples included.
export async function createOverride(base: Profile, projectId: string, projectTitle: string): Promise<Profile> {
  const { data, error } = await db()
    .from('voice_profiles')
    .insert({ project_id: projectId, name: projectTitle, rules: base.rules, banned_words: base.banned_words, notes: base.notes })
    .select('id')
    .single();
  if (error) throw error;
  if (base.voice_samples.length) {
    const { error: se } = await db()
      .from('voice_samples')
      .insert(base.voice_samples.map((s) => ({ profile_id: data.id, title: s.title, body: s.body })));
    if (se) throw se;
  }
  const { data: full, error: fe } = await db().from('voice_profiles').select(SELECT).eq('id', data.id).single();
  if (fe) throw fe;
  return full as Profile;
}

export async function deleteProfile(id: string) {
  const { error } = await db().from('voice_profiles').delete().eq('id', id);
  if (error) throw error;
}

export const wordCount = (s: string) => (s.match(/\S+/g) ?? []).length;
