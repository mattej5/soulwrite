import { useRef, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Button } from '@/components/ui';
import { colors, fonts, radius, space } from '@/lib/theme';
import type { Paragraph } from '@/lib/types';
import { useWorkspace } from '@/lib/workspace';

type Props = {
  sectionId: string;
  // Regular layouts edit on a single click; compact uses double-tap, since a single tap will select for the AI.
  clickToEdit: boolean;
  onDeleted: (p: Paragraph) => void;
};

const DOUBLE_TAP_MS = 300;

export function Manuscript({ sectionId, clickToEdit, onDeleted }: Props) {
  const { bySection, numbers, saveParagraph, insertParagraphs, deleteParagraph } = useWorkspace();
  const paragraphs = bySection.get(sectionId) ?? [];
  const [editing, setEditing] = useState<string | null>(null);
  const lastTap = useRef<{ id: string; at: number } | null>(null);

  function tap(p: Paragraph, now: number) {
    if (p.kind === 'image') return;
    if (clickToEdit) return setEditing(p.id);
    if (lastTap.current?.id === p.id && now - lastTap.current.at < DOUBLE_TAP_MS) setEditing(p.id);
    lastTap.current = { id: p.id, at: now };
  }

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
      data={paragraphs}
      keyExtractor={(p) => p.id}
      contentContainerStyle={styles.list}
      keyboardShouldPersistTaps="handled"
      initialNumToRender={30}
      ListFooterComponent={<Button label="+ Paragraph" kind="plain" onPress={startTyping} style={styles.add} />}
      renderItem={({ item }) => (
        <View style={styles.row}>
          <Text style={styles.number} accessibilityLabel={numbers.has(item.id) ? `Paragraph ${numbers.get(item.id)}` : undefined}>
            {numbers.get(item.id) ?? ''}
          </Text>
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
      )}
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
  number: {
    width: 48,
    paddingTop: 6,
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
