import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, FlatList, Platform, Pressable, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';

import { Chip, Icon, icons } from '@/components/ui';
import { MicButton } from '@/components/mic';
import { Thinking } from '@/components/thinking';
import { deleteIdea } from '@/lib/ideas';
import { supabase } from '@/lib/supabase';
import { useWorkspace } from '@/lib/workspace';
import { useAiGate } from '@/lib/ai-gate';
import { Cancelled, loadChat, NOT_BILLED_NOTE, sendChat, type ChatMessage } from '@/lib/ai';
import type { RangeSuggestion, Revision } from '@/lib/types';
import { colors, fonts, minTouch, radius, space } from '@/lib/theme';

type Props = {
  projectId: string;
  sectionId: string;
  autoFocus?: boolean;
  // Text started in the phone chat bar: prefilled, or sent as soon as the sheet opens.
  initial?: { text: string; send: boolean };
  selectedIds: string[];
  onRevision: (r: Revision) => void;
  onRangeSuggestion: (s: RangeSuggestion, message: string) => void;
  onShowRevision: (id: string) => void;
  onOpenBible: () => void;
  onSectionAdded: (id: string) => void;
  onNotice: (n: { text: string; action?: string; onAction?: () => void }) => void;
  // Short post hook beat: chat works on the hook and offers three options.
  hook?: { id: string | null; platform: string | null; cutoff: number | null; canDraftBody: boolean; onPick: (text: string) => void };
};

// What the request covers, said plainly: the selection, the ¶ the message names, or a search of the story.
function readingLabel(message: string, selectedIds: string[], numbers: Map<string, number>, hook: boolean) {
  if (hook) return 'Working on the hook…';
  const span = (nums: number[]) => {
    const lo = Math.min(...nums);
    const hi = Math.max(...nums);
    return lo === hi ? `¶${lo}` : `¶${lo}–${hi}`;
  };
  const picked = selectedIds.map((id) => numbers.get(id)).filter((x): x is number => x !== undefined);
  if (picked.length) return `Reading ${span(picked)}…`;
  const named = [...message.matchAll(/(?:¶|\bpp?\.|\bparagraphs?\b|\bparas?\b)\s*(\d{1,5})(?:\s*(?:[-–]|to|through|thru)\s*(?:¶|pp?\.)?\s*(\d{1,5}))?/gi)].flatMap((m) =>
    m[2] ? [Number(m[1]), Number(m[2])] : [Number(m[1])],
  );
  if (named.length) return `Reading ${span(named)}…`;
  return 'Reading the story…';
}

// Matches the chat function's limit (supabase/functions/chat/index.ts).
const MAX_MESSAGE = 20000;

export function ChatPanel({ projectId, sectionId, autoFocus, initial, selectedIds, onRevision, onRangeSuggestion, onShowRevision, onOpenBible, onSectionAdded, onNotice, hook }: Props) {
  const { revisions, mergeCards, addSection, numbers } = useWorkspace();
  const [messages, setMessages] = useState<ChatMessage[] | null>(null);
  const [draft, setDraft] = useState(initial && !initial.send ? initial.text : '');
  const sentInitial = useRef(false);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const gate = useAiGate();
  const blocked = !gate.ok;
  const list = useRef<FlatList<ChatMessage>>(null);
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  // The composer grows with the text up to 30% of the window, then scrolls.
  const maxInput = Math.max(minTouch, Math.round(useWindowDimensions().height * 0.3));
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const el = input.current as unknown as HTMLTextAreaElement | null;
    if (!el?.style) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(Math.max(el.scrollHeight + 2, minTouch), maxInput)}px`;
  }, [draft, maxInput]);

  useEffect(() => {
    let live = true;
    loadChat(projectId)
      .then((m) => live && setMessages(m))
      .catch((e) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [projectId]);

  useEffect(() => {
    if (!initial?.send || sentInitial.current || messages === null) return;
    sentInitial.current = true;
    send(initial.text);
  });

  const over = draft.trim().length - MAX_MESSAGE;
  const sendable = Boolean(draft.trim()) && over <= 0;

  // A tapped answer stays in the beat it answers (the hook beat asks for its specific too).
  const abort = useRef<AbortController | null>(null);
  async function send(text?: string, sameBeat = false) {
    const message = (text ?? draft).trim();
    if (!message || message.length > MAX_MESSAGE || pending || blocked) return;
    setPending(message);
    setDraft('');
    setError(null);
    const controller = new AbortController();
    abort.current = controller;
    try {
      const { messages: added, revision, range_suggestion, cards, idea } = await sendChat({
        project_id: projectId,
        section_id: sectionId,
        message,
        selected_ids: selectedIds.length ? selectedIds : undefined,
        ...(hook && (!text || sameBeat) ? { mode: 'hook' as const, hook_id: hook.id, platform: hook.platform, cutoff: hook.cutoff } : {}),
      }, controller.signal);
      setMessages((m) => [...(m ?? []), ...added]);
      if (cards.length) mergeCards(cards);
      if (revision) onRevision(revision);
      else if (range_suggestion) onRangeSuggestion(range_suggestion, message);
      if (idea) {
        onNotice({
          text: 'Saved to Ideas.',
          action: 'Undo',
          onAction: () => {
            deleteIdea(idea.id).catch(() => {});
          },
        });
      }
    } catch (e) {
      setError(e instanceof Cancelled ? NOT_BILLED_NOTE : e instanceof Error ? e.message : 'Could not send.');
      setDraft(message);
    } finally {
      abort.current = null;
      setPending(null);
    }
  }

  function pickHook(m: ChatMessage, i: number) {
    const meta = { ...m.meta, hook_picked: i };
    setMessages((ms) => (ms ?? []).map((x) => (x.id === m.id ? { ...x, meta } : x)));
    supabase?.from('chat_messages').update({ meta }).eq('id', m.id).then(() => {});
  }

  // A new-section offer is answered once; the answer is stored on the message.
  function decide(m: ChatMessage) {
    const meta = { ...m.meta, new_section: { ...(m.meta.new_section as object), decided: true } };
    setMessages((ms) => (ms ?? []).map((x) => (x.id === m.id ? { ...x, meta } : x)));
    supabase?.from('chat_messages').update({ meta }).eq('id', m.id).then(() => {});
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
              <View style={[styles.bubble, styles.assistant, styles.thinkingBubble]}>
                <Thinking label={readingLabel(pending, selectedIds, numbers, Boolean(hook))} />
                <Pressable accessibilityRole="button" onPress={() => abort.current?.abort()} style={{ minHeight: minTouch, justifyContent: 'center' }}>
                  <Text style={[styles.meta, styles.link, { marginTop: 0 }]}>Cancel</Text>
                </Pressable>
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
              {item.meta.brief ? <BriefNote brief={item.meta.brief as Brief} /> : null}
              {Array.isArray(item.meta.card_ids) && item.meta.card_ids.length ? (
                <Pressable accessibilityRole="button" onPress={onOpenBible} style={styles.metaRow}>
                  <View style={styles.metaDot} />
                  <Text style={[styles.meta, styles.link, { marginTop: 0 }]}>
                    {item.meta.card_ids.length === 1 ? '1 card to review in the bible' : `${item.meta.card_ids.length} cards to review in the bible`}
                  </Text>
                </Pressable>
              ) : null}
              {item.meta.new_section && !(item.meta.new_section as { decided?: boolean }).decided ? (
                <View style={styles.offer}>
                  <Text style={styles.offerText}>Add “{(item.meta.new_section as { label: string }).label}”?</Text>
                  <View style={{ flexDirection: 'row', gap: space.sm }}>
                    <Pressable
                      accessibilityRole="button"
                      onPress={async () => {
                        const s = await addSection((item.meta.new_section as { label: string }).label);
                        decide(item);
                        if (s) onSectionAdded(s.id);
                      }}
                      style={[styles.offerButton, styles.offerYes]}>
                      <Text style={[styles.offerButtonText, { color: colors.paper }]}>Add</Text>
                    </Pressable>
                    <Pressable accessibilityRole="button" onPress={() => decide(item)} style={styles.offerButton}>
                      <Text style={styles.offerButtonText}>Not now</Text>
                    </Pressable>
                  </View>
                </View>
              ) : null}
              {item.meta.idea_id ? <Text style={styles.meta}>Saved to Ideas</Text> : null}
              {Array.isArray(item.meta.hook_options) && item.meta.hook_options.length ? (
                <View style={styles.offer}>
                  {(item.meta.hook_options as string[]).map((h, i) =>
                    item.meta.hook_picked === undefined || item.meta.hook_picked === i ? (
                      <View key={i} style={styles.hookOption}>
                        <Text style={styles.hookText}>{h}</Text>
                        {item.meta.hook_picked === undefined && hook ? (
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={`Use hook ${i + 1}`}
                            onPress={() => {
                              hook.onPick(h);
                              pickHook(item, i);
                            }}
                            style={[styles.offerButton, styles.offerYes, { alignSelf: 'flex-start' }]}>
                            <Text style={[styles.offerButtonText, { color: colors.paper }]}>Use this</Text>
                          </Pressable>
                        ) : item.meta.hook_picked === i ? (
                          <Text style={styles.meta}>Used as the hook</Text>
                        ) : null}
                      </View>
                    ) : null,
                  )}
                </View>
              ) : null}
              {Array.isArray(item.meta.answer_options) && item.meta.answer_options.length && index === shown.length - 1 && !pending ? (
                <View style={styles.answers}>
                  {(item.meta.answer_options as string[]).map((a) => (
                    <Chip key={a} label={a} onPress={() => send(a, true)} />
                  ))}
                </View>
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
      {hook?.canDraftBody ? (
        <View style={styles.hookBar}>
          <Pressable
            accessibilityRole="button"
            disabled={Boolean(pending) || blocked}
            onPress={() => send('Draft the body from this hook. Pay it off; do not repeat it.')}
            style={styles.offerButton}>
            <Text style={styles.offerButtonText}>Draft the body from this hook</Text>
          </Pressable>
        </View>
      ) : null}
      {over > 0 ? (
        <Text style={styles.over}>{over.toLocaleString()} characters over the {MAX_MESSAGE.toLocaleString()} limit.</Text>
      ) : null}
      <View style={styles.inputRow}>
        <View style={styles.card}>
        <TextInput
          ref={input}
          aria-label="Message"
          value={draft}
          onChangeText={setDraft}
          editable={!blocked}
          placeholder={hook ? 'What should the hook carry?' : selectedIds.length ? `Ask about ${selectedIds.length} selected…` : 'Talk it out…'}
          placeholderTextColor={colors.muted}
          multiline
          rows={Platform.OS === 'web' ? 1 : undefined}
          autoFocus={autoFocus}
          style={[styles.input, { maxHeight: maxInput }]}
          onKeyPress={(e) => {
            const ev = e.nativeEvent as { key: string; shiftKey?: boolean };
            if (Platform.OS === 'web' && ev.key === 'Enter' && !ev.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
        />
        <View style={styles.cardRow}>
        {selectedIds.length ? <Text style={styles.reading}>{selectedIds.length} selected</Text> : null}
        <View style={{ flex: 1 }} />
        <MicButton value={draft} onChange={setDraft} disabled={Boolean(pending) || blocked} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Send"
          accessibilityState={{ disabled: !sendable || Boolean(pending) || blocked }}
          disabled={!sendable || Boolean(pending) || blocked}
          onPress={() => send()}
          style={({ pressed }) => [styles.send, (!sendable || Boolean(pending) || blocked) && styles.sendOff, pressed && { opacity: 0.8 }]}>
          <Icon name={icons.send} size={20} color={colors.paper} />
        </Pressable>
        </View>
        </View>
      </View>
    </View>
  );
}

type Brief = { who: string; what_changes: string; angle: string; specific: string };

// The brief a from-scratch draft was built from (spec 12), folded by default.
function BriefNote({ brief }: { brief: Brief }) {
  const [open, setOpen] = useState(false);
  const rows: [string, string][] = [
    ['Who', brief.who],
    ['What changes', brief.what_changes],
    ['Angle', brief.angle],
    ['Specific', brief.specific],
  ];
  return (
    <View style={{ marginTop: space.sm }}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen((v) => !v)}>
        <Text style={[styles.meta, styles.link, { marginTop: 0 }]}>{open ? 'Hide the brief' : 'Drafted from this brief'}</Text>
      </Pressable>
      {open
        ? rows.map(([k, v]) => (
            <Text key={k} style={styles.briefRow}>
              <Text style={{ fontFamily: fonts.sansBold }}>{k}: </Text>
              {v.trim() || 'not given'}
            </Text>
          ))
        : null}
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
  hookOption: { gap: space.xs, paddingVertical: space.xs },
  hookText: { fontFamily: fonts.serif, fontSize: 15, lineHeight: 22, color: colors.ink },
  hookBar: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, paddingHorizontal: space.md, paddingTop: space.sm },
  briefRow: { fontFamily: fonts.sans, fontSize: 13, lineHeight: 19, color: colors.ink2, marginTop: 2 },
  offer: { marginTop: space.sm, gap: space.sm, padding: space.sm, borderRadius: radius.control, backgroundColor: colors.glowBg },
  offerText: { fontFamily: fonts.sansMedium, fontSize: 14, color: colors.ink },
  answers: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: space.md },
  offerButton: { minHeight: 36, paddingHorizontal: space.md, justifyContent: 'center', borderRadius: radius.chip, borderWidth: 1, borderColor: colors.lineStrong, backgroundColor: colors.surface },
  offerYes: { backgroundColor: colors.ink, borderColor: colors.ink },
  offerButtonText: { fontFamily: fonts.sansMedium, fontSize: 14, color: colors.ink },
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
  over: { fontFamily: fonts.sans, fontSize: 13, color: colors.deleteFg, paddingHorizontal: space.lg, paddingTop: space.sm },
  inputRow: { paddingHorizontal: space.md, paddingTop: space.sm, paddingBottom: space.md },
  card: {
    gap: space.xs,
    paddingTop: space.sm,
    paddingBottom: space.sm,
    paddingHorizontal: space.sm,
    borderRadius: 26,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    boxShadow: '0 4px 18px rgba(30,26,21,0.10)',
  },
  input: {
    minHeight: minTouch,
    paddingHorizontal: space.md,
    paddingTop: 10,
    paddingBottom: 6,
    fontFamily: fonts.sans,
    fontSize: 17,
    lineHeight: 23,
    color: colors.ink,
    outlineStyle: 'none',
  } as object,
  cardRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  reading: {
    fontFamily: fonts.sansMedium,
    fontSize: 13,
    color: colors.ink2,
    backgroundColor: colors.sunk,
    paddingHorizontal: space.md,
    paddingVertical: 7,
    borderRadius: radius.chip,
    overflow: 'hidden',
  },
  send: { width: minTouch, height: minTouch, borderRadius: minTouch / 2, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  sendOff: { opacity: 0.35 },
});
