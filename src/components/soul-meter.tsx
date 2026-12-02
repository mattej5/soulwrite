import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';

import { Dialog } from '@/components/ui';
import { breakpoints, colors, fonts, minTouch, radius, space } from '@/lib/theme';
import { useWorkspace } from '@/lib/workspace';

// docs/specs/10-soul.md, "Soul meter": how much of the project is the author's.
const CARD_GOAL = 5;
const HAND_WEIGHT = 0.7;

export function useSoul() {
  const { bySection, numbers, keptIds, cards } = useWorkspace();
  return useMemo(() => {
    const prose = [...bySection.values()].flat().filter((p) => numbers.has(p.id) && p.kind === 'prose' && p.body.trim());
    const kept = prose.filter((p) => keptIds.has(p.id) && p.version === 1).length;
    const edited = prose.filter((p) => keptIds.has(p.id) && p.version > 1).length;
    const written = prose.length - kept - edited;
    const own = cards.filter((c) => c.status === 'active' && (c.author_owned || c.origin === 'author')).length;
    const hand = prose.length ? (written + edited) / prose.length : 0;
    const angle = Math.min(1, own / CARD_GOAL);
    const pct = prose.length || own ? Math.floor(100 * (HAND_WEIGHT * hand + (1 - HAND_WEIGHT) * angle)) : 0;
    return { pct, kept, edited, written, own, total: prose.length };
  }, [bySection, numbers, keptIds, cards]);
}

function Bar({ pct, height }: { pct: number; height: number }) {
  const reduced = useReducedMotion();
  const fill = useSharedValue(reduced ? pct : 0);
  const flash = useSharedValue(0);
  const last = useRef<number | null>(null);

  useEffect(() => {
    if (reduced) {
      fill.value = pct;
    } else {
      fill.value = withTiming(pct, { duration: 900, easing: Easing.out(Easing.cubic) });
      if (last.current !== null && pct > last.current) {
        flash.value = withSequence(withTiming(1, { duration: 180 }), withTiming(0, { duration: 700 }));
      }
    }
    last.current = pct;
  }, [pct, reduced, fill, flash]);

  const fillStyle = useAnimatedStyle(() => ({ width: `${fill.value}%` }));
  const flashStyle = useAnimatedStyle(() => ({ opacity: flash.value }));

  return (
    <View style={[styles.track, { height, borderRadius: height / 2 }]}>
      <Animated.View style={[styles.fill, { borderRadius: height / 2 }, fillStyle]}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.flash, flashStyle]} />
      </Animated.View>
    </View>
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
        <Text style={styles.label}>Soul</Text>
        <View style={{ width: compact ? 32 : 48 }}>
          <Bar pct={soul.pct} height={6} />
        </View>
        <Text style={styles.pct}>{soul.pct}%</Text>
      </Pressable>
      <Dialog visible={open} title={`Soul ${soul.pct}%`} onClose={() => setOpen(false)}>
        <Bar pct={soul.pct} height={12} />
        <View style={styles.rows}>
          <Row label="Paragraphs you wrote" value={soul.written} />
          <Row label="AI paragraphs you edited" value={soul.edited} />
          <Row label="AI paragraphs kept as they were" value={soul.kept} />
          <Row label={`Your bible cards (counts up to ${CARD_GOAL})`} value={soul.own} />
        </View>
        <Text style={styles.note}>70% is your hand in the prose. 30% is your angle in the bible.</Text>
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
  track: { width: '100%', backgroundColor: colors.sunk, overflow: 'hidden' },
  fill: { height: '100%', backgroundColor: colors.accent, overflow: 'hidden' },
  flash: { backgroundColor: colors.glowRing },
  rows: { marginTop: space.lg, gap: space.sm },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: space.md },
  rowLabel: { fontFamily: fonts.sans, fontSize: 15, color: colors.ink2, flex: 1 },
  rowValue: { fontFamily: fonts.sansBold, fontSize: 15, color: colors.ink },
  note: { marginTop: space.lg, fontFamily: fonts.sans, fontSize: 13, color: colors.muted },
});
