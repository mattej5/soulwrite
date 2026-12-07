import { FunctionsHttpError } from '@supabase/supabase-js';

import { supabase } from './supabase';
import type { BibleCard, RangeSuggestion, Revision } from './types';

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
  stale: 'That text changed. Select it again.',
  bad_input: 'The app sent a request the server could not read. This is a bug, not your message.',
  range_not_prose: 'Only prose paragraphs can be rewritten. Leave scene breaks and notes out of the selection.',
};

export class Cancelled extends Error {
  constructor() {
    super('Cancelled');
  }
}

export const NOT_BILLED_NOTE = 'Stopped waiting. The server may already have counted this request.';

export async function invokeFunction<T>(name: string, body: object, signal?: AbortSignal): Promise<T> {
  return invoke<T>(name, body, signal);
}

async function invoke<T>(name: string, body: object, signal?: AbortSignal): Promise<T> {
  if (!supabase) throw new Error('Supabase is not configured.');
  if (signal?.aborted) throw new Cancelled();
  const { data, error } = await supabase.functions.invoke(name, { body, signal });
  if (signal?.aborted) throw new Cancelled();
  if (error) {
    let code = '';
    if (error instanceof FunctionsHttpError) code = (await error.context.json().catch(() => ({}))).error ?? '';
    throw new Error(MESSAGES[code] ?? 'Could not reach the AI. Try again.');
  }
  return data as T;
}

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
  mode?: 'chat' | 'hook';
  hook_id?: string | null;
  platform?: string | null;
  cutoff?: number | null;
}, signal?: AbortSignal) {
  const data = await invoke<ChatResult>('chat', input, signal);
  return {
    messages: data.messages.sort((a, b) => a.created_at.localeCompare(b.created_at)),
    revision: data.revision,
    range_suggestion: data.range_suggestion ?? null,
    cards: data.cards ?? [],
    new_section: data.new_section ?? null,
    idea: data.idea ?? null,
    hook_options: data.hook_options ?? [],
  };
}

type ChatResult = {
  messages: ChatMessage[];
  revision: Revision | null;
  range_suggestion: RangeSuggestion | null;
  cards?: BibleCard[];
  new_section?: { label: string } | null;
  idea?: { id: string; body: string } | null;
  hook_options?: string[];
};

export async function extractBible(input: { project_id: string; revision_id: string; new_ids: string[] }) {
  return invoke<{ applied: { action: 'create' | 'update' | 'paid_off'; card: BibleCard }[]; pending: BibleCard[] }>('extract-bible', input);
}

export async function propose(input: {
  project_id: string;
  section_id: string;
  range_ids: string[];
  insert_after?: string | null;
  intent: string;
  source?: 'anchor' | 'vague';
  idea_id?: string | null;
}, signal?: AbortSignal): Promise<Revision> {
  return (await invoke<{ revision: Revision }>('propose', input, signal)).revision;
}

export type CardSuggestion = { kind: string; subject: string | null; body: string };

export async function loadInterview(projectId: string): Promise<ChatMessage[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('chat_messages')
    .select('*')
    .eq('project_id', projectId)
    .not('meta->interview_step', 'is', null)
    .order('created_at');
  if (error) throw error;
  return data as ChatMessage[];
}

export async function answerInterview(input: {
  project_id: string;
  step: number;
  question: { key: string; ask: string; makesCards: string[] };
  answer: string;
  follow_up_used: boolean;
}) {
  return invoke<{ messages: ChatMessage[]; follow_up: string; cards: CardSuggestion[] }>('interview', input);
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
