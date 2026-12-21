import { NextResponse } from 'next/server';
import { jobAuthorized } from '@/server/job-auth';
import { asyncJob } from '@/server/async-job';
import { textGenerator } from '@/integrations/llm';

// REQ-732: the language versions' strings (web/scripts/seo-i18n.mjs, .github/workflows/seo-i18n.yml) are translated by the
// server's own model, not by Workers AI. POST {items: [{id, text, code}]} with the jobs' bearer token; ?async=1 starts it in
// the background (see server/async-job.ts). Each text arrives with its placeholders already turned into [[0]] markers; the
// answer {results: [{id, text}]} holds what the model wrote, and the caller checks the markers before it keeps a string.
export const dynamic = 'force-dynamic';
const NAMES: Record<string, string> = { fr: 'French', pa: 'Punjabi', zh: 'Simplified Chinese', yue: 'Cantonese Chinese', ar: 'Arabic', ur: 'Urdu', tl: 'Tagalog', es: 'Spanish', pt: 'Portuguese',
  it: 'Italian', ta: 'Tamil', fa: 'Persian', ko: 'Korean', ru: 'Russian', hi: 'Hindi', gu: 'Gujarati', vi: 'Vietnamese', pl: 'Polish' };
const SCHEMA = { type: 'object', properties: { translation: { type: 'string' } }, required: ['translation'] };
const SYSTEM = (lang: string) => `You translate short pieces of website text for CarmaCars, a car rental company in Toronto, from English into ${lang}. Follow these steps in order.
1. Read the English text between the <text> tags.
2. Write the same meaning in ${lang}, in natural, plain wording a customer would read.
3. Keep every marker such as [[0]] or [[1]] exactly as written, the same number of times, in a sensible place.
4. Keep the name CarmaCars, numbers, prices and addresses as they are.
5. Do not explain, do not add anything, do not use angle brackets.
6. Answer with one JSON object: {"translation": "..."}.`;

async function run(req: Request): Promise<Response> {
  const body = (await req.json().catch(() => null)) as { items?: Array<{ id?: string; text?: string; code?: string }> } | null;
  const items = (body?.items ?? []).filter((i) => i.id && i.text && i.code).slice(0, 20);
  if (!items.length) return NextResponse.json({ ok: false, error: 'items [{id, text, code}] are needed' }, { status: 400 });
  const gen = await textGenerator();
  const results: Array<{ id: string; text: string | null; error?: string }> = [];
  for (const i of items) {
    const r = await gen.generate<{ translation?: string }>({ task: 'translate', system: SYSTEM(NAMES[i.code!] ?? i.code!), prompt: `<text>${i.text}</text>`, schema: SCHEMA, maxOutputTokens: 400, temperature: 0 });
    results.push(r.ok && r.data.translation ? { id: i.id!, text: r.data.translation } : { id: i.id!, text: null, error: r.ok ? 'empty' : r.reason });
  }
  return NextResponse.json({ ok: true, results });
}

export async function POST(req: Request) { return asyncJob(req, run); }
export async function GET(req: Request) {
  if (!(await jobAuthorized(req))) return new NextResponse('Forbidden', { status: 403 });
  return asyncJob(req, run);
}
