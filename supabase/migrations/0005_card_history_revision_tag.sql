-- A card change belongs to a revision only when that change sets source_revision_id
-- (or runs inside keep/undo). Later author edits to the card stay untagged, so Undo never reverts them.
create or replace function bible_card_history() returns trigger language plpgsql as $$
declare
  act text := coalesce(nullif(current_setting('soulwrite.card_action', true), ''),
                       case tg_op when 'INSERT' then 'create' when 'UPDATE' then 'update' else 'delete' end);
  rev uuid := nullif(current_setting('soulwrite.revision', true), '')::uuid;
begin
  if tg_op = 'DELETE' and not exists (select 1 from projects where id = old.project_id) then
    return old;
  end if;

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
    coalesce(rev, case
      when tg_op = 'INSERT' then new.source_revision_id
      when tg_op = 'UPDATE' and new.source_revision_id is distinct from old.source_revision_id then new.source_revision_id
    end)
  );
  return coalesce(new, old);
end $$;
