# 08 Delivery

## Build order

Each step ends with something you can click through.

1. **Scaffold:** Expo Router default template, theme, fonts, icons, empty routes, Supabase client. Runs on web and in the iOS simulator.
2. **Data:** migration 0001, RLS, the functions from 01-data-model.md. Seed script for Blue Doublet on Vin's account.
3. **Auth:** magic link on web and iOS, the auth gate, `ensure_user_setup`.
4. **Projects and manuscript (no AI):** create a project from a template, read and edit paragraphs, sections, bible CRUD. This alone satisfies the course's CRUD requirement.
5. **AI plumbing:** the Edge Function pipeline, ai_access, usage, `chat` with plain replies.
6. **Proposals:** `propose`, the diff card, Keep/Toss buttons, `keep_revision`, `undo_revision`.
7. **Signature moves:** range suggestion and glow, swipe gesture, `extract-bible` with update toasts.
8. **Interview,** the short post template and the length bar.
9. **Dec 9 items:**
   - Threads.
   - The voice screen and overrides.
   - The bible check notes.
   - Voice input.
   - Web deploy.
   - Polish.

## Milestone: Dec 3 presentation

Must work live on Vin's account, on the iPad or iPhone simulator, or a device, plus the web:
- [ ] Sign in with a magic link
- [ ] Projects list with Blue Doublet pre-loaded, and creating a new project from a template
- [ ] Workspace with numbered paragraphs, and the chat
- [ ] "Not digging how this scene ends" leads to a glow on a sensible range. Tapping adjusts the range.
- [ ] Rewrite leads to a proposal with a diff, and both Swipe Keep and Swipe Toss work
- [ ] Keep updates the bible card with a toast. Undo restores the text and the card.

## Milestone: Dec 9 turn-in

- [ ] Everything in the Dec 3 list
- [ ] Interview for all 4 templates
- [ ] Short post length bar and checks
- [ ] Open threads
- [ ] Voice profile and overrides used in prompts
- [ ] ai_access gate tested with a second account (no row leads to AI off; adding the row leads to AI on)
- [ ] Web build deployed at a public URL
- [ ] Android build runs in an emulator or Expo Go (screenshot for the write-up)
- [ ] AI-use documentation and the rubric filled in

## Acceptance tests

Automated tests:
- **SQL (pgTAP, or a script against a local Supabase):**
  - RLS: user B can't read or write user A's rows in every table.
  - `keep_revision` replaces the range, writes history and rejects stale ranges.
  - `undo_revision` restores the text and the cards.
- **Edge Functions (Deno tests):**
  - No ai_access returns 403.
  - Over the limit returns 429.
  - Bad model JSON triggers one retry, then 502.
  - The deterministic em dash and banned-word scan.
- **Client (Jest):**
  - Paragraph renumbering after keep.
  - Word diff rendering.
  - The sheet detent rules table.

Manual checks, run on iPhone, iPad and web for each milestone:
- [ ] Every interactive control works with the keyboard on web, and with VoiceOver labels on iOS
- [ ] Reduced motion setting removes pulses and slides
- [ ] Offline: edits queue, AI is disabled, and the banner shows

## Demo script (Dec 3, about 3 minutes)

1. Open SoulWrite on iPad. Show the projects list, then open The Blue Doublet.
2. Ch 3: scroll to the council scene and read ¶159 aloud.
3. Type or say: "Hmm… not digging how this scene ends."
4. The glow lands on ¶159 and ¶160. Tap ¶158 to add it, tap it again to remove it, and explain that the agent picks and you decide.
5. Intent: "Hurt pride and longing. Don't name it." Tap Rewrite.
6. Show the proposal: the inserts, the bible check, the continuity note.
7. Swipe right. The text settles and the bible toast reads "Link knows: Zelda gripped his tunic…".
8. Open the bible. The card glows at the top, Zelda's angle is locked, and the threads list shows the black thread still open.
9. Pick up the iPhone to show the same project on the compact layout. Then show the web URL.
10. Close: the 12-stage process map as the roadmap (from research/writing-app/writing-process.md).

Backup: record a screen capture of steps 3 to 8 the night before, in case the network or the AI fails.

## Course deliverables (IS 543 Project 2, Option 2)

- **Full CRUD on meaningful data:** the CRUD map in 01-data-model.md.
- **Publicly reachable hosted backend:** hosted Supabase (database, auth and Edge Functions).
- **Present or deploy:** the Dec 3 presentation, plus the web deploy URL.
- **AI use documented:** a write-up listing where Claude and Gemini were used (planning, specs, design canvas, icon, code), with links. Follow the syllabus policy.
- **Rubric:** from Learning Suite, filled in, in the repo root.
