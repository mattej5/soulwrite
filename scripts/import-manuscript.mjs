// Import a manuscript (and optional bible cards) into one user's account.
//
// Usage:
//   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
//   node scripts/import-manuscript.mjs --email you@example.com --title "My Book" --type novel \
//     --items path/to/items.json [--bible path/to/bible.json]
//
// items.json: an array of [kind, text] pairs, in reading order.
//   "ch"    starts a section; the next "title" item, if any, completes its label
//   "epi"   starts a section labelled with its text
//   "p"     prose paragraph
//   "break" scene break
//   "note"  set-off text such as a letter
// bible.json: [{ kind, subject?, body, author_owned?, thread_state? }]
//
// The service role key bypasses RLS. Keep it out of the repo and out of the app.

import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

const { values: args } = parseArgs({
  options: {
    email: { type: 'string' },
    title: { type: 'string' },
    type: { type: 'string', default: 'novel' },
    items: { type: 'string' },
    bible: { type: 'string' },
  },
});

for (const k of ['email', 'title', 'items']) {
  if (!args[k]) throw new Error(`--${k} is required`);
}
const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) throw new Error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY');

const db = createClient(url, key, { auth: { persistSession: false } });

const WORDS = ['ZERO', 'ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINE', 'TEN',
  'ELEVEN', 'TWELVE', 'THIRTEEN', 'FOURTEEN', 'FIFTEEN', 'SIXTEEN', 'SEVENTEEN', 'EIGHTEEN', 'NINETEEN', 'TWENTY'];

// "CHAPTER TEN — PATH A (CANONICAL ENDING)" -> "Ch 10A"
function chapterLabel(text) {
  const m = text.match(/CHAPTER\s+([A-Z]+|\d+)(?:.*?PATH\s+([A-Z]))?/i);
  if (!m) return text;
  const n = /^\d+$/.test(m[1]) ? m[1] : WORDS.indexOf(m[1].toUpperCase());
  return `Ch ${n < 0 ? m[1] : n}${m[2] ?? ''}`;
}

function toSections(items) {
  const sections = [];
  let cur = null;
  for (const [kind, text = ''] of items) {
    if (kind === 'ch' || kind === 'epi') {
      cur = { label: kind === 'ch' ? chapterLabel(text) : text, paragraphs: [], awaitingTitle: kind === 'ch' };
      sections.push(cur);
      continue;
    }
    if (kind === 'title' && cur?.awaitingTitle) {
      cur.label = `${cur.label} · ${text}`;
      cur.awaitingTitle = false;
      continue;
    }
    if (!cur) {
      cur = { label: 'Opening', paragraphs: [], awaitingTitle: false };
      sections.push(cur);
    }
    cur.awaitingTitle = false;
    const pk = kind === 'p' ? 'prose' : kind === 'break' ? 'break' : kind === 'note' ? 'note' : null;
    if (!pk) throw new Error(`Unknown item kind: ${kind}`);
    cur.paragraphs.push({ kind: pk, body: text });
  }
  return sections;
}

// "Ch 10A" / "Ch 10B" share a slot; so do "Epilogue (Path A)..." / "Epilogue (Path B)...".
function variantInfo(label) {
  const ch = label.match(/^Ch (\d+)([A-Z])\b/);
  if (ch) return { key: `ch${ch[1]}`, variant: `Path ${ch[2]}` };
  const path = label.match(/\(Path ([A-Z])\)/);
  if (path) return { key: label.replace(path[0], '').trim(), variant: `Path ${path[1]}` };
  return null;
}

async function findUser(email) {
  for (let page = 1; ; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    const hit = data.users.find((u) => u.email?.toLowerCase() === email.toLowerCase());
    if (hit) return hit.id;
    if (data.users.length < 200) throw new Error(`No user with email ${email}. Sign in to the app once first.`);
  }
}

const must = ({ data, error }) => {
  if (error) throw error;
  return data;
};

const ownerId = await findUser(args.email);
const sections = toSections(JSON.parse(readFileSync(args.items, 'utf8')));

const project = must(
  await db.from('projects').insert({ owner_id: ownerId, type: args.type, title: args.title }).select('id').single(),
);

const groups = new Map();
let paragraphCount = 0;
for (const [i, s] of sections.entries()) {
  const v = variantInfo(s.label);
  let variant = {};
  if (v) {
    const isFirst = !groups.has(v.key);
    if (isFirst) groups.set(v.key, crypto.randomUUID());
    variant = { variant_group: groups.get(v.key), variant_label: v.variant, is_default_variant: isFirst };
  }
  const section = must(
    await db.from('sections').insert({ project_id: project.id, position: i + 1, label: s.label, ...variant }).select('id').single(),
  );
  const rows = s.paragraphs.map((p, j) => ({ section_id: section.id, position: (j + 1) * 1024, kind: p.kind, body: p.body }));
  for (let k = 0; k < rows.length; k += 500) must(await db.from('paragraphs').insert(rows.slice(k, k + 500)));
  paragraphCount += rows.length;
}

let cardCount = 0;
if (args.bible) {
  const cards = JSON.parse(readFileSync(args.bible, 'utf8')).map((c) => ({
    project_id: project.id,
    kind: c.kind,
    subject: c.subject ?? null,
    body: c.body,
    author_owned: c.author_owned ?? false,
    thread_state: c.kind === 'thread' ? (c.thread_state ?? 'open') : null,
    origin: 'author',
  }));
  must(await db.from('bible_cards').insert(cards));
  cardCount = cards.length;
}

console.log(`Imported "${args.title}" (${project.id}): ${sections.length} sections, ${paragraphCount} paragraphs, ${cardCount} bible cards.`);
