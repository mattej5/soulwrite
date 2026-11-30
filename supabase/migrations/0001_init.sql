-- SoulWrite 0001: schema, row-level security, revision and bible functions.
-- Source of truth: docs/specs/01-data-model.md

-- Enums ---------------------------------------------------------------------

create type project_type as enum ('novel', 'article', 'script', 'short_post');
create type paragraph_kind as enum ('prose', 'break', 'note', 'image');
create type revision_status as enum ('pending', 'kept', 'tossed', 'undone', 'stale');
create type revision_source as enum ('chat', 'anchor', 'vague', 'interview');
create type card_kind as enum ('premise', 'character', 'canon_rule', 'style_rule', 'negative_constraint', 'world_fact', 'thread');
create type card_status as enum ('active', 'pending', 'dismissed', 'archived');
create type card_origin as enum ('author', 'interview', 'auto_from_prose', 'chat_suggestion');
create type thread_state as enum ('open', 'paid_off');

-- Tables --------------------------------------------------------------------

create table projects (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users on delete cascade,
  type project_type not null,
  title text not null check (char_length(title) between 1 and 200),
  canon_fidelity text check (canon_fidelity in ('strict', 'canon_with_changes', 'loose', 'original')),
  length_target int check (length_target > 0),
  length_unit text check (length_unit in ('words', 'characters')),
  interview jsonb not null default '{"step":0,"skipped":false}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on projects (owner_id, updated_at desc);

create table sections (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects on delete cascade,
  position int not null,
  label text not null check (char_length(label) between 1 and 200),
  -- Variants (spec 09): sections sharing a variant_group are alternatives for one slot.
  variant_group uuid,
  variant_label text,
  is_default_variant boolean not null default true,
  unique (project_id, position) deferrable initially deferred
);
create index on sections (project_id, variant_group);

create table paragraphs (
  id uuid primary key default gen_random_uuid(),
  section_id uuid not null references sections on delete cascade,
  position double precision not null,
  kind paragraph_kind not null default 'prose',
  body text not null default '',
  -- Image paragraphs (spec 09): {path, alt, caption?, width, height}; alt text is required.
  media jsonb,
  check ((kind = 'image') = (media is not null)),
  check (kind <> 'image' or (media ? 'path' and coalesce(media ->> 'alt', '') <> '')),
  version int not null default 1,
  updated_at timestamptz not null default now()
);
create index on paragraphs (section_id, position);

create table paragraph_history (
  id bigint generated always as identity primary key,
  paragraph_id uuid not null,
  section_id uuid not null references sections on delete cascade,
  body_before text,
  body_after text,
  position double precision,
  revision_id uuid,
  changed_at timestamptz not null default now()
);
create index on paragraph_history (section_id, changed_at desc);

create table revisions (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects on delete cascade,
  section_id uuid not null references sections on delete cascade,
  source revision_source not null,
  intent text,
  range_ids uuid[] not null default '{}',
  insert_after uuid,
  base_versions jsonb not null default '{}',
  original jsonb not null default '[]',
  proposed jsonb not null check (jsonb_typeof(proposed) = 'array'),
  result_ids uuid[] not null default '{}',
  continuity_note text,
  bible_check jsonb,
  status revision_status not null default 'pending',
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create index on revisions (project_id, status);

create table bible_cards (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects on delete cascade,
  kind card_kind not null,
  subject text,
  body text not null check (char_length(body) between 1 and 4000),
  author_owned boolean not null default false,
  status card_status not null default 'active',
  origin card_origin not null,
  source_paragraph_id uuid,
  source_revision_id uuid references revisions on delete set null,
  thread_state thread_state check ((kind = 'thread') = (thread_state is not null)),
  planted_section_id uuid references sections on delete set null,
  paid_section_id uuid references sections on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on bible_cards (project_id, kind, status);

create table bible_history (
  id bigint generated always as identity primary key,
  card_id uuid not null,
  project_id uuid not null references projects on delete cascade,
  action text not null check (action in ('create', 'update', 'delete', 'restore', 'approve', 'dismiss')),
  before jsonb,
  after jsonb,
  origin card_origin not null,
  revision_id uuid,
  changed_at timestamptz not null default now()
);
create index on bible_history (project_id, changed_at desc);
create index on bible_history (revision_id);

create table chat_messages (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  body text not null,
  meta jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index on chat_messages (project_id, created_at);

create table voice_profiles (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users on delete cascade,
  project_id uuid references projects on delete cascade,
  name text not null,
  rules jsonb not null default '[]',
  banned_words text[] not null default '{}',
  notes text,
  unique nulls not distinct (owner_id, project_id)
);

create table voice_samples (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references voice_profiles on delete cascade,
  title text not null,
  body text not null check (char_length(body) <= 20000)
);

create table ai_access (
  user_id uuid primary key references auth.users on delete cascade,
  daily_call_limit int not null default 200,
  note text
);

create table ai_usage (
  user_id uuid not null references auth.users on delete cascade,
  day date not null,
  calls int not null default 0,
  input_tokens bigint not null default 0,
  output_tokens bigint not null default 0,
  primary key (user_id, day)
);

-- Row-level security --------------------------------------------------------

create function owns_project(p uuid) returns boolean
  language sql stable security definer set search_path = public as
  $$ select exists (select 1 from projects where id = p and owner_id = auth.uid()) $$;

create function owns_section(s uuid) returns boolean
  language sql stable security definer set search_path = public as
  $$ select exists (select 1 from sections x join projects p on p.id = x.project_id
                    where x.id = s and p.owner_id = auth.uid()) $$;

alter table projects enable row level security;
create policy own_projects on projects for all
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

alter table sections enable row level security;
create policy own_sections on sections for all
  using (owns_project(project_id)) with check (owns_project(project_id));

alter table paragraphs enable row level security;
create policy own_paragraphs on paragraphs for all
  using (owns_section(section_id)) with check (owns_section(section_id));

alter table paragraph_history enable row level security;
create policy own_paragraph_history on paragraph_history for select
  using (owns_section(section_id));
create policy write_paragraph_history on paragraph_history for insert
  with check (owns_section(section_id));

alter table revisions enable row level security;
create policy own_revisions on revisions for all
  using (owns_project(project_id)) with check (owns_project(project_id));

alter table bible_cards enable row level security;
create policy own_cards on bible_cards for all
  using (owns_project(project_id)) with check (owns_project(project_id));

alter table bible_history enable row level security;
create policy own_bible_history on bible_history for select
  using (owns_project(project_id));
create policy write_bible_history on bible_history for insert
  with check (owns_project(project_id));

alter table chat_messages enable row level security;
create policy own_chat on chat_messages for all
  using (owns_project(project_id)) with check (owns_project(project_id));

alter table voice_profiles enable row level security;
create policy own_profiles on voice_profiles for all
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

alter table voice_samples enable row level security;
create policy own_samples on voice_samples for all
  using (exists (select 1 from voice_profiles v where v.id = profile_id and v.owner_id = auth.uid()))
  with check (exists (select 1 from voice_profiles v where v.id = profile_id and v.owner_id = auth.uid()));

alter table ai_access enable row level security;
create policy read_own_access on ai_access for select using (user_id = auth.uid());

alter table ai_usage enable row level security;
create policy read_own_usage on ai_usage for select using (user_id = auth.uid());

-- Triggers ------------------------------------------------------------------

create function touch_updated_at() returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger projects_touch before update on projects for each row execute function touch_updated_at();
create trigger cards_touch before update on bible_cards for each row execute function touch_updated_at();

-- Functions set soulwrite.revision for their own writes, so author-edit triggers stay out of the way.
create function in_revision() returns boolean language sql stable as
  $$ select coalesce(current_setting('soulwrite.revision', true), '') <> '' $$;

create function paragraph_author_change() returns trigger language plpgsql as $$
declare
  pid uuid := coalesce(new.id, old.id);
begin
  if in_revision() then
    return coalesce(new, old);
  end if;

  if tg_op = 'UPDATE' then
    if new.body is distinct from old.body then
      new.version := old.version + 1;
      new.updated_at := now();
      insert into paragraph_history (paragraph_id, section_id, body_before, body_after, position)
        values (old.id, old.section_id, old.body, new.body, new.position);
    else
      return new;
    end if;
  elsif tg_op = 'DELETE' then
    insert into paragraph_history (paragraph_id, section_id, body_before, body_after, position)
      values (old.id, old.section_id, old.body, null, old.position);
  end if;

  update revisions set status = 'stale'
    where status = 'pending' and pid = any(range_ids);

  return coalesce(new, old);
end $$;

create trigger paragraphs_author_update before update on paragraphs
  for each row execute function paragraph_author_change();
create trigger paragraphs_author_delete after delete on paragraphs
  for each row execute function paragraph_author_change();

create function bible_card_history() returns trigger language plpgsql as $$
declare
  act text := coalesce(nullif(current_setting('soulwrite.card_action', true), ''),
                       case tg_op when 'INSERT' then 'create' when 'UPDATE' then 'update' else 'delete' end);
  rev uuid := nullif(current_setting('soulwrite.revision', true), '')::uuid;
begin
  if tg_op = 'UPDATE' and act = 'update' then
    if new.status = 'active' and old.status = 'pending' then act := 'approve';
    elsif new.status = 'dismissed' and old.status <> 'dismissed' then act := 'dismiss';
    end if;
  end if;

  insert into bible_history (card_id, project_id, action, before, after, origin, revision_id)
  values (
    coalesce(new.id, old.id),
    coalesce(new.project_id, old.project_id),
    act,
    case when tg_op = 'INSERT' then null else to_jsonb(old) end,
    case when tg_op = 'DELETE' then null else to_jsonb(new) end,
    coalesce(new.origin, old.origin),
    coalesce(rev, new.source_revision_id, old.source_revision_id)
  );
  return coalesce(new, old);
end $$;

create trigger bible_cards_history after insert or update or delete on bible_cards
  for each row execute function bible_card_history();

-- Positions -----------------------------------------------------------------

create function renumber_section(s uuid) returns void language plpgsql as $$
declare
  prev text := coalesce(current_setting('soulwrite.revision', true), '');
begin
  -- Position-only updates: the author trigger ignores them because body is unchanged.
  update paragraphs p set position = r.n * 1024
    from (select id, row_number() over (order by position) as n from paragraphs where section_id = s) r
    where p.id = r.id;
  perform set_config('soulwrite.revision', prev, true);
end $$;

-- Returns n evenly spaced positions strictly between lo and hi (either may be null).
create function slot_positions(lo double precision, hi double precision, n int)
  returns double precision[] language plpgsql immutable as $$
declare
  a double precision := lo;
  b double precision := hi;
  step double precision;
begin
  if a is null and b is null then a := 0; b := (n + 1) * 1024;
  elsif a is null then a := b - (n + 1) * 1024;
  elsif b is null then b := a + (n + 1) * 1024;
  end if;
  step := (b - a) / (n + 1);
  return array(select a + step * i from generate_series(1, n) i);
end $$;

-- Revisions -----------------------------------------------------------------

create function keep_revision(rev uuid) returns jsonb language plpgsql as $$
declare
  r revisions%rowtype;
  lo double precision;
  hi double precision;
  first_pos double precision;
  last_pos double precision;
  n int;
  slots double precision[];
  new_ids uuid[] := '{}';
  pid uuid;
  i int;
  attempt int;
begin
  select * into r from revisions where id = rev for update;
  if not found then raise exception 'revision not found'; end if;
  if r.status <> 'pending' then return jsonb_build_object('ok', false, 'reason', r.status); end if;

  -- Stale check: every range paragraph must still exist at the version the proposal saw.
  if exists (
    select 1 from unnest(r.range_ids) as x(id)
    left join paragraphs p on p.id = x.id
    where p.id is null or p.version <> coalesce((r.base_versions ->> x.id::text)::int, -1)
  ) then
    update revisions set status = 'stale' where id = rev;
    return jsonb_build_object('ok', false, 'reason', 'stale');
  end if;

  if exists (select 1 from paragraphs where id = any(r.range_ids) and kind = 'image') then
    return jsonb_build_object('ok', false, 'reason', 'image_in_range');
  end if;

  n := jsonb_array_length(r.proposed);

  for attempt in 1..2 loop
    lo := null; hi := null;
    if cardinality(r.range_ids) > 0 then
      select min(position), max(position) into first_pos, last_pos from paragraphs where id = any(r.range_ids);
      select max(position) into lo from paragraphs where section_id = r.section_id and position < first_pos;
      select min(position) into hi from paragraphs where section_id = r.section_id and position > last_pos;
    elsif r.insert_after is not null then
      select position into lo from paragraphs where id = r.insert_after;
      if lo is null then
        update revisions set status = 'stale' where id = rev;
        return jsonb_build_object('ok', false, 'reason', 'stale');
      end if;
      select min(position) into hi from paragraphs where section_id = r.section_id and position > lo;
    else
      select min(position) into hi from paragraphs where section_id = r.section_id;
    end if;

    exit when n = 0 or lo is null or hi is null or (hi - lo) / (n + 1) >= 1e-6;
    perform renumber_section(r.section_id);
  end loop;

  perform set_config('soulwrite.revision', rev::text, true);

  insert into paragraph_history (paragraph_id, section_id, body_before, body_after, position, revision_id)
    select id, section_id, body, null, position, rev from paragraphs where id = any(r.range_ids);
  delete from paragraphs where id = any(r.range_ids);

  if n > 0 then
    slots := slot_positions(lo, hi, n);
    for i in 1..n loop
      insert into paragraphs (section_id, position, body)
        values (r.section_id, slots[i], r.proposed -> (i - 1) ->> 'body')
        returning id into pid;
      new_ids := new_ids || pid;
      insert into paragraph_history (paragraph_id, section_id, body_before, body_after, position, revision_id)
        values (pid, r.section_id, null, r.proposed -> (i - 1) ->> 'body', slots[i], rev);
    end loop;
  end if;

  update revisions set status = 'kept', decided_at = now(), result_ids = new_ids where id = rev;
  perform set_config('soulwrite.revision', '', true);
  return jsonb_build_object('ok', true, 'new_ids', to_jsonb(new_ids));
end $$;

create function toss_revision(rev uuid) returns jsonb language plpgsql as $$
begin
  update revisions set status = 'tossed', decided_at = now() where id = rev and status = 'pending';
  return jsonb_build_object('ok', found);
end $$;

create function undo_revision(rev uuid) returns jsonb language plpgsql as $$
declare
  r revisions%rowtype;
  lo double precision;
  hi double precision;
  n int;
  slots double precision[];
  h record;
  i int;
  orig jsonb;
begin
  select * into r from revisions where id = rev for update;
  if not found then raise exception 'revision not found'; end if;

  if r.status = 'tossed' then
    update revisions set status = 'pending', decided_at = null where id = rev;
    return jsonb_build_object('ok', true, 'reopened', true);
  end if;
  if r.status <> 'kept' then return jsonb_build_object('ok', false, 'reason', r.status); end if;

  -- Refuse if the author changed any kept paragraph afterwards.
  if exists (
    select 1 from unnest(r.result_ids) as x(id)
    left join paragraphs p on p.id = x.id
    where p.id is null or p.version <> 1
  ) then
    return jsonb_build_object('ok', false, 'reason', 'changed_after_keep');
  end if;

  perform set_config('soulwrite.revision', rev::text, true);

  if cardinality(r.result_ids) > 0 then
    select max(position) into lo from paragraphs
      where section_id = r.section_id
        and position < (select min(position) from paragraphs where id = any(r.result_ids));
    select min(position) into hi from paragraphs
      where section_id = r.section_id
        and position > (select max(position) from paragraphs where id = any(r.result_ids));
  elsif r.insert_after is not null then
    select position into lo from paragraphs where id = r.insert_after;
    select min(position) into hi from paragraphs where section_id = r.section_id and position > lo;
  else
    -- Pure delete with no anchor: put the original back at the section start.
    select min(position) into hi from paragraphs where section_id = r.section_id;
  end if;

  insert into paragraph_history (paragraph_id, section_id, body_before, body_after, position, revision_id)
    select id, section_id, body, null, position, rev from paragraphs where id = any(r.result_ids);
  delete from paragraphs where id = any(r.result_ids);

  n := jsonb_array_length(r.original);
  if n > 0 then
    slots := slot_positions(lo, hi, n);
    for i in 1..n loop
      orig := r.original -> (i - 1);
      insert into paragraphs (id, section_id, position, body, version)
        values ((orig ->> 'id')::uuid, r.section_id, slots[i], orig ->> 'body',
                coalesce((r.base_versions ->> (orig ->> 'id'))::int, 1) + 1);
      insert into paragraph_history (paragraph_id, section_id, body_before, body_after, position, revision_id)
        values ((orig ->> 'id')::uuid, r.section_id, null, orig ->> 'body', slots[i], rev);
    end loop;
  end if;

  -- Roll back bible changes this revision made, newest first.
  perform set_config('soulwrite.card_action', 'restore', true);
  for h in select * from bible_history where revision_id = rev and action <> 'restore' order by id desc loop
    if h.before is null then
      delete from bible_cards where id = h.card_id;
    else
      delete from bible_cards where id = h.card_id;
      insert into bible_cards select * from jsonb_populate_record(null::bible_cards, h.before);
    end if;
  end loop;
  perform set_config('soulwrite.card_action', '', true);

  update revisions set status = 'undone', decided_at = now() where id = rev;
  perform set_config('soulwrite.revision', '', true);
  return jsonb_build_object('ok', true);
end $$;

-- Bible ---------------------------------------------------------------------

create function restore_card(history_id bigint) returns jsonb language plpgsql as $$
declare
  h bible_history%rowtype;
begin
  select * into h from bible_history where id = history_id;
  if not found then raise exception 'history row not found'; end if;

  perform set_config('soulwrite.card_action', 'restore', true);
  delete from bible_cards where id = h.card_id;
  if h.before is not null then
    insert into bible_cards select * from jsonb_populate_record(null::bible_cards, h.before);
  end if;
  perform set_config('soulwrite.card_action', '', true);
  return jsonb_build_object('ok', true);
end $$;

-- First sign-in -------------------------------------------------------------

create function ensure_user_setup() returns void language plpgsql as $$
begin
  insert into voice_profiles (owner_id, project_id, name, rules, banned_words)
  values (
    auth.uid(), null, 'Default',
    '[{"text":"No em dashes","on":true},
      {"text":"Emotion through action, not labels","on":true},
      {"text":"No tidy closing lines","on":true}]',
    array['delve','leverage','unlock','dive into','game-changer','revolutionize','load-bearing',
          'quietly','latent','genuine','genuinely','meaningfully','subtle','deceptively',
          'non-trivial','surprisingly','underrated']
  )
  on conflict (owner_id, project_id) do nothing;
end $$;
