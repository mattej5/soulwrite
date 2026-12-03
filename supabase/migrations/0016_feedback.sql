-- Feedback from the Account tab. Authors can send it but not read it back; read it in the dashboard.
create table feedback (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users on delete cascade,
  kind text not null check (kind in ('problem', 'idea')),
  body text not null check (char_length(body) between 1 and 4000),
  platform text check (char_length(platform) <= 40),
  app_version text check (char_length(app_version) <= 40),
  created_at timestamptz not null default now()
);
create index on feedback (created_at desc);
alter table feedback enable row level security;
create policy send_feedback on feedback for insert to authenticated with check (owner_id = auth.uid());
