import { Redirect } from 'expo-router';
import { useState } from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';

import { StateView } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { takeConsent } from '@/lib/oauth';
import { colors } from '@/lib/theme';

// The AuthProvider turns the link's tokens into a session; this screen waits for the outcome.
export default function AuthCallback() {
  const { session, linkError } = useAuth();
  // An AI app's connect request that was waiting for this sign-in (spec 15).
  const [consent] = useState(takeConsent);

  if (session && consent) return <Redirect href={{ pathname: '/oauth/consent', params: { authorization_id: consent } }} />;
  if (session) return <Redirect href="/" />;
  if (linkError) return <Redirect href="/sign-in" />;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.paper }}>
      <StateView loading body="Signing in…" />
    </SafeAreaView>
  );
}
