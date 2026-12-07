-- Public reading (docs/specs/18-public-reading.md): a novel can have a public link. Readers need no account.
-- They react with emoji and leave comments on single paragraphs. Chapters marked ready are what readers see.

alter table sections add column ready_at timestamptz;

alter table projects add column is_public boolean not null default false;
alter table projects add column public_slug text not null default substr(replace(gen_random_uuid()::text, '-', ''), 1, 16);
create unique index projects_public_slug on projects (public_slug);

create table paragraph_reactions (
  paragraph_id uuid not null references paragraphs on delete cascade,
  reader_key text not null check (char_length(reader_key) between 16 and 64),
  emoji text not null check (emoji in ('heart', 'laugh', 'wow', 'sad', 'fire', 'clap')),
  created_at timestamptz not null default now(),
  primary key (paragraph_id, reader_key, emoji)
);
create index on paragraph_reactions (reader_key, created_at);

create table paragraph_comments (
  id uuid primary key default gen_random_uuid(),
  paragraph_id uuid not null references paragraphs on delete cascade,
  project_id uuid not null references projects on delete cascade,
  reader_key text not null check (char_length(reader_key) between 16 and 64),
  reader_name text not null check (char_length(reader_name) between 1 and 40),
  body text not null check (char_length(btrim(body)) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index on paragraph_comments (paragraph_id, created_at);
create index on paragraph_comments (project_id, created_at desc);
create index on paragraph_comments (reader_key, created_at);

-- Readers never touch these tables. They go through the functions below. The author reads and deletes.
alter table paragraph_reactions enable row level security;
alter table paragraph_comments enable row level security;
create policy author_reads_reactions on paragraph_reactions for select
  using (exists (select 1 from paragraphs p where p.id = paragraph_id and owns_section(p.section_id)));
create policy author_reads_comments on paragraph_comments for select using (owns_project(project_id));
create policy author_deletes_comments on paragraph_comments for delete using (owns_project(project_id));
grant select on paragraph_reactions to authenticated;
grant select, delete on paragraph_comments to authenticated;

-- A chapter is readable when its project is public, the chapter is ready, and it is the default variant.
create function public_chapter_ok(p_slug text, p_section uuid) returns boolean
  language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from sections s join projects p on p.id = s.project_id
    where s.id = p_section and p.public_slug = p_slug and p.is_public
      and p.type <> 'short_post' and s.ready_at is not null
      and (s.variant_group is null or s.is_default_variant)
  )
$$;

create function public_contents(p_slug text) returns jsonb
  language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'title', p.title,
    'sections', coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'label', s.label) order by s.position)
      from sections s
      where s.project_id = p.id and s.ready_at is not null and (s.variant_group is null or s.is_default_variant)
    ), '[]'::jsonb)
  )
  from projects p where p.public_slug = p_slug and p.is_public and p.type <> 'short_post'
$$;

-- One chapter: its text, the reaction counts, this reader's own reactions, and the comments. Image paths are
-- signed by the public-chapter function before they leave the server.
create function public_chapter(p_slug text, p_section uuid, p_reader_key text default null) returns jsonb
  language plpgsql stable security definer set search_path = public as $$
declare
  result jsonb;
begin
  if not public_chapter_ok(p_slug, p_section) then return null; end if;
  select jsonb_build_object(
    'id', s.id,
    'label', s.label,
    'heading', (select jsonb_build_object('path', i.path, 'alt', i.alt, 'title', i.title, 'width', i.width, 'height', i.height)
                from story_images i where i.section_id = s.id and i.kind = 'heading'),
    'paragraphs', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'kind', p.kind, 'body', p.body, 'media', p.media) order by p.position)
                            from paragraphs p where p.section_id = s.id and p.kind <> 'note'), '[]'::jsonb),
    'reactions', coalesce((select jsonb_agg(jsonb_build_object('paragraph_id', r.paragraph_id, 'emoji', r.emoji, 'n', r.n))
                           from (select pr.paragraph_id, pr.emoji, count(*)::int n
                                 from paragraph_reactions pr join paragraphs p on p.id = pr.paragraph_id
                                 where p.section_id = s.id group by pr.paragraph_id, pr.emoji) r), '[]'::jsonb),
    'mine', coalesce((select jsonb_agg(jsonb_build_object('paragraph_id', pr.paragraph_id, 'emoji', pr.emoji))
                      from paragraph_reactions pr join paragraphs p on p.id = pr.paragraph_id
                      where p.section_id = s.id and pr.reader_key = p_reader_key), '[]'::jsonb),
    'comments', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'paragraph_id', c.paragraph_id, 'name', c.reader_name,
                                                              'body', c.body, 'created_at', c.created_at, 'mine', c.reader_key = p_reader_key)
                                           order by c.created_at)
                          from paragraph_comments c join paragraphs p on p.id = c.paragraph_id where p.section_id = s.id), '[]'::jsonb)
  ) into result
  from sections s where s.id = p_section;
  return result;
end $$;

create function public_paragraph_ok(p_slug text, p_paragraph uuid) returns boolean
  language sql stable security definer set search_path = public as $$
  select exists (select 1 from paragraphs p where p.id = p_paragraph and p.kind = 'prose' and public_chapter_ok(p_slug, p.section_id))
$$;

-- Toggles one emoji on a paragraph for this reader. Returns whether it is now on.
create function public_react(p_slug text, p_paragraph uuid, p_reader_key text, p_emoji text) returns boolean
  language plpgsql security definer set search_path = public as $$
begin
  if p_reader_key is null or char_length(p_reader_key) not between 16 and 64 then raise exception 'bad reader'; end if;
  if not public_paragraph_ok(p_slug, p_paragraph) then raise exception 'not found'; end if;
  if exists (select 1 from paragraph_reactions where paragraph_id = p_paragraph and reader_key = p_reader_key and emoji = p_emoji) then
    delete from paragraph_reactions where paragraph_id = p_paragraph and reader_key = p_reader_key and emoji = p_emoji;
    return false;
  end if;
  if (select count(*) from paragraph_reactions where reader_key = p_reader_key and created_at > now() - interval '1 hour') >= 200 then
    raise exception 'slow down';
  end if;
  insert into paragraph_reactions (paragraph_id, reader_key, emoji) values (p_paragraph, p_reader_key, p_emoji);
  return true;
end $$;

create function public_comment(p_slug text, p_paragraph uuid, p_reader_key text, p_name text, p_body text) returns jsonb
  language plpgsql security definer set search_path = public as $$
declare
  pid uuid;
  nm text := left(coalesce(nullif(btrim(p_name), ''), 'Reader'), 40);
  c paragraph_comments%rowtype;
begin
  if p_reader_key is null or char_length(p_reader_key) not between 16 and 64 then raise exception 'bad reader'; end if;
  if char_length(btrim(coalesce(p_body, ''))) not between 1 and 1000 then raise exception 'bad comment'; end if;
  if not public_paragraph_ok(p_slug, p_paragraph) then raise exception 'not found'; end if;
  if (select count(*) from paragraph_comments where reader_key = p_reader_key and created_at > now() - interval '10 minutes') >= 10 then
    raise exception 'slow down';
  end if;
  select s.project_id into pid from paragraphs p join sections s on s.id = p.section_id where p.id = p_paragraph;
  insert into paragraph_comments (paragraph_id, project_id, reader_key, reader_name, body)
    values (p_paragraph, pid, p_reader_key, nm, btrim(p_body)) returning * into c;
  return jsonb_build_object('id', c.id, 'paragraph_id', c.paragraph_id, 'name', c.reader_name, 'body', c.body, 'created_at', c.created_at, 'mine', true);
end $$;

create function public_delete_comment(p_comment uuid, p_reader_key text) returns void
  language sql security definer set search_path = public as $$
  delete from paragraph_comments where id = p_comment and reader_key = p_reader_key
$$;

revoke all on function public_chapter_ok(text, uuid), public_paragraph_ok(text, uuid) from public;
revoke all on function public_contents(text), public_chapter(text, uuid, text), public_react(text, uuid, text, text),
  public_comment(text, uuid, text, text, text), public_delete_comment(uuid, text) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    grant execute on function public_contents(text), public_react(text, uuid, text, text),
      public_comment(text, uuid, text, text, text), public_delete_comment(uuid, text) to anon, authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public_chapter(text, uuid, text) to service_role;
  end if;
end $$;
