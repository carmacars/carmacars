// The rental agreement is made once to read and again with the signature: the renter's lists show the newest copy only (REQ-1430: the signed copy, titled "..., signed", is a newer copy of the same one). Pure.
export interface DocCopy { kind: string; title?: string | null; created_at: string; booking_number?: string | null }
export function newestCopies<T extends DocCopy>(docs: T[]): T[] {
  const name = (t?: string | null) => (t ?? '').replace(/, signed$/, '');
  const same = (a: T, b: T) => a.kind === 'rental_agreement' && b.kind === a.kind && !!a.title && name(a.title) === name(b.title) && a.booking_number === b.booking_number;
  return docs.filter((d) => !docs.some((x) => x !== d && same(d, x) && x.created_at > d.created_at));
}

/** REQ-1430: a row says which paper it is: an amendment, each coverage page, each version of the agreement and Blind Spot's own agreement keep their title (without the booking
 *  number), so no two rows read the same. */
export const docTitle = (d: DocCopy, kinds: Record<string, string>): string | undefined =>
  ((d.kind === 'rental_amendment' || d.kind === 'coverage_proof' || d.title?.startsWith('Blind Spot') || /, (version [0-9]+|signed)/.test(d.title ?? '')) && d.title ? d.title.replace(/, booking [^,]+$/, '') : kinds[d.kind] ?? d.title ?? undefined);
