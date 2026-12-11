# 17 Images

Three kinds of image for a story. The author adds them in the app; the author's own AI can list, see, add and describe them through the MCP (spec 15).

Status: built 2026-12-05.

## Kinds

| Kind | What it is | Where it shows |
|---|---|---|
| `heading` | A chapter's heading image. One per chapter. | Above the chapter's text. Not offered in Posts channels. |
| `reference` | A map, floor plan, family tree or similar. | The Images panel only. |
| `art` | A picture of a character or a scene. | The Images panel, and in a chapter once placed. |

## Data

`story_images` (migration 0017): `project_id`, `section_id` (required for headings), `kind`, `path`, `title`, `alt`, `width`, `height`, `source` (`app` or `mcp`). Alt text is required. A partial unique index keeps one heading per section. RLS is the same as the rest of the project (`owns_project`).

Files live in the private `story-media` bucket at `<owner_id>/<project_id>/<uuid>.<ext>` (JPEG, PNG, WebP, GIF, 10 MB). Storage policies limit each author to their own folder. The app reads them through signed URLs (one hour, cached).

Placed art is an image paragraph (`paragraphs.kind = 'image'`, spec 09) whose `media` is `{path, alt, caption, width, height, image_id}`. It has no ¶ number and a proposal cannot replace it. Details edits copy the new alt and title into placed copies. Deleting an image removes its file and every placed copy.

Checkpoints (spec 14) keep placed art through `media`. Heading and reference rows are not in a checkpoint, and storage files are never copied.

## App

- Chapter heading: a "+ Heading image" link above the first paragraph. With one set: Details, Replace, Remove. Replacing uploads the new file first, then removes the old one.
- Art: "Image" beside "Paragraph" at the end of a chapter adds a picture and places it there.
- Images panel (a tab beside Chat and Bible; a screen from the toolbar on compact layouts): Reference images and Art with Add, then Chapter headings. Each row opens full size, edits its title and description, and deletes. Art rows also have "Place in chapter", which puts the image after the paragraph at the top of the screen (the end of the chapter when that paragraph is in another chapter). On wide layouts, art thumbnails drag from the panel onto the manuscript; a line marks the gap the image drops into, and the list scrolls near its edges.
- An image in the manuscript drags between paragraphs (mouse, or press and hold on a phone). Screen readers get Move up and Move down actions; there are no visible buttons for them.
- Adding asks for a description (required, used for screen readers and sent to the author's AI) and an optional title.

## MCP

- `list_images(project_id, kind?, section_id?)`: id, kind, title, alt, size, chapter, and which chapters hold a placed copy.
- `get_image(image_id)`: the picture itself plus its title and description.
- `add_image(project_id, kind, alt, title?, section_id?, source_url | data_base64)`: `source_url` is a public https link (no redirects, no local addresses). File type and size come from the bytes, not the declared type. A heading needs `section_id` and fails if the chapter already has one.
- `update_image(image_id, title?, alt?)`.
- `place_image(image_id, section_id, after_paragraph_id | null)`: art only.
- `read_section` shows an image paragraph as `(image) [id] <alt>`.
- Not in the MCP: deleting images or replacing a heading. Those stay in the app.
