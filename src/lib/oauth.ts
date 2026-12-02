import { Platform } from 'react-native';

import { supabase } from './supabase';

// docs/specs/15-mcp.md. The consent id has to survive a magic-link sign-in, which can open a new tab.
const KEY = 'soulwrite.consent';

export const mcpUrl = () => `${process.env.EXPO_PUBLIC_SUPABASE_URL ?? ''}/functions/v1/mcp`;

export function rememberConsent(id: string) {
  if (Platform.OS === 'web') globalThis.localStorage?.setItem(KEY, id);
}

export function takeConsent(): string | null {
  if (Platform.OS !== 'web') return null;
  const id = globalThis.localStorage?.getItem(KEY) ?? null;
  if (id) globalThis.localStorage?.removeItem(KEY);
  return id;
}

function db() {
  if (!supabase) throw new Error('Supabase is not configured.');
  return supabase;
}

export type Grant = { client: { id: string; name: string; uri: string }; scopes: string[]; granted_at: string };

export async function listGrants(): Promise<Grant[]> {
  const { data, error } = await db().auth.oauth.listGrants();
  if (error) throw error;
  return (data ?? []) as Grant[];
}

export async function revokeGrant(clientId: string) {
  const { error } = await db().auth.oauth.revokeGrant({ clientId });
  if (error) throw error;
}

export async function consentDetails(id: string) {
  const { data, error } = await db().auth.oauth.getAuthorizationDetails(id);
  if (error) throw error;
  return data;
}

export async function decide(id: string, allow: boolean): Promise<string> {
  const { data, error } = allow
    ? await db().auth.oauth.approveAuthorization(id, { skipBrowserRedirect: true })
    : await db().auth.oauth.denyAuthorization(id, { skipBrowserRedirect: true });
  if (error) throw error;
  return data.redirect_url;
}
