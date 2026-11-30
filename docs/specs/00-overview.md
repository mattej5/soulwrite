# SoulWrite specs: overview

Build specs for SoulWrite v1. Product decisions are in `../SPEC.md` (confirmed 2026-11-29). The screen designs are in the Claude Design canvas "SoulWrite views": https://claude.ai/artifact/NESTsUAe7bCa29W1f2cgrS

## Files

| File | Covers |
|---|---|
| 01-data-model.md | Postgres tables, row-level security, triggers |
| 02-auth-and-access.md | Magic-link sign-in, sessions, the ai_access switch |
| 03-ai.md | Edge Functions, context assembly, prompts, output contracts, cost guard |
| 04-screens.md | Every route, its states and its per-device layout |
| 05-interactions.md | The glow, the swipe, bible animations, the iPhone sheet rules |
| 06-templates.md | The 4 writing-type templates and their interview questions |
| 07-design-tokens.md | Colors, type, spacing, motion |
| 08-delivery.md | Milestones, acceptance tests, demo script, course deliverables |
| 09-roadmap-variants-reader-social.md | After Dec 9: alternate chapters, A/B tests, reader view, images, social |

## Architecture

```
Expo Router app (iOS, iPadOS, Android, web)
  ├─ supabase-js ──> Supabase Postgres (RLS on every table)
  │                  Supabase Auth (email magic link)
  └─ fetch ───────> Supabase Edge Functions (Deno)
                       └─ Gemini API (key in function secrets only)
```

- The client reads and writes user data directly through supabase-js. RLS limits every row to its owner.
- The client never calls Gemini. Every AI call goes through an Edge Function. The function checks ai_access, assembles context and validates the model output before it returns.
- AI output never writes manuscript text. The functions write `revisions` rows with status `pending`. Only the author's approval changes `paragraphs`.

## Repo layout

```
soulwrite/
  src/app/                Expo Router routes (see 04-screens.md)
  src/components/         shared UI (Paragraph, DiffCard, BibleCard, ChatSheet, ...)
  src/lib/
    supabase.ts           client
    theme.ts              tokens from 07-design-tokens.md
    queries/              typed data access per table
    ai.ts                 Edge Function callers
  supabase/
    migrations/           SQL from 01-data-model.md
    functions/            Edge Functions from 03-ai.md
    seed/                 Blue Doublet import script (Vin's account only)
  assets/images/          icon, adaptive icon, splash, favicon
  docs/specs/             these files
```

## Terms

Use one term per concept, everywhere: in the code, the UI and the docs.

| Term | Meaning |
|---|---|
| Project | One piece of writing of one type |
| Section | A chapter, segment or part. A short post has one. |
| Paragraph | A numbered block of text in a section |
| Proposal | A pending revision the author can keep or toss |
| Keep / Toss | Approve / reject a proposal |
| Range | The ordered paragraphs a proposal replaces. It can be empty (an insert). |
| Intent | The author's goal for a change, in their words |
| Bible card | One fact, rule or angle in the story bible |
| Thread | An open-thread bible card: a setup without its payoff |

## Open source

SoulWrite will be open source. Revenue, if any, comes from hosting, in-app AI usage, and fine-tuning models for clients. Build for that from day one:

- **Self-hostable.** All config comes from env vars and Supabase secrets. No hard-coded keys, ids, emails or URLs.
- **AI provider behind an interface.** Edge Functions call `providers/<name>.ts` through one `generate(context, schema)` function. Gemini is the first provider. Self-hosters can add others or bring their own key.
- **Metering is built in.** `ai_usage` records calls and tokens per user per day. The hosted version can bill from it. Self-hosters can ignore it.
- **No personal content in the repo.** Demo manuscripts and bible cards are imported from local files with `scripts/import-manuscript.mjs`. Blue Doublet lives in Vin's private project, not here.
- **Training data needs consent.** Kept revisions (original, intent, kept text) are good fine-tuning pairs. Never use them without an explicit per-user opt-in. Export is a separate, documented feature.
- **License: undecided.** The LICENSE file is still the Expo template's MIT notice. Replace it before the repo goes public.
