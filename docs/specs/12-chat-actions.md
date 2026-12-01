# 12 Chat actions

Decided 2026-12-01: SoulWrite stays a strong UI with AI-assisted actions. Chat becomes a second way to trigger those same actions; it does not become an autonomous workflow. Everything chat does lands as something the author decides on.

Status: spec only, questions answered 2026-12-01. Ready to build after Dec 3.

## Principle

- **Same actions, two doors.** Every chat action already exists as a UI action (or is added to the UI at the same time). Chat never gets a power the UI lacks.
- **Nothing applies itself.** A chat action produces a proposal (Keep or Toss), a pending card (Add or Not now), a pending section (Add or Not now), or a prefilled form (Confirm). The one exception is saving an idea, because the idea is the author's own words; it shows an Undo toast.
- **Bulk is allowed, and visible.** Chat may draft a lot at once. The text arrives as kept-from-a-proposal text, so the ochre wash and the fingerprint strip (spec 10) show exactly how much of the page is still the AI's.

## Actions

`chat` returns any of these keys next to `reply`. One reply may carry several (for example a proposal plus card suggestions).

| Key | Shape | Lands as | Today |
|---|---|---|---|
| `proposal` | `{range_ids, insert_after, at_start, intent, proposed[], continuity_note}` | proposal card in the manuscript | built, except `at_start` |
| `range_suggestion` | `{paragraph_ids, reason}` | glow and the intent bar | built |
| `card_suggestions` | `[{kind, subject, body}]` | pending cards, badge on the bible | not built |
| `new_section` | `{label, after_section_id}` | "Add Chapter 4: The Ferry?" chip in chat: Add / Not now | not built |
| `save_idea` | `{body, project_id}` | idea row (11-ideas.md), toast with Undo | not built |

- `at_start: true` places a proposal at the top of a section. This is what lets chat draft into an empty chapter. `keep_revision` already handles a range with no anchor (it inserts before the first paragraph).
- No product cap on how many paragraphs a proposal holds (today's limit of 12 is lifted for drafts). The only limit is the model's output length; a draft longer than one reply continues in a second proposal placed after the first. The bible check runs on each proposal as usual.
- `new_section` followed by a draft: when the author taps Add, the section is created; chat's next turn can then propose into it with `at_start`.

## The brief before a draft

A draft is only as soulful as what the author gives it. Before chat drafts new prose from scratch (an empty section, or a request for a new scene), it checks that it has a brief:

- **Who** is in it, and whose eyes it is seen through.
- **What happens**, and what is different by the end.
- **The angle:** what the author wants the reader to feel or notice, in their words.
- **One specific:** a detail only this author would put there (an object, a line, a place).

Rules:
- Chat reads the bible, the interview answers and recent chat first, and only asks about what is missing.
- It asks one question at a time, in the reply, never a form.
- When the brief is covered, it says so in one line and drafts.
- "Just draft it" (or any clear equivalent) skips the brief; chat drafts with what it has and lists the gaps in the continuity note.
- Rewrites of existing paragraphs skip the brief: the text and the intent are the brief.

The brief is kept as `chat_messages.meta.brief` on the reply that drafts, so the author can see what the draft was built from.

## Starting a project from a description

On New project, a "Describe it" field sits under the title. When the author fills it and taps Start:

1. `start-project` (Edge Function) gets `{type?, title, description}`. It returns `{type, title, answers: {question_key: text}}`: the template type if the author didn't pick one, and an answer for each interview question it can fill from the description.
2. The project is created and the interview opens with those answers prefilled in the input, one question at a time. The author sends, edits or skips each. Card suggestions come from the author's sent answers, as today.
3. Nothing is written to the bible before the author sends an answer and taps Add.

## End to end: a first chapter from chat

1. New project, Describe it, Start.
2. Interview: confirm or edit the prefilled answers; Add the cards that fit.
3. Workspace chat: "Draft chapter 1 from the premise. Open on the ferry."
4. Chat checks the brief and asks for what's missing (for example the one specific), then replies with a proposal (`at_start`) and card suggestions for anything new it invented.
5. Keep. `extract-bible` updates the bible; the wash and the strip mark every paragraph as kept as it was.
6. The author edits; the wash burns off paragraph by paragraph.

## Costs

Each chat turn is one model call plus one bible-check call when it carries a proposal. `start-project` is one call. A first chapter from scratch is about 6 calls (start, interview answers, draft, bible check, extract). The daily limit (200) is unchanged.

## Decisions (2026-12-01)

1. Draft size: no product cap. The agent earns a soulful draft by collecting the brief first.
2. Card suggestions from chat need Add, like every other suggestion.
3. Starting from chat: the "Describe it" field on New project. No chat on the Projects screen.
