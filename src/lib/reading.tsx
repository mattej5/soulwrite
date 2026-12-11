import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, Fragment, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Text, type TextStyle } from 'react-native';

import { inlineRuns } from '../../supabase/functions/_shared/inline';

import { fonts } from './theme';

// Reading settings for manuscript and editor text. Saved on this device only.
export const READING_FONTS = [
  { id: 'literata', label: 'Literata', family: fonts.serif },
  { id: 'atkinson', label: 'Atkinson Hyperlegible', family: 'AtkinsonHyperlegible_400Regular' },
  { id: 'lexend', label: 'Lexend', family: 'Lexend_400Regular' },
  { id: 'opendyslexic', label: 'OpenDyslexic', family: 'OpenDyslexic' },
] as const;
export const READING_SIZES = [
  { id: 16, label: 'Small' },
  { id: 18, label: 'Default' },
  { id: 21, label: 'Large' },
  { id: 24, label: 'Larger' },
] as const;
export const READING_SPACING = [
  { id: 1.6, label: 'Default' },
  { id: 1.85, label: 'More' },
  { id: 2.1, label: 'Most' },
] as const;

export type Reading = { font: (typeof READING_FONTS)[number]['id']; size: number; spacing: number };
const DEFAULT: Reading = { font: 'literata', size: 18, spacing: 1.6 };
const KEY = 'soulwrite:reading';

type Ctx = { reading: Reading; setReading: (patch: Partial<Reading>) => void };
const ReadingContext = createContext<Ctx>({ reading: DEFAULT, setReading: () => {} });

export function ReadingProvider({ children }: { children: ReactNode }) {
  const [reading, set] = useState<Reading>(DEFAULT);
  useEffect(() => {
    AsyncStorage.getItem(KEY)
      .then((raw) => raw && set({ ...DEFAULT, ...JSON.parse(raw) }))
      .catch(() => {});
  }, []);
  const value = useMemo<Ctx>(
    () => ({
      reading,
      setReading: (patch) =>
        set((r) => {
          const next = { ...r, ...patch };
          AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => {});
          return next;
        }),
    }),
    [reading],
  );
  return <ReadingContext.Provider value={value}>{children}</ReadingContext.Provider>;
}

export function useReading() {
  return useContext(ReadingContext);
}

// Font, size and line height for prose. Compact screens read one point smaller.
// **bold** and *italic* in prose. Literata has real bold and italic faces; the other reading fonts are synthesized.
export function emphasis(family: string | undefined, bold: boolean, italic: boolean): TextStyle | null {
  if (!bold && !italic) return null;
  if (family === fonts.serif) {
    return { fontFamily: bold ? (italic ? fonts.serifBoldItalic : fonts.serifBold) : fonts.serifItalic };
  }
  return { fontWeight: bold ? '700' : undefined, fontStyle: italic ? 'italic' : undefined };
}

// Prose body with its **bold** and *italic* rendered. Goes inside a <Text> that carries the prose style.
export function Inline({ body, family }: { body: string; family?: string }) {
  return inlineRuns(body).map((r, i) => {
    const em = emphasis(family, r.bold, r.italic);
    return em ? (
      <Text key={i} style={em}>
        {r.text}
      </Text>
    ) : (
      <Fragment key={i}>{r.text}</Fragment>
    );
  });
}

export function useProseStyle(compact = false): TextStyle {
  const { reading } = useReading();
  return useMemo(() => {
    const family = READING_FONTS.find((f) => f.id === reading.font)?.family ?? fonts.serif;
    const size = reading.size - (compact ? 1 : 0);
    return { fontFamily: family, fontSize: size, lineHeight: Math.round(size * reading.spacing) };
  }, [reading, compact]);
}
