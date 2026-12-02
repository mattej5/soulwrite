# 16 Channels: one project, many posts

A short post is too small to be a project. Today every post is its own project, so a week of LinkedIn posts is seven projects with seven copies of the same platform answer, and an idea for a post can only start a new one. This spec makes the short post project a **channel**: one account or audience (your LinkedIn, one X account) that holds many posts.

Status: built 2026-12-02 (migration 0014). Open questions taken at their defaults.

## The model

- A channel is a `short_post` project. Its title names the account: "LinkedIn", "X, @vinjones".
- Each **post is a section** of the channel. A post keeps everything a short post has today: the hook as its first paragraph, the hook beat, the length count and platform cutoff, Copy, and the check chips (06-templates.md).
- Shared across the channel: the platform (interview answer 1), the length target, and the bible (Style and Never cards). The author's voice profile applies as everywhere.
- Per post: its point (today's interview answer 2), its text, and whether it has been posted.
- Chat on a post reads that post first. With nothing selected, retrieval (spec 13) already searches the whole project, so chat can say "You made this point in the 'Hiring' post on Nov 12" without new work.

## Data

```sql
alter table sections add column point text check (char_length(point) <= 1000);  -- what this post is for
alter table sections add column posted_at timestamptz;                           -- null: a draft
```

- Existing short post projects become channels with one post. Their interview answer 2 moves into that post's `point`. No data is lost.
- `templates.short_post.singleSection` becomes false. Its section label stays "Post"; new posts are "Untitled post" until the author renames them or the hook is written (then the label is the hook's first words, until the author renames it).

## Screens

### New project

- The type card reads **"Posts"**, with the description "A channel: one account, many short posts". The old "Short post" label goes.
- The interview keeps one question: "Where is it going, and who's it for?" (platform chips). The point moves to each post.
- After the interview, the channel opens on its first post.

### Projects list

- A channel card shows "12 posts · 3 drafts" instead of a chapter count. Urgency chips work as today (a proposal waiting is urgent).

### The channel workspace

- The section list becomes the **post list**, newest first. Each row: the post's label, a Draft or Posted tag, and the date.
- "New post" at the top of the list. It opens the post with the point field focused.
- **Point:** one line above the hook: "What's the one thing this post says?" It is what the hook beat and chat read as the post's point.
- **Mark posted:** a button beside Copy. It sets `posted_at` to now; tapping the Posted tag clears it. Copy does not mark a post as posted, since copying is not posting.
- **Copy to another channel:** in the post's menu, for cross-posting. It duplicates the post into the chosen channel as a draft, where that channel's length cutoff and checks apply. The posts are not linked afterwards.

### Ideas (spec 11)

- A **Post** idea's button becomes **"Write a post"**. It asks which channel: a list of the author's channels plus "New channel".
  - An existing channel: a new post is added with the idea as its point, and it opens in the hook beat.
  - New channel: New project with the type set to Posts, as today; the idea becomes the first post's point.
- The idea's project becomes that channel, and the post links back to the idea as a use (like a kept placement).
- **Article** ideas still start a new project.

### MCP (spec 15)

- `add_section` already adds a post to a channel. Add `point` to its input, and a `mark_posted(section_id, posted)` tool. `get_project` returns each post's point and posted date.

## Copy

- Labels: "New post", "Write a post", "Mark posted", "Posted", "Draft", "Copy to another channel".
- No counts in praise form ("12 posts!"), no streaks, no publishing language beyond "posted". SoulWrite does not post anything; the author does.

## Not in this spec

- Scheduling or publishing to the platforms. Spec 09 keeps publishing for readers of long form; social posting stays with the author.
- Per-post platforms. A channel is one platform; cross-posting is a copy.
- Analytics on posted posts.

## Open questions (defaults in use until answered)

1. Should the post list show newest first, or keep the author's order like chapters? Default: newest first, with drafts above posted posts.
2. Should a post's label come from its hook automatically? Default: yes, until the author renames it.
3. Should the voice profile get per-channel refinements (a LinkedIn register and an X register)? Default: no; use the channel's Style cards, as decided for projects in 2026-12-01.

## Build notes (2026-12-02)

- The hook moved from `projects.interview.hook_id` to `sections.hook_id`, so each post has its own.
- On a phone, Mark posted and Copy are icon buttons in the top bar; on wider screens they are text buttons.
- Checkpoints (spec 14) save and restore each post's point, posted date and hook.
- Not built: linking the idea to the post as an `idea_uses` row (the idea's project is set to the channel instead).
