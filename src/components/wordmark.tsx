import { StyleSheet, Text, View } from 'react-native';

import { colors, fonts, displayScale } from '@/lib/theme';

// "Soul" in a hand that looks written, "Write" in Literata. Header sizes only: below about 24 the hand stops reading.
export function Wordmark({ size = 36, reversed = false }: { size?: number; reversed?: boolean }) {
  return (
    <View style={styles.row} accessible accessibilityRole="header" accessibilityLabel="SoulWrite">
      <Text
        maxFontSizeMultiplier={displayScale}
        style={[styles.soul, { fontSize: size * 0.9, lineHeight: size * 1.5, marginRight: size * 0.16, color: reversed ? colors.glowRing : colors.accent }]}>
        Soul
      </Text>
      <Text maxFontSizeMultiplier={displayScale} style={[styles.write, { fontSize: size, lineHeight: size * 1.5, color: reversed ? colors.paper : colors.ink }]}>Write</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'baseline' },
  soul: { fontFamily: fonts.hand },
  write: { fontFamily: fonts.serifBold, letterSpacing: -0.5 },
});
