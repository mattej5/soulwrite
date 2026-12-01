# 11 Ideas

A place for ideas the author wants to use but can't place yet: a line of dialogue, an image, a twist, a scene fragment, a title. Replaces the per-project "Loose ideas" sketch in 09 §6 (decided 2026-12-01: ideas get their own top-level tab, because an idea may not know its project yet).

Status: spec only. Build after the open questions below are answered.

## Data

```sql
create table ideas (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users on delete cascade,
  project_id uuid references projects on delete set null,   -- null = not tied to a project
  body text not null check (char_length(body) between 1 and 4000),
  status text not null default 'open' check (status in ('open', 'used', 'archived')),
  used_revision_id uuid references revisions on delete set null,  -- the keep that placed it
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on ideas (owner_id, status, created_at desc);
alter table ideas enable row level security;
create policy own_ideas on ideas for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());
```

- Deleting a project keeps its ideas (`project_id` becomes null). An idea outlives the project it was meant for.
- `keep_revision` sets `status = 'used'` and `used_revision_id` for an idea linked to the revision (see Placing). `undo_revision` sets it back to `open`.
- Ideas are never sent in the normal chat or propose context. An idea is a possibility, not a fact, and the model must not treat it as canon.

## Screens

Route: `(main)/ideas.tsx`, a fourth tab: Projects, Ideas, Voice, Account.

- **Capture:** a text field at the top with a mic. Enter saves. The newest idea is first.
- **List:** open ideas, newest first. Each row: the text, its project as a chip (or none), the date. Used ideas collapse under "Used (N)" at the end; each shows where it landed (project and ¶), and tapping opens that spot.
- **Row actions:** Edit, Move to project (or none), Archive, Delete. Find a spot (below).
- **Filter chips:** All, one per project with open ideas, and No project.
- **Empty:** the capture field and nothing else.

In the workspace, the bible gets no Ideas tab. The workspace chat can save an idea ("save this as an idea"); see spec 12.

## Placing: Find a spot

1. The author taps Find a spot on an idea.
2. `place-idea` (Edge Function) gets `{idea_id, project_id?}`. With a project, it reads that project's sections and a short summary of each. Without one, it reads the author's projects and their summaries.
3. It returns up to 3 spots: `{project_id, section_id, insert_after, reason}`, each reason under 100 characters. They show as a list on the idea.
4. The author picks one. The app opens that project at that paragraph and calls `propose` with `insert_after` and the idea as the intent. The revision carries `idea_id`.
5. Keep marks the idea used; Toss leaves it open. Nothing is drafted before step 4.

Section summaries: generated on demand, cached on `sections.summary` with the section's latest `paragraphs.updated_at`, and regenerated when stale. One model call per stale section.

## Rules

- The interface never grades an idea or the author's pile of ideas: no counts in headings beyond "Used (N)", no streaks.
- An idea is the author's words. The model may quote it in a proposal's intent but never rewrites the idea itself.

## Open questions

1. Should Find a spot search across all projects for an unassigned idea, or ask the author to pick a project first? (Across all projects costs a model call per project summary set.)
2. Can one idea be used more than once (for example in both variant chapters 10A and 10B), or is it used once and done?
3. Should ideas carry a short tag or kind (line, scene, twist, image), or stay plain text?
