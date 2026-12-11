# 01 Data model

Postgres on hosted Supabase. All tables live in `public`. Every table has RLS enabled. The implementation is `supabase/migrations/0001_init.sql`; where they differ, the migration wins. Test it with `npm run test:db` (PGlite, no Docker needed).

## Rules

1. Every row belongs to exactly one user, directly (`owner_id`) or through its project.
2. Text changes in `paragraphs` happen in two ways only: a direct author edit, or the `keep_revision` function.
3. Every change to a paragraph or a bible card writes a history row first, so every change can be undone.
4. Paragraph display numbers are not stored. They are computed in order across the whole project (section order, then position). This matches the ¶159 numbering in Blue Doublet.

## Enums

```sql
create type project_type as enum ('novel', 'article', 'script', 'short_post');
create type paragraph_kind as enum ('prose', 'break', 'note');  -- break = scene break, note = set-off text like a letter
create type revision_status as enum ('pending', 'kept', 'tossed', 'undone', 'stale');
create type revision_source as enum ('chat', 'anchor', 'vague', 'interview');
create type card_kind as enum ('premise', 'character', 'canon_rule', 'style_rule', 'negative_constraint', 'world_fact', 'thread', 'theme'); -- theme added in 0021
create type card_status as enum ('active', 'pending', 'dismissed', 'archived');
create type card_origin as enum ('author', 'interview', 'auto_from_prose', 'chat_suggestion');
create type thread_state as enum ('open', 'paid_off');
```

## Tables

```sql
create table projects (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users on delete cascade,
  type project_type not null,
  title text not null check (char_length(title) between 1 and 200),
  canon_fidelity text,                 -- novel only: 'strict' | 'canon_with_changes' | 'loose'
  length_target int,                   -- short_post / article: optional
  length_unit text check (length_unit in ('words', 'characters')),
  interview jsonb not null default '{"step":0,"skipped":false}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table sections (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects on delete cascade,
  position int not null,
  label text not null,                 -- "Ch 3 · The Council"
  unique (project_id, position)
);

create table paragraphs (
  id uuid primary key default gen_random_uuid(),
  section_id uuid not null references sections on delete cascade,
  position double precision not null,  -- midpoint inserts; renumber when gaps < 1e-6
  kind paragraph_kind not null default 'prose',  -- only prose gets a display number
  body text not null,
  version int not null default 1,      -- bumped on every change; used for stale checks
  updated_at timestamptz not null default now()
);
create index on paragraphs (section_id, position);

create table paragraph_history (
  id bigint generated always as identity primary key,
  paragraph_id uuid not null,          -- no FK: the paragraph may be deleted
  section_id uuid not null references sections on delete cascade,
  body_before text,                    -- null = created
  body_after text,                     -- null = deleted
  position double precision,
  revision_id uuid,                    -- set when the change came from keep/undo
  changed_at timestamptz not null default now()
);

create table revisions (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects on delete cascade,
  section_id uuid not null references sections on delete cascade,
  source revision_source not null,
  intent text,
  range_ids uuid[] not null default '{}',     -- ordered; empty = pure insert
  insert_after uuid,                          -- used when range_ids is empty; null = section start
  base_versions jsonb not null default '{}',  -- {paragraph_id: version} at proposal time
  original jsonb not null default '[]',       -- [{id, body}] snapshot of the range
  proposed jsonb not null,                    -- [{body}] new paragraphs, 0..n
  result_ids uuid[] not null default '{}',    -- paragraphs created by keep; used by undo
  continuity_note text,
  bible_check jsonb,                          -- {passed: bool, notes: [..]}
  status revision_status not null default 'pending',
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create index on revisions (project_id, status);

create table bible_cards (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects on delete cascade,
  kind card_kind not null,
  subject text,                         -- character name, thread name, or null
  body text not null,
  author_owned boolean not null default false,  -- AI may suggest edits, never apply them
  status card_status not null default 'active',
  origin card_origin not null,
  source_paragraph_id uuid,             -- for auto_from_prose
  source_revision_id uuid references revisions on delete set null,
  thread_state thread_state,            -- kind = 'thread' only
  planted_section_id uuid references sections on delete set null,
  paid_section_id uuid references sections on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table bible_history (
  id bigint generated always as identity primary key,
  card_id uuid not null,
  project_id uuid not null references projects on delete cascade,
  action text not null check (action in ('create', 'update', 'delete', 'restore', 'approve', 'dismiss')),
  before jsonb,
  after jsonb,
  origin card_origin not null,
  revision_id uuid,
  changed_at timestamptz not null default now()
);

create table chat_messages (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  body text not null,
  meta jsonb not null default '{}',     -- {range_suggestion:{ids,reason}, revision_id, card_ids, interview_step}
  created_at timestamptz not null default now()
);
create index on chat_messages (project_id, created_at);

create table voice_profiles (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users on delete cascade,
  project_id uuid references projects on delete cascade,  -- null = the user's default profile
  name text not null,
  rules jsonb not null default '[]',    -- [{text, on}]
  banned_words text[] not null default '{}',
  notes text,                           -- e.g. "close third, past tense"
  unique (owner_id, project_id)
);

create table voice_samples (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references voice_profiles on delete cascade,
  title text not null,
  body text not null check (char_length(body) <= 20000)
);

create table ai_access (
  user_id uuid primary key references auth.users on delete cascade,
  daily_call_limit int not null default 200,
  note text
);

create table ai_usage (
  user_id uuid not null references auth.users on delete cascade,
  day date not null,
  calls int not null default 0,
  input_tokens bigint not null default 0,
  output_tokens bigint not null default 0,
  primary key (user_id, day)
);
```

Seed one default `voice_profiles` row per user on first sign-in, with the rules from Vin's writing style: no em dashes, emotion through action, no tidy closing lines, and the banned-word list.

## Row-level security

```sql
alter table projects enable row level security;
create policy own_projects on projects
  for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());

-- helper used by child tables
create function owns_project(p uuid) returns boolean
  language sql stable security definer set search_path = public as
  $$ select exists (select 1 from projects where id = p and owner_id = auth.uid()) $$;

-- sections, revisions, bible_cards, bible_history, chat_messages: same shape
alter table sections enable row level security;
create policy own_sections on sections
  for all using (owns_project(project_id)) with check (owns_project(project_id));
-- repeat for revisions, bible_cards, bible_history, chat_messages

-- paragraphs and paragraph_history go through their section
create policy own_paragraphs on paragraphs for all
  using (owns_project((select project_id from sections s where s.id = section_id)))
  with check (owns_project((select project_id from sections s where s.id = section_id)));

-- voice
create policy own_profiles on voice_profiles for all
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy own_samples on voice_samples for all
  using (exists (select 1 from voice_profiles v where v.id = profile_id and v.owner_id = auth.uid()));

-- ai_access and ai_usage: users read their own row only; only the service role writes
alter table ai_access enable row level security;
create policy read_own_access on ai_access for select using (user_id = auth.uid());
alter table ai_usage enable row level security;
create policy read_own_usage on ai_usage for select using (user_id = auth.uid());
```

## Database functions

All of these are `security invoker`, so RLS still applies. Each runs in one transaction.

### keep_revision(rev uuid) returns jsonb

1. Lock the revision. Fail if the status is not `pending`.
2. For each id in `range_ids`, compare `paragraphs.version` to `base_versions`. On any mismatch, set the status to `stale` and return `{ok:false, reason:'stale'}`.
3. Write `paragraph_history` rows for the range (before values).
4. Delete the range paragraphs. Insert the `proposed` paragraphs at positions between the neighbors of the range (or after `insert_after`).
5. Set the status to `kept` and `decided_at` to now().
6. Return `{ok:true, new_ids:[..]}`.

The client then calls the `extract-bible` Edge Function with `new_ids` (see 03-ai.md).

### toss_revision(rev uuid)

Set the status to `tossed`. No text changes.

### undo_revision(rev uuid)

Only for status `kept`. Fail if any paragraph created by this revision changed after the keep. Otherwise restore `original` at the same positions, delete the inserted paragraphs, write history and set the status to `undone`. Then undo the bible changes linked to this revision: restore each `bible_history` row with this `revision_id`.

### restore_card(history_id bigint)

Apply `before` from the history row to the card, and write a `restore` history row.

### Triggers

- `updated_at` on projects, paragraphs and bible_cards.
- On `paragraphs` update by the author: bump `version`, write `paragraph_history`, and mark pending revisions that touch this paragraph as `stale`.

## CRUD map (course requirement)

| Entity | Create | Read | Update | Delete |
|---|---|---|---|---|
| Project | New project screen | Projects list | Rename, change type settings | Delete project (with confirm) |
| Section | Add chapter | Section picker | Rename, reorder | Delete chapter |
| Paragraph | Keep a proposal, type a new paragraph | Manuscript | Author edit, keep a proposal | Keep a proposal that removes it, author delete |
| Bible card | Interview, approve a suggestion, author adds | Bible drawer | Author edit, auto-update on keep | Author delete, dismiss |
| Voice profile and samples | Paste a sample | Voice screen | Toggle rules, edit words | Remove a sample |
| Chat message | Talk it out | Chat sheet | n/a | Clear the chat |

## Voice without overrides (decided 2026-12-01, not built)

- `voice_profiles` keeps one row per owner with `project_id is null`. New rows with a `project_id` are refused (a check constraint or a policy).
- Migration for existing overrides, per override row:
  - Each rule that is on in the override and not in the default becomes a `style_rule` card in that project (`origin='author'`, `author_owned=true`).
  - Each banned word that is in the override and not in the default becomes one `negative_constraint` card: "Never use: a, b, c."
  - Notes become a `style_rule` card if not empty.
  - Samples that are only in the override are moved to the default profile if the default has fewer than 3; otherwise they are listed for the author before the row is deleted.
  - Then the override row is deleted.
- The context builder reads only the default profile.
