'use server';
import { revalidatePath } from 'next/cache';
import { rpc } from '@/lib/db/repo';
import type { Json } from '@/lib/db/types';
import { assertAdmin } from '@/server/admin/data';
import type { ActionResult } from '@/features/forms/schemas';
import { AI_ENGINES, AI_PROMPTS } from '@/features/accident-help/prompts';
import { fail } from './common';

/** REQ-1188: record one run of the 30 accident prompts on one engine: the numbers of the prompts whose answer named CarmaCars. The database checks the Admin again. */
export async function recordAiAnswerCheck(engine: string, day: string, cited: number[]): Promise<ActionResult<null>> {
  try {
    const admin = await assertAdmin();
    if (!AI_ENGINES.some(([k]) => k === engine)) throw new Error('Unknown engine');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error('Pick a day');
    await rpc('server_ai_check_record', { p_admin: admin.id, p: { engine, day, cited: cited.filter((n) => n >= 1 && n <= AI_PROMPTS.length), checked: AI_PROMPTS.length } as unknown as Json }, { role: 'service_role' });
    revalidatePath('/admin/settings/search');
    return { ok: true, data: null };
  } catch (e) { return fail(e); }
}
