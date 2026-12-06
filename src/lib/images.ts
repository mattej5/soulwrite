import * as ImagePicker from 'expo-image-picker';
import { useEffect, useState } from 'react';

import { supabase } from './supabase';

// docs/specs/17-images.md. Files sit in the private story-media bucket at <owner>/<project>/<uuid>.<ext>.
const BUCKET = 'story-media';
const URL_TTL = 3600;
const MAX_BYTES = 10 * 1024 * 1024;

export type Picked = { uri: string; width: number | null; height: number | null; mime: string; ext: string };

const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };

function db() {
  if (!supabase) throw new Error('Supabase is not configured.');
  return supabase;
}

export async function pickImage(): Promise<Picked | null> {
  const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.85 });
  if (r.canceled || !r.assets[0]) return null;
  const a = r.assets[0];
  const mime = a.mimeType && EXT[a.mimeType] ? a.mimeType : 'image/jpeg';
  return { uri: a.uri, width: a.width ?? null, height: a.height ?? null, mime, ext: EXT[mime] };
}

const hex = () => Array.from({ length: 16 }, () => Math.floor(Math.random() * 16).toString(16)).join('');

export async function uploadImage(projectId: string, picked: Picked): Promise<string> {
  const { data: u } = await db().auth.getUser();
  if (!u.user) throw new Error('Sign in again to add images.');
  const bytes = await (await fetch(picked.uri)).arrayBuffer();
  if (bytes.byteLength > MAX_BYTES) throw new Error('That image is over 10 MB.');
  const path = `${u.user.id}/${projectId}/${hex()}${hex()}.${picked.ext}`;
  const { error } = await db().storage.from(BUCKET).upload(path, bytes, { contentType: picked.mime });
  if (error) throw error;
  return path;
}

export async function removeFiles(paths: string[]) {
  if (!paths.length) return;
  await db().storage.from(BUCKET).remove(paths);
}

const urls = new Map<string, { url: string; until: number }>();

async function signed(path: string): Promise<string | null> {
  const hit = urls.get(path);
  if (hit && hit.until > Date.now()) return hit.url;
  const { data } = await db().storage.from(BUCKET).createSignedUrl(path, URL_TTL);
  if (!data) return null;
  urls.set(path, { url: data.signedUrl, until: Date.now() + (URL_TTL - 300) * 1000 });
  return data.signedUrl;
}

export function useImageUrl(path: string | null | undefined) {
  const [url, setUrl] = useState<string | null>(() => (path ? (urls.get(path)?.url ?? null) : null));
  useEffect(() => {
    let live = true;
    if (path) signed(path).then((u) => live && setUrl(u));
    return () => {
      live = false;
    };
  }, [path]);
  return path ? url : null;
}

export const kindLabel = { heading: 'Chapter heading', reference: 'Reference', art: 'Art' } as const;
