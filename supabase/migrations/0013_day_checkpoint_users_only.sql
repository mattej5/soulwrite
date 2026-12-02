-- The Day checkpoint is for the author's own edits. Writes with no signed-in user (admin SQL, service jobs) skip it.
create or replace function day_checkpoint() returns trigger language plpgsql as $$
declare
  pid uuid;
begin
  if restoring() or auth.uid() is null then return coalesce(new, old); end if;
  select project_id into pid from sections where id = coalesce(new.section_id, old.section_id);
  if pid is null or not owns_project(pid) then return coalesce(new, old); end if;
  if not exists (select 1 from checkpoints where project_id = pid and reason = 'day' and created_at >= date_trunc('day', now())) then
    perform create_checkpoint(pid, 'Start of ' || to_char(now(), 'Mon FMDD'), 'auto', 'day');
  end if;
  return coalesce(new, old);
end $$;
