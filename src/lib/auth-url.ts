import type { SupabaseClient } from '@supabase/supabase-js';

// Magic links land with tokens in the fragment (#access_token=...) for the implicit flow,
// or ?code=... for PKCE. Errors come back as error / error_description in either place.
export function parseAuthParams(url: string) {
  const params = new URLSearchParams();
  const [beforeHash, hash = ''] = url.split('#');
  const query = beforeHash.includes('?') ? beforeHash.slice(beforeHash.indexOf('?') + 1) : '';
  for (const part of [query, hash]) {
    new URLSearchParams(part).forEach((v, k) => params.set(k, v));
  }
  return params;
}

export type AuthUrlResult = 'signed_in' | 'no_tokens' | { error: string };

export async function sessionFromUrl(client: SupabaseClient, url: string): Promise<AuthUrlResult> {
  const p = parseAuthParams(url);
  const err = p.get('error_description') ?? p.get('error');
  if (err) return { error: err.replace(/\+/g, ' ') };

  const code = p.get('code');
  if (code) {
    const { error } = await client.auth.exchangeCodeForSession(code);
    return error ? { error: error.message } : 'signed_in';
  }

  const access_token = p.get('access_token');
  const refresh_token = p.get('refresh_token');
  if (!access_token || !refresh_token) return 'no_tokens';

  const { error } = await client.auth.setSession({ access_token, refresh_token });
  return error ? { error: error.message } : 'signed_in';
}
