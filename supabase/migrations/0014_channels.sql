-- Channels (docs/specs/16-channels.md): a short_post project holds many posts, one per section.
alter table sections add column point text check (char_length(point) <= 1000);
alter table sections add column posted_at timestamptz;
alter table sections add column hook_id uuid references paragraphs on delete set null;

-- The hook moves from the project to its post.
update sections s set hook_id = (p.interview ->> 'hook_id')::uuid
  from projects p
  where p.id = s.project_id and p.type = 'short_post' and p.interview ? 'hook_id'
    and exists (select 1 from paragraphs x where x.id = (p.interview ->> 'hook_id')::uuid and x.section_id = s.id);

-- Checkpoints (spec 14) carry the new fields.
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
        'variant_label', s.variant_label, 'is_default_variant', s.is_default_variant,
        'point', s.point, 'posted_at', s.posted_at, 'hook_id', s.hook_id) order by s.position)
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


-- Restore brings back each post's point, posted date and hook.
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
      insert into sections (id, project_id, position, label, variant_group, variant_label, is_default_variant, point, posted_at)
        values (p_section, pid, (sec ->> 'position')::int, sec ->> 'label', (sec ->> 'variant_group')::uuid,
                sec ->> 'variant_label', coalesce((sec ->> 'is_default_variant')::boolean, true), sec ->> 'point', (sec ->> 'posted_at')::timestamptz);
    end if;
  else
    insert into sections (id, project_id, position, label, variant_group, variant_label, is_default_variant, point, posted_at)
      select (x ->> 'id')::uuid, pid, (x ->> 'position')::int, x ->> 'label', (x ->> 'variant_group')::uuid,
             x ->> 'variant_label', coalesce((x ->> 'is_default_variant')::boolean, true), x ->> 'point', (x ->> 'posted_at')::timestamptz
      from jsonb_array_elements(c.snapshot -> 'sections') x
    on conflict (id) do update set position = excluded.position, label = excluded.label, variant_group = excluded.variant_group,
      variant_label = excluded.variant_label, is_default_variant = excluded.is_default_variant, point = excluded.point, posted_at = excluded.posted_at;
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

  -- Each post's hook, now that its paragraphs are back.
  update sections s set hook_id = (x ->> 'hook_id')::uuid
    from jsonb_array_elements(c.snapshot -> 'sections') x
    where s.id = (x ->> 'id')::uuid and (p_section is null or s.id = p_section)
      and ((x ->> 'hook_id') is null or exists (select 1 from paragraphs where id = (x ->> 'hook_id')::uuid));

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
