# 14 Versioning: history and checkpoints

The database already records every change: `paragraph_history` holds each edit, kept proposals can be undone, and `bible_history` has Restore. The author can't see any of it. This spec adds two things on top of that data:

1. **Changes:** a timeline of one chapter's edits, with a word diff and Restore.
2. **Checkpoints:** a named copy of the whole project (every chapter and the bible) that the author can compare with now and restore.

Status: built 2026-12-01 (migrations 0012, 0013; `src/app/project/[id]/history.tsx`). Checkpoints are project-wide (decided 2026-12-01).

Not in this spec: alternate chapters and published editions (spec 09). An edition is a snapshot for readers; a checkpoint is a snapshot for the author. They can share the snapshot format later.

## Data

```sql
create table checkpoints (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects on delete cascade,
  label text not null check (char_length(label) between 1 and 120),
  kind text not null check (kind in ('manual', 'auto')),
  reason text,                 -- auto only: 'proposal', 'restore', 'day'
  revision_id uuid references revisions on delete set null,  -- the proposal it was taken before
  snapshot jsonb not null,     -- see "Snapshot" below
  words int not null,
  created_at timestamptz not null default now()
);
create index on checkpoints (project_id, created_at desc);
-- RLS: owns_project(project_id), like every other table.
```

### Snapshot

```json
{
  "sections":   [{ "id", "position", "label", "variant_group", "variant_label", "is_default_variant" }],
  "paragraphs": [{ "id", "section_id", "position", "kind", "body", "media", "version" }],
  "cards":      [{ "id", "kind", "subject", "body", "author_owned", "status", "thread_state", "planted_section_id", "paid_section_id" }]
}
```

- A full copy, not a list of changes. Rebuilding a past state from `paragraph_history` breaks on cascaded deletes (they write no history) and on moves, so it is not reliable enough for Restore.
- Size: Blue Doublet is 958 paragraphs and 170,000 characters, so one snapshot is about 250 KB before Postgres compression. Thirty auto checkpoints are under 10 MB.
- Not in the snapshot: chat, ideas, voice, embeddings, continuity notes and pending proposals. Embeddings refresh lazily after a restore (spec 13).
- Image paragraphs keep their `media` path. Storage files are not copied, so a deleted image file stays deleted.

### Functions (security invoker)

- `create_checkpoint(p_project, p_label, p_kind, p_reason, p_revision)` builds the snapshot in SQL and inserts the row. It returns the id.
- `restore_checkpoint(p_checkpoint, p_section default null)`:
  1. Takes an auto checkpoint with reason `restore` ("Before restoring <label>").
  2. With no section: makes the project's sections, paragraphs and bible cards match the snapshot. Sections and paragraphs created after the checkpoint are deleted. Deleted ones are inserted again with their old ids, so embeddings, notes and card sources still point at them.
  3. With a section: restores that chapter's paragraphs only. The bible and other chapters stay as they are. If the chapter no longer exists, it is inserted at its old position.
  4. Writes `paragraph_history` rows for every changed paragraph, like an author edit, so the Changes timeline shows the restore.
  5. Marks pending proposals in changed ranges as stale (the existing trigger does this).
- Retention: a trigger keeps the newest 30 auto checkpoints per project. Manual checkpoints are kept until the author deletes them.

## When an auto checkpoint is taken

- **Before a large proposal is kept:** the proposal rewrites or deletes 5 or more paragraphs. Label: "Before: <intent>". Small proposals already have Undo.
- **Before a restore:** "Before restoring <label>".
- **First edit of the day:** the first author edit or kept proposal on a UTC day. Label: "Start of Dec 1". Writes with no signed-in user (admin SQL, service jobs) skip it (0013).

## Screens

### History (new screen)

Opened from the project menu (the ⋯ in the workspace top bar) as "History". Two tabs: Checkpoints and Changes.

**Checkpoints tab**
- "Save checkpoint" at the top. It opens one field, Name, prefilled with the date ("Dec 1, 4:12 PM"), and Save.
- The list, newest first. Each row: label, date, word count, and a small "auto" tag on auto checkpoints.
- Tapping a row opens **Compare**:
  - A list of chapters that differ from now: "Ch 3: 12 paragraphs changed", "Ch 7: not in this checkpoint", "Ch 9: deleted since".
  - Bible differences as one row: "Bible: 4 cards differ".
  - Tapping a chapter shows a word diff, checkpoint on the left (or above on a phone) and now on the right (or below). It uses the `diff` package the proposal view already uses.
  - Buttons: "Restore this chapter" (in the chapter diff) and "Restore whole project" (at the top).
- Restore confirms once: "Restore Ch 3 to 'Before the Ardane rewrite'? A checkpoint of the current text is saved first."
- Rename and Delete on manual checkpoints (swipe on a phone, ⋯ on a wide screen). Delete confirms.

**Changes tab**
- Scoped to the chapter open in the workspace. A chapter picker sits at the top.
- Edits are grouped:
  - A kept proposal is one group: "Kept: <intent>", with Undo when `undo_revision` still allows it.
  - Author edits are grouped into sittings: edits less than 30 minutes apart form one group. Label: "Your edits, Dec 1, 2:10 to 2:45 PM".
  - A restore is one group: "Restored from <label>".
- Each group expands to its paragraphs with a word diff. Each paragraph has "Restore this text" (sets the body back to `body_before`). A deleted paragraph has "Put it back" at its old position.
- The tab loads 50 groups at a time.

### Workspace

- A paragraph's ⋯ menu gets "History", which opens the Changes tab filtered to that paragraph.
- After a restore, the workspace reloads the chapter and the bible.
- No new chips or banners. Checkpoints are quiet unless the author opens History.

## AI

- The MCP (spec 15) has `save_checkpoint`. No tool restores one; restore stays with the author in History. The built-in chat has no checkpoint action yet.
- Before a chat action that rewrites 5 or more paragraphs, the same auto rule applies.

## Copy

- Labels only: "Save checkpoint", "Restore this chapter", "Restore whole project", "Put it back", "Restore this text".
- The confirm text states the consequence, as above. No line about how safe it is.

## Tests (PGlite, like migration.test.mjs)

- Checkpoint, edit, delete a paragraph, add a section, then restore the whole project: text, order, ids and cards match the snapshot. The new section is gone. A "Before restoring" checkpoint exists.
- Restore one chapter: other chapters and the bible are unchanged.
- Restore a chapter that was deleted: it comes back at its old position.
- Retention: the 31st auto checkpoint removes the oldest auto one and no manual ones.
- RLS: another user can't read, create or restore a checkpoint.

## Open questions (defaults in use until answered)

1. Should a whole-project restore also restore the bible? Default: yes, because a rewrite often adds cards that only make sense with the new text. Chapter restore never touches the bible.
2. Should the Day checkpoint also be taken when the author only reads? Default: no. Only an edit or a kept proposal takes it.
3. Should the bulk import (a pasted manuscript) take a checkpoint right after it finishes, labelled "Imported"? Default: yes.

## Build notes (2026-12-01)

- Open questions taken at their defaults: a whole-project restore restores the bible; the Day checkpoint needs an edit.
- Not built: the "Imported" checkpoint (there is no import flow yet) and the paragraph-menu History link (paragraphs have no menu yet). History opens from a clock button in the workspace top bar.
- The large-proposal checkpoint lives in `keep_revision`, which now wraps the original as `keep_revision_apply`, so the app and the MCP both get it.
- Restore groups in Changes are matched by time: edits within 10 seconds after a "Before restoring" checkpoint.
