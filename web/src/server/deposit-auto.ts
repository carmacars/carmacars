// 0261: the deposit hold placed on the pickup day, off-session on the card on file. What Stripe's answer means for the
// try: the hold is authorized (record it), or it failed (record why, the renter gets the link and staff a task). Pure:
// the deposit job in deposit-guard.ts calls Stripe and the database around it.
export type AutoHoldStep = { next: 'settle' } | { next: 'failed'; reason: string; cancel: boolean };

/** The off-session authorization's status (or the error Stripe threw) to the next step. */
export function autoHoldStep(r: { status?: string | null; lastError?: string | null; lastErrorCode?: string | null } | null, error?: unknown): AutoHoldStep {
  if (!r) {
    const m = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
    const code = (error as { code?: string | null; declineCode?: string | null } | undefined)?.code ?? null;
    if (code === 'authentication_required' || /authenticat/i.test(m)) return { next: 'failed', reason: 'the bank wants the renter to approve the hold', cancel: false };
    return { next: 'failed', reason: m ? m.slice(0, 200) : 'Stripe could not be reached', cancel: false };
  }
  if (r.status === 'requires_capture' || r.status === 'succeeded') return { next: 'settle' };
  if (r.status === 'requires_action') return { next: 'failed', reason: 'the bank wants the renter to approve the hold', cancel: true };
  if (/authentic|3ds/i.test(`${r.lastErrorCode ?? ''} ${r.lastError ?? ''}`)) return { next: 'failed', reason: 'the bank wants the renter to approve the hold', cancel: r.status !== 'canceled' };
  return { next: 'failed', reason: r.lastError || 'the card was declined', cancel: r.status !== 'canceled' && r.status !== 'requires_payment_method' };
}

export type SavedHoldAnswer<I> = { next: 'settle'; intent: I } | { next: 'failed'; reason: string } | { next: 'unclear' };

/** REQ-1293: one hold on the saved card, never read as refused while it could still be placed. A lost answer is asked again once
 *  under the same key; a refusal counts only once its authorization is cancelled; anything else is unclear. final: asked minutes later,
 *  when nothing can be under way any more, so "this request was used" ends the try too. */
export async function placeSavedHold<I extends { id: string; status: string; lastError?: string | null; lastErrorCode?: string | null }>(
  charge: () => Promise<I>, cancel: (id: string) => Promise<unknown>, final = false): Promise<SavedHoldAnswer<I>> {
  const used = (e: { code?: string | null }) => !final && e.code === 'duplicate_request';
  let intent: I | null = null;
  for (let n = 0; n < 2 && !intent; n++) {
    try { intent = await charge(); } catch (e) {
      const status = (e as { status?: number }).status ?? 0;
      // refused before any payment existed: only the first answer can say so
      if (n === 0 && status >= 400 && status < 500 && status !== 408 && status !== 429 && !used(e as { code?: string })) {
        const s = autoHoldStep(null, e);
        return { next: 'failed', reason: s.next === 'failed' ? s.reason : 'the card was declined' };
      }
    }
  }
  if (!intent) return { next: 'unclear' };
  const step = autoHoldStep(intent);
  if (step.next === 'settle') return { next: 'settle', intent };
  // the first confirm lost its answer and the second only says the request was used: the bank may still be deciding
  if (used({ code: intent.lastErrorCode })) return { next: 'unclear' };
  if (intent.status !== 'canceled') { try { await cancel(intent.id); } catch { return { next: 'unclear' }; } }
  return { next: 'failed', reason: step.reason };
}
