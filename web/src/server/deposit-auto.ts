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
 *  under the same key; a refusal counts only once its authorization is cancelled; anything else is unclear. earlier: given when the
 *  hold was already asked for minutes ago. Nothing can be under way any more, so "this request was used" ends the try too, but the
 *  earlier ask may have placed the hold: it is looked up before a refusal counts. */
export async function placeSavedHold<I extends { id: string; status: string; lastError?: string | null; lastErrorCode?: string | null }>(
  charge: () => Promise<I>, cancel: (id: string) => Promise<unknown>, earlier?: () => Promise<I | null>): Promise<SavedHoldAnswer<I>> {
  const used = (e: { code?: string | null }) => !earlier && e.code === 'duplicate_request';
  let intent: I | null = null;
  for (let n = 0; n < 2 && !intent; n++) {
    try { intent = await charge(); } catch (e) {
      const status = (e as { status?: number }).status ?? 0;
      // refused before any payment existed: only the first answer can say so
      if (n === 0 && status >= 400 && status < 500 && status !== 408 && status !== 429 && !used(e as { code?: string })) {
        if (earlier) {
          try { intent = await earlier(); } catch { return { next: 'unclear' }; }
          if (intent) break;
        }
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

export interface HoldReplaced { ok: boolean; message?: string; hold_expires_at?: string; /** no answer yet: the job asks again */ unclear?: boolean; /** the bank has not confirmed the release yet: the job asks again, on its own */ release_waiting?: boolean }
interface HoldRecorded { ok: boolean; message?: string; hold_expires_at?: string; release?: string | null }

export interface ReleaseIo { cancel: (id: string) => Promise<{ status: string }>; read: (id: string) => Promise<{ status: string }>; released: (status: string) => Promise<unknown> }

/** One hold released at the bank: true once nothing is left to release (released, captured there, or not known there any more), which
 *  the database is told; false: the job asks again. */
export async function releaseHold(io: ReleaseIo, id: string): Promise<boolean> {
  try {
    const status = await io.cancel(id).catch(() => io.read(id)).then((i) => i.status, (e: { status?: number; code?: string | null }) => {
      if (e?.status === 404 || e?.code === 'resource_not_found') return 'gone';
      throw e;
    });
    if (!['canceled', 'succeeded', 'gone'].includes(status)) return false;
    await io.released(status);
    return true;
  } catch { return false; }
}

/** REQ-946, REQ-1048: a deposit hold replaced by a new one (a new amount, or renewed). The order is the rule: the new hold is
 *  authorized, then recorded, and only then is the hold the database names released (the old one; the new one when it was not
 *  kept). A refusal releases nothing. A lost answer changes nothing here: the try stays open and the deposit job finishes it. */
export async function replaceHold<I extends { id: string; status: string; lastError?: string | null; lastErrorCode?: string | null }>(io: ReleaseIo & {
  charge: () => Promise<I>; /** asked before: as in placeSavedHold */ earlier?: () => Promise<I | null>; record: (a: { intent: I } | { reason: string }) => Promise<HoldRecorded>;
}): Promise<HoldReplaced> {
  let r: HoldRecorded;
  const a = await placeSavedHold(io.charge, io.cancel, io.earlier);
  if (a.next === 'unclear') return { ok: false, unclear: true };
  try { r = await io.record(a.next === 'settle' ? { intent: a.intent } : { reason: a.reason }); } catch { return { ok: false, unclear: true }; }
  const out: HoldReplaced = { ok: r.ok, message: r.message, hold_expires_at: r.hold_expires_at };
  return !r.release || await releaseHold(io, r.release) ? out : { ...out, release_waiting: true };
}
