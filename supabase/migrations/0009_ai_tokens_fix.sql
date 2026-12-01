-- 0008's ai_tokens referenced input_tokens ambiguously (parameter and column); qualify the column.
create or replace function ai_tokens(input_tokens bigint) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  today date := (now() at time zone 'utc')::date;
begin
  if uid is null or not exists (select 1 from ai_access where user_id = uid) then
    return false;
  end if;
  insert into ai_usage (user_id, day, calls) values (uid, today, 0) on conflict (user_id, day) do nothing;
  update ai_usage set input_tokens = ai_usage.input_tokens + greatest(ai_tokens.input_tokens, 0)
   where ai_usage.user_id = uid and ai_usage.day = today;
  return true;
end $$;
