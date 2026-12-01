# 11 Ideas

A place for ideas the author wants to use but can't place yet: a line of dialogue, an image, a twist, a scene fragment, a title. Replaces the per-project "Loose ideas" sketch in 09 §6 (decided 2026-12-01: ideas get their own top-level tab, because an idea may not know its project yet).

Status: spec only, questions answered 2026-12-01. Ready to build after Dec 3.

## Data

```sql
create table ideas (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users on delete cascade,
  project_id uuid references projects on delete set null,   -- null = not tied to a project
  body text not null check (char_length(body) between 1 and 4000),
  kind text check (kind in ('line', 'hook', 'scene', 'twist', 'image', 'post', 'article')),  -- optional (0010 added hook, post, article)
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on ideas (owner_id, archived, created_at desc);
alter table ideas enable row level security;
create policy own_ideas on ideas for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());

-- An idea can land in more than one place (variant chapters, recurring motifs).
create table idea_uses (
  idea_id uuid not null references ideas on delete cascade,
  revision_id uuid not null references revisions on delete cascade,
  created_at timestamptz not null default now(),
  primary key (idea_id, revision_id)
);
alter table idea_uses enable row level security;
create policy own_idea_uses on idea_uses for all
  using (exists (select 1 from ideas i where i.id = idea_id and i.owner_id = auth.uid()))
  with check (exists (select 1 from ideas i where i.id = idea_id and i.owner_id = auth.uid()));
```

- Deleting a project keeps its ideas (`project_id` becomes null). An idea outlives the project it was meant for.
- `revisions.idea_id` (new, nullable) links a proposal to the idea it places. `keep_revision` inserts an `idea_uses` row; `undo_revision` deletes it. The idea stays open after use.
- Ideas are never sent in the normal chat or propose context. An idea is a possibility, not a fact, and the model must not treat it as canon.

## Screens

Route: `(main)/ideas.tsx`, a fourth tab: Projects, Ideas, Voice, Account.

- **Capture:** a text field at the top with a mic, and an optional kind chip row under it (Line, Hook, Scene, Twist, Image, Post, Article; none selected by default). Enter saves. The newest idea is first.
- **List:** ideas newest first. Each row: the text, its kind and project as chips (when set), the date, and every place it landed ("Ch 3 ¶40", "Ch 10B ¶12"), each tappable to open that spot.
- **Row actions:** Edit, Move to project (or none), Archive, Delete. Find a spot (below). Archived ideas collapse under "Archived" at the end.
- **Filter chips:** All, one per kind in use, one per project with ideas, and No project.
- **Empty:** the capture field and nothing else.

In the workspace, the bible gets no Ideas tab. The workspace chat can save an idea ("save this as an idea"); see spec 12.

## Placing: Find a spot

1. The author taps Find a spot on an idea.
2. If the idea has no project, the author picks one first. `place-idea` (Edge Function) gets `{idea_id, project_id}` and reads that project's sections and a short summary of each.
3. It returns up to 3 spots: `{project_id, section_id, insert_after, reason}`, each reason under 100 characters. They show as a list on the idea.
4. The author picks one. The app opens that project at that paragraph and calls `propose` with `insert_after` and the idea as the intent. The revision carries `idea_id`.
5. Keep records the use; Toss records nothing. The idea stays open either way. Nothing is drafted before step 4.

Section summaries: generated on demand, cached on `sections.summary` with the section's latest `paragraphs.updated_at`, and regenerated when stale. One model call per stale section.

## Rules

- The interface never grades an idea or the author's pile of ideas: no counts, no streaks.
- An idea is the author's words. The model may quote it in a proposal's intent but never rewrites the idea itself.

## Decisions (2026-12-01)

1. Find a spot asks for a project first when the idea has none.
2. Ideas are reusable: one idea can land in several places.
3. Ideas carry an optional kind: line, hook, scene, twist, image, post or article. Hook is a fragment like Line. Post and Article are ideas for a whole new piece: their button is "Start a project" instead of "Find a spot". It opens New project with the type set (short post or article) and the idea's text in Describe it, and the new project becomes the idea's project (added 2026-12-01).
