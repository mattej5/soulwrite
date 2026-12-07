# SoulWrite

Co-write with AI. The author keeps intent, taste and final approval. IS 543 Project 2 (BYU, Fall 2026).

- Product spec: `docs/product-spec.md`
- Build specs: `docs/specs/` (start with `00-overview.md`)
- Writing process model: `docs/writing-process.md`
- How AI was used to build and run it: `docs/ai-use.md`

## Live app

https://soulwrite-three.vercel.app

Sign in with an email address. A magic link arrives by email, so use one you can open. Writing, editing, the bible, images and public sharing work for any account. The AI features (chat, rewrite, interview, continuity review) work only for accounts the owner has switched on, as described under "Grader access".

## Hosting

- **Supabase** (the listed host): Postgres, email sign-in, row-level security, file storage and the Edge Functions in `supabase/functions/`. Schema is in `supabase/migrations/`.
- **Vercel** serves the web app, built with `npx expo export -p web` (`vercel.json`).
- **Android APK** for a phone: `soulwrite.apk`, handed in with the project (110 MB, too large for GitHub). It is a release build signed with a debug key, so allow installs from unknown sources. Rebuild it with `npx expo prebuild --platform android`, then `cd android && ./gradlew assembleRelease` (JDK 17 and the Android SDK). EAS also works: `eas build --profile preview` (`eas.json`).

## Environment variables

Copy `.env.example` to `.env.local`. Nothing real is committed.

| Variable | Where | Value |
|---|---|---|
| `EXPO_PUBLIC_SUPABASE_URL` | app | `https://<project-ref>.supabase.co` |
| `EXPO_PUBLIC_SUPABASE_ANON_KEY` | app | the project's anon (public) key |
| `EXPO_PUBLIC_SITE_URL` | app, optional | the web app's address, so a phone can build public story links |

Edge Function secrets, set with `npx supabase secrets set NAME=value`. The AI features need a model API key, and the key lives on the Supabase project, never in the app.

- Using the hosted backend above: nothing to set. The key is already there. The account only needs the `ai_access` row below.
- Running your own Supabase project (`supabase db push`, then `supabase functions deploy` for each function): set `GEMINI_API_KEY` (a Google Gemini key) or `OPENROUTER_API_KEY` (an OpenRouter key; it wins if both are set), and `GEMINI_MODEL`. Without them the AI returns "AI is not set up on the server yet." and everything else still works.

| Secret | Value |
|---|---|
| `GEMINI_API_KEY` or `OPENROUTER_API_KEY` | `<your model key>` |
| `GEMINI_MODEL` | `<model name>` |
| `REVIEW_MODEL` | optional, `<cheaper model for continuity review>` |

## Trying the AI features

1. **Built-in AI:** sign in with the email address that was invited (see "Grader access"). Chat, rewrite, interview, continuity review and bible suggestions then work, up to 200 calls a day.
2. **No invite, or a different email:** connect your own AI instead. Open Account, then "Your own AI", copy the server URL, and add it as a custom connector in ChatGPT, Claude, Gemini or Cursor. The app asks you to approve the connection. Your AI then reads the manuscript, bible and voice rules, proposes rewrites and new text, suggests bible cards, saves ideas, adds chapters and works with images and checkpoints. Everything it writes waits as a proposal for you to keep or toss. Your AI replaces SoulWrite's own model, so the features that call that model (chat, interview, continuity review) are done by your AI, not by a button in the app. Details: `docs/specs/15-mcp.md`.

## Grader access

Without AI access, an account can write and edit but the AI is off. To give someone access before they sign in, add their email to the invite list in the Supabase SQL editor:

```sql
insert into ai_invites (email, note) values ('<grader email, lower case>', 'grader');
```

When that person signs in with the same email (magic link), AI access turns on at once. The email must be confirmed by the link, so no one else can claim the invite. To switch someone on after they have already signed in, run:

```sql
insert into ai_access (user_id, note)
  select id, 'grader' from auth.users where email = '<grader email>';
```

## Run

Use Node 20 or newer.

```bash
npm install
npm run web      # browser
npm run ios      # iOS simulator
npm run android  # Android emulator
```

Copy `.env.example` to `.env.local` and add the Supabase URL and anon key. Without them the app runs in preview mode.

## Checks

```bash
npm run typecheck
npm run lint
```
