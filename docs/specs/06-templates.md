# 06 Templates

A template is data, kept in `lib/templates.ts`. Adding a type means adding one entry.

```ts
type Template = {
  type: 'novel' | 'article' | 'script' | 'short_post';
  label: string;                 // shown on New project
  description: string;           // one line, what it sets up
  sectionLabel: string;          // "Chapter", "Section", "Segment", "Post"
  singleSection: boolean;
  cardKinds: CardKind[];         // which bible tabs show
  threads: boolean;
  lengthTarget?: { unit: 'words' | 'characters'; default?: number };
  interview: Question[];         // asked in order; any can be skipped
};
type Question = { key: string; ask: string; chips?: string[]; makesCards: CardKind[] };
```

## Novel or fan fiction

- **Section:** Chapter. **Threads:** on. **Card kinds:** all.
- **Interview (5):**
  1. `premise`: "What's the story, in a sentence or two?" → premise
  2. `canon`: "How close to canon do you want to stay?" Chips: Strict canon · Canon, with my changes · Loose, it's my world · Original world. Sets `canon_fidelity`, and leads to canon_rule cards in follow-ups.
  3. `characters`: "Who matters most, and what's your angle on them?" → character (author_owned)
  4. `feel`: "What should a reader feel at the end?" → style_rule
  5. `never`: "Anything the writing should never do?" → negative_constraint

## Article

- **Section:** Section. **Threads:** off. **Card kinds:** premise (as "Thesis"), world_fact (as "Facts and sources"), style_rule, negative_constraint.
- **Length target:** words, optional.
- **Interview (4):**
  1. "What's the one point a reader should leave with?"
  2. "Who's reading, and what do they already know?"
  3. "What facts or sources must it include?"
  4. "Anything it should never do?"

## Script

- **Section:** Segment. **Threads:** off. **Card kinds:** premise, character (as "Speakers"), style_rule, negative_constraint.
- **Interview (4):**
  1. "What's the video or talk about, and how long is it?"
  2. "Who's speaking, and how do they sound out loud?"
  3. "What should the viewer do or feel at the end?"
  4. "Anything it should never do?"
- **Extra:** a "Read aloud" button speaks the section using the device's text-to-speech (expo-speech). It's for checking rhythm.

## Short post

- **Section:** Post (single). **Threads:** off. **Card kinds:** style_rule, negative_constraint.
- **Length target:** words or characters, set at creation.
- **Interview (2):**
  1. "Where is it going, and who's it for?" Chips: LinkedIn · X · Threads · Other.
  2. "What's the one thing you want to say?"
- Short posts lean on the voice profile. The interview is short on purpose.

## Interview behavior

- The `chat` function runs the interview, using the current question as its task. It asks one question at a time, never two.
- A follow-up is allowed only when the answer is under 6 words.
- Each answer produces 0 to 3 card suggestions, shown inline as "Add to bible?".
- The cards come from the interview, which the author is running, so tapping Add applies them as `author_owned` where the kind allows it.
