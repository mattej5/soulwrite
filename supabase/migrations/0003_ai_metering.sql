-- Edge Functions call these with the user's JWT, so no service key is needed for metering.

-- Checks ai_access and today's count, then counts this call. Returns {ok, calls, limit} or {ok:false, reason}.
create function ai_begin() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  lim int;
  used int;
  today date := (now() at time zone 'utc')::date;
begin
  if uid is null then
    return jsonb_build_object('ok', false, 'reason', 'signed_out');
  end if;
  select daily_call_limit into lim from ai_access where user_id = uid;
  if lim is null then
    return jsonb_build_object('ok', false, 'reason', 'no_access');
  end if;
  insert into ai_usage (user_id, day, calls) values (uid, today, 0)
    on conflict (user_id, day) do nothing;
  select calls into used from ai_usage where user_id = uid and day = today for update;
  if used >= lim then
    return jsonb_build_object('ok', false, 'reason', 'daily_limit', 'limit', lim);
  end if;
  update ai_usage set calls = calls + 1 where user_id = uid and day = today;
  return jsonb_build_object('ok', true, 'calls', used + 1, 'limit', lim);
end $$;

create function ai_finish(input_tokens bigint, output_tokens bigint) returns void
language sql security definer set search_path = public as $$
  update ai_usage
     set input_tokens = ai_usage.input_tokens + greatest(ai_finish.input_tokens, 0),
         output_tokens = ai_usage.output_tokens + greatest(ai_finish.output_tokens, 0)
   where user_id = auth.uid() and day = (now() at time zone 'utc')::date;
$$;

revoke execute on function ai_begin(), ai_finish(bigint, bigint) from public, anon;
grant execute on function ai_begin(), ai_finish(bigint, bigint) to authenticated;
