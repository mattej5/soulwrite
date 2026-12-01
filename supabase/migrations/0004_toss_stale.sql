-- A stale proposal can be tossed too; otherwise it stays on screen with no way out.
create or replace function toss_revision(rev uuid) returns jsonb language plpgsql as $$
begin
  update revisions set status = 'tossed', decided_at = now() where id = rev and status in ('pending', 'stale');
  return jsonb_build_object('ok', found);
end $$;
