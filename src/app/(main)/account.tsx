import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/ui';
import { aiStatus } from '@/lib/ai';
import { signOut, useAuth } from '@/lib/auth';
import { colors, fonts, radius, space } from '@/lib/theme';

type Ai = { access: boolean; limit: number; calls: number };

export default function Account() {
  const { session, preview } = useAuth();
  const [ai, setAi] = useState<Ai | 'error' | null>(null);
  useFocusEffect(
    useCallback(() => {
      aiStatus()
        .then(setAi)
        .catch(() => setAi('error'));
    }, []),
  );

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <ScrollView contentContainerStyle={styles.column}>
        <Text style={styles.title} accessibilityRole="header">
          Account
        </Text>

        <View style={styles.group}>
          <Text style={styles.groupLabel}>Signed in as</Text>
          <View style={styles.card}>
            <Text style={styles.value} selectable>
              {preview ? 'Preview mode' : (session?.user.email ?? '')}
            </Text>
            {preview ? <Text style={styles.meta}>Supabase is not configured. Nothing is saved to a server.</Text> : null}
          </View>
        </View>

        <View style={styles.group}>
          <Text style={styles.groupLabel}>AI access</Text>
          <View style={styles.card}>
            {ai === null ? (
              <ActivityIndicator color={colors.ink} style={{ alignSelf: 'flex-start' }} />
            ) : ai === 'error' ? (
              <Text style={styles.meta}>Could not load AI access.</Text>
            ) : (
              <>
                <View style={styles.row}>
                  <Text style={styles.value}>AI access</Text>
                  <Text style={[styles.badge, ai.access ? styles.badgeOn : styles.badgeOff]}>{ai.access ? 'On' : 'Off'}</Text>
                </View>
                {ai.access ? (
                  <View style={{ gap: space.sm }}>
                    <Text style={styles.meta}>
                      Today: {ai.calls} of {ai.limit} AI calls
                    </Text>
                    {ai.calls >= ai.limit ? <Text style={styles.meta}>Daily AI limit reached. Resets at midnight UTC.</Text> : null}
                    <View
                      style={styles.track}
                      accessibilityRole="progressbar"
                      accessibilityValue={{ min: 0, max: ai.limit, now: ai.calls }}>
                      <View style={[styles.fill, { width: `${Math.min(100, (ai.calls / Math.max(1, ai.limit)) * 100)}%` }]} />
                    </View>
                  </View>
                ) : (
                  <Text style={styles.meta}>AI is off for this account. You can still write and edit.</Text>
                )}
              </>
            )}
          </View>
        </View>

        {session ? <Button label="Sign out" onPress={signOut} /> : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.paper },
  column: {
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
    paddingHorizontal: space.xl,
    paddingTop: space.xl,
    paddingBottom: space.huge,
    gap: space.xxl,
  },
  title: { fontFamily: fonts.serifBold, fontSize: 30, color: colors.ink },
  group: { gap: space.sm },
  groupLabel: {
    fontFamily: fonts.sansBold,
    fontSize: 12,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.muted,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.line,
    padding: space.lg,
    gap: space.md,
  },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md },
  value: { fontFamily: fonts.sansMedium, fontSize: 16, color: colors.ink },
  meta: { fontFamily: fonts.sans, fontSize: 14, lineHeight: 20, color: colors.muted },
  badge: {
    fontFamily: fonts.sansBold,
    fontSize: 13,
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
    borderRadius: radius.chip,
    overflow: 'hidden',
  },
  badgeOn: { backgroundColor: colors.insertBg, color: colors.insertFg },
  badgeOff: { backgroundColor: colors.sunk, color: colors.ink2 },
  track: { height: 6, borderRadius: radius.chip, backgroundColor: colors.sunk, overflow: 'hidden' },
  fill: { height: 6, borderRadius: radius.chip, backgroundColor: colors.ink },
});
