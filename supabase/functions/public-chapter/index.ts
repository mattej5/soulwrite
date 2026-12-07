import '@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@^2';
import { z } from 'npm:zod@^3';

// docs/specs/18-public-reading.md: one chapter of a public story for a reader with no account.
// The database function decides what is visible. This function only signs the image paths it returns.
const Input = z.object({ slug: z.string().regex(/^[0-9a-f]{16}$/), section: z.string().uuid(), reader_key: z.string().min(16).max(64).nullable().optional() });
const BUCKET = 'story-media';
const SIGNED_SECONDS = 3600;

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: cors });

type Media = { path?: string; url?: string | null; [k: string]: unknown };
type Chapter = {
  heading: (Media & { path: string }) | null;
  paragraphs: { kind: string; media: Media | null }[];
  [k: string]: unknown;
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const parsed = Input.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: 'bad_input' }, 400);

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const { data, error } = await db.rpc('public_chapter', { p_slug: parsed.data.slug, p_section: parsed.data.section, p_reader_key: parsed.data.reader_key ?? null });
  if (error) return json({ error: 'failed' }, 500);
  if (!data) return json({ error: 'not_found' }, 404);

  const chapter = data as Chapter;
  const media: Media[] = [...(chapter.heading ? [chapter.heading] : []), ...chapter.paragraphs.flatMap((p) => (p.kind === 'image' && p.media ? [p.media] : []))];
  const paths = [...new Set(media.map((m) => m.path).filter((p): p is string => Boolean(p)))];
  if (paths.length) {
    const { data: signed } = await db.storage.from(BUCKET).createSignedUrls(paths, SIGNED_SECONDS);
    const urls = new Map((signed ?? []).map((s) => [s.path, s.signedUrl]));
    for (const m of media) {
      m.url = m.path ? (urls.get(m.path) ?? null) : null;
      delete m.path;
    }
  }
  return json(chapter);
});
