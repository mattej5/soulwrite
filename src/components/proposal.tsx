import { diffWords } from 'diff';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View, type StyleProp, type TextStyle } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { interpolate, useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { Icon, icons } from '@/components/ui';
import { Inline, useProseStyle } from '@/lib/reading';
import { breakpoints, colors, fonts, minTouch, radius, space } from '@/lib/theme';
import type { Revision } from '@/lib/types';

type Props = {
  revision: Revision;
  stale: boolean;
  label: string;
  busy: boolean;
  onKeep: () => void;
  onToss: () => void;
  onRedo: () => void;
};

export function ProposalCard({ revision: r, stale, label, busy, onKeep, onToss, onRedo }: Props) {
  const [showNotes, setShowNotes] = useState(false);
  const notes = r.bible_check?.notes ?? [];
  const rows = Math.max(r.original.length, r.proposed.length);
  const compact = useWindowDimensions().width < breakpoints.regular;
  const prose = [styles.prose, useProseStyle(compact)];

  return (
    <Swipe enabled={compact && !stale && !busy} onKeep={onKeep} onToss={onToss}>
    <View style={styles.card} accessibilityLabel={`Proposal for ${label}`}>
      <View style={styles.chips}>
        {r.intent ? (
          <Text style={styles.intent} numberOfLines={2}>
            Intent: {r.intent}
          </Text>
        ) : null}
        {r.bible_check ? (
          r.bible_check.passed ? (
            <View style={[styles.check, styles.passed]}>
              <Icon name={icons.check} size={14} color={colors.insertFg} />
              <Text style={[styles.checkText, { color: colors.insertFg }]}>Bible check passed</Text>
            </View>
          ) : (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: showNotes }}
              onPress={() => setShowNotes((v) => !v)}
              hitSlop={8}
              style={[styles.check, styles.flagged]}>
              <Text style={[styles.checkText, { color: colors.accentDeep }]}>{notes.length === 1 ? '1 note' : `${notes.length} notes`}</Text>
              <View style={showNotes ? { transform: [{ rotate: '180deg' }] } : undefined}>
                <Icon name={icons.down} size={16} color={colors.accentDeep} />
              </View>
            </Pressable>
          )
        ) : null}
        <Text style={styles.where}>{label}</Text>
      </View>

      {showNotes ? (
        <View style={styles.notes}>
          {notes.map((n, i) => (
            <Text key={i} style={styles.note}>
              • {n}
            </Text>
          ))}
        </View>
      ) : null}

      {stale ? (
        <Text style={styles.stale} accessibilityRole="alert">
          The text changed. Redo this proposal?
        </Text>
      ) : null}

      <View style={{ gap: space.md, opacity: stale ? 0.55 : 1 }}>
        {Array.from({ length: rows }, (_, i) => {
          const o = r.original[i];
          const p = r.proposed[i];
          if (o && p) return <Changed key={i} before={o.body} after={p.body} prose={prose} />;
          if (p) return <Added key={i} body={p.body} prose={prose} />;
          return <Removed key={i} body={o.body} prose={prose} />;
        })}
      </View>

      {r.continuity_note ? (
        <Text style={styles.continuity}>
          <Text style={styles.continuityLabel}>Continuity: </Text>
          {r.continuity_note}
        </Text>
      ) : null}

      <View style={styles.buttons}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: busy }}
          disabled={busy}
          onPress={onToss}
          style={({ pressed }) => [styles.action, styles.toss, busy && styles.off, pressed && { backgroundColor: colors.deleteBg }]}>
          <Text style={[styles.actionText, { color: colors.deleteFg }]}>Toss</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: busy }}
          disabled={busy}
          onPress={stale ? onRedo : onKeep}
          style={({ pressed }) => [styles.action, styles.keep, busy && styles.off, pressed && { opacity: 0.8 }]}>
          <Text style={[styles.actionText, { color: colors.paper }]}>{stale ? 'Redo' : 'Keep'}</Text>
        </Pressable>
      </View>
    </View>
    </Swipe>
  );
}

const COMMIT = 0.35;

// Compact only: drag right to keep, left to toss. Short of 35% of the width it springs back.
function Swipe({ enabled, onKeep, onToss, children }: { enabled: boolean; onKeep: () => void; onToss: () => void; children: ReactNode }) {
  const x = useSharedValue(0);
  const width = useSharedValue(1);
  const reduced = useReducedMotion();
  const reset = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (reset.current) clearTimeout(reset.current);
  }, []);

  const commit = (dir: number) => {
    if (dir > 0) onKeep();
    else onToss();
    // If the decision is refused (stale text), the card is still here: bring it back.
    reset.current = setTimeout(() => {
      x.set(withSpring(0));
    }, 1500);
  };

  const pan = usePanGesture({
    enabled,
    activeOffsetX: [-12, 12],
    failOffsetY: [-14, 14],
    onUpdate: (e) => {
      'worklet';
      x.value = e.translationX;
    },
    onDeactivate: (e) => {
      'worklet';
      const past = Math.abs(e.translationX) > width.value * COMMIT;
      if (!past) {
        x.value = withSpring(0, { damping: 14 });
        return;
      }
      const dir = e.translationX > 0 ? 1 : -1;
      x.value = withTiming(dir * width.value * 1.1, { duration: 180 }, () => {
        scheduleOnRN(commit, dir);
      });
    },
  });

  const card = useAnimatedStyle(() => ({
    transform: [
      { translateX: x.value },
      { rotate: reduced ? '0deg' : `${interpolate(x.value, [-width.value, width.value], [-4, 4], 'clamp')}deg` },
    ],
  }));
  const keepTint = useAnimatedStyle(() => ({ opacity: interpolate(x.value, [0, width.value * COMMIT], [0, 1], 'clamp') }));
  const tossTint = useAnimatedStyle(() => ({ opacity: interpolate(x.value, [-width.value * COMMIT, 0], [1, 0], 'clamp') }));

  return (
    <View onLayout={(e) => width.set(e.nativeEvent.layout.width)}>
      <Animated.View pointerEvents="none" style={[styles.tint, { backgroundColor: colors.insertBg, alignItems: 'flex-start' }, keepTint]}>
        <Text style={[styles.tintText, { color: colors.insertFg }]}>Keep</Text>
      </Animated.View>
      <Animated.View pointerEvents="none" style={[styles.tint, { backgroundColor: colors.deleteBg, alignItems: 'flex-end' }, tossTint]}>
        <Text style={[styles.tintText, { color: colors.deleteFg }]}>Toss</Text>
      </Animated.View>
      <GestureDetector gesture={pan}>
        <Animated.View style={card}>{children}</Animated.View>
      </GestureDetector>
    </View>
  );
}

type ProseStyle = StyleProp<TextStyle>;

function Changed({ before, after, prose }: { before: string; after: string; prose: ProseStyle }) {
  if (before === after) {
    return (
      <Text style={[prose, styles.dim]}>
        {after} <Text style={styles.unchanged}>(unchanged)</Text>
      </Text>
    );
  }
  const parts = diffWords(before, after);
  return (
    <Text style={prose}>
      {parts.map((part, i) =>
        part.removed && parts[i + 1]?.added && !/\s$/.test(part.value) ? (
          <Text key={i}>
            <Text style={styles.del} accessibilityLabel={`removed: ${part.value}`}>
              {part.value}
            </Text>{' '}
          </Text>
        ) : part.added ? (
          <Text key={i} style={styles.ins}>
            {part.value}
          </Text>
        ) : part.removed ? (
          <Text key={i} style={styles.del} accessibilityLabel={`removed: ${part.value}`}>
            {part.value}
          </Text>
        ) : (
          <Text key={i}>{part.value}</Text>
        ),
      )}
    </Text>
  );
}

function Added({ body, prose }: { body: string; prose: ProseStyle }) {
  const family = useProseStyle().fontFamily;
  return (
    <View style={styles.added} accessibilityLabel="New paragraph">
      <Text style={styles.plus}>+</Text>
      <Text style={[prose, styles.addedText]}>
        <Inline body={body} family={family} />
      </Text>
    </View>
  );
}

function Removed({ body, prose }: { body: string; prose: ProseStyle }) {
  const [open, setOpen] = useState(false);
  return (
    <View accessibilityLabel="Removed paragraph">
      <Text style={[prose, styles.del]} numberOfLines={open ? undefined : 2}>
        {body}
      </Text>
      <Pressable accessibilityRole="button" onPress={() => setOpen((v) => !v)} style={styles.show}>
        <Text style={styles.showText}>{open ? 'hide' : 'show'}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  tint: {
    position: 'absolute',
    top: space.md,
    bottom: space.md,
    left: 40,
    right: 0,
    justifyContent: 'center',
    paddingHorizontal: space.xl,
    borderRadius: 18,
  },
  tintText: { fontFamily: fonts.sansBold, fontSize: 16 },
  card: {
    marginLeft: 40,
    marginVertical: space.md,
    padding: space.lg,
    gap: space.md,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    boxShadow: '0 10px 28px rgba(30,26,21,0.10)',
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  intent: {
    maxWidth: '100%',
    paddingHorizontal: space.md,
    paddingVertical: 5,
    borderRadius: 14,
    overflow: 'hidden',
    backgroundColor: colors.ink,
    color: colors.paper,
    fontFamily: fonts.sansBold,
    fontSize: 12,
    lineHeight: 18,
  },
  check: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 28,
    paddingHorizontal: space.md,
    borderRadius: 14,
  },
  checkText: { fontFamily: fonts.sansBold, fontSize: 12 },
  passed: { backgroundColor: colors.insertBg },
  flagged: { backgroundColor: colors.glowBg },
  where: { fontFamily: fonts.sans, fontSize: 13, color: colors.muted, marginLeft: 'auto' },
  notes: { gap: space.xs, padding: space.md, borderRadius: radius.control, backgroundColor: colors.glowBg },
  note: { fontFamily: fonts.sans, fontSize: 14, lineHeight: 20, color: colors.ink2 },
  stale: {
    fontFamily: fonts.sansMedium,
    fontSize: 14,
    lineHeight: 20,
    color: colors.deleteFg,
    backgroundColor: colors.deleteBg,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderRadius: radius.control,
    overflow: 'hidden',
  },
  prose: { fontFamily: fonts.serif, fontSize: 18, lineHeight: 29, color: colors.ink },
  proseCompact: { fontSize: 16, lineHeight: 26 },
  dim: { color: colors.muted },
  unchanged: { fontFamily: fonts.sans, fontSize: 13, color: colors.muted },
  ins: { backgroundColor: colors.insertBg, color: colors.insertFg },
  del: { backgroundColor: colors.deleteBg, color: colors.deleteFg, textDecorationLine: 'line-through' },
  added: { flexDirection: 'row', gap: space.sm, marginLeft: -space.xs },
  addedText: { flex: 1, backgroundColor: colors.insertBg, color: colors.insertFg, borderRadius: 6, paddingHorizontal: space.xs, overflow: 'hidden' },
  plus: { width: 16, textAlign: 'right', fontFamily: fonts.sansBold, fontSize: 14, lineHeight: 26, color: colors.insertFg },
  show: { alignSelf: 'flex-start', minHeight: 32, justifyContent: 'center' },
  showText: { fontFamily: fonts.sansMedium, fontSize: 13, color: colors.accent },
  continuity: {
    fontFamily: fonts.sans,
    fontSize: 13,
    lineHeight: 19,
    color: colors.ink2,
    borderTopWidth: 1,
    borderTopColor: colors.line,
    paddingTop: space.md,
  },
  continuityLabel: { fontFamily: fonts.sansBold },
  buttons: { flexDirection: 'row', gap: space.sm, borderTopWidth: 1, borderTopColor: colors.line, paddingTop: space.md },
  action: { flex: 1, minHeight: minTouch, borderRadius: radius.control, alignItems: 'center', justifyContent: 'center' },
  toss: { borderWidth: 1.5, borderColor: colors.deleteFg, backgroundColor: colors.surface },
  keep: { backgroundColor: colors.ink },
  off: { opacity: 0.4 },
  actionText: { fontFamily: fonts.sansBold, fontSize: 16 },
});
