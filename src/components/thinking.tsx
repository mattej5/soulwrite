import { useEffect } from 'react';
import { StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import Animated, {
  Easing,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

import { colors, fonts, radius, space } from '@/lib/theme';

// AI is working: a pen line that writes itself in a loop, beside an honest label that shimmers.
// No fake progress steps; the label says only what the request covers.

// A small cursive loop. It is revealed left to right, like a pen writing it, then fades and starts again.
// (A width reveal instead of an animated dash offset: it behaves the same on iOS, Android and web.)
const LOOP = 'M2 14 C 8 14, 10 4, 15 4 C 20 4, 19 15, 14 15 C 9 15, 12 6, 20 8 C 26 10, 28 14, 34 12 C 40 10, 42 6, 50 8';

export function InkLoop({ color = colors.accent, size = 1.3 }: { color?: string; size?: number }) {
  const reduced = useReducedMotion();
  const drawn = useSharedValue(reduced ? 1 : 0);
  const fade = useSharedValue(1);
  const w = 52 * size;
  const h = 18 * size;

  useEffect(() => {
    if (reduced) return;
    drawn.set(withRepeat(withSequence(withTiming(1, { duration: 1300, easing: Easing.inOut(Easing.cubic) }), withDelay(500, withTiming(1, { duration: 0 })), withTiming(0, { duration: 0 })), -1));
    fade.set(withRepeat(withSequence(withTiming(1, { duration: 1500 }), withTiming(0, { duration: 300 }), withTiming(1, { duration: 0 })), -1));
  }, [reduced, drawn, fade]);

  const reveal = useAnimatedStyle(() => ({ width: w * drawn.get(), opacity: fade.get() }));

  return (
    <View style={{ width: w, height: h }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Animated.View style={[{ height: h, overflow: 'hidden' }, reveal]}>
        <Svg width={w} height={h} viewBox="0 0 52 18">
          <Path d={LOOP} stroke={color} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </Svg>
      </Animated.View>
    </View>
  );
}

function Letter({ ch, i, n, wave }: { ch: string; i: number; n: number; wave: SharedValue<number> }) {
  const style = useAnimatedStyle(() => {
    const head = wave.get() * (n + 8) - 4;
    const d = Math.abs(i - head);
    return { opacity: interpolate(d, [0, 3, 6], [1, 0.62, 0.42], 'clamp') };
  });
  return <Animated.Text style={style}>{ch}</Animated.Text>;
}

export function ShimmerText({ text, style }: { text: string; style?: StyleProp<TextStyle> }) {
  const reduced = useReducedMotion();
  const wave = useSharedValue(0);
  useEffect(() => {
    if (reduced) return;
    wave.set(withRepeat(withTiming(1, { duration: 1600, easing: Easing.linear }), -1));
  }, [reduced, wave]);
  if (reduced) return <Text style={style}>{text}</Text>;
  const chars = [...text];
  return (
    <Text style={style} accessibilityLabel={text}>
      {chars.map((ch, i) => (
        <Letter key={i} ch={ch} i={i} n={chars.length} wave={wave} />
      ))}
    </Text>
  );
}

export function Thinking({ label, color, style, textStyle }: { label: string; color?: string; style?: StyleProp<ViewStyle>; textStyle?: StyleProp<TextStyle> }) {
  return (
    <View style={[styles.row, style]} accessibilityRole="progressbar" accessibilityLabel={label} accessibilityLiveRegion="polite">
      <InkLoop color={color} />
      <ShimmerText text={label} style={[styles.label, textStyle]} />
    </View>
  );
}

function Line({ width, delay }: { width: `${number}%`; delay: number }) {
  const reduced = useReducedMotion();
  const grow = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    if (reduced) return;
    grow.set(
      withDelay(
        delay,
        withRepeat(withSequence(withTiming(1, { duration: 900, easing: Easing.out(Easing.cubic) }), withTiming(1, { duration: 900 }), withTiming(0, { duration: 350 })), -1),
      ),
    );
  }, [reduced, grow, delay]);
  const style = useAnimatedStyle(() => ({ transform: [{ scaleX: grow.get() }], opacity: 0.25 + 0.35 * grow.get() }));
  return (
    <View style={{ width }}>
      <Animated.View style={[styles.ink, style]} />
    </View>
  );
}

// Where a draft will land: faint lines that write themselves in, then make way for the real text.
export function InkLines({ label }: { label: string }) {
  return (
    <View style={styles.lines} accessibilityRole="progressbar" accessibilityLabel={label} accessibilityLiveRegion="polite">
      <Line width="96%" delay={0} />
      <Line width="88%" delay={260} />
      <Line width="62%" delay={520} />
      <ShimmerText text={label} style={styles.linesLabel} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  label: { fontFamily: fonts.sansMedium, fontSize: 14, color: colors.ink2 },
  lines: {
    gap: 12,
    marginLeft: 48,
    marginVertical: space.md,
    padding: space.lg,
    borderRadius: radius.card,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.glowRing,
  },
  ink: { height: 7, borderRadius: 4, backgroundColor: colors.accent, transformOrigin: 'left' },
  linesLabel: { fontFamily: fonts.sansMedium, fontSize: 13, color: colors.ink2, marginTop: 2 },
});
