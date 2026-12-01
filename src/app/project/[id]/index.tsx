import { router } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BiblePanel } from '@/components/bible';
import { ChatPanel } from '@/components/chat';
import { Manuscript } from '@/components/manuscript';
import { propose } from '@/lib/ai';
import { Button, Chip, Dialog, ErrorBanner, Field, Toast } from '@/components/ui';
import { templates } from '@/lib/templates';
import { breakpoints, colors, fonts, radius, space } from '@/lib/theme';
import type { Revision, Section } from '@/lib/types';
import { useWorkspace } from '@/lib/workspace';

export default function Workspace() {
  const ws = useWorkspace();
  const { project, sections, loading, error, clearError } = ws;
  const { width } = useWindowDimensions();
  const regular = width >= breakpoints.regular;
  const wide = width >= breakpoints.wide;

  const [sectionId, setSectionId] = useState<string | null>(null);
  const [panel, setPanel] = useState<'chat' | 'bible'>('chat');
  const [picker, setPicker] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [toast, setToast] = useState<{ text: string; action?: string; onAction?: () => void } | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [focusRev, setFocusRev] = useState<string | null>(null);
  const [writing, setWriting] = useState(false);

  const clearToast = useCallback(() => setToast(null), []);
  const current =
    sections.find((s) => s.id === sectionId) ?? sections.find((s) => s.is_default_variant) ?? sections[0] ?? null;

  // A selection is the span from the first to the last picked paragraph, prose only.
  const span = useMemo(() => {
    const list = current ? (ws.bySection.get(current.id) ?? []) : [];
    const idx = list.map((p, i) => (selected.includes(p.id) ? i : -1)).filter((i) => i >= 0);
    return idx.length ? list.slice(Math.min(...idx), Math.max(...idx) + 1) : [];
  }, [current, ws.bySection, selected]);
  const spanHasNonProse = span.some((p) => p.kind !== 'prose');

  const toggle = useCallback((id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id])), []);

  const arrived = useCallback(
    (r: Revision) => {
      ws.addRevision(r);
      setSelected([]);
      setChatOpen(false);
      setFocusRev(r.id);
    },
    [ws],
  );

  async function rewrite(rangeIds: string[], insertAfter: string | null, intent: string, replaces?: Revision) {
    if (!project || !current || writing) return;
    setWriting(true);
    try {
      const r = await propose({ project_id: project.id, section_id: current.id, range_ids: rangeIds, insert_after: insertAfter, intent });
      if (replaces) await ws.tossRevision(replaces.id);
      arrived(r);
    } catch (e) {
      setToast({ text: e instanceof Error ? e.message : 'Could not write the proposal.' });
    } finally {
      setWriting(false);
    }
  }
  const t = project ? templates[project.type] : null;
  const openThreads = ws.cards.filter((c) => c.kind === 'thread' && c.status === 'active' && c.thread_state === 'open').length;
  const pendingCards = ws.cards.filter((c) => c.status === 'pending').length;

  if (loading || !project || !t) return <Skeleton />;

  const manuscript = current ? (
    <Manuscript
      key={current.id}
      sectionId={current.id}
      clickToEdit={regular}
      onDeleted={(p) => setToast({ text: 'Paragraph deleted.', action: 'Undo', onAction: () => ws.restoreParagraph(p) })}
      selected={selected}
      onToggle={toggle}
      focusRevisionId={focusRev}
      onDecided={(r, action) =>
        setToast({
          text: action === 'keep' ? 'Proposal kept.' : 'Proposal tossed.',
          action: 'Undo',
          onAction: () => ws.undoRevision(r.id),
        })
      }
      onRedo={(r) => {
        const ids = r.range_ids.filter((id) => ws.bySection.get(r.section_id)?.some((p) => p.id === id));
        rewrite(ids, ids.length ? null : r.insert_after, r.intent ?? 'Rewrite this.', r);
      }}
    />
  ) : null;

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      {error ? <ErrorBanner text={error} onClose={clearError} /> : null}
      <View style={styles.bar}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back to projects" onPress={() => router.navigate('/')} style={styles.icon}>
          <Text style={styles.iconText}>‹</Text>
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={styles.title} numberOfLines={1} accessibilityRole="header">
            {project.title}
          </Text>
          {!t.singleSection && current && !wide ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Choose section" onPress={() => setPicker(true)} style={styles.picker}>
              <Text style={styles.pickerText} numberOfLines={1}>
                {current.label} ▾
              </Text>
            </Pressable>
          ) : null}
        </View>
        {!regular ? (
          <Pressable accessibilityRole="button" onPress={() => router.push(`/project/${project.id}/bible`)} style={styles.bibleButton}>
            <Text style={styles.bibleText}>Bible</Text>
            {pendingCards || (t.threads && openThreads) ? (
              <Text style={styles.badge}>{pendingCards || openThreads}</Text>
            ) : null}
          </Pressable>
        ) : null}
      </View>

      <KeyboardAvoidingView style={styles.body} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {wide && !t.singleSection ? (
          <SectionList sections={sections} currentId={current?.id ?? null} onPick={setSectionId} onManage={() => setPicker(true)} />
        ) : null}
        <View style={styles.page}>
          {manuscript}
          {selected.length ? (
            <IntentBar
              count={span.length}
              blocked={spanHasNonProse}
              busy={writing}
              onClear={() => setSelected([])}
              onRewrite={(intent) => rewrite(span.map((p) => p.id), null, intent)}
            />
          ) : null}
        </View>
        {regular ? (
          <View style={styles.panel}>
            <View style={styles.panelTabs}>
              <Chip label="Chat" selected={panel === 'chat'} onPress={() => setPanel('chat')} />
              <Chip label={pendingCards ? `Bible (${pendingCards})` : 'Bible'} selected={panel === 'bible'} onPress={() => setPanel('bible')} />
            </View>
            {panel === 'bible' ? (
              <BiblePanel />
            ) : current ? (
              <ChatPanel projectId={project.id} sectionId={current.id} selectedIds={span.map((p) => p.id)} onRevision={arrived} />
            ) : null}
          </View>
        ) : null}
      </KeyboardAvoidingView>

      {!regular && current && !selected.length ? (
        <Pressable accessibilityRole="button" onPress={() => setChatOpen(true)} style={styles.talkBar}>
          <Text style={styles.talkText}>Talk it out…</Text>
        </Pressable>
      ) : null}

      <Modal visible={chatOpen} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setChatOpen(false)}>
        <SafeAreaView style={styles.safe}>
          <View style={styles.sheetBar}>
            <Text style={styles.title}>Talk it out</Text>
            <Button label="Done" kind="plain" onPress={() => setChatOpen(false)} />
          </View>
          <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            {current ? (
              <ChatPanel projectId={project.id} sectionId={current.id} autoFocus selectedIds={span.map((p) => p.id)} onRevision={arrived} />
            ) : null}
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>

      {toast ? (
        <Toast
          key={toast.text + String(toast.onAction)}
          text={toast.text}
          action={toast.action}
          onAction={
            toast.onAction
              ? () => {
                  toast.onAction?.();
                  setToast(null);
                }
              : undefined
          }
          onDone={clearToast}
        />
      ) : null}

      <SectionDialog
        visible={picker}
        onClose={() => setPicker(false)}
        sections={sections}
        current={current}
        unit={t.sectionLabel}
        onPick={(id) => {
          setSectionId(id);
          setSelected([]);
          setPicker(false);
        }}
      />
    </SafeAreaView>
  );
}

type IntentBarProps = { count: number; blocked: boolean; busy: boolean; onClear: () => void; onRewrite: (intent: string) => void };

function IntentBar({ count, blocked, busy, onClear, onRewrite }: IntentBarProps) {
  const [intent, setIntent] = useState('');
  const ready = intent.trim().length > 0 && !blocked && !busy;
  return (
    <View style={styles.intentBar}>
      {blocked ? <Text style={styles.warn}>Only prose can be rewritten. Leave scene breaks and notes out of the selection.</Text> : null}
      <TextInput
        aria-label="What should change"
        value={intent}
        onChangeText={setIntent}
        placeholder="What should change?"
        placeholderTextColor={colors.muted}
        style={styles.intentInput}
        onSubmitEditing={() => ready && onRewrite(intent.trim())}
      />
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <Button label="Clear" onPress={onClear} disabled={busy} />
        <Button
          label={busy ? 'Writing…' : count === 1 ? 'Rewrite 1 paragraph' : `Rewrite ${count} paragraphs`}
          kind="primary"
          disabled={!ready}
          onPress={() => onRewrite(intent.trim())}
          style={{ flex: 1 }}
        />
      </View>
    </View>
  );
}

function SectionList({ sections, currentId, onPick, onManage }: { sections: Section[]; currentId: string | null; onPick: (id: string) => void; onManage: () => void }) {
  return (
    <ScrollView style={styles.chapters} contentContainerStyle={{ padding: space.md, gap: space.xs }}>
      {sections.map((s) => (
        <Pressable
          key={s.id}
          accessibilityRole="button"
          accessibilityState={{ selected: s.id === currentId }}
          onPress={() => onPick(s.id)}
          style={[styles.chapter, s.id === currentId && styles.chapterOn]}>
          <Text style={[styles.chapterText, s.id === currentId && styles.chapterTextOn]} numberOfLines={2}>
            {s.label}
          </Text>
        </Pressable>
      ))}
      <Button label="Manage" kind="plain" onPress={onManage} />
    </ScrollView>
  );
}

type SectionDialogProps = {
  visible: boolean;
  onClose: () => void;
  sections: Section[];
  current: Section | null;
  unit: string;
  onPick: (id: string) => void;
};

function SectionDialog({ visible, onClose, sections, current, unit, onPick }: SectionDialogProps) {
  const { addSection, renameSection, deleteSection } = useWorkspace();
  const [mode, setMode] = useState<'list' | 'add' | 'rename' | 'delete'>('list');
  const [label, setLabel] = useState('');
  const close = () => {
    setMode('list');
    onClose();
  };

  return (
    <Dialog
      visible={visible}
      title={mode === 'add' ? `New ${unit.toLowerCase()}` : mode === 'rename' ? `Rename ${unit.toLowerCase()}` : mode === 'delete' ? `Delete "${current?.label}"?` : `${unit}s`}
      onClose={close}>
      {mode === 'list' ? (
        <>
          <ScrollView style={{ maxHeight: 360 }} contentContainerStyle={{ gap: space.xs }}>
            {sections.map((s) => (
              <Pressable key={s.id} accessibilityRole="button" onPress={() => onPick(s.id)} style={[styles.chapter, s.id === current?.id && styles.chapterOn]}>
                <Text style={[styles.chapterText, s.id === current?.id && styles.chapterTextOn]}>{s.label}</Text>
              </Pressable>
            ))}
          </ScrollView>
          <Button
            label={`Add ${unit.toLowerCase()}`}
            onPress={() => {
              setLabel(`${unit} ${sections.length + 1}`);
              setMode('add');
            }}
          />
          {current ? (
            <View style={{ flexDirection: 'row', gap: space.sm }}>
              <Button
                label="Rename"
                style={{ flex: 1 }}
                onPress={() => {
                  setLabel(current.label);
                  setMode('rename');
                }}
              />
              <Button label="Delete" style={{ flex: 1 }} disabled={sections.length < 2} onPress={() => setMode('delete')} />
            </View>
          ) : null}
        </>
      ) : mode === 'delete' ? (
        <>
          <Text style={styles.warn}>Its paragraphs are deleted with it. This can’t be undone.</Text>
          <Button
            label={`Delete ${unit.toLowerCase()}`}
            kind="danger"
            onPress={() => {
              if (current) deleteSection(current.id);
              close();
            }}
          />
          <Button label="Cancel" onPress={() => setMode('list')} />
        </>
      ) : (
        <>
          <Field label="Label" value={label} onChangeText={setLabel} autoFocus maxLength={200} />
          <Button
            label="Save"
            kind="primary"
            disabled={!label.trim()}
            onPress={async () => {
              if (mode === 'add') {
                const s = await addSection(label);
                if (s) onPick(s.id);
              } else if (current) {
                await renameSection(current.id, label);
              }
              close();
            }}
          />
        </>
      )}
    </Dialog>
  );
}

function Skeleton() {
  return (
    <SafeAreaView style={[styles.safe, { padding: space.xl, gap: space.md }]} accessibilityLabel="Loading">
      {[0.5, 1, 0.92, 0.97, 0.6, 1, 0.88].map((w, i) => (
        <View key={i} style={[styles.skeleton, { width: `${w * 100}%`, maxWidth: 680 }, i === 0 && { height: 28, marginBottom: space.lg }]} />
      ))}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.paper },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.sm,
    paddingVertical: space.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  icon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  iconText: { fontSize: 30, color: colors.ink, marginTop: -4 },
  title: { fontFamily: fonts.serifBold, fontSize: 18, color: colors.ink },
  picker: { minHeight: 28, justifyContent: 'center', alignSelf: 'flex-start' },
  pickerText: { fontFamily: fonts.sansMedium, fontSize: 14, color: colors.accent },
  bibleButton: {
    minHeight: 44,
    paddingHorizontal: space.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: colors.lineStrong,
  },
  bibleText: { fontFamily: fonts.sansMedium, fontSize: 15, color: colors.ink },
  badge: {
    minWidth: 20,
    paddingHorizontal: 6,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: colors.accent,
    color: colors.surface,
    fontFamily: fonts.sansBold,
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 20,
  },
  body: { flex: 1, flexDirection: 'row' },
  page: { flex: 1, maxWidth: 760, width: '100%', alignSelf: 'stretch', marginHorizontal: 'auto' },
  panel: { width: 380, borderLeftWidth: 1, borderLeftColor: colors.line, backgroundColor: colors.paper },
  panelTabs: { flexDirection: 'row', gap: space.sm, padding: space.lg, paddingBottom: 0 },
  talkBar: {
    margin: space.md,
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: space.lg,
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    backgroundColor: colors.surface,
  },
  talkText: { fontFamily: fonts.sans, fontSize: 16, color: colors.muted },
  sheetBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.lg, paddingVertical: space.sm },
  chapters: { width: 220, flexGrow: 0, borderRightWidth: 1, borderRightColor: colors.line },
  chapter: { minHeight: 40, justifyContent: 'center', paddingHorizontal: space.md, borderRadius: radius.control },
  chapterOn: { backgroundColor: colors.sunk },
  chapterText: { fontFamily: fonts.sans, fontSize: 14, color: colors.ink2 },
  chapterTextOn: { fontFamily: fonts.sansBold, color: colors.ink },
  intentBar: {
    gap: space.sm,
    padding: space.md,
    borderTopWidth: 1,
    borderTopColor: colors.line,
    backgroundColor: colors.surface,
  },
  intentInput: {
    minHeight: 44,
    paddingHorizontal: space.md,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    borderRadius: radius.control,
    fontFamily: fonts.sans,
    fontSize: 16,
    color: colors.ink,
    backgroundColor: colors.paper,
  },
  warn: { fontFamily: fonts.sans, fontSize: 15, lineHeight: 21, color: colors.ink2 },
  skeleton: { height: 16, borderRadius: 8, backgroundColor: colors.sunk },
});
