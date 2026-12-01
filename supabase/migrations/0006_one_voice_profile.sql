-- One voice profile per author (decided 2026-12-01). Projects refine it with bible Style and Never cards.
-- No override rows existed when this ran; any that do are refused by the constraint below.
alter table voice_profiles add constraint voice_profiles_no_project check (project_id is null);
