import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, Chip, ErrorBanner, Field, IconButton, StateView, Toast, icons } from '@/components/ui';
import { Cancelled, propose } from '@/lib/ai';
import { colors, displayScale, fonts, radius, space } from '@/lib/theme';
import { useWorkspace } from '@/lib/workspace';
import {
  computeStats,
  findWord,
  pickToChange,
  reduceIntent,
  type StatParagraph,
} from '../../../../supabase/functions/_shared/wordstats';

export default function Stats() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { project, sections, bySection, numbers, loading, error, clearError, reload, addRevision, revisions } = useWorkspace();
  const close = () => (router.canGoBack() ? router.back() : router.replace(`/project/${id}`));

  const paragraphs = useMemo<StatParagraph[]>(
    () =>
      sections
        .filter((s) => !s.variant_group || s.is_default_variant)
        .flatMap((s) => (bySection.get(s.id) ?? []).filter((p) => p.kind === 'prose' && p.body.trim())),
    [sections, bySection],
  );
  const stats = useMemo(() => computeStats(paragraphs, Infinity), [paragraphs]);
  const [showNames, setShowNames] = useState(false);
  const [filter, setFilter] = useState('');
  const [word, setWord] = useState<string | null>(null);

  const query = filter.trim().toLowerCase();
  const stem = query.replace(/(es|s|'s|’s)$/, '');
  const list = stats.top.filter((w) => (query ? w.word.includes(stem) : showNames || !w.name)).slice(0, 60);

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      {error ? <ErrorBanner text={error} onClose={clearError} /> : null}
      <View style={styles.column}>
        <View style={styles.bar}>
          <IconButton icon={word ? icons.back : icons.close} label={word ? 'Back to all words' : 'Close stats'} onPress={word ? () => setWord(null) : close} />
          <Text style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={displayScale} numberOfLines={1}>
            {word ? `“${word}”` : 'Writing stats'}
          </Text>
        </View>
        {loading ? (
          <StateView loading body="Counting…" />
        ) : !project ? (
          <StateView title="Could not load this project.">
            <Button label="Try again" onPress={reload} />
          </StateView>
        ) : word ? (
          <WordDetail
            word={word}
            paragraphs={paragraphs}
            numbers={numbers}
            projectId={project.id}
            pendingIds={new Set(revisions.filter((r) => r.status === 'pending').flatMap((r) => r.range_ids))}
            onRevision={addRevision}
          />
        ) : (
          <ScrollView contentContainerStyle={styles.content}>
            <View style={styles.tiles}>
              <Tile label="Words" value={stats.words.toLocaleString()} />
              <Tile label="Unique words" value={stats.unique.toLocaleString()} />
              <Tile label="Variety" value={`${stats.variety}%`} />
              <Tile label="Words per sentence" value={String(stats.avgSentence)} />
              <Tile label="Paragraphs" value={stats.paragraphs.toLocaleString()} />
            </View>
            <Text style={styles.note}>Variety is unique words as a share of all words. Alternative sections are left out.</Text>

            <Text style={styles.heading} accessibilityRole="header">
              Most used words
            </Text>
            <Text style={styles.note}>Common words (the, said, looked) are not listed. Tap a word to see every use and cut it back.</Text>
            <View style={styles.filters}>
              <View style={{ flex: 1 }}>
                <Field label="Find a word" value={filter} onChangeText={setFilter} autoCapitalize="none" autoCorrect={false} placeholder="flagstones" />
              </View>
              <Chip label="Show names" selected={showNames} onPress={() => setShowNames((v) => !v)} />
            </View>
            {list.length ? (
              list.map((w, i) => (
                <Pressable
                  key={w.word}
                  accessibilityRole="button"
                  accessibilityLabel={`${w.word}, ${w.count} times in ${w.paragraphs} paragraphs`}
                  onPress={() => setWord(w.word)}
                  style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.sunk }]}>
                  <Text style={styles.rank}>{i + 1}</Text>
                  <Text style={styles.word}>{w.word}</Text>
                  <View style={styles.barTrack}>
                    <View style={[styles.barFill, { width: `${(w.count / (list[0]?.count || 1)) * 100}%` }]} />
                  </View>
                  <Text style={styles.count}>{w.count}</Text>
                </Pressable>
              ))
            ) : (
              <Text style={styles.note}>{query ? 'No repeated word matches that.' : 'No word repeats yet.'}</Text>
            )}
            {query.length > 1 && !list.some((w) => w.word === stem || w.word === query) ? (
              <Button label={`Show every use of “${query}”`} onPress={() => setWord(query)} />
            ) : null}
          </ScrollView>
        )}
      </View>
    </SafeAreaView>
  );
}

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.tile}>
      <Text style={styles.tileValue}>{value}</Text>
      <Text style={styles.tileLabel}>{label}</Text>
    </View>
  );
}

function WordDetail({
  word,
  paragraphs,
  numbers,
  projectId,
  pendingIds,
  onRevision,
}: {
  word: string;
  paragraphs: StatParagraph[];
  numbers: Map<string, number>;
  projectId: string;
  pendingIds: Set<string>;
  onRevision: ReturnType<typeof useWorkspace>['addRevision'];
}) {
  const occ = useMemo(() => findWord(paragraphs, word), [paragraphs, word]);
  const total = occ.reduce((n, o) => n + o.count, 0);
  const [keep, setKeep] = useState(String(Math.ceil(total / 3)));
  const [use, setUse] = useState('');
  const [busy, setBusy] = useState<{ done: number; of: number } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);

  const keepN = Math.max(0, Math.min(total, parseInt(keep, 10) || 0));
  const eliminate = keepN === 0;
  const targets = pickToChange(occ, keepN).filter((o) => !pendingIds.has(o.paragraph_id));
  const blocked = pickToChange(occ, keepN).length - targets.length;

  const run = async () => {
    const ctrl = new AbortController();
    abort.current = ctrl;
    const intent = reduceIntent(word, eliminate, use.split(',').map((s) => s.trim()));
    let made = 0;
    setFailed(null);
    setBusy({ done: 0, of: targets.length });
    for (const o of targets) {
      try {
        onRevision(await propose({ project_id: projectId, section_id: o.section_id, range_ids: [o.paragraph_id], intent }, ctrl.signal));
        made++;
      } catch (e) {
        if (e instanceof Cancelled) break;
        setFailed(`¶${numbers.get(o.paragraph_id) ?? '?'}: ${e instanceof Error ? e.message : 'failed'}`);
        break;
      }
      setBusy({ done: made, of: targets.length });
    }
    setBusy(null);
    abort.current = null;
    if (made) setToast(`${made} ${made === 1 ? 'proposal' : 'proposals'} waiting in the manuscript.`);
  };

  const open = (o: (typeof occ)[number]) =>
    router.navigate({ pathname: '/project/[id]', params: { id: projectId, section: o.section_id, focus: o.paragraph_id } });

  return (
    <View style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.lead}>
          {total} {total === 1 ? 'use' : 'uses'} in {occ.length} {occ.length === 1 ? 'paragraph' : 'paragraphs'}.
        </Text>

        <View style={styles.panel}>
          <View style={styles.filters}>
            <View style={{ flex: 1 }}>
              <Field label="Uses to keep" value={keep} onChangeText={(t) => setKeep(t.replace(/\D/g, ''))} keyboardType="number-pad" />
            </View>
            <Chip label="Remove all" selected={eliminate} onPress={() => setKeep('0')} />
          </View>
          <Field
            label="Use instead (optional, comma separated)"
            value={use}
            onChangeText={setUse}
            autoCapitalize="none"
            placeholder="Blank: the AI picks a fit for each sentence, or rephrases"
          />
          <Text style={styles.note}>
            {targets.length
              ? `Rewrites ${targets.length} ${targets.length === 1 ? 'paragraph' : 'paragraphs'}, one AI call each. Each change lands as a proposal you keep or toss.`
              : 'Nothing to change at that number.'}
            {blocked ? ` ${blocked} already ${blocked === 1 ? 'has' : 'have'} a pending proposal and ${blocked === 1 ? 'is' : 'are'} skipped.` : ''}
          </Text>
          {failed ? <Text style={styles.error}>Stopped at {failed}</Text> : null}
          {busy ? (
            <View style={styles.filters}>
              <Text style={[styles.note, { flex: 1 }]}>
                Writing {busy.done + 1} of {busy.of}…
              </Text>
              <Button label="Stop" kind="plain" onPress={() => abort.current?.abort()} />
            </View>
          ) : (
            <Button
              label={eliminate ? `Remove “${word}”` : `Cut to ${keepN}`}
              kind="primary"
              disabled={!targets.length}
              onPress={run}
            />
          )}
        </View>

        <Text style={styles.heading} accessibilityRole="header">
          Every use
        </Text>
        {occ.map((o) => (
          <Pressable
            key={o.paragraph_id}
            accessibilityRole="button"
            accessibilityHint="Opens this paragraph in the manuscript"
            onPress={() => open(o)}
            style={({ pressed }) => [styles.hit, pressed && { backgroundColor: colors.sunk }]}>
            <Text style={styles.hitMeta}>
              ¶{numbers.get(o.paragraph_id) ?? '?'}
              {o.count > 1 ? ` · ${o.count} uses` : ''}
              {pendingIds.has(o.paragraph_id) ? ' · proposal pending' : ''}
            </Text>
            <Text style={styles.hitText}>{o.snippet}</Text>
          </Pressable>
        ))}
      </ScrollView>
      {toast ? <Toast text={toast} action="Open" onAction={() => router.navigate(`/project/${projectId}`)} onDone={() => setToast(null)} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.paper },
  column: { flex: 1, width: '100%', maxWidth: 720, alignSelf: 'center' },
  bar: { flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingHorizontal: space.sm, paddingTop: space.xs },
  title: { flex: 1, fontFamily: fonts.serifBold, fontSize: 24, color: colors.ink },
  content: { padding: space.lg, gap: space.md, paddingBottom: space.huge },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  tile: {
    flexGrow: 1,
    minWidth: 120,
    padding: space.md,
    borderRadius: radius.card,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
  },
  tileValue: { fontFamily: fonts.serifBold, fontSize: 26, color: colors.ink },
  tileLabel: { fontFamily: fonts.sans, fontSize: 13, color: colors.muted },
  heading: { fontFamily: fonts.serifBold, fontSize: 19, color: colors.ink, marginTop: space.md },
  note: { fontFamily: fonts.sans, fontSize: 14, color: colors.muted, lineHeight: 20 },
  lead: { fontFamily: fonts.serif, fontSize: 17, color: colors.ink },
  error: { fontFamily: fonts.sans, fontSize: 14, color: colors.deleteFg },
  filters: { flexDirection: 'row', alignItems: 'flex-end', gap: space.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 44, paddingHorizontal: space.sm, borderRadius: radius.control },
  rank: { width: 24, fontFamily: fonts.sans, fontSize: 13, color: colors.muted, textAlign: 'right' },
  word: { width: 130, fontFamily: fonts.sansMedium, fontSize: 16, color: colors.ink },
  barTrack: { flex: 1, height: 8, borderRadius: 4, backgroundColor: colors.sunk, overflow: 'hidden' },
  barFill: { height: 8, borderRadius: 4, backgroundColor: colors.accent },
  count: { width: 40, fontFamily: fonts.sansBold, fontSize: 15, color: colors.ink, textAlign: 'right' },
  panel: { gap: space.md, padding: space.lg, borderRadius: radius.card, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line },
  hit: { gap: space.xs, padding: space.md, borderRadius: radius.control, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface },
  hitMeta: { fontFamily: fonts.sansMedium, fontSize: 13, color: colors.accentDeep },
  hitText: { fontFamily: fonts.serif, fontSize: 15, color: colors.ink2, lineHeight: 22 },
});
