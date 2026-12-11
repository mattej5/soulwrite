// Word statistics for a project. No imports: the app and the Edge Functions both use this file.
// The everyday-English counts live in english-freq.ts; callers pass them in through makeUsual.

export type StatParagraph = { id: string; section_id: string; body: string };

// `usual`: how many times more often the project uses the word than everyday English does (null without a lookup).
export type WordCount = { word: string; count: number; paragraphs: number; name: boolean; usual: number | null };

// Uses per million words in everyday English. Built from english-freq.ts, which callers import and pass in.
export type Usual = (word: string) => number;

// Words rarer than this in everyday English all count as this rare, so one invented word does not top the list.
const FLOOR_PER_MILLION = 1;

export function makeUsual(freq: string, corpusWords: number): Usual {
  let map: Map<string, number> | null = null;
  return (word) => {
    if (!map) {
      map = new Map();
      for (const group of freq.split('|')) {
        const [k, list] = group.split(':');
        const perMillion = (2 ** (Number(k) / 2) * 1e6) / corpusWords;
        for (const w of list.split(' ')) map.set(w, perMillion);
      }
    }
    // A folded word stands for its plural too.
    const forms = [word, `${word}s`, `${word}es`];
    return forms.reduce((n, w) => n + (map!.get(w) ?? 0), 0);
  };
}

export type WordStats = {
  words: number;
  unique: number;
  sentences: number;
  paragraphs: number;
  avgSentence: number;
  variety: number;
  top: WordCount[];
};

export type Occurrence = { paragraph_id: string; section_id: string; count: number; snippet: string };

const STOP = new Set(
  `a about above after again against all am an and any are aren't as at be because been before being below between both but by
can can't cannot could couldn't did didn't do does doesn't doing don't down during each few for from further had hadn't has hasn't
have haven't having he he'd he'll he's her here here's hers herself him himself his how how's i i'd i'll i'm i've if in into is isn't
it it's its itself let's me more most mustn't my myself no nor not of off on once only or other ought our ours ourselves out over own
same shan't she she'd she'll she's should shouldn't so some such than that that's the their theirs them themselves then there there's
these they they'd they'll they're they've this those through to too under until up very was wasn't we we'd we'll we're we've were
weren't what what's when when's where where's which while who who's whom why why's with won't would wouldn't you you'd you'll you're
you've your yours yourself yourselves said says say just like one two back still now then even into onto upon also yet got get
went go going come came know knew think thought see saw look looked looking made make way well something nothing anything thing
things there's it's let much many every again around away`.split(/\s+/),
);

const WORD = /[\p{L}][\p{L}'’-]*/gu;

const norm = (w: string) => w.toLowerCase().replace(/’/g, "'").replace(/^'+|'+$/g, '').replace(/'s$/, '');

export function computeStats(paragraphs: StatParagraph[], limit = 60, usual?: Usual): WordStats {
  const counts = new Map<string, { count: number; paras: Set<string>; lower: number }>();
  let words = 0;
  let sentences = 0;
  for (const p of paragraphs) {
    sentences += p.body.split(/[.!?]+(?:\s|$)/).filter((s) => /\p{L}/u.test(s)).length;
    for (const m of p.body.matchAll(WORD)) {
      words++;
      const w = norm(m[0]);
      if (w.length < 3 || STOP.has(w)) continue;
      const c = counts.get(w) ?? { count: 0, paras: new Set<string>(), lower: 0 };
      c.count++;
      c.paras.add(p.id);
      if (!/^\p{Lu}/u.test(m[0])) c.lower++;
      counts.set(w, c);
    }
  }
  const unique = new Set<string>();
  for (const p of paragraphs) for (const m of p.body.matchAll(WORD)) unique.add(norm(m[0]));
  // Fold plurals into the singular when both appear: flagstone + flagstones.
  for (const [w, c] of [...counts]) {
    const single = counts.get(w.replace(/s$/, '')) ?? counts.get(w.replace(/es$/, ''));
    if (!w.endsWith('s') || w.endsWith('ss') || !single || single === c) continue;
    single.count += c.count;
    single.lower += c.lower;
    for (const id of c.paras) single.paras.add(id);
    counts.delete(w);
  }
  const top = [...counts.entries()]
    .filter(([, c]) => c.count > 1)
    .map(([word, c]) => ({
      word,
      count: c.count,
      paragraphs: c.paras.size,
      name: c.lower === 0,
      usual: usual ? Math.round((c.count / ((words * Math.max(usual(word), FLOOR_PER_MILLION)) / 1e6)) * 10) / 10 : null,
    }))
    .sort((a, b) => b.count - a.count || a.word.localeCompare(b.word))
    .slice(0, limit);
  return {
    words,
    unique: unique.size,
    sentences,
    paragraphs: paragraphs.length,
    avgSentence: sentences ? Math.round((words / sentences) * 10) / 10 : 0,
    variety: words ? Math.round((unique.size / words) * 1000) / 10 : 0,
    top,
  };
}

// Words used far more than everyday English uses them, most unusual first. Model tells show up here.
export const UNUSUAL_MIN_COUNT = 4;
export const UNUSUAL_MIN_RATIO = 8;
export function unusualWords(top: WordCount[], ignore: string[] = []) {
  const skip = new Set(ignore.map((w) => norm(w)));
  return top
    .filter((w) => (w.usual ?? 0) >= UNUSUAL_MIN_RATIO && w.count >= UNUSUAL_MIN_COUNT && !skip.has(w.word))
    .sort((a, b) => b.usual! - a.usual! || b.count - a.count);
}

// Matches the word and its simple inflections: flagstone, flagstones, flagstone's.
export function wordPattern(word: string) {
  const w = norm(word.trim()).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const stems = [...new Set([w, w.replace(/s$/, ''), w.replace(/es$/, '')])].sort((a, b) => b.length - a.length);
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${stems.join('|')})(?:s|es|'s|’s)?(?![\\p{L}\\p{N}])`, 'giu');
}

export function findWord(paragraphs: StatParagraph[], word: string): Occurrence[] {
  const re = wordPattern(word);
  const out: Occurrence[] = [];
  for (const p of paragraphs) {
    const hits = [...p.body.matchAll(re)];
    if (!hits.length) continue;
    const at = hits[0].index ?? 0;
    const start = Math.max(0, at - 60);
    const end = Math.min(p.body.length, at + hits[0][0].length + 60);
    out.push({
      paragraph_id: p.id,
      section_id: p.section_id,
      count: hits.length,
      snippet: `${start ? '…' : ''}${p.body.slice(start, end).trim()}${end < p.body.length ? '…' : ''}`,
    });
  }
  return out;
}

// Which paragraphs to change so `keep` uses remain, spread through the text. Keep 0 to remove the word.
export function pickToChange(occ: Occurrence[], keep: number): Occurrence[] {
  if (keep <= 0) return occ;
  const kept = new Set<number>();
  let n = 0;
  occ.forEach((o, i) => {
    if (n + o.count <= keep && i >= Math.floor((n * occ.length) / keep)) {
      kept.add(i);
      n += o.count;
    }
  });
  return occ.filter((_, i) => !kept.has(i));
}

export function reduceIntent(word: string, eliminate: boolean, replacements: string[]) {
  const use = replacements.filter(Boolean);
  const how = use.length
    ? `Where a replacement fits, choose from: ${use.join(', ')}. Otherwise rephrase so the sentence does not need the word.`
    : `Pick a word that fits this exact context, or rephrase so the sentence does not need it. Do not reuse one replacement everywhere.`;
  return `${eliminate ? 'Remove' : 'Replace'} every use of "${word}" (and its plural or possessive) in this paragraph. ${how} Change nothing else.`;
}
