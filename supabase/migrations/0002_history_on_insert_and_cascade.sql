-- Author inserts write a "created" history row (body_before null).
-- Cascaded deletes (section or project removed) skip history: the parent row is already gone,
-- so the history row could not reference it, and the history is deleted with it anyway.

create or replace function paragraph_author_change() returns trigger language plpgsql as $$
declare
  pid uuid := coalesce(new.id, old.id);
begin
  if in_revision() then
    return coalesce(new, old);
  end if;

  if tg_op = 'INSERT' then
    insert into paragraph_history (paragraph_id, section_id, body_before, body_after, position)
      values (new.id, new.section_id, null, new.body, new.position);
    return new;
  elsif tg_op = 'UPDATE' then
    if new.body is distinct from old.body then
      new.version := old.version + 1;
      new.updated_at := now();
      insert into paragraph_history (paragraph_id, section_id, body_before, body_after, position)
        values (old.id, old.section_id, old.body, new.body, new.position);
    else
      return new;
    end if;
  elsif tg_op = 'DELETE' then
    if not exists (select 1 from sections where id = old.section_id) then
      return old;
    end if;
    insert into paragraph_history (paragraph_id, section_id, body_before, body_after, position)
      values (old.id, old.section_id, old.body, null, old.position);
  end if;

  update revisions set status = 'stale'
    where status = 'pending' and pid = any(range_ids);

  return coalesce(new, old);
end $$;

create trigger paragraphs_author_insert after insert on paragraphs
  for each row execute function paragraph_author_change();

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
    coalesce(rev, new.source_revision_id, old.source_revision_id)
  );
  return coalesce(new, old);
end $$;
