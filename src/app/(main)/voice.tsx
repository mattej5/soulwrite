import { useFocusEffect } from 'expo-router';
import { useCallback, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, Chip, Dialog, ErrorBanner, Field, Icon, StateView, icons } from '@/components/ui';
import { listProjects, type ProjectSummary } from '@/lib/projects';
import { colors, fonts, radius, space } from '@/lib/theme';
import { addSample, createOverride, deleteProfile, deleteSample, loadProfiles, updateProfile, wordCount, type Profile } from '@/lib/voice';

const SAMPLE_MAX = 20000;

export default function Voice() {
  const [profiles, setProfiles] = useState<Profile[] | null>(null);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'sample' | 'override' | 'deleteOverride' | null>(null);
  const [newRule, setNewRule] = useState('');
  const [newWord, setNewWord] = useState('');
  const [sampleTitle, setSampleTitle] = useState('');
  const [sampleBody, setSampleBody] = useState('');

  const load = useCallback(() => {
    Promise.all([loadProfiles(), listProjects()])
      .then(([p, pr]) => {
        setProfiles(p);
        setProjects(pr);
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'Could not load your voice.'));
  }, []);
  useFocusEffect(load);

  if (!profiles) {
    return (
      <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
        {error ? (
          <StateView title="Could not load your voice." body={error}>
            <Button label="Try again" onPress={load} />
          </StateView>
        ) : (
          <StateView loading body="Loading your voice…" />
        )}
      </SafeAreaView>
    );
  }

  const base = profiles.find((p) => p.project_id === null) ?? null;
  const profile = profiles.find((p) => p.id === selectedId) ?? base;

  if (!profile) {
    return (
      <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
        <StateView title="No voice profile yet." body="It is created the first time you sign in. Sign out and back in to create it." />
      </SafeAreaView>
    );
  }

  const title = (p: Profile) => (p.project_id ? (projects.find((x) => x.id === p.project_id)?.title ?? p.name) : 'Default');
  const withoutOverride = projects.filter((x) => !profiles.some((p) => p.project_id === x.id));
  const patch = (id: string, change: Partial<Profile>) => setProfiles((ps) => (ps ?? []).map((p) => (p.id === id ? { ...p, ...change } : p)));

  // Local state first, then the database; a failure shows the error and reloads.
  async function save(fn: () => Promise<void>) {
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save.');
      load();
    }
  }
  const setField = (change: Partial<Pick<Profile, 'rules' | 'banned_words' | 'notes'>>) =>
    save(async () => {
      patch(profile.id, change);
      await updateProfile(profile.id, change);
    });

  const addRule = () => {
    if (!newRule.trim()) return;
    setField({ rules: [...profile.rules, { text: newRule.trim(), on: true }] });
    setNewRule('');
  };
  const addWord = () => {
    const w = newWord.trim().toLowerCase();
    if (w && !profile.banned_words.includes(w)) setField({ banned_words: [...profile.banned_words, w] });
    setNewWord('');
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      {error ? <ErrorBanner text={error} onClose={() => setError(null)} /> : null}
      <ScrollView contentContainerStyle={styles.column} keyboardShouldPersistTaps="handled">
        <Text style={styles.title} accessibilityRole="header">
          Your voice
        </Text>
        <Text style={styles.lead}>The AI reads these rules, words and samples before it writes for you.</Text>

        <View style={styles.profiles}>
          {profiles.map((p) => (
            <Chip key={p.id} label={title(p)} selected={p.id === profile.id} onPress={() => setSelectedId(p.id)} />
          ))}
          {withoutOverride.length && base ? <Chip label="+ Project override" onPress={() => setDialog('override')} /> : null}
        </View>
        {profile.project_id ? (
          <Text style={styles.meta}>Used only in this project. Changes here leave the default alone.</Text>
        ) : profiles.length > 1 ? (
          <Text style={styles.meta}>Used in every project without its own override.</Text>
        ) : null}

        <Section label="Rules">
          {profile.rules.map((r, i) => (
            <View key={`${i}-${r.text}`} style={styles.ruleRow}>
              <Text style={[styles.ruleText, !r.on && styles.off]}>{r.text}</Text>
              <Switch
                accessibilityLabel={r.text}
                value={r.on}
                onValueChange={(on) => setField({ rules: profile.rules.map((x, k) => (k === i ? { ...x, on } : x)) })}
                trackColor={{ true: colors.ink, false: colors.lineStrong }}
                thumbColor={colors.surface}
                {...({ activeThumbColor: colors.surface } as object)}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove rule: ${r.text}`}
                onPress={() => setField({ rules: profile.rules.filter((_, k) => k !== i) })}
                hitSlop={8}>
                <Icon name={icons.close} size={18} color={colors.muted} />
              </Pressable>
            </View>
          ))}
          <View style={styles.addRow}>
            <TextInput
              aria-label="New rule"
              value={newRule}
              onChangeText={setNewRule}
              placeholder="Add a rule"
              placeholderTextColor={colors.muted}
              style={styles.input}
              maxLength={300}
              onSubmitEditing={addRule}
            />
            <Button label="Add" disabled={!newRule.trim()} onPress={addRule} />
          </View>
        </Section>

        <Section label="Banned words">
          <View style={styles.words}>
            {profile.banned_words.map((w) => (
              <Pressable
                key={w}
                accessibilityRole="button"
                accessibilityLabel={`Remove ${w}`}
                onPress={() => setField({ banned_words: profile.banned_words.filter((x) => x !== w) })}
                style={styles.word}>
                <Text style={styles.wordText}>{w}</Text>
                <Icon name={icons.close} size={14} color={colors.muted} />
              </Pressable>
            ))}
            {!profile.banned_words.length ? <Text style={styles.meta}>None yet.</Text> : null}
          </View>
          <View style={styles.addRow}>
            <TextInput
              aria-label="New banned word"
              value={newWord}
              onChangeText={setNewWord}
              placeholder="Add a word or phrase"
              placeholderTextColor={colors.muted}
              style={styles.input}
              maxLength={60}
              autoCapitalize="none"
              onSubmitEditing={addWord}
            />
            <Button label="Add" disabled={!newWord.trim()} onPress={addWord} />
          </View>
        </Section>

        <Section label="Notes">
          <Notes key={profile.id} value={profile.notes} onSave={(notes) => setField({ notes })} />
        </Section>

        <Section label="Samples of your writing">
          <Text style={styles.meta}>The AI reads up to 3 samples, about 1,800 words in total.</Text>
          {profile.voice_samples.map((s) => (
            <View key={s.id} style={styles.sample}>
              <View style={{ flex: 1 }}>
                <Text style={styles.sampleTitle}>{s.title}</Text>
                <Text style={styles.meta}>{wordCount(s.body).toLocaleString()} words</Text>
              </View>
              <Button
                label="Delete"
                kind="plain"
                onPress={() =>
                  save(async () => {
                    patch(profile.id, { voice_samples: profile.voice_samples.filter((x) => x.id !== s.id) });
                    await deleteSample(s.id);
                  })
                }
              />
            </View>
          ))}
          <Button label="Paste a sample" onPress={() => setDialog('sample')} />
        </Section>

        {profile.project_id ? (
          <Button label="Delete this override" kind="danger" onPress={() => setDialog('deleteOverride')} style={{ alignSelf: 'flex-start' }} />
        ) : null}
      </ScrollView>

      <Dialog visible={dialog === 'sample'} title="Paste a sample" onClose={() => setDialog(null)}>
        <Field label="Title" value={sampleTitle} onChangeText={setSampleTitle} maxLength={200} autoFocus />
        <Field
          label={`Text (${sampleBody.length.toLocaleString()} of ${SAMPLE_MAX.toLocaleString()} characters)`}
          value={sampleBody}
          onChangeText={setSampleBody}
          multiline
          maxLength={SAMPLE_MAX}
          style={{ minHeight: 180, maxHeight: 320 }}
        />
        <Button
          label="Save sample"
          kind="primary"
          disabled={!sampleTitle.trim() || !sampleBody.trim()}
          onPress={() => {
            const [t, b] = [sampleTitle, sampleBody];
            setDialog(null);
            setSampleTitle('');
            setSampleBody('');
            save(async () => {
              const s = await addSample(profile.id, t, b);
              patch(profile.id, { voice_samples: [...profile.voice_samples, s] });
            });
          }}
        />
        <Button label="Cancel" onPress={() => setDialog(null)} />
      </Dialog>

      <Dialog visible={dialog === 'override'} title="Override for a project" onClose={() => setDialog(null)}>
        <Text style={styles.meta}>The override starts as a copy of your default voice.</Text>
        <ScrollView style={{ maxHeight: 320 }} contentContainerStyle={{ gap: space.xs }}>
          {withoutOverride.map((x) => (
            <Button
              key={x.id}
              label={x.title}
              onPress={() => {
                setDialog(null);
                if (base)
                  save(async () => {
                    const p = await createOverride(base, x.id, x.title);
                    setProfiles((ps) => [...(ps ?? []), p]);
                    setSelectedId(p.id);
                  });
              }}
            />
          ))}
        </ScrollView>
        <Button label="Cancel" onPress={() => setDialog(null)} />
      </Dialog>

      <Dialog visible={dialog === 'deleteOverride'} title={`Delete the override for "${title(profile)}"?`} onClose={() => setDialog(null)}>
        <Text style={styles.meta}>The project goes back to your default voice. The override’s samples are deleted. This can’t be undone.</Text>
        <Button
          label="Delete override"
          kind="danger"
          onPress={() => {
            const id = profile.id;
            setDialog(null);
            setSelectedId(null);
            save(async () => {
              setProfiles((ps) => (ps ?? []).filter((p) => p.id !== id));
              await deleteProfile(id);
            });
          }}
        />
        <Button label="Cancel" onPress={() => setDialog(null)} />
      </Dialog>
    </SafeAreaView>
  );
}

function Notes({ value, onSave }: { value: string | null; onSave: (notes: string | null) => void }) {
  const [text, setText] = useState(value ?? '');
  return (
    <TextInput
      aria-label="Notes"
      value={text}
      onChangeText={setText}
      placeholder="Anything else about how you write"
      placeholderTextColor={colors.muted}
      multiline
      maxLength={2000}
      style={[styles.input, styles.notes]}
      onBlur={() => {
        const notes = text.trim() || null;
        if (notes !== value) onSave(notes);
      }}
    />
  );
}

function Section({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View style={{ gap: space.sm }}>
      <Text style={styles.groupLabel} accessibilityRole="header">
        {label}
      </Text>
      <View style={styles.card}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.paper },
  column: { width: '100%', maxWidth: 640, alignSelf: 'center', padding: space.xl, paddingBottom: space.huge, gap: space.xl },
  title: { fontFamily: fonts.serifBold, fontSize: 28, color: colors.ink },
  lead: { fontFamily: fonts.sans, fontSize: 15, lineHeight: 22, color: colors.ink2, marginTop: -space.md },
  profiles: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  meta: { fontFamily: fonts.sans, fontSize: 13, lineHeight: 19, color: colors.muted },
  groupLabel: { fontFamily: fonts.sansBold, fontSize: 12, letterSpacing: 0.6, textTransform: 'uppercase', color: colors.muted },
  card: { gap: space.md, padding: space.lg, borderRadius: radius.card, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface },
  ruleRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  ruleText: { flex: 1, fontFamily: fonts.sans, fontSize: 15, lineHeight: 21, color: colors.ink },
  off: { color: colors.muted, textDecorationLine: 'line-through' },
  addRow: { flexDirection: 'row', gap: space.sm, alignItems: 'center' },
  input: {
    flex: 1,
    minHeight: 44,
    paddingHorizontal: space.md,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    borderRadius: radius.control,
    fontFamily: fonts.sans,
    fontSize: 16,
    color: colors.ink,
    backgroundColor: colors.paper,
  },
  notes: { minHeight: 96, paddingVertical: space.sm, textAlignVertical: 'top' },
  words: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  word: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    minHeight: 36,
    paddingHorizontal: space.md,
    borderRadius: radius.chip,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.paper,
  },
  wordText: { fontFamily: fonts.sansMedium, fontSize: 14, color: colors.ink },
  sample: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  sampleTitle: { fontFamily: fonts.sansMedium, fontSize: 15, color: colors.ink },
});
