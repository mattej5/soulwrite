import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { MicButton } from '@/components/mic';
import { Thinking } from '@/components/thinking';
import { Button, Chip, Dialog, ErrorBanner, Field, Icon, StateView, icons } from '@/components/ui';
import { addIdea, deleteIdea, findSpots, listIdeas, updateIdea } from '@/lib/ideas';
import { addPost, listProjects, type ProjectSummary } from '@/lib/projects';
import { supabase } from '@/lib/supabase';
import { colors, fonts, radius, space, displayScale } from '@/lib/theme';
import type { Idea, IdeaKind, IdeaSpot } from '@/lib/types';

const KINDS: { kind: IdeaKind; label: string }[] = [
  { kind: 'line', label: 'Line' },
  { kind: 'hook', label: 'Hook' },
  { kind: 'scene', label: 'Scene' },
  { kind: 'twist', label: 'Twist' },
  { kind: 'image', label: 'Image' },
  { kind: 'post', label: 'Post' },
  { kind: 'article', label: 'Article' },
];
// Post and Article ideas are a whole new piece: they start a project instead of landing in one.
// Article ideas start a project. Post ideas become a post in a channel (spec 16).
const STARTS: Partial<Record<IdeaKind, 'short_post' | 'article'>> = { post: 'short_post', article: 'article' };
const startProject = (idea: Idea) =>
  router.push({ pathname: '/project/new', params: { type: STARTS[idea.kind ?? 'line'] ?? 'novel', describe: idea.body, idea: idea.id } });
const actionLabel = (idea: Idea) => (idea.kind === 'post' ? 'Write a post' : idea.kind && STARTS[idea.kind] ? 'Start a project' : 'Find a spot');
const kindLabel = (k: IdeaKind) => KINDS.find((x) => x.kind === k)?.label ?? k;

type Filter = { type: 'all' } | { type: 'kind'; kind: IdeaKind } | { type: 'project'; id: string | null };
type Panel =
  | { mode: 'menu'; idea: Idea }
  | { mode: 'edit'; idea: Idea; body: string }
  | { mode: 'move'; idea: Idea }
  | { mode: 'delete'; idea: Idea }
  | { mode: 'pick'; idea: Idea }
  | { mode: 'channel'; idea: Idea }
  | { mode: 'spots'; idea: Idea; projectId: string; spots: IdeaSpot[] | null; error?: string };

export default function Ideas() {
  const [ideas, setIdeas] = useState<Idea[] | null>(null);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [labels, setLabels] = useState<Map<string, string>>(new Map());
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [kind, setKind] = useState<IdeaKind | null>(null);
  const [filter, setFilter] = useState<Filter>({ type: 'all' });
  const [showArchived, setShowArchived] = useState(false);
  const [panel, setPanel] = useState<Panel | null>(null);

  const load = useCallback(() => {
    Promise.all([listIdeas(), listProjects()])
      .then(async ([i, p]) => {
        const sectionIds = [...new Set(i.flatMap((x) => x.uses.map((u) => u.section_id)))];
        const m = new Map<string, string>();
        if (sectionIds.length && supabase) {
          const { data } = await supabase.from('sections').select('id, label').in('id', sectionIds);
          for (const s of (data ?? []) as { id: string; label: string }[]) m.set(s.id, s.label);
        }
        setIdeas(i);
        setProjects(p);
        setLabels(m);
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'Could not load ideas.'));
  }, []);
  useFocusEffect(load);

  async function save(fn: () => Promise<void>) {
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save.');
      load();
    }
  }
  const patch = (id: string, change: Partial<Idea>) => setIdeas((xs) => (xs ?? []).map((x) => (x.id === id ? { ...x, ...change } : x)));

  function capture() {
    const body = draft.trim();
    if (!body) return;
    setDraft('');
    const k = kind;
    setKind(null);
    save(async () => {
      const idea = await addIdea(body, k, null);
      setIdeas((xs) => [idea, ...(xs ?? [])]);
    });
  }

  function act(idea: Idea) {
    if (idea.kind === 'post') return setPanel({ mode: 'channel', idea });
    if (idea.kind && STARTS[idea.kind]) return startProject(idea);
    return idea.project_id ? lookForSpots(idea, idea.project_id) : setPanel({ mode: 'pick', idea });
  }

  async function writePost(idea: Idea, channelId: string) {
    setPanel(null);
    try {
      const section = await addPost(channelId, idea.body);
      patch(idea.id, { project_id: channelId });
      await updateIdea(idea.id, { project_id: channelId });
      router.push({ pathname: '/project/[id]', params: { id: channelId, section, hook: '1' } });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not add the post.');
    }
  }

  async function lookForSpots(idea: Idea, projectId: string) {
    setPanel({ mode: 'spots', idea, projectId, spots: null });
    if (idea.project_id !== projectId) {
      patch(idea.id, { project_id: projectId });
      updateIdea(idea.id, { project_id: projectId }).catch(() => {});
    }
    try {
      const spots = await findSpots(idea.id, projectId);
      setPanel({ mode: 'spots', idea, projectId, spots });
    } catch (e) {
      setPanel({ mode: 'spots', idea, projectId, spots: [], error: e instanceof Error ? e.message : 'Could not look for spots.' });
    }
  }

  if (!ideas) {
    return (
      <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
        {error ? (
          <StateView title="Could not load ideas." body={error}>
            <Button label="Try again" onPress={load} />
          </StateView>
        ) : (
          <StateView loading body="Loading ideas…" />
        )}
      </SafeAreaView>
    );
  }

  const projectTitle = (id: string | null) => projects.find((p) => p.id === id)?.title ?? null;
  const open = ideas.filter((i) => !i.archived);
  const archived = ideas.filter((i) => i.archived);
  const kindsInUse = KINDS.filter((k) => open.some((i) => i.kind === k.kind));
  const projectsInUse = projects.filter((p) => open.some((i) => i.project_id === p.id));
  const matches = (i: Idea) =>
    filter.type === 'all' || (filter.type === 'kind' ? i.kind === filter.kind : i.project_id === filter.id);
  const shown = [...open.filter(matches), ...(showArchived ? archived.filter(matches) : [])];
  const isOn = (f: Filter) => JSON.stringify(f) === JSON.stringify(filter);

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      {error ? <ErrorBanner text={error} onClose={() => setError(null)} /> : null}
      <FlatList
        data={shown}
        keyExtractor={(i) => i.id}
        contentContainerStyle={styles.column}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          <View style={{ gap: space.lg }}>
            <Text style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={displayScale}>
              Ideas
            </Text>
            <View style={styles.capture}>
              <View style={styles.captureRow}>
                <TextInput
                  aria-label="New idea"
                  value={draft}
                  onChangeText={setDraft}
                  placeholder="A line, a scene, a twist…"
                  placeholderTextColor={colors.muted}
                  multiline
                  maxLength={4000}
                  style={styles.input}
                  onKeyPress={(e) => {
                    const ev = e.nativeEvent as { key: string; shiftKey?: boolean };
                    if (Platform.OS === 'web' && ev.key === 'Enter' && !ev.shiftKey) {
                      e.preventDefault();
                      capture();
                    }
                  }}
                />
                <MicButton value={draft} onChange={setDraft} />
              </View>
              <View style={styles.row}>
                {KINDS.map((k) => (
                  <Chip key={k.kind} label={k.label} selected={kind === k.kind} onPress={() => setKind((c) => (c === k.kind ? null : k.kind))} />
                ))}
                <Button label="Save idea" kind="primary" disabled={!draft.trim()} onPress={capture} style={{ marginLeft: 'auto' }} />
              </View>
            </View>
            {open.length ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
                <Chip label="All" selected={isOn({ type: 'all' })} onPress={() => setFilter({ type: 'all' })} />
                {kindsInUse.map((k) => (
                  <Chip key={k.kind} label={k.label} selected={isOn({ type: 'kind', kind: k.kind })} onPress={() => setFilter({ type: 'kind', kind: k.kind })} />
                ))}
                {projectsInUse.map((p) => (
                  <Chip key={p.id} label={p.title} selected={isOn({ type: 'project', id: p.id })} onPress={() => setFilter({ type: 'project', id: p.id })} />
                ))}
                {open.some((i) => !i.project_id) && projectsInUse.length ? (
                  <Chip label="No project" selected={isOn({ type: 'project', id: null })} onPress={() => setFilter({ type: 'project', id: null })} />
                ) : null}
              </ScrollView>
            ) : null}
          </View>
        }
        renderItem={({ item }) => (
          <View style={[styles.card, item.archived && styles.archived]}>
            <View style={styles.cardTop}>
              <Text style={styles.body} selectable>
                {item.body}
              </Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Idea options" onPress={() => setPanel({ mode: 'menu', idea: item })} hitSlop={8} style={styles.more}>
                <Icon name={icons.more} size={20} color={colors.muted} />
              </Pressable>
            </View>
            <View style={styles.row}>
              {item.kind ? <Text style={styles.tag}>{kindLabel(item.kind)}</Text> : null}
              {projectTitle(item.project_id) ? <Text style={styles.tag}>{projectTitle(item.project_id)}</Text> : null}
              {item.archived ? <Text style={styles.tag}>Archived</Text> : null}
              <Text style={styles.date}>{new Date(item.created_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</Text>
            </View>
            {item.uses.map((u) => (
              <Pressable
                key={u.revision_id}
                accessibilityRole="link"
                onPress={() => router.push({ pathname: '/project/[id]', params: { id: u.project_id, section: u.section_id, focus: u.first_paragraph ?? '' } })}
                style={styles.use}>
                <Text style={styles.useText}>
                  Used in {labels.get(u.section_id) ?? 'a section'}
                  {projectTitle(u.project_id) && u.project_id !== item.project_id ? ` · ${projectTitle(u.project_id)}` : ''}
                </Text>
              </Pressable>
            ))}
            {!item.archived ? (
              <Button
                label={actionLabel(item)}
                kind="plain"
                onPress={() => act(item)}
                style={{ alignSelf: 'flex-start' }}
              />
            ) : null}
          </View>
        )}
        ListFooterComponent={
          archived.length ? (
            <Pressable accessibilityRole="button" accessibilityState={{ expanded: showArchived }} onPress={() => setShowArchived((v) => !v)} style={styles.archToggle}>
              <Text style={styles.archText}>{showArchived ? 'Hide archived' : `Archived (${archived.length})`}</Text>
            </Pressable>
          ) : undefined
        }
      />

      <Dialog visible={panel !== null} title={panelTitle(panel)} onClose={() => setPanel(null)}>
        {panel?.mode === 'menu' ? (
          <>
            {!panel.idea.archived ? (
              panel.idea.kind && STARTS[panel.idea.kind] ? (
                <Button
                  label={actionLabel(panel.idea)}
                  kind="primary"
                  onPress={() => {
                    setPanel(null);
                    act(panel.idea);
                  }}
                />
              ) : (
                <Button label="Find a spot" kind="primary" onPress={() => (panel.idea.project_id ? lookForSpots(panel.idea, panel.idea.project_id) : setPanel({ mode: 'pick', idea: panel.idea }))} />
              )
            ) : null}
            <Button label="Edit" onPress={() => setPanel({ mode: 'edit', idea: panel.idea, body: panel.idea.body })} />
            <Button label="Move to project" onPress={() => setPanel({ mode: 'move', idea: panel.idea })} />
            <Button
              label={panel.idea.archived ? 'Unarchive' : 'Archive'}
              onPress={() => {
                const archivedNow = !panel.idea.archived;
                setPanel(null);
                save(async () => {
                  patch(panel.idea.id, { archived: archivedNow });
                  await updateIdea(panel.idea.id, { archived: archivedNow });
                });
              }}
            />
            <Button label="Delete" kind="danger" onPress={() => setPanel({ mode: 'delete', idea: panel.idea })} />
          </>
        ) : panel?.mode === 'edit' ? (
          <>
            <Field label="Idea" value={panel.body} onChangeText={(body) => setPanel({ ...panel, body })} multiline autoFocus maxLength={4000} style={{ minHeight: 96 }} />
            <View style={styles.row}>
              {KINDS.map((k) => (
                <Chip
                  key={k.kind}
                  label={k.label}
                  selected={panel.idea.kind === k.kind}
                  onPress={() => {
                    const next = panel.idea.kind === k.kind ? null : k.kind;
                    setPanel({ ...panel, idea: { ...panel.idea, kind: next } });
                  }}
                />
              ))}
            </View>
            <Button
              label="Save"
              kind="primary"
              disabled={!panel.body.trim()}
              onPress={() => {
                const { idea, body } = panel;
                setPanel(null);
                save(async () => {
                  patch(idea.id, { body: body.trim(), kind: idea.kind });
                  await updateIdea(idea.id, { body: body.trim(), kind: idea.kind });
                });
              }}
            />
          </>
        ) : panel?.mode === 'channel' ? (
          <ScrollView style={{ maxHeight: 360 }} contentContainerStyle={{ gap: space.xs }}>
            {projects
              .filter((p) => p.type === 'short_post')
              .map((p) => (
                <Button key={p.id} label={p.title} onPress={() => writePost(panel.idea, p.id)} />
              ))}
            <Button
              label="New channel"
              kind="primary"
              onPress={() => {
                const idea = panel.idea;
                setPanel(null);
                startProject(idea);
              }}
            />
          </ScrollView>
        ) : panel?.mode === 'move' || panel?.mode === 'pick' ? (
          <ScrollView style={{ maxHeight: 360 }} contentContainerStyle={{ gap: space.xs }}>
            {panel.mode === 'move' ? (
              <Button
                label="No project"
                onPress={() => {
                  const id = panel.idea.id;
                  setPanel(null);
                  save(async () => {
                    patch(id, { project_id: null });
                    await updateIdea(id, { project_id: null });
                  });
                }}
              />
            ) : null}
            {projects.map((p) => (
              <Button
                key={p.id}
                label={p.title}
                onPress={() => {
                  if (panel.mode === 'pick') {
                    lookForSpots(panel.idea, p.id);
                    return;
                  }
                  const id = panel.idea.id;
                  setPanel(null);
                  save(async () => {
                    patch(id, { project_id: p.id });
                    await updateIdea(id, { project_id: p.id });
                  });
                }}
              />
            ))}
          </ScrollView>
        ) : panel?.mode === 'delete' ? (
          <>
            <Text style={styles.warn}>The idea is deleted. Text it already placed stays in the manuscript. This can’t be undone.</Text>
            <Button
              label="Delete idea"
              kind="danger"
              onPress={() => {
                const id = panel.idea.id;
                setPanel(null);
                save(async () => {
                  setIdeas((xs) => (xs ?? []).filter((x) => x.id !== id));
                  await deleteIdea(id);
                });
              }}
            />
          </>
        ) : panel?.mode === 'spots' ? (
          <>
            <Text style={styles.quote} numberOfLines={3}>
              {panel.idea.body}
            </Text>
            {panel.spots === null ? (
              <View style={styles.row}>
                <Thinking label={`Reading ${projectTitle(panel.projectId) ?? 'the project'}…`} />
              </View>
            ) : panel.error ? (
              <Text style={styles.warn}>{panel.error}</Text>
            ) : !panel.spots.length ? (
              <Text style={styles.meta}>No spots found. The project may have no prose yet.</Text>
            ) : (
              panel.spots.map((s) => (
                <Pressable
                  key={s.insert_after}
                  accessibilityRole="button"
                  onPress={() => {
                    const { idea, projectId } = panel;
                    setPanel(null);
                    router.push({ pathname: '/project/[id]', params: { id: projectId, section: s.section_id, place: idea.id, after: s.insert_after } });
                  }}
                  style={styles.spot}>
                  <Text style={styles.spotTitle}>
                    {s.section_label} · {s.where}
                  </Text>
                  <Text style={styles.meta}>{s.reason}</Text>
                </Pressable>
              ))
            )}
          </>
        ) : null}
        <Button label="Cancel" onPress={() => setPanel(null)} />
      </Dialog>
    </SafeAreaView>
  );
}

function panelTitle(p: Panel | null) {
  if (!p) return '';
  return {
    menu: 'Idea',
    edit: 'Edit idea',
    move: 'Move to project',
    pick: 'Which project?',
    channel: 'Which channel?',
    delete: 'Delete this idea?',
    spots: 'Where it could go',
  }[p.mode];
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.paper },
  column: { width: '100%', maxWidth: 680, alignSelf: 'center', padding: space.xl, paddingBottom: space.huge, gap: space.md },
  title: { fontFamily: fonts.serifBold, fontSize: 28, color: colors.ink },
  capture: { gap: space.sm, padding: space.md, borderRadius: radius.card, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface },
  captureRow: { flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' },
  input: {
    flex: 1,
    minHeight: 64,
    maxHeight: 180,
    padding: space.md,
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    backgroundColor: colors.paper,
    fontFamily: fonts.serif,
    fontSize: 17,
    lineHeight: 25,
    color: colors.ink,
    textAlignVertical: 'top',
  },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm },
  card: { gap: space.sm, padding: space.lg, borderRadius: radius.card, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface },
  archived: { opacity: 0.6 },
  cardTop: { flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' },
  body: { flex: 1, fontFamily: fonts.serif, fontSize: 17, lineHeight: 26, color: colors.ink },
  more: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  tag: {
    paddingHorizontal: space.sm,
    paddingVertical: 2,
    borderRadius: radius.chip,
    overflow: 'hidden',
    backgroundColor: colors.sunk,
    fontFamily: fonts.sansMedium,
    fontSize: 12,
    color: colors.ink2,
  },
  date: { fontFamily: fonts.sans, fontSize: 12, color: colors.muted },
  use: { alignSelf: 'flex-start', minHeight: 32, justifyContent: 'center' },
  useText: { fontFamily: fonts.sansMedium, fontSize: 13, color: colors.accent, textDecorationLine: 'underline' },
  archToggle: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center' },
  archText: { fontFamily: fonts.sansMedium, fontSize: 14, color: colors.muted },
  warn: { fontFamily: fonts.sans, fontSize: 15, lineHeight: 21, color: colors.ink2 },
  meta: { fontFamily: fonts.sans, fontSize: 14, lineHeight: 20, color: colors.muted },
  quote: { fontFamily: fonts.serif, fontSize: 16, lineHeight: 24, color: colors.ink2 },
  spot: { gap: 2, padding: space.md, borderRadius: radius.control, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.paper },
  spotTitle: { fontFamily: fonts.sansMedium, fontSize: 15, color: colors.ink },
});
