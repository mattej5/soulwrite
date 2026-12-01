import { Image } from 'expo-image';
import { useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Icon, icons } from '@/components/ui';
import { sendMagicLink, useAuth } from '@/lib/auth';
import { colors, fonts, minTouch, radius, space } from '@/lib/theme';

type Status = 'idle' | 'sending' | 'sent';

export default function SignIn() {
  const { linkError, clearLinkError } = useAuth();
  const [email, setEmail] = useState('');
  const [status, setStatus] = useState<Status>('idle');
  const [error, setError] = useState<string | null>(null);
  const valid = /^\S+@\S+\.\S+$/.test(email.trim());
  const shownError = error ?? linkError;

  async function submit() {
    if (!valid || status === 'sending') return;
    setStatus('sending');
    setError(null);
    clearLinkError();
    try {
      await sendMagicLink(email);
      setStatus('sent');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not send the link.');
      setStatus('idle');
    }
  }

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.fill}>
        <View style={styles.column}>
          <View style={styles.brand}>
            <Image source={require('@/assets/images/icon.png')} style={styles.icon} accessibilityIgnoresInvertColors />
            <Text style={styles.wordmark} accessibilityRole="header">
              SoulWrite
            </Text>
          </View>

          {status === 'sent' ? (
            <View style={styles.form} accessibilityLiveRegion="polite">
              <View style={styles.sentIcon}>
                <Icon name={icons.mail} size={24} color={colors.accentDeep} />
              </View>
              <Text style={styles.sentTitle} accessibilityRole="header">
                Check your email
              </Text>
              <Text style={styles.sentText}>
                We sent a sign-in link to <Text style={styles.email}>{email.trim()}</Text>. Open it on this device.
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => setStatus('idle')}
                style={({ pressed }) => [styles.secondary, pressed && styles.pressed]}>
                <Text style={styles.secondaryText}>Use a different email</Text>
              </Pressable>
            </View>
          ) : (
            <View style={styles.form}>
              <Text nativeID="email-label" style={styles.label}>
                Email
              </Text>
              <TextInput
                accessibilityLabelledBy="email-label"
                aria-label="Email"
                value={email}
                onChangeText={setEmail}
                onSubmitEditing={submit}
                placeholder="you@example.com"
                placeholderTextColor={colors.muted}
                autoCapitalize="none"
                autoComplete="email"
                autoCorrect={false}
                keyboardType="email-address"
                textContentType="emailAddress"
                returnKeyType="send"
                style={styles.input}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ disabled: !valid || status === 'sending' }}
                disabled={!valid || status === 'sending'}
                onPress={submit}
                style={({ pressed }) => [styles.primary, (!valid || status === 'sending') && styles.disabled, pressed && styles.pressed]}>
                {status === 'sending' ? (
                  <ActivityIndicator color={colors.paper} />
                ) : (
                  <Text style={styles.primaryText}>Send sign-in link</Text>
                )}
              </Pressable>
              {shownError ? (
                <Text style={styles.error} accessibilityRole="alert">
                  {shownError}
                </Text>
              ) : (
                <Text style={styles.help}>We email you a link. Open it on this device to sign in.</Text>
              )}
            </View>
          )}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.paper },
  fill: { flex: 1 },
  column: {
    flex: 1,
    width: '100%',
    maxWidth: 420,
    alignSelf: 'center',
    paddingHorizontal: 28,
    paddingTop: 80,
    paddingBottom: space.huge,
    gap: space.huge,
  },
  brand: { alignItems: 'center', gap: space.lg },
  icon: { width: 72, height: 72, borderRadius: 16 },
  wordmark: { fontFamily: fonts.serifBold, fontSize: 36, color: colors.ink, letterSpacing: -0.5 },
  form: { gap: space.md },
  label: { fontFamily: fonts.sansMedium, fontSize: 14, color: colors.ink2 },
  input: {
    height: 52,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    borderRadius: radius.control,
    paddingHorizontal: space.lg,
    fontFamily: fonts.sans,
    fontSize: 17,
    color: colors.ink,
    backgroundColor: colors.surface,
  },
  primary: {
    height: 52,
    minHeight: minTouch,
    borderRadius: radius.control,
    backgroundColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryText: { fontFamily: fonts.sansBold, fontSize: 17, color: colors.paper },
  secondary: {
    minHeight: minTouch,
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: space.sm,
  },
  secondaryText: { fontFamily: fonts.sansMedium, fontSize: 16, color: colors.ink },
  disabled: { opacity: 0.45 },
  pressed: { opacity: 0.8 },
  help: { fontFamily: fonts.sans, fontSize: 14, lineHeight: 20, color: colors.muted },
  sentIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.glowBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sentTitle: { fontFamily: fonts.serifBold, fontSize: 26, color: colors.ink },
  sentText: { fontFamily: fonts.sans, fontSize: 16, lineHeight: 24, color: colors.ink2 },
  email: { fontFamily: fonts.sansBold, color: colors.ink },
  error: { fontFamily: fonts.sans, fontSize: 14, lineHeight: 20, color: colors.deleteFg },
});
