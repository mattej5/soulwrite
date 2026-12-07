-- AI access by email: an invited address gets an ai_access row the first time its owner signs in.
-- Add one with: insert into ai_invites (email, note) values ('name@school.edu', 'grader');
create table ai_invites (
  email text primary key check (email = lower(btrim(email))),
  daily_call_limit int not null default 200,
  note text
);
alter table ai_invites enable row level security;
-- No policies and no grants: only the dashboard and the functions below touch it.

create function claim_ai_invite() returns void
  language sql security definer set search_path = public, auth as $$
  insert into ai_access (user_id, daily_call_limit, note)
  select u.id, i.daily_call_limit, coalesce(i.note, 'invited')
  from auth.users u join ai_invites i on i.email = lower(u.email)
  where u.id = auth.uid() and u.email_confirmed_at is not null
  on conflict (user_id) do nothing
$$;
revoke all on function claim_ai_invite() from public;
grant execute on function claim_ai_invite() to authenticated;

create or replace function ensure_user_setup() returns void language plpgsql as $$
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
  perform claim_ai_invite();
end $$;
