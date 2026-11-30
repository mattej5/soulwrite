# SoulWrite: spec v1 (for confirmation)

IS 543 Project 2, Option 2 (custom full-stack app). Vin Jones. Written 2026-11-29 from the grilling session. Presentations Dec 3, due Dec 9.

## What it is

A writing app where the author and the AI work out the piece together in conversation. The AI is the ghostwriter. The author keeps intent, taste and final approval. Text changes only when the author approves it. The goal is writing that doesn't sound like generic AI, done by changing the harness, not the model.

Built to get honest reactions from people, not as a startup.

## Course requirements

- Any mobile language is allowed (instructor confirmed non-SwiftUI).
- Full CRUD on meaningful data through a publicly reachable hosted backend. Supabase is a listed host.
- Present the app or give a deploy URL.
- Document AI use (IS 543 syllabus).
- **Open:** confirm with the instructor that the Project 2 app can switch from the AR adventure (HW 8 and 9) to SoulWrite.

## Stack

- Expo Router (TypeScript). One codebase for iPhone, iPad, Android and the web.
- Supabase: Postgres, Auth (email magic link), row-level security, Edge Functions.
- Gemini API, called only from an Edge Function using Vin's key. The key never reaches the client.

## Writing types (all in v1)

One data model with 4 type templates. A template sets the section labels, the interview questions, which bible card kinds exist, and an optional length target.

| Template | Sections | Notes |
|---|---|---|
| Novel / Fan fiction | Chapters | Canon fidelity question. Open threads on. |
| Article | Sections | |
| Script | Segments | |
| Short post | One section | Length target (for example X). Leans on the voice profile. |

## Data (the CRUD)

- **Project:** type, title, voice override.
- **Section:** order, label.
- **Paragraph:** order, text, version.
- **Bible card:** kind (character, canon rule, style rule, negative constraint, world fact, open thread), author-owned flag.
- **Bible history:** every card change, so any change can be reverted.
- **Revision:** anchor range, intent, proposed text, status (pending, approved, rejected), the pre-revision text.
- **Chat message:** per project.
- **Voice profile:** per user (samples, rules, vetoes). A project can override it.
- **ai_access:** user ids allowed to call the AI. Vin only at first. Adding a person is one row in the Supabase dashboard.

## Core loop

1. **Start a story.** The AI offers a short discovery interview (about 5 questions: premise, canon fidelity, character angles, the feel). The answers become bible cards to approve. The author can skip it and just talk.
2. **Talk it out.** Chat is always available. Discussion stays in chat. Any prose the AI writes lands in the manuscript as a proposal.
3. **Proposals.** Each proposal shows as a diff against the current text. Approve or reject with one tap or a swipe (right to keep, left to toss). Every approved change keeps the earlier text.
4. **Anchored revision.** Tap paragraphs, give the intent by text or voice, get a proposal. A revision replaces a range of paragraphs with any number of new ones, so inserts work too.
5. **Vague feedback.** For "not digging the middle part," the agent picks the range. The paragraphs it picked glow, with one line on why. The author taps paragraphs to add or remove them, then confirms. Nothing is drafted before the author confirms.
6. **The bible stays current.**
   - Facts from approved prose apply on their own, with an animated card and an undo toast.
   - Changes the AI infers from chat, and anything that contradicts an existing card, need approval.
   - Author-owned fields (character angles, canon rules, voice rules) can't be changed by the AI. It can only suggest changes to them.
7. **Open threads (long form).** The AI tracks setups that haven't paid off yet and lists them in the bible drawer.

## Process model

The full 12-stage process lives in `research/writing-app/writing-process.md`. v1 builds stages 1 to 3 (as conversation), 5 and 7. It also covers a minimal 2 (voice profile) and part of 9 (canon checks against the bible). Rules carried over:

- The model drafting the text never critiques its own draft. Critique is roadmap.
- Approval is the only way text changes.
- The bible updates on approval.
- Intent is asked for when it's missing.

## Layout

- **iPad and web:** chat and manuscript side by side, with the bible in a drawer.
- **iPhone:** the manuscript, with chat as a pull-up sheet. The UI brings up whatever the action needs. Tapping a paragraph opens the intent input. A new proposal collapses the sheet and scrolls to the diff. Glowing paragraphs stay visible while you talk.
- **Visual direction:** a quiet writing tool. Paper tones, a serif manuscript, little chrome. Motion is saved for three moments: the glow, the swipe and the bible card animation.

## Signature moves

1. Vague feedback lights up the text.
2. Swipe to approve, with the rewrite morphing in place.
3. Bible cards update where you can see it.
4. Open threads (long form).

Roadmap: "Why this line?" provenance.

## Milestones

**Dec 3 (demo):**
- Sign-in.
- Projects with the 4 templates.
- Chat with the optional interview.
- Proposals with approve and reject.
- The vague-range glow and the swipe.
- Bible cards that update on approval.
- Blue Doublet pre-loaded on Vin's account.

If time runs short, cut other items first. The glow and the swipe are the last to go.

**Dec 9 (turn-in):**
- Open threads.
- Voice profile overrides.
- The ai_access switch.
- Phone panel polish.
- Deployed web URL.
- AI-use documentation.
- Rubric.

## Out of scope for v1

MCP server, home-screen widget, idea journal, critique mode with a second model, fine-tuning, social stats, scheduling and publishing, payments, and users bringing their own API key. Variants (alternate chapters), A/B tests, the reader view, images and social responses are on the roadmap in `docs/specs/09-roadmap-variants-reader-social.md`. v1 ships only their schema hooks.

## Demo content

Blue Doublet (Vin's co-written fan fiction) is pre-loaded on Vin's account only. Vin demos from his own account.

## Name

SoulWrite (working name). No exact match was found. SoloWrite and SoulScript exist with similar names.
