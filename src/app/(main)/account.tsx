import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, Text } from 'react-native';

import { Placeholder } from '@/components/placeholder';
import { aiStatus } from '@/lib/ai';
import { signOut, useAuth } from '@/lib/auth';
import { colors, fonts, minTouch, radius } from '@/lib/theme';

export default function Account() {
  const { session, preview } = useAuth();
  const [ai, setAi] = useState<{ access: boolean; limit: number; calls: number } | null>(null);
  useFocusEffect(
    useCallback(() => {
      aiStatus().then(setAi).catch(() => setAi(null));
    }, []),
  );
  const line = { fontFamily: fonts.sans, fontSize: 15, color: colors.ink2 };

  return (
    <Placeholder title="Account" spec="04-screens.md (Account), 02-auth-and-access.md">
      <Text style={line}>{preview ? 'Preview mode: Supabase is not configured.' : (session?.user.email ?? '')}</Text>
      {ai ? (
        <>
          <Text style={line}>AI access: {ai.access ? 'on' : 'off'}</Text>
          {ai.access ? <Text style={line}>Today: {ai.calls} of {ai.limit} AI calls</Text> : null}
        </>
      ) : null}
      {session ? (
        <Pressable
          accessibilityRole="button"
          onPress={signOut}
          style={{
            minHeight: minTouch,
            borderRadius: radius.control,
            borderWidth: 1,
            borderColor: colors.lineStrong,
            alignItems: 'center',
            justifyContent: 'center',
          }}>
          <Text style={{ fontFamily: fonts.sansMedium, fontSize: 16, color: colors.ink }}>Sign out</Text>
        </Pressable>
      ) : null}
    </Placeholder>
  );
}
