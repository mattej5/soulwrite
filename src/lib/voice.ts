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

// One voice per author (docs/specs/04-screens.md, Voice). Projects refine it with bible Style and Never cards.
export async function loadProfile(): Promise<Profile | null> {
  const { data, error } = await db().from('voice_profiles').select(SELECT).is('project_id', null).maybeSingle();
  if (error) throw error;
  return data as Profile | null;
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

export const wordCount = (s: string) => (s.match(/\S+/g) ?? []).length;
