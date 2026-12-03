import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import { Platform } from 'react-native';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

export const supabaseConfigured = Boolean(url && anonKey);

// iOS drops a request after 60 seconds with no bytes back. Drafting a post (draft, then bible check) can run past
// that, so edge function calls go through XMLHttpRequest with a 3 minute timeout.
const slowFetch = (input: RequestInfo | URL, init?: RequestInit) =>
  new Promise<Response>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(init?.method ?? 'GET', String(input instanceof Request ? input.url : input));
    xhr.timeout = 180_000;
    new Headers(init?.headers).forEach((value, key) => xhr.setRequestHeader(key, value));
    xhr.onload = () => {
      const headers = new Headers();
      for (const line of xhr.getAllResponseHeaders().trim().split(/\r?\n/)) {
        const i = line.indexOf(':');
        if (i > 0) headers.append(line.slice(0, i).trim(), line.slice(i + 1).trim());
      }
      const empty = [204, 205, 304].includes(xhr.status);
      resolve(new Response(empty ? null : xhr.responseText, { status: xhr.status, headers }));
    };
    xhr.onerror = () => reject(new TypeError('Network request failed'));
    xhr.ontimeout = () => reject(new TypeError('Network request timed out'));
    init?.signal?.addEventListener('abort', () => xhr.abort());
    xhr.send((init?.body as XMLHttpRequestBodyInit | null | undefined) ?? null);
  });

const clientFetch = (input: RequestInfo | URL, init?: RequestInit) =>
  Platform.OS !== 'web' && String(input instanceof Request ? input.url : input).includes('/functions/v1/')
    ? slowFetch(input, init)
    : fetch(input, init);

export const supabase = supabaseConfigured
  ? createClient(url!, anonKey!, {
      global: { fetch: clientFetch },
      auth: {
        storage: AsyncStorage,
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
      },
    })
  : null;
