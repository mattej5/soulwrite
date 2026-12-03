import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, Chip, Dialog, ErrorBanner, Field, Icon, icons } from '@/components/ui';
import { Wordmark } from '@/components/wordmark';
import { deleteProject, listProjects, projectStatus, renameProject, type ProjectSummary } from '@/lib/projects';
import { templates } from '@/lib/templates';
import { breakpoints, colors, fonts, minTouch, radius, space, displayScale } from '@/lib/theme';

type Filter = 'all' | 'long' | 'short';
const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'long', label: 'Long form' },
  { key: 'short', label: 'Short form' },
];

export default function Projects() {
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [error, setError] = useState<string | null>(null);
  const [menuFor, setMenuFor] = useState<ProjectSummary | null>(null);
  const [mode, setMode] = useState<'menu' | 'rename' | 'delete'>('menu');
  const [title, setTitle] = useState('');
  const columns = useWindowDimensions().width >= breakpoints.wide ? 2 : 1;

  const load = useCallback(() => {
    listProjects()
      .then(setProjects)
      .catch((e) => setError(e.message));
  }, []);
  useFocusEffect(load);

  const shown = (projects ?? []).filter((p) => (filter === 'all' ? true : filter === 'short' ? p.type === 'short_post' : p.type !== 'short_post'));

  const openMenu = (p: ProjectSummary) => {
    setMenuFor(p);
    setMode('menu');
    setTitle(p.title);
  };
  const close = () => setMenuFor(null);

  async function run(fn: () => Promise<void>) {
    close();
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.');
    }
    load();
  }

  const newProject = () => router.push('/project/new');
  const emptyText = filter === 'all' ? 'No projects yet.' : filter === 'short' ? 'No short form projects.' : 'No long form projects.';

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      {error ? <ErrorBanner text={error} onClose={() => setError(null)} /> : null}
      <View style={[styles.column, columns === 2 && styles.columnWide]}>
        <View style={{ marginBottom: -space.md }}>
          <Wordmark size={26} />
        </View>
        <View style={styles.header}>
          <Text style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={displayScale}>
            Projects
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="New project"
            onPress={newProject}
            style={({ pressed }) => [styles.newButton, pressed && { opacity: 0.8 }]}>
            <Icon name={icons.add} size={18} color={colors.paper} />
            <Text style={styles.newText}>New</Text>
          </Pressable>
        </View>
        <View style={styles.filters}>
          {FILTERS.map((f) => (
            <Chip key={f.key} label={f.label} selected={filter === f.key} onPress={() => setFilter(f.key)} />
          ))}
        </View>

        {projects === null ? (
          error ? (
            <View style={styles.empty}>
              <Text style={styles.emptyTitle}>Could not load projects.</Text>
              <Button
                label="Try again"
                onPress={() => {
                  setError(null);
                  load();
                }}
                style={styles.emptyButton}
              />
            </View>
          ) : (
            <View style={{ gap: space.md }} accessibilityLabel="Loading projects">
              {[0, 1, 2].map((i) => (
                <View key={i} style={[styles.card, styles.skeletonCard]}>
                  <View style={[styles.bar, { width: 90, height: 10 }]} />
                  <View style={[styles.bar, { width: '60%', height: 18 }]} />
                  <View style={[styles.bar, { width: '45%', height: 12 }]} />
                </View>
              ))}
            </View>
          )
        ) : shown.length === 0 ? (
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>{emptyText}</Text>
            <Button label="New project" kind="primary" onPress={newProject} style={styles.emptyButton} />
          </View>
        ) : (
          <FlatList
            key={columns}
            data={shown}
            numColumns={columns}
            keyExtractor={(p) => p.id}
            columnWrapperStyle={columns === 2 ? { gap: space.md } : undefined}
            contentContainerStyle={{ gap: space.md, paddingBottom: space.huge }}
            renderItem={({ item }) => (
              <Pressable
                accessibilityRole="link"
                accessibilityHint="Long-press for Rename and Delete"
                onPress={() => router.push(`/project/${item.id}`)}
                onLongPress={() => openMenu(item)}
                style={({ pressed }) => [styles.card, columns === 2 && { flex: 1 }, pressed && styles.cardPressed]}>
                <View style={{ flex: 1, gap: space.sm }}>
                  <Text style={styles.type}>{templates[item.type].label}</Text>
                  <Text style={styles.cardTitle} numberOfLines={2}>
                    {item.title}
                  </Text>
                  <Text style={styles.status}>{projectStatus(item).meta}</Text>
                  {projectStatus(item).chips.length ? (
                    <View style={styles.chips}>
                      {projectStatus(item).chips.map((c) => (
                        <Text key={c.label} style={[styles.statusChip, c.level === 'act' ? styles.chipAct : styles.chipWatch]}>
                          {c.label}
                        </Text>
                      ))}
                    </View>
                  ) : null}
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Options for ${item.title}`}
                  onPress={() => openMenu(item)}
                  style={({ pressed }) => [styles.more, pressed && { backgroundColor: colors.sunk }]}>
                  <Icon name={icons.more} color={colors.muted} />
                </Pressable>
              </Pressable>
            )}
          />
        )}
      </View>

      <Dialog
        visible={Boolean(menuFor)}
        title={mode === 'delete' ? `Delete "${menuFor?.title}"?` : mode === 'rename' ? 'Rename project' : (menuFor?.title ?? '')}
        onClose={close}>
        {mode === 'menu' ? (
          <>
            <Button label="Rename" onPress={() => setMode('rename')} />
            <Button label="Delete" onPress={() => setMode('delete')} />
            <Button label="Cancel" kind="plain" onPress={close} />
          </>
        ) : mode === 'rename' ? (
          <>
            <Field label="Title" value={title} onChangeText={setTitle} autoFocus maxLength={200} />
            <Button label="Save" kind="primary" disabled={!title.trim()} onPress={() => menuFor && run(() => renameProject(menuFor.id, title))} />
            <Button label="Cancel" kind="plain" onPress={close} />
          </>
        ) : (
          <>
            <Text style={styles.warn}>This deletes every section, paragraph and bible card in it. It can’t be undone.</Text>
            <Button label="Delete project" kind="danger" onPress={() => menuFor && run(() => deleteProject(menuFor.id))} />
            <Button label="Cancel" onPress={close} />
          </>
        )}
      </Dialog>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: space.sm },
  statusChip: {
    paddingHorizontal: space.md,
    paddingVertical: 3,
    borderRadius: radius.chip,
    borderWidth: 1,
    overflow: 'hidden',
    fontFamily: fonts.sansMedium,
    fontSize: 13,
  },
  chipAct: { backgroundColor: colors.accent, borderColor: colors.accent, color: colors.surface },
  chipWatch: { backgroundColor: colors.surface, borderColor: colors.glowRing, color: colors.accentDeep },
  safe: { flex: 1, backgroundColor: colors.paper },
  column: {
    flex: 1,
    width: '100%',
    maxWidth: 760,
    alignSelf: 'center',
    paddingHorizontal: space.xl,
    gap: space.xl,
  },
  columnWide: { maxWidth: 1040 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: space.xxl,
  },
  title: { fontFamily: fonts.serifBold, fontSize: 32, color: colors.ink },
  newButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: minTouch,
    paddingHorizontal: space.lg,
    borderRadius: radius.chip,
    backgroundColor: colors.ink,
  },
  newText: { fontFamily: fonts.sansBold, fontSize: 15, color: colors.paper },
  filters: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.sm,
    marginTop: -space.xs,
  },
  empty: {
    alignItems: 'flex-start',
    gap: space.sm,
    padding: space.xxl,
    borderRadius: radius.card,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.lineStrong,
  },
  emptyTitle: { fontFamily: fonts.serifBold, fontSize: 21, color: colors.ink },
  emptyText: {
    fontFamily: fonts.sans,
    fontSize: 15,
    lineHeight: 22,
    color: colors.muted,
    maxWidth: 440,
  },
  emptyButton: { marginTop: space.md },
  card: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.line,
    paddingVertical: 18,
    paddingLeft: 18,
    paddingRight: space.sm,
    gap: space.sm,
  },
  cardPressed: {
    backgroundColor: colors.paper,
    borderColor: colors.lineStrong,
  },
  skeletonCard: { flexDirection: 'column', gap: space.md, paddingRight: 18 },
  bar: { borderRadius: 6, backgroundColor: colors.sunk },
  type: {
    fontFamily: fonts.sansBold,
    fontSize: 12,
    color: colors.accent,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  cardTitle: {
    fontFamily: fonts.serifBold,
    fontSize: 21,
    lineHeight: 28,
    color: colors.ink,
  },
  status: {
    fontFamily: fonts.sans,
    fontSize: 14,
    lineHeight: 20,
    color: colors.muted,
  },
  more: {
    width: minTouch,
    height: minTouch,
    borderRadius: radius.chip,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: -space.sm,
  },
  warn: {
    fontFamily: fonts.sans,
    fontSize: 15,
    lineHeight: 22,
    color: colors.ink2,
  },
});
