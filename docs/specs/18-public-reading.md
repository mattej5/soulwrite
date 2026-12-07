# 18 Public reading, image placement, copy for another platform

Status: built 2026-12-07 (migration 0018). Not yet deployed.

## Ready

`sections.ready_at`. One flag per chapter, post or section, set from Share. It gates two things: Copy for another platform, and what readers see on a public link.

## Public link (novels and fan fiction only)

- `projects.is_public` and `projects.public_slug` (16 hex characters, fixed at creation, so turning the link off and on keeps the same address).
- Route `read/[slug]` in the app. No sign-in. Readers see only chapters marked ready (default variant only), no notes, no bible.
- Readers react (heart, laugh, wow, sad, fire, clap) and comment on a single paragraph. A random key kept on their device says which responses are theirs. A name is optional.
- Writes go through security-definer functions (`public_react`, `public_comment`, `public_delete_comment`). The tables have no reader policies. Limits: 200 reactions an hour and 10 comments per 10 minutes per reader key, 1000 characters a comment.
- Images are in the private bucket. The `public-chapter` edge function reads a chapter through `public_chapter` (service role only) and signs the image paths for one hour.
- The author sees comments in Share and can delete any. Responses are tied to paragraph ids, so a paragraph replaced by a kept proposal loses its responses.
- Not built: author replies, blocking a reader, reporting, reader accounts, heat strip in the editor (spec 09, section 4).
- A reader key is not an account. Someone can clear their storage and comment again. Add sign-in or a captcha before the link is widely shared.

## Image placement

Drag an image paragraph (mouse, or press and hold on a phone) and drop it between two paragraphs. A line shows where it will land, and the list scrolls near its edges. "Move up" and "Move down" do the same one paragraph at a time. `moveParagraph` writes a new `position`; no paragraph text changes.

## Copy for another platform

Share, once the chapter or post is ready: Plain text, Markdown, or Formatted text (HTML with a plain fallback). Articles copy every ready section under the title. Author notes are left out. Images are not copied.
