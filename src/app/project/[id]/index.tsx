import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { BiblePanel, kindLabel } from '@/components/bible';
import { ImageDropProvider, ImagesPanel } from '@/components/images';
import { PanelResizer, usePanelWidth } from '@/components/panel-resizer';
import { ShareDialog } from '@/components/share';
import { ChatPanel } from '@/components/chat';
import { Manuscript } from '@/components/manuscript';
import { SoulMeter } from '@/components/soul-meter';
import { MicButton } from '@/components/mic';
import { Thinking } from '@/components/thinking';
import { useAiGate } from '@/lib/ai-gate';
import { platforms } from '@/lib/platforms';
import { supabase } from '@/lib/supabase';
import * as Clipboard from 'expo-clipboard';

import { Cancelled, NOT_BILLED_NOTE, propose } from '@/lib/ai';
import { loadSpot, saveSpot } from '@/lib/resume';
import { copyPost, listChannels, NEW_POST } from '@/lib/projects';
import { loadWordLists } from '@/lib/voice';
import { wordPattern } from '../../../../supabase/functions/_shared/wordstats';
import { Button, Chip, Dialog, ErrorBanner, Field, Icon, IconButton, Toast, icons } from '@/components/ui';
import { templates } from '@/lib/templates';
import { breakpoints, colors, fonts, minTouch, radius, space, displayScale } from '@/lib/theme';
import type { CardUpdate, RangeSuggestion, Revision, Section } from '@/lib/types';
import { useWorkspace } from '@/lib/workspace';

export default function Workspace() {
  const ws = useWorkspace();
  const { project, sections, loading, error, clearError } = ws;
  const { width } = useWindowDimensions();
  const regular = width >= breakpoints.regular;
  const wide = width >= breakpoints.wide;

  // Links from Ideas: open a section, scroll to a paragraph, or place an idea after a paragraph.
  const params = useLocalSearchParams<{ section?: string; focus?: string; place?: string; after?: string; hook?: string }>();
  const [sectionId, setSectionId] = useState<string | null>(params.section || null);
  const [panel, setPanel] = useState<'chat' | 'bible' | 'images'>('chat');
  const [picker, setPicker] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [panelWidth, setPanelWidth] = usePanelWidth();
  const [chatOpen, setChatOpen] = useState(false);
  const [toast, setToast] = useState<{ text: string; action?: string; onAction?: () => void } | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [focusRev, setFocusRev] = useState<string | null>(null);
  const [focusPara, setFocusPara] = useState<string | null>(params.focus || null);
  const placing = useRef(false);
  // Set when the agent picked the range (vague feedback); cleared with the selection.
  const [suggestion, setSuggestion] = useState<{ reason: string; intent: string; key: string } | null>(null);
  const [writing, setWriting] = useState(false);
  const writeAbort = useRef<AbortController | null>(null);
  // Where the draft being written will land, for the ink lines in the manuscript.
  const [drafting, setDrafting] = useState<{ after: string | null; label: string } | null>(null);
  const [banned, setBanned] = useState<string[]>([]);
  const [watch, setWatch] = useState<string[]>([]);
  const [check, setCheck] = useState<'dash' | 'banned' | null>(null);
  const [hookMode, setHookMode] = useState(params.hook === '1');
  const shortPost = project?.type === 'short_post';
  const projectId = project?.id;

  // Reloaded on focus: Writing stats and Voice change the watch list.
  useFocusEffect(
    useCallback(() => {
      let live = true;
      loadWordLists()
        .then((l) => {
          if (!live) return;
          setBanned(l.banned.map((w) => w.trim()).filter(Boolean));
          setWatch(l.watch.map((w) => w.trim()).filter(Boolean));
        })
        .catch(() => {});
      return () => {
        live = false;
      };
    }, []),
  );
  const watchRe = useMemo(() => (watch.length ? new RegExp(`(${watch.map((w) => wordPattern(w).source).join('|')})`, 'giu') : null), [watch]);

  // After a refresh, a back swipe or a relaunch, open the section and paragraph the author last had on screen.
  // Links that name a section or paragraph win.
  const [resumePara, setResumePara] = useState<string | null>(null);
  const [restored, setRestored] = useState(Boolean(params.section || params.focus));
  useEffect(() => {
    if (restored || !projectId) return;
    let live = true;
    loadSpot(projectId).then((spot) => {
      if (!live) return;
      if (spot) {
        setSectionId(spot.section);
        setResumePara(spot.para);
      }
      setRestored(true);
    });
    return () => {
      live = false;
    };
  }, [restored, projectId]);

  const clearToast = useCallback(() => setToast(null), []);
  // A continuity note can ask to show a paragraph anywhere; it wins until the author picks a section.
  // Swiping up on the chat bar opens the sheet, like tapping it.
  const peekStart = useRef(0);
  const insets = useSafeAreaInsets();
  // The phone chat bar keeps its own draft; send opens the sheet and sends it there.
  const [barDraft, setBarDraft] = useState('');
  const [chatStart, setChatStart] = useState<{ text: string; send: boolean } | undefined>(undefined);
  const openChat = (send: boolean) => {
    setChatStart(barDraft.trim() ? { text: barDraft.trim(), send } : undefined);
    setBarDraft('');
    setChatOpen(true);
  };
  const [handledFocus, setHandledFocus] = useState(0);
  const pickSection = (id: string) => {
    setSectionId(id);
    setHandledFocus(ws.focusRequest?.n ?? 0);
  };
  const focusReq = ws.focusRequest && ws.focusRequest.n !== handledFocus ? ws.focusRequest : null;
  const focusSection = focusReq ? sections.find((s) => (ws.bySection.get(s.id) ?? []).some((p) => p.id === focusReq.id)) : null;
  // Channels (spec 16): posts list drafts first, then newest first. A post shows its hook until it is renamed.
  const listed = useMemo(
    () =>
      project?.type === 'short_post'
        ? [...sections].sort((a, b) => Number(Boolean(a.posted_at)) - Number(Boolean(b.posted_at)) || b.position - a.position)
        : sections,
    [project?.type, sections],
  );
  const labelOf = (s: Section) => {
    if (project?.type !== 'short_post' || s.label !== NEW_POST) return s.label;
    const list = ws.bySection.get(s.id) ?? [];
    const first = (list.find((p) => p.id === s.hook_id) ?? list.find((p) => p.kind === 'prose' && p.body.trim()))?.body.trim();
    if (!first) return s.label;
    const words = first.split(/\s+/);
    return words.length > 7 ? `${words.slice(0, 7).join(' ')}…` : first;
  };
  const tagOf = (s: Section) => (project?.type === 'short_post' ? (s.posted_at ? 'Posted' : 'Draft') : null);
  const toReview = new Map<string, number>();
  for (const r of ws.revisions) if (r.status === 'pending' || r.status === 'stale') toReview.set(r.section_id, (toReview.get(r.section_id) ?? 0) + 1);
  const pendingOf = (s: Section) => toReview.get(s.id) ?? 0;
  const current =
    focusSection ??
    sections.find((s) => s.id === sectionId) ??
    (project?.type === 'short_post' ? listed[0] : (sections.find((s) => s.is_default_variant) ?? sections[0])) ??
    null;

  const elsewhere = [...toReview].reduce((n, [id, k]) => (id === current?.id ? n : n + k), 0);

  // A selection is the span from the first to the last picked paragraph, prose only.
  const span = useMemo(() => {
    const list = current ? (ws.bySection.get(current.id) ?? []) : [];
    const idx = list.map((p, i) => (selected.includes(p.id) ? i : -1)).filter((i) => i >= 0);
    return idx.length ? list.slice(Math.min(...idx), Math.max(...idx) + 1) : [];
  }, [current, ws.bySection, selected]);
  // Paragraphs deleted after being selected drop out, so the intent bar never offers to rewrite 0 paragraphs.
  const liveSelected = useMemo(() => {
    const ids = new Set((current ? (ws.bySection.get(current.id) ?? []) : []).map((p) => p.id));
    return selected.filter((id) => ids.has(id));
  }, [current, ws.bySection, selected]);
  const spanHasNonProse = span.some((p) => p.kind !== 'prose');

  const clearSelection = useCallback(() => {
    setSelected([]);
    setSuggestion(null);
  }, []);

  const openBible = useCallback(() => {
    setChatOpen(false);
    if (regular) setPanel('bible');
    else if (project) router.push(`/project/${project.id}/bible${current ? `?section=${current.id}` : ''}`);
  }, [regular, project, current]);

  const showRevision = useCallback((id: string) => {
    setChatOpen(false);
    setFocusRev(null);
    setTimeout(() => setFocusRev(id), 0);
  }, []);

  const suggested = useCallback((rs: RangeSuggestion, message: string) => {
    setSelected(rs.ids);
    setSuggestion({ reason: rs.reason, intent: message, key: rs.ids.join() + message });
    setChatOpen(false);
    setFocusPara(rs.ids[0]);
  }, []);

  // Escape on web cancels the selection or the glow; the chat message stays.
  useEffect(() => {
    if (Platform.OS !== 'web' || !liveSelected.length) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') clearSelection();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [liveSelected.length, clearSelection]);

  const toggle = useCallback((id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id])), []);

  const arrived = useCallback(
    (r: Revision) => {
      ws.addRevision(r);
      setSelected([]);
      setSuggestion(null);
      setChatOpen(false);
      setFocusRev(r.id);
    },
    [ws],
  );

  async function rewrite(
    rangeIds: string[],
    insertAfter: string | null,
    intent: string,
    replaces?: Revision,
    source: 'anchor' | 'vague' = 'anchor',
    ideaId: string | null = null,
  ) {
    if (!project || !current || writing) return;
    setWriting(true);
    const nums = rangeIds.map((id) => ws.numbers.get(id)).filter((x): x is number => x !== undefined);
    const after = rangeIds[rangeIds.length - 1] ?? insertAfter ?? null;
    const at = insertAfter ? ws.numbers.get(insertAfter) : undefined;
    setDrafting({
      after,
      label: nums.length
        ? `Writing ¶${Math.min(...nums)}${nums.length > 1 ? `–${Math.max(...nums)}` : ''}…`
        : at
          ? `Writing after ¶${at}…`
          : 'Writing…',
    });
    try {
      const controller = new AbortController();
      writeAbort.current = controller;
      const r = await propose({ project_id: project.id, section_id: current.id, range_ids: rangeIds, insert_after: insertAfter, intent, source, idea_id: ideaId }, controller.signal);
      if (replaces) await ws.tossRevision(replaces.id);
      arrived(r);
    } catch (e) {
      setToast({ text: e instanceof Cancelled ? NOT_BILLED_NOTE : e instanceof Error ? e.message : 'Could not write the proposal.' });
    } finally {
      writeAbort.current = null;
      setWriting(false);
      setDrafting(null);
    }
  }
  useEffect(() => {
    if (placing.current || !project || !current || !params.place || !params.after) return;
    placing.current = true;
    const ideaId = params.place;
    const after = params.after;
    router.setParams({ place: undefined, after: undefined });
    supabase
      ?.from('ideas')
      .select('body')
      .eq('id', ideaId)
      .single()
      .then(({ data }) => {
        if (data) rewrite([], after, data.body as string, undefined, 'anchor', ideaId);
      });
  });

  const t = project ? templates[project.type] : null;
  const openThreads = ws.cards.filter((c) => c.kind === 'thread' && c.status === 'active' && c.thread_state === 'open').length;
  const pendingCards = ws.cards.filter((c) => c.status === 'pending').length;

  const plain = current
    ? (ws.bySection.get(current.id) ?? [])
        .filter((p) => p.kind === 'prose' && p.body.trim())
        .map((p) => p.body)
        .join('\n\n')
    : '';
  const dashRe = /(\u2014|\s--\s)/g;
  const bannedRe = banned.length ? new RegExp(`\\b(${banned.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\b`, 'gi') : null;
  const dashCount = (plain.match(dashRe) ?? []).length;
  const bannedCount = bannedRe ? (plain.match(bannedRe) ?? []).length : 0;
  const highlight = check === 'dash' ? dashRe : check === 'banned' ? bannedRe : null;

  // Short post hook beat (06-templates.md).
  const sectionParas = current ? (ws.bySection.get(current.id) ?? []) : [];
  const hookId = shortPost && current?.hook_id && sectionParas.some((p) => p.id === current.hook_id) ? current.hook_id : null;
  const hookText = hookId ? (sectionParas.find((p) => p.id === hookId)?.body ?? '') : '';
  const platform = platforms[project?.interview.platform ?? 'other'];
  const hookCount = hookId
    ? platform.cutoff
      ? `${hookText.length} characters · about ${platform.cutoff} show on ${platform.label} before “more”`
      : `${hookText.length} characters`
    : null;
  const bodyEmpty = !sectionParas.some((p) => p.kind === 'prose' && p.id !== hookId && p.body.trim());

  // Channels (spec 16).
  const [copying, setCopying] = useState<string | null>(null);
  const [channels, setChannels] = useState<{ id: string; title: string }[] | null>(null);
  const [pointDraft, setPointDraft] = useState<{ id: string; text: string } | null>(null);
  async function newPost() {
    const s = await ws.addSection(NEW_POST);
    if (s) {
      pickSection(s.id);
      setHookMode(false);
    }
  }
  useEffect(() => {
    if (!copying) return;
    let live = true;
    listChannels()
      .then((c) => live && setChannels(c.filter((x) => x.id !== projectId)))
      .catch(() => live && setChannels([]));
    return () => {
      live = false;
    };
  }, [copying, projectId]);
  const point = pointDraft && pointDraft.id === current?.id ? pointDraft.text : (current?.point ?? '');
  const savePoint = () => {
    if (current && pointDraft?.id === current.id && pointDraft.text.trim() !== (current.point ?? '')) {
      ws.updateSection(current.id, { point: pointDraft.text.trim() || null });
    }
    setPointDraft(null);
  };

  const togglePosted = () => {
    if (current) ws.updateSection(current.id, { posted_at: current.posted_at ? null : new Date().toISOString() });
  };
  const copyPlain = async () => {
    if (!plain) return;
    await Clipboard.setStringAsync(plain);
    setToast({ text: 'Copied as plain text.' });
  };

  async function setHook(id: string | null) {
    if (current) await ws.updateSection(current.id, { hook_id: id });
  }

  // The picked option replaces the hook (or opens the post) as kept text, so it carries the ochre wash.
  async function pickHook(text: string) {
    if (!project || !current || !supabase) return;
    const old = hookId ? sectionParas.find((p) => p.id === hookId) : null;
    const { data, error } = await supabase
      .from('revisions')
      .insert({
        project_id: project.id,
        section_id: current.id,
        source: 'chat',
        intent: 'Hook',
        range_ids: old ? [old.id] : [],
        base_versions: old ? { [old.id]: old.version } : {},
        original: old ? [{ id: old.id, body: old.body, kind: old.kind }] : [],
        proposed: [{ body: text }],
      })
      .select('*')
      .single();
    if (error || !data) return setToast({ text: 'Could not use that hook.' });
    ws.addRevision(data as Revision);
    if (!(await ws.keepRevision(data.id, data as Revision))) return;
    const { data: kept } = await supabase.from('revisions').select('result_ids').eq('id', data.id).single();
    await setHook((kept?.result_ids as string[] | undefined)?.[0] ?? null);
  }

  async function writeOwnHook() {
    if (!current) return;
    const [p] = await ws.insertParagraphs(current.id, null, ['']);
    if (p) await setHook(p.id);
  }

  if (loading || !project || !t || !restored) return <Skeleton />;

  const manuscript = current ? (
    <Manuscript
      key={current.id}
      sectionId={current.id}
      clickToEdit={regular}
      onDeleted={(p) => setToast({ text: 'Paragraph deleted.', action: 'Undo', onAction: () => ws.restoreParagraph(p) })}
      selected={liveSelected}
      onToggle={toggle}
      focusRevisionId={focusRev}
      focusParagraphId={focusReq?.id ?? focusPara}
      resumeParagraphId={current.id === sectionId ? resumePara : null}
      onTopParagraph={(para) => saveSpot(project.id, { section: current.id, para })}
      drafting={drafting}
      marked={focusReq?.ids}
      markKey={focusReq?.n}
      highlight={highlight}
      watch={watchRe}
      hook={shortPost ? { id: hookId, mode: hookMode, count: hookCount, over: Boolean(platform.cutoff && hookText.length > platform.cutoff), onWriteOwn: writeOwnHook } : undefined}
      glow={Boolean(suggestion && liveSelected.length)}
      headingImage={!shortPost}
      onDecided={(r, action) =>
        setToast({
          text: action === 'keep' ? 'Proposal kept.' : 'Proposal tossed.',
          action: 'Undo',
          onAction: () => ws.undoRevision(r.id),
        })
      }
      onRedo={(r) => {
        const ids = r.range_ids.filter((id) => ws.bySection.get(r.section_id)?.some((p) => p.id === id));
        rewrite(ids, ids.length ? null : r.insert_after, r.intent ?? 'Rewrite this.', r);
      }}
    />
  ) : null;

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      {error ? <ErrorBanner text={error} onClose={clearError} /> : null}
      <OfflineBanner />
      <View style={styles.bar}>
        <IconButton icon={icons.back} label="Back to projects" onPress={() => router.navigate('/')} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.title} numberOfLines={1} accessibilityRole="header" maxFontSizeMultiplier={displayScale}>
            {project.title}
          </Text>
          {!t.singleSection && current && !wide ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={elsewhere ? `Choose section, ${elsewhere} to review in other sections` : 'Choose section'}
              onPress={() => setPicker(true)}
              style={styles.picker}>
              <Text style={styles.pickerText} numberOfLines={1}>
                {labelOf(current)}
              </Text>
              <Icon name={icons.down} size={16} color={colors.muted} />
              {elsewhere ? <Text style={styles.reviewChip}>{elsewhere} elsewhere</Text> : null}
            </Pressable>
          ) : null}
        </View>
        <SoulMeter />
        <IconButton icon={icons.stats} label="Writing stats" onPress={() => router.push(`/project/${project.id}/stats`)} />
        <IconButton
          icon={icons.history}
          label="History"
          onPress={() => router.push(`/project/${project.id}/history${current ? `?section=${current.id}` : ''}`)}
        />
        <IconButton icon={icons.share} label="Share" onPress={() => setSharing(true)} />
        {!regular ? (
          <IconButton icon={icons.images} label="Images" onPress={() => router.push(`/project/${project.id}/images${current ? `?section=${current.id}` : ''}`)} />
        ) : null}
        {!regular ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              pendingCards ? `Story bible, ${pendingCards} waiting` : t.threads && openThreads ? `Story bible, ${openThreads} open threads` : 'Story bible'
            }
            onPress={() => router.push(`/project/${project.id}/bible${current ? `?section=${current.id}` : ''}`)}
            style={({ pressed }) => [styles.bibleButton, pressed && { backgroundColor: colors.sunk }]}>
            <Icon name={icons.bible} />
            {pendingCards || (t.threads && openThreads) ? (
              <Text style={[styles.badge, !pendingCards && styles.badgeQuiet]}>{pendingCards || openThreads}</Text>
            ) : null}
          </Pressable>
        ) : null}
        {shortPost && current ? (
          regular ? (
            <Button
              label={current.posted_at ? 'Posted' : 'Mark posted'}
              kind={current.posted_at ? 'plain' : 'secondary'}
              onPress={togglePosted}
            />
          ) : (
            <IconButton icon={current.posted_at ? icons.posted : icons.unposted} label={current.posted_at ? 'Posted. Mark as draft' : 'Mark posted'} onPress={togglePosted} />
          )
        ) : null}
        {shortPost ? (
          regular ? (
            <Button label="Copy" onPress={copyPlain} disabled={!plain} />
          ) : (
            <IconButton icon={icons.copy} label="Copy" onPress={copyPlain} />
          )
        ) : null}
      </View>

      {project.length_target || shortPost ? (
        <LengthBar
          text={plain}
          unit={project.length_unit ?? 'words'}
          target={project.length_target}
          checks={
            shortPost
              ? [
                  { key: 'dash' as const, label: dashCount === 1 ? '1 em dash' : `${dashCount} em dashes`, count: dashCount },
                  { key: 'banned' as const, label: bannedCount === 1 ? '1 banned word' : `${bannedCount} banned words`, count: bannedCount },
                ]
              : []
          }
          active={check}
          onCheck={(k) => setCheck((c) => (c === k ? null : k))}
          hook={shortPost ? { on: hookMode, toggle: () => setHookMode((v) => !v) } : undefined}
        />
      ) : null}

      <ImageDropProvider>
      <KeyboardAvoidingView style={styles.body} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {wide && !t.singleSection ? (
          <SectionList sections={listed} labelOf={labelOf} tagOf={tagOf} pendingOf={pendingOf} heading={shortPost ? 'Posts' : 'Sections'} currentId={current?.id ?? null} onPick={pickSection} onManage={() => setPicker(true)} onNewPost={shortPost ? newPost : undefined} />
        ) : null}
        <View style={styles.page}>
          {shortPost && current ? (
            <TextInput
              aria-label="Point"
              value={point}
              onChangeText={(text) => setPointDraft({ id: current.id, text })}
              onBlur={savePoint}
              onSubmitEditing={savePoint}
              placeholder="What's the one thing this post says?"
              placeholderTextColor={colors.muted}
              maxLength={1000}
              autoFocus={!current.point && !sectionParas.length}
              style={styles.point}
            />
          ) : null}
          {manuscript}
          {liveSelected.length ? (
            <IntentBar
              key={suggestion?.key ?? 'anchor'}
              count={span.length}
              blocked={spanHasNonProse}
              busy={writing}
              initialIntent={suggestion?.intent ?? ''}
              reason={suggestion?.reason ?? null}
              onClear={clearSelection}
              onRewrite={(intent) => rewrite(span.map((p) => p.id), null, intent, undefined, suggestion ? 'vague' : 'anchor')}
            />
          ) : null}
        </View>
        {regular ? (
          <View style={[styles.panel, { width: panelWidth }]}>
            <PanelResizer width={panelWidth} onChange={setPanelWidth} />
            <View style={styles.panelTabs} accessibilityRole="tablist">
              <Chip label="Chat" selected={panel === 'chat'} onPress={() => setPanel('chat')} />
              <Chip label={pendingCards ? `Bible (${pendingCards})` : 'Bible'} selected={panel === 'bible'} onPress={() => setPanel('bible')} />
              <Chip label="Images" selected={panel === 'images'} onPress={() => setPanel('images')} />
            </View>
            {panel === 'bible' ? (
              <BiblePanel sectionId={current?.id ?? null} />
            ) : panel === 'images' ? (
              <ImagesPanel sectionId={current?.id ?? null} />
            ) : current ? (
              <ChatPanel projectId={project.id} sectionId={current.id} selectedIds={span.map((p) => p.id)} onRevision={arrived} onRangeSuggestion={suggested} onShowRevision={showRevision}
                onOpenBible={openBible}
                onSectionAdded={(id) => {
                  pickSection(id);
                  clearSelection();
                }}
                onNotice={setToast}
                hook={hookMode ? { id: hookId, platform: platform.label, cutoff: platform.cutoff, canDraftBody: Boolean(hookId && hookText.trim() && bodyEmpty), onPick: pickHook } : undefined}
              />
            ) : null}
          </View>
        ) : null}
      </KeyboardAvoidingView>
      </ImageDropProvider>

      {!regular && current && !liveSelected.length ? (
        <View
          style={[styles.peek, { paddingBottom: Math.max(insets.bottom, space.md) }]}
          onStartShouldSetResponder={() => true}
          onResponderGrant={(e) => {
            peekStart.current = e.nativeEvent.pageY;
          }}
          onResponderRelease={(e) => {
            if (peekStart.current - e.nativeEvent.pageY > 24) openChat(false);
          }}>
          <View style={styles.composer}>
            <Pressable accessibilityRole="button" accessibilityLabel="Talk it out" onPress={() => openChat(false)} style={styles.talkBar}>
              <Text style={[styles.talkText, barDraft ? { color: colors.ink } : null]} numberOfLines={2}>
                {barDraft || 'Talk it out…'}
              </Text>
            </Pressable>
            <View style={styles.composerRow}>
              <Text style={styles.composerWhere} numberOfLines={1}>
                {current.label}
              </Text>
              <MicButton value={barDraft} onChange={setBarDraft} />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Send"
                accessibilityState={{ disabled: !barDraft.trim() }}
                disabled={!barDraft.trim()}
                onPress={() => openChat(true)}
                style={[styles.composerSend, !barDraft.trim() && { opacity: 0.35 }]}>
                <Icon name={icons.send} size={20} color={colors.paper} />
              </Pressable>
            </View>
          </View>
        </View>
      ) : null}

      <Modal visible={chatOpen} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setChatOpen(false)}>
        <SafeAreaView style={styles.safe}>
          <View style={styles.sheetBar}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={displayScale}>
                Talk it out
              </Text>
              {current && !t.singleSection ? (
                <Text style={styles.sheetSub} numberOfLines={1}>
                  {current.label}
                </Text>
              ) : null}
            </View>
            <Button label="Done" kind="plain" onPress={() => setChatOpen(false)} />
          </View>
          <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            {current ? <ChatPanel projectId={project.id} sectionId={current.id} autoFocus={!chatStart?.send} initial={chatStart} selectedIds={span.map((p) => p.id)} onRevision={arrived} onRangeSuggestion={suggested} onShowRevision={showRevision}
                onOpenBible={openBible}
                onSectionAdded={(id) => {
                  pickSection(id);
                  clearSelection();
                }}
                onNotice={setToast}
                hook={hookMode ? { id: hookId, platform: platform.label, cutoff: platform.cutoff, canDraftBody: Boolean(hookId && hookText.trim() && bodyEmpty), onPick: pickHook } : undefined}
              /> : null}
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>

      {writing && !liveSelected.length ? (
        <View style={styles.writing}>
          <Thinking label={drafting?.label ?? 'Writing…'} color={colors.glowRing} textStyle={styles.writingText} />
          <Pressable accessibilityRole="button" onPress={() => writeAbort.current?.abort()} style={{ minHeight: 44, justifyContent: 'center', paddingLeft: space.sm }}>
            <Text style={styles.writingText}>Cancel</Text>
          </Pressable>
        </View>
      ) : null}

      {ws.cardUpdates.length ? (
        <View style={[styles.cardToasts, toast && { bottom: 96 }]} pointerEvents="box-none">
          {ws.cardUpdates.slice(-3).map((u) => (
            <BibleToast
              key={u.key}
              update={u}
              type={project.type}
              from={(() => {
                const id = ws.revisions.find((r) => r.id === u.revisionId)?.result_ids[0];
                const n = id ? ws.numbers.get(id) : undefined;
                return n ? `From ¶${n}` : null;
              })()}
              onDone={ws.dismissCardUpdate}
              onOpen={() => {
                ws.dismissCardUpdate(u.key);
                if (regular) setPanel('bible');
                else router.push(`/project/${project.id}/bible${current ? `?section=${current.id}` : ''}`);
              }}
            />
          ))}
        </View>
      ) : null}

      {toast ? (
        <Toast
          key={toast.text + String(toast.onAction)}
          text={toast.text}
          action={toast.action}
          onAction={
            toast.onAction
              ? () => {
                  toast.onAction?.();
                  setToast(null);
                }
              : undefined
          }
          onDone={clearToast}
        />
      ) : null}

      <ShareDialog visible={sharing} onClose={() => setSharing(false)} section={current ?? null} labelOf={labelOf} onNotice={(text) => setToast({ text })} />
      <Dialog visible={copying !== null} title="Copy to another channel" onClose={() => setCopying(null)}>
        {channels === null ? null : channels.length ? (
          channels.map((c) => (
            <Button
              key={c.id}
              label={c.title}
              onPress={async () => {
                const from = copying;
                setCopying(null);
                if (!from) return;
                try {
                  const id = await copyPost(from, c.id);
                  setToast({ text: `Copied to ${c.title} as a draft.`, action: 'Open', onAction: () => router.push({ pathname: '/project/[id]', params: { id: c.id, section: id } }) });
                } catch (e) {
                  setToast({ text: e instanceof Error ? e.message : 'Could not copy the post.' });
                }
              }}
            />
          ))
        ) : (
          <Text style={styles.warn}>You have no other channels. Create one from New project, type Posts.</Text>
        )}
      </Dialog>

      <SectionDialog
        visible={picker}
        onClose={() => setPicker(false)}
        sections={listed}
        labelOf={labelOf}
        tagOf={tagOf}
        pendingOf={pendingOf}
        current={current}
        unit={t.sectionLabel}
        onNewPost={shortPost ? newPost : undefined}
        onCopyPost={shortPost ? (id) => setCopying(id) : undefined}
        onPick={(id) => {
          pickSection(id);
          clearSelection();
          setPicker(false);
        }}
      />
    </SafeAreaView>
  );
}

function OfflineBanner() {
  const { offline, reason } = useAiGate();
  if (!offline) return null;
  return (
    <Text style={styles.offline} accessibilityRole="alert">
      {reason}
    </Text>
  );
}

type CheckChip = { key: 'dash' | 'banned'; label: string; count: number };

function LengthBar({
  text,
  unit,
  target,
  checks,
  active,
  onCheck,
  hook,
}: {
  text: string;
  unit: 'words' | 'characters';
  target: number | null;
  checks: CheckChip[];
  active: 'dash' | 'banned' | null;
  onCheck: (k: 'dash' | 'banned') => void;
  hook?: { on: boolean; toggle: () => void };
}) {
  // A lone dash or symbol is not a word.
  const count = unit === 'words' ? (text.match(/\S+/g) ?? []).filter((w) => /[A-Za-z0-9\u00C0-\uFFFF]/.test(w) && !/^[\u2014\u2013-]+$/.test(w)).length : text.length;
  const over = target !== null && count > target;
  const share = target ? Math.min(1, count / target) : 0;
  return (
    <View style={styles.lengthBar}>
      <View style={{ flex: 1, gap: 6, minWidth: 160 }}>
        <Text style={[styles.lengthText, over && { color: colors.deleteFg }]} accessibilityLiveRegion="polite">
          {target ? `${count} of ${target} ${unit}` : `${count} ${unit}`}
          {over ? ` · ${count - target!} over` : ''}
        </Text>
        {target ? (
          <View style={styles.lengthTrack}>
            <View style={[styles.lengthFill, { width: `${share * 100}%` }, over && { backgroundColor: colors.deleteFg }]} />
          </View>
        ) : null}
      </View>
      {checks.map((c) => (
        <Pressable
          key={c.key}
          accessibilityRole="button"
          accessibilityState={{ selected: active === c.key, disabled: !c.count }}
          accessibilityHint="Marks each one in the text"
          disabled={!c.count}
          onPress={() => onCheck(c.key)}
          style={[styles.checkChip, c.count ? styles.checkChipHit : null, active === c.key && styles.checkChipOn]}>
          <Text style={[styles.checkChipText, c.count ? { color: colors.deleteFg } : null, active === c.key && { color: colors.paper }]}>
            {c.label}
          </Text>
        </Pressable>
      ))}
      {hook ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ selected: hook.on }}
          onPress={hook.toggle}
          style={[styles.checkChip, hook.on ? styles.hookOn : styles.hookChip]}>
          <Text style={[styles.checkChipText, { color: hook.on ? colors.paper : colors.accentDeep }]}>{hook.on ? 'Done with the hook' : 'Work the hook'}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const CARD_TOAST_MS = 6000;

function BibleToast({ update: u, type, from, onDone, onOpen }: { update: CardUpdate; type: string; from: string | null; onDone: (key: string) => void; onOpen: () => void }) {
  useEffect(() => {
    const t = setTimeout(() => onDone(u.key), CARD_TOAST_MS);
    return () => clearTimeout(t);
  }, [u.key, onDone]);
  const head = u.action === 'paid_off' ? `Thread paid off: ${u.card.subject ?? ''}` : 'Bible updated';
  const sub = `${kindLabel(u.card.kind, type)}${u.card.subject ? ` · ${u.card.subject}` : ''}${u.action === 'update' ? ' (changed)' : ''}`;
  return (
    <Pressable accessibilityRole="button" accessibilityLiveRegion="polite" onPress={onOpen} style={styles.cardToast}>
      <Text style={styles.cardToastHead}>{head}</Text>
      {u.action !== 'paid_off' ? <Text style={styles.cardToastSub}>{sub}</Text> : null}
      <Text style={styles.cardToastBody} numberOfLines={2}>
        {u.card.body}
      </Text>
      {from ? <Text style={styles.cardToastFrom}>{from}</Text> : null}
    </Pressable>
  );
}

type IntentBarProps = {
  count: number;
  blocked: boolean;
  busy: boolean;
  initialIntent: string;
  reason: string | null;
  onClear: () => void;
  onRewrite: (intent: string) => void;
};

function IntentBar({ count, blocked, busy, initialIntent, reason, onClear, onRewrite }: IntentBarProps) {
  const [intent, setIntent] = useState(initialIntent);
  const gate = useAiGate();
  const ready = intent.trim().length > 0 && !blocked && !busy && gate.ok;
  return (
    <View style={styles.intentBar}>
      {gate.reason ? <Text style={styles.warn}>{gate.reason}</Text> : null}
      {reason ? (
        <Text style={styles.picked} numberOfLines={2}>
          <Text style={{ fontFamily: fonts.sansBold }}>Agent picked these</Text> · {reason}
        </Text>
      ) : null}
      {blocked ? <Text style={styles.warn}>Only prose can be rewritten. Leave scene breaks and notes out of the selection.</Text> : null}
      <Text style={styles.intentLabel} nativeID="intent-label">
        {count === 1 ? 'What should change in this paragraph?' : `What should change in these ${count} paragraphs?`}
      </Text>
      <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center' }}>
        <TextInput
          aria-label="What should change"
          value={intent}
          onChangeText={setIntent}
          style={[styles.intentInput, { flex: 1 }]}
          onSubmitEditing={() => ready && onRewrite(intent.trim())}
        />
        <MicButton value={intent} onChange={setIntent} disabled={busy} />
      </View>
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <Button label="Clear" onPress={onClear} disabled={busy} style={{ minHeight: 50 }} />
        <Button
          label={busy ? 'Writing…' : count === 1 ? 'Rewrite 1 paragraph' : `Rewrite ${count} paragraphs`}
          kind="primary"
          disabled={!ready}
          onPress={() => onRewrite(intent.trim())}
          style={{ flex: 1, minHeight: 50 }}
        />
      </View>
    </View>
  );
}

function SectionList({
  sections,
  labelOf,
  tagOf,
  pendingOf,
  heading,
  currentId,
  onPick,
  onManage,
  onNewPost,
}: {
  sections: Section[];
  labelOf: (s: Section) => string;
  tagOf: (s: Section) => string | null;
  pendingOf: (s: Section) => number;
  heading: string;
  currentId: string | null;
  onPick: (id: string) => void;
  onManage: () => void;
  onNewPost?: () => void;
}) {
  return (
    <ScrollView style={styles.chapters} contentContainerStyle={{ paddingHorizontal: space.lg, paddingVertical: space.xl, gap: space.xs }}>
      <Text style={styles.chaptersLabel}>{heading}</Text>
      {onNewPost ? <Button label="New post" onPress={onNewPost} style={{ marginBottom: space.sm }} /> : null}
      {sections.map((s) => (
        <Pressable
          key={s.id}
          accessibilityRole="button"
          accessibilityState={{ selected: s.id === currentId }}
          onPress={() => onPick(s.id)}
          style={[styles.chapter, s.id === currentId && styles.chapterOn]}>
          <View style={styles.chapterRow}>
            <Text style={[styles.chapterText, s.id === currentId && styles.chapterTextOn, { flex: 1 }]} numberOfLines={2}>
              {labelOf(s)}
            </Text>
            <ReviewChip n={pendingOf(s)} />
          </View>
          {tagOf(s) ? <Text style={[styles.postTag, s.id === currentId && styles.chapterTextOn]}>{tagOf(s)}</Text> : null}
        </Pressable>
      ))}
      <Button label="Manage" kind="plain" onPress={onManage} />
    </ScrollView>
  );
}

function ReviewChip({ n }: { n: number }) {
  if (!n) return null;
  return (
    <Text style={styles.reviewChip} accessibilityLabel={`${n} to review`}>
      {n} to review
    </Text>
  );
}

type SectionDialogProps = {
  visible: boolean;
  onClose: () => void;
  sections: Section[];
  labelOf: (s: Section) => string;
  tagOf: (s: Section) => string | null;
  pendingOf: (s: Section) => number;
  current: Section | null;
  unit: string;
  onPick: (id: string) => void;
  onNewPost?: () => void;
  onCopyPost?: (id: string) => void;
};

function SectionDialog({ visible, onClose, sections, labelOf, tagOf, pendingOf, current, unit, onPick, onNewPost, onCopyPost }: SectionDialogProps) {
  const { addSection, renameSection, deleteSection } = useWorkspace();
  const [mode, setMode] = useState<'list' | 'add' | 'rename' | 'delete'>('list');
  const [label, setLabel] = useState('');
  const close = () => {
    setMode('list');
    onClose();
  };

  return (
    <Dialog
      visible={visible}
      title={
        mode === 'add'
          ? `New ${unit.toLowerCase()}`
          : mode === 'rename'
            ? `Rename ${unit.toLowerCase()}`
            : mode === 'delete'
              ? `Delete "${current ? labelOf(current) : ''}"?`
              : `${unit}s`
      }
      onClose={close}>
      {mode === 'list' ? (
        <>
          <ScrollView style={{ maxHeight: 360 }} contentContainerStyle={{ gap: space.xs }}>
            {sections.map((s) => (
              <Pressable key={s.id} accessibilityRole="button" onPress={() => onPick(s.id)} style={[styles.chapter, s.id === current?.id && styles.chapterOn]}>
                <View style={styles.chapterRow}>
                  <Text style={[styles.chapterText, s.id === current?.id && styles.chapterTextOn, { flex: 1 }]}>{labelOf(s)}</Text>
                  <ReviewChip n={pendingOf(s)} />
                </View>
                {tagOf(s) ? <Text style={[styles.postTag, s.id === current?.id && styles.chapterTextOn]}>{tagOf(s)}</Text> : null}
              </Pressable>
            ))}
          </ScrollView>
          <Button
            label={onNewPost ? 'New post' : `Add ${unit.toLowerCase()}`}
            onPress={() => {
              if (onNewPost) {
                onNewPost();
                close();
                return;
              }
              setLabel(`${unit} ${sections.length + 1}`);
              setMode('add');
            }}
          />
          {current && onCopyPost ? (
            <Button
              label="Copy to another channel"
              onPress={() => {
                onCopyPost(current.id);
                close();
              }}
            />
          ) : null}
          {current ? (
            <View style={{ flexDirection: 'row', gap: space.sm }}>
              <Button
                label="Rename"
                style={{ flex: 1 }}
                onPress={() => {
                  setLabel(current.label === NEW_POST ? labelOf(current) : current.label);
                  setMode('rename');
                }}
              />
              <Button label="Delete" style={{ flex: 1 }} disabled={sections.length < 2} onPress={() => setMode('delete')} />
            </View>
          ) : null}
        </>
      ) : mode === 'delete' ? (
        <>
          <Text style={styles.warn}>Its paragraphs are deleted with it. This can’t be undone.</Text>
          <Button
            label={`Delete ${unit.toLowerCase()}`}
            kind="danger"
            onPress={() => {
              if (current) deleteSection(current.id);
              close();
            }}
          />
          <Button label="Cancel" onPress={() => setMode('list')} />
        </>
      ) : (
        <>
          <Field label="Label" value={label} onChangeText={setLabel} autoFocus maxLength={200} />
          <Button
            label="Save"
            kind="primary"
            disabled={!label.trim()}
            onPress={async () => {
              if (mode === 'add') {
                const s = await addSection(label);
                if (s) onPick(s.id);
              } else if (current) {
                await renameSection(current.id, label);
              }
              close();
            }}
          />
        </>
      )}
    </Dialog>
  );
}

function Skeleton() {
  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']} accessibilityLabel="Loading">
      <View style={[styles.bar, { paddingLeft: space.lg }]}>
        <View style={[styles.skeleton, { width: 180, height: 20 }]} />
      </View>
      <View style={{ width: '100%', maxWidth: 760, alignSelf: 'center', padding: space.xl, gap: space.xl }}>
        {[1, 0.92, 0.97, 0.6, 1, 0.88].map((w, i) => (
          <View key={i} style={{ flexDirection: 'row', gap: space.md }}>
            <View style={[styles.skeleton, { width: 18, height: 12, marginTop: 4 }]} />
            <View style={{ flex: 1, gap: space.sm }}>
              <View style={[styles.skeleton, { width: '100%' }]} />
              <View style={[styles.skeleton, { width: `${w * 100}%` }]} />
            </View>
          </View>
        ))}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  hookChip: { borderColor: colors.glowRing, backgroundColor: colors.glowBg },
  hookOn: { borderColor: colors.ink, backgroundColor: colors.ink },
  writing: {
    position: 'absolute',
    bottom: 24,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.lg,
    minHeight: 44,
    borderRadius: radius.chip,
    backgroundColor: colors.ink,
  },
  writingText: { fontFamily: fonts.sansMedium, fontSize: 14, color: colors.paper },
  offline: {
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    backgroundColor: colors.deleteBg,
    color: colors.deleteFg,
    fontFamily: fonts.sansMedium,
    fontSize: 14,
  },
  lengthBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  lengthText: { fontFamily: fonts.sansMedium, fontSize: 13, color: colors.ink2, fontVariant: ['tabular-nums'] },
  lengthTrack: { height: 4, borderRadius: 2, backgroundColor: colors.sunk, overflow: 'hidden' },
  lengthFill: { height: 4, backgroundColor: colors.accent },
  checkChip: { minHeight: 32, justifyContent: 'center', paddingHorizontal: space.md, borderRadius: radius.chip, borderWidth: 1, borderColor: colors.line },
  checkChipHit: { borderColor: colors.deleteFg, backgroundColor: colors.deleteBg },
  checkChipOn: { backgroundColor: colors.deleteFg, borderColor: colors.deleteFg },
  checkChipText: { fontFamily: fonts.sansMedium, fontSize: 13, color: colors.muted },
  cardToasts: { position: 'absolute', left: space.lg, right: space.lg, bottom: 24, gap: space.sm, alignItems: 'center' },
  cardToast: {
    width: '100%',
    maxWidth: 480,
    gap: 2,
    padding: space.md,
    paddingHorizontal: space.lg,
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: colors.glowRing,
    backgroundColor: colors.surface,
    boxShadow: '0 8px 24px rgba(30,26,21,0.16)',
  },
  cardToastHead: { fontFamily: fonts.sansBold, fontSize: 13, color: colors.accentDeep },
  cardToastSub: { fontFamily: fonts.sansMedium, fontSize: 13, color: colors.ink2 },
  cardToastBody: { fontFamily: fonts.sans, fontSize: 14, lineHeight: 20, color: colors.ink },
  cardToastFrom: { fontFamily: fonts.sans, fontSize: 12, color: colors.muted },
  picked: {
    alignSelf: 'flex-start',
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
    borderRadius: radius.chip,
    overflow: 'hidden',
    backgroundColor: colors.glowBg,
    fontFamily: fonts.sans,
    fontSize: 13,
    color: colors.accentDeep,
  },
  safe: { flex: 1, backgroundColor: colors.paper },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    minHeight: 60,
    paddingHorizontal: space.sm,
    paddingVertical: space.xs,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
    backgroundColor: colors.paper,
  },
  title: { fontFamily: fonts.serifBold, fontSize: 18, lineHeight: 24, color: colors.ink },
  picker: { minHeight: 24, flexDirection: 'row', alignItems: 'center', gap: 2, alignSelf: 'flex-start' },
  pickerText: { fontFamily: fonts.sans, fontSize: 13, color: colors.muted, flexShrink: 1 },
  bibleButton: {
    width: minTouch,
    height: minTouch,
    borderRadius: radius.chip,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    position: 'absolute',
    top: 2,
    right: 0,
    minWidth: 18,
    paddingHorizontal: 5,
    borderRadius: 9,
    overflow: 'hidden',
    backgroundColor: colors.accent,
    color: colors.surface,
    fontFamily: fonts.sansBold,
    fontSize: 11,
    lineHeight: 18,
    textAlign: 'center',
  },
  badgeQuiet: { backgroundColor: colors.sunk, color: colors.ink2 },
  body: { flex: 1, flexDirection: 'row' },
  page: { flex: 1, maxWidth: 820, width: '100%', alignSelf: 'stretch', marginHorizontal: 'auto' },
  point: {
    marginHorizontal: space.xl,
    marginTop: space.lg,
    paddingVertical: space.sm,
    paddingHorizontal: space.md,
    borderRadius: radius.control,
    backgroundColor: colors.sunk,
    fontFamily: fonts.sansMedium,
    fontSize: 15,
    color: colors.ink,
  },
  postTag: { fontFamily: fonts.sans, fontSize: 12, color: colors.muted, marginTop: 2 },
  panel: { width: 380, borderLeftWidth: 1, borderLeftColor: colors.line, backgroundColor: colors.surface },
  panelTabs: {
    flexDirection: 'row',
    gap: space.sm,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  peek: { paddingTop: space.sm, paddingHorizontal: space.md, backgroundColor: colors.paper },
  composer: {
    gap: space.sm,
    paddingTop: space.md,
    paddingBottom: space.sm,
    paddingHorizontal: space.sm,
    borderRadius: 26,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    boxShadow: '0 4px 18px rgba(30,26,21,0.10)',
  },
  talkBar: { minHeight: 28, justifyContent: 'center', paddingHorizontal: space.md },
  talkText: { fontFamily: fonts.sans, fontSize: 17, color: colors.muted },
  composerRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  composerWhere: {
    flexShrink: 1,
    marginRight: 'auto',
    fontFamily: fonts.sansMedium,
    fontSize: 13,
    color: colors.ink2,
    backgroundColor: colors.sunk,
    paddingHorizontal: space.md,
    paddingVertical: 7,
    borderRadius: radius.chip,
    overflow: 'hidden',
  },
  composerSend: { width: minTouch, height: minTouch, borderRadius: minTouch / 2, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  sheetBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingLeft: space.xl,
    paddingRight: space.sm,
    paddingVertical: space.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  sheetSub: { fontFamily: fonts.sans, fontSize: 13, color: colors.muted },
  chapters: { width: 240, flexGrow: 0, borderRightWidth: 1, borderRightColor: colors.line },
  chaptersLabel: {
    fontFamily: fonts.sansBold,
    fontSize: 12,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.muted,
    paddingHorizontal: 10,
    paddingBottom: space.sm,
  },
  chapter: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 10, paddingVertical: space.sm, borderRadius: 10 },
  chapterOn: { backgroundColor: colors.ink },
  chapterRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  reviewChip: {
    paddingHorizontal: space.sm,
    borderRadius: radius.chip,
    overflow: 'hidden',
    backgroundColor: colors.glowBg,
    color: colors.accentDeep,
    fontFamily: fonts.sansBold,
    fontSize: 11,
    lineHeight: 20,
  },
  chapterText: { fontFamily: fonts.sans, fontSize: 15, color: colors.ink },
  chapterTextOn: { fontFamily: fonts.sansBold, color: colors.paper },
  intentBar: {
    gap: space.sm,
    paddingTop: space.lg,
    paddingHorizontal: space.lg,
    paddingBottom: space.lg,
    borderTopWidth: 1,
    borderTopColor: colors.line,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    backgroundColor: colors.surface,
    boxShadow: '0 -6px 18px rgba(30,26,21,0.06)',
  },
  intentLabel: { fontFamily: fonts.sansBold, fontSize: 13, color: colors.ink2 },
  intentInput: {
    minHeight: minTouch,
    paddingHorizontal: space.lg,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    borderRadius: 22,
    fontFamily: fonts.sans,
    fontSize: 15,
    color: colors.ink,
    backgroundColor: colors.paper,
  },
  warn: { fontFamily: fonts.sans, fontSize: 15, lineHeight: 22, color: colors.ink2 },
  skeleton: { height: 14, borderRadius: 7, backgroundColor: colors.sunk },
});
