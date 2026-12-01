import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, ErrorBanner, Field, IconButton, icons } from '@/components/ui';
import { createProject } from '@/lib/projects';
import { templateList, templates, type ProjectType } from '@/lib/templates';
import { colors, fonts, minTouch, radius, space } from '@/lib/theme';

export default function NewProject() {
  const [title, setTitle] = useState('');
  const [type, setType] = useState<ProjectType>('novel');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const questions = templates[type].interview.length;

  async function create(next: 'interview' | 'workspace') {
    setBusy(true);
    setError(null);
    try {
      const id = await createProject(type, title);
      router.replace(next === 'interview' ? `/project/${id}/interview` : `/project/${id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create the project.');
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe}>
      {error ? <ErrorBanner text={error} onClose={() => setError(null)} /> : null}
      <ScrollView contentContainerStyle={styles.column} keyboardShouldPersistTaps="handled">
        <View style={styles.header}>
          <IconButton icon={icons.back} label="Back to projects" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
          <Text style={styles.title} accessibilityRole="header">
            New project
          </Text>
        </View>
        <Field label="Working title" value={title} onChangeText={setTitle} placeholder="Untitled" maxLength={200} autoFocus style={styles.titleInput} />

        <View style={{ gap: space.md }} accessibilityRole="radiogroup" accessibilityLabel="What are you writing?">
          <Text style={styles.label}>What are you writing?</Text>
          {templateList.map((t) => {
            const on = t.type === type;
            return (
              <Pressable
                key={t.type}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                onPress={() => setType(t.type)}
                style={({ pressed }) => [styles.option, on && styles.optionOn, pressed && !on && styles.optionPressed]}>
                <View style={[styles.radio, on && styles.radioOn]}>{on ? <View style={styles.radioDot} /> : null}</View>
                <View style={{ flex: 1, gap: space.xs }}>
                  <Text style={styles.optionTitle}>{t.label}</Text>
                  <Text style={styles.optionText}>{t.description}</Text>
                </View>
              </Pressable>
            );
          })}
        </View>

        <View style={styles.actions}>
          <Button label={`Start with ${questions} questions`} kind="primary" disabled={!title.trim() || busy} onPress={() => create('interview')} />
          <Button label="Skip, just talk it out" disabled={!title.trim() || busy} onPress={() => create('workspace')} />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.paper },
  column: {
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    paddingHorizontal: space.xl,
    paddingTop: space.lg,
    paddingBottom: space.huge,
    gap: space.xl,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    marginLeft: -space.md,
  },
  title: { fontFamily: fonts.serifBold, fontSize: 28, color: colors.ink },
  titleInput: { fontFamily: fonts.serif, fontSize: 17 },
  label: { fontFamily: fonts.sansMedium, fontSize: 14, color: colors.ink2 },
  option: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 14,
    minHeight: minTouch,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    padding: space.lg,
  },
  optionOn: { borderColor: colors.ink, borderWidth: 2, padding: space.lg - 1 },
  optionPressed: { borderColor: colors.lineStrong },
  radio: {
    width: 20,
    height: 20,
    marginTop: 1,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: colors.lineStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioOn: { borderColor: colors.ink, borderWidth: 2 },
  radioDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.ink,
  },
  optionTitle: { fontFamily: fonts.sansBold, fontSize: 16, color: colors.ink },
  optionText: {
    fontFamily: fonts.sans,
    fontSize: 14,
    lineHeight: 20,
    color: colors.muted,
  },
  actions: { gap: space.sm, marginTop: space.sm },
});
