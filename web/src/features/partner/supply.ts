// REQ-666 and REQ-705 (migration 5700): where a car comes from, the Sales filter on it, and the steps Sales follow for a
// partner car whose availability the partner must confirm.
export type SupplyGroup = 'ours' | 'o1_motors' | 'partner';
export type SupplyFilter = 'all' | SupplyGroup;
export type PartnerCheck = { group: Exclude<SupplyGroup, 'ours'>; partner_id: string; partner: string; has_partner_id: boolean } | null;

export const SUPPLY_FILTERS: ReadonlyArray<{ key: SupplyFilter; label: string }> = [
  { key: 'all', label: 'All cars' }, { key: 'ours', label: 'Our own' }, { key: 'o1_motors', label: '01 Motors' }, { key: 'partner', label: 'Other partners' }];

export const supplyFilter = (v: string | null | undefined): SupplyFilter => (SUPPLY_FILTERS.some((f) => f.key === v) ? (v as SupplyFilter) : 'all');

export const filterBySupply = <T extends { supply_group?: string | null }>(cars: readonly T[], f: SupplyFilter): T[] =>
  f === 'all' ? [...cars] : cars.filter((c) => (c.supply_group ?? 'ours') === f);

export const SUPPLY_LABEL: Record<SupplyGroup, string> = { ours: 'Our own', o1_motors: '01 Motors', partner: 'Other partner' };

/** The steps shown while a partner has no partner ID on file (REQ-705). Empty when none are needed. */
export function partnerSteps(check: PartnerCheck): string[] {
  if (!check || check.has_partner_id) return [];
  return [
    `Tell the customer you are checking that the car is free. Do not promise it yet.`,
    `Contact ${check.partner} with the car and the dates, using the contact on its partner page, and ask if the car is free.`,
    `If ${check.partner} says yes, send the offer. If no, offer a similar car that is free.`,
    `Write the answer in the booking's notes with the time you asked.`
  ];
}
