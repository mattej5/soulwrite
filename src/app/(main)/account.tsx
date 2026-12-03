import * as Clipboard from 'expo-clipboard';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, Chip, Field } from '@/components/ui';
import { aiStatus } from '@/lib/ai';
import { sendFeedback, type FeedbackKind } from '@/lib/feedback';
import { signOut, useAuth } from '@/lib/auth';
import { listGrants, mcpUrl, revokeGrant, type Grant } from '@/lib/oauth';
import { READING_FONTS, READING_SIZES, READING_SPACING, useProseStyle, useReading } from '@/lib/reading';
import { colors, fonts, radius, space, displayScale } from '@/lib/theme';

type Ai = { access: boolean; limit: number; calls: number };

export default function Account() {
  const { session, preview } = useAuth();
  const [ai, setAi] = useState<Ai | 'error' | null>(null);
  const [grants, setGrants] = useState<Grant[] | 'error' | null>(null);
  const [copied, setCopied] = useState(false);
  const { reading, setReading } = useReading();
  const sample = useProseStyle();
  const [kind, setKind] = useState<FeedbackKind>('problem');
  const [note, setNote] = useState('');
  const [sent, setSent] = useState<'sending' | 'sent' | 'error' | null>(null);
  useFocusEffect(
    useCallback(() => {
      aiStatus()
        .then(setAi)
        .catch(() => setAi('error'));
      listGrants()
        .then(setGrants)
        .catch(() => setGrants('error'));
    }, []),
  );

  async function remove(g: Grant) {
    setGrants((gs) => (Array.isArray(gs) ? gs.filter((x) => x.client.id !== g.client.id) : gs));
    await revokeGrant(g.client.id).catch(() => listGrants().then(setGrants));
  }

  async function submit() {
    setSent('sending');
    try {
      await sendFeedback(kind, note);
      setNote('');
      setSent('sent');
    } catch {
      setSent('error');
    }
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <ScrollView contentContainerStyle={styles.column}>
        <Text style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={displayScale}>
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
          <Text style={styles.groupLabel}>Reading and writing</Text>
          <View style={styles.card}>
            <Text style={styles.meta}>For manuscript and editor text on this device.</Text>
            <Text style={styles.value}>Font</Text>
            <View style={styles.chips}>
              {READING_FONTS.map((f) => (
                <Chip key={f.id} label={f.label} selected={reading.font === f.id} onPress={() => setReading({ font: f.id })} />
              ))}
            </View>
            <Text style={styles.value}>Text size</Text>
            <View style={styles.chips}>
              {READING_SIZES.map((z) => (
                <Chip key={z.id} label={z.label} selected={reading.size === z.id} onPress={() => setReading({ size: z.id })} />
              ))}
            </View>
            <Text style={styles.value}>Line spacing</Text>
            <View style={styles.chips}>
              {READING_SPACING.map((z) => (
                <Chip key={z.id} label={z.label} selected={reading.spacing === z.id} onPress={() => setReading({ spacing: z.id })} />
              ))}
            </View>
            <Text style={[styles.sample, sample]}>
              She took out the rag anyway. It was Tuesday, and nobody had told the brass.
            </Text>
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

        {session ? (
          <View style={styles.group}>
            <Text style={styles.groupLabel}>Your own AI</Text>
            <View style={styles.card}>
              <Text style={styles.meta}>Add this server URL as a custom connector in ChatGPT, Claude, Gemini or Cursor. It asks you to approve it here.</Text>
              <View style={styles.row}>
                <Text style={[styles.value, styles.url]} selectable numberOfLines={1}>
                  {mcpUrl()}
                </Text>
                <Button
                  label={copied ? 'Copied' : 'Copy'}
                  onPress={() => Clipboard.setStringAsync(mcpUrl()).then(() => setCopied(true))}
                />
              </View>
              {grants === 'error' ? (
                <Text style={styles.meta}>Could not load connected apps.</Text>
              ) : grants === null ? null : grants.length ? (
                grants.map((g) => (
                  <View key={g.client.id} style={styles.row}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.value}>{g.client.name || 'AI app'}</Text>
                      <Text style={styles.meta}>Connected {new Date(g.granted_at).toLocaleDateString()}</Text>
                    </View>
                    <Button label="Remove" kind="danger" onPress={() => remove(g)} />
                  </View>
                ))
              ) : (
                <Text style={styles.meta}>No apps connected.</Text>
              )}
            </View>
          </View>
        ) : null}

        {session ? (
          <View style={styles.group}>
            <Text style={styles.groupLabel}>Feedback</Text>
            <View style={styles.card}>
              <View style={styles.chips}>
                <Chip label="Something's wrong" selected={kind === 'problem'} onPress={() => setKind('problem')} />
                <Chip label="Suggestion" selected={kind === 'idea'} onPress={() => setKind('idea')} />
              </View>
              <Field
                label={kind === 'problem' ? 'What happened?' : 'What would you change?'}
                value={note}
                onChangeText={(t) => {
                  setNote(t);
                  if (sent !== 'sending') setSent(null);
                }}
                multiline
                maxLength={4000}
              />
              <View style={styles.row}>
                <Text style={styles.meta}>
                  {sent === 'sent' ? 'Sent. Thank you.' : sent === 'error' ? 'Could not send. Try again.' : ''}
                </Text>
                <Button label={sent === 'sending' ? 'Sending' : 'Send'} kind="primary" disabled={!note.trim() || sent === 'sending'} onPress={submit} />
              </View>
            </View>
          </View>
        ) : null}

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
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  sample: { color: colors.ink, paddingTop: space.sm, borderTopWidth: 1, borderTopColor: colors.line },
  value: { fontFamily: fonts.sansMedium, fontSize: 16, color: colors.ink },
  url: { flex: 1, fontFamily: fonts.sans, fontSize: 14 },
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
