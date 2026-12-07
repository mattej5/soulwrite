import * as Clipboard from 'expo-clipboard';
import { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { Button, Dialog } from '@/components/ui';
import { build, copy, imageCount, readySections, type Format, type Piece } from '@/lib/export';
import { publicUrl } from '@/lib/public';
import { supabase } from '@/lib/supabase';
import { templates } from '@/lib/templates';
import { colors, fonts, space } from '@/lib/theme';
import type { Section } from '@/lib/types';
import { useWorkspace } from '@/lib/workspace';

// docs/specs/18-public-reading.md. Ready, copy for another platform, and the public link.
type Props = { visible: boolean; onClose: () => void; section: Section | null; labelOf: (s: Section) => string; onNotice: (text: string) => void };

type Comment = { id: string; paragraph_id: string; reader_name: string; body: string; created_at: string };

const FORMATS: { format: Format; label: string }[] = [
  { format: 'plain', label: 'Plain text' },
  { format: 'markdown', label: 'Markdown' },
  { format: 'rich', label: 'Formatted text' },
];

export function ShareDialog({ visible, onClose, section, labelOf, onNotice }: Props) {
  const ws = useWorkspace();
  const { project, sections, bySection, numbers } = ws;
  const [comments, setComments] = useState<Comment[]>([]);
  const t = project ? templates[project.type] : null;
  const noun = (t?.sectionLabel ?? 'Section').toLowerCase();
  const isArticle = project?.type === 'article';
  const canPublish = project?.type === 'novel';

  const ready = useMemo(() => readySections(sections), [sections]);
  // An article is copied whole. Everything else is copied one chapter or post at a time.
  const pieces: Piece[] = useMemo(() => {
    const chosen = isArticle ? ready : section?.ready_at ? [section] : [];
    return chosen.map((s) => ({ heading: isArticle && sections.length > 1 ? labelOf(s) : undefined, paragraphs: bySection.get(s.id) ?? [] }));
  }, [isArticle, ready, section, sections.length, bySection, labelOf]);
  const title = isArticle && project ? project.title : null;
  const empty = !build('plain', null, pieces).text.trim();
  const images = imageCount(pieces);

  const link = project?.is_public ? publicUrl(project.public_slug) : null;
  const total = sections.filter((s) => !s.variant_group || s.is_default_variant).length;

  useEffect(() => {
    if (!visible || !project?.is_public || !supabase) return;
    let live = true;
    supabase
      .from('paragraph_comments')
      .select('id, paragraph_id, reader_name, body, created_at')
      .eq('project_id', project.id)
      .order('created_at', { ascending: false })
      .limit(30)
      .then(({ data }) => live && setComments((data as Comment[] | null) ?? []));
    return () => {
      live = false;
    };
  }, [visible, project?.id, project?.is_public]);

  async function copyAs(format: Format) {
    try {
      await copy(format, title, pieces);
      onNotice(`Copied as ${FORMATS.find((f) => f.format === format)!.label.toLowerCase()}.`);
    } catch {
      onNotice('Could not copy. Your browser may need permission to use the clipboard.');
    }
  }

  async function removeComment(id: string) {
    setComments((cs) => cs.filter((c) => c.id !== id));
    await supabase?.from('paragraph_comments').delete().eq('id', id);
  }

  async function markAllReady() {
    const now = new Date().toISOString();
    for (const s of sections) if (!s.ready_at && (!s.variant_group || s.is_default_variant)) await ws.updateSection(s.id, { ready_at: now });
  }

  if (!project) return null;
  return (
    <Dialog visible={visible} title="Share" onClose={onClose}>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.body}>
        {section ? (
          <View style={styles.group}>
            <Text style={styles.heading}>{labelOf(section)}</Text>
            <Text style={styles.note}>
              {section.ready_at ? `Marked ready. ${isArticle ? 'The copy buttons below use every section marked ready.' : ''}` : `Mark this ${noun} ready when it is finished.`}
            </Text>
            <View style={styles.actions}>
              <Button
                label={section.ready_at ? 'Ready. Mark as draft' : 'Mark ready'}
                kind={section.ready_at ? 'plain' : 'primary'}
                onPress={() => ws.updateSection(section.id, { ready_at: section.ready_at ? null : new Date().toISOString() })}
              />
            </View>
          </View>
        ) : null}

        <View style={styles.group}>
          <Text style={styles.heading}>Copy for another platform</Text>
          {empty ? (
            <Text style={styles.note}>Mark {isArticle ? 'a section' : `this ${noun}`} ready to copy it.</Text>
          ) : (
            <>
              <View style={styles.actions}>
                {FORMATS.map((f) => (
                  <Button key={f.format} label={f.label} kind="secondary" onPress={() => copyAs(f.format)} />
                ))}
              </View>
              <Text style={styles.note}>Author notes are left out.{images ? ` Images are not copied (${images} here).` : ''}</Text>
            </>
          )}
        </View>

        {canPublish ? (
          <View style={styles.group}>
            <Text style={styles.heading}>Public link</Text>
            <Text style={styles.note}>
              {project.is_public
                ? 'Anyone with the link can read the chapters marked ready, react to paragraphs and leave comments. They do not need an account.'
                : 'Off. Only you can read this story.'}
            </Text>
            {project.is_public ? (
              <>
                {link ? <Text selectable style={styles.link}>{link}</Text> : <Text style={styles.note}>Set EXPO_PUBLIC_SITE_URL to the address of the web app to get a link here. Open the web app to copy it.</Text>}
                <Text style={styles.note}>
                  {ready.length} of {total} chapters ready to read.
                </Text>
              </>
            ) : null}
            <View style={styles.actions}>
              {project.is_public && link ? (
                <Button
                  label="Copy link"
                  kind="primary"
                  onPress={async () => {
                    await Clipboard.setStringAsync(link);
                    onNotice('Link copied.');
                  }}
                />
              ) : null}
              {project.is_public && ready.length < total ? <Button label="Mark all ready" kind="secondary" onPress={markAllReady} /> : null}
              <Button label={project.is_public ? 'Turn off' : 'Turn on'} kind={project.is_public ? 'plain' : 'primary'} onPress={() => ws.updateProject({ is_public: !project.is_public })} />
            </View>
          </View>
        ) : null}

        {canPublish && project.is_public ? (
          <View style={styles.group}>
            <Text style={styles.heading}>Reader comments</Text>
            {comments.length ? (
              comments.map((c) => (
                <View key={c.id} style={styles.comment}>
                  <Text style={styles.commentMeta}>
                    {c.reader_name} on {numbers.get(c.paragraph_id) ? `¶${numbers.get(c.paragraph_id)}` : 'a paragraph'}
                  </Text>
                  <Text style={styles.commentBody}>{c.body}</Text>
                  <Button label="Delete" kind="plain" onPress={() => removeComment(c.id)} />
                </View>
              ))
            ) : (
              <Text style={styles.note}>None yet.</Text>
            )}
          </View>
        ) : null}
      </ScrollView>
      <View style={styles.actions}>
        <Button label="Done" kind="plain" onPress={onClose} />
      </View>
    </Dialog>
  );
}

const styles = StyleSheet.create({
  scroll: { maxHeight: 520 },
  body: { gap: space.xl },
  group: { gap: space.sm },
  heading: { fontFamily: fonts.sansBold, fontSize: 15, color: colors.ink },
  note: { fontFamily: fonts.sans, fontSize: 14, lineHeight: 20, color: colors.ink2 },
  link: { fontFamily: fonts.sansMedium, fontSize: 14, color: colors.accentDeep, backgroundColor: colors.sunk, padding: space.sm, borderRadius: 8 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, justifyContent: 'flex-end' },
  comment: { gap: 2, paddingTop: space.sm, borderTopWidth: 1, borderTopColor: colors.line },
  commentMeta: { fontFamily: fonts.sansBold, fontSize: 13, color: colors.muted },
  commentBody: { fontFamily: fonts.sans, fontSize: 15, lineHeight: 22, color: colors.ink },
});
