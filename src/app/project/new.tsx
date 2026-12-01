import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, ErrorBanner, Field } from '@/components/ui';
import { createProject } from '@/lib/projects';
import { templateList, templates, type ProjectType } from '@/lib/templates';
import { colors, fonts, radius, space } from '@/lib/theme';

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
        <Pressable accessibilityRole="button" onPress={() => router.back()} style={styles.back}>
          <Text style={styles.backText}>‹ Projects</Text>
        </Pressable>
        <Text style={styles.title} accessibilityRole="header">
          New project
        </Text>
        <Field label="Title" value={title} onChangeText={setTitle} placeholder="Working title" maxLength={200} autoFocus />

        <Text style={styles.label}>Type</Text>
        <View style={{ gap: space.sm }} accessibilityRole="radiogroup">
          {templateList.map((t) => {
            const on = t.type === type;
            return (
              <Pressable
                key={t.type}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                onPress={() => setType(t.type)}
                style={[styles.option, on && styles.optionOn]}>
                <Text style={styles.optionTitle}>{t.label}</Text>
                <Text style={styles.optionText}>{t.description}</Text>
              </Pressable>
            );
          })}
        </View>

        <View style={{ gap: space.sm, marginTop: space.md }}>
          <Button
            label={`Start with ${questions} questions`}
            kind="primary"
            disabled={!title.trim() || busy}
            onPress={() => create('interview')}
          />
          <Button label="Skip, just talk it out" disabled={!title.trim() || busy} onPress={() => create('workspace')} />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.paper },
  column: { width: '100%', maxWidth: 560, alignSelf: 'center', padding: space.xl, gap: space.lg },
  back: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  backText: { fontFamily: fonts.sansMedium, fontSize: 16, color: colors.accent },
  title: { fontFamily: fonts.serifBold, fontSize: 30, color: colors.ink },
  label: { fontFamily: fonts.sansMedium, fontSize: 14, color: colors.ink2 },
  option: {
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    padding: space.lg,
    gap: space.xs,
  },
  optionOn: { borderColor: colors.ink, borderWidth: 2, padding: space.lg - 1 },
  optionTitle: { fontFamily: fonts.sansBold, fontSize: 16, color: colors.ink },
  optionText: { fontFamily: fonts.sans, fontSize: 14, color: colors.muted },
});
