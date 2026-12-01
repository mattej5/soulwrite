import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Icon, icons } from '@/components/ui';
import { MicButton } from '@/components/mic';
import { useWorkspace } from '@/lib/workspace';
import { useAiGate } from '@/lib/ai-gate';
import { loadChat, sendChat, type ChatMessage } from '@/lib/ai';
import type { RangeSuggestion, Revision } from '@/lib/types';
import { colors, fonts, minTouch, radius, space } from '@/lib/theme';

type Props = {
  projectId: string;
  sectionId: string;
  autoFocus?: boolean;
  selectedIds: string[];
  onRevision: (r: Revision) => void;
  onRangeSuggestion: (s: RangeSuggestion, message: string) => void;
  onShowRevision: (id: string) => void;
};

export function ChatPanel({ projectId, sectionId, autoFocus, selectedIds, onRevision, onRangeSuggestion, onShowRevision }: Props) {
  const { revisions } = useWorkspace();
  const [messages, setMessages] = useState<ChatMessage[] | null>(null);
  const [draft, setDraft] = useState('');
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const gate = useAiGate();
  const blocked = !gate.ok;
  const list = useRef<FlatList<ChatMessage>>(null);

  useEffect(() => {
    let live = true;
    loadChat(projectId)
      .then((m) => live && setMessages(m))
      .catch((e) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [projectId]);

  async function send() {
    const message = draft.trim();
    if (!message || pending || blocked) return;
    setPending(message);
    setDraft('');
    setError(null);
    try {
      const { messages: added, revision, range_suggestion } = await sendChat({
        project_id: projectId,
        section_id: sectionId,
        message,
        selected_ids: selectedIds.length ? selectedIds : undefined,
      });
      setMessages((m) => [...(m ?? []), ...added]);
      if (revision) onRevision(revision);
      else if (range_suggestion) onRangeSuggestion(range_suggestion, message);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not send.');
      setDraft(message);
    } finally {
      setPending(null);
    }
  }

  const shown: ChatMessage[] = [
    // Interview replies with no follow-up have an empty body; their cards live on the interview screen.
    ...(messages ?? []).filter((m) => m.body.trim()),
    ...(pending ? [{ id: 'pending', project_id: projectId, role: 'user' as const, body: pending, meta: {}, created_at: '' }] : []),
  ];

  return (
    <View style={styles.wrap}>
      {messages === null && !error ? (
        <ActivityIndicator color={colors.ink} style={{ marginTop: space.xl }} />
      ) : (
        <FlatList
          ref={list}
          data={shown}
          keyExtractor={(m) => m.id}
          contentContainerStyle={styles.list}
          onContentSizeChange={() => list.current?.scrollToEnd({ animated: false })}
          ListFooterComponent={
            pending ? (
              <View style={[styles.bubble, styles.assistant, styles.thinkingBubble]} accessibilityLiveRegion="polite">
                <ActivityIndicator size="small" color={colors.muted} />
                <Text style={styles.thinking}>Thinking…</Text>
              </View>
            ) : undefined
          }
          renderItem={({ item, index }) => (
            <View style={[styles.bubble, item.role === 'user' ? styles.user : styles.assistant]}>
              {typeof item.meta.question === 'string' ? <Text style={[styles.meta, styles.userMeta, { marginTop: 0 }]}>{item.meta.question}</Text> : null}
              <Text style={[styles.text, item.role === 'user' && styles.userText]} selectable>
                {item.body}
              </Text>
              {typeof item.meta.revision_id === 'string' ? (
                <RevisionLink status={revisions.find((r) => r.id === item.meta.revision_id)?.status} onShow={() => onShowRevision(item.meta.revision_id as string)} />
              ) : item.meta.range_suggestion ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => onRangeSuggestion(item.meta.range_suggestion as RangeSuggestion, shown[index - 1]?.body ?? '')}
                  style={styles.metaRow}>
                  <View style={styles.metaDot} />
                  <Text style={[styles.meta, styles.link, { marginTop: 0 }]}>Mark these paragraphs</Text>
                </Pressable>
              ) : null}
              {Array.isArray(item.meta.selected_ids) && item.meta.selected_ids.length ? (
                <Text style={[styles.meta, styles.userMeta]}>
                  {item.meta.selected_ids.length === 1 ? 'About 1 selected paragraph' : `About ${item.meta.selected_ids.length} selected paragraphs`}
                </Text>
              ) : null}
            </View>
          )}
        />
      )}
      {error || gate.reason ? (
        <Text style={styles.error} accessibilityRole="alert">
          {gate.reason ?? error}
        </Text>
      ) : null}
      <View style={styles.inputRow}>
        <TextInput
          aria-label="Message"
          value={draft}
          onChangeText={setDraft}
          editable={!blocked}
          placeholder={selectedIds.length ? `Ask about ${selectedIds.length} selected…` : 'Talk it out…'}
          placeholderTextColor={colors.muted}
          multiline
          rows={Platform.OS === 'web' ? 1 : undefined}
          autoFocus={autoFocus}
          style={styles.input}
          onKeyPress={(e) => {
            const ev = e.nativeEvent as { key: string; shiftKey?: boolean };
            if (Platform.OS === 'web' && ev.key === 'Enter' && !ev.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
        />
        <MicButton value={draft} onChange={setDraft} disabled={Boolean(pending) || blocked} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Send"
          accessibilityState={{ disabled: !draft.trim() || Boolean(pending) || blocked }}
          disabled={!draft.trim() || Boolean(pending) || blocked}
          onPress={send}
          style={({ pressed }) => [styles.send, (!draft.trim() || Boolean(pending) || blocked) && styles.sendOff, pressed && { opacity: 0.8 }]}>
          <Icon name={icons.send} size={20} color={colors.paper} />
        </Pressable>
      </View>
    </View>
  );
}

// Open proposals link to their card; decided ones just say what happened.
function RevisionLink({ status, onShow }: { status?: Revision['status']; onShow: () => void }) {
  if (!status) return null;
  if (status === 'pending' || status === 'stale') {
    return (
      <Pressable accessibilityRole="button" onPress={onShow} style={styles.metaRow}>
        <View style={styles.metaDot} />
        <Text style={[styles.meta, styles.link, { marginTop: 0 }]}>Show the proposal</Text>
      </Pressable>
    );
  }
  return <Text style={styles.meta}>{status === 'kept' ? 'Kept' : status === 'tossed' ? 'Tossed' : 'Undone'}</Text>;
}

const styles = StyleSheet.create({
  link: { textDecorationLine: 'underline' },
  wrap: { flex: 1, backgroundColor: colors.surface },
  list: { padding: space.lg, gap: space.md, flexGrow: 1 },
  empty: { fontFamily: fonts.sans, fontSize: 15, lineHeight: 22, color: colors.muted, maxWidth: 300 },
  bubble: { maxWidth: '88%', borderRadius: radius.card, paddingHorizontal: space.lg, paddingVertical: space.md },
  user: { alignSelf: 'flex-end', backgroundColor: colors.ink, borderBottomRightRadius: 4 },
  assistant: { alignSelf: 'flex-start', backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.line, borderBottomLeftRadius: 4 },
  text: { fontFamily: fonts.sans, fontSize: 15, lineHeight: 22, color: colors.ink },
  userText: { color: colors.paper },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: space.sm },
  metaDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.glowRing },
  meta: { marginTop: space.xs, fontFamily: fonts.sansMedium, fontSize: 12, color: colors.accent },
  userMeta: { color: colors.glowRing },
  thinkingBubble: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: space.md },
  thinking: { fontFamily: fonts.sans, fontSize: 14, color: colors.muted },
  error: {
    fontFamily: fonts.sans,
    fontSize: 14,
    lineHeight: 20,
    color: colors.deleteFg,
    backgroundColor: colors.deleteBg,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: space.sm,
    paddingHorizontal: space.lg,
    paddingTop: space.md,
    paddingBottom: space.lg,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  input: {
    flex: 1,
    minHeight: minTouch,
    maxHeight: 140,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    borderRadius: 22,
    paddingHorizontal: space.lg,
    paddingTop: 11,
    paddingBottom: 11,
    fontFamily: fonts.sans,
    fontSize: 16,
    lineHeight: 22,
    color: colors.ink,
    backgroundColor: colors.paper,
  },
  send: { width: minTouch, height: minTouch, borderRadius: 22, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  sendOff: { opacity: 0.35 },
});
