# 09 Roadmap: variants, A/B tests, reader view, images, social

These features come after Dec 9. Only the schema hooks in "Now" ship in v1, so later work doesn't need a migration that rewrites every manuscript.

The features connect: alternate chapters are **variants**. A **published edition** puts variants in front of readers. An **A/B test** chooses which variant a reader sees. Readers' **responses** feed results back to the author.

## Now (v1 schema hooks, in 0001_init.sql)

- `sections.variant_group uuid`, `sections.variant_label text`, `sections.is_default_variant boolean`. Sections that share a `variant_group` are alternatives for the same slot in the story. A null group is a normal section.
- `paragraph_kind` gains `image`. Image paragraphs carry `media jsonb` with `{path, alt, caption?, width, height}`. Alt text is required (a check constraint).
- Nothing else. There are no social tables in v1.

## 1. Variants (alternate chapters)

**Concepts**
- A variant group is one slot in the story, such as "Chapter 10". Each section in the group is a variant with a label, such as "Path A".
- Exactly one variant per group is the default. The editor's linear reading order uses the default.

**Editor**
- The section picker shows a group as "Ch 10 · A | B". Tapping a label switches the active variant.
- **New variant:** "Duplicate this chapter as a variant", or "Blank variant".
- **Promote to default:** a toggle per variant.
- **Delete a variant:** confirm. The last remaining variant becomes a normal section.

**AI**
- Context assembly uses the active variant and the sections before it in reading order. It never uses sibling variants.
- Bible cards gain an optional `variant_section_id`. Facts from a kept revision in a variant are scoped to that variant, and the AI sees them only while working in it. Example: Path B's "the gray mare died" never leaks into Path A.
- Threads can be open in one variant and paid off in another. The Threads tab shows them per variant.

**Importer:** detects "PATH A / PATH B" chapters and their epilogues and groups them. Blue Doublet's Ch 10A and 10B become one group.

## 2. Reader view (separate from the editor)

**Editions**
- An author publishes an **edition**: an immutable snapshot of chosen sections (with their variants) and media.
- Readers only ever see editions. Draft edits never leak.
- A new edition replaces the current one for new readers. A reader mid-story keeps their edition until they finish it, or until they choose "Switch to latest".

**Visibility:** each edition is Private (author only), Unlisted (anyone with the link) or Public (on the author's profile). The default is Unlisted.

**Reader UI** (route `read/[editionId]`):
- No paragraph numbers, chat, diff, AI or bible.
- Larger serif type, generous margins, and full-width images with captions.
- A table of contents and progress saved per reader.
- A light, dark and sepia toggle. The reader can be the only dark mode in v2.
- A long-press (or hover) on a paragraph opens the response picker (section 4).

**Variant presentation:** per variant group, in the edition, the author chooses one of:
- **Author's pick:** readers see the default variant only.
- **Reader's choice:** readers pick the path at a choice screen, like the Blue Doublet Ch 10 ending choice. They can read the other path afterwards.
- **A/B test:** the system assigns one (section 3).

Reading needs no account. A reader needs an account to respond or follow.

## 3. A/B tests

**Setup:**
- An experiment is attached to one variant group in one edition, with a traffic split (default 50/50) and a question to answer: Which ending lands? Which opening keeps readers?
- **Assignment is sticky:**
  - Signed-in readers: `hash(experiment_id + reader_id)`.
  - Anonymous readers: a random device id stored locally.
  - A reader always sees the same variant, even after reloads.

**Metrics per variant:**
- Reached the section.
- Finished it (scrolled past its last paragraph).
- Continued to the next section.
- Median time in the section.
- Reaction counts by type.
- Preset feedback counts by phrase.

**Results screen:**
- Per-variant counts side by side.
- Under 30 readers per variant, the screen reads "Too few readers to compare." and shows no winner.
- No significance claims in v2. The screen shows raw numbers and percentages.
- The author ends the test and picks a winner, which becomes the default for the next edition.

**Privacy:** results are aggregate only. The author never sees which reader got which variant.

## 4. Social with a finite response set (no free text)

No free text keeps moderation small: there's no harassment text, spam or slurs to filter.

**Reactions:** a fixed set of 6, stored as codes and rendered as emoji: `heart` ❤️, `laugh` 😂, `wow` 😮, `sad` 😢, `fire` 🔥, `clap` 👏. A reader can attach one reaction per paragraph and one per section.

**Feedback phrases:** a fixed list of 8, stored as codes, attached to a paragraph or section:

| Code | Reader sees |
|---|---|
| `loved_line` | Loved this line |
| `hit_hard` | This hit hard |
| `want_more` | Wanted more here |
| `too_slow` | This dragged |
| `confusing` | Lost me here |
| `didnt_buy` | Didn't buy this |
| `out_of_character` | Felt out of character |
| `typo` | Possible typo |

**Author to reader:** the author can answer a feedback item with a fixed set: "Thanks", "Fixed in the next edition", "That's on purpose". Readers see the answer on their own feedback.

**Community:**
- Readers can follow an author.
- Followers get the new edition in their library. Push notifications come later and are opt-in.
- The author's profile shows public editions, follower count and total reactions. There are no leaderboards.

**What the author sees:** a heat strip beside each paragraph in the editor (a new toggle, "Reader responses"), showing reaction and feedback counts. Tapping it shows the breakdown. This lands where the author already works, and it feeds the AI: "Readers flagged ¶212 as confusing (9)."

**Moderation, abuse and privacy (the minimal set):**
- **Rate limits:** 1 reaction and 1 feedback per reader per paragraph, and 200 responses per reader per day.
- **Block:** an author can block a reader. Their responses disappear from the author's view, and they can't follow or respond again.
- **Hide:** an author can hide all responses on an edition.
- **Report:** readers can report an edition with a fixed reason list (Spam, Hateful content, Sexual content involving minors, Other illegal content). Reports go to an admin queue, which is a table plus a dashboard query in v2.
- **Display names:** readers choose a display name. They can respond as "Anonymous reader" per response, in which case the author sees only counts.
- **Deletion:** deleting an account removes its responses and follows. Edition analytics keep only anonymous aggregate counts.
- **Training data:** reader responses are never used for model training without the author's opt-in and the reader's opt-in.
- **Age:** add a minimum-age gate at sign-up before Public editions launch. Check the legal requirements then. Don't guess them now.

## 5. Images and artwork

**Editor:**
- "Insert image" (in the paragraph long-press menu and the toolbar) adds an image paragraph.
- Pick from the photo library or files. Alt text is required before the image saves, and a caption is optional.
- Image paragraphs have no display number. Proposals never edit images, and a proposal range can't include one.

**Storage:**
- A Supabase Storage bucket `story-media`, private, at path `<owner_id>/<project_id>/<uuid>.<ext>`. Storage policies limit access to the owner.
- Published editions copy their media to the `edition-media` bucket. It's readable through signed URLs issued by an Edge Function that checks the edition's visibility.
- **Limits:** JPEG, PNG and WebP only, 10 MB per file. Resize to at most 2400 px on the long edge before upload.
- Re-encode on the client to strip EXIF data (location). Verify the current Expo image manipulation API before you build this.

**AI:**
- v2 sends only the alt text and caption as context ("[Image: …]"), never the pixels.
- Later: optional AI art (for example a scene illustration from Gemini), with the same keep/toss approval as prose.

## 6. Loose ideas (unplaced story ideas)

> Superseded 2026-12-01 by 11-ideas.md: ideas get their own top-level tab and table instead of a bible card kind.

A place for ideas the author wants in the story but can't place yet: a line of dialogue, an image, a twist, a scene fragment.

Name: "Loose ideas", not "story beats". Writers use "beat" for an event at a fixed point in the plot, and these ideas have no point yet.

Data:
- Add `idea` to `card_kind`. An idea is a bible card with `status = 'active'`, `origin = 'author'`, a short `subject` and the idea in `body`.
- When an idea is used, set `status = 'archived'` and `source_revision_id` to the revision that placed it. Undo on that revision restores the card through `bible_history`, like any other card change.

Context: ideas are NOT sent in the normal prompt. An idea is a possibility, not a fact, and the model must not treat it as canon.

UI:
- A new "Ideas" tab in the bible, for long-form templates only. Ideas list newest first, with "Used" ideas collapsed at the end.
- Quick capture: "+ Idea" in the bible, and in chat "save this as an idea" makes a pending card (same flow as other chat card suggestions).
- Each idea has a "Find a spot" button. It calls `place-idea`.

`place-idea` (Edge Function): input `{project_id, card_id}`. It reads the idea, the section list, and a short summary of each section. It returns up to 3 spots `{section_id, insert_after, reason}`, each reason max 100 chars. The author picks one. The app then calls `propose` with `insert_after` and the idea as the intent. Nothing is drafted before the author picks.

Not in scope: ranking ideas, auto-placing, sharing ideas with readers.

## Future tables (sketch, v2)

```
editions(id, project_id, version, visibility, published_at, snapshot jsonb)
edition_media(edition_id, path, ...)
reader_profiles(user_id, display_name)
follows(reader_id, author_id, created_at)
responses(id, edition_id, section_key, paragraph_key, reader_id, kind 'reaction'|'feedback', code, anonymous bool, created_at)
author_replies(response_id, code)
experiments(id, edition_id, variant_group, split jsonb, status, winner_section_id)
assignments(experiment_id, reader_key, variant_section_id)       -- reader_key = user id or device id
reading_events(edition_id, reader_key, section_key, event 'reach'|'finish'|'continue', ms, created_at)
blocks(author_id, reader_id), reports(id, edition_id, reporter_id, reason, status)
```

Paragraph keys in editions are stable snapshot keys, not live paragraph ids. Responses on an old edition still map to the right text.

## Phasing

| Phase | Ships | Depends on |
|---|---|---|
| A (v1) | Schema hooks above | none |
| B | Image paragraphs in the editor; editions; reader view; Unlisted links | A |
| C | Reactions, feedback phrases, author replies, the editor heat strip, block/hide/report | B |
| D | Variant UI in the editor; Reader's choice; variant-scoped bible | A, B |
| Ideas | See 11-ideas.md | `propose` (after Dec 3) |
| E | A/B tests and results; follows and community; Public visibility with the age gate | C, D |
