import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

import { supabase } from './supabase';

// docs/specs/18-public-reading.md. Readers need no account. A random key stored on their device says whose
// reactions and comments are theirs.
export const EMOJI = [
  { code: 'heart', glyph: '❤️', label: 'Love' },
  { code: 'laugh', glyph: '😂', label: 'Funny' },
  { code: 'wow', glyph: '😮', label: 'Wow' },
  { code: 'sad', glyph: '😢', label: 'Sad' },
  { code: 'fire', glyph: '🔥', label: 'Fire' },
  { code: 'clap', glyph: '👏', label: 'Applause' },
] as const;
export type EmojiCode = (typeof EMOJI)[number]['code'];

export type PublicMedia = { url: string | null; alt: string; title?: string | null; caption?: string; width?: number; height?: number };
export type PublicParagraph = { id: string; kind: 'prose' | 'break' | 'image'; body: string; media: PublicMedia | null };
export type PublicComment = { id: string; paragraph_id: string; name: string; body: string; created_at: string; mine: boolean };
export type PublicChapter = {
  id: string;
  label: string;
  heading: PublicMedia | null;
  paragraphs: PublicParagraph[];
  reactions: { paragraph_id: string; emoji: EmojiCode; n: number }[];
  mine: { paragraph_id: string; emoji: EmojiCode }[];
  comments: PublicComment[];
};
export type PublicContents = { title: string; sections: { id: string; label: string }[] };

const KEY = 'soulwrite:reader';
const NAME = 'soulwrite:reader-name';

const hex = () => Array.from({ length: 8 }, () => Math.floor(Math.random() * 16).toString(16)).join('');

let cached: string | null = null;
export async function readerKey(): Promise<string> {
  if (cached) return cached;
  let key = await AsyncStorage.getItem(KEY);
  if (!key) {
    key = `${hex()}${hex()}${hex()}${hex()}`;
    await AsyncStorage.setItem(KEY, key);
  }
  cached = key;
  return key;
}

export const savedName = () => AsyncStorage.getItem(NAME);
export const saveName = (name: string) => AsyncStorage.setItem(NAME, name);

function db() {
  if (!supabase) throw new Error('Supabase is not configured.');
  return supabase;
}

const MESSAGES: Record<string, string> = {
  'slow down': 'Too many in a short time. Wait a few minutes and try again.',
  'not found': 'This chapter is no longer available.',
};
function fail(message: string): never {
  throw new Error(MESSAGES[message] ?? 'That did not go through. Try again.');
}

export async function fetchContents(slug: string): Promise<PublicContents | null> {
  const { data, error } = await db().rpc('public_contents', { p_slug: slug });
  if (error) throw new Error('Could not load this story.');
  return (data as PublicContents | null) ?? null;
}

export async function fetchChapter(slug: string, section: string): Promise<PublicChapter | null> {
  const { data, error } = await db().functions.invoke('public-chapter', { body: { slug, section, reader_key: await readerKey() } });
  if (error) {
    const status = (error as { context?: Response }).context?.status;
    if (status === 404) return null;
    throw new Error('Could not load this chapter.');
  }
  return data as PublicChapter;
}

export async function toggleEmoji(slug: string, paragraph: string, emoji: EmojiCode): Promise<boolean> {
  const { data, error } = await db().rpc('public_react', { p_slug: slug, p_paragraph: paragraph, p_reader_key: await readerKey(), p_emoji: emoji });
  if (error) fail(error.message);
  return Boolean(data);
}

export async function postComment(slug: string, paragraph: string, name: string, body: string): Promise<PublicComment> {
  const { data, error } = await db().rpc('public_comment', { p_slug: slug, p_paragraph: paragraph, p_reader_key: await readerKey(), p_name: name, p_body: body });
  if (error) fail(error.message);
  await saveName(name.trim());
  return data as PublicComment;
}

export async function removeComment(id: string) {
  const { error } = await db().rpc('public_delete_comment', { p_comment: id, p_reader_key: await readerKey() });
  if (error) fail(error.message);
}

// The link the author shares. A phone has no web address of its own, so it needs EXPO_PUBLIC_SITE_URL.
export function publicUrl(slug: string): string | null {
  const base = process.env.EXPO_PUBLIC_SITE_URL || (Platform.OS === 'web' && typeof window !== 'undefined' ? window.location.origin : null);
  return base ? `${base.replace(/\/$/, '')}/read/${slug}` : null;
}
