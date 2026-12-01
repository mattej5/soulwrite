import { diffWords } from 'diff';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/ui';
import { colors, fonts, radius, space } from '@/lib/theme';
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

  return (
    <View style={styles.card} accessibilityLabel={`Proposal for ${label}`}>
      <View style={styles.chips}>
        {r.intent ? (
          <Text style={styles.intent} numberOfLines={2}>
            {r.intent}
          </Text>
        ) : null}
        {r.bible_check ? (
          r.bible_check.passed ? (
            <Text style={[styles.check, styles.passed]}>Bible check passed</Text>
          ) : (
            <Pressable accessibilityRole="button" accessibilityState={{ expanded: showNotes }} onPress={() => setShowNotes((v) => !v)}>
              <Text style={[styles.check, styles.flagged]}>
                {notes.length === 1 ? '1 note' : `${notes.length} notes`} {showNotes ? '▴' : '▾'}
              </Text>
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

      {stale ? <Text style={styles.stale}>The text changed. Redo this proposal?</Text> : null}

      <View style={{ gap: space.md, opacity: stale ? 0.55 : 1 }}>
        {Array.from({ length: rows }, (_, i) => {
          const o = r.original[i];
          const p = r.proposed[i];
          if (o && p) return <Changed key={i} before={o.body} after={p.body} />;
          if (p) return <Added key={i} body={p.body} />;
          return <Removed key={i} body={o.body} />;
        })}
      </View>

      {r.continuity_note ? (
        <Text style={styles.continuity}>
          <Text style={styles.continuityLabel}>Continuity: </Text>
          {r.continuity_note}
        </Text>
      ) : null}

      <View style={styles.buttons}>
        <Button label="Toss" onPress={onToss} disabled={busy} style={{ flex: 1 }} />
        {stale ? (
          <Button label="Redo" kind="primary" onPress={onRedo} disabled={busy} style={{ flex: 1 }} />
        ) : (
          <Button label="Keep" kind="primary" onPress={onKeep} disabled={busy} style={{ flex: 1 }} />
        )}
      </View>
    </View>
  );
}

function Changed({ before, after }: { before: string; after: string }) {
  if (before === after) {
    return (
      <Text style={[styles.prose, styles.dim]}>
        {after} <Text style={styles.unchanged}>(unchanged)</Text>
      </Text>
    );
  }
  const parts = diffWords(before, after);
  return (
    <Text style={styles.prose}>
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

function Added({ body }: { body: string }) {
  return (
    <View style={styles.added} accessibilityLabel="New paragraph">
      <Text style={styles.plus}>+</Text>
      <Text style={[styles.prose, { flex: 1 }]}>{body}</Text>
    </View>
  );
}

function Removed({ body }: { body: string }) {
  const [open, setOpen] = useState(false);
  return (
    <View accessibilityLabel="Removed paragraph">
      <Text style={[styles.prose, styles.del]} numberOfLines={open ? undefined : 2}>
        {body}
      </Text>
      <Pressable accessibilityRole="button" onPress={() => setOpen((v) => !v)} style={styles.show}>
        <Text style={styles.showText}>{open ? 'hide' : 'show'}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginLeft: 48,
    marginVertical: space.md,
    padding: space.lg,
    gap: space.md,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.glowRing,
    backgroundColor: colors.surface,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm },
  intent: {
    maxWidth: '100%',
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
    borderRadius: radius.chip,
    overflow: 'hidden',
    backgroundColor: colors.ink,
    color: colors.paper,
    fontFamily: fonts.sansMedium,
    fontSize: 13,
  },
  check: {
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
    borderRadius: radius.chip,
    overflow: 'hidden',
    fontFamily: fonts.sansMedium,
    fontSize: 13,
  },
  passed: { backgroundColor: colors.insertBg, color: colors.insertFg },
  flagged: { backgroundColor: colors.glowBg, color: colors.accentDeep },
  where: { fontFamily: fonts.sans, fontSize: 13, color: colors.muted },
  notes: { gap: space.xs, padding: space.md, borderRadius: radius.control, backgroundColor: colors.glowBg },
  note: { fontFamily: fonts.sans, fontSize: 14, lineHeight: 20, color: colors.ink2 },
  stale: { fontFamily: fonts.sansMedium, fontSize: 14, color: colors.deleteFg },
  prose: { fontFamily: fonts.serif, fontSize: 18, lineHeight: 30, color: colors.ink },
  dim: { color: colors.muted },
  unchanged: { fontFamily: fonts.sans, fontSize: 13, color: colors.muted },
  ins: { backgroundColor: colors.insertBg, color: colors.insertFg },
  del: { backgroundColor: colors.deleteBg, color: colors.deleteFg, textDecorationLine: 'line-through' },
  added: { flexDirection: 'row', gap: space.sm, padding: space.sm, borderRadius: radius.control, backgroundColor: colors.insertBg },
  plus: { width: 16, fontFamily: fonts.sansBold, fontSize: 16, lineHeight: 30, color: colors.insertFg },
  show: { alignSelf: 'flex-start', minHeight: 32, justifyContent: 'center' },
  showText: { fontFamily: fonts.sansMedium, fontSize: 13, color: colors.accent },
  continuity: { fontFamily: fonts.sans, fontSize: 14, lineHeight: 20, color: colors.ink2 },
  continuityLabel: { fontFamily: fonts.sansBold },
  buttons: { flexDirection: 'row', gap: space.sm },
});
