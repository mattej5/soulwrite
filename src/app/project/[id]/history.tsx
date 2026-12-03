import { diffWords } from 'diff';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, Chip, Dialog, ErrorBanner, Field, IconButton, StateView, icons } from '@/components/ui';
import {
  deleteCheckpoint,
  groupChanges,
  listCheckpoints,
  loadChanges,
  loadSnapshot,
  putBack,
  renameCheckpoint,
  restoreCheckpoint,
  revisionIntents,
  saveCheckpoint,
  setParagraphBody,
  type Checkpoint,
  type Group,
  type HistoryRow,
  type Snapshot,
} from '@/lib/history';
import { colors, fonts, radius, space, displayScale } from '@/lib/theme';
import { useWorkspace } from '@/lib/workspace';

// docs/specs/14-versioning.md: Checkpoints (whole project) and Changes (one chapter).
type Tab = 'checkpoints' | 'changes';
type Ask =
  | { mode: 'save'; label: string }
  | { mode: 'rename'; cp: Checkpoint; label: string }
  | { mode: 'delete'; cp: Checkpoint }
  | { mode: 'restore'; cp: Checkpoint; sectionId: string | null; label: string };

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const time = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

export default function History() {
  const { id: projectId, section } = useLocalSearchParams<{ id: string; section?: string }>();
  const ws = useWorkspace();
  const [tab, setTab] = useState<Tab>('checkpoints');
  const [error, setError] = useState<string | null>(null);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [busy, setBusy] = useState(false);
  const [checkpoints, setCheckpoints] = useState<Checkpoint[] | null>(null);
  const [open, setOpen] = useState<{ cp: Checkpoint; snap: Snapshot | null; sectionId: string | null } | null>(null);

  const refresh = useCallback(
    () =>
      listCheckpoints(projectId)
        .then(setCheckpoints)
        .catch((e) => setError(e instanceof Error ? e.message : 'Could not load checkpoints.')),
    [projectId],
  );
  useEffect(() => {
    let live = true;
    listCheckpoints(projectId)
      .then((c) => live && setCheckpoints(c))
      .catch((e) => live && setError(e instanceof Error ? e.message : 'Could not load checkpoints.'));
    return () => {
      live = false;
    };
  }, [projectId]);

  async function openCheckpoint(cp: Checkpoint) {
    setOpen({ cp, snap: null, sectionId: null });
    try {
      const snap = await loadSnapshot(cp.id);
      setOpen((o) => (o?.cp.id === cp.id ? { ...o, snap } : o));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load the checkpoint.');
      setOpen(null);
    }
  }

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    try {
      await fn();
      setAsk(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That did not work.');
    } finally {
      setBusy(false);
    }
  }

  const back = () => (open ? (open.sectionId ? setOpen({ ...open, sectionId: null }) : setOpen(null)) : router.back());

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      {error ? <ErrorBanner text={error} onClose={() => setError(null)} /> : null}
      <View style={styles.bar}>
        <IconButton icon={icons.back} label="Back" onPress={back} />
        <Text style={styles.title} numberOfLines={1} accessibilityRole="header" maxFontSizeMultiplier={displayScale}>
          {open ? open.cp.label : 'History'}
        </Text>
      </View>

      {open ? (
        <Compare
          cp={open.cp}
          snap={open.snap}
          sectionId={open.sectionId}
          onSection={(sectionId) => setOpen({ ...open, sectionId })}
          onRestore={(sectionId, label) => setAsk({ mode: 'restore', cp: open.cp, sectionId, label })}
        />
      ) : (
        <>
          <View style={styles.tabs}>
            <Chip label="Checkpoints" selected={tab === 'checkpoints'} onPress={() => setTab('checkpoints')} />
            <Chip label="Changes" selected={tab === 'changes'} onPress={() => setTab('changes')} />
          </View>
          {tab === 'checkpoints' ? (
            <ScrollView contentContainerStyle={styles.column}>
              <Button label="Save checkpoint" kind="primary" onPress={() => setAsk({ mode: 'save', label: when(new Date().toISOString()) })} style={{ alignSelf: 'flex-start' }} />
              {checkpoints === null ? (
                <ActivityIndicator color={colors.ink} style={{ alignSelf: 'flex-start' }} />
              ) : !checkpoints.length ? (
                <Text style={styles.meta}>No checkpoints yet.</Text>
              ) : (
                checkpoints.map((cp) => (
                  <View key={cp.id} style={styles.card}>
                    <Pressable accessibilityRole="button" onPress={() => openCheckpoint(cp)} style={{ gap: 2 }}>
                      <View style={styles.row}>
                        <Text style={styles.cardTitle} numberOfLines={2}>
                          {cp.label}
                        </Text>
                        {cp.kind === 'auto' ? <Text style={styles.tag}>auto</Text> : null}
                      </View>
                      <Text style={styles.meta}>
                        {when(cp.created_at)} · {cp.words.toLocaleString()} words
                      </Text>
                    </Pressable>
                    {cp.kind === 'manual' ? (
                      <View style={styles.row}>
                        <Button label="Rename" kind="plain" onPress={() => setAsk({ mode: 'rename', cp, label: cp.label })} />
                        <Button label="Delete" kind="plain" onPress={() => setAsk({ mode: 'delete', cp })} />
                      </View>
                    ) : null}
                  </View>
                ))
              )}
            </ScrollView>
          ) : (
            <Changes initialSection={section ?? ws.sections[0]?.id ?? null} checkpoints={checkpoints ?? []} onError={setError} />
          )}
        </>
      )}

      <Dialog
        visible={ask !== null}
        title={
          ask?.mode === 'save'
            ? 'Save checkpoint'
            : ask?.mode === 'rename'
              ? 'Rename checkpoint'
              : ask?.mode === 'delete'
                ? 'Delete checkpoint?'
                : 'Restore?'
        }
        onClose={() => setAsk(null)}>
        {ask?.mode === 'save' || ask?.mode === 'rename' ? (
          <>
            <Field label="Name" value={ask.label} onChangeText={(label) => setAsk({ ...ask, label })} maxLength={120} autoFocus />
            <Button
              label="Save"
              kind="primary"
              disabled={busy || !ask.label.trim()}
              onPress={() =>
                run(async () => {
                  if (ask.mode === 'save') await saveCheckpoint(projectId, ask.label);
                  else await renameCheckpoint(ask.cp.id, ask.label);
                  await refresh();
                })
              }
            />
          </>
        ) : ask?.mode === 'delete' ? (
          <>
            <Text style={styles.body}>&ldquo;{ask.cp.label}&rdquo; will be gone. Your text is not changed.</Text>
            <Button
              label="Delete"
              kind="danger"
              disabled={busy}
              onPress={() =>
                run(async () => {
                  await deleteCheckpoint(ask.cp.id);
                  await refresh();
                })
              }
            />
          </>
        ) : ask?.mode === 'restore' ? (
          <>
            <Text style={styles.body}>
              Restore {ask.label} to &ldquo;{ask.cp.label}&rdquo;? A checkpoint of the current text is saved first.
            </Text>
            <Button
              label={ask.sectionId ? 'Restore this chapter' : 'Restore whole project'}
              kind="primary"
              disabled={busy}
              onPress={() =>
                run(async () => {
                  await restoreCheckpoint(ask.cp.id, ask.sectionId);
                  await ws.reload();
                  await refresh();
                  setOpen(null);
                })
              }
            />
          </>
        ) : null}
      </Dialog>
    </SafeAreaView>
  );
}

// ---- Compare ----------------------------------------------------------------

type ChapterDiff = { id: string; label: string; state: 'changed' | 'gone' | 'new'; count: number; before: string; after: string };

function Compare({
  cp,
  snap,
  sectionId,
  onSection,
  onRestore,
}: {
  cp: Checkpoint;
  snap: Snapshot | null;
  sectionId: string | null;
  onSection: (id: string) => void;
  onRestore: (sectionId: string | null, label: string) => void;
}) {
  const ws = useWorkspace();
  const chapters = useMemo<ChapterDiff[] | null>(() => {
    if (!snap) return null;
    const text = (list: { body: string; kind: string }[]) => list.filter((p) => p.kind === 'prose').map((p) => p.body).join('\n\n');
    const then = new Map<string, Snapshot['paragraphs']>();
    for (const p of [...snap.paragraphs].sort((a, b) => a.position - b.position)) then.set(p.section_id, [...(then.get(p.section_id) ?? []), p]);
    const out: ChapterDiff[] = [];
    for (const s of snap.sections) {
      const before = then.get(s.id) ?? [];
      const live = ws.sections.find((x) => x.id === s.id);
      if (!live) {
        out.push({ id: s.id, label: s.label, state: 'gone', count: before.length, before: text(before), after: '' });
        continue;
      }
      const now = ws.bySection.get(s.id) ?? [];
      const nowById = new Map(now.map((p) => [p.id, p.body]));
      const thenIds = new Set(before.map((p) => p.id));
      const count = before.filter((p) => nowById.get(p.id) !== p.body).length + now.filter((p) => !thenIds.has(p.id)).length;
      if (count) out.push({ id: s.id, label: live.label, state: 'changed', count, before: text(before), after: text(now) });
    }
    for (const s of ws.sections) {
      if (!snap.sections.some((x) => x.id === s.id)) out.push({ id: s.id, label: s.label, state: 'new', count: 0, before: '', after: text(ws.bySection.get(s.id) ?? []) });
    }
    return out;
  }, [snap, ws.sections, ws.bySection]);

  const cardsDiffer = useMemo(() => {
    if (!snap) return 0;
    const now = new Map(ws.cards.map((c) => [c.id, c]));
    const thenIds = new Set(snap.cards.map((c) => c.id));
    return (
      snap.cards.filter((c) => {
        const n = now.get(c.id);
        return !n || n.body !== c.body || n.subject !== c.subject || n.status !== c.status;
      }).length + ws.cards.filter((c) => !thenIds.has(c.id)).length
    );
  }, [snap, ws.cards]);

  if (!chapters) return <StateView loading />;
  const chapter = sectionId ? chapters.find((c) => c.id === sectionId) : null;

  if (chapter) {
    return (
      <ScrollView contentContainerStyle={styles.column}>
        <Text style={styles.cardTitle}>{chapter.label}</Text>
        <View style={styles.card}>
          <WordDiff before={chapter.before} after={chapter.after} />
        </View>
        {chapter.state !== 'new' ? <Button label="Restore this chapter" kind="primary" onPress={() => onRestore(chapter.id, chapter.label)} style={{ alignSelf: 'flex-start' }} /> : null}
      </ScrollView>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.column}>
      <Text style={styles.meta}>
        {when(cp.created_at)} · {cp.words.toLocaleString()} words
      </Text>
      <Button label="Restore whole project" kind="primary" onPress={() => onRestore(null, 'the whole project')} style={{ alignSelf: 'flex-start' }} />
      {!chapters.length && !cardsDiffer ? <Text style={styles.meta}>Same as now.</Text> : null}
      {chapters.map((c) => (
        <Pressable key={c.id} accessibilityRole="button" onPress={() => onSection(c.id)} style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
          <Text style={styles.cardTitle}>{c.label}</Text>
          <Text style={styles.meta}>
            {c.state === 'gone' ? 'Deleted since' : c.state === 'new' ? 'Not in this checkpoint' : `${c.count} paragraph${c.count === 1 ? ' differs' : 's differ'}`}
          </Text>
        </Pressable>
      ))}
      {cardsDiffer ? (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Bible</Text>
          <Text style={styles.meta}>
            {cardsDiffer} card{cardsDiffer === 1 ? ' differs' : 's differ'}. Restoring the whole project restores them.
          </Text>
        </View>
      ) : null}
    </ScrollView>
  );
}

function WordDiff({ before, after }: { before: string; after: string }) {
  const parts = diffWords(before, after);
  return (
    <Text style={styles.prose}>
      {parts.map((p, i) => (
        <Text key={i} style={p.added ? styles.ins : p.removed ? styles.del : undefined}>
          {p.value}
          {p.removed && parts[i + 1]?.added && !/\s$/.test(p.value) ? ' ' : ''}
        </Text>
      ))}
    </Text>
  );
}

// ---- Changes ----------------------------------------------------------------

function Changes({
  initialSection,
  checkpoints,
  onError,
}: {
  initialSection: string | null;
  checkpoints: Checkpoint[];
  onError: (e: string) => void;
}) {
  const ws = useWorkspace();
  const [sectionId, setSectionId] = useState(initialSection);
  const [rows, setRows] = useState<HistoryRow[] | null>(null);
  const [intents, setIntents] = useState<Map<string, { intent: string | null; status: string }>>(new Map());
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [more, setMore] = useState(false);
  const [shown, setShown] = useState(50);

  const load = useCallback(
    async (sid: string) => {
      try {
        const r = await loadChanges(sid);
        setRows(r);
        setMore(r.length >= 400);
        setIntents(await revisionIntents([...new Set(r.map((x) => x.revision_id).filter((x): x is string => Boolean(x)))]));
      } catch (e) {
        onError(e instanceof Error ? e.message : 'Could not load changes.');
      }
    },
    [onError],
  );

  useEffect(() => {
    if (!sectionId) return;
    let live = true;
    loadChanges(sectionId)
      .then(async (r) => {
        if (!live) return;
        setRows(r);
        setMore(r.length >= 400);
        const m = await revisionIntents([...new Set(r.map((x) => x.revision_id).filter((x): x is string => Boolean(x)))]);
        if (live) setIntents(m);
      })
      .catch((e) => live && onError(e instanceof Error ? e.message : 'Could not load changes.'));
    return () => {
      live = false;
    };
  }, [sectionId, onError]);

  async function older() {
    if (!sectionId || !rows?.length) return;
    try {
      const r = await loadChanges(sectionId, rows[rows.length - 1].changed_at);
      setRows([...rows, ...r]);
      setMore(r.length >= 400);
      const ids = r.map((x) => x.revision_id).filter((x): x is string => Boolean(x) && !intents.has(x as string));
      if (ids.length) {
        const m = await revisionIntents([...new Set(ids)]);
        setIntents(new Map([...intents, ...m]));
      }
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Could not load changes.');
    }
  }

  const restores = useMemo(() => checkpoints.filter((c) => c.reason === 'restore'), [checkpoints]);
  const groups = useMemo(() => (rows ? groupChanges(rows, restores) : null), [rows, restores]);
  const live = new Set((sectionId ? (ws.bySection.get(sectionId) ?? []) : []).map((p) => p.id));

  async function act(fn: () => Promise<void>) {
    try {
      await fn();
      await ws.reload();
      if (sectionId) await load(sectionId);
    } catch (e) {
      onError(e instanceof Error ? e.message : 'That did not work.');
    }
  }

  const title = (g: Group) => {
    if (g.kind === 'proposal') return `Kept: ${intents.get(g.revisionId ?? '')?.intent ?? 'a proposal'}`;
    if (g.kind === 'restore') {
      const cp = checkpoints.find((c) => g.key === `restore-${c.id}`);
      return `Restored from ${cp?.label.replace(/^Before restoring /, '') ?? 'a checkpoint'}`;
    }
    const day = new Date(g.start).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    return `Your edits, ${day}, ${time(g.start)}${time(g.end) !== time(g.start) ? ` to ${time(g.end)}` : ''}`;
  };

  return (
    <ScrollView contentContainerStyle={styles.column}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
        {ws.sections.map((s) => (
          <Chip
            key={s.id}
            label={s.label}
            selected={s.id === sectionId}
            onPress={() => {
              setRows(null);
              setShown(50);
              setSectionId(s.id);
            }}
          />
        ))}
      </ScrollView>
      {groups === null ? (
        <ActivityIndicator color={colors.ink} style={{ alignSelf: 'flex-start' }} />
      ) : !groups.length ? (
        <Text style={styles.meta}>No changes recorded for this chapter.</Text>
      ) : (
        groups.slice(0, shown).map((g) => {
          const isOpen = expanded.has(g.key);
          const status = g.revisionId ? intents.get(g.revisionId)?.status : null;
          return (
            <View key={g.key} style={styles.card}>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: isOpen }}
                onPress={() => setExpanded((x) => new Set(isOpen ? [...x].filter((k) => k !== g.key) : [...x, g.key]))}>
                <Text style={styles.cardTitle} numberOfLines={2}>
                  {title(g)}
                </Text>
                <Text style={styles.meta}>
                  {when(g.end)} · {g.rows.length} change{g.rows.length === 1 ? '' : 's'}
                  {status === 'undone' ? ' · undone' : ''}
                </Text>
              </Pressable>
              {g.kind === 'proposal' && status === 'kept' ? (
                <Button
                  label="Undo"
                  kind="plain"
                  onPress={() => act(async () => void (await ws.undoRevision(g.revisionId!)))}
                  style={{ alignSelf: 'flex-start' }}
                />
              ) : null}
              {isOpen
                ? g.rows.map((r) => (
                    <View key={r.id} style={styles.change}>
                      <WordDiff before={r.body_before ?? ''} after={r.body_after ?? ''} />
                      {r.body_before !== null && r.body_after !== null && live.has(r.paragraph_id) ? (
                        <Button label="Restore this text" kind="plain" onPress={() => act(() => setParagraphBody(r.paragraph_id, r.body_before!))} style={{ alignSelf: 'flex-start' }} />
                      ) : r.body_before !== null && r.body_after === null && !live.has(r.paragraph_id) && !r.revision_id ? (
                        <Button label="Put it back" kind="plain" onPress={() => act(() => putBack(r))} style={{ alignSelf: 'flex-start' }} />
                      ) : null}
                    </View>
                  ))
                : null}
            </View>
          );
        })
      )}
      {groups && (groups.length > shown || more) ? (
        <Button label="Older" kind="plain" onPress={() => (groups.length > shown ? setShown(shown + 50) : older())} style={{ alignSelf: 'flex-start' }} />
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.paper },
  bar: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.md, paddingVertical: space.sm, borderBottomWidth: 1, borderBottomColor: colors.line },
  title: { flex: 1, fontFamily: fonts.serifBold, fontSize: 20, color: colors.ink },
  tabs: { flexDirection: 'row', gap: 6, width: '100%', maxWidth: 760, alignSelf: 'center', paddingHorizontal: space.xl, paddingTop: space.lg },
  column: { width: '100%', maxWidth: 760, alignSelf: 'center', padding: space.xl, gap: space.md, paddingBottom: space.huge },
  card: { backgroundColor: colors.surface, borderRadius: radius.card, borderWidth: 1, borderColor: colors.line, padding: space.lg, gap: space.sm },
  pressed: { borderColor: colors.lineStrong },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  cardTitle: { flexShrink: 1, fontFamily: fonts.sansMedium, fontSize: 16, color: colors.ink },
  tag: { fontFamily: fonts.sansBold, fontSize: 11, color: colors.ink2, backgroundColor: colors.sunk, paddingHorizontal: space.sm, paddingVertical: 2, borderRadius: radius.chip, overflow: 'hidden' },
  meta: { fontFamily: fonts.sans, fontSize: 14, lineHeight: 20, color: colors.muted },
  body: { fontFamily: fonts.sans, fontSize: 16, lineHeight: 23, color: colors.ink },
  prose: { fontFamily: fonts.serif, fontSize: 16, lineHeight: 26, color: colors.ink },
  change: { gap: space.xs, paddingTop: space.sm, borderTopWidth: 1, borderTopColor: colors.line },
  ins: { backgroundColor: colors.insertBg, color: colors.insertFg },
  del: { backgroundColor: colors.deleteBg, color: colors.deleteFg, textDecorationLine: 'line-through' },
});
