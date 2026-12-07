# AI use

IS 543 Project 2. This follows the course's academic honesty policy.

## Building the app

- Most of the code, the build specs in `docs/specs/` and the database migrations were written with Claude Code (Anthropic) running in the desktop app, working from Vin Jones's instructions in conversation.
- Every commit Claude Code made carries a `Co-Authored-By` line naming the model: 74 name Claude Opus 5.5 and 3 name Claude Sonnet 5.5, out of 78 commits at the time of writing. `git log` shows them.
- Vin chose the product, the writing process it follows (`docs/writing-process.md`, `docs/product-spec.md`), the features, and what shipped.
- Claude Code also ran the typecheck, lint and the database migration test (`npm run test:db`) during the work.

## AI inside the app

- Chat, rewrite proposals, the story interview, continuity review and bible extraction call a language model from Supabase Edge Functions. The server takes either a Google Gemini key or an OpenRouter key (`supabase/functions/_shared/gemini.ts`), and the model name is a server setting. The continuity review uses a cheaper model chosen by `REVIEW_MODEL`. The key stays on the server.
- The AI never changes the manuscript by itself. A proposal is kept or tossed by the author, and every kept change is in history.
- AI access is limited to accounts listed in the `ai_access` table, with a daily call limit.
