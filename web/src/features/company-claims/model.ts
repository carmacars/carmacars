// REQ-1298: the words of a company claim. A plain module: the page (server) and the forms (client) both read them; a list
// exported from a 'use client' file is not a list on the server, and Our claims crashed on its first claim.
export const KINDS: Array<[string, string]> = [['repair', 'Repair'], ['damage', 'Damage'], ['accident', 'Accident'], ['theft', 'Theft'], ['vandalism', 'Vandalism'], ['mechanical', 'Mechanical'], ['glass', 'Glass'], ['towing', 'Towing'], ['other', 'Other']];
export const STATUSES: Array<[string, string]> = [['open', 'Open'], ['estimating', 'Getting estimates'], ['in_repair', 'In repair'], ['waiting_recovery', 'Waiting to recover money'], ['closed', 'Closed'], ['written_off', 'Written off']];
/** The word of a key; an unknown key as it is. */
export const word = (list: Array<[string, string]>, k: string) => list.find(([v]) => v === k)?.[1] ?? k;
