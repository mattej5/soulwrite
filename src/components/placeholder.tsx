import { Link, type Href } from 'expo-router';
import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { IconButton, icons } from '@/components/ui';
import { colors, fonts, minTouch, radius, space } from '@/lib/theme';

type Props = {
  title: string;
  spec: string;
  links?: { label: string; href: Href }[];
  onBack?: () => void;
  children?: ReactNode;
};

// Shell for a route that isn't built yet. `spec` names the spec section the route will follow.
export function Placeholder({ title, spec, links = [], onBack, children }: Props) {
  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <ScrollView contentContainerStyle={styles.body}>
        <View style={styles.header}>
          {onBack ? <IconButton icon={icons.back} label="Back" onPress={onBack} /> : null}
          <Text style={styles.title} accessibilityRole="header">
            {title}
          </Text>
        </View>
        {children ?? (
          <View style={styles.card} accessibilityHint={`Spec: ${spec}`}>
            <Text style={styles.cardTitle}>Not built yet</Text>
            <Text style={styles.cardText}>This screen comes in a later build.</Text>
          </View>
        )}
        {links.length ? (
          <View style={styles.links}>
            {links.map((l) => (
              <Link key={l.label} href={l.href} style={styles.link}>
                {l.label}
              </Link>
            ))}
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.paper },
  body: {
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
    paddingHorizontal: space.xl,
    paddingTop: space.xl,
    paddingBottom: space.huge,
    gap: space.xl,
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.xs, marginLeft: -space.sm },
  title: { flex: 1, fontFamily: fonts.serifBold, fontSize: 30, color: colors.ink, marginLeft: space.sm },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.line,
    padding: space.xl,
    gap: space.sm,
  },
  cardTitle: { fontFamily: fonts.serifBold, fontSize: 19, color: colors.ink },
  cardText: { fontFamily: fonts.sans, fontSize: 15, lineHeight: 22, color: colors.muted },
  links: { gap: space.sm },
  link: {
    minHeight: minTouch,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    backgroundColor: colors.surface,
    fontFamily: fonts.sansMedium,
    fontSize: 16,
    color: colors.ink,
    textAlign: 'center',
    overflow: 'hidden',
  },
});
