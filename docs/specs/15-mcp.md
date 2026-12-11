# 15 MCP: bring your own AI

An outside AI (ChatGPT, Claude, Gemini, Cursor) connects to SoulWrite as the signed-in author and can do what the built-in agent does: read the manuscript, bible and voice, propose rewrites and drafts, suggest cards, save ideas and add sections. The author's own AI writes the text, so those calls cost SoulWrite nothing.

Status: built 2026-12-01.

## Decisions (2026-12-01)

1. Text from an outside AI lands as a pending proposal, like the built-in agent's. The MCP also has keep, toss and undo tools, so the author can approve from the other chat.
2. Clients register themselves (dynamic client registration). Each one still needs the author's approval on SoulWrite's consent screen before it sees anything, and the author can revoke it in Account.

## Auth

- Supabase Auth is the OAuth 2.1 authorization server. Settings (dashboard, Authentication > OAuth Server): server on, authorization path `/oauth/consent`, dynamic registration on. Site URL is `https://soulwrite-three.vercel.app`.
- The `mcp` Edge Function uses `withOAuthProtectedResource()` and `withSupabase({ auth: 'user' })` from `@supabase/server`. Every tool runs with the author's RLS-scoped client, so it sees only the author's projects.
- Consent screen: `/oauth/consent?authorization_id=…` in the app. It shows the client's name and site, what it can do, and Allow and Deny. A signed-out author signs in first; the pending consent survives the magic link.
- Account lists connected AI apps with Revoke (`auth.oauth.listGrants` and `revokeGrant`).

## Tools

Read (no AI cost):
- `list_projects`: id, title, type, word count, pending proposals.
- `get_project`: sections, the interview answers, length target, platform.
- `read_section`: paragraphs with ¶ numbers and ids. Optional `from` and `to` ¶ numbers.
- `search_text`: plain text search across a project's paragraphs, returns ¶ numbers and sections.
- `get_bible`: active cards, with locked ("your angle") cards marked, plus pending suggestions.
- `get_voice`: rules that are on, banned words, notes, and sample titles (sample bodies with `include_samples`).
- `list_proposals`: pending proposals with their range and text.
- `list_ideas` and `list_continuity_notes`.
- `word_stats(project_id, sort?, limit?, include_names?)`: word count, unique words, variety, words per sentence, and repeated words with `usual` (times as often as everyday English). `sort: 'unusual'` (default) lists the words that stand out, without the author's "not a tell" words; `'count'` lists the most used. Watch words are marked. Names hidden unless `include_names`.
- `find_word(project_id, word, keep?)`: every paragraph that uses the word. With `keep`, which paragraphs to rewrite so that many uses remain (0 removes it). The outside AI then calls `propose_rewrite` per paragraph.

Write:
- Paragraph text (in and out) carries inline Markdown, `**bold**` and `*italic*` only.
- `propose_rewrite(section_id, paragraph_ids, paragraphs[], intent, continuity_note?)`: a pending proposal over that span. The deterministic scan (em dashes, banned words) fills the bible check. The paid reviewer does not run.
- `propose_insert(section_id, after_paragraph_id | null, paragraphs[], intent)`: new paragraphs at a spot. Null means the start of the section.
- `keep_proposal`, `toss_proposal`, `undo_proposal`: the same functions the app calls.
- Images (spec 17): `list_images`, `get_image` (read), `add_image`, `update_image`, `place_image` (write).
- `set_watch_word(word, on?)`: adds a word to the author's watch list or takes it off.
- `suggest_cards(project_id, cards[])`: pending cards the author adds or dismisses in the bible.
- `add_section(project_id, label, point?)`, `mark_posted(section_id, posted)`, `add_idea(body, kind?, project_id?)`, `update_idea(idea_id, body?, kind?, project_id?, archived?)`, `create_project(type, title)`, `save_checkpoint(project_id, label)` (spec 14; restore stays in the app).

Instructions sent with the server tell the client the house rules: no em dashes, the author's banned words, locked cards are not to be contradicted, and the author decides what is kept.

## Not in the MCP

- Anything that calls SoulWrite's own model (chat, interview suggestions, Find a spot, extract the bible, continuity review). The outside AI is the model.
- Deleting projects, sections, paragraphs or images. Undo covers mistakes; deletion stays in the app.
- Voice edits and account settings.

## Data

- `revision_source` gains `mcp`, so the app can label a proposal "From your AI".
