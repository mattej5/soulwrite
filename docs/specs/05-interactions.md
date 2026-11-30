# 05 Interactions

These four moments are the demo. Build them with react-native-gesture-handler and react-native-reanimated, so they run on the UI thread on native and work on web. Before you install them, check the versions with `npx expo install`.

## 1. Vague feedback glow

Trigger: `chat` returns `range_suggestion`.

1. On compact, the chat sheet drops to peek. The manuscript scrolls so the first suggested paragraph sits about 30% from the top.
2. The suggested paragraphs glow:
   - Background fades to `glow.bg` over 250 ms.
   - Ring and outer shadow pulse once: scale 1 → 1.01 → 1, 600 ms.
   - Each paragraph shows a check badge.
3. A pill above the range says "Agent picked these", followed by the reason.
4. Tapping any paragraph toggles it in or out of the range. A paragraph next to the range shows "+ Tap to add" with a dashed outline. Non-adjacent taps are allowed, and the range becomes the span from first to last.
5. A bottom bar shows the intent field, prefilled from the user's message, and the button "Rewrite N paragraphs". It calls `propose`. Nothing is drafted before this tap.
6. Cancel (back, or Escape on web) clears the glow and keeps the chat message.

Reduced motion: skip the pulse and the fade. Show the static glow.

## 2. Proposal and swipe

The proposal renders in the manuscript where its range sits:
- **Intent chip** (ink), and the **bible check chip**: green "Bible check passed", or ochre "2 notes" that opens the notes.
- **Diff:**
  - Words that change inside a paragraph: inserted words on the insert color, deleted words struck through on the delete color.
  - New paragraphs: a "+" gutter and a full insert background.
  - Removed paragraphs: struck through, collapsed to 2 lines with "show".
- Unchanged text within the range is dimmed, with "(unchanged)".
- **Continuity note**, if there is one.

Word diff: run a word-level diff (a diff library) between the original and proposed bodies, aligned by paragraph order.

**Swipe (compact):**
- The card follows the finger horizontally and rotates up to 4°.
- Past 35% of the width, it commits on release. Short of that, it springs back.
- Right is Keep: the background tints green and a "Keep" label fades in. Left is Toss: red tint and a "Toss" label.
- On Keep, the card text morphs in place:
  - The diff colors fade out over 300 ms, leaving the new text as plain manuscript.
  - The paragraph numbers renumber with a count-up.
- On Toss, the card slides out, and the original text fades back to full opacity.
- Haptics on commit, on native only: a light tick for Toss and a success notification for Keep.

**Buttons:** Toss and Keep are always visible under the card, for accessibility and for regular layouts. Keyboard: ← and →.

**Undo:** for 8 seconds, a toast offers Undo (`undo_revision` or un-toss). After that, Undo lives in History.

## 3. Bible updates on keep

1. After `keep_revision` succeeds, call `extract-bible`.
2. For each applied card, a toast stacks above the Undo toast:
   - Header: "Bible updated", then the card kind and subject.
   - Body: the card text.
   - Footer: "From ¶N".
   It enters with a 200 ms slide-up and stays 6 seconds. Tapping it opens the card.
3. In the bible (drawer or panel), the card sits at the top with the glow ring for 60 seconds, labelled "Updated just now".
4. Pending suggestions add a badge count to the bible button. Nothing animates for them, because they wait quietly for the author.

## 4. Open threads (long form)

- The Threads tab lists open threads first, each showing where it was planted. Paid-off threads follow, collapsed.
- When `extract-bible` marks a thread paid off, its toast reads "Thread paid off: <subject>".
- The bible button shows a small count of open threads.

## Compact chat sheet rules

| Event | Sheet goes to |
|---|---|
| User taps the input or the mic | half |
| A range suggestion arrives | peek (show the glow) |
| A proposal arrives | peek, and scroll to the proposal |
| User taps a paragraph while the sheet is half or full | peek, anchor mode starts |
| Anchor mode: the user selects 1 or more paragraphs | peek, with the intent bar replacing the input row |
| User drags the handle | follows the finger, snaps to the nearest detent |

## Anchor mode (direct targeting)

Tapping a paragraph while no glow is active selects it (the glow style without the pulse). Tapping more paragraphs extends the selection. The intent bar appears: an intent field, the mic, and "Rewrite N paragraphs". "Insert after" is in the paragraph's long-press menu, and it creates an empty range with `insert_after`.

## Motion tokens

| Token | Value |
|---|---|
| fast | 150 ms ease-out |
| base | 250 ms ease-out |
| emphasis | 600 ms, spring (damping 14) |
| toast-life | 6 s, Undo 8 s |

Every animation checks reduced-motion: it uses opacity only, or no animation.
