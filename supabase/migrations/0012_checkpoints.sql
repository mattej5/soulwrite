-- Versioning (docs/specs/14-versioning.md): project-wide checkpoints, restore, auto checkpoints.

create table checkpoints (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects on delete cascade,
  label text not null check (char_length(label) between 1 and 120),
  kind text not null check (kind in ('manual', 'auto')),
  reason text check (reason in ('proposal', 'restore', 'day')),
  revision_id uuid references revisions on delete set null,
  snapshot jsonb not null,
  words int not null,
  created_at timestamptz not null default now()
);
create index on checkpoints (project_id, created_at desc);
alter table checkpoints enable row level security;
create policy own_checkpoints on checkpoints for all using (owns_project(project_id)) with check (owns_project(project_id));
grant select, insert, update, delete on checkpoints to authenticated;

create or replace function restoring() returns boolean language sql stable as
  $$ select coalesce(current_setting('soulwrite.restoring', true), '') <> '' $$;

-- The full state of a project: sections, paragraphs and bible cards.
create or replace function create_checkpoint(p_project uuid, p_label text, p_kind text default 'manual', p_reason text default null, p_revision uuid default null)
returns uuid language plpgsql security invoker as $$
declare
  cid uuid;
  snap jsonb;
  w int;
begin
  if not owns_project(p_project) then raise exception 'not your project'; end if;
  select jsonb_build_object(
    'sections', coalesce((select jsonb_agg(jsonb_build_object(
        'id', s.id, 'position', s.position, 'label', s.label, 'variant_group', s.variant_group,
        'variant_label', s.variant_label, 'is_default_variant', s.is_default_variant) order by s.position)
      from sections s where s.project_id = p_project), '[]'),
    'paragraphs', coalesce((select jsonb_agg(jsonb_build_object(
        'id', p.id, 'section_id', p.section_id, 'position', p.position, 'kind', p.kind, 'body', p.body, 'media', p.media)
        order by p.section_id, p.position)
      from paragraphs p join sections s on s.id = p.section_id where s.project_id = p_project), '[]'),
    'cards', coalesce((select jsonb_agg(jsonb_build_object(
        'id', c.id, 'kind', c.kind, 'subject', c.subject, 'body', c.body, 'author_owned', c.author_owned,
        'status', c.status, 'origin', c.origin, 'thread_state', c.thread_state,
        'planted_section_id', c.planted_section_id, 'paid_section_id', c.paid_section_id))
      from bible_cards c where c.project_id = p_project), '[]')
  ) into snap;
  select coalesce(sum(array_length(regexp_split_to_array(btrim(p.body), '\s+'), 1)), 0) into w
    from paragraphs p join sections s on s.id = p.section_id
    where s.project_id = p_project and p.kind = 'prose' and btrim(p.body) <> '';
  insert into checkpoints (project_id, label, kind, reason, revision_id, snapshot, words)
    values (p_project, left(p_label, 120), p_kind, p_reason, p_revision, snap, w)
    returning id into cid;
  return cid;
end $$;

-- Keep the newest 30 auto checkpoints per project. Manual ones stay until the author deletes them.
create or replace function trim_auto_checkpoints() returns trigger language plpgsql as $$
begin
  delete from checkpoints where id in (
    select id from checkpoints where project_id = new.project_id and kind = 'auto'
    order by created_at desc offset 30);
  return null;
end $$;
create trigger checkpoints_trim after insert on checkpoints
  for each row when (new.kind = 'auto') execute function trim_auto_checkpoints();

-- "Start of <day>": the first author edit of a UTC day takes a checkpoint of the state before it.
create or replace function day_checkpoint() returns trigger language plpgsql as $$
declare
  pid uuid;
begin
  if restoring() then return coalesce(new, old); end if;
  select project_id into pid from sections where id = coalesce(new.section_id, old.section_id);
  if pid is null then return coalesce(new, old); end if;  -- the section is being deleted
  if not exists (select 1 from checkpoints where project_id = pid and reason = 'day' and created_at >= date_trunc('day', now())) then
    perform create_checkpoint(pid, 'Start of ' || to_char(now(), 'Mon FMDD'), 'auto', 'day');
  end if;
  return coalesce(new, old);
end $$;
create trigger paragraphs_day_checkpoint before insert or update or delete on paragraphs
  for each row execute function day_checkpoint();

-- Restore a whole project, or one section's paragraphs. A checkpoint of the current state is taken first.
-- Plain DML, so the history triggers record every change like an author edit.
create or replace function restore_checkpoint(p_checkpoint uuid, p_section uuid default null)
returns jsonb language plpgsql security invoker as $$
declare
  c checkpoints%rowtype;
  pid uuid;
  sec jsonb;
  para_ids uuid[];
  sec_ids uuid[];
  card_ids uuid[];
  before uuid;
begin
  select * into c from checkpoints where id = p_checkpoint;
  if not found then raise exception 'checkpoint not found'; end if;
  pid := c.project_id;
  before := create_checkpoint(pid, 'Before restoring ' || c.label, 'auto', 'restore');
  perform set_config('soulwrite.restoring', '1', true);
  set constraints all deferred;

  if p_section is not null then
    select x into sec from jsonb_array_elements(c.snapshot -> 'sections') x where (x ->> 'id')::uuid = p_section;
    if sec is null then raise exception 'that section is not in this checkpoint'; end if;
    if not exists (select 1 from sections where id = p_section) then
      update sections set position = position + 1 where project_id = pid and position >= (sec ->> 'position')::int;
      insert into sections (id, project_id, position, label, variant_group, variant_label, is_default_variant)
        values (p_section, pid, (sec ->> 'position')::int, sec ->> 'label', (sec ->> 'variant_group')::uuid,
                sec ->> 'variant_label', coalesce((sec ->> 'is_default_variant')::boolean, true));
    end if;
  else
    insert into sections (id, project_id, position, label, variant_group, variant_label, is_default_variant)
      select (x ->> 'id')::uuid, pid, (x ->> 'position')::int, x ->> 'label', (x ->> 'variant_group')::uuid,
             x ->> 'variant_label', coalesce((x ->> 'is_default_variant')::boolean, true)
      from jsonb_array_elements(c.snapshot -> 'sections') x
    on conflict (id) do update set position = excluded.position, label = excluded.label, variant_group = excluded.variant_group,
      variant_label = excluded.variant_label, is_default_variant = excluded.is_default_variant;
  end if;

  insert into paragraphs (id, section_id, position, kind, body, media)
    select (x ->> 'id')::uuid, (x ->> 'section_id')::uuid, (x ->> 'position')::double precision,
           (x ->> 'kind')::paragraph_kind, x ->> 'body', nullif(x -> 'media', 'null'::jsonb)
    from jsonb_array_elements(c.snapshot -> 'paragraphs') x
    where p_section is null or (x ->> 'section_id')::uuid = p_section
  on conflict (id) do update set section_id = excluded.section_id, position = excluded.position, kind = excluded.kind,
    body = excluded.body, media = excluded.media
  where (paragraphs.section_id, paragraphs.position, paragraphs.kind, paragraphs.body, paragraphs.media)
    is distinct from (excluded.section_id, excluded.position, excluded.kind, excluded.body, excluded.media);

  select coalesce(array_agg((x ->> 'id')::uuid), '{}') into para_ids from jsonb_array_elements(c.snapshot -> 'paragraphs') x;

  if p_section is not null then
    delete from paragraphs where section_id = p_section and not (id = any(para_ids));
  else
    delete from paragraphs p using sections s where p.section_id = s.id and s.project_id = pid and not (p.id = any(para_ids));
    select coalesce(array_agg((x ->> 'id')::uuid), '{}') into sec_ids from jsonb_array_elements(c.snapshot -> 'sections') x;
    delete from sections where project_id = pid and not (id = any(sec_ids));

    select coalesce(array_agg((x ->> 'id')::uuid), '{}') into card_ids from jsonb_array_elements(c.snapshot -> 'cards') x;
    delete from bible_cards where project_id = pid and not (id = any(card_ids));
    insert into bible_cards (id, project_id, kind, subject, body, author_owned, status, origin, thread_state, planted_section_id, paid_section_id)
      select (x ->> 'id')::uuid, pid, (x ->> 'kind')::card_kind, x ->> 'subject', x ->> 'body', (x ->> 'author_owned')::boolean,
             (x ->> 'status')::card_status, (x ->> 'origin')::card_origin, (x ->> 'thread_state')::thread_state,
             (x ->> 'planted_section_id')::uuid, (x ->> 'paid_section_id')::uuid
      from jsonb_array_elements(c.snapshot -> 'cards') x
    on conflict (id) do update set kind = excluded.kind, subject = excluded.subject, body = excluded.body,
      author_owned = excluded.author_owned, status = excluded.status, thread_state = excluded.thread_state,
      planted_section_id = excluded.planted_section_id, paid_section_id = excluded.paid_section_id
    where (bible_cards.kind, bible_cards.subject, bible_cards.body, bible_cards.author_owned, bible_cards.status, bible_cards.thread_state,
           bible_cards.planted_section_id, bible_cards.paid_section_id)
      is distinct from (excluded.kind, excluded.subject, excluded.body, excluded.author_owned, excluded.status, excluded.thread_state,
           excluded.planted_section_id, excluded.paid_section_id);
  end if;

  perform set_config('soulwrite.restoring', '', true);
  return jsonb_build_object('ok', true, 'before', before);
end $$;

-- Before a proposal that replaces 5 or more paragraphs is kept, take a checkpoint. Small ones have Undo.
alter function keep_revision(uuid) rename to keep_revision_apply;
create function keep_revision(rev uuid) returns jsonb language plpgsql as $$
declare
  r revisions%rowtype;
begin
  select * into r from revisions where id = rev;
  if found and r.status = 'pending' and cardinality(r.range_ids) >= 5 then
    perform create_checkpoint(r.project_id, 'Before: ' || coalesce(nullif(btrim(r.intent), ''), 'a proposal'), 'auto', 'proposal', rev);
  end if;
  return keep_revision_apply(rev);
end $$;

grant execute on function create_checkpoint(uuid, text, text, text, uuid), restore_checkpoint(uuid, uuid), keep_revision(uuid), keep_revision_apply(uuid) to authenticated;
