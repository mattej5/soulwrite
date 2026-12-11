import { supabase } from './supabase';

export type Rule = { text: string; on: boolean };
export type Sample = { id: string; title: string; body: string };
export type Profile = {
  id: string;
  project_id: string | null;
  name: string;
  rules: Rule[];
  banned_words: string[];
  // Words to cut back, flagged in the manuscript (Writing stats adds to it). Ignored: unusual words that are fine.
  watch_words: string[];
  ignored_words: string[];
  notes: string | null;
  voice_samples: Sample[];
};

function db() {
  if (!supabase) throw new Error('Supabase is not configured.');
  return supabase;
}

const SELECT = 'id, project_id, name, rules, banned_words, watch_words, ignored_words, notes, voice_samples(id, title, body)';

// One voice per author (docs/specs/04-screens.md, Voice). Projects refine it with bible Style and Never cards.
export async function loadProfile(): Promise<Profile | null> {
  const { data, error } = await db().from('voice_profiles').select(SELECT).is('project_id', null).maybeSingle();
  if (error) throw error;
  return data as Profile | null;
}

export async function updateProfile(id: string, patch: Partial<Pick<Profile, 'rules' | 'banned_words' | 'watch_words' | 'ignored_words' | 'notes'>>) {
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

export type WordLists = { banned: string[]; watch: string[]; ignored: string[] };

// The author's word lists, from the one voice profile.
export async function loadWordLists(): Promise<WordLists> {
  const { data, error } = await db().from('voice_profiles').select('id, banned_words, watch_words, ignored_words').is('project_id', null).maybeSingle();
  if (error) throw error;
  return { banned: data?.banned_words ?? [], watch: data?.watch_words ?? [], ignored: data?.ignored_words ?? [] };
}

// Adds or removes one word in a list, reading the list first so two screens do not undo each other.
export async function setListedWord(list: 'watch_words' | 'ignored_words', word: string, on: boolean) {
  const w = word.trim().toLowerCase();
  const { data, error } = await db().from('voice_profiles').select(`id, ${list}`).is('project_id', null).maybeSingle();
  if (error) throw error;
  if (!data) return;
  const current = ((data as Record<string, unknown>)[list] as string[]) ?? [];
  const next = on ? (current.includes(w) ? current : [...current, w]) : current.filter((x) => x !== w);
  const { error: e } = await db().from('voice_profiles').update({ [list]: next }).eq('id', data.id);
  if (e) throw e;
}
