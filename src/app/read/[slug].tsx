import { Image } from 'expo-image';
import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, Chip, StateView } from '@/components/ui';
import {
  EMOJI,
  fetchChapter,
  fetchContents,
  postComment,
  removeComment,
  savedName,
  toggleEmoji,
  type EmojiCode,
  type PublicChapter,
  type PublicComment,
  type PublicContents,
  type PublicParagraph,
} from '@/lib/public';
import { Inline, useProseStyle } from '@/lib/reading';
import { breakpoints, colors, fonts, radius, space } from '@/lib/theme';
import { stripInline } from '../../../supabase/functions/_shared/inline';

// docs/specs/18-public-reading.md. No sign-in: anyone with the link reads, reacts and comments.
export default function Read() {
  const { slug, chapter: chapterParam } = useLocalSearchParams<{ slug: string; chapter?: string }>();
  const [contents, setContents] = useState<PublicContents | null | undefined>(undefined);
  const [sectionId, setSectionId] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    fetchContents(slug)
      .then((c) => {
        if (!live) return;
        setContents(c);
        setSectionId(c?.sections.find((s) => s.id === chapterParam)?.id ?? c?.sections[0]?.id ?? null);
      })
      .catch((e) => {
        if (!live) return;
        setContents(null);
        setProblem(e instanceof Error ? e.message : 'Could not load this story.');
      });
    return () => {
      live = false;
    };
  }, [slug, chapterParam]);

  if (contents === undefined) return <Frame><StateView loading body="Loading…" /></Frame>;
  if (!contents) return <Frame><StateView title="Not available" body={problem ?? 'This story is private, or the link has changed.'} /></Frame>;
  if (!contents.sections.length) return <Frame><StateView title={contents.title} body="No chapters are ready to read yet." /></Frame>;

  return (
    <Frame>
      <Chapter key={sectionId} slug={slug} contents={contents} sectionId={sectionId ?? contents.sections[0].id} onPick={setSectionId} />
    </Frame>
  );
}

function Frame({ children }: { children: React.ReactNode }) {
  return <SafeAreaView style={{ flex: 1, backgroundColor: colors.paper }}>{children}</SafeAreaView>;
}

type Reacts = Map<string, Map<EmojiCode, number>>;

function Chapter({ slug, contents, sectionId, onPick }: { slug: string; contents: PublicContents; sectionId: string; onPick: (id: string) => void }) {
  const [chapter, setChapter] = useState<PublicChapter | null | undefined>(undefined);
  const [failed, setFailed] = useState<string | null>(null);
  const [counts, setCounts] = useState<Reacts>(new Map());
  const [mine, setMine] = useState<Set<string>>(new Set());
  const [comments, setComments] = useState<PublicComment[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const compact = useWindowDimensions().width < breakpoints.regular;

  useEffect(() => {
    let live = true;
    fetchChapter(slug, sectionId)
      .then((c) => {
        if (!live) return;
        setChapter(c);
        if (!c) return;
        const m: Reacts = new Map();
        for (const r of c.reactions) m.set(r.paragraph_id, new Map([...(m.get(r.paragraph_id) ?? []), [r.emoji, r.n]]));
        setCounts(m);
        setMine(new Set(c.mine.map((x) => `${x.paragraph_id}:${x.emoji}`)));
        setComments(c.comments);
      })
      .catch((e) => live && setFailed(e instanceof Error ? e.message : 'Could not load this chapter.'));
    return () => {
      live = false;
    };
  }, [slug, sectionId]);

  const index = contents.sections.findIndex((s) => s.id === sectionId);
  const byParagraph = useMemo(() => {
    const m = new Map<string, PublicComment[]>();
    for (const c of comments) m.set(c.paragraph_id, [...(m.get(c.paragraph_id) ?? []), c]);
    return m;
  }, [comments]);

  const react = useCallback(
    async (paragraphId: string, emoji: EmojiCode) => {
      const key = `${paragraphId}:${emoji}`;
      const was = mine.has(key);
      const bump = (by: number) =>
        setCounts((old) => {
          const next = new Map(old);
          const row = new Map(next.get(paragraphId) ?? []);
          const n = Math.max(0, (row.get(emoji) ?? 0) + by);
          if (n) row.set(emoji, n);
          else row.delete(emoji);
          next.set(paragraphId, row);
          return next;
        });
      const flip = (on: boolean) =>
        setMine((old) => {
          const next = new Set(old);
          if (on) next.add(key);
          else next.delete(key);
          return next;
        });
      flip(!was);
      bump(was ? -1 : 1);
      try {
        await toggleEmoji(slug, paragraphId, emoji);
      } catch (e) {
        flip(was);
        bump(was ? 1 : -1);
        setNotice(e instanceof Error ? e.message : 'That did not go through.');
      }
    },
    [mine, slug],
  );

  const header = (
    <View style={styles.head}>
      <Text style={styles.storyTitle} accessibilityRole="header">
        {contents.title}
      </Text>
      {contents.sections.length > 1 ? (
        <View style={styles.chips}>
          {contents.sections.map((s) => (
            <Chip key={s.id} label={s.label} selected={s.id === sectionId} onPress={() => onPick(s.id)} />
          ))}
        </View>
      ) : null}
      {chapter ? (
        <Text style={styles.chapterTitle} accessibilityRole="header">
          {chapter.label}
        </Text>
      ) : null}
      {chapter?.heading?.url ? <Image source={{ uri: chapter.heading.url }} accessibilityLabel={chapter.heading.alt} contentFit="cover" style={styles.heading} /> : null}
      {notice ? (
        <Pressable accessibilityRole="button" onPress={() => setNotice(null)}>
          <Text style={styles.notice}>{notice}</Text>
        </Pressable>
      ) : null}
    </View>
  );

  if (failed) return <StateView title="Could not load this chapter" body={failed} />;
  if (chapter === undefined) return <StateView loading body="Loading…" />;
  if (chapter === null) return <StateView title="Not available" body="This chapter is no longer available." />;

  return (
    <FlatList
      data={chapter.paragraphs}
      keyExtractor={(p) => p.id}
      ListHeaderComponent={header}
      contentContainerStyle={[styles.list, compact && { paddingHorizontal: space.lg }]}
      initialNumToRender={30}
      renderItem={({ item }) => (
        <Para
          slug={slug}
          p={item}
          compact={compact}
          open={open === item.id}
          onOpen={() => setOpen((cur) => (cur === item.id ? null : item.id))}
          counts={counts.get(item.id)}
          mine={mine}
          onReact={(e) => react(item.id, e)}
          comments={byParagraph.get(item.id) ?? []}
          onComment={(c) => setComments((cs) => [...cs, c])}
          onRemoved={(id) => setComments((cs) => cs.filter((c) => c.id !== id))}
        />
      )}
      ListFooterComponent={
        <View style={styles.pager}>
          {index > 0 ? <Button label="Previous chapter" kind="secondary" onPress={() => onPick(contents.sections[index - 1].id)} /> : <View />}
          {index < contents.sections.length - 1 ? <Button label="Next chapter" kind="primary" onPress={() => onPick(contents.sections[index + 1].id)} /> : <View />}
        </View>
      }
    />
  );
}

type ParaProps = {
  slug: string;
  p: PublicParagraph;
  compact: boolean;
  open: boolean;
  onOpen: () => void;
  counts: Map<EmojiCode, number> | undefined;
  mine: Set<string>;
  onReact: (e: EmojiCode) => void;
  comments: PublicComment[];
  onComment: (c: PublicComment) => void;
  onRemoved: (id: string) => void;
};

function Para({ slug, p, compact, open, onOpen, counts, mine, onReact, comments, onComment, onRemoved }: ParaProps) {
  const prose = useProseStyle(compact);
  if (p.kind === 'break') return <Text style={styles.break}>⁂</Text>;
  if (p.kind === 'image') {
    return p.media?.url ? (
      <View style={styles.figure}>
        <Image
          source={{ uri: p.media.url }}
          accessibilityLabel={p.media.alt}
          contentFit="contain"
          style={[styles.image, { aspectRatio: p.media.width && p.media.height ? p.media.width / p.media.height : 4 / 3 }]}
        />
        {p.media.caption ? <Text style={styles.caption}>{p.media.caption}</Text> : null}
      </View>
    ) : null;
  }

  const shown = EMOJI.filter((e) => (counts?.get(e.code) ?? 0) > 0);
  return (
    <View style={styles.para}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={stripInline(p.body)}
        accessibilityHint={open ? 'Closes reactions and comments for this paragraph.' : 'Opens reactions and comments for this paragraph.'}
        onPress={onOpen}
        style={({ pressed }) => [styles.text, open && styles.textOpen, pressed && { backgroundColor: colors.sunk }]}>
        <Text style={[styles.prose, prose]}>
          <Inline body={p.body} family={prose.fontFamily} />
        </Text>
      </Pressable>
      {!open && (shown.length || comments.length) ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Show reactions and comments" onPress={onOpen} style={styles.summary}>
          {shown.map((e) => (
            <Text key={e.code} style={[styles.pill, mine.has(`${p.id}:${e.code}`) && styles.pillMine]}>
              {e.glyph} {counts?.get(e.code)}
            </Text>
          ))}
          {comments.length ? <Text style={styles.pill}>💬 {comments.length}</Text> : null}
        </Pressable>
      ) : null}
      {open ? <Responses slug={slug} paragraphId={p.id} counts={counts} mine={mine} onReact={onReact} comments={comments} onComment={onComment} onRemoved={onRemoved} /> : null}
    </View>
  );
}

function Responses({
  slug,
  paragraphId,
  counts,
  mine,
  onReact,
  comments,
  onComment,
  onRemoved,
}: {
  slug: string;
  paragraphId: string;
  counts: Map<EmojiCode, number> | undefined;
  mine: Set<string>;
  onReact: (e: EmojiCode) => void;
  comments: PublicComment[];
  onComment: (c: PublicComment) => void;
  onRemoved: (id: string) => void;
}) {
  const [name, setName] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    savedName().then((n) => n && setName((cur) => cur || n));
  }, []);

  async function send() {
    if (!body.trim() || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      onComment(await postComment(slug, paragraphId, name, body));
      setBody('');
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'That did not go through.');
    }
    setBusy(false);
  }

  return (
    <View style={styles.panel}>
      <View style={styles.emojiRow} accessibilityRole="toolbar" accessibilityLabel="Reactions">
        {EMOJI.map((e) => {
          const on = mine.has(`${paragraphId}:${e.code}`);
          const n = counts?.get(e.code) ?? 0;
          return (
            <Pressable
              key={e.code}
              accessibilityRole="button"
              accessibilityLabel={`${e.label}${n ? `, ${n}` : ''}`}
              accessibilityState={{ selected: on }}
              onPress={() => onReact(e.code)}
              style={({ pressed }) => [styles.emoji, on && styles.emojiOn, pressed && { opacity: 0.7 }]}>
              <Text style={styles.glyph}>{e.glyph}</Text>
              {n ? <Text style={styles.count}>{n}</Text> : null}
            </Pressable>
          );
        })}
      </View>
      {comments.map((c) => (
        <View key={c.id} style={styles.comment}>
          <View style={styles.commentHead}>
            <Text style={styles.commentName}>{c.name}</Text>
            {c.mine ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Delete your comment"
                onPress={() => {
                  onRemoved(c.id);
                  removeComment(c.id).catch(() => setProblem('Could not delete that comment.'));
                }}>
                <Text style={styles.link}>Delete</Text>
              </Pressable>
            ) : null}
          </View>
          <Text style={styles.commentBody}>{c.body}</Text>
        </View>
      ))}
      <TextInput
        value={name}
        onChangeText={setName}
        placeholder="Your name (optional)"
        placeholderTextColor={colors.muted}
        maxLength={40}
        aria-label="Your name"
        style={styles.input}
      />
      <TextInput
        value={body}
        onChangeText={setBody}
        placeholder="Comment on this paragraph"
        placeholderTextColor={colors.muted}
        maxLength={1000}
        multiline
        aria-label="Comment"
        style={[styles.input, styles.multiline]}
      />
      {problem ? <Text style={styles.problem}>{problem}</Text> : null}
      <View style={{ alignItems: 'flex-end' }}>
        <Button label={busy ? 'Posting…' : 'Post comment'} kind="primary" onPress={send} disabled={busy || !body.trim()} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  list: { width: '100%', maxWidth: 720, alignSelf: 'center', paddingHorizontal: space.xxl, paddingTop: space.xl, paddingBottom: 120 },
  head: { gap: space.md, marginBottom: space.xl },
  storyTitle: { fontFamily: fonts.sansBold, fontSize: 14, color: colors.muted, textTransform: 'uppercase', letterSpacing: 0.6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  chapterTitle: { fontFamily: fonts.serifBold, fontSize: 30, lineHeight: 38, color: colors.ink },
  heading: { width: '100%', height: 220, borderRadius: radius.control, backgroundColor: colors.sunk },
  notice: { fontFamily: fonts.sans, fontSize: 14, color: colors.deleteFg, backgroundColor: colors.deleteBg, padding: space.md, borderRadius: radius.control },
  para: { marginBottom: space.sm },
  text: { paddingVertical: space.sm, paddingHorizontal: space.sm, marginHorizontal: -space.sm, borderRadius: radius.control },
  textOpen: { backgroundColor: colors.glowBg },
  prose: { fontFamily: fonts.serif, fontSize: 18, lineHeight: 29, color: colors.ink },
  summary: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, minHeight: 32, alignItems: 'center' },
  pill: { fontFamily: fonts.sansMedium, fontSize: 13, color: colors.ink2, backgroundColor: colors.sunk, paddingHorizontal: space.sm, paddingVertical: 2, borderRadius: radius.chip, overflow: 'hidden' },
  pillMine: { backgroundColor: colors.glowBg, color: colors.accentDeep },
  panel: { gap: space.md, padding: space.md, borderRadius: radius.card, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface, marginTop: space.xs },
  emojiRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  emoji: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44, minWidth: 44, justifyContent: 'center', paddingHorizontal: space.md, borderRadius: radius.chip, borderWidth: 1, borderColor: colors.lineStrong },
  emojiOn: { backgroundColor: colors.glowBg, borderColor: colors.glowRing },
  glyph: { fontSize: 20 },
  count: { fontFamily: fonts.sansMedium, fontSize: 13, color: colors.ink2 },
  comment: { gap: 2, paddingTop: space.sm, borderTopWidth: 1, borderTopColor: colors.line },
  commentHead: { flexDirection: 'row', justifyContent: 'space-between' },
  commentName: { fontFamily: fonts.sansBold, fontSize: 13, color: colors.ink2 },
  commentBody: { fontFamily: fonts.sans, fontSize: 15, lineHeight: 22, color: colors.ink },
  link: { fontFamily: fonts.sansMedium, fontSize: 13, color: colors.accent },
  input: { fontFamily: fonts.sans, fontSize: 16, color: colors.ink, borderWidth: 1, borderColor: colors.lineStrong, borderRadius: radius.control, paddingHorizontal: space.md, paddingVertical: space.sm, minHeight: 44, backgroundColor: colors.paper },
  multiline: { minHeight: 84, textAlignVertical: 'top' },
  problem: { fontFamily: fonts.sans, fontSize: 14, color: colors.deleteFg },
  break: { textAlign: 'center', fontSize: 18, letterSpacing: 6, color: colors.muted, paddingVertical: space.md },
  figure: { marginVertical: space.lg, gap: space.xs },
  image: { width: '100%', maxHeight: 560, borderRadius: radius.control, backgroundColor: colors.sunk },
  caption: { fontFamily: fonts.serif, fontSize: 14, fontStyle: 'italic', color: colors.ink2 },
  pager: { flexDirection: 'row', justifyContent: 'space-between', marginTop: space.xxl },
});
