// r48 part 2 (3053): tips in words, for staff (the Money tab, My sales) and the renter (the tip chooser). Pure: tips.test.ts.
export interface TipShare { staff_id: string | null; name: string; role: string; amount_cents: number }
export interface TipRow { id: string; amount_cents: number; method: string; source: string; status: string; paid_at: string | null; reference: string | null; split_by_admin: boolean; shares: TipShare[] | null }
export interface TipPledge { id: string; amount_cents: number; method: 'e_transfer' | 'cash'; created_at: string }
export interface TipOptions { on: boolean; base_cents: number; options: Array<{ percent_bps: number; cents: number }>; paid: Array<{ id: string; amount_cents: number; method: string; paid_at: string }>; paid_cents: number;
  /** 5255 (REQ-163): card payments on; else the tip is pledged and paid by e-Transfer or in cash */
  card?: boolean; method?: 'card' | 'e_transfer' | 'cash'; e_transfer_email?: string | null; pledged?: TipPledge | null }

/** How the renter pays the tip they chose, in words (5255, REQ-163). */
export function tipPledgeWords(p: Pick<TipPledge, 'amount_cents' | 'method'>, x: { bookingNumber: string; email: string | null | undefined; fmt: (c: number) => string }): string {
  if (p.method === 'cash') return `Your tip of ${x.fmt(p.amount_cents)} is paid in cash when you pick up or return the car. Thank you!`;
  return `Your tip of ${x.fmt(p.amount_cents)}: add it to the e-Transfer you send for the rental. Already paid the rental? Send the tip on its own to ${x.email || 'our e-Transfer email'} with ${x.bookingNumber} tip as the message. Thank you!`;
}

/** The label of the tip button: by card, added to the e-Transfer, or in cash. */
export function tipButtonLabel(method: TipOptions['method'], cents: number | null, fmt: (c: number) => string): string {
  const amt = cents !== null ? ` ${fmt(cents)}` : '';
  if (method === 'e_transfer') return `Add a tip of${amt || ' this amount'} to my e-Transfer`;
  if (method === 'cash') return `Tip${amt} in cash at handover`;
  return cents !== null ? `Tip${amt} by card` : 'Tip by card';
}

const ROLE: Record<string, string> = { sales: 'the salesperson', handover: 'the handover', both: 'sold it and did the handover', company: 'CarmaCars', override: 'set by an Admin' };

/** "Ana Sales $5.01 (the salesperson), CarmaCars $5.00" */
export function tipShareWords(shares: TipShare[], fmt: (c: number) => string): string {
  if (!shares.length) return 'not split yet';
  return shares.map((s) => (s.staff_id ? `${s.name} ${fmt(s.amount_cents)} (${ROLE[s.role] ?? s.role})` : `CarmaCars ${fmt(s.amount_cents)}`)).join(', ');
}

/** The amount in cents of what the renter chose: a suggestion's percent, or what they typed (null: nothing valid). */
export function tipChoiceCents(o: Pick<TipOptions, 'options'>, choice: string, typed: string): number | null {
  if (choice === 'custom') {
    const t = typed.replace(/[$,\s]/g, '');
    const c = t && /^\d+(\.\d{1,2})?$/.test(t) ? Math.round(Number(t) * 100) : null;
    return c && c >= 100 ? c : null;
  }
  return o.options.find((x) => String(x.percent_bps) === choice)?.cents ?? null;
}

export const pctLabel = (bps: number) => `${bps % 100 ? (bps / 100).toFixed(1) : bps / 100}%`;
