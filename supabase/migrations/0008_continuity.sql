-- Continuity (docs/specs/13-continuity.md): embeddings of paragraphs and cards, retrieval, and review notes.
create schema if not exists extensions;
create extension if not exists vector with schema extensions;

-- openai/text-embedding-3-small through OpenRouter: 1536 dimensions.
create table embeddings (
  owner_id uuid not null default auth.uid() references auth.users on delete cascade,
  project_id uuid not null references projects on delete cascade,
  source text not null check (source in ('paragraph', 'card')),
  source_id uuid not null,
  section_id uuid references sections on delete cascade,
  body_hash text not null,
  embedding extensions.halfvec(1536) not null,
  embedded_at timestamptz not null default now(),
  primary key (source, source_id)
);
create index on embeddings using hnsw (embedding extensions.halfvec_cosine_ops);
create index on embeddings (project_id, source);
alter table embeddings enable row level security;
create policy own_embeddings on embeddings for all
  using (owns_project(project_id)) with check (owns_project(project_id));

-- Deleting a paragraph or a card deletes its embedding.
create function drop_embedding() returns trigger language plpgsql as $$
begin
  delete from embeddings where source = tg_argv[0] and source_id = old.id;
  return old;
end $$;
create trigger paragraphs_drop_embedding after delete on paragraphs
  for each row execute function drop_embedding('paragraph');
create trigger cards_drop_embedding after delete on bible_cards
  for each row execute function drop_embedding('card');

-- Nearest rows to a query vector, inside one project; RLS applies (security invoker).
create function match_passages(p_project uuid, q extensions.halfvec(1536), k int, p_source text, exclude uuid[] default '{}')
returns table (source_id uuid, section_id uuid, similarity double precision)
language sql stable set search_path = public, extensions as $$
  select e.source_id, e.section_id, 1 - (e.embedding operator(extensions.<=>) q)
    from embeddings e
   where e.project_id = p_project and e.source = p_source and not (e.source_id = any(exclude))
   order by e.embedding operator(extensions.<=>) q
   limit k
$$;

-- Embedding calls are metered by tokens only, never as calls (spec 13, decision 4).
create function ai_tokens(input_tokens bigint) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  today date := (now() at time zone 'utc')::date;
begin
  if uid is null or not exists (select 1 from ai_access where user_id = uid) then
    return false;
  end if;
  insert into ai_usage (user_id, day, calls) values (uid, today, 0) on conflict (user_id, day) do nothing;
  update ai_usage set input_tokens = input_tokens + greatest(ai_tokens.input_tokens, 0)
   where user_id = uid and day = today;
  return true;
end $$;
revoke execute on function ai_tokens(bigint) from public, anon;
grant execute on function ai_tokens(bigint) to authenticated;

-- Review this chapter: notes, dismissable per text.
create table continuity_notes (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects on delete cascade,
  section_id uuid not null references sections on delete cascade,
  kind text not null check (kind in ('fact', 'rule', 'character', 'timeline', 'knowledge')),
  note text not null check (char_length(note) between 1 and 600),
  paragraph_ids uuid[] not null default '{}',   -- the passage the note is about
  evidence uuid[] not null default '{}',        -- paragraphs or cards it conflicts with
  text_hash text not null,                      -- the reviewed chunk; a dismissal holds while it is unchanged
  dismissed boolean not null default false,
  created_at timestamptz not null default now()
);
create index on continuity_notes (section_id, dismissed);
alter table continuity_notes enable row level security;
create policy own_continuity_notes on continuity_notes for all
  using (owns_project(project_id)) with check (owns_project(project_id));
