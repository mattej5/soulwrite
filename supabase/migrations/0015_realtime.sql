-- Live sync: an open project hears changes made on another device or by the author's own AI (MCP).
-- Realtime applies RLS, so each author only hears their own rows.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table paragraphs, revisions, bible_cards, sections;
  end if;
end $$;
