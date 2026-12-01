import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Platform, StyleSheet, Text, TextInput, View } from 'react-native';

import { Button } from '@/components/ui';
import { loadChat, sendChat, type ChatMessage } from '@/lib/ai';
import type { Revision } from '@/lib/types';
import { colors, fonts, radius, space } from '@/lib/theme';

type Props = {
  projectId: string;
  sectionId: string;
  autoFocus?: boolean;
  selectedIds: string[];
  onRevision: (r: Revision) => void;
};

export function ChatPanel({ projectId, sectionId, autoFocus, selectedIds, onRevision }: Props) {
  const [messages, setMessages] = useState<ChatMessage[] | null>(null);
  const [draft, setDraft] = useState('');
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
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
    if (!message || pending) return;
    setPending(message);
    setDraft('');
    setError(null);
    try {
      const { messages: added, revision } = await sendChat({
        project_id: projectId,
        section_id: sectionId,
        message,
        selected_ids: selectedIds.length ? selectedIds : undefined,
      });
      setMessages((m) => [...(m ?? []), ...added]);
      if (revision) onRevision(revision);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not send.');
      setDraft(message);
    } finally {
      setPending(null);
    }
  }

  const shown: ChatMessage[] = [
    ...(messages ?? []),
    ...(pending
      ? [{ id: 'pending', project_id: projectId, role: 'user' as const, body: pending, meta: {}, created_at: '' }]
      : []),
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
          ListEmptyComponent={<Text style={styles.empty}>Say what you are working on, or ask about the draft.</Text>}
          ListFooterComponent={pending ? <Text style={styles.thinking}>Thinking…</Text> : undefined}
          renderItem={({ item }) => (
            <View style={[styles.bubble, item.role === 'user' ? styles.user : styles.assistant]}>
              <Text style={[styles.text, item.role === 'user' && styles.userText]} selectable>
                {item.body}
              </Text>
              {item.meta.revision_id ? <Text style={styles.meta}>Proposal in the manuscript</Text> : null}
              {Array.isArray(item.meta.selected_ids) && item.meta.selected_ids.length ? (
                <Text style={[styles.meta, styles.userMeta]}>
                  {item.meta.selected_ids.length === 1 ? 'About 1 selected paragraph' : `About ${item.meta.selected_ids.length} selected paragraphs`}
                </Text>
              ) : null}
            </View>
          )}
        />
      )}
      {error ? (
        <Text style={styles.error} accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
      <View style={styles.inputRow}>
        <TextInput
          aria-label="Message"
          value={draft}
          onChangeText={setDraft}
          placeholder={selectedIds.length ? `Ask about ${selectedIds.length} selected…` : 'Talk it out…'}
          placeholderTextColor={colors.muted}
          multiline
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
        <Button label="Send" kind="primary" disabled={!draft.trim() || Boolean(pending)} onPress={send} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  list: { padding: space.lg, gap: space.md, flexGrow: 1 },
  empty: { fontFamily: fonts.sans, fontSize: 15, color: colors.muted },
  bubble: { maxWidth: '88%', borderRadius: radius.card, paddingHorizontal: space.lg, paddingVertical: space.md },
  user: { alignSelf: 'flex-end', backgroundColor: colors.ink },
  assistant: { alignSelf: 'flex-start', backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line },
  text: { fontFamily: fonts.sans, fontSize: 15, lineHeight: 22, color: colors.ink },
  userText: { color: colors.paper },
  meta: { marginTop: space.xs, fontFamily: fonts.sansMedium, fontSize: 12, color: colors.accent },
  userMeta: { color: colors.glowRing },
  thinking: { fontFamily: fonts.sans, fontSize: 14, color: colors.muted, marginTop: space.sm },
  error: { fontFamily: fonts.sans, fontSize: 14, color: colors.deleteFg, paddingHorizontal: space.lg },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: space.sm,
    padding: space.md,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  input: {
    flex: 1,
    minHeight: 44,
    maxHeight: 140,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    borderRadius: radius.control,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    fontFamily: fonts.sans,
    fontSize: 16,
    color: colors.ink,
    backgroundColor: colors.surface,
  },
});
