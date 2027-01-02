/** The booking in an address, as a person reads it: a link can carry the record's own id, which says nothing to anyone (REQ-1516). */
export const bookingWord = (n: string) => (/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(n) ? 'this booking' : n);
