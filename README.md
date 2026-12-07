# SoulWrite

Co-write with AI. The author keeps intent, taste and final approval. IS 543 Project 2 (BYU, Fall 2026).

- Product spec: `docs/product-spec.md`
- Build specs: `docs/specs/` (start with `00-overview.md`)
- Writing process model: `docs/writing-process.md`
- How AI was used to build and run it: `docs/ai-use.md`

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
