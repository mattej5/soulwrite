import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';

import { Button, Chip, Dialog, Field } from '@/components/ui';
import { templates, type CardKind } from '@/lib/templates';
import { colors, fonts, radius, space } from '@/lib/theme';
import type { BibleCard } from '@/lib/types';
import { useWorkspace } from '@/lib/workspace';

type Tab = 'all' | 'characters' | 'canon' | 'style' | 'threads';
const TAB_KINDS: Record<Exclude<Tab, 'all'>, CardKind[]> = {
  characters: ['character'],
  canon: ['premise', 'canon_rule', 'world_fact'],
  style: ['style_rule', 'negative_constraint'],
  threads: ['thread'],
};
const TAB_LABELS: Record<Tab, string> = { all: 'All', characters: 'Characters', canon: 'Canon', style: 'Style', threads: 'Threads' };

const KIND_LABELS: Record<CardKind, string> = {
  premise: 'Premise',
  character: 'Character',
  canon_rule: 'Canon rule',
  style_rule: 'Style rule',
  negative_constraint: 'Never',
  world_fact: 'World fact',
  thread: 'Thread',
};
const OWNED_BY_DEFAULT: CardKind[] = ['character', 'canon_rule', 'style_rule'];

export function kindLabel(kind: CardKind, type?: string) {
  if (type === 'article' && kind === 'premise') return 'Thesis';
  if (type === 'article' && kind === 'world_fact') return 'Facts and sources';
  return KIND_LABELS[kind];
}

type Draft = { id?: string; kind: CardKind; subject: string; body: string; author_owned: boolean; thread_state: 'open' | 'paid_off' | null };

export function BiblePanel() {
  const { project, cards, addCard, updateCard, deleteCard } = useWorkspace();
  const [tab, setTab] = useState<Tab>('all');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  if (!project) return null;

  const t = templates[project.type];
  const tabs = (['all', 'characters', 'canon', 'style', 'threads'] as Tab[]).filter(
    (k) => k === 'all' || TAB_KINDS[k].some((kind) => t.cardKinds.includes(kind)),
  );
  const inTab = (c: BibleCard) => tab === 'all' || TAB_KINDS[tab].includes(c.kind);
  const pending = cards.filter((c) => c.status === 'pending' && inTab(c));
  const active = cards
    .filter((c) => c.status === 'active' && inTab(c))
    .sort((a, b) => threadRank(a) - threadRank(b) || Date.parse(b.updated_at) - Date.parse(a.updated_at));

  const startNew = () => {
    const kind = tab === 'all' ? t.cardKinds[0] : TAB_KINDS[tab].find((k) => t.cardKinds.includes(k))!;
    setDraft({ kind, subject: '', body: '', author_owned: OWNED_BY_DEFAULT.includes(kind), thread_state: kind === 'thread' ? 'open' : null });
  };
  const edit = (c: BibleCard) =>
    setDraft({ id: c.id, kind: c.kind, subject: c.subject ?? '', body: c.body, author_owned: c.author_owned, thread_state: c.thread_state });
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
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={styles.tabs}>
        {tabs.map((k) => (
          <Chip key={k} label={TAB_LABELS[k]} selected={tab === k} onPress={() => setTab(k)} />
        ))}
      </ScrollView>

      <ScrollView contentContainerStyle={styles.list}>
        {pending.map((c) => (
          <View key={c.id} style={[styles.card, styles.pending]}>
            <CardBody card={c} type={project.type} />
            <View style={styles.row}>
              <Button label="Add" kind="primary" onPress={() => updateCard(c.id, { status: 'active' })} />
              <Button label="Not now" onPress={() => updateCard(c.id, { status: 'dismissed' })} />
            </View>
          </View>
        ))}
        {active.map((c) => (
          <Pressable key={c.id} accessibilityRole="button" accessibilityHint="Edit card" onPress={() => edit(c)} style={styles.card}>
            <CardBody card={c} type={project.type} />
          </Pressable>
        ))}
        {!pending.length && !active.length ? <Text style={styles.empty}>No cards here yet.</Text> : null}
        <Button label="+ Add card" onPress={startNew} />
      </ScrollView>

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
                      setDraft({ ...draft, kind: k, author_owned: OWNED_BY_DEFAULT.includes(k), thread_state: k === 'thread' ? 'open' : null })
                    }
                  />
                ))}
              </View>
            ) : null}
            <Field label="Subject" value={draft.subject} onChangeText={(subject) => setDraft({ ...draft, subject })} placeholder="Optional" />
            <Field label="Card" value={draft.body} onChangeText={(body) => setDraft({ ...draft, body })} multiline />
            <View style={styles.toggle}>
              <Text style={styles.toggleText}>Your angle (the AI can only suggest changes)</Text>
              <Switch
                value={draft.author_owned}
                onValueChange={(author_owned) => setDraft({ ...draft, author_owned })}
                accessibilityLabel="Your angle"
              />
            </View>
            {draft.kind === 'thread' ? (
              <View style={styles.row}>
                <Chip label="Open" selected={draft.thread_state !== 'paid_off'} onPress={() => setDraft({ ...draft, thread_state: 'open' })} />
                <Chip label="Paid off" selected={draft.thread_state === 'paid_off'} onPress={() => setDraft({ ...draft, thread_state: 'paid_off' })} />
              </View>
            ) : null}
            <Button label="Save" kind="primary" disabled={!draft.body.trim()} onPress={save} />
            {draft.id ? <Button label="Delete card" kind="plain" onPress={() => setConfirmDelete(true)} /> : null}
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

const threadRank = (c: BibleCard) => (c.kind === 'thread' ? (c.thread_state === 'paid_off' ? 2 : 0) : 1);

function CardBody({ card, type }: { card: BibleCard; type: string }) {
  return (
    <View style={{ gap: space.xs }}>
      <View style={styles.meta}>
        <Text style={styles.kind}>{kindLabel(card.kind, type)}</Text>
        {card.kind === 'thread' ? <Text style={styles.kind}>· {card.thread_state === 'paid_off' ? 'Paid off' : 'Open'}</Text> : null}
        {card.author_owned ? <Text style={styles.owned}>🔒 Your angle</Text> : null}
      </View>
      {card.subject ? <Text style={styles.subject}>{card.subject}</Text> : null}
      <Text style={styles.body} numberOfLines={card.kind === 'thread' && card.thread_state === 'paid_off' ? 2 : undefined}>
        {card.body}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  tabs: { alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg, paddingVertical: space.md },
  list: { gap: space.md, padding: space.lg, paddingTop: 0, paddingBottom: space.huge },
  card: { backgroundColor: colors.surface, borderRadius: radius.card, borderWidth: 1, borderColor: colors.line, padding: space.lg, gap: space.md },
  pending: { borderStyle: 'dashed', borderColor: colors.glowRing },
  row: { flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' },
  kinds: { flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' },
  meta: { flexDirection: 'row', gap: space.sm, alignItems: 'center', flexWrap: 'wrap' },
  kind: { fontFamily: fonts.sansMedium, fontSize: 12, color: colors.accent, textTransform: 'uppercase', letterSpacing: 0.6 },
  owned: { fontFamily: fonts.sansMedium, fontSize: 12, color: colors.muted },
  subject: { fontFamily: fonts.serifBold, fontSize: 17, color: colors.ink },
  body: { fontFamily: fonts.sans, fontSize: 15, lineHeight: 22, color: colors.ink2 },
  empty: { fontFamily: fonts.sans, fontSize: 15, color: colors.muted },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  toggleText: { flex: 1, fontFamily: fonts.sans, fontSize: 14, color: colors.ink2 },
});
