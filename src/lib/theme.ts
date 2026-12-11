export const colors = {
  paper: '#F7F2E8',
  surface: '#FFFDF8',
  sunk: '#E9E2D5',
  line: '#E3DACB',
  lineStrong: '#978A76', // control outlines: 3:1 on paper (WCAG non-text contrast)
  ink: '#1E1A15',
  ink2: '#3B342C',
  muted: '#625A50',
  accent: '#9C5A12',
  accentDeep: '#6E3F0C',
  glowBg: '#F6E2B8',
  glowRing: '#E0B865',
  insertBg: '#DCEBDF',
  insertFg: '#1D4A35',
  deleteBg: '#F5DFD8',
  deleteFg: '#8C3B2E',
} as const;

export const fonts = {
  serif: 'Literata_400Regular',
  serifBold: 'Literata_600SemiBold',
  serifItalic: 'Literata_400Regular_Italic',
  serifBoldItalic: 'Literata_600SemiBold_Italic',
  // Wordmark only (docs/specs/10-soul.md). Never for body text, buttons or labels.
  hand: 'HomemadeApple_400Regular',
  sans: 'Inter_400Regular',
  sansMedium: 'Inter_500Medium',
  sansBold: 'Inter_600SemiBold',
} as const;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32, huge: 48 } as const;

export const radius = { control: 12, card: 16, chip: 999, sheet: 22 } as const;

export const motion = { fast: 150, base: 250, emphasis: 600, toastMs: 6000, undoMs: 8000 } as const;

export const breakpoints = { regular: 768, wide: 1200 } as const;

export const minTouch = 44;

// Headings and the wordmark stop growing at this multiple of their size, so large Text Size settings
// scale body text fully without headings breaking mid-word or pushing buttons off screen.
export const displayScale = 1.3;
