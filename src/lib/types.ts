import type { CardKind, ProjectType } from './templates';

export type Project = {
  id: string;
  type: ProjectType;
  title: string;
  canon_fidelity: string | null;
  length_target: number | null;
  length_unit: 'words' | 'characters' | null;
  // prefill: interview answers suggested from the New project description (spec 12).
  interview: {
    step: number;
    skipped: boolean;
    prefill?: Record<string, string>;
    description?: string;
    // Short post: where it goes, and which paragraph is the hook (06-templates.md).
    platform?: 'linkedin' | 'x' | 'threads' | 'other';
    hook_id?: string | null;
  };
  // Public reading (spec 18): the link readers use stays the same while it is on or off.
  is_public: boolean;
  public_slug: string;
  created_at: string;
  updated_at: string;
};

export type Section = {
  id: string;
  project_id: string;
  position: number;
  label: string;
  variant_group: string | null;
  variant_label: string | null;
  is_default_variant: boolean;
  // Channels (spec 16): a post's point, when it went out, and its hook paragraph.
  point: string | null;
  posted_at: string | null;
  hook_id: string | null;
  // Marked ready: copyable for another platform, and visible to readers when the project is public (spec 18).
  ready_at: string | null;
};

export type ParagraphKind = 'prose' | 'break' | 'note' | 'image';

// An image paragraph: art placed in the text. image_id points back at the story_images row.
export type ParagraphMedia = { path: string; alt: string; caption?: string; width?: number; height?: number; image_id?: string };

export type Paragraph = {
  id: string;
  section_id: string;
  position: number;
  kind: ParagraphKind;
  body: string;
  media?: ParagraphMedia | null;
  version: number;
  updated_at: string;
};

export type ImageKind = 'heading' | 'reference' | 'art';

export type StoryImage = {
  id: string;
  project_id: string;
  section_id: string | null;
  kind: ImageKind;
  path: string;
  title: string | null;
  alt: string;
  width: number | null;
  height: number | null;
  source: 'app' | 'mcp';
  created_at: string;
};

export type CardStatus = 'active' | 'pending' | 'dismissed' | 'archived';
export type CardOrigin = 'author' | 'interview' | 'auto_from_prose' | 'chat_suggestion';

export type BibleCard = {
  id: string;
  project_id: string;
  kind: CardKind;
  subject: string | null;
  body: string;
  author_owned: boolean;
  status: CardStatus;
  origin: CardOrigin;
  thread_state: 'open' | 'paid_off' | null;
  planted_section_id: string | null;
  paid_section_id: string | null;
  created_at: string;
  updated_at: string;
};

export type RevisionStatus = 'pending' | 'kept' | 'tossed' | 'undone' | 'stale';

export type Revision = {
  id: string;
  project_id: string;
  section_id: string;
  source: 'chat' | 'anchor' | 'vague' | 'interview' | 'mcp';
  intent: string | null;
  range_ids: string[];
  insert_after: string | null;
  base_versions: Record<string, number>;
  original: { id: string; body: string; kind?: ParagraphKind }[];
  proposed: { body: string }[];
  result_ids: string[];
  continuity_note: string | null;
  bible_check: { passed: boolean; notes: string[] } | null;
  status: RevisionStatus;
  created_at: string;
};

export type CardHistory = {
  id: number;
  card_id: string;
  action: 'create' | 'update' | 'delete' | 'restore' | 'approve' | 'dismiss';
  before: Partial<BibleCard> | null;
  after: Partial<BibleCard> | null;
  origin: CardOrigin;
  changed_at: string;
};

export type RangeSuggestion = { ids: string[]; reason: string };

export type CardUpdate = { key: string; action: 'create' | 'update' | 'paid_off'; card: BibleCard; revisionId: string; at: number };

export type IdeaKind = 'line' | 'hook' | 'scene' | 'twist' | 'image' | 'post' | 'article';

export type Idea = {
  id: string;
  project_id: string | null;
  body: string;
  kind: IdeaKind | null;
  archived: boolean;
  created_at: string;
  updated_at: string;
  // Where it landed: one entry per kept revision that placed it.
  uses: { revision_id: string; project_id: string; section_id: string; first_paragraph: string | null }[];
};

export type IdeaSpot = { section_id: string; section_label: string; insert_after: string; where: 'start' | 'middle' | 'end'; reason: string };
