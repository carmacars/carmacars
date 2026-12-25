// The types and statuses of a company claim. Not in ClaimForms: a server page gets a reference, not the list, from a 'use client' file.
export const KINDS: Array<[string, string]> = [['repair', 'Repair'], ['damage', 'Damage'], ['accident', 'Accident'], ['theft', 'Theft'], ['vandalism', 'Vandalism'], ['mechanical', 'Mechanical'], ['glass', 'Glass'], ['towing', 'Towing'], ['other', 'Other']];
export const STATUSES: Array<[string, string]> = [['open', 'Open'], ['estimating', 'Getting estimates'], ['in_repair', 'In repair'], ['waiting_recovery', 'Waiting to recover money'], ['closed', 'Closed'], ['written_off', 'Written off']];
/** The word of a key; an unknown key as it is. */
export const word = (list: Array<[string, string]>, k: string) => list.find(([v]) => v === k)?.[1] ?? k;
