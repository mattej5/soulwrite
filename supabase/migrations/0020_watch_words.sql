-- Words the author is cutting back (often one model's habits), and unusual words that are fine (place names and the like).
-- Watch words are flagged in the manuscript and sent to both AIs as "use sparingly". Banned words stay a hard rule.
alter table voice_profiles
  add column watch_words text[] not null default '{}',
  add column ignored_words text[] not null default '{}';
