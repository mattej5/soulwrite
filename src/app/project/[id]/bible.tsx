import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BiblePanel } from '@/components/bible';
import { ErrorBanner } from '@/components/ui';
import { colors, fonts, space } from '@/lib/theme';
import { useWorkspace } from '@/lib/workspace';

export default function Bible() {
  const { error, clearError } = useWorkspace();
  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      {error ? <ErrorBanner text={error} onClose={clearError} /> : null}
      <View style={styles.bar}>
        <Pressable accessibilityRole="button" onPress={() => router.back()} style={styles.back}>
          <Text style={styles.backText}>‹ Manuscript</Text>
        </Pressable>
        <Text style={styles.title} accessibilityRole="header">
          Story bible
        </Text>
      </View>
      <BiblePanel />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.paper },
  bar: { paddingHorizontal: space.lg, gap: space.xs },
  back: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  backText: { fontFamily: fonts.sansMedium, fontSize: 16, color: colors.accent },
  title: { fontFamily: fonts.serifBold, fontSize: 28, color: colors.ink },
});
