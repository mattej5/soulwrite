import * as Clipboard from 'expo-clipboard';
import { StringFormat } from 'expo-clipboard';
import { Platform } from 'react-native';

import type { Paragraph, Section } from './types';
import { inlineHtml, stripInline } from '../../supabase/functions/_shared/inline';

// docs/specs/18-public-reading.md, "Copy for another platform". Text only: author notes and images stay behind.
export type Format = 'plain' | 'markdown' | 'rich';

export type Piece = { heading?: string; paragraphs: Paragraph[] };

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const body = (ps: Paragraph[]) => ps.filter((p) => (p.kind === 'prose' && p.body.trim()) || p.kind === 'break');

export function imageCount(pieces: Piece[]) {
  return pieces.reduce((n, piece) => n + piece.paragraphs.filter((p) => p.kind === 'image').length, 0);
}

export function build(format: Format, title: string | null, pieces: Piece[]): { text: string; html: string } {
  const text: string[] = [];
  const md: string[] = [];
  const html: string[] = [];
  if (title) {
    text.push(title);
    md.push(`# ${title}`);
    html.push(`<h1>${esc(title)}</h1>`);
  }
  for (const piece of pieces) {
    if (piece.heading) {
      text.push(piece.heading);
      md.push(`## ${piece.heading}`);
      html.push(`<h2>${esc(piece.heading)}</h2>`);
    }
    for (const p of body(piece.paragraphs)) {
      if (p.kind === 'break') {
        text.push('* * *');
        md.push('---');
        html.push('<hr>');
      } else {
        text.push(stripInline(p.body));
        md.push(p.body);
        html.push(`<p>${inlineHtml(p.body, esc).replace(/\n/g, '<br>')}</p>`);
      }
    }
  }
  const plain = text.join('\n\n');
  return { text: format === 'markdown' ? md.join('\n\n') : plain, html: html.join('\n') };
}

// Rich text lands on the clipboard as HTML plus a plain fallback, so it pastes with its formatting into an editor.
export async function copy(format: Format, title: string | null, pieces: Piece[]) {
  const { text, html } = build(format, title, pieces);
  if (format !== 'rich') return Clipboard.setStringAsync(text);
  if (Platform.OS === 'web' && typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
    const plain = build('plain', title, pieces).text;
    await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([plain], { type: 'text/plain' }) })]);
    return true;
  }
  return Clipboard.setStringAsync(html, { inputFormat: StringFormat.HTML });
}

export const readySections = (sections: Section[]) => sections.filter((s) => s.ready_at && (!s.variant_group || s.is_default_variant));
