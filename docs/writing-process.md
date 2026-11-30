# Writing process, codified for the app

Draft, 2026-11-29. Sources are writer, editor and ghostwriter guides (listed at the end). No standards body defines one "official" process. The stages below are the convention that most sources share. The names of the editing levels vary between sources, so the app defines its own terms and uses them consistently.

## Core framing

The app treats the AI as the ghostwriter and the user as the author (the ghostwriter's client). Ghostwriters already solved the problem this app targets: writing in someone else's voice without making it sound generic. Their process is interviews, voice capture, an approved outline, drafts in batches, and review rounds. The author keeps three things a ghostwriter never takes: intent, taste and the final approval.

## Stages

Each stage has an artifact, an owner and an exit gate. A stage ends only when the author passes its gate. Every stage can loop back to an earlier one.

| # | Stage | Artifact | Author owns | AI does | Exit gate |
|---|---|---|---|---|---|
| 0 | Capture | Idea journal entry (text or voice memo) | The raw idea | Transcribe, tag, link to a project | None. Capture never blocks. |
| 1 | Discovery | Project brief: type, audience, goal, canon fidelity, what it should feel like | Answers | Asks interview questions, one at a time, and drafts the brief from the answers | Author approves the brief |
| 2 | Voice capture | Voice profile: samples, style rules, banned phrases, negative constraints | Samples and vetoes | Extracts style rules from samples. Proposes negative constraints ("nobody explains their feelings"). | Author approves the profile |
| 3 | Story bible | Characters (with the author's angle on each), canon rules, world facts, POV knowledge | Character angles, canon calls | Extracts entities and facts from drafts and canon notes | Author approves the first version. After that it updates on every approved revision. |
| 4 | Outline | Chapter-by-chapter plan with an emotional intent per chapter or scene | Intent per beat | Proposes structure and flags gaps | Author approves the outline before drafting starts |
| 5 | Drafting | Chapters in batches, with numbered paragraphs | Reads each batch | Drafts a few chapters at a time against the brief, voice profile, bible and outline | Author reads the batch. Drafting does not run ahead of review. |
| 6 | Developmental edit | Critique of structure, pacing, character arcs, plot holes, continuity and timing | Decides which notes to act on | A different model from the drafter does the critique | Author accepts or rejects each note |
| 7 | Revision | Anchored revisions: location, intent, continuity note, draft, diff | Intent and approval | Drafts each revision, checks it against the bible, shows the diff | Approve or reject each diff. A pre-revision version is always kept. |
| 8 | Line edit | Sentence-level pass: word choice, rhythm, voice, clichés, AI tells | Taste calls | Flags stock phrasing, abstract emotion labels, rule-of-three rhythm, tidy closing lines | Author approves |
| 9 | Copyedit | Consistency and facts: names, canon terms, timeline, house style | Final calls on house style | Runs mechanical checks against the bible and style rules (for example "Lenses", never "Lens") | Author approves |
| 10 | Beta read | Reader reactions | Picks the readers. Decides which feedback rings true. | Collects and groups feedback by paragraph | Author decides whether to loop back to stage 6 or 7 |
| 11 | Proofread | Final error pass | Sign-off | Catches the errors that remain | Author signs off |

## Rules the stages imply

1. **One editing level at a time.** Critique mode asks the level first (developmental, line, copy or proof). A line edit on a chapter that needs cutting wastes the author's time.
2. **The drafter does not critique its own work.** Use a second model, or a second pass with an adversarial prompt.
3. **Approval is the only way text changes.** The AI proposes diffs and never edits in place.
4. **The bible updates on approval.** An approved revision that changes a fact updates the bible in the same step. A bible that falls behind causes continuity errors.
5. **Intent is required for drafting and revision.** The AI asks for the emotional intent if the author did not give one. Voice input is the default way to give it.
6. **Review in batches.** The AI drafts a few chapters, then stops for review. This is the ghostwriter rhythm, and it keeps the author's taste in the loop.

## Writing types use subsets of the stages

| Type | Stages |
|---|---|
| Novel, fan fiction | All of them. Fan fiction adds canon fidelity to stage 1 and canon rules to stage 3. |
| Ghostwritten book (writing for a client) | All of them. In stages 1 and 2 the client is interviewed and the client approves at each gate. |
| Script (YouTube) | 0, 1, 2, 4, 5, 7, 8, then a read-aloud check in place of stage 9 |
| Article, newsletter | 0, 1, 2, 4, 5, 6 (light), 7, 8, 9 |
| Short post (X, LinkedIn) | 0, 2, 5, 8. The voice profile does most of the work. |

## How the Blue Doublet session maps

| Session step | Stage |
|---|---|
| Story bible written with Gemini | 3 |
| Gemini's critique and the brief | 6 |
| Conflict checks between the brief and the book (Lenses, timing break, Ch 5 speech repeat) | 6 and 9 |
| Revisions with location, intent and continuity notes | 7 |
| Guardrails (no em dashes, emotion through hands, weather and work) | 2 |
| Batches 1 to 4, each approved before merge, pre-revision copy kept | 5 and 7 gates |
| Canon fixes (rupees, Stalchildren, five temples) | 9 |

Stages 1, 4 and 10 had no formal artifact. The brief, outline and reader feedback lived in conversation. That gap is where the app adds the most structure.

## Dec 3 scope

Build stages 3, 5 (pre-loaded), 7 and a minimal 2:

- Numbered manuscript, with Blue Doublet Ch 3 pre-loaded.
- Tap a paragraph and give the intent by text or voice.
- The diff with approve and reject, and version history.
- Bible drawer: characters, canon rules, style rules and negative constraints, injected into every prompt.

Show the full stage map in the presentation as the roadmap. Everything else waits.

## Sources

- [Writers & Artists: working with a ghostwriter](https://www.writersandartists.co.uk/advice/step-step-guide-working-ghostwriter)
- [Amy Suto: memoir ghostwriting process](https://www.amysuto.com/desk-of-amy-suto/my-process-how-i-ghostwrite-books-as-a-memoir-ghostwriter?rq=memoir)
- [Column Content: book ghostwriting process](https://columncontent.com/book-ghostwriting-process/)
- [Scribe Media: how it works](https://scribemedia.com/how-it-works)
- [Reedsy: types of editing](https://reedsy.com/blog/types-of-editing/)
- [Writer's Digest: 6 types of editing](https://writersdigest.com/write-better-fiction/what-are-the-6-different-types-of-editing)
- [ALLi: editing terminology](https://selfpublishingadvice.org/understanding-basics-editing-terminology/)
- [Scribophile: novel writing process](https://scribophile.com/academy/how-to-write-a-novel-a-complete-guide-to-the-novel-writing-process)
- [NowNovel: the writing process](https://nownovel.com/the-writing-process/)
