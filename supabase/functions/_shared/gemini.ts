import type { SupabaseClient } from 'npm:@supabase/supabase-js@^2';
import { z } from 'npm:zod@^3';

// Request shape from https://ai.google.dev/gemini-api/docs/generate-content/structured-output
// (generationConfig.responseFormat.text with a JSON Schema), checked 2026-11-30.
const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models';

export class AiError extends Error {
  constructor(public status: number, public code: string, message?: string) {
    super(message ?? code);
  }
}

type GeminiResponse = {
  candidates?: { content?: { parts?: { text?: string }[] } }[];
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
};

async function callGemini(system: string, prompt: string, schema: object) {
  const key = Deno.env.get('GEMINI_API_KEY');
  const model = Deno.env.get('GEMINI_MODEL');
  if (!key || !model) throw new AiError(500, 'ai_not_configured');

  const res = await fetch(`${ENDPOINT}/${model}:generateContent`, {
    method: 'POST',
    headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { responseFormat: { text: { mimeType: 'APPLICATION_JSON', schema } } },
    }),
  });
  if (!res.ok) {
    console.error('gemini', res.status, (await res.text()).slice(0, 500));
    throw new AiError(502, 'model_error');
  }
  const data = (await res.json()) as GeminiResponse;
  const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
  const u = data.usageMetadata ?? {};
  return {
    text,
    input: u.promptTokenCount ?? 0,
    output: (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0),
  };
}

// The common pipeline: metering, one model call, schema check with one retry, token logging.
export async function generate<T>(
  supabase: SupabaseClient,
  opts: { system: string; prompt: string; schema: object; validate: z.ZodType<T> },
): Promise<T> {
  if (!Deno.env.get('GEMINI_API_KEY') || !Deno.env.get('GEMINI_MODEL')) throw new AiError(500, 'ai_not_configured');
  const { data: gate, error } = await supabase.rpc('ai_begin');
  if (error) throw new AiError(500, 'metering_failed', error.message);
  if (!gate.ok) throw new AiError(gate.reason === 'daily_limit' ? 429 : 403, gate.reason);

  let input = 0;
  let output = 0;
  let prompt = opts.prompt;
  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      const r = await callGemini(opts.system, prompt, opts.schema);
      input += r.input;
      output += r.output;
      let parsed: unknown;
      try {
        parsed = JSON.parse(r.text);
      } catch {
        parsed = undefined;
      }
      const check = opts.validate.safeParse(parsed);
      if (check.success) return check.data;
      prompt = `${opts.prompt}\n\nYour last answer did not match the schema: ${check.error.message.slice(0, 500)}. Answer again with valid JSON only.`;
    }
    throw new AiError(502, 'bad_model_output');
  } finally {
    await supabase.rpc('ai_finish', { input_tokens: input, output_tokens: output });
  }
}
