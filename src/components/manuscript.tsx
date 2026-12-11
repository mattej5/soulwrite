import * as Haptics from 'expo-haptics';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';

import { InkLines } from '@/components/thinking';
import { createContext, Fragment, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { FlatList, Keyboard, Platform, Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View, type LayoutChangeEvent, type StyleProp, type ViewProps, type ViewStyle } from 'react-native';

import { HeadingImage, InlineImage, useAddImage, useImageDropRegister, type ImageDrag, type ImageDropTarget } from '@/components/images';
import { ProposalCard } from '@/components/proposal';
import { Button, Icon, icons } from '@/components/ui';
import { emphasis, useProseStyle } from '@/lib/reading';
import { breakpoints, colors, fonts, radius, space } from '@/lib/theme';
import type { Paragraph, Revision } from '@/lib/types';
import { useWorkspace } from '@/lib/workspace';
import { inlineRuns, sourceOffset } from '../../supabase/functions/_shared/inline';

const VIEWABILITY = { itemVisiblePercentThreshold: 50 };

type Props = {
  sectionId: string;
  // Regular layouts edit on a single click; compact uses double-tap, since a single tap selects for the AI.
  clickToEdit: boolean;
  onDeleted: (p: Paragraph) => void;
  selected: string[];
  onToggle: (id: string) => void;
  focusRevisionId: string | null;
  focusParagraphId: string | null;
  // The agent picked the range: taps adjust it, and the neighbours offer "+ Tap to add".
  glow: boolean;
  // Short post checks: hits of this pattern (one capture group) are marked in the text.
  highlight?: RegExp | null;
  // The author's watch words (one capture group): a quiet underline, always on. A check highlight wins over it.
  watch?: RegExp | null;
  // A draft being written: ink lines after this paragraph (null: at the start).
  drafting?: { after: string | null; label: string } | null;
  // Paragraphs a continuity note points at. They stay marked until the author taps the manuscript.
  marked?: string[];
  markKey?: number;
  // Short post hook beat (06-templates.md): the hook paragraph is labelled; in the beat the body dims.
  hook?: { id: string | null; mode: boolean; count: string | null; over: boolean; onWriteOwn: () => void };
  onDecided: (r: Revision, action: 'keep' | 'toss') => void;
  onRedo: (r: Revision) => void;
  // Chapter heading image slot above the text (not for short posts).
  headingImage?: boolean;
  // Scrolled to the top of the screen once, without animation, when the author comes back.
  resumeParagraphId?: string | null;
  onTopParagraph?: (id: string) => void;
};

type Item = { type: 'p'; p: Paragraph } | { type: 'rev'; r: Revision };

export function isStale(r: Revision, byId: Map<string, Paragraph>) {
  if (r.status === 'stale') return true;
  if (r.range_ids.some((id) => byId.get(id)?.version !== r.base_versions[id])) return true;
  return !r.range_ids.length && r.insert_after !== null && !byId.has(r.insert_after);
}

// Pending proposals take the place of their range; insert-only proposals follow their anchor.
function layout(paragraphs: Paragraph[], revisions: Revision[]): Item[] {
  const byPara = new Map<string, Revision>();
  const after = new Map<string, Revision[]>();
  for (const r of revisions) {
    for (const id of r.range_ids) if (!byPara.has(id)) byPara.set(id, r);
    if (!r.range_ids.length && r.insert_after) after.set(r.insert_after, [...(after.get(r.insert_after) ?? []), r]);
  }
  const placed = new Set<string>();
  const items: Item[] = [];
  for (const p of paragraphs) {
    const r = byPara.get(p.id);
    if (r) {
      if (!placed.has(r.id)) {
        placed.add(r.id);
        items.push({ type: 'rev', r });
      }
      continue;
    }
    items.push({ type: 'p', p });
    for (const a of after.get(p.id) ?? []) {
      placed.add(a.id);
      items.push({ type: 'rev', r: a });
    }
  }
  return [...revisions.filter((r) => !placed.has(r.id)).map((r): Item => ({ type: 'rev', r })), ...items];
}

const DOUBLE_TAP_MS = 300;

// Dragging an image between paragraphs: each row reports where it sits, and the dragged row rides above the rest.
type CellCtx = { dragId: string | null; register: (id: string, y: number, h: number) => void };
const Cells = createContext<CellCtx>({ dragId: null, register: () => {} });

type CellProps = { item: Item; style?: StyleProp<ViewStyle>; onLayout?: (e: LayoutChangeEvent) => void; children?: React.ReactNode; onFocusCapture?: ViewProps['onFocusCapture'] };

function Cell({ item, style, onLayout, children, onFocusCapture }: CellProps) {
  const { dragId, register } = useContext(Cells);
  const id = item.type === 'p' ? item.p.id : null;
  return (
    <View
      onFocusCapture={onFocusCapture}
      style={[style, id !== null && id === dragId && { zIndex: 100 }]}
      onLayout={(e: LayoutChangeEvent) => {
        if (id) register(id, e.nativeEvent.layout.y, e.nativeEvent.layout.height);
        onLayout?.(e);
      }}>
      {children}
    </View>
  );
}

const EDGE = 90;
const SCROLL_STEP = 14;

export function Manuscript({ sectionId, clickToEdit, onDeleted, selected, onToggle, focusRevisionId, focusParagraphId, glow, highlight = null, watch = null, marked, markKey, drafting = null, hook, onDecided, onRedo, headingImage = false, resumeParagraphId = null, onTopParagraph }: Props) {
  const { bySection, numbers, saveParagraph, insertParagraphs, deleteParagraph, moveParagraph, revisions, keepRevision, tossRevision, keptIds, credit, placeImage } = useWorkspace();
  // Kept AI text the author has not edited or asked to change (docs/specs/10-soul.md).
  const untouched = (p: Paragraph) => keptIds.has(p.id) && p.version === 1 && !credit.get(p.id);
  const paragraphs = useMemo(() => bySection.get(sectionId) ?? [], [bySection, sectionId]);
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const lastTap = useRef<{ id: string; at: number } | null>(null);
  const compact = useWindowDimensions().width < breakpoints.regular;
  const list = useRef<FlatList<Item>>(null);
  const addArt = useAddImage('art', null, (img) => placeImage(img, sectionId, paragraphs[paragraphs.length - 1]?.id ?? null));

  // Image drag. `dropAfter` is the paragraph the image would sit after (null: the start; undefined: not dragging).
  // The pointer is kept in list coordinates (0 is the top of the visible list), so scrolling moves the target under it.
  const cells = useRef(new Map<string, { y: number; h: number }>());
  const scrollY = useRef(0);
  const viewH = useRef(0);
  const pointer = useRef<{ view: number; exclude: string | null } | null>(null);
  const drag = useRef<{ id: string; base: number } | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropAfter, setDropAfter] = useState<string | null | undefined>(undefined);
  const dropRef = useRef<string | null | undefined>(undefined);
  const scroller = useRef<ReturnType<typeof setInterval> | null>(null);
  const cellCtx = useMemo<CellCtx>(() => ({ dragId, register: (id, y, h) => cells.current.set(id, { y, h }) }), [dragId]);

  const target = useCallback(() => {
    const ptr = pointer.current;
    if (!ptr) return;
    const at = ptr.view + scrollY.current;
    let after: string | null = null;
    let seen = false;
    for (const p of paragraphs) {
      if (p.id === ptr.exclude) continue;
      const c = cells.current.get(p.id);
      if (!c) {
        if (seen) break;
        after = p.id;
      } else if (c.y + c.h / 2 < at) {
        seen = true;
        after = p.id;
      } else break;
    }
    if (after !== dropRef.current) {
      dropRef.current = after;
      setDropAfter(after);
    }
  }, [paragraphs]);

  // Near the top or bottom edge of the list, keep scrolling so the image can travel further than one screen.
  const autoScroll = useCallback(() => {
    if (scroller.current) return;
    scroller.current = setInterval(() => {
      const ptr = pointer.current;
      if (!ptr) return;
      const delta = ptr.view < EDGE ? -SCROLL_STEP : ptr.view > viewH.current - EDGE ? SCROLL_STEP : 0;
      if (!delta) return;
      const next = Math.max(0, scrollY.current + delta);
      scrollY.current = next;
      list.current?.scrollToOffset({ offset: next, animated: false });
      target();
    }, 16);
  }, [target]);

  const endDrag = useCallback(() => {
    if (scroller.current) clearInterval(scroller.current);
    scroller.current = null;
    const to = dropRef.current;
    pointer.current = null;
    dropRef.current = undefined;
    setDropAfter(undefined);
    return to;
  }, []);

  const dragApi = useMemo<ImageDrag>(
    () => ({
      onStart: (id) => {
        const c = cells.current.get(id);
        if (!c) return;
        drag.current = { id, base: c.y + c.h / 2 - scrollY.current };
        pointer.current = { view: drag.current.base, exclude: id };
        dropRef.current = undefined;
        setDragId(id);
        autoScroll();
      },
      onMove: (_id, dy) => {
        if (!drag.current || !pointer.current) return;
        pointer.current.view = drag.current.base + dy;
        target();
      },
      onEnd: (id) => {
        const to = endDrag();
        drag.current = null;
        setDragId(null);
        if (to !== undefined) moveParagraph(id, to);
      },
      onStep: (id, dir) => {
        const i = paragraphs.findIndex((p) => p.id === id);
        const j = i + dir;
        if (i < 0 || j < 0 || j >= paragraphs.length) return;
        // Up: after the paragraph two above (or the start). Down: after the paragraph below.
        moveParagraph(id, dir < 0 ? (paragraphs[i - 2]?.id ?? null) : paragraphs[j].id);
      },
      canStep: (id, dir) => {
        const i = paragraphs.findIndex((p) => p.id === id);
        return i >= 0 && i + dir >= 0 && i + dir < paragraphs.length;
      },
    }),
    [paragraphs, moveParagraph, target, autoScroll, endDrag],
  );

  // Art dragged in from the Images panel (wide layouts): the drop line follows the pointer while it is over the list.
  const box = useRef<ComponentRef<typeof View>>(null);
  const rect = useRef({ x: 0, y: 0, w: 0, h: 0 });
  const measure = () => box.current?.measureInWindow((x, y, w, h) => (rect.current = { x, y, w, h }));
  const registerDrop = useImageDropRegister();
  useEffect(() => {
    if (!registerDrop) return;
    const self: ImageDropTarget = {
      hover: (x, y) => {
        measure();
        const r = rect.current;
        if (x < r.x || x > r.x + r.w || y < r.y || y > r.y + r.h) {
          endDrag();
          return;
        }
        pointer.current = { view: y - r.y, exclude: null };
        target();
        autoScroll();
      },
      drop: (image) => {
        const to = endDrag();
        if (to !== undefined) placeImage(image, sectionId, to);
      },
      cancel: () => {
        endDrag();
      },
    };
    return registerDrop(self);
  }, [registerDrop, target, autoScroll, endDrag, placeImage, sectionId]);

  useEffect(
    () => () => {
      if (scroller.current) clearInterval(scroller.current);
    },
    [],
  );

  const open = useMemo(() => revisions.filter((r) => r.section_id === sectionId && (r.status === 'pending' || r.status === 'stale')), [revisions, sectionId]);
  const items = useMemo(() => layout(paragraphs, open), [paragraphs, open]);
  const byId = useMemo(() => new Map(paragraphs.map((p) => [p.id, p])), [paragraphs]);
  const chosen = new Set(selected);
  const picked = paragraphs.map((p, i) => (chosen.has(p.id) ? i : -1)).filter((i) => i >= 0);
  const lo = picked.length ? Math.min(...picked) : -1;
  const hi = picked.length ? Math.max(...picked) : -1;
  const position = new Map(paragraphs.map((p, i) => [p.id, i]));

  // Web: where in the paragraph's text the click landed, so the editor opens with the caret there.
  const caret = useRef<number | undefined>(undefined);
  function clickOffset(x: number, y: number) {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return undefined;
    const doc = document as Document & { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null };
    const at = doc.caretPositionFromPoint
      ? doc.caretPositionFromPoint(x, y)
      : (() => {
          const range = document.caretRangeFromPoint?.(x, y);
          return range ? { offsetNode: range.startContainer, offset: range.startOffset } : null;
        })();
    const node = at?.offsetNode ?? null;
    const el = (node instanceof Element ? node : node?.parentElement)?.closest('[data-para-text]');
    if (!el || !at) return undefined;
    const before = document.createRange();
    before.setStart(el, 0);
    before.setEnd(at.offsetNode, at.offset);
    return before.toString().length;
  }

  function tap(p: Paragraph, now: number) {
    if (p.kind === 'image') return;
    if (clickToEdit) return setEditing(p.id);
    if (lastTap.current?.id === p.id && now - lastTap.current.at < DOUBLE_TAP_MS) {
      onToggle(p.id);
      setEditing(p.id);
    } else if (p.kind === 'prose') {
      onToggle(p.id);
    }
    lastTap.current = { id: p.id, at: now };
  }

  async function decide(r: Revision, action: 'keep' | 'toss') {
    if (busy) return;
    setBusy(r.id);
    const ok = await (action === 'keep' ? keepRevision(r.id) : tossRevision(r.id));
    setBusy(null);
    if (!ok) return;
    if (Platform.OS !== 'web') {
      if (action === 'keep') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      else Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
    onDecided(r, action);
  }

  // Proposals from the author's own AI (spec 15) say so.
  const label = (r: Revision) => {
    const from = r.source === 'mcp' ? 'Your AI · ' : '';
    const nums = r.range_ids.map((id) => numbers.get(id)).filter((n): n is number => n !== undefined);
    if (!nums.length) return from + (r.insert_after && numbers.has(r.insert_after) ? `After ¶${numbers.get(r.insert_after)}` : 'New text');
    const lo = Math.min(...nums);
    const hi = Math.max(...nums);
    return from + (lo === hi ? `¶${lo}` : `¶${lo}–${hi}`);
  };

  useEffect(() => {
    if (!focusRevisionId) return;
    const index = items.findIndex((it) => it.type === 'rev' && it.r.id === focusRevisionId);
    if (index >= 0) list.current?.scrollToIndex({ index, viewPosition: 0.2, animated: true });
  }, [focusRevisionId, items]);

  useEffect(() => {
    if (!focusParagraphId) return;
    const index = items.findIndex((it) => it.type === 'p' && it.p.id === focusParagraphId);
    if (index >= 0) list.current?.scrollToIndex({ index, viewPosition: 0.3, animated: true });
  }, [focusParagraphId, items]);

  const resumed = useRef(false);
  useEffect(() => {
    if (resumed.current || !resumeParagraphId) return;
    const index = items.findIndex((it) => it.type === 'p' && it.p.id === resumeParagraphId);
    if (index < 0) return;
    resumed.current = true;
    setTimeout(() => list.current?.scrollToIndex({ index, viewPosition: 0, animated: false }), 50);
  }, [resumeParagraphId, items]);

  const onTop = useRef(onTopParagraph);
  useEffect(() => {
    onTop.current = onTopParagraph;
  }, [onTopParagraph]);
  const [viewable] = useState(() => ({ viewableItems }: { viewableItems: { item: Item }[] }) => {
    const first = viewableItems.find((v) => v.item.type === 'p');
    if (first && first.item.type === 'p') onTop.current?.(first.item.p.id);
  });

  const [clearedMark, setClearedMark] = useState<number | undefined>(undefined);
  const markedIds = markKey !== undefined && markKey !== clearedMark ? new Set(marked ?? []) : null;
  const clearMark = () => setClearedMark(markKey);

  const goTo = (id: string) => {
    const index = items.findIndex((it) => it.type === 'p' && it.p.id === id);
    if (index >= 0) list.current?.scrollToIndex({ index, viewPosition: 0.3, animated: true });
  };

  // Web keyboard: with one live proposal on screen, → keeps and ← tosses.
  const live = open.filter((r) => !isStale(r, byId));
  const only = live.length === 1 ? live[0] : null;
  useEffect(() => {
    if (Platform.OS !== 'web' || !only) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t?.closest?.('input, textarea, [contenteditable="true"]')) return;
      if (e.key === 'ArrowRight') decide(only, 'keep');
      else if (e.key === 'ArrowLeft') decide(only, 'toss');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Web: the wheel scrolls the manuscript wherever the pointer is, unless it is over something else that scrolls
  // (a panel, the chat, a text box) or a dialog.
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const onWheel = (e: WheelEvent) => {
      if (e.defaultPrevented || e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      const node = list.current?.getScrollableNode() as HTMLElement | undefined;
      if (!node) return;
      const start = e.target as HTMLElement | null;
      if (start?.closest?.('[aria-modal="true"], [role="dialog"]')) return;
      for (let el = start; el && el !== document.body; el = el.parentElement) {
        if (el === node) return;
        const overflow = getComputedStyle(el).overflowY;
        if ((overflow === 'auto' || overflow === 'scroll') && el.scrollHeight > el.clientHeight) return;
      }
      e.preventDefault();
      node.scrollTop += e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * node.clientHeight : e.deltaY;
    };
    window.addEventListener('wheel', onWheel, { passive: false });
    return () => window.removeEventListener('wheel', onWheel);
  }, []);

  async function startTyping() {
    const last = paragraphs[paragraphs.length - 1];
    const [p] = await insertParagraphs(sectionId, last?.id ?? null, ['']);
    caret.current = undefined;
    if (p) setEditing(p.id);
  }

  async function split(p: Paragraph, text: string) {
    const [first, ...rest] = text.split('\n');
    await saveParagraph(p.id, first);
    const created = await insertParagraphs(sectionId, p.id, rest);
    const target = created[created.length - 1];
    caret.current = 0;
    if (target) setEditing(target.id);
  }

  async function removeEmpty(p: Paragraph) {
    const idx = paragraphs.findIndex((x) => x.id === p.id);
    caret.current = undefined;
    setEditing(paragraphs[idx - 1]?.id ?? null);
    const gone = await deleteParagraph(p.id);
    if (gone) onDeleted(gone);
  }

  if (!paragraphs.length && !open.length && !hook?.mode) {
    return (
      <View>
        {headingImage ? <HeadingImage sectionId={sectionId} /> : null}
        <View style={styles.empty}>
          <Button label="Start typing" onPress={startTyping} />
        </View>
      </View>
    );
  }

  return (
    <Cells.Provider value={cellCtx}>
    <View
      ref={box}
      style={{ flex: 1 }}
      onLayout={(e) => {
        viewH.current = e.nativeEvent.layout.height;
        measure();
      }}>
    <FlatList
      ref={list}
      data={items}
      extraData={dragId}
      CellRendererComponent={Cell}
      onScroll={(e) => (scrollY.current = e.nativeEvent.contentOffset.y)}
      scrollEventThrottle={16}
      scrollEnabled={dragId === null}
      keyExtractor={(it) => (it.type === 'p' ? it.p.id : `rev-${it.r.id}`)}
      onScrollToIndexFailed={(info) => {
        list.current?.scrollToOffset({ offset: info.averageItemLength * info.index, animated: false });
        setTimeout(() => list.current?.scrollToIndex({ index: info.index, viewPosition: 0.2 }), 120);
      }}
      contentContainerStyle={[styles.list, compact && styles.listCompact]}
      keyboardShouldPersistTaps="handled"
      // Web dismisses on every scroll, which would end the edit while the author scrolls to the spot.
      keyboardDismissMode={Platform.OS === 'web' ? 'none' : 'on-drag'}
      initialNumToRender={30}
      onViewableItemsChanged={viewable}
      viewabilityConfig={VIEWABILITY}
      ListHeaderComponent={
        <>
        {headingImage ? <HeadingImage sectionId={sectionId} /> : null}
        {dropAfter === null ? <View style={styles.drop} /> : null}
        {drafting && drafting.after === null ? (
          <InkLines label={drafting.label} />
        ) : hook?.mode && !(hook.id && byId.has(hook.id)) ? (
          <View style={styles.noHook}>
            <Text style={styles.hookLabel}>Hook</Text>
            <Text style={styles.noHookText}>No hook yet. Pick one from chat, or write your own.</Text>
            <Button label="Write my own" onPress={hook.onWriteOwn} style={{ alignSelf: 'flex-start' }} />
          </View>
        ) : null}
        </>
      }
      ListFooterComponent={
        <View style={styles.footer}>
          <Pressable accessibilityRole="button" onPress={startTyping} style={({ pressed }) => [styles.add, pressed && { opacity: 0.7 }]}>
            <Icon name={icons.add} size={18} color={colors.accent} />
            <Text style={styles.addText}>Paragraph</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={addArt.start} style={({ pressed }) => [styles.add, pressed && { opacity: 0.7 }]}>
            <Icon name={icons.add} size={18} color={colors.accent} />
            <Text style={styles.addText}>Image</Text>
          </Pressable>
          {addArt.dialog}
        </View>
      }
      renderItem={({ item: it }) => {
        if (it.type === 'rev') {
          return (
            <ProposalCard
              revision={it.r}
              stale={isStale(it.r, byId)}
              label={label(it.r)}
              busy={busy === it.r.id}
              onKeep={() => decide(it.r, 'keep')}
              onToss={() => decide(it.r, 'toss')}
              onRedo={() => onRedo(it.r)}
            />
          );
        }
        const item = it.p;
        const n = numbers.get(item.id);
        const at = position.get(item.id) ?? -1;
        const on = item.kind === 'prose' && at >= lo && at <= hi && lo >= 0;
        const near = glow && item.kind === 'prose' && (at === lo - 1 || at === hi + 1);
        const isHook = hook?.id === item.id;
        const dimmed = Boolean(hook?.mode) && !isHook;
        return (
          <View pointerEvents={dimmed ? 'none' : 'auto'} style={dimmed ? { opacity: 0.35 } : undefined}>
          {isHook ? (
            <View style={styles.hookHead}>
              <Text style={styles.hookLabel}>Hook</Text>
              {hook?.count ? <Text style={[styles.hookCount, hook.over && { color: colors.deleteFg }]}>{hook.count}</Text> : null}
            </View>
          ) : null}
          <View style={[styles.row, markedIds?.has(item.id) && styles.marked, on && styles.selected, near && styles.near, isHook && styles.hookRow]}>
            {item.kind === 'prose' ? (
              <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                accessibilityLabel={n ? `Select paragraph ${n}` : 'Select paragraph'}
                onPress={() => onToggle(item.id)}
                style={styles.gutter}>
                {on ? (
                  <View style={styles.check}>
                    <Icon name={icons.check} size={14} color={colors.glowBg} />
                  </View>
                ) : (
                  <Text style={styles.number}>{n ?? ''}</Text>
                )}
              </Pressable>
            ) : (
              <View style={styles.gutter} />
            )}
            {/* The wash lives outside the editor swap so the burn-off plays after the edit is saved. */}
            <View style={styles.bodyWrap}>
            {item.kind === 'prose' ? <InkWash kept={untouched(item)} /> : null}
            {item.kind === 'image' ? (
              <InlineImage paragraphId={item.id} drag={dragApi} />
            ) : editing === item.id ? (
              <Editor
                paragraph={item}
                caret={caret.current}
                compact={compact}
                onSplit={(text) => split(item, text)}
                onEmptyBackspace={() => removeEmpty(item)}
                onDone={(body) => {
                  setEditing((cur) => (cur === item.id ? null : cur));
                  if (body !== item.body) saveParagraph(item.id, body);
                }}
              />
            ) : (
              <Pressable
                style={styles.body}
                onPress={(e) => {
                  // A tap outside the open editor ends the edit (iOS has no blur on tap, and Return splits).
                  if (editing && editing !== item.id) return Keyboard.dismiss();
                  clearMark();
                  if (glow && item.kind === 'prose') onToggle(item.id);
                  else {
                    const ev = e.nativeEvent as unknown as { clientX?: number; clientY?: number; pageX: number; pageY: number };
                    const at = clickOffset(ev.clientX ?? ev.pageX, ev.clientY ?? ev.pageY);
                    caret.current = at === undefined ? undefined : sourceOffset(item.body, at);
                    tap(item, e.timeStamp);
                  }
                }}
                // Editing needs two quick taps, which a screen reader cannot send: it gets an Edit action instead.
                accessibilityRole="button"
                accessibilityActions={[{ name: 'edit', label: 'Edit' }]}
                onAccessibilityAction={(e) => {
                  if (e.nativeEvent.actionName === 'edit') setEditing(item.id);
                }}
                accessibilityHint={[
                  untouched(item) ? 'Kept from a proposal. Not edited yet.' : '',
                  glow ? (on ? 'Removes it from the range.' : 'Adds it to the range.') : 'Use the Edit action to edit.',
                ]
                  .filter(Boolean)
                  .join(' ')}>
                {near ? <Text style={styles.nearHint}>+ Tap to add</Text> : null}
                <ParagraphText p={item} compact={compact} highlight={highlight ?? watch} soft={!highlight} />
              </Pressable>
            )}
            </View>
          </View>
          {dropAfter === item.id ? <View style={styles.drop} /> : null}
          {drafting && drafting.after === item.id ? <InkLines label={drafting.label} /> : null}
          </View>
        );
      }}
    />
    <Fingerprint paragraphs={paragraphs} keptIds={keptIds} untouched={untouched} numbers={numbers} onGo={goTo} />
    </View>
    </Cells.Provider>
  );
}

type Hand = 'written' | 'edited' | 'kept';

// docs/specs/10-soul.md, "Fingerprint strip": one tick per prose paragraph, top to bottom.
// It appears once AI text is in the section. No totals, no percentages.
function Fingerprint({
  paragraphs,
  keptIds,
  untouched,
  numbers,
  onGo,
}: {
  paragraphs: Paragraph[];
  keptIds: Set<string>;
  untouched: (p: Paragraph) => boolean;
  numbers: Map<string, number>;
  onGo: (id: string) => void;
}) {
  const [height, setHeight] = useState(0);
  const prose = paragraphs.filter((p) => p.kind === 'prose');
  const hand = (p: Paragraph): Hand => (!keptIds.has(p.id) ? 'written' : untouched(p) ? 'kept' : 'edited');
  if (!prose.some((p) => keptIds.has(p.id))) return null;

  // Short chapters stack at the top; long ones compress to fit the strip.
  const slot = Math.min(16, height / Math.max(prose.length, 1));
  const tick = Math.max(2, slot - 3);
  return (
    <View
      style={styles.strip}
      onLayout={(e) => setHeight(e.nativeEvent.layout.height)}
      accessibilityLabel="Who wrote each paragraph"
      pointerEvents="box-none">
      {height
        ? prose.map((p, i) => {
            const h = hand(p);
            const style = [styles.tick, { top: i * slot, height: tick }, h === 'kept' ? styles.tickKept : h === 'edited' ? styles.tickEdited : styles.tickWritten];
            return h === 'kept' ? (
              <Pressable
                key={p.id}
                accessibilityRole="button"
                accessibilityLabel={`Paragraph ${numbers.get(p.id) ?? ''}, kept as it was. Go to it.`}
                onPress={() => onGo(p.id)}
                hitSlop={{ left: 8, right: 8, top: 2, bottom: 2 }}
                style={style}
              />
            ) : (
              <View key={p.id} style={style} />
            );
          })
        : null}
    </View>
  );
}

const BURN_MS = 900;

// docs/specs/10-soul.md, "Ink takes over": kept-and-untouched text sits on an ochre wash.
// The first edit burns it off left to right; after that the paragraph looks like any other.
function InkWash({ kept }: { kept: boolean }) {
  const reduced = useReducedMotion();
  const gone = useSharedValue(kept ? 0 : 1);
  const was = useRef(kept);

  useEffect(() => {
    if (kept) gone.set(0);
    else if (was.current) gone.set(reduced ? 1 : withTiming(1, { duration: BURN_MS, easing: Easing.out(Easing.cubic) }));
    was.current = kept;
  }, [kept, reduced, gone]);

  const style = useAnimatedStyle(() => ({
    opacity: 1 - gone.value,
    transform: [{ scaleX: 1 - gone.value }],
  }));

  return <Animated.View pointerEvents="none" style={[styles.wash, style]} />;
}

// Web: marks the element whose text the click offset is measured in (data-para-text).
const MARK = { dataSet: { paraText: '1' } } as object;

function ParagraphText({ p, compact, highlight, soft }: { p: Paragraph; compact: boolean; highlight: RegExp | null; soft?: boolean }) {
  const size = useProseStyle(compact);
  if (p.kind === 'break') return <Text style={styles.break}>⁂</Text>;
  if (!p.body) return <Text {...MARK} style={[styles.prose, size, styles.blank]}> </Text>;
  const hl = p.kind === 'note' ? null : highlight;
  return (
    <Text {...MARK} style={[styles.prose, size, p.kind === 'note' && styles.note]}>
      {inlineRuns(p.body).map((r, i) => {
        // split with one capture group puts the hits at odd indexes.
        const parts = hl ? r.text.split(hl) : [r.text];
        const inner = parts.map((part, j) =>
          j % 2 ? (
            <Text key={j} style={soft ? styles.watchHit : styles.hit}>
              {part}
            </Text>
          ) : (
            part
          ),
        );
        const em = emphasis(size.fontFamily, r.bold, r.italic);
        return em ? (
          <Text key={i} style={em}>
            {inner}
          </Text>
        ) : (
          <Fragment key={i}>{inner}</Fragment>
        );
      })}
    </Text>
  );
}

type EditorProps = {
  paragraph: Paragraph;
  // Web: where the caret starts. Defaults to the end of the text.
  caret?: number;
  compact: boolean;
  onSplit: (text: string) => void;
  onEmptyBackspace: () => void;
  onDone: (body: string) => void;
};

function Editor({ paragraph, caret, compact, onSplit, onEmptyBackspace, onDone }: EditorProps) {
  const prose = useProseStyle(compact);
  const [text, setText] = useState(paragraph.body);
  const handled = useRef(false);
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const [grown, setGrown] = useState(0);

  // The box is as tall as its text, so the whole paragraph shows and nothing scrolls inside it.
  // Web: a textarea does not grow by itself. Measure it from its own scrollHeight after every change.
  useLayoutEffect(() => {
    if (Platform.OS !== 'web') return;
    const el = input.current as unknown as HTMLTextAreaElement | null;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [text, prose.fontSize, prose.lineHeight]);

  const [start] = useState(() => Math.min(caret ?? paragraph.body.length, paragraph.body.length));
  useLayoutEffect(() => {
    if (Platform.OS !== 'web') return;
    const el = input.current as unknown as HTMLTextAreaElement | null;
    el?.focus({ preventScroll: true });
    el?.setSelectionRange(start, start);
  }, [start]);

  const sel = useRef({ start, end: start });
  const pendingSel = useRef<{ start: number; end: number } | null>(null);
  // Web: a click on Bold or Italic must not take focus from the field, or the edit ends.
  const bar = useRef<ComponentRef<typeof View>>(null);
  useEffect(() => {
    const el = bar.current as unknown as HTMLElement | null;
    if (Platform.OS !== 'web' || !el) return;
    const hold = (e: MouseEvent) => e.preventDefault();
    el.addEventListener('mousedown', hold);
    return () => el.removeEventListener('mousedown', hold);
  }, []);
  useLayoutEffect(() => {
    const next = pendingSel.current;
    if (!next) return;
    pendingSel.current = null;
    sel.current = next;
    if (Platform.OS === 'web') {
      const el = input.current as unknown as HTMLTextAreaElement | null;
      el?.focus({ preventScroll: true });
      el?.setSelectionRange(next.start, next.end);
    } else {
      input.current?.focus();
      input.current?.setSelection(next.start, next.end);
    }
  }, [text]);

  function wrap(marker: '**' | '*') {
    const el = Platform.OS === 'web' ? (input.current as unknown as HTMLTextAreaElement | null) : null;
    const { start: a, end: b } = el ? { start: el.selectionStart, end: el.selectionEnd } : sel.current;
    const n = marker.length;
    const before = text.slice(Math.max(0, a - 3), a);
    const wrapped =
      text.slice(a - n, a) === marker &&
      text.slice(b, b + n) === marker &&
      // *italic* inside **bold**: a lone star is the italic marker only when it is not part of a pair.
      (marker === '**' || before === '***' || !before.endsWith('**'));
    const next = wrapped
      ? text.slice(0, a - n) + text.slice(a, b) + text.slice(b + n)
      : text.slice(0, a) + marker + text.slice(a, b) + marker + text.slice(b);
    const shift = wrapped ? -n : n;
    pendingSel.current = { start: a + shift, end: b + shift };
    setText(next);
  }


  return (
    <View>
    <TextInput
      ref={input}
      scrollEnabled={false}
      onContentSizeChange={(e) => setGrown(e.nativeEvent.contentSize.height)}
      autoFocus
      multiline
      value={text}
      aria-label="Edit paragraph"
      onChangeText={(next) => {
        if (next.includes('\n')) {
          handled.current = true;
          onSplit(next);
        } else {
          setText(next);
        }
      }}
      onSelectionChange={(e) => {
        sel.current = e.nativeEvent.selection;
      }}
      onKeyPress={(e) => {
        const key = e.nativeEvent as unknown as { key: string; metaKey?: boolean; ctrlKey?: boolean };
        if ((key.metaKey || key.ctrlKey) && (key.key === 'b' || key.key === 'i')) {
          e.preventDefault();
          return wrap(key.key === 'b' ? '**' : '*');
        }
        if (e.nativeEvent.key === 'Backspace' && text === '') {
          handled.current = true;
          onEmptyBackspace();
        }
      }}
      onBlur={() => {
        if (!handled.current) onDone(text);
      }}
      style={[styles.prose, prose, styles.editor, paragraph.kind === 'note' && styles.note, Platform.OS !== 'web' && grown ? { height: grown + 2 * space.xs + 2 } : null]}
    />
      <View ref={bar} style={styles.formatBar}>
        <Pressable onPress={() => wrap('**')} accessibilityRole="button" accessibilityLabel="Bold" style={styles.formatButton}>
          <Text style={[styles.formatText, { fontFamily: fonts.sansBold }]}>B</Text>
        </Pressable>
        <Pressable onPress={() => wrap('*')} accessibilityRole="button" accessibilityLabel="Italic" style={styles.formatButton}>
          <Text style={[styles.formatText, { fontFamily: fonts.serifItalic }]}>I</Text>
        </Pressable>
        <Text style={styles.formatHint}>{Platform.OS === 'web' ? '**bold**  *italic*  ⌘B  ⌘I' : '**bold**  *italic*'}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  hookHead: { flexDirection: 'row', alignItems: 'baseline', gap: space.sm, marginLeft: 48, marginTop: space.sm },
  hookLabel: { fontFamily: fonts.sansBold, fontSize: 12, color: colors.accentDeep, textTransform: 'uppercase', letterSpacing: 0.6 },
  hookCount: { fontFamily: fonts.sans, fontSize: 12, color: colors.muted, fontVariant: ['tabular-nums'] },
  hookRow: { borderBottomWidth: 1, borderBottomColor: colors.line, paddingBottom: space.sm, marginBottom: space.sm },
  noHook: { marginLeft: 48, marginVertical: space.md, gap: space.sm, padding: space.lg, borderRadius: radius.card, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.glowRing },
  noHookText: { fontFamily: fonts.sans, fontSize: 15, color: colors.ink2 },
  drop: { height: 4, marginLeft: 48, marginVertical: space.xs, borderRadius: 2, backgroundColor: colors.accent },
  strip: { position: 'absolute', top: space.xl, bottom: space.xl, right: 6, width: 6 },
  tick: { position: 'absolute', left: 0, right: 0, borderRadius: 2 },
  tickWritten: { backgroundColor: colors.lineStrong },
  tickEdited: { backgroundColor: colors.lineStrong, borderLeftWidth: 2, borderLeftColor: colors.glowRing },
  tickKept: { backgroundColor: colors.glowRing },
  bodyWrap: { flex: 1 },
  wash: {
    position: 'absolute',
    top: 2,
    bottom: 2,
    left: -space.sm,
    right: 0,
    borderRadius: radius.control,
    borderLeftWidth: 3,
    borderLeftColor: colors.glowRing,
    backgroundColor: 'rgba(246, 226, 184, 0.45)',
    transformOrigin: 'right',
  },
  hit: { backgroundColor: colors.deleteBg, color: colors.deleteFg },
  watchHit: { textDecorationLine: 'underline', textDecorationStyle: 'dotted', textDecorationColor: colors.accent },
  near: { borderWidth: 1, borderStyle: 'dashed', borderColor: colors.glowRing, borderRadius: radius.control },
  nearHint: { fontFamily: fonts.sansMedium, fontSize: 12, color: colors.accent, marginBottom: 2 },
  list: { paddingTop: space.xxl, paddingRight: space.xxxl, paddingLeft: space.sm, paddingBottom: 160 },
  listCompact: { paddingTop: space.xl, paddingRight: space.lg, paddingLeft: space.xs },
  row: { flexDirection: 'row', alignItems: 'flex-start', borderRadius: radius.control, marginBottom: space.xs },
  selected: { backgroundColor: colors.glowBg, boxShadow: `0 0 0 2px ${colors.glowRing}` },
  marked: { backgroundColor: 'rgba(246, 226, 184, 0.55)', boxShadow: `inset 3px 0 0 ${colors.accent}` },
  gutter: { width: 48, minHeight: 44, alignItems: 'flex-end', paddingRight: space.md },
  number: {
    paddingTop: 13,
    textAlign: 'right',
    fontFamily: fonts.sans,
    fontSize: 12,
    color: colors.muted,
    fontVariant: ['tabular-nums'],
  },
  check: {
    marginTop: 10,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: { flex: 1, paddingVertical: space.sm, paddingRight: space.sm, borderRadius: radius.control },
  prose: { fontFamily: fonts.serif, fontSize: 18, lineHeight: 29, color: colors.ink },
  proseCompact: { fontSize: 17, lineHeight: 27 },
  blank: { color: colors.muted },
  note: { fontStyle: 'italic', paddingLeft: space.lg, borderLeftWidth: 2, borderLeftColor: colors.line, color: colors.ink2 },
  break: { textAlign: 'center', fontSize: 18, letterSpacing: 6, color: colors.muted, paddingVertical: space.md },
  editor: {
    marginVertical: space.xs,
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: colors.glowRing,
    backgroundColor: colors.surface,
    textAlignVertical: 'top',
    boxShadow: `0 0 0 3px ${colors.glowBg}`,
  },
  empty: {
    margin: space.xl,
    padding: space.xxl,
    gap: space.lg,
    alignItems: 'flex-start',
    borderRadius: radius.card,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.lineStrong,
  },
  emptyText: { fontFamily: fonts.serif, fontSize: 18, lineHeight: 29, color: colors.ink2 },
  add: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    alignSelf: 'flex-start',
    minHeight: 44,
    marginTop: space.md,
    paddingRight: space.md,
  },
  footer: { flexDirection: 'row', flexWrap: 'wrap', marginLeft: 48, gap: space.md },
  formatBar: { flexDirection: 'row', alignItems: 'center', gap: space.xs, marginBottom: space.xs },
  formatButton: { minWidth: 36, minHeight: 32, alignItems: 'center', justifyContent: 'center', borderRadius: radius.control, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface },
  formatText: { fontSize: 15, color: colors.ink },
  formatHint: { marginLeft: space.sm, fontFamily: fonts.sans, fontSize: 12, color: colors.muted },
  addText: { fontFamily: fonts.sansMedium, fontSize: 15, color: colors.accent },
});
