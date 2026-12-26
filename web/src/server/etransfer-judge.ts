import 'server-only';
import { rpc } from '@/lib/db/repo';
import type { Json } from '@/lib/db/types';
import { textGenerator } from '@/integrations/llm';
import { JUDGE_SCHEMA, JUDGE_SYSTEM, judgePrompt, readJudge, type JudgeItem } from '@/features/money/etransfer-judge';

// REQ-1468 (7867): the e-Transfers the code could not place within 4 minutes, asked of the website AI once each, from the tick
// when public.server_jobs_due says "etransfers". No answer: the database moves on to the Finance agent by itself.
const SR = { role: 'service_role' as const };

export async function runEtransferJudge(): Promise<{ asked: number; recorded: number }> {
  const due = ((await rpc('server_etransfer_ai_due', {}, SR)) ?? []) as unknown as JudgeItem[];
  let asked = 0, recorded = 0;
  for (const i of due) {
    if (!i.bookings?.length) continue; // nothing to choose from: the agent's
    const gen = await textGenerator(undefined, 30_000);
    const r = await gen.generate<unknown>({ task: 'etransfer_judge', system: JUDGE_SYSTEM, prompt: judgePrompt(i), schema: JUDGE_SCHEMA as unknown as Record<string, unknown>, maxOutputTokens: 200, temperature: 0 });
    asked++;
    const said = r.ok ? readJudge(r.data, i) : { booking: null, why: 'it did not answer' };
    const out = (await rpc('server_etransfer_ai_result', { p: { id: i.id, ...said } as unknown as Json }, SR)) as { recorded?: boolean } | null;
    if (out?.recorded) recorded++;
  }
  return { asked, recorded };
}
