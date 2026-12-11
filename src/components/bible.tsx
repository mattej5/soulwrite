import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';

import { ContinuityPanel } from '@/components/continuity';
import { Button, Chip, Dialog, Field, Icon, icons } from '@/components/ui';
import { templates, type CardKind } from '@/lib/templates';
import { colors, fonts, minTouch, space } from '@/lib/theme';
import type { BibleCard, CardHistory } from '@/lib/types';
import { useWorkspace } from '@/lib/workspace';

type Tab = 'all' | 'characters' | 'canon' | 'themes' | 'style' | 'threads' | 'continuity';
const TAB_KINDS: Record<Exclude<Tab, 'all' | 'continuity'>, CardKind[]> = {
  characters: ['character'],
  canon: ['premise', 'canon_rule', 'world_fact'],
  themes: ['theme'],
  style: ['style_rule', 'negative_constraint'],
  threads: ['thread'],
};
const TAB_LABELS: Record<Tab, string> = {
  all: 'All',
  characters: 'Characters',
  canon: 'Canon',
  themes: 'Themes',
  style: 'Style',
  threads: 'Threads',
  continuity: 'Continuity',
};

const KIND_LABELS: Record<CardKind, string> = {
  premise: 'Premise',
  character: 'Character',
  canon_rule: 'Canon rule',
  style_rule: 'Style rule',
  negative_constraint: 'Never',
  world_fact: 'World fact',
  thread: 'Thread',
  theme: 'Theme',
};
const OWNED_BY_DEFAULT: CardKind[] = ['character', 'canon_rule', 'style_rule', 'theme'];

export function kindLabel(kind: CardKind, type?: string) {
  if (type === 'article' && kind === 'premise') return 'Thesis';
  if (type === 'article' && kind === 'world_fact') return 'Facts and sources';
  return KIND_LABELS[kind];
}

type Draft = {
  id?: string;
  kind: CardKind;
  subject: string;
  body: string;
  author_owned: boolean;
  thread_state: 'open' | 'paid_off' | null;
};

export function BiblePanel({ sectionId, onShown }: { sectionId?: string | null; onShown?: () => void } = {}) {
  const { project, sections, cards, addCard, updateCard, deleteCard, freshCards, loadCardHistory, restoreCard } = useWorkspace();
  const [history, setHistory] = useState<CardHistory[] | 'loading' | 'error' | null>(null);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const freshCount = freshCards.size;
  // Updated cards sort first; bring them into view when they arrive.
  useEffect(() => {
    if (freshCount) scroll.current?.scrollTo({ y: 0, animated: true });
  }, [freshCount]);
  const [showPaid, setShowPaid] = useState(false);
  const [tab, setTab] = useState<Tab>('all');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  if (!project) return null;

  const t = templates[project.type];
  const tabs = (['all', 'characters', 'canon', 'themes', 'style', 'threads', 'continuity'] as Tab[]).filter(
    (k) => k === 'all' || (k === 'continuity' ? Boolean(sectionId) : TAB_KINDS[k].some((kind) => t.cardKinds.includes(kind))),
  );
  const inTab = (c: BibleCard) => tab === 'all' || (tab !== 'continuity' && TAB_KINDS[tab].includes(c.kind));
  const pending = cards.filter((c) => c.status === 'pending' && inTab(c));
  const active = cards
    .filter((c) => c.status === 'active' && inTab(c))
    .sort(
      (a, b) =>
        Number(freshCards.has(b.id)) - Number(freshCards.has(a.id)) ||
        threadRank(a) - threadRank(b) ||
        Date.parse(b.updated_at) - Date.parse(a.updated_at),
    );

  const startNew = () => {
    const kind = tab === 'all' || tab === 'continuity' ? t.cardKinds[0] : TAB_KINDS[tab].find((k) => t.cardKinds.includes(k))!;
    setDraft({
      kind,
      subject: '',
      body: '',
      author_owned: OWNED_BY_DEFAULT.includes(kind),
      thread_state: kind === 'thread' ? 'open' : null,
    });
  };
  const edit = (c: BibleCard) =>
    setDraft({
      id: c.id,
      kind: c.kind,
      subject: c.subject ?? '',
      body: c.body,
      author_owned: c.author_owned,
      thread_state: c.thread_state,
    });
  const close = () => {
    setDraft(null);
    setConfirmDelete(false);
  };

  async function save() {
    if (!draft) return;
    const fields = {
      kind: draft.kind,
      subject: draft.subject.trim() || null,
      body: draft.body.trim(),
      author_owned: draft.author_owned,
      thread_state: draft.kind === 'thread' ? (draft.thread_state ?? 'open') : null,
    };
    close();
    if (draft.id) await updateCard(draft.id, fields);
    else await addCard(fields);
  }

  return (
    <View style={styles.wrap}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, flexShrink: 0 }} contentContainerStyle={styles.tabs}>
        {tabs.map((k) => (
          <Chip key={k} label={TAB_LABELS[k]} selected={tab === k} onPress={() => setTab(k)} />
        ))}
      </ScrollView>

      <ScrollView ref={scroll} contentContainerStyle={styles.list}>
        {tab === 'continuity' && sectionId ? <ContinuityPanel sectionId={sectionId} onShown={onShown} /> : null}
        {tab !== 'continuity' ? (<>
        {pending.map((c) => (
          <View key={c.id} style={[styles.card, styles.pending]}>
            <Text style={styles.pendingLabel}>Suggested · needs your OK</Text>
            <CardBody card={c} type={project.type} />
            <View style={styles.row}>
              <Button label="Add" kind="primary" onPress={() => updateCard(c.id, { status: 'active' })} />
              <Button label="Not now" onPress={() => updateCard(c.id, { status: 'dismissed' })} />
            </View>
          </View>
        ))}
        {active
          .filter((c) => tab !== 'threads' || showPaid || c.thread_state !== 'paid_off')
          .map((c) => (
          <Pressable
            key={c.id}
            accessibilityRole="button"
            accessibilityHint="Edit card"
            onPress={() => edit(c)}
            style={({ pressed }) => [
              styles.card,
              c.kind === 'thread' && c.thread_state === 'paid_off' && styles.paidOff,
              freshCards.has(c.id) && styles.fresh,
              pressed && styles.cardPressed,
            ]}>
            {freshCards.has(c.id) ? <Text style={styles.freshLabel}>Updated just now</Text> : null}
            <CardBody card={c} type={project.type} where={threadWhere(c, sections)} />
          </Pressable>
        ))}
        {tab === 'threads' && active.some((c) => c.thread_state === 'paid_off') ? (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: showPaid }}
            onPress={() => setShowPaid((v) => !v)}
            style={styles.paidToggle}>
            <Text style={styles.paidToggleText}>
              {showPaid ? 'Hide paid off' : `Paid off (${active.filter((c) => c.thread_state === 'paid_off').length})`}
            </Text>
            <Icon name={icons.down} size={16} color={colors.muted} />
          </Pressable>
        ) : null}
        {!pending.length && !active.length ? (
          <Text style={styles.empty}>No cards yet.</Text>
        ) : null}
        <Pressable accessibilityRole="button" onPress={startNew} style={({ pressed }) => [styles.addCard, pressed && styles.cardPressed]}>
          <Icon name={icons.add} size={18} color={colors.ink2} />
          <Text style={styles.addCardText}>Add card</Text>
        </Pressable>
        <Button
          label="History"
          kind="plain"
          onPress={() => {
            setHistory('loading');
            loadCardHistory()
              .then(setHistory)
              .catch(() => setHistory('error'));
          }}
          style={{ alignSelf: 'flex-start' }}
        />
        </>) : null}
      </ScrollView>

      <Dialog visible={history !== null} title="Bible history" onClose={() => setHistory(null)}>
        {history === 'loading' ? <Text style={styles.empty}>Loading…</Text> : null}
        {history === 'error' ? <Text style={styles.empty}>Could not load the history.</Text> : null}
        {Array.isArray(history) ? (
          <ScrollView style={{ maxHeight: 420 }} contentContainerStyle={{ gap: space.md }}>
            {!history.length ? <Text style={styles.empty}>No changes yet.</Text> : null}
            {history.map((h) => {
              const shown = h.after ?? h.before;
              // Undoing a create only makes sense while that card still exists.
              const canRestore = h.action !== 'restore' && (h.before !== null || cards.some((c) => c.id === h.card_id));
              return (
                <View key={h.id} style={styles.historyRow}>
                  <Text style={styles.kind}>
                    {ACTION_LABEL[h.action]} · {h.origin === 'auto_from_prose' ? 'from kept prose' : h.origin === 'author' ? 'by you' : h.origin} ·{' '}
                    {new Date(h.changed_at).toLocaleString()}
                  </Text>
                  <Text style={styles.body} numberOfLines={3}>
                    {shown?.subject ? `${shown.subject}: ` : ''}
                    {shown?.body}
                  </Text>
                  {canRestore ? (
                    <Button
                      label={h.before ? 'Restore the version before this' : 'Remove this card'}
                      kind="plain"
                      onPress={async () => {
                        if (await restoreCard(h.id)) setHistory(await loadCardHistory().catch(() => 'error' as const));
                      }}
                      style={{ alignSelf: 'flex-start' }}
                    />
                  ) : null}
                </View>
              );
            })}
          </ScrollView>
        ) : null}
        <Button label="Close" onPress={() => setHistory(null)} />
      </Dialog>

      <Dialog visible={Boolean(draft)} title={draft?.id ? 'Edit card' : 'New card'} onClose={close}>
        {draft && !confirmDelete ? (
          <>
            {!draft.id ? (
              <View style={styles.kinds}>
                {t.cardKinds.map((k) => (
                  <Chip
                    key={k}
                    label={kindLabel(k, project.type)}
                    selected={draft.kind === k}
                    onPress={() =>
                      setDraft({
                        ...draft,
                        kind: k,
                        author_owned: OWNED_BY_DEFAULT.includes(k),
                        thread_state: k === 'thread' ? 'open' : null,
                      })
                    }
                  />
                ))}
              </View>
            ) : null}
            <Field label={draft.kind === 'theme' ? 'Theme' : 'Subject'} value={draft.subject} onChangeText={(subject) => setDraft({ ...draft, subject })} placeholder={draft.kind === 'theme' ? 'Grief, inheritance, forgiveness' : 'Optional'} />
            <Field
              label="Card"
              value={draft.body}
              onChangeText={(body) => setDraft({ ...draft, body })}
              placeholder={draft.kind === 'theme' ? 'What the story says about it, and where it shows up' : undefined}
              multiline
            />
            <View style={styles.toggle}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={styles.toggleTitle}>Your angle</Text>
                <Text style={styles.toggleText}>The AI can only suggest changes to this card.</Text>
              </View>
              <Switch
                value={draft.author_owned}
                onValueChange={(author_owned) => setDraft({ ...draft, author_owned })}
                accessibilityLabel="Your angle"
                trackColor={{ false: colors.lineStrong, true: colors.ink }}
                thumbColor={colors.surface}
                {...({ activeThumbColor: colors.surface } as object)}
              />
            </View>
            {draft.kind === 'thread' ? (
              <View style={styles.row}>
                <Chip label="Open" selected={draft.thread_state !== 'paid_off'} onPress={() => setDraft({ ...draft, thread_state: 'open' })} />
                <Chip label="Paid off" selected={draft.thread_state === 'paid_off'} onPress={() => setDraft({ ...draft, thread_state: 'paid_off' })} />
              </View>
            ) : null}
            <Button label="Save" kind="primary" disabled={!draft.body.trim()} onPress={save} />
            {draft.id ? (
              <Pressable accessibilityRole="button" onPress={() => setConfirmDelete(true)} style={styles.deleteLink}>
                <Text style={styles.deleteLinkText}>Delete card</Text>
              </Pressable>
            ) : (
              <Button label="Cancel" kind="plain" onPress={close} />
            )}
          </>
        ) : draft ? (
          <>
            <Text style={styles.body}>Delete this card? It stays in the bible history.</Text>
            <Button
              label="Delete card"
              kind="danger"
              onPress={() => {
                const id = draft.id!;
                close();
                deleteCard(id);
              }}
            />
            <Button label="Cancel" onPress={() => setConfirmDelete(false)} />
          </>
        ) : null}
      </Dialog>
    </View>
  );
}

const ACTION_LABEL: Record<CardHistory['action'], string> = {
  create: 'Added',
  update: 'Changed',
  delete: 'Deleted',
  restore: 'Restored',
  approve: 'Approved',
  dismiss: 'Dismissed',
};

const threadWhere = (c: BibleCard, sections: { id: string; label: string }[]) => {
  if (c.kind !== 'thread') return null;
  const label = (id: string | null) => sections.find((s) => s.id === id)?.label;
  const planted = label(c.planted_section_id);
  const paid = label(c.paid_section_id);
  if (c.thread_state === 'paid_off') return paid ? `Paid off in ${paid}` : planted ? `Planted in ${planted}` : null;
  return planted ? `Planted in ${planted}` : null;
};

const threadRank = (c: BibleCard) => (c.kind === 'thread' ? (c.thread_state === 'paid_off' ? 2 : 0) : 1);

function CardBody({ card, type, where }: { card: BibleCard; type: string; where?: string | null }) {
  return (
    <View style={{ gap: space.xs }}>
      <View style={styles.meta}>
        <Text style={[styles.kind, { flexShrink: 1 }]}>{kindLabel(card.kind, type)}</Text>
        {card.kind === 'thread' ? <Text style={styles.kind}>· {card.thread_state === 'paid_off' ? 'Paid off' : 'Open'}</Text> : null}
        {card.author_owned ? (
          <View style={styles.owned}>
            <Icon name={icons.lock} size={12} color={colors.ink2} />
            <Text style={styles.ownedText}>Your angle</Text>
          </View>
        ) : null}
      </View>
      {card.subject ? <Text style={styles.subject}>{card.subject}</Text> : null}
      <Text style={styles.body} numberOfLines={card.kind === 'thread' && card.thread_state === 'paid_off' ? 2 : undefined}>
        {card.body}
      </Text>
      {where ? <Text style={styles.where}>{where}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  historyRow: { gap: space.xs, paddingBottom: space.md, borderBottomWidth: 1, borderBottomColor: colors.line },
  where: { fontFamily: fonts.sans, fontSize: 12, color: colors.muted },
  paidToggle: { flexDirection: 'row', alignItems: 'center', gap: space.xs, minHeight: 40, alignSelf: 'flex-start' },
  paidToggleText: { fontFamily: fonts.sansMedium, fontSize: 14, color: colors.muted },
  fresh: { borderColor: colors.glowRing, borderWidth: 2, backgroundColor: colors.glowBg },
  freshLabel: { fontFamily: fonts.sansBold, fontSize: 12, color: colors.accentDeep, marginBottom: 2 },
  wrap: { flex: 1 },
  tabs: {
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: space.lg,
    paddingTop: space.sm,
    paddingBottom: space.md,
  },
  list: {
    gap: space.md,
    padding: space.lg,
    paddingTop: 0,
    paddingBottom: space.huge,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.line,
    padding: 14,
    gap: space.md,
  },
  cardPressed: {
    borderColor: colors.lineStrong,
    backgroundColor: colors.paper,
  },
  pending: {
    borderStyle: 'dashed',
    borderWidth: 1.5,
    borderColor: colors.glowRing,
  },
  pendingLabel: {
    fontFamily: fonts.sansBold,
    fontSize: 12,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.accentDeep,
    marginBottom: -space.xs,
  },
  paidOff: { opacity: 0.7 },
  row: { flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' },
  kinds: { flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' },
  meta: {
    flexDirection: 'row',
    gap: space.sm,
    alignItems: 'center',
    flexWrap: 'wrap',
  },
  kind: {
    fontFamily: fonts.sansBold,
    fontSize: 12,
    color: colors.accent,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  owned: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    marginLeft: 'auto',
  },
  ownedText: { fontFamily: fonts.sansBold, fontSize: 12, color: colors.ink2 },
  subject: { fontFamily: fonts.serifBold, fontSize: 17, color: colors.ink },
  body: {
    fontFamily: fonts.sans,
    fontSize: 15,
    lineHeight: 22,
    color: colors.ink2,
  },
  emptyBox: { gap: space.xs, paddingVertical: space.lg },
  emptyTitle: { fontFamily: fonts.serifBold, fontSize: 19, color: colors.ink },
  empty: {
    fontFamily: fonts.sans,
    fontSize: 14,
    lineHeight: 20,
    color: colors.muted,
  },
  addCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: minTouch,
    borderRadius: 14,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.lineStrong,
  },
  addCardText: {
    fontFamily: fonts.sansMedium,
    fontSize: 15,
    color: colors.ink2,
  },
  toggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingVertical: space.xs,
  },
  toggleTitle: {
    fontFamily: fonts.sansMedium,
    fontSize: 15,
    color: colors.ink,
  },
  toggleText: {
    fontFamily: fonts.sans,
    fontSize: 13,
    lineHeight: 18,
    color: colors.muted,
  },
  deleteLink: {
    minHeight: minTouch,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteLinkText: {
    fontFamily: fonts.sansMedium,
    fontSize: 15,
    color: colors.deleteFg,
  },
});
