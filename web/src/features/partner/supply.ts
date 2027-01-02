// REQ-666 and REQ-705 (migration 5700): where a car comes from, and the steps Sales follow for a
// partner car whose availability the partner must confirm.
export type SupplyGroup = 'ours' | 'o1_motors' | 'partner';
export type PartnerCheck = { group: Exclude<SupplyGroup, 'ours'>; partner_id: string; partner: string; has_partner_id: boolean } | null;

export const SUPPLY_LABEL: Record<SupplyGroup, string> = { ours: 'Our own', o1_motors: '01 Motors', partner: 'Other partner' };

/** The steps shown while a partner has no partner ID on file (REQ-705). Empty when none are needed. */
export function partnerSteps(check: PartnerCheck): string[] {
  if (!check || check.has_partner_id) return [];
  return [
    `Tell the customer you are checking that the car is available. Do not promise it yet.`,
    `Contact ${check.partner} with the car and the dates, using the contact on its partner page, and ask if the car is available.`,
    `If ${check.partner} says yes, send the offer. If no, offer a similar car that is available.`,
    `Write the answer in the booking's notes with the time you asked.`
  ];
}
