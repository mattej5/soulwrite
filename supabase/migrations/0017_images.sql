-- Story images (docs/specs/17-images.md): chapter headings, references (maps and the like) and art.
-- Files live in the private `story-media` bucket at <owner_id>/<project_id>/<uuid>.<ext>.
-- Art can also sit in the manuscript as an image paragraph (media.image_id points back here).

create table story_images (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects on delete cascade,
  section_id uuid references sections on delete cascade,
  kind text not null check (kind in ('heading', 'reference', 'art')),
  path text not null,
  title text check (char_length(title) <= 200),
  alt text not null check (char_length(btrim(alt)) between 1 and 1000),
  width int,
  height int,
  source text not null default 'app' check (source in ('app', 'mcp')),
  created_at timestamptz not null default now(),
  check (kind <> 'heading' or section_id is not null)
);
create index on story_images (project_id, kind, created_at);
create index on story_images (section_id);
create unique index story_images_one_heading on story_images (section_id) where kind = 'heading';

alter table story_images enable row level security;
create policy own_story_images on story_images for all
  using (owns_project(project_id))
  with check (owns_project(project_id) and (section_id is null or owns_section(section_id)));
grant select, insert, update, delete on story_images to authenticated;

-- Storage objects belong to the folder named for their owner. Skipped where Supabase Storage is absent (the PGlite test).
do $$
begin
  if to_regclass('storage.objects') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
      values ('story-media', 'story-media', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
      on conflict (id) do nothing;
    execute $p$create policy story_media_select on storage.objects for select to authenticated
      using (bucket_id = 'story-media' and (storage.foldername(name))[1] = auth.uid()::text)$p$;
    execute $p$create policy story_media_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'story-media' and (storage.foldername(name))[1] = auth.uid()::text)$p$;
    execute $p$create policy story_media_update on storage.objects for update to authenticated
      using (bucket_id = 'story-media' and (storage.foldername(name))[1] = auth.uid()::text)$p$;
    execute $p$create policy story_media_delete on storage.objects for delete to authenticated
      using (bucket_id = 'story-media' and (storage.foldername(name))[1] = auth.uid()::text)$p$;
  end if;
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table story_images;
  end if;
end $$;
