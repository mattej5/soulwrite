import { FunctionsHttpError } from '@supabase/supabase-js';

import { supabase } from './supabase';

export type ChatMessage = {
  id: string;
  project_id: string;
  role: 'user' | 'assistant';
  body: string;
  meta: Record<string, unknown>;
  created_at: string;
};

const MESSAGES: Record<string, string> = {
  no_access: 'AI is off for this account.',
  daily_limit: 'Daily AI limit reached. It resets at midnight UTC.',
  ai_not_configured: 'AI is not set up on the server yet.',
  model_error: 'The model did not answer. Try again.',
  bad_model_output: 'The answer came back in a form the app could not read. Try again.',
};

export async function loadChat(projectId: string): Promise<ChatMessage[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('chat_messages')
    .select('*')
    .eq('project_id', projectId)
    .order('created_at', { ascending: false })
    .limit(50);
  if (error) throw error;
  return (data as ChatMessage[]).reverse();
}

export async function sendChat(input: {
  project_id: string;
  section_id: string;
  message: string;
  selected_ids?: string[];
}): Promise<ChatMessage[]> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await supabase.functions.invoke('chat', { body: input });
  if (error) {
    let code = '';
    if (error instanceof FunctionsHttpError) code = (await error.context.json().catch(() => ({}))).error ?? '';
    throw new Error(MESSAGES[code] ?? 'Could not reach the AI. Try again.');
  }
  return (data.messages as ChatMessage[]).sort((a, b) => a.created_at.localeCompare(b.created_at));
}

export async function aiStatus(): Promise<{ access: boolean; limit: number; calls: number }> {
  if (!supabase) return { access: false, limit: 0, calls: 0 };
  const today = new Date().toISOString().slice(0, 10);
  const [a, u] = await Promise.all([
    supabase.from('ai_access').select('daily_call_limit').maybeSingle(),
    supabase.from('ai_usage').select('calls').eq('day', today).maybeSingle(),
  ]);
  return { access: Boolean(a.data), limit: a.data?.daily_call_limit ?? 0, calls: u.data?.calls ?? 0 };
}
