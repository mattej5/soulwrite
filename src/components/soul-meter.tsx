import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

import { Dialog } from '@/components/ui';
import { breakpoints, colors, fonts, minTouch, radius, space } from '@/lib/theme';
import { useWorkspace } from '@/lib/workspace';

// docs/specs/10-soul.md, "Soul meter": how much of the project is the author's.
const HAND_WEIGHT = 0.7;
// The bible counts in full at one card or image per this many prose paragraphs, and never fewer than MIN_GOAL.
const PER_ITEM = 10;
const MIN_GOAL = 10;

export function useSoul() {
  const { bySection, numbers, keptIds, credit, cards, images } = useWorkspace();
  return useMemo(() => {
    const prose = [...bySection.values()].flat().filter((p) => numbers.has(p.id) && p.kind === 'prose' && p.body.trim());
    const asKept = prose.filter((p) => keptIds.has(p.id) && p.version === 1);
    const directed = asKept.filter((p) => (credit.get(p.id) ?? 0) > 0);
    const kept = asKept.length - directed.length;
    const edited = prose.filter((p) => keptIds.has(p.id) && p.version > 1).length;
    const written = prose.length - asKept.length - edited;
    const own = cards.filter((c) => c.status === 'active' && (c.author_owned || c.origin !== 'auto_from_prose')).length;
    const pics = images.length;
    const goal = Math.max(MIN_GOAL, Math.ceil(prose.length / PER_ITEM));
    const hand = prose.length ? (written + edited + directed.reduce((n, p) => n + credit.get(p.id)!, 0)) / prose.length : 0;
    const bible = Math.min(1, (own + pics) / goal);
    const pct = prose.length || own || pics ? Math.floor(100 * (HAND_WEIGHT * hand + (1 - HAND_WEIGHT) * bible)) : 0;
    return { pct, kept, edited, directed: directed.length, written, own, pics, goal, total: prose.length };
  }, [bySection, numbers, keptIds, credit, cards, images]);
}

const FLAME = 'M12 1.5C12.6 4.8 10.3 6.9 8.6 9.1C7.2 10.9 6 12.9 6 15.4A6 6 0 0 0 18 15.4C18 12.6 16.6 10.5 15.2 9.1C15.3 10.9 14.6 12.3 13.4 12.9C13.9 9.1 13.3 5 12 1.5Z';
const CORE = 'M12 13C13.3 14.4 14.3 15.6 14.3 17.2A2.3 2.3 0 0 1 9.7 17.2C9.7 15.7 10.8 14.4 12 13Z';
// The flame's drawn height inside its 24 px box, so 0% and 100% sit at its base and tip.
const TOP = 1.5 / 24;
const BOTTOM = 21.4 / 24;

function FlameShape({ size, fill, core }: { size: number; fill: string; core?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d={FLAME} fill={fill} />
      {core ? <Path d={CORE} fill={core} /> : null}
    </Svg>
  );
}

// docs/specs/10-soul.md: the flame fills from the base up; it flickers once when the number rises.
function Flame({ pct, size }: { pct: number; size: number }) {
  const reduced = useReducedMotion();
  const level = (p: number) => size * (1 - BOTTOM) + (size * (BOTTOM - TOP) * p) / 100;
  const fill = useSharedValue(reduced ? level(pct) : level(0));
  const flicker = useSharedValue(1);
  const last = useRef<number | null>(null);

  useEffect(() => {
    const target = size * (1 - BOTTOM) + (size * (BOTTOM - TOP) * pct) / 100;
    if (reduced) {
      fill.value = target;
    } else {
      fill.value = withTiming(target, { duration: 1100, easing: Easing.out(Easing.cubic) });
      if (last.current !== null && pct > last.current) {
        flicker.value = withSequence(withTiming(1.18, { duration: 160 }), withTiming(0.96, { duration: 140 }), withTiming(1, { duration: 260 }));
      }
    }
    last.current = pct;
  }, [pct, reduced, size, fill, flicker]);

  const fillStyle = useAnimatedStyle(() => ({ height: fill.value }));
  const flickerStyle = useAnimatedStyle(() => ({ transform: [{ scale: flicker.value }] }));

  return (
    <Animated.View style={[{ width: size, height: size, transformOrigin: 'bottom' }, flickerStyle]}>
      <FlameShape size={size} fill={colors.sunk} />
      <Animated.View style={[styles.level, fillStyle]}>
        <View style={{ position: 'absolute', bottom: 0, left: 0 }}>
          <FlameShape size={size} fill={colors.accent} core={colors.glowRing} />
        </View>
      </Animated.View>
    </Animated.View>
  );
}

export function SoulMeter() {
  const soul = useSoul();
  const [open, setOpen] = useState(false);
  const compact = useWindowDimensions().width < breakpoints.regular;
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Soul ${soul.pct} percent. Show what counts.`}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [styles.pill, pressed && { backgroundColor: colors.sunk }]}>
        {compact ? null : <Text style={styles.label}>Soul</Text>}
        <Flame pct={soul.pct} size={26} />
        <Text style={styles.pct}>{soul.pct}%</Text>
      </Pressable>
      <Dialog visible={open} title={`Soul ${soul.pct}%`} onClose={() => setOpen(false)}>
        <View style={styles.big}>
          <Flame pct={soul.pct} size={96} />
        </View>
        <View style={styles.rows}>
          <Row label="Paragraphs you wrote" value={soul.written} />
          <Row label="AI paragraphs you edited" value={soul.edited} />
          <Row label="AI rewrites you asked for" value={soul.directed} />
          <Row label="AI paragraphs kept as they were" value={soul.kept} />
          <Row label="Bible cards" value={soul.own} />
          <Row label="Images" value={soul.pics} />
        </View>
        <Text style={styles.note}>
          70% is your hand in the prose. A rewrite you asked for, such as cutting an overused word, counts at least half,
          and more when it keeps your own words. 30% is the bible: cards and images count in full at {soul.goal}.
        </Text>
      </Dialog>
    </>
  );
}

function Row({ label, value }: { label: string; value: number }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    minHeight: minTouch,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    paddingHorizontal: space.xs,
    borderRadius: radius.chip,
  },
  label: { fontFamily: fonts.sansMedium, fontSize: 12, color: colors.muted },
  pct: { fontFamily: fonts.sansBold, fontSize: 13, color: colors.accentDeep, minWidth: 34 },
  level: { position: 'absolute', bottom: 0, left: 0, right: 0, overflow: 'hidden' },
  big: { alignItems: 'center', marginTop: space.sm },
  rows: { marginTop: space.lg, gap: space.sm },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: space.md },
  rowLabel: { fontFamily: fonts.sans, fontSize: 15, color: colors.ink2, flex: 1 },
  rowValue: { fontFamily: fonts.sansBold, fontSize: 15, color: colors.ink },
  note: { marginTop: space.lg, fontFamily: fonts.sans, fontSize: 13, color: colors.muted },
});
