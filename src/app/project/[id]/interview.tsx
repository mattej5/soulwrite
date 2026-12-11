import { router } from 'expo-router';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { kindLabel } from '@/components/bible';
import { MicButton } from '@/components/mic';
import { Thinking } from '@/components/thinking';
import { useAiGate } from '@/lib/ai-gate';
import { platformFromAnswer } from '@/lib/platforms';
import { Button, ErrorBanner, IconButton, StateView, icons } from '@/components/ui';
import { answerInterview, loadInterview, type CardSuggestion, type ChatMessage } from '@/lib/ai';
import { templates, type CardKind } from '@/lib/templates';
import { colors, fonts, radius, space, displayScale } from '@/lib/theme';
import { useWorkspace } from '@/lib/workspace';

const CANON: Record<string, string> = {
  'Strict canon': 'strict',
  'Canon, with my changes': 'canon_with_changes',
  "Loose, it's my world": 'loose',
  'Original world': 'original',
};
// Cards the author makes in the interview are theirs to lock, where the kind allows it.
const OWNED: CardKind[] = ['character', 'canon_rule', 'style_rule', 'theme'];

export default function Interview() {
  const ws = useWorkspace();
  const { project } = ws;
  const [messages, setMessages] = useState<ChatMessage[] | null>(null);
  const [draft, setDraft] = useState('');
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const gate = useAiGate();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const projectId = project?.id;

  useEffect(() => {
    if (!projectId) return;
    let live = true;
    loadInterview(projectId)
      .then((m) => live && setMessages(m))
      .catch((e) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [projectId]);

  if (!project || messages === null) {
    return (
      <SafeAreaView style={styles.safe}>
        {error ? <ErrorBanner text={error} onClose={() => setError(null)} /> : <StateView loading body="Loading the interview…" />}
      </SafeAreaView>
    );
  }

  const t = templates[project.type];
  const questions = t.interview;
  const step = Math.min(project.interview.step, questions.length);
  const done = step >= questions.length;
  const q = questions[step];
  const forStep = (i: number) => messages.filter((m) => m.meta.interview_step === i);
  const followUpUsed = forStep(step).some((m) => m.role === 'assistant' && m.meta.follow_up);
  // Offered only before the author has answered this step.
  const suggestion = q && !forStep(step).length ? (project.interview.prefill?.[q.key] ?? null) : null;
  const openWorkspace = () => router.replace(`/project/${project.id}`);

  async function advance() {
    if (!project) return;
    await ws.updateProject({ interview: { ...project.interview, step: step + 1, skipped: false } });
  }

  async function send(answer: string) {
    const text = answer.trim();
    if (!text || pending || !q || !project || !gate.ok) return;
    setPending(text);
    setDraft('');
    setError(null);
    try {
      const r = await answerInterview({
        project_id: project.id,
        step,
        question: { key: q.key, ask: q.ask, makesCards: q.makesCards },
        answer: text,
        follow_up_used: followUpUsed,
      });
      setMessages((m) => [...(m ?? []), ...r.messages.sort((a, b) => a.created_at.localeCompare(b.created_at))]);
      if (q.key === 'canon' && CANON[text]) await ws.updateProject({ canon_fidelity: CANON[text] });
      // One write, so the platform and the next step don't overwrite each other.
      const interview = { ...project.interview, ...(q.key === 'where' ? { platform: platformFromAnswer(text) } : {}) };
      if (!r.follow_up) await ws.updateProject({ interview: { ...interview, step: step + 1, skipped: false } });
      else if (q.key === 'where') await ws.updateProject({ interview });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not send.');
      setDraft(text);
    } finally {
      setPending(null);
    }
  }

  async function skipRest() {
    if (!project) return;
    await ws.updateProject({ interview: { ...project.interview, step, skipped: true } });
    openWorkspace();
  }

  return (
    <SafeAreaView style={styles.safe}>
      {error ? <ErrorBanner text={error} onClose={() => setError(null)} /> : null}
      <View style={styles.bar}>
        <IconButton icon={icons.back} label="Back to projects" onPress={() => router.replace('/')} />
        <View style={{ flex: 1 }}>
          <Text style={styles.title} numberOfLines={1} accessibilityRole="header" maxFontSizeMultiplier={displayScale}>
            {project.title}
          </Text>
          <Text style={styles.sub}>{done ? 'Interview done' : `Question ${step + 1} of ${questions.length}`}</Text>
        </View>
        {!done ? <Button label="Skip the rest" kind="plain" onPress={skipRest} /> : null}
      </View>
      <View style={styles.track} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: questions.length, now: step }}>
        <View style={[styles.fill, { width: `${(step / questions.length) * 100}%` }]} />
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          ref={scroll}
          contentContainerStyle={styles.list}
          keyboardShouldPersistTaps="handled"
          onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}>
          {questions.slice(0, step + 1).map((question, i) => (
            <View key={question.key} style={{ gap: space.md }}>
              <Text style={styles.question}>{question.ask}</Text>
              {forStep(i).map((m) =>
                m.role === 'user' ? (
                  <View key={m.id} style={[styles.bubble, styles.user]}>
                    <Text style={[styles.text, { color: colors.paper }]}>{m.body}</Text>
                  </View>
                ) : (
                  <View key={m.id} style={{ gap: space.sm }}>
                    {m.meta.follow_up ? <Text style={styles.question}>{m.body}</Text> : null}
                    {((m.meta.card_suggestions as CardSuggestion[] | undefined) ?? []).map((s, k) => (
                      <Suggestion key={k} suggestion={s} type={project.type} />
                    ))}
                  </View>
                ),
              )}
              {i === step && pending ? (
                <>
                  <View style={[styles.bubble, styles.user]}>
                    <Text style={[styles.text, { color: colors.paper }]}>{pending}</Text>
                  </View>
                  <Thinking label="Reading your answer…" style={{ alignSelf: 'flex-start' }} />
                </>
              ) : null}
            </View>
          ))}
          {done ? (
            <View style={{ gap: space.md }}>
              <Button label="Open the workspace" kind="primary" onPress={openWorkspace} />
            </View>
          ) : null}
        </ScrollView>

        {q && !done ? (
          <View style={styles.inputArea}>
            {gate.reason ? <Text style={styles.sub}>{gate.reason}</Text> : null}
            {suggestion && !draft.trim() ? (
              <View style={styles.suggest}>
                <Text style={styles.suggestLabel}>From your description</Text>
                <Text style={styles.text}>{suggestion}</Text>
                <Button label="Use this" onPress={() => setDraft(suggestion)} style={{ alignSelf: 'flex-start' }} />
              </View>
            ) : null}
            {q.chips && !followUpUsed ? (
              <View style={styles.chips}>
                {q.chips.map((c) => (
                  <Pressable key={c} accessibilityRole="button" disabled={Boolean(pending)} onPress={() => send(c)} style={styles.chip}>
                    <Text style={styles.chipText}>{c}</Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
            <View style={styles.inputRow}>
              <TextInput
                aria-label="Your answer"
                value={draft}
                onChangeText={setDraft}
                placeholder="Your answer"
                placeholderTextColor={colors.muted}
                multiline
                autoFocus
                style={styles.input}
                onKeyPress={(e) => {
                  const ev = e.nativeEvent as { key: string; shiftKey?: boolean };
                  if (Platform.OS === 'web' && ev.key === 'Enter' && !ev.shiftKey) {
                    e.preventDefault();
                    send(draft);
                  }
                }}
              />
              <MicButton value={draft} onChange={setDraft} disabled={Boolean(pending) || !gate.ok} />
              <Button label="Send" kind="primary" disabled={!draft.trim() || Boolean(pending) || !gate.ok} onPress={() => send(draft)} />
            </View>
            <Button label="Skip this question" kind="plain" disabled={Boolean(pending)} onPress={advance} style={{ alignSelf: 'flex-start' }} />
          </View>
        ) : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Suggestion({ suggestion: s, type }: { suggestion: CardSuggestion; type: string }) {
  const { cards, addCard } = useWorkspace();
  const [body, setBody] = useState(s.body);
  const [editing, setEditing] = useState(false);
  const added = cards.some((c) => c.kind === s.kind && (c.body === body || c.body === s.body));
  const kind = s.kind as CardKind;

  return (
    <View style={[styles.card, added && styles.cardAdded]}>
      <Text style={styles.cardKind}>
        {added ? 'In the bible · ' : 'Add to bible? · '}
        {kindLabel(kind, type)}
        {s.subject ? ` · ${s.subject}` : ''}
      </Text>
      {editing ? (
        <TextInput aria-label="Card text" value={body} onChangeText={setBody} multiline style={[styles.input, { minHeight: 72 }]} />
      ) : (
        <Text style={styles.text}>{body}</Text>
      )}
      {!added ? (
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          <Button
            label="Add"
            kind="primary"
            disabled={!body.trim()}
            onPress={() =>
              addCard({
                kind,
                subject: s.subject,
                body: body.trim(),
                author_owned: OWNED.includes(kind),
                thread_state: kind === 'thread' ? 'open' : null,
                origin: 'interview',
              })
            }
          />
          <Button label={editing ? 'Done' : 'Edit first'} onPress={() => setEditing((v) => !v)} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  suggest: { gap: space.sm, padding: space.md, borderRadius: radius.control, backgroundColor: colors.glowBg },
  suggestLabel: { fontFamily: fonts.sansBold, fontSize: 12, color: colors.accentDeep, textTransform: 'uppercase', letterSpacing: 0.5 },
  safe: { flex: 1, backgroundColor: colors.paper },
  bar: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.sm, paddingVertical: space.sm },
  title: { fontFamily: fonts.serifBold, fontSize: 18, color: colors.ink },
  sub: { fontFamily: fonts.sans, fontSize: 13, color: colors.muted },
  track: { height: 4, backgroundColor: colors.sunk },
  fill: { height: 4, backgroundColor: colors.accent },
  list: { padding: space.xl, gap: space.xl, maxWidth: 680, width: '100%', alignSelf: 'center' },
  question: { fontFamily: fonts.serif, fontSize: 20, lineHeight: 28, color: colors.ink },
  bubble: { maxWidth: '88%', borderRadius: radius.card, paddingHorizontal: space.lg, paddingVertical: space.md },
  user: { alignSelf: 'flex-end', backgroundColor: colors.ink },
  text: { fontFamily: fonts.sans, fontSize: 15, lineHeight: 22, color: colors.ink },
  card: {
    gap: space.sm,
    padding: space.lg,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.glowRing,
    backgroundColor: colors.surface,
  },
  cardAdded: { borderColor: colors.line, backgroundColor: colors.paper },
  cardKind: { fontFamily: fonts.sansBold, fontSize: 12, color: colors.accentDeep, textTransform: 'uppercase', letterSpacing: 0.5 },
  inputArea: {
    gap: space.sm,
    padding: space.md,
    borderTopWidth: 1,
    borderTopColor: colors.line,
    backgroundColor: colors.surface,
    maxWidth: 680,
    width: '100%',
    alignSelf: 'center',
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  chip: {
    minHeight: 40,
    justifyContent: 'center',
    paddingHorizontal: space.lg,
    borderRadius: radius.chip,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    backgroundColor: colors.paper,
  },
  chipText: { fontFamily: fonts.sansMedium, fontSize: 14, color: colors.ink },
  inputRow: { flexDirection: 'row', alignItems: 'flex-end', gap: space.sm },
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
    backgroundColor: colors.paper,
  },
});
