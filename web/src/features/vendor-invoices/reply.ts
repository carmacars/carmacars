// REQ-1018 (6520): what the WhatsApp bot answers about a vendor invoice: filed (the car, our charge on the draft owner invoice),
// or waiting for a person and why. Pure, shared by the bot and its test.
export type BotFiled = {
  status: string; vehicle_name: string | null; plate: string | null; amount_cents: number | null; hst_cents: number; charge_owner: boolean; charge_cents: number | null;
  charge_hst_cents: number | null; markup_bps: number | null; owner_invoice_number: string | null; note: string | null;
  candidates?: Array<{ vehicle_name: string; plate: string | null }>; duplicate?: boolean; message?: string;
};
const $ = (c: number | null | undefined) => `$${((c ?? 0) / 100).toFixed(2)}`;

export function botReply(x: BotFiled): string {
  if (x.duplicate) return `${x.message ?? 'This invoice was sent before'}: nothing was added.`;
  if (x.status === 'filed') {
    const car = `the ${x.vehicle_name ?? 'car'}${x.plate ? ` (${x.plate})` : ''}`;
    const owner = x.charge_owner
      ? ` Owner charge ${$(x.charge_cents)} + HST ${$(x.charge_hst_cents)} (${(x.markup_bps ?? 0) / 100}% markup) on draft ${x.owner_invoice_number ?? 'invoice'}. Nothing was sent to the owner.`
      : ` No owner charge: ${x.note ?? 'not an owner\'s car'}.`;
    return `Filed: ${$((x.amount_cents ?? 0) + x.hst_cents)} on ${car}.${owner}`;
  }
  const likely = x.candidates?.length ? ` Likely: ${x.candidates.map((c) => `${c.vehicle_name}${c.plate ? ` ${c.plate}` : ''}`).join(', ')}.` : '';
  const why = x.amount_cents === null ? 'Put the total in the caption next time (for example "214.50 hst 24.68 plate").' : 'No single car matched: put the plate in the caption next time.';
  return `Saved for review in Admin > Expenses > Vendor invoices to sort. ${why}${likely}`;
}
