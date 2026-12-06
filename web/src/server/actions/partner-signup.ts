'use server';
import { verifyTurnstile } from '@/integrations/turnstile';
import { fieldErrors, rentalPartnerSignupSchema, type ActionResult } from '@/features/forms/schemas';
import { DbError, rpc } from '@/lib/db/repo';
import { requestMeta } from '@/server/request';

// REQ-825 (6190): a rental company's partner application goes to public.submit_partner_signup as the server, after
// Turnstile. The function rate-limits by address, makes the application, a Sales task and the received email.
export async function submitPartnerSignup(_: unknown, fd: FormData): Promise<ActionResult<{ id: string }>> {
  const parsed = rentalPartnerSignupSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { ok: false, code: 'invalid', message: 'Check the highlighted fields.', fieldErrors: fieldErrors(parsed.error) };
  const v = parsed.data;
  const meta = await requestMeta();
  if (!(await verifyTurnstile(typeof fd.get('cf-turnstile-response') === 'string' ? String(fd.get('cf-turnstile-response')) : null, meta.ip))) {
    return { ok: false, code: 'turnstile', message: 'We could not confirm you are not a bot. Reload the page and try again.' };
  }
  try {
    const wants = v.wants === 'both' ? ['listing', 'leads'] : [v.wants];
    const r = (await rpc('submit_partner_signup', { p: { ...v, region: v.region.toUpperCase(), wants, phone: v.phone || null, website: v.website || null, message: v.message || null }, p_ip: meta.ip ?? undefined },
      { role: 'service_role', requestId: meta.requestId })) as unknown as { ok: boolean; id?: string; error?: string };
    if (!r.ok) return { ok: false, code: r.error ?? 'refused', message: r.error === 'rate_limited' ? 'Too many applications from this connection. Please try again later.' : 'We could not send that. Please try again.' };
    return { ok: true, data: { id: r.id! } };
  } catch (e) {
    return { ok: false, code: 'db', message: e instanceof DbError ? e.message : 'We could not send that. Please try again.' };
  }
}
