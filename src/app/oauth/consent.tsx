import { Redirect, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, StateView } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { consentDetails, decide, rememberConsent } from '@/lib/oauth';
import { colors, fonts, radius, space, displayScale } from '@/lib/theme';

// docs/specs/15-mcp.md: an outside AI asks to act for the author. Supabase Auth sends the author here.
type Details = { client: { name: string; uri: string }; redirect_uri: string; user: { email: string } };

const CAN = [
  'Read your projects, story bible, voice and ideas',
  'Propose rewrites and new passages for you to keep or toss',
  'Keep, toss or undo proposals when you tell it to',
  'Suggest bible cards, save ideas, add sections and start projects',
];
const CANNOT = ['Delete projects, sections or paragraphs', 'Change your voice or your account'];

function go(url: string) {
  if (Platform.OS === 'web') globalThis.location.assign(url);
  else Linking.openURL(url);
}

export default function Consent() {
  const { authorization_id: id } = useLocalSearchParams<{ authorization_id?: string }>();
  const { session, loading } = useAuth();
  const [details, setDetails] = useState<Details | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!id || !session) return;
    let live = true;
    consentDetails(id)
      .then((d) => {
        if (!live) return;
        // Already approved before: Supabase hands back the redirect straight away.
        if ('redirect_url' in d) go(d.redirect_url);
        else setDetails(d as Details);
      })
      .catch((e) => live && setError(e instanceof Error ? e.message : 'Could not load this request.'));
    return () => {
      live = false;
    };
  }, [id, session]);

  if (!id) return <Redirect href="/" />;
  if (!loading && !session) {
    rememberConsent(id);
    return <Redirect href="/sign-in" />;
  }

  async function answer(allow: boolean) {
    if (!id) return;
    setBusy(true);
    try {
      go(await decide(id, allow));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not send your answer.');
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.column}>
        {error ? (
          <StateView title="This request did not load" body={error} />
        ) : !details ? (
          <StateView loading />
        ) : (
          <>
            <Text style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={displayScale}>
              Connect {details.client.name || 'an AI app'} to SoulWrite?
            </Text>
            <Text style={styles.meta}>
              {details.client.uri ? `${details.client.uri} · ` : ''}as {details.user.email}
            </Text>
            <View style={styles.card}>
              <Text style={styles.label}>It can</Text>
              {CAN.map((t) => (
                <Text key={t} style={styles.item}>
                  {t}
                </Text>
              ))}
              <Text style={[styles.label, { marginTop: space.md }]}>It cannot</Text>
              {CANNOT.map((t) => (
                <Text key={t} style={styles.item}>
                  {t}
                </Text>
              ))}
            </View>
            <Text style={styles.meta}>Remove it any time in Account.</Text>
            <View style={styles.actions}>
              <Button label="Allow" kind="primary" disabled={busy} onPress={() => answer(true)} />
              <Button label="Deny" disabled={busy} onPress={() => answer(false)} />
            </View>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.paper },
  column: { width: '100%', maxWidth: 560, alignSelf: 'center', padding: space.xl, paddingTop: space.huge, gap: space.lg },
  title: { fontFamily: fonts.serifBold, fontSize: 28, lineHeight: 36, color: colors.ink },
  meta: { fontFamily: fonts.sans, fontSize: 14, lineHeight: 20, color: colors.muted },
  card: { backgroundColor: colors.surface, borderRadius: radius.card, borderWidth: 1, borderColor: colors.line, padding: space.lg, gap: space.sm },
  label: { fontFamily: fonts.sansBold, fontSize: 12, letterSpacing: 0.6, textTransform: 'uppercase', color: colors.muted },
  item: { fontFamily: fonts.sans, fontSize: 16, lineHeight: 23, color: colors.ink },
  actions: { flexDirection: 'row', gap: space.md },
});
