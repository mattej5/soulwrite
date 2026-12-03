import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, Chip, ErrorBanner, Field, IconButton, icons } from '@/components/ui';
import { invokeFunction } from '@/lib/ai';
import { updateIdea } from '@/lib/ideas';
import { createProject } from '@/lib/projects';
import { supabase } from '@/lib/supabase';
import { templateList, templates, type ProjectType } from '@/lib/templates';
import { colors, fonts, minTouch, radius, space, displayScale } from '@/lib/theme';

export default function NewProject() {
  // An idea can start a project (Ideas, Post and Article): its text becomes the description.
  const params = useLocalSearchParams<{ type?: string; describe?: string; idea?: string }>();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState(params.describe ?? '');
  const [reading, setReading] = useState(false);
  const [type, setType] = useState<ProjectType>(params.type && params.type in templates ? (params.type as ProjectType) : 'novel');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const questions = templates[type].interview.length;
  const lengthTarget = templates[type].lengthTarget;
  const [target, setTarget] = useState('');
  const [unit, setUnit] = useState<'words' | 'characters'>('words');
  const targetNumber = Number.parseInt(target, 10);
  // Short posts pick the unit; articles count words.
  const length = lengthTarget
    ? {
        target: target.trim() ? (Number.isFinite(targetNumber) && targetNumber > 0 ? targetNumber : null) : (lengthTarget.default ?? null),
        unit: type === 'short_post' ? unit : lengthTarget.unit,
      }
    : undefined;

  async function create(next: 'interview' | 'workspace') {
    setBusy(true);
    setError(null);
    try {
      const id = await createProject(type, title, length);
      if (params.idea) await updateIdea(params.idea, { project_id: id }).catch(() => null);
      // A new channel (spec 16): the description is its first post's point.
      if (type === 'short_post' && description.trim() && supabase) {
        await supabase.from('sections').update({ point: description.trim().slice(0, 1000) }).eq('project_id', id);
      }
      if (next === 'interview' && description.trim()) {
        setReading(true);
        // Suggested answers only; a failure just means the interview starts empty.
        await invokeFunction('start-project', {
          project_id: id,
          description: description.trim(),
          questions: templates[type].interview.map((q) => ({ key: q.key, ask: q.ask })),
        }).catch(() => null);
      }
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
          <Text style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={displayScale}>
            New project
          </Text>
        </View>
        <Field label="Working title" value={title} onChangeText={setTitle} placeholder="Untitled" maxLength={200} autoFocus style={styles.titleInput} />
        <Field
          label="Describe it (optional)"
          value={description}
          onChangeText={setDescription}
          placeholder="What it is, who it is for, what should happen"
          multiline
          maxLength={4000}
          style={{ minHeight: 96 }}
        />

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

        {lengthTarget ? (
          <View style={{ gap: space.sm }}>
            <Text style={styles.label}>{type === 'short_post' ? 'Length limit' : 'Length target (optional)'}</Text>
            <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center' }}>
              <TextInput
                aria-label="Length"
                value={target}
                onChangeText={(v) => setTarget(v.replace(/[^0-9]/g, ''))}
                placeholder={lengthTarget.default ? String(lengthTarget.default) : 'None'}
                placeholderTextColor={colors.muted}
                keyboardType="number-pad"
                maxLength={6}
                style={styles.lengthInput}
              />
              {type === 'short_post' ? (
                (['words', 'characters'] as const).map((u) => <Chip key={u} label={u === 'words' ? 'Words' : 'Characters'} selected={unit === u} onPress={() => setUnit(u)} />)
              ) : (
                <Text style={styles.label}>words</Text>
              )}
            </View>
          </View>
        ) : null}

        <View style={styles.actions}>
          <Button label={reading ? 'Reading your description…' : `Start with ${questions} question${questions === 1 ? '' : 's'}`} kind="primary" disabled={!title.trim() || busy} onPress={() => create('interview')} />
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
  lengthInput: {
    width: 110,
    minHeight: 44,
    paddingHorizontal: space.md,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    borderRadius: radius.control,
    fontFamily: fonts.sans,
    fontSize: 16,
    color: colors.ink,
    backgroundColor: colors.surface,
  },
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
