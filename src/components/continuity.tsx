import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { InkLoop } from '@/components/thinking';
import { Button } from '@/components/ui';
import { Cancelled, invokeFunction, NOT_BILLED_NOTE } from '@/lib/ai';
import { useAiGate } from '@/lib/ai-gate';
import { supabase } from '@/lib/supabase';
import { colors, fonts, radius, space } from '@/lib/theme';
import { useWorkspace } from '@/lib/workspace';

// docs/specs/13-continuity.md, "Review this chapter". Notes, never scores.
type Note = {
  id: string;
  kind: 'fact' | 'rule' | 'character' | 'timeline' | 'knowledge';
  note: string;
  paragraph_ids: string[];
  evidence: string[];
};

const KIND: Record<Note['kind'], string> = {
  fact: 'Fact',
  rule: 'Canon rule',
  character: 'Character',
  timeline: 'Timeline',
  knowledge: 'What they know',
};

async function fetchNotes(sectionId: string): Promise<Note[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('continuity_notes')
    .select('id, kind, note, paragraph_ids, evidence')
    .eq('section_id', sectionId)
    .eq('dismissed', false)
    .order('created_at');
  if (error) throw error;
  return data as Note[];
}

export function ContinuityPanel({ sectionId, onShown }: { sectionId: string; onShown?: () => void }) {
  const { project, sections, numbers, bySection, requestFocus } = useWorkspace();
  const gate = useAiGate();
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const label = sections.find((s) => s.id === sectionId)?.label ?? 'this section';

  const load = useCallback(
    () =>
      fetchNotes(sectionId)
        .then(setNotes)
        .catch((e) => setError(e instanceof Error ? e.message : 'Could not load notes.')),
    [sectionId],
  );

  useEffect(() => {
    let live = true;
    fetchNotes(sectionId)
      .then((n) => live && setNotes(n))
      .catch((e) => live && setError(e instanceof Error ? e.message : 'Could not load notes.'));
    return () => {
      live = false;
    };
  }, [sectionId]);

  // One chunk per call keeps each call inside the server's time limit; progress shows as it goes.
  async function review() {
    if (!project || progress) return;
    setError(null);
    setProgress({ done: 0, total: 1 });
    const controller = new AbortController();
    abort.current = controller;
    try {
      let total = 1;
      for (let i = 0; i < total; i++) {
        const r = await invokeFunction<{ notes: Note[]; chunks: number }>('review-section', { project_id: project.id, section_id: sectionId, chunk: i }, controller.signal);
        total = r.chunks;
        setProgress({ done: i + 1, total });
      }
      await load();
    } catch (e) {
      setError(e instanceof Cancelled ? `Review stopped. Notes found so far are kept. ${NOT_BILLED_NOTE}` : e instanceof Error ? e.message : 'The review stopped.');
      await load();
    } finally {
      abort.current = null;
      setProgress(null);
    }
  }

  async function dismiss(n: Note) {
    setNotes((ns) => (ns ?? []).filter((x) => x.id !== n.id));
    await supabase?.from('continuity_notes').update({ dismissed: true }).eq('id', n.id);
  }

  const exists = (id: string) => [...bySection.values()].some((list) => list.some((p) => p.id === id));
  const show = (id: string, ids?: string[]) => {
    requestFocus(id, ids);
    onShown?.();
  };
  const range = (ids: string[]) => {
    const nums = ids.map((id) => numbers.get(id)).filter((x): x is number => x !== undefined);
    return nums.length ? (nums.length > 1 ? `¶${Math.min(...nums)}–¶${Math.max(...nums)}` : `¶${nums[0]}`) : null;
  };

  return (
    <View style={{ gap: space.md }}>
      <Button
        label={progress ? `Reviewing ${label}… ${progress.done} of ${progress.total}` : `Review ${label}`}
        kind="primary"
        disabled={Boolean(progress) || !gate.ok}
        onPress={review}
      />
      {progress ? <InkLoop /> : null}
      {progress ? <Button label="Cancel review" kind="secondary" onPress={() => abort.current?.abort()} /> : null}
      {gate.reason ? <Text style={styles.meta}>{gate.reason}</Text> : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {notes === null ? null : !notes.length && !progress ? <Text style={styles.meta}>No open notes for {label}.</Text> : null}
      {(notes ?? []).map((n) => (
        <View key={n.id} style={styles.card}>
          <Text style={styles.kind}>{KIND[n.kind]}</Text>
          <Text style={styles.note}>{n.note}</Text>
          <View style={styles.links}>
            {range(n.paragraph_ids) && n.paragraph_ids[0] && exists(n.paragraph_ids[0]) ? (
              <Pressable accessibilityRole="link" onPress={() => show(n.paragraph_ids[0], n.paragraph_ids)}>
                <Text style={styles.link}>Go to {range(n.paragraph_ids)}</Text>
              </Pressable>
            ) : null}
            {n.evidence.filter(exists).map((id) => (
              <Pressable key={id} accessibilityRole="link" onPress={() => show(id)}>
                <Text style={styles.link}>See ¶{numbers.get(id) ?? '?'}</Text>
              </Pressable>
            ))}
            <Pressable accessibilityRole="button" onPress={() => dismiss(n)} style={{ marginLeft: 'auto' }}>
              <Text style={styles.dismiss}>Dismiss</Text>
            </Pressable>
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  meta: { fontFamily: fonts.sans, fontSize: 14, color: colors.muted },
  error: { fontFamily: fonts.sans, fontSize: 14, color: colors.deleteFg },
  card: { gap: space.xs, padding: space.lg, borderRadius: radius.card, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface },
  kind: { fontFamily: fonts.sansBold, fontSize: 12, letterSpacing: 0.5, textTransform: 'uppercase', color: colors.accentDeep },
  note: { fontFamily: fonts.sans, fontSize: 15, lineHeight: 22, color: colors.ink },
  links: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.md, marginTop: space.xs },
  link: { fontFamily: fonts.sansMedium, fontSize: 14, color: colors.accent, textDecorationLine: 'underline' },
  dismiss: { fontFamily: fonts.sansMedium, fontSize: 14, color: colors.muted },
});
