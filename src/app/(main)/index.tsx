import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, Chip, Dialog, ErrorBanner, Field } from '@/components/ui';
import { deleteProject, listProjects, renameProject, statusLine, type ProjectSummary } from '@/lib/projects';
import { templates } from '@/lib/templates';
import { colors, fonts, radius, space } from '@/lib/theme';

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

  const load = useCallback(() => {
    listProjects()
      .then(setProjects)
      .catch((e) => setError(e.message));
  }, []);
  useFocusEffect(load);

  const shown = (projects ?? []).filter((p) =>
    filter === 'all' ? true : filter === 'short' ? p.type === 'short_post' : p.type !== 'short_post',
  );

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

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      {error ? <ErrorBanner text={error} onClose={() => setError(null)} /> : null}
      <View style={styles.column}>
        <View style={styles.header}>
          <Text style={styles.title} accessibilityRole="header">
            Projects
          </Text>
          <Button label="New" kind="primary" onPress={() => router.push('/project/new')} />
        </View>
        <View style={styles.filters}>
          {FILTERS.map((f) => (
            <Chip key={f.key} label={f.label} selected={filter === f.key} onPress={() => setFilter(f.key)} />
          ))}
        </View>

        {projects === null ? (
          <ActivityIndicator color={colors.ink} style={{ marginTop: space.huge }} />
        ) : shown.length === 0 ? (
          <View style={styles.empty}>
            <Text style={styles.emptyText}>No projects yet.</Text>
            <Button label="New" kind="primary" onPress={() => router.push('/project/new')} />
          </View>
        ) : (
          <FlatList
            data={shown}
            keyExtractor={(p) => p.id}
            contentContainerStyle={{ gap: space.md, paddingBottom: space.huge }}
            renderItem={({ item }) => (
              <Pressable
                accessibilityRole="link"
                accessibilityHint="Long-press for Rename and Delete"
                onPress={() => router.push(`/project/${item.id}`)}
                onLongPress={() => openMenu(item)}
                style={({ pressed }) => [styles.card, pressed && { opacity: 0.85 }]}>
                <View style={{ flex: 1, gap: space.xs }}>
                  <Text style={styles.type}>{templates[item.type].label}</Text>
                  <Text style={styles.cardTitle}>{item.title}</Text>
                  <Text style={styles.status}>{statusLine(item)}</Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Options for ${item.title}`}
                  onPress={() => openMenu(item)}
                  style={styles.more}>
                  <Text style={styles.moreText}>⋯</Text>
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
          </>
        ) : mode === 'rename' ? (
          <>
            <Field label="Title" value={title} onChangeText={setTitle} autoFocus maxLength={200} />
            <Button
              label="Save"
              kind="primary"
              disabled={!title.trim()}
              onPress={() => menuFor && run(() => renameProject(menuFor.id, title))}
            />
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
  safe: { flex: 1, backgroundColor: colors.paper },
  column: { flex: 1, width: '100%', maxWidth: 760, alignSelf: 'center', paddingHorizontal: space.xl, gap: space.lg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: space.xl },
  title: { fontFamily: fonts.serifBold, fontSize: 30, color: colors.ink },
  filters: { flexDirection: 'row', gap: space.sm },
  empty: { alignItems: 'flex-start', gap: space.lg, marginTop: space.xxl },
  emptyText: { fontFamily: fonts.sans, fontSize: 16, color: colors.muted },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.line,
    padding: space.lg,
    gap: space.md,
  },
  type: { fontFamily: fonts.sansMedium, fontSize: 12, color: colors.accent, textTransform: 'uppercase', letterSpacing: 0.6 },
  cardTitle: { fontFamily: fonts.serifBold, fontSize: 20, color: colors.ink },
  status: { fontFamily: fonts.sans, fontSize: 14, color: colors.muted },
  more: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  moreText: { fontSize: 22, color: colors.muted },
  warn: { fontFamily: fonts.sans, fontSize: 15, lineHeight: 21, color: colors.ink2 },
});
