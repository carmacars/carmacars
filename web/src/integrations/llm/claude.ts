import type { GenerateRequest, GenerateResult, TextGenerator } from './types';

// REQ-672 (queue section 25): Claude as the last link of the AI interview scoring, after the server's own model and
// Workers AI, so a finished interview is never left on "scoring". Only callers that ask for it get this link
// (textGenerator's claude option); it needs ANTHROPIC_API_KEY on the server. The JSON comes back as a forced tool call
// whose input schema is the request's schema. A 429 or 529 is a quota answer; any failure is a result, never a throw.
export const CLAUDE_TEXT_DEFAULT = 'claude-haiku-4-5';

export function claudeText(apiKey: string, model = CLAUDE_TEXT_DEFAULT, timeoutMs = 60_000, f: typeof fetch = fetch): TextGenerator {
  return {
    name: 'claude',
    model: `claude:${model}`,
    async generate<T>(req: GenerateRequest): Promise<GenerateResult<T>> {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), timeoutMs);
      try {
        const res = await f('https://api.anthropic.com/v1/messages', {
          method: 'POST', signal: ctl.signal,
          headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
          body: JSON.stringify({
            model, max_tokens: req.maxOutputTokens, temperature: req.temperature ?? 0.4, system: req.system,
            tools: [{ name: 'answer', description: 'The answer, as one JSON object', input_schema: req.schema }],
            tool_choice: { type: 'tool', name: 'answer' },
            messages: [{ role: 'user', content: req.prompt }]
          })
        });
        if (res.status === 429 || res.status === 529) return { ok: false, reason: 'quota', message: `Claude answered ${res.status}` };
        if (!res.ok) return { ok: false, reason: 'unavailable', message: `Claude answered ${res.status}` };
        const j = (await res.json()) as { content?: Array<{ type: string; input?: unknown }>; usage?: { input_tokens?: number; output_tokens?: number } };
        const usage = { inputTokens: j.usage?.input_tokens ?? 0, outputTokens: j.usage?.output_tokens ?? 0, neurons: 0 };
        const data = j.content?.find((c) => c.type === 'tool_use')?.input;
        if (!data || typeof data !== 'object' || Array.isArray(data)) return { ok: false, reason: 'invalid_output', message: 'Claude did not answer one JSON object', usage };
        return { ok: true, data: data as T, model: `claude:${model}`, usage };
      } catch (e) {
        if (e instanceof Error && e.name === 'AbortError') return { ok: false, reason: 'timeout', message: `Claude did not answer within ${Math.round(timeoutMs / 1000)} seconds` };
        return { ok: false, reason: 'unavailable', message: 'Claude could not be reached' };
      } finally {
        clearTimeout(t);
      }
    }
  };
}
