import { Redirect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { StateView } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { colors } from '@/lib/theme';

// The AuthProvider turns the link's tokens into a session; this screen waits for the outcome.
export default function AuthCallback() {
  const { session, linkError } = useAuth();

  if (session) return <Redirect href="/" />;
  if (linkError) return <Redirect href="/sign-in" />;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.paper }}>
      <StateView loading body="Signing in…" />
    </SafeAreaView>
  );
}
