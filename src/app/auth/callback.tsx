import { Redirect } from 'expo-router';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { useAuth } from '@/lib/auth';
import { colors, fonts, space } from '@/lib/theme';

// The AuthProvider turns the link's tokens into a session; this screen waits for the outcome.
export default function AuthCallback() {
  const { session, linkError } = useAuth();

  if (session) return <Redirect href="/" />;
  if (linkError) return <Redirect href="/sign-in" />;

  return (
    <View style={styles.center}>
      <ActivityIndicator color={colors.ink} />
      <Text style={styles.text}>Signing in…</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.md, backgroundColor: colors.paper },
  text: { fontFamily: fonts.sans, fontSize: 15, color: colors.muted },
});
