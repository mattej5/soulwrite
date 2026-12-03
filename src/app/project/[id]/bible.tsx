import { router, useLocalSearchParams } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BiblePanel } from '@/components/bible';
import { Button, ErrorBanner, IconButton, StateView, icons } from '@/components/ui';
import { colors, fonts, space, displayScale } from '@/lib/theme';
import { useWorkspace } from '@/lib/workspace';

export default function Bible() {
  const { id, section } = useLocalSearchParams<{ id: string; section?: string }>();
  const { project, loading, error, clearError, reload } = useWorkspace();
  const close = () => (router.canGoBack() ? router.back() : router.replace(`/project/${id}`));

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      {error ? <ErrorBanner text={error} onClose={clearError} /> : null}
      <View style={styles.column}>
        <View style={styles.bar}>
          <IconButton icon={icons.close} label="Close bible" onPress={close} />
          <Text style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={displayScale} numberOfLines={1}>
            Story bible
          </Text>
        </View>
        {loading ? (
          <StateView loading body="Loading the bible…" />
        ) : project ? (
          <BiblePanel sectionId={section ?? null} onShown={close} />
        ) : (
          <StateView title="Could not load this project.">
            <Button label="Try again" onPress={reload} />
          </StateView>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.paper },
  column: { flex: 1, width: '100%', maxWidth: 720, alignSelf: 'center' },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    paddingHorizontal: space.sm,
    paddingTop: space.xs,
  },
  title: {
    flex: 1,
    fontFamily: fonts.serifBold,
    fontSize: 24,
    color: colors.ink,
  },
});
