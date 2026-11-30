# 07 Design tokens

From the canvas. Kept in `lib/theme.ts`. Light theme only for v1.

## Color

| Token | Hex | Use |
|---|---|---|
| paper | #F7F2E8 | App background |
| surface | #FFFDF8 | Cards, sheets, inputs on paper |
| sunk | #E9E2D5 | Dimmed background behind sheets |
| line | #E3DACB | Dividers, card borders |
| line-strong | #CFC4B2 | Input borders, outline buttons |
| ink | #1E1A15 | Text, primary buttons, nib |
| ink-2 | #3B342C | Secondary text, labels |
| muted | #625A50 | Meta text (passes 4.5:1 on paper) |
| accent | #9C5A12 | Links, type labels |
| accent-deep | #6E3F0C | Text on glow |
| glow.bg | #F6E2B8 | Glow fill, bible-update card |
| glow.ring | #E0B865 | Glow ring and shadow (also the icon flame) |
| insert.bg / insert.fg | #DCEBDF / #1D4A35 | Diff inserts, passed checks |
| delete.bg / delete.fg | #F5DFD8 / #8C3B2E | Diff deletes, Toss |

Keep and Toss also differ in fill (solid ink vs outline), so color is never the only signal.

## Type

- **Manuscript:** Literata 400/600. Body is 17 on compact and 18 on regular, line height 1.6.
- **UI:** Inter 400/500/600. Body 15, labels 13, meta 12.
- **Headings:** Literata 600: screen 26 to 32, card title 21.
- **Paragraph numbers:** Inter 12, muted, right-aligned in a 30 px gutter.
- Load the fonts with `@expo-google-fonts/literata` and `@expo-google-fonts/inter`. Hold the splash until they load.

## Spacing and shape

- Spacing scale: 4, 8, 12, 16, 20, 24, 32, 48.
- Radius: inputs and buttons 12, cards 14 to 18, chips 999, sheet top 22.
- Touch targets: 44 × 44 minimum.

## Icon and brand

- The app icon is Gemini's burning-nib render, at `soulwrite/assets/soulwrite-icon-master-2048.jpg` in school-os. Copy it into `assets/images/` as the source file.
- Make the icon, adaptive-icon foreground, splash icon and favicon from that master by resizing only. Never redraw it.
- Splash background: paper.
- Wordmark: "SoulWrite" set in Literata 600. There's no separate logo file.
