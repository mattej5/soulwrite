import type { Session } from '@supabase/supabase-js';
import * as Linking from 'expo-linking';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Platform } from 'react-native';

import { forgetAiAccess } from './ai-gate';
import { sessionFromUrl } from './auth-url';
import { supabase, supabaseConfigured } from './supabase';

type AuthState = {
  session: Session | null;
  loading: boolean;
  // Without Supabase env vars the app runs in preview mode so screens can be built before the backend exists.
  preview: boolean;
  // Set when a magic link fails (expired, already used, wrong device).
  linkError: string | null;
  clearLinkError: () => void;
};

const AuthContext = createContext<AuthState>({
  session: null,
  loading: true,
  preview: false,
  linkError: null,
  clearLinkError: () => {},
});

export const authRedirectUrl = () => Linking.createURL('auth/callback');

export async function sendMagicLink(email: string) {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { error } = await supabase.auth.signInWithOtp({
    email: email.trim(),
    options: { emailRedirectTo: authRedirectUrl() },
  });
  if (error) throw error;
}

export async function signOut() {
  forgetAiAccess();
  await supabase?.auth.signOut();
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(supabaseConfigured);
  const [linkError, setLinkError] = useState<string | null>(null);
  const handledUrls = useRef(new Set<string>());
  const setupDoneFor = useRef<string | null>(null);
  const incomingUrl = Linking.useLinkingURL();

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setLoading(false);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => data.subscription.unsubscribe();
  }, []);

  // Web reads the callback URL from the address bar; native gets it from the OS deep link.
  useEffect(() => {
    const url = Platform.OS === 'web' ? globalThis.location?.href : incomingUrl;
    if (!supabase || !url || handledUrls.current.has(url)) return;
    if (!/access_token|[?&#]code=|error/.test(url)) return;
    handledUrls.current.add(url);
    sessionFromUrl(supabase, url).then((result) => {
      if (typeof result === 'object') setLinkError(result.error);
      if (Platform.OS === 'web' && result !== 'no_tokens') {
        globalThis.history?.replaceState(null, '', '/auth/callback');
      }
    });
  }, [incomingUrl]);

  useEffect(() => {
    const uid = session?.user.id;
    if (!supabase || !uid || setupDoneFor.current === uid) return;
    setupDoneFor.current = uid;
    supabase.rpc('ensure_user_setup').then(({ error }) => {
      if (error) console.warn('ensure_user_setup failed', error.message);
      // An invite may have just turned AI on.
      forgetAiAccess();
    });
  }, [session?.user.id]);

  return (
    <AuthContext.Provider
      value={{
        session,
        loading,
        preview: !supabaseConfigured,
        linkError,
        clearLinkError: () => setLinkError(null),
      }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
