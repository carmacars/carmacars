// BR-453 (Dec 2): a Sales person searched an owner's name, pressed a renter result and met a page that is not theirs (404).
// The database lists a record for any staff function that may read it; the staff pages are narrower (STAFF_ONLY in
// server/portal-access.ts). So the route leaves out every row whose page this person's functions cannot open.
export interface SearchRow { href: string; [k: string]: unknown }
export interface SearchGroup { key: string; label: string; rows: SearchRow[]; [k: string]: unknown }

/** The groups with only the rows `canOpen(path)` accepts (the path without its query); a group left empty goes too. */
export function openableGroups(groups: SearchGroup[], canOpen: (path: string) => boolean): SearchGroup[] {
  return groups
    .map((g) => ({ ...g, rows: g.rows.filter((r) => canOpen(String(r.href).split(/[?#]/)[0]!)) }))
    .filter((g) => g.rows.length > 0);
}
