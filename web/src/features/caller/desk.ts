// The phone's Insurance tab (7521, REQ-1324): the insurer_desk read, and the claims card opened by hand. No runtime imports beyond
// ./model, so the website and the phone app share it and the unit test runs it as is.
import type { InsurerCard, LiveCall } from './model';

export interface DeskAdjuster { id: string; name: string; phone: string | null; shown: string | null; phone2?: string | null; email: string | null; open_claims: number }
export interface DeskInsurer { id: string; name: string; phone: string | null; shown: string | null; email: string | null; open_claims: number; last_contact_at: string | null; adjusters: DeskAdjuster[] }
/** may_save: this person may save an unknown caller as an insurance company (Admin, Finance, customer service). */
export interface InsurerDesk { insurers: DeskInsurer[]; may_save?: boolean }
/** Whose claims card to open. */
export interface CardRef { insurer_id: string; adjuster_id: string | null }

/** The website's window event that opens the claims card by hand (detail: CardRef). */
export const OPEN_CARD_EVENT = 'cc-insurer-card';

/** The companies matching what was typed: the company's name, an adjuster's name, or digits of a number. A company found by an adjuster shows that adjuster only. */
export function searchDesk(list: DeskInsurer[], q: string): DeskInsurer[] {
  const s = q.trim().toLowerCase();
  if (!s) return list;
  const digits = /^[\d\s()+.-]{3,}$/.test(s) ? s.replace(/\D/g, '') : '';
  const has = (name: string, phone: string | null) => name.toLowerCase().includes(s) || (!!digits && (phone ?? '').includes(digits));
  return list.flatMap((i) => {
    if (has(i.name, i.phone)) return [i];
    const adjusters = i.adjusters.filter((a) => has(a.name, a.phone) || has(a.name, a.phone2 ?? null));
    return adjusters.length ? [{ ...i, adjusters }] : [];
  });
}

const UUID = '[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}';
/** ?insurer_call=<insurer> or <insurer>.<adjuster>: what the "On the phone with" alert opens (null: not a claims card link). */
export function cardFromParam(v: string | null | undefined): CardRef | null {
  const m = new RegExp(`^(${UUID})(?:\\.(${UUID}))?$`, 'i').exec(v ?? '');
  return m ? { insurer_id: m[1]!, adjuster_id: m[2] ?? null } : null;
}

/** The card opened by hand has no call behind it: its id says so, so no note claims it was written during a call the phone system saw. */
export const HAND_ID = 'hand:';
export const isHand = (c: Pick<LiveCall, 'id'>) => c.id.startsWith(HAND_ID);
/** The claims card as the pop-up shows a call (live false, no timer). */
export function handCall(card: InsurerCard, at: string): LiveCall {
  const a = card.adjuster;
  const number = a?.phone ?? card.insurer.claims_phone ?? '';
  return {
    id: `${HAND_ID}${card.insurer.id}${a ? `.${a.id}` : ''}`, thread_id: '', number, display: number, at, answered_at: null, ended_at: null, missed: false, live: false,
    kind: 'insurer', who: a ? `${a.name ?? a.email} (${card.insurer.name})` : card.insurer.name, lead_id: null, owner_id: null, renter: null, insurer: card
  };
}
