import { Link, type Href } from 'expo-router';
import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { colors, fonts, minTouch, radius, space } from '@/lib/theme';

type Props = {
  title: string;
  spec: string;
  links?: { label: string; href: Href }[];
  children?: ReactNode;
};

// Scaffold-only screen body. Each route replaces this when it is built.
export function Placeholder({ title, spec, links = [], children }: Props) {
  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <ScrollView contentContainerStyle={styles.body}>
        <Text style={styles.title} accessibilityRole="header">
          {title}
        </Text>
        <Text style={styles.spec}>Spec: docs/specs/{spec}</Text>
        {children}
        <View style={styles.links}>
          {links.map((l) => (
            <Link key={l.label} href={l.href} style={styles.link}>
              {l.label}
            </Link>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.paper },
  body: { padding: space.xl, gap: space.lg },
  title: { fontFamily: fonts.serifBold, fontSize: 30, color: colors.ink },
  spec: { fontFamily: fonts.sans, fontSize: 13, color: colors.muted },
  links: { gap: space.sm, marginTop: space.md },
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
    overflow: 'hidden',
  },
});
