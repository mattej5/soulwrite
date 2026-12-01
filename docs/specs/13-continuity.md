# 13 Continuity: story memory and a cheap reviewer

The bible and the manuscript window are not enough: a model that sees the last 20 paragraphs and a list of cards still breaks rules, drifts a character, or contradicts a fact set 300 paragraphs back. This spec gives the project a memory (embeddings of every paragraph and card) and a cheap reviewer that reads what that memory retrieves and reports contradictions as notes.

Status: spec only, questions answered 2026-12-01.

## What embeddings do and don't do

Embeddings cannot spot a contradiction. They find the passages that matter: the paragraphs and cards closest in meaning to the text under review. A reviewer model then compares the text with what was retrieved. Retrieval is the cheap part; the reviewer is one small model call.

## Data

```sql
create extension if not exists vector;

create table embeddings (
  owner_id uuid not null default auth.uid() references auth.users on delete cascade,
  project_id uuid not null references projects on delete cascade,
  source text not null check (source in ('paragraph', 'card')),
  source_id uuid not null,               -- paragraphs.id or bible_cards.id
  section_id uuid references sections on delete cascade,  -- null for cards
  body_hash text not null,               -- the text embedded, so stale rows are found cheaply
  embedding halfvec(768) not null,       -- dimension follows the chosen model (decision 1)
  embedded_at timestamptz not null default now(),
  primary key (source, source_id)
);
create index on embeddings using hnsw (embedding halfvec_cosine_ops);
create index on embeddings (project_id);
-- RLS: owner only, like every other table.
```

- One row per prose paragraph and per active bible card. Breaks, notes and images are not embedded.
- A row is stale when `body_hash` no longer matches the text. Deleted paragraphs and cards delete their row (cascade by trigger).
- `match_passages(project, query_embedding, k, exclude_ids)` (SQL function, security invoker) returns the k nearest rows with their ¶ number and section.

## Indexing

- **Lazy refresh.** An edit only makes a row stale (its `body_hash` no longer matches). Nothing is embedded per edit.
- `embed-index` (Edge Function) embeds every stale or missing row in a project, in one batch. It runs:
  - right before anything reads embeddings (a review, a proposal's reviewer, chat retrieval), for that project's stale rows,
  - in an idle background batch (the client calls it after a few minutes without edits),
  - once for a whole project the first time continuity is used (Blue Doublet: about 960 paragraphs, a few cents at current embedding prices),
  - on demand from the review screen.
- Later, if client-triggered indexing misses edits, move to Supabase's documented automatic-embeddings pattern (triggers, a queue and a cron job).

## The reviewer

Input: the text under review (a proposal, or a chunk of a chapter) and its ¶ range.

1. Embed the text.
2. Retrieve the 12 nearest paragraphs from anywhere in the project except the text itself and its immediate window, plus the 6 nearest cards.
3. One call to a cheap model with: the text, the retrieved passages with ¶ numbers and section labels, the LOCKED cards, and the canon rules.
4. It returns notes, each `{kind, note, evidence: [paragraph or card ids]}`, where kind is one of: fact, rule, character, timeline, knowledge (a character knowing what they could not).

Rules for notes (spec 10 applies):
- A note names both sides: "¶612 says the bridge was burned; this has Link crossing it."
- A character note is phrased as a question, because a change in behavior may be the point: "Zelda apologizes here; in ¶40 and ¶233 she never does. Intended?"
- No scores, no counts in headings, no "great consistency".
- Empty is a valid answer and the common one.

## Where it runs

1. **On every proposal:** the reviewer becomes the bible check. Its notes join the deterministic em dash and banned-word scan in the bible check chip. (It replaces today's bible check, which is a second call to the main model.)
2. **Review this chapter:** a button in the section menu. The chapter is split into chunks of about 10 paragraphs, each reviewed as above. Notes appear in a Continuity list (in the bible panel, as a tab) with ¶ links that scroll to the passage; each note can be dismissed. Dismissed notes stay dismissed for that text (keyed by body_hash).
3. **Chat context (what the agent reads):** the fixed "last 20 paragraphs" window goes away.
   - **Paragraphs selected:** the selection is the view, as today.
   - **Nothing selected:** retrieval picks the passages nearest the message from anywhere in the project (about 12, plus their immediate neighbours for flow), and the reply names the ¶ it read ("From ¶2 to ¶5 and ¶233…").
   - **Retrieval is weak or the message is ambiguous** (nothing scores above a similarity floor, or the message points at a place without naming it): the agent asks which paragraphs to include, in one question, and the author can answer by selecting them.
   - Drafting into a spot still reads the paragraphs around that spot, so prose flows.

## Costs

- Embedding: changed paragraphs only, batched lazily; five quick edits to one paragraph cost one embedding at most. About 100 tokens per paragraph.
- Reviewer: one cheap call per proposal (replacing today's bible check call), and one per 10 paragraphs for a chapter review.
- The daily AI limit counts reviewer calls; embedding calls are metered by tokens only.

## Decisions (2026-12-01)

1. Embeddings through OpenRouter's `/embeddings` endpoint, with the key already set, so every AI cost is on one bill and in `ai_usage`. Model and dimension chosen at build from its embeddings model list; the `halfvec` size follows the model.
   - Set aside: Supabase's built-in `gte-small` (no per-token fee, but billed as Edge Function compute with no published per-embedding cost, a smaller model, and a second place AI cost lives).
   - Set aside for now: on-device embeddings (React Native ExecuTorch runs small models in milliseconds on recent phones). Every client and the server would have to run the identical model, the web needs a different runtime, and the saving is cents a day. Worth revisiting as an offline or privacy feature, with the index on the device.
2. The cheap reviewer replaces today's bible-check call to the main model.
3. Retrieval feeds chat, replacing the 20-paragraph window: selection when there is one, retrieval when there isn't, and a question to the author when retrieval is weak.
4. Embedding calls count toward tokens only, not the daily call limit; reviewer calls count as calls.
5. Reviewer model: test two or three small models against a contradiction planted in a copy of a Blue Doublet chapter; keep the cheapest that catches it without false alarms. The test copy is deleted after.
