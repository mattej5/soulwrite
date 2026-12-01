import { useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { ProposalCard } from '@/components/proposal';
import { Button } from '@/components/ui';
import { colors, fonts, radius, space } from '@/lib/theme';
import type { Paragraph, Revision } from '@/lib/types';
import { useWorkspace } from '@/lib/workspace';

type Props = {
  sectionId: string;
  // Regular layouts edit on a single click; compact uses double-tap, since a single tap selects for the AI.
  clickToEdit: boolean;
  onDeleted: (p: Paragraph) => void;
  selected: string[];
  onToggle: (id: string) => void;
  focusRevisionId: string | null;
  onDecided: (r: Revision, action: 'keep' | 'toss') => void;
  onRedo: (r: Revision) => void;
};

type Item = { type: 'p'; p: Paragraph } | { type: 'rev'; r: Revision };

export function isStale(r: Revision, byId: Map<string, Paragraph>) {
  if (r.status === 'stale') return true;
  if (r.range_ids.some((id) => byId.get(id)?.version !== r.base_versions[id])) return true;
  return !r.range_ids.length && r.insert_after !== null && !byId.has(r.insert_after);
}

// Pending proposals take the place of their range; insert-only proposals follow their anchor.
function layout(paragraphs: Paragraph[], revisions: Revision[]): Item[] {
  const byPara = new Map<string, Revision>();
  const after = new Map<string, Revision[]>();
  for (const r of revisions) {
    for (const id of r.range_ids) if (!byPara.has(id)) byPara.set(id, r);
    if (!r.range_ids.length && r.insert_after) after.set(r.insert_after, [...(after.get(r.insert_after) ?? []), r]);
  }
  const placed = new Set<string>();
  const items: Item[] = [];
  for (const p of paragraphs) {
    const r = byPara.get(p.id);
    if (r) {
      if (!placed.has(r.id)) {
        placed.add(r.id);
        items.push({ type: 'rev', r });
      }
      continue;
    }
    items.push({ type: 'p', p });
    for (const a of after.get(p.id) ?? []) {
      placed.add(a.id);
      items.push({ type: 'rev', r: a });
    }
  }
  return [...revisions.filter((r) => !placed.has(r.id)).map((r): Item => ({ type: 'rev', r })), ...items];
}

const DOUBLE_TAP_MS = 300;

export function Manuscript({ sectionId, clickToEdit, onDeleted, selected, onToggle, focusRevisionId, onDecided, onRedo }: Props) {
  const { bySection, numbers, saveParagraph, insertParagraphs, deleteParagraph, revisions, keepRevision, tossRevision } = useWorkspace();
  const paragraphs = useMemo(() => bySection.get(sectionId) ?? [], [bySection, sectionId]);
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const lastTap = useRef<{ id: string; at: number } | null>(null);
  const list = useRef<FlatList<Item>>(null);

  const open = useMemo(
    () => revisions.filter((r) => r.section_id === sectionId && (r.status === 'pending' || r.status === 'stale')),
    [revisions, sectionId],
  );
  const items = useMemo(() => layout(paragraphs, open), [paragraphs, open]);
  const byId = useMemo(() => new Map(paragraphs.map((p) => [p.id, p])), [paragraphs]);
  const chosen = new Set(selected);

  function tap(p: Paragraph, now: number) {
    if (p.kind === 'image') return;
    if (clickToEdit) return setEditing(p.id);
    if (lastTap.current?.id === p.id && now - lastTap.current.at < DOUBLE_TAP_MS) {
      onToggle(p.id);
      setEditing(p.id);
    } else if (p.kind === 'prose') {
      onToggle(p.id);
    }
    lastTap.current = { id: p.id, at: now };
  }

  async function decide(r: Revision, action: 'keep' | 'toss') {
    if (busy) return;
    setBusy(r.id);
    const ok = await (action === 'keep' ? keepRevision(r.id) : tossRevision(r.id));
    setBusy(null);
    if (ok) onDecided(r, action);
  }

  const label = (r: Revision) => {
    const nums = r.range_ids.map((id) => numbers.get(id)).filter((n): n is number => n !== undefined);
    if (!nums.length) return r.insert_after && numbers.has(r.insert_after) ? `After ¶${numbers.get(r.insert_after)}` : '';
    const lo = Math.min(...nums);
    const hi = Math.max(...nums);
    return lo === hi ? `¶${lo}` : `¶${lo}–${hi}`;
  };

  useEffect(() => {
    if (!focusRevisionId) return;
    const index = items.findIndex((it) => it.type === 'rev' && it.r.id === focusRevisionId);
    if (index >= 0) list.current?.scrollToIndex({ index, viewPosition: 0.2, animated: true });
  }, [focusRevisionId, items]);

  // Web keyboard: with one live proposal on screen, → keeps and ← tosses.
  const live = open.filter((r) => !isStale(r, byId));
  const only = live.length === 1 ? live[0] : null;
  useEffect(() => {
    if (Platform.OS !== 'web' || !only) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t?.closest?.('input, textarea, [contenteditable="true"]')) return;
      if (e.key === 'ArrowRight') decide(only, 'keep');
      else if (e.key === 'ArrowLeft') decide(only, 'toss');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  async function startTyping() {
    const last = paragraphs[paragraphs.length - 1];
    const [p] = await insertParagraphs(sectionId, last?.id ?? null, ['']);
    if (p) setEditing(p.id);
  }

  async function split(p: Paragraph, text: string) {
    const [first, ...rest] = text.split('\n');
    await saveParagraph(p.id, first);
    const created = await insertParagraphs(sectionId, p.id, rest);
    const target = created[created.length - 1];
    if (target) setEditing(target.id);
  }

  async function removeEmpty(p: Paragraph) {
    const idx = paragraphs.findIndex((x) => x.id === p.id);
    setEditing(paragraphs[idx - 1]?.id ?? null);
    const gone = await deleteParagraph(p.id);
    if (gone) onDeleted(gone);
  }

  if (!paragraphs.length) {
    return (
      <View style={styles.empty}>
        <Text style={styles.emptyText}>Nothing here yet. Talk it out, or start typing.</Text>
        <Button label="Start typing" onPress={startTyping} />
      </View>
    );
  }

  return (
    <FlatList
      ref={list}
      data={items}
      keyExtractor={(it) => (it.type === 'p' ? it.p.id : `rev-${it.r.id}`)}
      onScrollToIndexFailed={(info) => {
        list.current?.scrollToOffset({ offset: info.averageItemLength * info.index, animated: false });
        setTimeout(() => list.current?.scrollToIndex({ index: info.index, viewPosition: 0.2 }), 120);
      }}
      contentContainerStyle={styles.list}
      keyboardShouldPersistTaps="handled"
      initialNumToRender={30}
      ListFooterComponent={<Button label="+ Paragraph" kind="plain" onPress={startTyping} style={styles.add} />}
      renderItem={({ item: it }) => {
        if (it.type === 'rev') {
          return (
            <ProposalCard
              revision={it.r}
              stale={isStale(it.r, byId)}
              label={label(it.r)}
              busy={busy === it.r.id}
              onKeep={() => decide(it.r, 'keep')}
              onToss={() => decide(it.r, 'toss')}
              onRedo={() => onRedo(it.r)}
            />
          );
        }
        const item = it.p;
        const n = numbers.get(item.id);
        const on = chosen.has(item.id);
        return (
        <View style={[styles.row, on && styles.selected]}>
          {item.kind === 'prose' ? (
            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              accessibilityLabel={n ? `Select paragraph ${n}` : 'Select paragraph'}
              onPress={() => onToggle(item.id)}
              style={styles.gutter}>
              <Text style={[styles.number, on && styles.numberOn]}>{on ? '✓' : (n ?? '')}</Text>
            </Pressable>
          ) : (
            <View style={styles.gutter} />
          )}
          {editing === item.id ? (
            <Editor
              paragraph={item}
              onSplit={(text) => split(item, text)}
              onEmptyBackspace={() => removeEmpty(item)}
              onDone={(body) => {
                setEditing((cur) => (cur === item.id ? null : cur));
                if (body !== item.body) saveParagraph(item.id, body);
              }}
            />
          ) : (
            <Pressable
              style={styles.body}
              onPress={(e) => tap(item, e.timeStamp)}
              accessibilityHint={clickToEdit ? 'Click to edit' : 'Double-tap to edit'}>
              <ParagraphText p={item} />
            </Pressable>
          )}
        </View>
        );
      }}
    />
  );
}

function ParagraphText({ p }: { p: Paragraph }) {
  if (p.kind === 'break') return <Text style={styles.break}>⁂</Text>;
  if (p.kind === 'note') return <Text style={[styles.prose, styles.note]}>{p.body}</Text>;
  return <Text style={[styles.prose, !p.body && styles.blank]}>{p.body || ' '}</Text>;
}

type EditorProps = {
  paragraph: Paragraph;
  onSplit: (text: string) => void;
  onEmptyBackspace: () => void;
  onDone: (body: string) => void;
};

function Editor({ paragraph, onSplit, onEmptyBackspace, onDone }: EditorProps) {
  const [text, setText] = useState(paragraph.body);
  const handled = useRef(false);

  return (
    <TextInput
      autoFocus
      multiline
      value={text}
      aria-label="Edit paragraph"
      onChangeText={(next) => {
        if (next.includes('\n')) {
          handled.current = true;
          onSplit(next);
        } else {
          setText(next);
        }
      }}
      onKeyPress={(e) => {
        if (e.nativeEvent.key === 'Backspace' && text === '') {
          handled.current = true;
          onEmptyBackspace();
        }
      }}
      onBlur={() => {
        if (!handled.current) onDone(text);
      }}
      style={[styles.prose, styles.editor, paragraph.kind === 'note' && styles.note]}
    />
  );
}

const styles = StyleSheet.create({
  list: { paddingVertical: space.xl, paddingRight: space.xl, paddingBottom: 160 },
  row: { flexDirection: 'row', alignItems: 'flex-start' },
  selected: { backgroundColor: colors.glowBg, borderRadius: radius.control },
  gutter: { width: 48, minHeight: 44 },
  numberOn: { color: colors.accentDeep, fontFamily: fonts.sansBold },
  number: {
    paddingTop: 14,
    paddingRight: space.md,
    textAlign: 'right',
    fontFamily: fonts.sans,
    fontSize: 12,
    color: colors.muted,
    fontVariant: ['tabular-nums'],
  },
  body: { flex: 1, paddingVertical: space.sm, borderRadius: radius.control },
  prose: { fontFamily: fonts.serif, fontSize: 18, lineHeight: 30, color: colors.ink },
  blank: { color: colors.muted },
  note: { fontStyle: 'italic', paddingLeft: space.xl, color: colors.ink2 },
  break: { textAlign: 'center', fontSize: 18, color: colors.muted, paddingVertical: space.sm },
  editor: {
    flex: 1,
    marginVertical: space.xs,
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: colors.glowRing,
    backgroundColor: colors.surface,
    textAlignVertical: 'top',
  },
  empty: { padding: space.xl, gap: space.lg, alignItems: 'flex-start' },
  emptyText: { fontFamily: fonts.serif, fontSize: 18, lineHeight: 28, color: colors.muted },
  add: { alignSelf: 'flex-start', marginLeft: 48 },
});
