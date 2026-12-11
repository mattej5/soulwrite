import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { extractBible } from './ai';
import { supabase } from './supabase';
import type { CardKind } from './templates';
import { removeFiles } from './images';
import { keptCredit, type KeptRevision } from './soul';
import type { BibleCard, CardHistory, CardUpdate, ImageKind, Paragraph, ParagraphMedia, Project, Revision, Section, StoryImage } from './types';

const PAGE = 1000;
const GAP = 1024;

function db() {
  if (!supabase) throw new Error('Supabase is not configured.');
  return supabase;
}

async function fetchParagraphs(sectionIds: string[]): Promise<Paragraph[]> {
  if (!sectionIds.length) return [];
  const rows: Paragraph[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db()
      .from('paragraphs')
      .select('id, section_id, position, kind, body, media, version, updated_at')
      .in('section_id', sectionIds)
      .order('section_id')
      .order('position')
      .range(from, from + PAGE - 1);
    if (error) throw error;
    rows.push(...(data as Paragraph[]));
    if (data.length < PAGE) return rows;
  }
}

type Loaded = { project: Project; sections: Section[]; cards: BibleCard[]; paragraphs: Paragraph[]; revisions: Revision[]; kept: KeptRevision[]; images: StoryImage[] };

async function loadProject(projectId: string): Promise<Loaded | { error: string }> {
  try {
    const [p, s, c, r, k, im] = await Promise.all([
      db().from('projects').select('*').eq('id', projectId).single(),
      db().from('sections').select('*').eq('project_id', projectId).order('position'),
      db().from('bible_cards').select('*').eq('project_id', projectId).order('created_at'),
      db().from('revisions').select('*').eq('project_id', projectId).in('status', ['pending', 'stale']).order('created_at'),
      db().from('revisions').select('id, result_ids, original, proposed').eq('project_id', projectId).eq('status', 'kept').order('created_at'),
      db().from('story_images').select('*').eq('project_id', projectId).order('created_at'),
    ]);
    for (const x of [p, s, c, r, k, im]) if (x.error) throw x.error;
    const sections = s.data as Section[];
    return {
      project: p.data as Project,
      sections,
      cards: c.data as BibleCard[],
      revisions: r.data as Revision[],
      kept: k.data as KeptRevision[],
      images: im.data as StoryImage[],
      paragraphs: await fetchParagraphs(sections.map((x) => x.id)),
    };
  } catch (e) {
    return { error: e instanceof Error ? e.message : 'Could not load the project.' };
  }
}

// Prose paragraphs are numbered across the project in section order. Alternative sections
// (a variant group) each start from the same number; numbering continues after the default one.
export function displayNumbers(sections: Section[], bySection: Map<string, Paragraph[]>) {
  const numbers = new Map<string, number>();
  let n = 0;
  const groupStart = new Map<string, number>();
  const groupEnd = new Map<string, number>();
  for (const s of sections) {
    let start = n;
    if (s.variant_group) {
      if (!groupStart.has(s.variant_group)) groupStart.set(s.variant_group, n);
      start = groupStart.get(s.variant_group)!;
    }
    let k = start;
    for (const p of bySection.get(s.id) ?? []) {
      if (p.kind === 'prose') numbers.set(p.id, ++k);
    }
    if (s.variant_group) {
      if (s.is_default_variant) groupEnd.set(s.variant_group, k);
      n = groupEnd.get(s.variant_group) ?? Math.max(n, k);
    } else {
      n = k;
    }
  }
  return numbers;
}

export type NewCard = {
  kind: CardKind;
  subject: string | null;
  body: string;
  author_owned: boolean;
  thread_state?: 'open' | 'paid_off' | null;
  origin?: 'author' | 'interview';
};

type WorkspaceState = {
  project: Project | null;
  sections: Section[];
  bySection: Map<string, Paragraph[]>;
  numbers: Map<string, number>;
  cards: BibleCard[];
  loading: boolean;
  error: string | null;
  clearError: () => void;
  reload: () => Promise<void>;
  updateProject: (patch: Partial<Project>) => Promise<void>;
  saveParagraph: (id: string, body: string) => Promise<void>;
  insertParagraphs: (sectionId: string, afterId: string | null, bodies: string[]) => Promise<Paragraph[]>;
  deleteParagraph: (id: string) => Promise<Paragraph | null>;
  // Moves a paragraph (an image, in practice) to sit after `afterId` in its own chapter (null: the start).
  moveParagraph: (id: string, afterId: string | null) => Promise<void>;
  restoreParagraph: (p: Paragraph) => Promise<void>;
  addSection: (label: string) => Promise<Section | null>;
  renameSection: (id: string, label: string) => Promise<void>;
  updateSection: (id: string, patch: Partial<Pick<Section, 'label' | 'point' | 'posted_at' | 'hook_id' | 'ready_at'>>) => Promise<void>;
  deleteSection: (id: string) => Promise<void>;
  images: StoryImage[];
  addImage: (img: { kind: ImageKind; section_id: string | null; path: string; title: string | null; alt: string; width: number | null; height: number | null }) => Promise<StoryImage | null>;
  updateImage: (id: string, patch: { title: string | null; alt: string }) => Promise<void>;
  // Removes the library entry, its file, and any place it sits in a chapter.
  deleteImage: (id: string) => Promise<void>;
  // Art goes into a chapter as an image paragraph after `afterId` (null: the start).
  placeImage: (image: StoryImage, sectionId: string, afterId: string | null) => Promise<Paragraph | null>;
  addCard: (card: NewCard) => Promise<void>;
  updateCard: (id: string, patch: Partial<BibleCard>) => Promise<void>;
  deleteCard: (id: string) => Promise<void>;
  revisions: Revision[];
  addRevision: (r: Revision) => void;
  // Pending cards from chat suggestions (spec 12).
  mergeCards: (cards: BibleCard[]) => void;
  // Ask the workspace to open the paragraph's section, scroll to it and mark `ids` (continuity notes).
  focusRequest: { id: string; ids: string[]; n: number } | null;
  requestFocus: (paragraphId: string, ids?: string[]) => void;
  // Pass the revision when it was just added: state may not hold it yet.
  keepRevision: (id: string, known?: Revision) => Promise<boolean>;
  tossRevision: (id: string) => Promise<boolean>;
  undoRevision: (id: string) => Promise<boolean>;
  // Bible changes made by extract-bible after a keep, newest last. The UI shows a toast per entry.
  cardUpdates: CardUpdate[];
  dismissCardUpdate: (key: string) => void;
  // Cards changed by the last keeps; the bible shows them first with a ring for 60 seconds.
  freshCards: Set<string>;
  // Paragraphs a keep created (docs/specs/10-soul.md). Untouched while their version is still 1.
  keptIds: Set<string>;
  // How much of each kept paragraph's text, as kept, is the author's (0 to 1). See src/lib/soul.ts.
  credit: Map<string, number>;
  loadCardHistory: () => Promise<CardHistory[]>;
  restoreCard: (historyId: number) => Promise<boolean>;
};

const FRESH_MS = 60_000;

const KEEP_REFUSED: Record<string, string> = {
  stale: 'The text changed after this proposal was made. Toss it, or ask again.',
  image_in_range: 'This range holds an image, so it can’t be replaced.',
  changed_after_keep: 'That text was edited after Keep, so Undo is off. Paragraph history still has the old text.',
};

const Ctx = createContext<WorkspaceState | null>(null);

export function useWorkspace() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useWorkspace outside WorkspaceProvider');
  return v;
}

export function WorkspaceProvider({ projectId, children }: { projectId: string; children: ReactNode }) {
  const [project, setProject] = useState<Project | null>(null);
  const [sections, setSections] = useState<Section[]>([]);
  const [paragraphs, setParagraphs] = useState<Paragraph[]>([]);
  const [cards, setCards] = useState<BibleCard[]>([]);
  const [revisions, setRevisions] = useState<Revision[]>([]);
  const [images, setImages] = useState<StoryImage[]>([]);
  const [cardUpdates, setCardUpdates] = useState<CardUpdate[]>([]);
  const [freshCards, setFreshCards] = useState<Set<string>>(new Set());
  const [kept, setKept] = useState<KeptRevision[]>([]);
  const credit = useMemo(() => keptCredit(kept), [kept]);
  const keptIds = useMemo(() => new Set(credit.keys()), [credit]);
  const [focusRequest, setFocusRequest] = useState<{ id: string; ids: string[]; n: number } | null>(null);
  const requestFocus = useCallback(
    (id: string, ids?: string[]) => setFocusRequest((f) => ({ id, ids: ids ?? [id], n: (f?.n ?? 0) + 1 })),
    [],
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const apply = useCallback((r: Loaded | { error: string }) => {
    if ('error' in r) setError(r.error);
    else {
      setProject(r.project);
      setSections(r.sections);
      setCards(r.cards);
      setRevisions(r.revisions);
      setKept(r.kept);
      setParagraphs(r.paragraphs);
      setImages(r.images);
    }
    setLoading(false);
  }, []);

  const reload = useCallback(() => loadProject(projectId).then(apply), [projectId, apply]);

  useEffect(() => {
    let live = true;
    loadProject(projectId).then((r) => live && apply(r));
    return () => {
      live = false;
    };
  }, [projectId, apply]);

  // Live sync: changes from another device or the author's own AI land without a refresh.
  // Paragraph edits merge row by row; anything else reloads the project once things go quiet.
  const sectionIds = useRef(new Set<string>());
  useEffect(() => {
    sectionIds.current = new Set(sections.map((x) => x.id));
  }, [sections]);
  useEffect(() => {
    if (!supabase) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const soon = () => {
      clearTimeout(timer);
      timer = setTimeout(reload, 400);
    };
    const byProject = `project_id=eq.${projectId}`;
    // A fresh topic each time: removeChannel is async, and supabase.channel() hands back a channel still subscribed
    // under the same name, which throws when we add listeners to it.
    const channel = supabase
      .channel(`project:${projectId}:${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'paragraphs' }, (e) => {
        if (e.eventType === 'DELETE') {
          const id = (e.old as { id?: string }).id;
          if (id) setParagraphs((ps) => ps.filter((p) => p.id !== id));
          return;
        }
        const row = e.new as Paragraph;
        if (!sectionIds.current.has(row.section_id)) return;
        const p: Paragraph = { id: row.id, section_id: row.section_id, position: row.position, kind: row.kind, body: row.body, media: row.media, version: row.version, updated_at: row.updated_at };
        setParagraphs((ps) => (ps.some((x) => x.id === p.id) ? ps.map((x) => (x.id === p.id ? p : x)) : [...ps, p]));
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'revisions', filter: byProject }, soon)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bible_cards', filter: byProject }, soon)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'sections', filter: byProject }, soon)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'story_images', filter: byProject }, soon)
      .subscribe();
    const app = AppState.addEventListener('change', (state) => state === 'active' && reload());
    return () => {
      clearTimeout(timer);
      app.remove();
      supabase?.removeChannel(channel);
    };
  }, [projectId, reload]);

  const bySection = useMemo(() => {
    const m = new Map<string, Paragraph[]>();
    for (const p of paragraphs) m.set(p.section_id, [...(m.get(p.section_id) ?? []), p]);
    for (const list of m.values()) list.sort((a, b) => a.position - b.position);
    return m;
  }, [paragraphs]);

  const numbers = useMemo(() => displayNumbers(sections, bySection), [sections, bySection]);

  // Writes go to the database first; on failure the error shows and local state reloads.
  const guard = useCallback(
    async <T,>(fn: () => Promise<T>, fallback: T): Promise<T> => {
      try {
        return await fn();
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Could not save.');
        await reload();
        return fallback;
      }
    },
    [reload],
  );

  const saveParagraph = useCallback(
    (id: string, body: string) =>
      guard(async () => {
        setParagraphs((ps) => ps.map((p) => (p.id === id && p.body !== body ? { ...p, body, version: p.version + 1 } : p)));
        const { error } = await db().from('paragraphs').update({ body }).eq('id', id);
        if (error) throw error;
      }, undefined),
    [guard],
  );

  const insertParagraphs = useCallback(
    (sectionId: string, afterId: string | null, bodies: string[], image?: ParagraphMedia) =>
      guard(async () => {
        let list = bySection.get(sectionId) ?? [];
        const idx = afterId ? list.findIndex((p) => p.id === afterId) : -1;
        const n = bodies.length;
        if (idx >= 0 && list[idx + 1] && (list[idx + 1].position - list[idx].position) / (n + 1) < 1e-6) {
          const { error } = await db().rpc('renumber_section', { s: sectionId });
          if (error) throw error;
          list = list.map((p, i) => ({ ...p, position: (i + 1) * GAP }));
          const renumbered = list;
          setParagraphs((ps) => [...ps.filter((p) => p.section_id !== sectionId), ...renumbered]);
        }
        const lo = idx >= 0 ? list[idx].position : null;
        const hi = list[idx + 1]?.position ?? null;
        const at = (i: number) =>
          lo === null && hi === null ? GAP * (i + 1)
          : lo === null ? hi! - GAP * (n - i)
          : hi === null ? lo + GAP * (i + 1)
          : lo + ((hi - lo) * (i + 1)) / (n + 1);
        const rows = bodies.map((body, i) => ({ section_id: sectionId, position: at(i), body, ...(image ? { kind: 'image' as const, media: image } : {}) }));
        const { data, error } = await db()
          .from('paragraphs')
          .insert(rows)
          .select('id, section_id, position, kind, body, media, version, updated_at');
        if (error) throw error;
        setParagraphs((ps) => [...ps, ...(data as Paragraph[])]);
        return data as Paragraph[];
      }, []),
    [bySection, guard],
  );

  const deleteParagraph = useCallback(
    (id: string) =>
      guard(async () => {
        const gone = paragraphs.find((p) => p.id === id) ?? null;
        setParagraphs((ps) => ps.filter((p) => p.id !== id));
        const { error } = await db().from('paragraphs').delete().eq('id', id);
        if (error) throw error;
        return gone;
      }, null),
    [guard, paragraphs],
  );

  const moveParagraph = useCallback(
    (id: string, afterId: string | null) =>
      guard(async () => {
        const moved = paragraphs.find((p) => p.id === id);
        if (!moved || afterId === id) return;
        let list = (bySection.get(moved.section_id) ?? []).filter((p) => p.id !== id);
        const idx = afterId ? list.findIndex((p) => p.id === afterId) : -1;
        if (afterId && idx < 0) return;
        if ((bySection.get(moved.section_id) ?? []).findIndex((p) => p.id === id) === idx + 1) return;
        if (idx >= 0 && list[idx + 1] && (list[idx + 1].position - list[idx].position) / 2 < 1e-6) {
          const { error } = await db().rpc('renumber_section', { s: moved.section_id });
          if (error) throw error;
          list = list.map((p, i) => ({ ...p, position: (i + 1) * GAP }));
        }
        const lo = idx >= 0 ? list[idx].position : null;
        const hi = list[idx + 1]?.position ?? null;
        const position = lo === null && hi === null ? GAP : lo === null ? hi! - GAP : hi === null ? lo + GAP : (lo + hi) / 2;
        setParagraphs((ps) => ps.map((p) => (p.id === id ? { ...p, position } : p)));
        const { error } = await db().from('paragraphs').update({ position }).eq('id', id);
        if (error) throw error;
      }, undefined),
    [bySection, guard, paragraphs],
  );

  const restoreParagraph = useCallback(
    (p: Paragraph) =>
      guard(async () => {
        const { data, error } = await db()
          .from('paragraphs')
          .insert({ id: p.id, section_id: p.section_id, position: p.position, kind: p.kind, body: p.body, media: p.media ?? null })
          .select('id, section_id, position, kind, body, media, version, updated_at')
          .single();
        if (error) throw error;
        setParagraphs((ps) => [...ps, data as Paragraph]);
      }, undefined),
    [guard],
  );

  const addSection = useCallback(
    (label: string) =>
      guard(async () => {
        const position = Math.max(0, ...sections.map((s) => s.position)) + 1;
        const { data, error } = await db()
          .from('sections')
          .insert({ project_id: projectId, position, label: label.trim() })
          .select('*')
          .single();
        if (error) throw error;
        setSections((ss) => [...ss, data as Section]);
        return data as Section;
      }, null),
    [guard, projectId, sections],
  );

  const renameSection = useCallback(
    (id: string, label: string) =>
      guard(async () => {
        setSections((ss) => ss.map((s) => (s.id === id ? { ...s, label: label.trim() } : s)));
        const { error } = await db().from('sections').update({ label: label.trim() }).eq('id', id);
        if (error) throw error;
      }, undefined),
    [guard],
  );

  const updateSection = useCallback(
    (id: string, patch: Partial<Pick<Section, 'label' | 'point' | 'posted_at' | 'hook_id' | 'ready_at'>>) =>
      guard(async () => {
        setSections((ss) => ss.map((s) => (s.id === id ? { ...s, ...patch } : s)));
        const { error } = await db().from('sections').update(patch).eq('id', id);
        if (error) throw error;
      }, undefined),
    [guard],
  );

  const deleteSection = useCallback(
    (id: string) =>
      guard(async () => {
        const files = images.filter((i) => i.section_id === id).map((i) => i.path);
        setSections((ss) => ss.filter((s) => s.id !== id));
        setParagraphs((ps) => ps.filter((p) => p.section_id !== id));
        setImages((is) => is.filter((i) => i.section_id !== id));
        const { error } = await db().from('sections').delete().eq('id', id);
        if (error) throw error;
        await removeFiles(files);
      }, undefined),
    [guard, images],
  );

  const addImage = useCallback(
    (img: { kind: ImageKind; section_id: string | null; path: string; title: string | null; alt: string; width: number | null; height: number | null }) =>
      guard(async () => {
        const { data, error } = await db()
          .from('story_images')
          .insert({ ...img, project_id: projectId })
          .select('*')
          .single();
        if (error) {
          await removeFiles([img.path]);
          throw error;
        }
        setImages((is) => [...is, data as StoryImage]);
        return data as StoryImage;
      }, null),
    [guard, projectId],
  );

  const updateImage = useCallback(
    (id: string, patch: { title: string | null; alt: string }) =>
      guard(async () => {
        setImages((is) => is.map((i) => (i.id === id ? { ...i, ...patch } : i)));
        const { error } = await db().from('story_images').update(patch).eq('id', id);
        if (error) throw error;
        // Placed copies carry the alt text and caption with them.
        const placed = paragraphs.filter((p) => p.kind === 'image' && p.media?.image_id === id);
        for (const p of placed) {
          const media = { ...p.media!, alt: patch.alt, caption: patch.title ?? undefined };
          setParagraphs((ps) => ps.map((x) => (x.id === p.id ? { ...x, media } : x)));
          const { error: e } = await db().from('paragraphs').update({ media }).eq('id', p.id);
          if (e) throw e;
        }
      }, undefined),
    [guard, paragraphs],
  );

  const deleteImage = useCallback(
    (id: string) =>
      guard(async () => {
        const img = images.find((i) => i.id === id);
        if (!img) return;
        setImages((is) => is.filter((i) => i.id !== id));
        setParagraphs((ps) => ps.filter((p) => !(p.kind === 'image' && p.media?.image_id === id)));
        const { error: pe } = await db().from('paragraphs').delete().eq('media->>image_id', id);
        if (pe) throw pe;
        const { error } = await db().from('story_images').delete().eq('id', id);
        if (error) throw error;
        await removeFiles([img.path]);
      }, undefined),
    [guard, images],
  );

  const placeImage = useCallback(
    async (image: StoryImage, sectionId: string, afterId: string | null) => {
      const media: ParagraphMedia = {
        path: image.path,
        alt: image.alt,
        caption: image.title ?? undefined,
        width: image.width ?? undefined,
        height: image.height ?? undefined,
        image_id: image.id,
      };
      const [p] = await insertParagraphs(sectionId, afterId, [''], media);
      return p ?? null;
    },
    [insertParagraphs],
  );

  const addCard = useCallback(
    (card: NewCard) =>
      guard(async () => {
        const { data, error } = await db()
          .from('bible_cards')
          .insert({ origin: 'author', ...card, project_id: projectId })
          .select('*')
          .single();
        if (error) throw error;
        setCards((cs) => [...cs, data as BibleCard]);
      }, undefined),
    [guard, projectId],
  );

  const updateCard = useCallback(
    (id: string, patch: Partial<BibleCard>) =>
      guard(async () => {
        const { data, error } = await db().from('bible_cards').update(patch).eq('id', id).select('*').single();
        if (error) throw error;
        setCards((cs) => cs.map((c) => (c.id === id ? (data as BibleCard) : c)));
      }, undefined),
    [guard],
  );

  const deleteCard = useCallback(
    (id: string) =>
      guard(async () => {
        setCards((cs) => cs.filter((c) => c.id !== id));
        const { error } = await db().from('bible_cards').delete().eq('id', id);
        if (error) throw error;
      }, undefined),
    [guard],
  );

  const updateProject = useCallback(
    (patch: Partial<Project>) =>
      guard(async () => {
        setProject((p) => (p ? { ...p, ...patch } : p));
        const { error } = await db().from('projects').update(patch).eq('id', projectId);
        if (error) throw error;
      }, undefined),
    [guard, projectId],
  );

  const refreshSection = useCallback(async (sectionId: string) => {
    const fresh = await fetchParagraphs([sectionId]);
    setParagraphs((ps) => [...ps.filter((p) => p.section_id !== sectionId), ...fresh]);
  }, []);

  const addRevision = useCallback((r: Revision) => setRevisions((rs) => [...rs.filter((x) => x.id !== r.id), r]), []);
  const mergeCards = useCallback((cs: BibleCard[]) => setCards((old) => [...old.filter((c) => !cs.some((x) => x.id === c.id)), ...cs]), []);

  const reloadCards = useCallback(async () => {
    const { data, error } = await db().from('bible_cards').select('*').eq('project_id', projectId).order('created_at');
    if (error) throw error;
    setCards(data as BibleCard[]);
  }, [projectId]);

  // Runs after a keep without blocking it. A failure here leaves the bible as it was.
  const syncBible = useCallback(
    async (revisionId: string, newIds: string[]) => {
      if (!newIds.length) return;
      try {
        const { applied, pending } = await extractBible({ project_id: projectId, revision_id: revisionId, new_ids: newIds });
        const changed = [...applied.map((a) => a.card), ...pending];
        if (!changed.length) return;
        setCards((cs) => [...cs.filter((c) => !changed.some((x) => x.id === c.id)), ...changed]);
        const at = Date.now();
        const ids = applied.map((a) => a.card.id);
        setFreshCards((f) => new Set([...f, ...ids]));
        setTimeout(() => setFreshCards((f) => new Set([...f].filter((id) => !ids.includes(id)))), FRESH_MS);
        setCardUpdates((us) => [
          ...us,
          ...applied.map((a, i) => ({ key: `${revisionId}-${i}`, action: a.action, card: a.card, revisionId, at })),
        ]);
      } catch {
        // The keep stands; the bible just isn't updated.
      }
    },
    [projectId],
  );

  const setStatus = (id: string, patch: Partial<Revision>) =>
    setRevisions((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  // Keep, toss and undo run as SQL functions; a refusal comes back as {ok:false, reason}.
  const decide = useCallback(
    (fn: 'keep_revision' | 'toss_revision' | 'undo_revision', id: string, known?: Revision) =>
      guard(async () => {
        const rev = known ?? revisions.find((r) => r.id === id);
        const { data, error } = await db().rpc(fn, { rev: id });
        if (error) throw error;
        if (!data.ok) {
          if (data.reason === 'stale') setStatus(id, { status: 'stale' });
          setError(KEEP_REFUSED[data.reason] ?? 'That proposal was already decided.');
          return false;
        }
        if (fn === 'keep_revision') {
          // Swap the card for the new text in one render: closing the card first shows the old paragraph for a
          // round trip, and loading the text first leaves the card with no paragraph to sit on.
          const fresh = rev ? await fetchParagraphs([rev.section_id]) : null;
          if (rev && fresh) setParagraphs((ps) => [...ps.filter((p) => p.section_id !== rev.section_id), ...fresh]);
          setStatus(id, { status: 'kept', result_ids: data.new_ids });
          if (rev) setKept((k) => [...k, { id, result_ids: data.new_ids, original: rev.original, proposed: rev.proposed }]);
          syncBible(id, data.new_ids);
        }
        else if (fn === 'toss_revision') setStatus(id, { status: 'tossed' });
        else setStatus(id, { status: data.reopened ? 'pending' : 'undone' });
        if (rev && fn === 'undo_revision' && !data.reopened) await refreshSection(rev.section_id);
        if (fn === 'undo_revision' && !data.reopened && rev) {
          setKept((k) => k.filter((x) => x.id !== id));
          setCardUpdates((us) => us.filter((u) => u.revisionId !== id));
          await reloadCards();
        }
        return true;
      }, false),
    [guard, refreshSection, reloadCards, revisions, syncBible],
  );

  const loadCardHistory = useCallback(async () => {
    const { data, error } = await db()
      .from('bible_history')
      .select('id, card_id, action, before, after, origin, changed_at')
      .eq('project_id', projectId)
      .order('id', { ascending: false })
      .limit(60);
    if (error) throw error;
    return data as CardHistory[];
  }, [projectId]);

  // restore_card puts back the card as it was before that change (or removes a card that change created).
  const restoreCard = useCallback(
    (historyId: number) =>
      guard(async () => {
        const { error } = await db().rpc('restore_card', { history_id: historyId });
        if (error) throw error;
        await reloadCards();
        return true;
      }, false),
    [guard, reloadCards],
  );

  const value: WorkspaceState = {
    project,
    sections,
    bySection,
    numbers,
    cards,
    loading,
    error,
    clearError: () => setError(null),
    reload,
    updateProject,
    saveParagraph,
    insertParagraphs,
    deleteParagraph,
    moveParagraph,
    restoreParagraph,
    addSection,
    renameSection,
    updateSection,
    deleteSection,
    images,
    addImage,
    updateImage,
    deleteImage,
    placeImage,
    addCard,
    updateCard,
    deleteCard,
    revisions,
    addRevision,
    mergeCards,
    focusRequest,
    requestFocus,
    keepRevision: (id, known) => decide('keep_revision', id, known),
    tossRevision: (id) => decide('toss_revision', id),
    undoRevision: (id) => decide('undo_revision', id),
    cardUpdates,
    dismissCardUpdate: (key) => setCardUpdates((us) => us.filter((u) => u.key !== key)),
    freshCards,
    keptIds,
    credit,
    loadCardHistory,
    restoreCard,
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
