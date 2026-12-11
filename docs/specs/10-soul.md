# 10 Soul

SoulWrite exists to keep the author's soul in the writing. This spec defines soul, says how the app can see it, and sets the visual rules for showing it.

## Definition

Soul is the part of the writing only this author could have made. The app looks for three things:

1. **Angle.** The author's stance on the characters, the world or the point. Stored as `author_owned` bible cards ("Your angle") and as the intent the author types for a rewrite.
2. **Hand.** Words the author wrote or changed, as opposed to words the author accepted as they were.
3. **Specifics.** Concrete details from the author's world: names, objects, places, sensory facts, rather than generic phrasing.

Slop is the absence of all three: text accepted whole, generic, with no stance behind it.

## Rules

- **One number, about acts.** The soul meter (moment 5) is the only number. It counts what the author did (paragraphs written or edited, cards added), never whether the writing is good. No grades or streaks. (Reversed 2026-12-02: the author wants proof the work is theirs.)
- **Show acts, not verdicts.** Every visual marks something the author did or did not do yet ("kept as it was", "edited by you"). None of them says the writing is good or bad.
- **The interface never compliments itself or the author.** No "Nice!", no confetti, no "You're on fire". The change in the page is the feedback.
- **Quiet by default.** Marks are low contrast and never cover text. Reduced motion removes every animation and keeps the static state.

## Signals (v1)

| Signal | Source today | Meaning |
|---|---|---|
| Kept as it was | paragraph id is in a `kept` revision's `result_ids` and its `version` is still 1 | AI words the author has not touched |
| Edited by you | same, with `version` > 1 | AI words the author changed |
| Written by you | any other prose paragraph | author's own words |
| Angle | `bible_cards.author_owned = true` | the author's stance, locked |

v2 moves "kept / edited / written" into a `paragraphs.source` column set by `keep_revision` and the author-edit trigger, so it survives undo, splits and imports without joining revisions. Until then the prototype derives it on the client.

Specifics have no signal yet. A later version can ask the bible check to flag generic lines ("a sense of", "something about"), shown as notes, never as a score.

## Moments

### 1. Ink takes over (prototype, built)

- A paragraph kept from a proposal and not yet edited carries a faint ochre wash and an ochre rule in the gutter.
- The first author edit burns the wash off: it fades from left to right over 900 ms and the gutter rule shrinks to nothing. After that the paragraph looks like any other.
- Reduced motion: the wash disappears with no animation.
- Screen readers: a kept paragraph has the hint "Kept from a proposal. Not edited yet."
- No label, toast or count. Over a chapter, the author sees how much of the page is still the AI's.

### 2. Fingerprint strip (prototype, built)

- A 6 px strip at the right edge of the manuscript, one tick per prose paragraph in order: neutral grey for written by you, grey with an ochre edge for edited by you, ochre for kept as it was.
- It appears only once the section holds text from a Keep. A section the author wrote alone shows no strip.
- Short chapters stack the ticks at the top, 16 px apart. Long chapters compress them to fit the strip's height.
- Tapping an ochre tick scrolls to that paragraph. Grey ticks are not interactive.
- Screen readers get one button per ochre tick: "Paragraph N, kept as it was. Go to it."
- The strip has no total, legend count or percentage.

### 3. Ember on the angle (later)

- Locking a card as "Your angle" settles a small ember into its lock icon (600 ms, once).
- Cards with an angle keep a faint warm edge in the bible.

### 4. Keep starts the handover (later)

- After Keep, the swipe or button animation ends with the new text still washed in ochre, so the next natural move is an edit.

### 5. Soul meter (built 2026-12-02)

- A pill in the workspace top bar: a flame that fills from its base to its tip, and a percentage ("Soul" label on wide screens). Tapping it opens the breakdown.
- Score = 70% hand + 30% bible.
- Hand = the author's share of the prose paragraphs in the default variants. Written by you and edited by you count 1. Kept as it was counts 0.
- Directed by you (changed 2026-12-10): a kept proposal that rewrote existing text counts as the author's request, since the author picked the span and said what to change (in the app or through their own AI). Words the rewrite carried over keep the credit they had, and new words count half, so the paragraph counts at least 0.5. Cutting back an overused word is a directed rewrite. New text the AI added with no text under it counts 0. Computed in `src/lib/soul.ts` from kept revisions, oldest first.
- Bible = (active cards that are not `auto_from_prose`, or are locked) + images, full at one per 10 prose paragraphs and never fewer than 10.
- Directed paragraphs lose the ink wash and show as "edited" in the fingerprint strip.
- The flame fills over 1100 ms. When the number goes up, it flickers once (scale 1.18, then settles). Reduced motion: no fill or flash animation.
- The breakdown lists paragraphs written, edited, directed, kept as they were, cards and images. No praise copy.

## Branding

- Wordmark: "Soul" in Homemade Apple, "Write" in Literata SemiBold (chosen 2026-12-01 from eight faces in `docs/wordmark-options.html`, because it looks written by a person). Built as `src/components/wordmark.tsx`, used on sign-in (36) and Projects (26).
- Homemade Apple stops reading below about 24 px, so the wordmark never goes in the 18 px top bar.
- The logo mark and app icon come from Gemini. Cursive does not survive at icon size, so the icon is a separate mark, not the wordmark.
- The script face is for the wordmark only. It is never used for body text, buttons or labels.
