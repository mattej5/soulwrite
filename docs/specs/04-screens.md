# 04 Screens

Routes use Expo Router. Breakpoints: **compact** < 768 px wide (iPhone, small Android), **regular** ≥ 768 px (iPad, tablets, web). Canvas artboard names are in brackets.

## Route map

```
src/app/
  _layout.tsx                 auth gate, fonts, theme
  sign-in.tsx                 [iPhone · Sign in]
  auth/callback.tsx           magic-link landing
  (main)/_layout.tsx          compact: bottom tabs (Projects, Ideas, Voice, Account); regular: same tabs as a top bar
  (main)/index.tsx            [iPhone · Projects]
  (main)/ideas.tsx            ideas inbox (11-ideas.md)
  (main)/voice.tsx            [iPhone · Voice profile]
  (main)/account.tsx          sign out, delete account, AI access status
  project/new.tsx             [iPhone · New project]
  project/[id]/_layout.tsx    loads the project; holds workspace state
  project/[id]/index.tsx      the workspace: [Manuscript] [Talk it out] [Glow] [Proposal]; regular: [iPad · Workspace] [Web · Workspace]
  project/[id]/bible.tsx      compact only: [iPhone · Story bible]. Regular shows the bible as a side panel.
  project/[id]/interview.tsx  [iPhone · Discovery interview]
```

## Sign in
- States: idle, sending, sent ("Check your email…"), error (shows the Supabase message).
- The email field has a label and uses the email keyboard type.

## Projects
- Filter chips: All, Long form (novel, article, script), Short form (short_post).
- Each card shows the type label, the title and a status line computed from data, for example "10 chapters · 2 open threads · edited today" or "Draft · 1 proposal waiting".
- Empty state: "No projects yet." with a New button.
- Long-press (compact) or a context menu (regular) offers Rename and Delete. Delete needs a confirm that names the project.

## New project
- A title field and 4 type options (06-templates.md).
- Buttons: "Start with N questions" (opens the interview) and "Skip, just talk it out" (opens the workspace with the chat open).
- Creates the project, its first section (label from the template) and an empty bible.

## Discovery interview
- A chat-style screen with a progress bar (step of N) and a Skip control.
- Each answer can produce bible cards, shown inline as "Add to bible?" cards with Add and Edit first.
- Answers come by typing, by voice, or by tapping a quick-reply chip.
- Finishing or skipping opens the workspace. Progress is saved in `projects.interview`, so leaving and coming back resumes.

## Workspace (the core screen)

### Compact (iPhone)
- **Top bar:** back, project title, section picker (label ▾), bible button.
- **Manuscript:** numbered paragraphs in the serif font. Tapping a paragraph selects it (anchor mode, see 05-interactions.md).
- **Chat sheet:** a bottom sheet with three detents:
  - **Peek:** the input row only. This is the default.
  - **Half:** about 55% of the height.
  - **Full.**
- The sheet's rules for coming up and going down are in 05-interactions.md.
- **Proposal card:** shown in place in the manuscript, at the range's position.

### Regular (iPad, web)
- **Layout:** left, manuscript (flex). Right, a panel of 360 to 400 px with two tabs, Chat and Bible.
- **Web:** adds a chapter list on the left at widths ≥ 1200 px.
- **Keyboard (web and iPad):** ← tosses and → keeps the focused proposal. Enter sends chat.

### States
- Loading (skeleton lines).
- Empty section: "Nothing here yet. Talk it out, or start typing."
- Offline:
  - A banner reads "Offline. Edits save when you reconnect." for the author's own edits, which are queued.
  - AI is disabled while offline.
- AI off (no access): see 02-auth-and-access.md.

### Author editing
- Double-tap (compact) or click (regular) puts a paragraph in edit mode, with a plain multiline text field.
- Bold and italic are inline Markdown stored in the paragraph text: `**bold**`, `*italic*` (underscore forms too). The editor shows the markers; B and I buttons under the field (and Cmd/Ctrl+B, Cmd/Ctrl+I on web) wrap or unwrap the selection. Everywhere else the text renders styled. Copy as plain strips the markers, Markdown keeps them, rich text converts them.
- Enter at the end of a paragraph creates a new paragraph. Backspace in an empty paragraph deletes it, with Undo.
- Saving bumps the version and marks any overlapping proposals as stale. A stale proposal shows "The text changed. Redo this proposal?" with Redo and Toss.

## Story bible
- Tabs: All, Characters, Canon, Themes, Style, Threads. Themes (added 2026-12-10, novels only) hold what the story is about underneath: the subject is the theme, the card says what the story says about it. New theme cards start as "your angle". The AI reads them as themes to carry through scenes, not to state; extraction from kept prose does not write them.
- At the top: cards updated in the last 60 seconds (highlighted), then pending suggestions (dashed border, with Add and Not now).
- **Author-owned cards:**
  - They show a lock and the label "Your angle."
  - The AI can't change them. A suggested change appears as a pending suggestion.
- The **History** button lists `bible_history`, newest first. Each row has Restore.
- Add a card with a "+" button: pick a kind, then write the body. Author-added cards default to `author_owned = true` for character, canon_rule and style_rule.

## Short post (same workspace, short_post template)
- A length bar under the top bar shows the count against the target (words or characters).
- Check chips: em dash count and banned-word count. Tapping one highlights the hits.
- The section picker is hidden, since there's only one section.
- A Copy button in the top bar copies plain text, with paragraphs joined by a blank line.

## Voice
- Samples list (title and word count), "Paste a sample" (title plus a text area, 20,000 characters max), and Delete.
- Rules list with toggles, plus "Add rule".
- Banned words as chips, with "+ Add" and remove.
- Watch words (added 2026-12-10), the same way: words the author is cutting back, often one model's habits. They get a dotted underline in the manuscript, both AIs are told to use them rarely, and Writing stats adds to the list. A hidden `ignored_words` list holds words marked "Not a tell" in Writing stats.
- Notes: a free-text field.
- One profile per author, used in every project. There are no per-project overrides (decided 2026-12-01): a copy drifts from the default the moment the default changes. A project refines the voice with Style and Never cards in its own bible, which the AI reads right after the voice (03-ai.md context order).
- Per-project samples: not now (decided 2026-12-01). Revisit if short posts start to sound like the novel.
- Status: the override UI built in step 9 is removed when this is built. Existing override rows are converted (see 01-data-model.md, "Voice without overrides").

## Writing stats
- Opened from the workspace top bar. Counts the default variant of each section.
- Tiles: words, unique words, variety, words per sentence, paragraphs.
- Watch words with their count in this project, as chips.
- Unusual for English (the default list): words used at least 4 times and at least 8 times as often as everyday English, most unusual first, names hidden. Everyday English is the SUBTLEX-US subtitle corpus (`_shared/english-freq.ts`); words rarer than 1 per million count as 1 per million. "Most used" switches to plain counts.
- A word's page: every use, "Watch this word", "Not a tell", and the cut-back form (uses to keep, optional replacements, one proposal per paragraph).

## Account
- Email, "AI access: on / off", and "Today: N of M AI calls."
- Sign out. Delete account (02-auth-and-access.md).
