import { PGlite } from '@electric-sql/pglite';
import { vector } from '@electric-sql/pglite-pgvector';
import { readFileSync } from 'node:fs';

const db = new PGlite({ extensions: { vector } });
const A = '11111111-1111-1111-1111-111111111111';
const B = '22222222-2222-2222-2222-222222222222';
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) fails++; };

await db.exec(`
  create schema auth;
  create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  insert into auth.users values ('${A}'), ('${B}');
  create role authenticated;
  create role anon;
`);
for (const f of process.argv.slice(2)) await db.exec(readFileSync(f, 'utf8'));
await db.exec(`
  grant usage on schema public, auth, extensions to authenticated;
  grant all on all tables in schema public to authenticated;
  grant execute on all functions in schema public, auth to authenticated;
`);

const as = async (uid, sql, params) => {
  await db.exec(`reset role; set request.jwt.claim.sub = '${uid}'; set role authenticated;`);
  return db.query(sql, params);
};
const one = async (uid, sql, params) => (await as(uid, sql, params)).rows[0];

await as(A, 'select ensure_user_setup()');
ok((await one(A, 'select count(*)::int c from voice_profiles')).c === 1, 'ensure_user_setup creates default profile');
await as(A, 'select ensure_user_setup()');
ok((await one(A, 'select count(*)::int c from voice_profiles')).c === 1, 'ensure_user_setup is idempotent');

const proj = (await one(A, `insert into projects (type, title) values ('novel', 'Test') returning id`)).id;
const sec = (await one(A, `insert into sections (project_id, position, label) values ($1, 1, 'Ch 1') returning id`, [proj])).id;
const ids = [];
for (let i = 1; i <= 4; i++) {
  ids.push((await one(A, `insert into paragraphs (section_id, position, body) values ($1, $2, $3) returning id`, [sec, i * 1024, 'p' + i])).id);
}
const order = async () => (await as(A, `select body from paragraphs where section_id = $1 order by position`, [sec])).rows.map((r) => r.body).join(',');

// RLS
ok((await as(B, 'select * from projects')).rows.length === 0, 'RLS: B cannot read A projects');
ok((await as(B, 'select * from paragraphs')).rows.length === 0, 'RLS: B cannot read A paragraphs');
let denied = false;
try { await as(B, `insert into sections (project_id, position, label) values ($1, 9, 'x')`, [proj]); } catch { denied = true; }
ok(denied, 'RLS: B cannot insert into A project');
ok((await as(B, `update paragraphs set body = 'hacked' where id = $1`, [ids[0]])).affectedRows === 0, 'RLS: B cannot update A paragraph');

// Author edit bumps version, writes history, stales overlapping proposal
const staleRev = (await one(A, `insert into revisions (project_id, section_id, source, range_ids, base_versions, original, proposed)
  values ($1, $2, 'anchor', array[$3]::uuid[], jsonb_build_object($3::text, 1), '[]', '[{"body":"x"}]') returning id`, [proj, sec, ids[3]])).id;
await as(A, `update paragraphs set body = 'p4 edited' where id = $1`, [ids[3]]);
ok((await one(A, `select version from paragraphs where id = $1`, [ids[3]])).version === 2, 'author edit bumps version');
ok((await one(A, `select count(*)::int c from paragraph_history where paragraph_id = $1 and body_before is not null`, [ids[3]])).c === 1, 'author edit writes history');
ok((await one(A, `select status from revisions where id = $1`, [staleRev])).status === 'stale', 'author edit stales pending proposal');
ok((await one(A, 'select toss_revision($1) r', [staleRev])).r.ok === true, 'stale proposal can be tossed');

// Keep: replace p2,p3 with three paragraphs
const rev = (await one(A, `insert into revisions (project_id, section_id, source, intent, range_ids, base_versions, original, proposed)
  values ($1, $2, 'vague', 'test', array[$3, $4]::uuid[], jsonb_build_object($3::text, 1, $4::text, 1),
          jsonb_build_array(jsonb_build_object('id', $3::text, 'body', 'p2'), jsonb_build_object('id', $4::text, 'body', 'p3')),
          '[{"body":"n1"},{"body":"n2"},{"body":"n3"}]') returning id`, [proj, sec, ids[1], ids[2]])).id;

// Bible card created by this revision, plus an existing card it updates
const card = (await one(A, `insert into bible_cards (project_id, kind, subject, body, origin) values ($1, 'character', 'Link', 'old fact', 'author') returning id`, [proj])).id;
const kept = (await one(A, 'select keep_revision($1) r', [rev])).r;
ok(kept.ok === true && kept.new_ids.length === 3, 'keep_revision ok, 3 new ids');
ok((await order()) === 'p1,n1,n2,n3,p4 edited', 'keep_revision order: ' + (await order()));
await as(A, `select set_config('soulwrite.revision', $1, false)`, [rev]);
await as(A, `update bible_cards set body = 'new fact' where id = $1`, [card]);
await as(A, `insert into bible_cards (project_id, kind, body, origin) values ($1, 'world_fact', 'fresh card', 'auto_from_prose')`, [proj]);
await as(A, `select set_config('soulwrite.revision', '', false)`);
ok((await one(A, 'select keep_revision($1) r', [rev])).r.ok === false, 'keep twice refused');

// Undo restores text and bible
const undone = (await one(A, 'select undo_revision($1) r', [rev])).r;
ok(undone.ok === true, 'undo_revision ok');
ok((await order()) === 'p1,p2,p3,p4 edited', 'undo order: ' + (await order()));
ok((await one(A, `select body from bible_cards where id = $1`, [card])).body === 'old fact', 'undo restores updated card');
ok((await one(A, `select count(*)::int c from bible_cards where body = 'fresh card'`)).c === 0, 'undo removes created card');
ok((await one(A, `select id from paragraphs where body = 'p2'`)).id === ids[1], 'undo restores original paragraph ids');

// Insert after p1, with a tight gap forcing renumber
await as(A, `update paragraphs set position = 1024.0000000001 where body = 'p2'`);
await as(A, `update paragraphs set position = 1024.0000000002 where body = 'p3'`);
const ins = (await one(A, `insert into revisions (project_id, section_id, source, insert_after, proposed)
  values ($1, $2, 'anchor', $3, '[{"body":"ins"}]') returning id`, [proj, sec, ids[0]])).id;
ok((await one(A, 'select keep_revision($1) r', [ins])).r.ok === true, 'insert with renumber ok');
ok((await order()) === 'p1,ins,p2,p3,p4 edited', 'insert order: ' + (await order()));

// Toss then undo reopens
const t = (await one(A, `insert into revisions (project_id, section_id, source, insert_after, proposed) values ($1, $2, 'chat', $3, '[]') returning id`, [proj, sec, ids[0]])).id;
await as(A, 'select toss_revision($1)', [t]);
ok((await one(A, `select status from revisions where id = $1`, [t])).status === 'tossed', 'toss');
await as(A, 'select undo_revision($1)', [t]);
ok((await one(A, `select status from revisions where id = $1`, [t])).status === 'pending', 'undo toss reopens');

// extract-bible path: cards tagged through source_revision_id, then an author edit that Undo must keep
const rev2 = (await one(A, `insert into revisions (project_id, section_id, source, range_ids, base_versions, original, proposed)
  values ($1, $2, 'anchor', '{}', '{}', '[]', '[{"body":"tail"}]') returning id`, [proj, sec])).id;
ok((await one(A, 'select keep_revision($1) r', [rev2])).r.ok === true, 'keep insert-only revision');
const tagged = (await one(A, `insert into bible_cards (project_id, kind, body, origin) values ($1, 'world_fact', 'before tag', 'author') returning id`, [proj])).id;
await as(A, `update bible_cards set body = 'from prose', source_revision_id = $2 where id = $1`, [tagged, rev2]);
await as(A, `insert into bible_cards (project_id, kind, body, origin, source_revision_id) values ($1, 'world_fact', 'new from prose', 'auto_from_prose', $2)`, [proj, rev2]);
const authorCard = (await one(A, `insert into bible_cards (project_id, kind, body, origin, source_revision_id) values ($1, 'character', 'x', 'auto_from_prose', $2) returning id`, [proj, rev2])).id;
await as(A, `update bible_cards set body = 'author rewrote it' where id = $1`, [authorCard]);
ok((await one(A, `select count(*)::int c from bible_history where card_id = $1 and revision_id is null and action = 'update'`, [authorCard])).c === 1, 'later author edit is not tagged to the revision');
ok((await one(A, 'select undo_revision($1) r', [rev2])).r.ok === true, 'undo insert-only revision');
ok((await one(A, `select body from bible_cards where id = $1`, [tagged])).body === 'before tag', 'undo restores card tagged via source_revision_id');
ok((await one(A, `select count(*)::int c from bible_cards where body = 'new from prose'`)).c === 0, 'undo removes card created via source_revision_id');

// restore_card
const hid = (await one(A, `select max(id) id from bible_history where card_id = $1 and action = 'update'`, [card])).id;
await as(A, 'select restore_card($1)', [hid]);
ok((await one(A, `select body from bible_cards where id = $1`, [card])).body === 'old fact', 'restore_card applies before');

// ai_access is read-only for users
denied = false;
try { await as(A, `insert into ai_access (user_id) values ($1)`, [A]); } catch { denied = true; }
ok(denied, 'users cannot grant themselves ai_access');

// Images: alt text required; proposals cannot replace an image
let badImage = false;
try { await as(A, `insert into paragraphs (section_id, position, kind, media) values ($1, 99999, 'image', '{"path":"x.jpg"}')`, [sec]); } catch { badImage = true; }
ok(badImage, 'image without alt text rejected');
const img = (await one(A, `insert into paragraphs (section_id, position, kind, media) values ($1, 99999, 'image', '{"path":"x.jpg","alt":"A burning nib"}') returning id, version`, [sec]));
const imgRev = (await one(A, `insert into revisions (project_id, section_id, source, range_ids, base_versions, proposed)
  values ($1, $2, 'anchor', array[$3]::uuid[], jsonb_build_object($3::text, $4::int), '[{"body":"x"}]') returning id`, [proj, sec, img.id, img.version])).id;
ok((await one(A, 'select keep_revision($1) r', [imgRev])).r.reason === 'image_in_range', 'keep refuses ranges with images');

// Story images: heading needs a section and is unique per section; alt text required; other owners cannot see them
let badHeading = false;
try { await as(A, `insert into story_images (project_id, kind, path, alt) values ($1, 'heading', 'a/b.jpg', 'x')`, [proj]); } catch { badHeading = true; }
ok(badHeading, 'heading image without a section rejected');
await as(A, `insert into story_images (project_id, section_id, kind, path, alt) values ($1, $2, 'heading', 'a/b.jpg', 'A gate')`, [proj, sec]);
let dupHeading = false;
try { await as(A, `insert into story_images (project_id, section_id, kind, path, alt) values ($1, $2, 'heading', 'a/c.jpg', 'Another gate')`, [proj, sec]); } catch { dupHeading = true; }
ok(dupHeading, 'one heading image per section');
let noAlt = false;
try { await as(A, `insert into story_images (project_id, kind, path, alt) values ($1, 'reference', 'a/d.jpg', '  ')`, [proj]); } catch { noAlt = true; }
ok(noAlt, 'story image without alt text rejected');
await as(A, `insert into story_images (project_id, kind, path, alt, title) values ($1, 'reference', 'a/e.jpg', 'A map of the coast', 'The Reach')`, [proj]);
ok((await one(A, `select count(*)::int c from story_images where project_id = $1`, [proj])).c === 2, 'author sees their story images');
ok((await one(B, `select count(*)::int c from story_images`)).c === 0, 'other authors see none');
let foreign = false;
try { await as(B, `insert into story_images (project_id, kind, path, alt) values ($1, 'art', 'a/f.jpg', 'x')`, [proj]); } catch { foreign = true; }
ok(foreign, 'cannot add images to another author\'s project');

// Variants: two sections share a group
const g = '33333333-3333-3333-3333-333333333333';
await as(A, `insert into sections (project_id, position, label, variant_group, variant_label, is_default_variant) values ($1, 10, 'Ch 10A', $2, 'Path A', true), ($1, 11, 'Ch 10B', $2, 'Path B', false)`, [proj, g]);
ok((await one(A, `select count(*)::int c from sections where variant_group = $1`, [g])).c === 2, 'variant group stores alternatives');

// Ideas: private to the owner; a kept revision records a use, undo removes it
const idea = (await one(A, `insert into ideas (body, kind) values ('the gull steals the letter', 'scene') returning id`)).id;
await one(A, `insert into ideas (body, kind) values ('a post about slop', 'post') returning id`);
denied = false;
try { await one(A, `insert into ideas (body, kind) values ('x', 'poem')`); } catch { denied = true; }
ok(denied, 'unknown idea kind is refused');
ok((await one(B, `select count(*)::int c from ideas`)).c === 0, 'RLS: B cannot read A ideas');
const irev = (await one(A, `insert into revisions (project_id, section_id, source, insert_after, proposed, idea_id)
  values ($1, $2, 'anchor', $3, '[{"body":"A gull took the letter."}]', $4) returning id`, [proj, sec, ids[0], idea])).id;
ok((await one(A, 'select keep_revision($1) r', [irev])).r.ok === true, 'keep idea revision');
ok((await one(A, `select count(*)::int c from idea_uses where idea_id = $1`, [idea])).c === 1, 'keep records an idea use');
ok((await one(A, 'select undo_revision($1) r', [irev])).r.ok === true, 'undo idea revision');
ok((await one(A, `select count(*)::int c from idea_uses where idea_id = $1`, [idea])).c === 0, 'undo removes the idea use');
let voiceErr = null;
try { await as(A, `insert into voice_profiles (project_id, name) values ($1, 'override')`, [proj]); } catch (e) { voiceErr = e.message; }
ok(Boolean(voiceErr), 'per-project voice overrides are refused');

// Continuity: nearest passages inside the owner's project, RLS, delete trigger, token-only metering
const vec = (i) => `[${Array.from({ length: 1536 }, (_, j) => (j === i ? 1 : j === i + 1 ? 0.5 : 0)).join(',')}]`;
const pids = (await as(A, `select id from paragraphs where section_id = $1 order by position`, [sec])).rows.map((r) => r.id);
for (let i = 0; i < 3; i++) {
  await as(A, `insert into embeddings (project_id, source, source_id, section_id, body_hash, embedding) values ($1, 'paragraph', $2, $3, 'h', $4::text::extensions.halfvec)`, [proj, pids[i], sec, vec(i * 10)]);
}
const near = await as(A, `select source_id from match_passages($1, $2::text::extensions.halfvec, 2, 'paragraph')`, [proj, vec(10)]);
ok(near.rows[0]?.source_id === pids[1], 'match_passages returns the nearest paragraph first');
ok((await as(B, `select source_id from match_passages($1, $2::text::extensions.halfvec, 5, 'paragraph')`, [proj, vec(10)])).rows.length === 0, 'RLS: B gets no passages from A');
ok((await as(A, `select source_id from match_passages($1, $2::text::extensions.halfvec, 5, 'paragraph', array[$3]::uuid[])`, [proj, vec(10), pids[1]])).rows.every((r) => r.source_id !== pids[1]), 'match_passages honours exclude');
await as(A, `delete from paragraphs where id = $1`, [pids[2]]);
ok((await one(A, `select count(*)::int c from embeddings where source_id = $1`, [pids[2]])).c === 0, 'deleting a paragraph deletes its embedding');
ok((await one(A, `select ai_tokens(100) r`)).r === false, 'ai_tokens refuses an account without access');

// Author inserts write history; deletes cascade without tripping history FKs
const fresh = (await one(A, `insert into paragraphs (section_id, position, body) values ($1, 50000, 'typed') returning id`, [sec])).id;
ok((await one(A, `select count(*)::int c from paragraph_history where paragraph_id = $1 and body_before is null`, [fresh])).c === 1, 'author insert writes history');
const sec2 = (await one(A, `insert into sections (project_id, position, label) values ($1, 20, 'Ch 2') returning id`, [proj])).id;
await as(A, `insert into paragraphs (section_id, position, body) values ($1, 1024, 'gone')`, [sec2]);
let delErr = null;
try { await as(A, `delete from sections where id = $1`, [sec2]); } catch (e) { delErr = e.message; }
ok(!delErr, 'section delete with paragraphs: ' + (delErr ?? 'ok'));
delErr = null;
try { await as(A, `delete from bible_cards where project_id = $1`, [proj]); } catch (e) { delErr = e.message; }
ok(!delErr, 'bible card delete: ' + (delErr ?? 'ok'));
delErr = null;
try { await as(A, `delete from projects where id = $1`, [proj]); } catch (e) { delErr = e.message; }
ok(!delErr, 'project delete cascades: ' + (delErr ?? 'ok'));

// AI metering: no access, then a limit of 2
ok((await one(B, 'select ai_begin() r')).r.reason === 'no_access', 'ai_begin refuses users without access');
await db.exec(`reset role; insert into ai_access (user_id, daily_call_limit) values ('${A}', 2)`);
ok((await one(A, 'select ai_begin() r')).r.ok === true, 'ai_begin call 1 ok');
ok((await one(A, 'select ai_begin() r')).r.calls === 2, 'ai_begin call 2 counted');
ok((await one(A, 'select ai_begin() r')).r.reason === 'daily_limit', 'ai_begin stops at the daily limit');
await as(A, 'select ai_finish(100, 40)');
const use = await one(A, 'select calls, input_tokens::int i, output_tokens::int o from ai_usage');
ok(use.calls === 2 && use.i === 100 && use.o === 40, 'ai_finish records tokens');
ok((await one(A, 'select ai_tokens(25) r')).r === true, 'ai_tokens accepts an account with access');
const after = await one(A, `select calls, input_tokens::int i from ai_usage where day = (now() at time zone 'utc')::date`);
ok(after.calls === 2 && after.i === 125, 'ai_tokens adds tokens without counting a call');

// Checkpoints (spec 14)
{
  const cp = (await one(A, `insert into projects (type, title) values ('novel', 'Checkpoints') returning id`)).id;
  const s1 = (await one(A, `insert into sections (project_id, position, label) values ($1, 1, 'Ch 1') returning id`, [cp])).id;
  const s2 = (await one(A, `insert into sections (project_id, position, label) values ($1, 2, 'Ch 2') returning id`, [cp])).id;
  const pa = [];
  for (let i = 1; i <= 3; i++) pa.push((await one(A, `insert into paragraphs (section_id, position, body) values ($1, $2, $3) returning id`, [s1, i * 1024, 'one ' + i])).id);
  const pb = (await one(A, `insert into paragraphs (section_id, position, body) values ($1, 1024, 'two 1') returning id`, [s2])).id;
  const card = (await one(A, `insert into bible_cards (project_id, kind, body, origin) values ($1, 'world_fact', 'the bridge stands', 'author') returning id`, [cp])).id;
  ok((await one(A, `select count(*)::int c from checkpoints where project_id = $1 and reason = 'day'`, [cp])).c === 1, 'first edit of the day takes one Day checkpoint');
  let adminErr = null;
  try { await db.exec(`reset role; set request.jwt.claim.sub = ''; insert into paragraphs (section_id, position, body) values ('${s2}', 77, 'admin write')`); } catch (e) { adminErr = e.message; }
  ok(!adminErr, 'writes with no signed-in user skip the Day checkpoint: ' + (adminErr ?? 'ok'));
  await db.exec(`delete from paragraphs where body = 'admin write'`);

  const mark = (await one(A, `select create_checkpoint($1, 'Before the rewrite') id`, [cp])).id;
  ok((await one(A, `select words from checkpoints where id = $1`, [mark])).words === 8, 'checkpoint counts words');
  ok((await as(B, `select * from checkpoints`)).rows.length === 0, 'RLS: B cannot read A checkpoints');
  let bErr = null;
  try { await as(B, `select restore_checkpoint($1)`, [mark]); } catch (e) { bErr = e.message; }
  ok(Boolean(bErr), 'RLS: B cannot restore A checkpoint');

  await as(A, `update paragraphs set body = 'changed' where id = $1`, [pa[0]]);
  await as(A, `delete from paragraphs where id = $1`, [pa[1]]);
  await as(A, `insert into paragraphs (section_id, position, body) values ($1, 9999, 'extra')`, [s1]);
  await as(A, `update paragraphs set body = 'two changed' where id = $1`, [pb]);
  const s3 = (await one(A, `insert into sections (project_id, position, label) values ($1, 3, 'Ch 3') returning id`, [cp])).id;
  await as(A, `update bible_cards set body = 'the bridge burned' where id = $1`, [card]);

  // One chapter: Ch 1 only; Ch 2, Ch 3 and the bible stay.
  await as(A, `select restore_checkpoint($1, $2)`, [mark, s1]);
  const ch1 = (await as(A, `select id, body from paragraphs where section_id = $1 order by position`, [s1])).rows;
  ok(ch1.map((r) => r.body).join(',') === 'one 1,one 2,one 3' && ch1[1].id === pa[1], 'chapter restore: text, order and old ids');
  ok((await one(A, `select body from paragraphs where id = $1`, [pb])).body === 'two changed', 'chapter restore leaves other chapters');
  ok((await one(A, `select body from bible_cards where id = $1`, [card])).body === 'the bridge burned', 'chapter restore leaves the bible');
  ok((await one(A, `select count(*)::int c from checkpoints where project_id = $1 and reason = 'restore'`, [cp])).c === 1, 'restore saves a Before restoring checkpoint');

  // Whole project.
  await as(A, `select restore_checkpoint($1)`, [mark]);
  ok((await one(A, `select body from paragraphs where id = $1`, [pb])).body === 'two 1', 'project restore: other chapters');
  ok(!(await one(A, `select 1 x from sections where id = $1`, [s3])), 'project restore removes sections added since');
  ok((await one(A, `select body from bible_cards where id = $1`, [card])).body === 'the bridge stands', 'project restore: bible');

  // A deleted chapter comes back at its old position.
  await as(A, `delete from sections where id = $1`, [s1]);
  await as(A, `select restore_checkpoint($1, $2)`, [mark, s1]);
  const back = await one(A, `select position, (select count(*)::int from paragraphs where section_id = $1) n from sections where id = $1`, [s1]);
  ok(back?.position === 1 && back.n === 3, 'deleted chapter is restored at its old position');

  // Retention: 30 auto checkpoints; manual ones stay.
  for (let i = 0; i < 32; i++) await as(A, `select create_checkpoint($1, 'auto ' || $2, 'auto', 'proposal')`, [cp, String(i)]);
  ok((await one(A, `select count(*)::int c from checkpoints where project_id = $1 and kind = 'auto'`, [cp])).c === 30, 'keeps the newest 30 auto checkpoints');
  ok((await one(A, `select count(*)::int c from checkpoints where id = $1`, [mark])).c === 1, 'manual checkpoints are kept');

  // A large kept proposal takes a checkpoint first.
  const big = [];
  for (let i = 1; i <= 5; i++) big.push((await one(A, `insert into paragraphs (section_id, position, body) values ($1, $2, $3) returning id`, [s2, 5000 + i, 'big ' + i])).id);
  const vers = Object.fromEntries(big.map((id) => [id, 1]));
  const rev = (await one(A, `insert into revisions (project_id, section_id, source, intent, range_ids, base_versions, proposed) values ($1, $2, 'mcp', 'tighten the fight', $3, $4, '[{"body":"short"}]') returning id`, [cp, s2, big, vers])).id;
  ok((await one(A, `select keep_revision($1) r`, [rev])).r.ok === true, 'keep still works through the wrapper');
  ok((await one(A, `select count(*)::int c from checkpoints where revision_id = $1 and label = 'Before: tighten the fight'`, [rev])).c === 1, 'large proposal takes a checkpoint');
}

// Channels (spec 16): posts carry a point, a posted date and their own hook.
{
  const ch = (await one(A, `insert into projects (type, title) values ('short_post', 'LinkedIn') returning id`)).id;
  const p1 = (await one(A, `insert into sections (project_id, position, label, point) values ($1, 1, 'Untitled post', 'Hiring is a writing problem') returning id`, [ch])).id;
  const p2 = (await one(A, `insert into sections (project_id, position, label) values ($1, 2, 'Untitled post') returning id`, [ch])).id;
  const hook = (await one(A, `insert into paragraphs (section_id, position, body) values ($1, 1, 'I hired the wrong person twice.') returning id`, [p1])).id;
  await as(A, `update sections set hook_id = $1, posted_at = now() where id = $2`, [hook, p1]);
  const row = await one(A, `select point, hook_id, posted_at is not null posted from sections where id = $1`, [p1]);
  ok(row.point === 'Hiring is a writing problem' && row.hook_id === hook && row.posted, 'a post keeps its point, hook and posted date');
  ok((await one(A, `select posted_at from sections where id = $1`, [p2])).posted_at === null, 'a new post is a draft');
  await as(A, `delete from paragraphs where id = $1`, [hook]);
  ok((await one(A, `select hook_id from sections where id = $1`, [p1])).hook_id === null, 'deleting the hook paragraph clears the hook');
  const cpid = (await one(A, `select create_checkpoint($1, 'posts') id`, [ch])).id;
  const snap = (await one(A, `select snapshot from checkpoints where id = $1`, [cpid])).snapshot;
  ok(snap.sections.some((x) => x.point === 'Hiring is a writing problem'), 'checkpoints keep the post point');
  await as(A, `update sections set point = 'changed', posted_at = null where id = $1`, [p1]);
  await as(A, `select restore_checkpoint($1)`, [cpid]);
  const back = await one(A, `select point, posted_at is not null posted from sections where id = $1`, [p1]);
  ok(back.point === 'Hiring is a writing problem' && back.posted, 'restore brings back the point and posted date');
}

// Public reading (spec 18): readers react and comment without an account; the author controls what they see.
{
  await db.exec(`grant usage on schema public to anon; grant execute on function public_contents(text), public_react(text, uuid, text, text), public_comment(text, uuid, text, text, text), public_delete_comment(uuid, text) to anon;`);
  const asAnon = async (sql, params) => {
    await db.exec(`reset role; set request.jwt.claim.sub = ''; set role anon;`);
    return db.query(sql, params);
  };
  const fn = async (sql, params) => (await asAnon(sql, params)).rows[0];
  const novel = await one(A, `insert into projects (type, title) values ('novel', 'Public') returning id, public_slug`);
  const c1 = (await one(A, `insert into sections (project_id, position, label) values ($1, 1, 'One') returning id`, [novel.id])).id;
  const c2 = (await one(A, `insert into sections (project_id, position, label) values ($1, 2, 'Two') returning id`, [novel.id])).id;
  const para = (await one(A, `insert into paragraphs (section_id, position, body) values ($1, 1, 'First.') returning id`, [c1])).id;
  const para2 = (await one(A, `insert into paragraphs (section_id, position, body) values ($1, 1, 'Second.') returning id`, [c2])).id;
  const key = 'reader-key-0123456789';
  const slug = novel.public_slug;
  ok(/^[0-9a-f]{16}$/.test(slug), 'a project gets a link slug');
  ok((await fn(`select public_contents($1) c`, [slug])).c === null, 'a private project has no public contents');
  await as(A, `update projects set is_public = true where id = $1`, [novel.id]);
  ok((await fn(`select public_contents($1) c`, [slug])).c.sections.length === 0, 'public, but no chapter is ready: nothing to read');
  await as(A, `update sections set ready_at = now() where id = $1`, [c1]);
  const contents = (await fn(`select public_contents($1) c`, [slug])).c;
  ok(contents.sections.length === 1 && contents.sections[0].id === c1, 'only ready chapters are listed');
  ok((await fn(`select public_react($1, $2, $3, 'heart') r`, [slug, para, key])).r === true, 'a reader reacts without an account');
  ok((await fn(`select public_react($1, $2, $3, 'heart') r`, [slug, para, key])).r === false, 'the same emoji again takes it back');
  await fn(`select public_react($1, $2, $3, 'fire')`, [slug, para, key]);
  let refused = false;
  try { await fn(`select public_react($1, $2, $3, 'heart')`, [slug, para2, key]); } catch { refused = true; }
  ok(refused, 'no reacting on a chapter that is not ready');
  refused = false;
  try { await fn(`select public_react($1, $2, $3, 'poop')`, [slug, para, key]); } catch { refused = true; }
  ok(refused, 'only the fixed emoji are accepted');
  const made = (await fn(`select public_comment($1, $2, $3, '  ', ' Loved this. ') c`, [slug, para, key])).c;
  ok(made.name === 'Reader' && made.body === 'Loved this.', 'a comment is trimmed and gets a default name');
  refused = false;
  try { await fn(`select public_comment($1, $2, $3, 'x', '   ')`, [slug, para, key]); } catch { refused = true; }
  ok(refused, 'an empty comment is refused');
  let denied2 = false;
  try { await asAnon(`select count(*) from paragraph_comments`); } catch { denied2 = true; }
  ok(denied2, 'anon cannot read the comments table');
  ok((await as(B, `select * from paragraph_comments`)).rows.length === 0, 'another author sees no comments');
  const mine = await as(A, `select * from paragraph_comments where project_id = $1`, [novel.id]);
  ok(mine.rows.length === 1, 'the author reads comments on their story');
  ok((await as(A, `select count(*)::int n from paragraph_reactions`)).rows[0].n === 1, 'the author reads reactions on their story');
  await fn(`select public_delete_comment($1, $2)`, [made.id, 'someone-else-0123456789']);
  ok((await as(A, `select count(*)::int n from paragraph_comments`)).rows[0].n === 1, "a reader cannot delete another reader's comment");
  await fn(`select public_delete_comment($1, $2)`, [made.id, key]);
  ok((await as(A, `select count(*)::int n from paragraph_comments`)).rows[0].n === 0, 'a reader deletes their own comment');
  for (let i = 0; i < 10; i++) await fn(`select public_comment($1, $2, $3, 'r', 'x')`, [slug, para, key]);
  refused = false;
  try { await fn(`select public_comment($1, $2, $3, 'r', 'x')`, [slug, para, key]); } catch { refused = true; }
  ok(refused, 'comments are rate limited per reader');
  let closed = false;
  try { await asAnon(`select public_chapter($1, $2, $3)`, [slug, c1, key]); } catch { closed = true; }
  ok(closed, 'public_chapter is closed to anon (only the edge function reads it)');
  await as(A, `update projects set is_public = false where id = $1`, [novel.id]);
  ok((await fn(`select public_contents($1) c`, [slug])).c === null, 'turning the link off hides the story');
  await as(A, `delete from paragraphs where id = $1`, [para]);
  ok((await as(A, `select count(*)::int n from paragraph_comments`)).rows[0].n === 0, 'deleting a paragraph removes its responses');
}

// AI invites: an invited email gets ai_access when its owner signs in.
{
  await db.exec(`reset role; update auth.users set email = 'Prof@School.edu', email_confirmed_at = null where id = '${B}'`);
  await db.exec(`reset role; insert into ai_invites (email, note) values ('prof@school.edu', 'grader')`);
  await as(B, 'select ensure_user_setup()');
  ok((await one(B, 'select count(*)::int c from ai_access')).c === 0, 'an unconfirmed email is not given AI access');
  await db.exec(`reset role; update auth.users set email_confirmed_at = now() where id = '${B}'`);
  await as(B, 'select ensure_user_setup()');
  ok((await one(B, `select note from ai_access`)).note === 'grader', 'an invited, confirmed email gets AI access on sign-in (any letter case)');
  await as(B, 'select ensure_user_setup()');
  ok((await one(B, 'select count(*)::int c from ai_access')).c === 1, 'claiming twice changes nothing');
  await db.exec('reset role');
  ok((await db.query(`select count(*)::int c from ai_access where note = 'grader'`)).rows[0].c === 1, 'only the invited account was given access');
  ok((await as(A, 'select * from ai_invites')).rows.length === 0, 'signed-in users cannot read the invite list');
}

console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
process.exit(fails ? 1 : 0);
