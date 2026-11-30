export type ProjectType = 'novel' | 'article' | 'script' | 'short_post';

export type CardKind =
  | 'premise'
  | 'character'
  | 'canon_rule'
  | 'style_rule'
  | 'negative_constraint'
  | 'world_fact'
  | 'thread';

export type Question = { key: string; ask: string; chips?: string[]; makesCards: CardKind[] };

export type Template = {
  type: ProjectType;
  label: string;
  description: string;
  sectionLabel: string;
  singleSection: boolean;
  cardKinds: CardKind[];
  threads: boolean;
  lengthTarget?: { unit: 'words' | 'characters'; default?: number };
  interview: Question[];
};

const never: Question = {
  key: 'never',
  ask: 'Anything the writing should never do?',
  makesCards: ['negative_constraint'],
};

export const templates: Record<ProjectType, Template> = {
  novel: {
    type: 'novel',
    label: 'Novel or fan fiction',
    description: 'Chapters, story bible, canon rules, open threads',
    sectionLabel: 'Chapter',
    singleSection: false,
    cardKinds: ['premise', 'character', 'canon_rule', 'style_rule', 'negative_constraint', 'world_fact', 'thread'],
    threads: true,
    interview: [
      { key: 'premise', ask: "What's the story, in a sentence or two?", makesCards: ['premise'] },
      {
        key: 'canon',
        ask: 'How close to canon do you want to stay?',
        chips: ['Strict canon', 'Canon, with my changes', "Loose, it's my world", 'Original world'],
        makesCards: ['canon_rule'],
      },
      { key: 'characters', ask: "Who matters most, and what's your angle on them?", makesCards: ['character'] },
      { key: 'feel', ask: 'What should a reader feel at the end?', makesCards: ['style_rule'] },
      never,
    ],
  },
  article: {
    type: 'article',
    label: 'Article',
    description: 'Sections, audience, key points',
    sectionLabel: 'Section',
    singleSection: false,
    cardKinds: ['premise', 'world_fact', 'style_rule', 'negative_constraint'],
    threads: false,
    lengthTarget: { unit: 'words' },
    interview: [
      { key: 'point', ask: "What's the one point a reader should leave with?", makesCards: ['premise'] },
      { key: 'reader', ask: "Who's reading, and what do they already know?", makesCards: ['style_rule'] },
      { key: 'facts', ask: 'What facts or sources must it include?', makesCards: ['world_fact'] },
      never,
    ],
  },
  script: {
    type: 'script',
    label: 'Script',
    description: 'Segments, spoken voice, read-aloud check',
    sectionLabel: 'Segment',
    singleSection: false,
    cardKinds: ['premise', 'character', 'style_rule', 'negative_constraint'],
    threads: false,
    interview: [
      { key: 'topic', ask: "What's the video or talk about, and how long is it?", makesCards: ['premise'] },
      { key: 'speakers', ask: "Who's speaking, and how do they sound out loud?", makesCards: ['character'] },
      { key: 'end', ask: 'What should the viewer do or feel at the end?', makesCards: ['style_rule'] },
      never,
    ],
  },
  short_post: {
    type: 'short_post',
    label: 'Short post',
    description: 'One section, length target, your voice profile',
    sectionLabel: 'Post',
    singleSection: true,
    cardKinds: ['style_rule', 'negative_constraint'],
    threads: false,
    lengthTarget: { unit: 'words', default: 150 },
    interview: [
      {
        key: 'where',
        ask: "Where is it going, and who's it for?",
        chips: ['LinkedIn', 'X', 'Threads', 'Other'],
        makesCards: ['style_rule'],
      },
      { key: 'point', ask: "What's the one thing you want to say?", makesCards: [] },
    ],
  },
};

export const templateList = Object.values(templates);
