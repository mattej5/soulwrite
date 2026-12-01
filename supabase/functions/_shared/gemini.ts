import type { SupabaseClient } from 'npm:@supabase/supabase-js@^2';
import { z } from 'npm:zod@^3';

// Two providers, picked by the key: OpenRouter keys start with "sk-or-", anything else is a Google key.
// Gemini: https://ai.google.dev/gemini-api/docs/generate-content/structured-output (responseFormat.text).
// OpenRouter: https://openrouter.ai/docs/guides/features/structured-outputs (response_format json_schema).
// Both checked 2026-11-30.
const GEMINI = 'https://generativelanguage.googleapis.com/v1beta/models';
const OPENROUTER = 'https://openrouter.ai/api/v1/chat/completions';

export class AiError extends Error {
  constructor(public status: number, public code: string, message?: string) {
    super(message ?? code);
  }
}

export function config() {
  const key = (Deno.env.get('OPENROUTER_API_KEY') ?? Deno.env.get('GEMINI_API_KEY'))?.trim();
  const model = Deno.env.get('GEMINI_MODEL')?.trim();
  if (!key || !model) return null;
  const openrouter = key.startsWith('sk-or-');
  return { key, openrouter, model: openrouter && !model.includes('/') ? `google/${model}` : model };
}

type Result = { text: string; input: number; output: number };

const cfg_model = (m?: string) => m ?? config()?.model ?? '';

// A cheap model for the continuity reviewer (spec 13). OpenRouter only.
export const reviewModel = () => Deno.env.get('REVIEW_MODEL')?.trim() || 'openai/gpt-oss-120b';

async function callModel(system: string, prompt: string, schema: object, model?: string): Promise<Result> {
  const base = config();
  if (!base) throw new AiError(500, 'ai_not_configured');
  const cfg = model && base.openrouter ? { ...base, model } : base;

  const res = cfg.openrouter
    ? await fetch(OPENROUTER, {
        method: 'POST',
        headers: { Authorization: `Bearer ${cfg.key}`, 'Content-Type': 'application/json', 'X-Title': 'SoulWrite' },
        body: JSON.stringify({
          model: cfg.model,
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: prompt },
          ],
          response_format: { type: 'json_schema', json_schema: { name: 'output', strict: true, schema } },
        }),
      })
    : await fetch(`${GEMINI}/${cfg.model}:generateContent`, {
        method: 'POST',
        headers: { 'x-goog-api-key': cfg.key, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: { responseFormat: { text: { mimeType: 'APPLICATION_JSON', schema } } },
        }),
      });
  if (!res.ok) {
    console.error(cfg.openrouter ? 'openrouter' : 'gemini', res.status, (await res.text()).slice(0, 500));
    throw new AiError(502, 'model_error');
  }
  const data = await res.json();
  if (cfg.openrouter) {
    return {
      text: data.choices?.[0]?.message?.content ?? '',
      input: data.usage?.prompt_tokens ?? 0,
      output: data.usage?.completion_tokens ?? 0,
    };
  }
  const u = data.usageMetadata ?? {};
  return {
    text: data.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? '').join('') ?? '',
    input: u.promptTokenCount ?? 0,
    output: (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0),
  };
}

// The common pipeline: metering, one model call, schema check with one retry, token logging.
export async function generate<T>(
  supabase: SupabaseClient,
  opts: { system: string; prompt: string; schema: object; validate: z.ZodType<T>; model?: string },
): Promise<T> {
  if (!config()) throw new AiError(500, 'ai_not_configured');
  const { data: gate, error } = await supabase.rpc('ai_begin');
  if (error) throw new AiError(500, 'metering_failed', error.message);
  if (!gate.ok) throw new AiError(gate.reason === 'daily_limit' ? 429 : 403, gate.reason);

  let input = 0;
  let output = 0;
  let prompt = opts.prompt;
  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      const r = await callModel(opts.system, prompt, opts.schema, opts.model);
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
      console.error('schema retry', cfg_model(opts.model), check.error.message.slice(0, 200));
      prompt = `${opts.prompt}\n\nYour last answer did not match the schema: ${check.error.message.slice(0, 500)}. Answer again with valid JSON only.`;
    }
    throw new AiError(502, 'bad_model_output');
  } finally {
    await supabase.rpc('ai_finish', { input_tokens: input, output_tokens: output });
  }
}
