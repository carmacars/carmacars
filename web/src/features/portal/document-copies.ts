// The rental agreement is made once to read and again with the signature: the renter's lists show the newest copy only. Pure.
export interface DocCopy { kind: string; title?: string | null; created_at: string; booking_number?: string | null }
export function newestCopies<T extends DocCopy>(docs: T[]): T[] {
  const same = (a: T, b: T) => a.kind === 'rental_agreement' && b.kind === a.kind && !!a.title && a.title === b.title && a.booking_number === b.booking_number;
  return docs.filter((d) => !docs.some((x) => x !== d && same(d, x) && x.created_at > d.created_at));
}
