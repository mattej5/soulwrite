-- Ideas (docs/specs/11-ideas.md): the author's unplaced ideas, reusable across places.
create table ideas (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users on delete cascade,
  project_id uuid references projects on delete set null,
  body text not null check (char_length(body) between 1 and 4000),
  kind text check (kind in ('line', 'scene', 'twist', 'image')),
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on ideas (owner_id, archived, created_at desc);
alter table ideas enable row level security;
create policy own_ideas on ideas for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create trigger ideas_touch before update on ideas for each row execute function touch_updated_at();

create table idea_uses (
  idea_id uuid not null references ideas on delete cascade,
  revision_id uuid not null references revisions on delete cascade,
  created_at timestamptz not null default now(),
  primary key (idea_id, revision_id)
);
alter table idea_uses enable row level security;
create policy own_idea_uses on idea_uses for all
  using (exists (select 1 from ideas i where i.id = idea_id and i.owner_id = auth.uid()))
  with check (exists (select 1 from ideas i where i.id = idea_id and i.owner_id = auth.uid()));

alter table revisions add column idea_id uuid references ideas on delete set null;

-- A kept revision that placed an idea records the use; undo removes it. keep/undo stay unchanged.
create function revision_idea_use() returns trigger language plpgsql as $$
begin
  if new.idea_id is null then return new; end if;
  if new.status = 'kept' and old.status is distinct from 'kept' then
    insert into idea_uses (idea_id, revision_id) values (new.idea_id, new.id) on conflict do nothing;
  elsif old.status = 'kept' and new.status is distinct from 'kept' then
    delete from idea_uses where revision_id = new.id;
  end if;
  return new;
end $$;
create trigger revisions_idea_use after update of status on revisions
  for each row execute function revision_idea_use();

-- Short summaries for Find a spot, regenerated when the section changes.
alter table sections add column summary text, add column summary_at timestamptz;
